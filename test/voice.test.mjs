import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import http from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { apply } from '../lib/index.js'
import { SkydiveEngine } from '../lib/engine.js'
import { cleanTranscript, interpretVoiceCommand, getVoiceStatus, transcribeWav } from '../lib/voice.js'

class FakeNative extends EventEmitter {
  constructor(captures = [{}]) {
    super()
    this.captures = captures
    this.capIdx = 0
    this.actions = []
    this.releaseCount = 0
    this.armedHistory = []
  }

  async armGuard() {
    this.armedHistory.push('arm')
    return { ok: true, armed: true }
  }

  async disarmGuard() {
    this.armedHistory.push('disarm')
    return { ok: true, armed: false }
  }

  async releaseInputs() {
    this.releaseCount++
    return { ok: true }
  }

  async capture() {
    const c = this.captures[Math.min(this.capIdx, this.captures.length - 1)]
    this.capIdx++
    return {
      ok: true,
      frameGen: this.capIdx,
      hash: `h-${this.capIdx}`,
      hammingDiff: 20,
      changedPixels: 15000,
      width: 1024,
      height: 640,
      bytes: 128,
      jpegBase64: Buffer.from('fake-jpeg').toString('base64'),
      cursor: { x: 100, y: 100 },
      foreground: { process: 'msedge', title: 'Browser', focusName: '', focusRole: '', focusIsPassword: false },
      elements: [],
      timingMs: { captureEncode: 12, uia: 8, total: 20 },
      captureTs: Date.now(),
      ...c,
    }
  }

  async fastHash() {
    return { ok: true, hash: `fh-${Date.now()}`, hammingDiff: 12, frameGen: 1, ms: 3 }
  }

  async act(payload) {
    this.actions.push(payload)
    return { ok: true, action: payload.action, ms: 2 }
  }

  async dispose() {}
}

function makeFakeWav(bytesLen = 3200) {
  const buf = Buffer.alloc(44 + bytesLen)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + bytesLen, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(16000, 24)
  buf.writeUInt32LE(32000, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(bytesLen, 40)
  return buf
}

function createFakeHost({ llmChunksByCall = [], sttTranscripts = [] } = {}) {
  const routes = []
  const llmCalls = []
  const sttCalls = []
  let callIdx = 0
  let sttIdx = 0

  const speechToText = {
    snapshot() {
      return {
        providers: [
          { id: 'sensevoice-local', preparation: { phase: 'ready' } },
          { id: 'deepseek-asr', preparation: { phase: 'ready' } },
        ],
      }
    },
    listProviders() {
      return [
        { id: 'sensevoice-local', name: 'SenseVoiceSmall (INT8)', languages: ['zh', 'en', 'auto'] },
        { id: 'deepseek-asr', name: 'DeepSeek', languages: ['auto'] },
      ]
    },
    prepare(id) {
      return { ok: true, id }
    },
    resolve(opts) {
      return { ...opts, provider: { info: { id: opts.providerId || 'sensevoice-local' } } }
    },
    async transcribe(spec) {
      sttCalls.push({ bytes: spec.audio?.byteLength, providerId: spec.providerId, language: spec.language })
      const text = sttTranscripts[Math.min(sttIdx, sttTranscripts.length - 1)] ?? ''
      sttIdx++
      return { text, audioSeconds: 1.2, inferenceSeconds: 0.045 }
    },
  }

  const ctx = {
    logger: { info() {} },
    effect(fn) { return fn() },
    tools: { register() { return () => {} } },
    webServer: {
      register(spec) {
        routes.push(spec)
        return () => {}
      },
    },
    attachments: {
      async saveImage() {
        return { attachmentId: 'att-1', mediaType: 'image/jpeg' }
      },
    },
    speechToText,
    llm: {
      listProviders() { return [{ id: 'deepseek-account' }] },
      async listModels() { return [{ id: 'deepseek-flash' }] },
      async *stream(options) {
        llmCalls.push(options)
        const chunks = llmChunksByCall[Math.min(callIdx, llmChunksByCall.length - 1)] || []
        callIdx++
        for (const ch of chunks) {
          if (options.signal?.aborted) {
            yield { type: 'finish', reason: { kind: 'aborted' } }
            return
          }
          if (ch.delayMs) await new Promise((r) => setTimeout(r, ch.delayMs))
          if (options.signal?.aborted) {
            yield { type: 'finish', reason: { kind: 'aborted' } }
            return
          }
          yield ch
        }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
    get(svc) { return this[svc] ?? null },
  }

  return { ctx, routes, llmCalls, sttCalls }
}

test('cleanTranscript strips SenseVoice tags and normalizes whitespace', () => {
  assert.equal(cleanTranscript('<|zh|><|NEUTRAL|><|Speech|><|woitn|>  帮我打开记事本写一段总结  '), '帮我打开记事本写一段总结')
  assert.equal(cleanTranscript('<|en|><|HAPPY|> check the weather '), 'check the weather')
  assert.equal(cleanTranscript('   '), '')
})

test('transcribeWav supports DSH sensevoice-local and custom HTTP ASR (raw WAV & OpenAI multipart)', async () => {
  const host = createFakeHost({ sttTranscripts: ['<|zh|><|NEUTRAL|>打开计算器算一下结果'] })
  const status = getVoiceStatus(host.ctx, {})
  assert.equal(status.dshSpeechMounted, true)
  assert.equal(status.senseVoiceReady, true)
  assert.equal(status.preferredProvider, 'sensevoice-local')

  const wav = makeFakeWav(1600)
  const r1 = await transcribeWav({ ctx: host.ctx, wavBytes: wav, language: 'zh', config: {} })
  assert.equal(r1.text, '打开计算器算一下结果')
  assert.equal(r1.provider, 'sensevoice-local')
  assert.equal(host.sttCalls.length, 1)

  let seenCt = ''
  const r2 = await transcribeWav({
    ctx: {},
    wavBytes: wav,
    config: { voiceAsrUrl: 'http://127.0.0.1:9999/asr' },
    fetchImpl: async (_url, init) => {
      seenCt = init.headers['content-type']
      return { ok: true, async json() { return { text: '<|zh|>点左边第一个' } } }
    },
  })
  assert.equal(seenCt, 'audio/wav')
  assert.equal(r2.text, '点左边第一个')
  assert.equal(r2.provider, 'custom-http')

  let sawFormData = false
  const r3 = await transcribeWav({
    ctx: {},
    wavBytes: wav,
    config: { voiceAsrUrl: 'http://127.0.0.1:9999/v1/audio/transcriptions', voiceAsrModel: 'qwen3-asr' },
    fetchImpl: async (_url, init) => {
      sawFormData = init.body instanceof FormData
      return { ok: true, async json() { return { text: '打开计算器' } } }
    },
  })
  assert.equal(sawFormData, true)
  assert.equal(r3.text, '打开计算器')
})

test('Voice E2E over HTTP: pet assets + barge-in + SenseVoice WAV + semantic retarget with reasoningEffort=off', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skydive-voice-'))
  const fakeNative = new FakeNative([{}, {}])
  const host = createFakeHost({
    sttTranscripts: ['<|zh|><|NEUTRAL|><|Speech|>先别找旧页面了，帮我去看看今天的新闻头条'],
    llmChunksByCall: [
      // 1. 初始任务的视觉执行（会被 barge-in 掐断）
      [
        { type: 'text-delta', text: 'm 200 200\n', delayMs: 25 },
        { type: 'text-delta', text: 'c 770 172\n', delayMs: 300 },
        { type: 'text-delta', text: 'done old\n', delayMs: 300 },
      ],
      // 2. 语义理解器返回自然语言 retarget JSON
      [
        { type: 'text-delta', text: '{"intent":"retarget","newGoal":"去看看今天的新闻头条","steer":"直接切去查看今天的新闻头条","reply":"好哒，马上去看今天的新闻头条～"}' },
      ],
      // 3. 新目标的视觉执行
      [
        { type: 'text-delta', text: 't 今日新闻\n' },
        { type: 'text-delta', text: 'done 已切换查看今日新闻\n' },
      ],
    ],
  })

  const plugin = apply(host.ctx, { root, native: fakeNative })
  await plugin.ready

  const server = http.createServer((req, res) => host.routes[0].handler(req, res))
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  const base = `http://127.0.0.1:${port}/skydive`

  try {
    // 0. 校验 4 态鲸鱼娘透明立绘静态路由与路径穿越防护
    for (const f of ['pet-inspect.png', 'pet-happy.png', 'pet-ask.png', 'pet-dizzy.png']) {
      const aRes = await fetch(`${base}/assets/${f}`)
      assert.equal(aRes.status, 200)
      assert.equal(aRes.headers.get('content-type'), 'image/png')
      const buf = Buffer.from(await aRes.arrayBuffer())
      assert.ok(buf.length > 5000 && buf.length < 150000, `expected compact 256x256 PNG for ${f}, got ${buf.length}`)
    }
    const badAsset = await fetch(`${base}/assets/../../package.json`)
    assert.equal(badAsset.status, 404)

    const vst = await fetch(`${base}/voice/status`).then((r) => r.json())
    assert.equal(vst.ok, true)
    assert.equal(vst.voice.dshSpeechMounted, true)
    assert.equal(vst.voice.senseVoiceReady, true)

    // 1. 启动旧目标
    const runRes = await fetch(`${base}/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: '打开旧网页查资料' }),
    }).then((r) => r.json())
    assert.equal(runRes.ok, true)

    await new Promise((r) => setTimeout(r, 60))

    // 2. 开口 160ms 触发 barge-in
    const bi = await fetch(`${base}/voice/barge-in`, { method: 'POST' }).then((r) => r.json())
    assert.equal(bi.ok, true)
    assert.equal(bi.bargedIn, true)
    assert.equal(bi.snapshot.status, 'paused_takeover')
    assert.equal(bi.snapshot.preemptReason, 'voice_barge_in')
    assert.equal(host.llmCalls[0].signal.aborted, true)
    assert.ok(fakeNative.releaseCount >= 1)

    // 3. 上传 16kHz WAV -> SenseVoiceSmall 转写 -> 语义理解器改目标续跑
    const utt = await fetch(`${base}/voice/utterance?language=zh`, {
      method: 'POST',
      headers: { 'content-type': 'audio/wav' },
      body: makeFakeWav(3200),
    }).then((r) => r.json())
    assert.equal(utt.ok, true)
    assert.equal(utt.intent, 'retarget')
    assert.equal(utt.routeMode, 'llm_semantic')
    assert.equal(utt.goal, '去看看今天的新闻头条')
    assert.equal(utt.reply, '好哒，马上去看今天的新闻头条～')
    assert.equal(utt.stt.provider, 'sensevoice-local')

    const finalSnap = await plugin.engine._runPromise
    assert.equal(finalSnap.status, 'completed')
    assert.equal(finalSnap.goal, '去看看今天的新闻头条')
    assert.equal(finalSnap.summary, '已切换查看今日新闻')

    // 所有 LLM 调用（含语义理解器与视觉操控器）必须严格锁死 reasoningEffort=off
    assert.equal(host.llmCalls.length, 3)
    for (const c of host.llmCalls) {
      assert.equal(c.reasoningEffort, 'off')
    }
    const prompt3 = host.llmCalls[2].messages[0].content.at(-1).text
    assert.match(prompt3, /GOAL: 去看看今天的新闻头条/)
    assert.match(prompt3, /HUMAN_TAKEOVER_NACK/)
  } finally {
    server.close()
    await plugin.dispose()
    await rm(root, { recursive: true, force: true })
  }
})

test('Full natural voice instructions with zero keywords: idle start, approval+followup, approval-reject+edit, natural stop, and fail-closed offline approval', async () => {
  // 1. 空闲态完整长句：无需任何关键字，0ms 直接作为完整任务起飞
  const idleRes = await interpretVoiceCommand({
    ctx: {},
    text: '帮我打开飞书，找一下产品群，输入明天上午十点开会，先别发送等我看一下',
    engineStatus: 'idle',
  })
  assert.equal(idleRes.intent, 'start')
  assert.equal(idleRes.routeMode, 'direct_full_goal')
  assert.equal(idleRes.newGoal, '帮我打开飞书，找一下产品群，输入明天上午十点开会，先别发送等我看一下')

  // 2. 高危审批态离线 Fail-Closed：模型不可用时绝不靠关键字猜批准！
  const failClosed = await interpretVoiceCommand({
    ctx: {},
    text: '批准确认发吧',
    engineStatus: 'awaiting_approval',
    pendingApproval: { label: '支付确认', reason: '支付订单', actionText: 'c 500 500' },
  })
  assert.equal(failClosed.intent, 'unresolved')
  assert.equal(failClosed.routeMode, 'fail_closed_approval')

  // 3. 高危确认态自然语言「先别发，把内容改成两点半」-> skip + 更新目标且拦截 enter
  const fakeNative = new FakeNative([
    { foreground: { process: 'Feishu', title: '飞书 - 产品群', focusIsPassword: false } },
    { foreground: { process: 'Feishu', title: '飞书 - 产品群', focusIsPassword: false } },
  ])
  const host = createFakeHost({
    llmChunksByCall: [
      [{ type: 'text-delta', text: 'k enter\n' }],
      [{ type: 'text-delta', text: 't 明天下午两点半开会\ndone 已按语音修改为两点半且未发送\n' }],
    ],
  })

  const engine = new SkydiveEngine(host.ctx, {
    native: fakeNative,
    voiceInterpretImpl: async ({ prompt }) => {
      assert.match(prompt, /STATUS: awaiting_approval/)
      return JSON.stringify({
        intent: 'skip',
        newGoal: '把消息内容改为「明天下午两点半开会」，先不要发送',
        steer: '跳过回车发送，把输入框内容改成「明天下午两点半开会」',
        reply: '收到，先不发，马上帮你改成两点半～',
      })
    },
  })

  let voiceRes = null
  engine.on('event', (ev) => {
    if (ev.type === 'approval') {
      setTimeout(async () => {
        voiceRes = await engine.handleVoiceText('先别发这个，帮我把内容改成明天下午两点半开会')
      }, 15)
    }
  })

  const snap = await engine.runToCompletion('发送明天上午十点开会')
  assert.equal(voiceRes?.intent, 'skip')
  assert.equal(snap.status, 'completed')
  assert.equal(fakeNative.actions.some((a) => a.action === 'key' && a.combo === 'enter'), false)
  assert.equal(fakeNative.actions.some((a) => a.action === 'type' || a.action === 'type_delta'), true)

  // 4. 高危确认态自然语言「行发吧，发完把窗口关掉」-> approve + 追加后续目标
  const fakeNative2 = new FakeNative([
    { elements: [{ r: 'Button', n: '确认支付', x: 500, y: 500, pw: false }] },
    {},
  ])
  const host2 = createFakeHost({
    llmChunksByCall: [
      [{ type: 'text-delta', text: 'c 500 500\n' }],
      [{ type: 'text-delta', text: 'done 已支付并关闭窗口\n' }],
    ],
  })
  const engine2 = new SkydiveEngine(host2.ctx, {
    native: fakeNative2,
    voiceInterpretImpl: async () => JSON.stringify({
      intent: 'approve',
      newGoal: '完成支付并把窗口关掉',
      steer: '支付完成后顺便把窗口关掉',
      reply: '好哒，马上确认支付并关窗～',
    }),
  })
  engine2.on('event', (ev) => {
    if (ev.type === 'approval') {
      setTimeout(() => { engine2.handleVoiceText('嗯没问题发吧，弄完顺便把窗口关掉') }, 15)
    }
  })
  const snap2 = await engine2.runToCompletion('点击确认支付')
  assert.equal(snap2.status, 'completed')
  assert.equal(snap2.goal, '完成支付并把窗口关掉')
  assert.equal(fakeNative2.actions.length, 1)

  // 5. 运行中自然口语停手（无关键字）
  const host3 = createFakeHost({
    llmChunksByCall: [[{ type: 'text-delta', text: 'm 100 100\n', delayMs: 250 }]],
  })
  const engine3 = new SkydiveEngine(host3.ctx, {
    native: new FakeNative([{}]),
    voiceInterpretImpl: async () => JSON.stringify({
      intent: 'stop',
      newGoal: '',
      steer: '',
      reply: '好哒，已经停手啦～',
    }),
  })
  const started = await engine3.start('长任务测试')
  await new Promise((r) => setTimeout(r, 40))
  const stopRes = await engine3.handleVoiceText('算了别弄了，我自己来吧')
  assert.equal(stopRes.intent, 'stop')
  const ended = await started.promise
  assert.equal(ended.status, 'stopped')

  await engine.dispose()
  await engine2.dispose()
  await engine3.dispose()
})
