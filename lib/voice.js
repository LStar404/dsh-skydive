/**
 * voice.js —— 本地 SenseVoiceSmall 语音转写 + 零关键字完整自然语言语义理解器
 *
 * 转写优先级：
 *   1. DSH 官方内置 `ctx.speechToText`（优先本地 ONNX INT8 `sensevoice-local`；未预热完前 auto 自动回退已就绪 provider）
 *   2. 可选外部本地 ASR HTTP 端点（支持 OpenAI `/v1/audio/transcriptions` 或纯 `audio/wav` 直传）
 *
 * 语义理解原则（零关键字作弊）：
 *   - 空闲/结束态：0ms 额外路由，完整自然语音直接作为任务目标起飞；
 *   - 运行/暂停/高危待确认态：100% 由关闭思考的 `deepseek-flash (reasoningEffort: 'off')` 结合上下文理解完整口语；
 *   - 模型不可用时严格 Fail-Closed：高危待确认态绝不靠关键字猜批准，保持挂起由用户点按钮确认。
 */

import { streamViaDshLlm, streamViaExternalHttp } from './llm-fast.js'

const VOICE_INTERPRETER_SYSTEM = `You are the ultra-fast natural voice command interpreter for a desktop automation agent (Whale-Girl pet).
Understand the user's FULL natural spoken sentence in context. Never require magic keywords.
Return ONLY one compact JSON object on a single line, no markdown:
{"intent":"...","newGoal":"...","steer":"...","reply":"..."}

Allowed intents:
- If STATUS is awaiting_approval:
  - "approve": ONLY when the user gives CLEAR, EXPLICIT affirmative consent to execute the pending action (e.g. "好/确认/发吧/执行/没问题/yes"). NEVER return "approve" for filler words ("嗯", "啊", "什么"), ambient chatter, or unrelated complaints! Put updated full goal in "newGoal" if user also added follow-up steps, else "". Put any extra follow-up instruction in "steer".
  - "skip": user rejects this specific pending action and wants to change/edit/do something else instead. Put updated full goal in "newGoal" and concrete instruction in "steer".
  - "retarget": user ignores/cancels the pending action and directly gives a NEW task/goal (e.g. "帮我打开桌面上的简历"). Put the complete new goal in "newGoal" and brief hint in "steer".
  - "abort_approval": user wants to cancel/stop the entire task.
  - "ignore": filler sounds ("嗯", "什么？", "啊"), self-talk, complaints, or unrelated speech that is NOT a clear decision or task instruction. Keep pending approval untouched.
- If STATUS is running or paused_takeover:
  - "stop": user wants to stop/cancel the whole task or take over manually.
  - "retarget": user changes the task goal OR modifies/appends requirements to the goal. Put the complete updated goal in "newGoal" and brief hint in "steer".
  - "steer": same overall goal, user gives a natural UI correction or hint. Put exact guidance in "steer", "newGoal":"".
  - "ignore": filler sounds ("嗯", "哦", "啊"), ambient chatter, or general remarks/complaints that do NOT ask to change or stop the task.

"reply": short warm 1-sentence Chinese acknowledgement (<=26 chars) for the desktop pet bubble (use "" when intent is "ignore").`

const RECORDABLE_PHASES = new Set(['ready', 'standby', 'waking'])

/**
 * 清理 SenseVoice 输出里可能带有的语种/情绪特殊标签（如 `<|zh|><|NEUTRAL|><|Speech|>`）
 */
export function cleanTranscript(raw) {
  return String(raw ?? '')
    .replace(/<\|[^|>]+\|>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseJsonObjectLoose(raw) {
  const s = String(raw || '').trim()
  if (!s) return null
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(s.slice(start, end + 1))
  } catch {
    return null
  }
}

/**
 * 完整自然语音语义理解器（零关键字触发，关闭思考 deepseek-flash 纯文本路由 ~200-350ms）
 */
export async function interpretVoiceCommand({
  ctx,
  text,
  engineStatus = 'idle',
  currentGoal = '',
  notes = '',
  pendingApproval = null,
  config = {},
  signal,
  llmCallImpl = null,
}) {
  const cleaned = cleanTranscript(text)
  if (!cleaned) return { intent: 'empty', text: '', reply: '' }

  const active = engineStatus === 'running' || engineStatus === 'paused_takeover'
  const awaiting = engineStatus === 'awaiting_approval'

  // 空闲/已结束态：零关键字、0ms 延迟，完整自然语音直接起飞（仅过滤单字杂音）
  if (!active && !awaiting) {
    if (cleaned.replace(/[。！!.,?？\s]/g, '').length <= 1) {
      return { intent: 'empty', text: '', reply: '' }
    }
    return {
      intent: 'start',
      text: cleaned,
      newGoal: cleaned,
      steer: '',
      reply: `收到！马上帮你：${cleaned.slice(0, 20)}${cleaned.length > 20 ? '…' : ''}`,
      routeMode: 'direct_full_goal',
    }
  }

  // 运行中 / 暂停中 / 高危待确认：100% 走关闭思考的纯文本语义理解器
  const promptLines = [
    `STATUS: ${engineStatus}`,
    `CURRENT_GOAL: ${currentGoal || '(none)'}`,
  ]
  if (notes) promptLines.push(`NOTES: ${notes}`)
  if (awaiting && pendingApproval) {
    promptLines.push(`PENDING_APPROVAL: ${pendingApproval.label || ''} | ${pendingApproval.reason || ''} | action=${pendingApproval.actionText || ''}`)
  }
  promptLines.push(`USER_SPOKE: ${cleaned}`)

  const t0 = performance.now()
  try {
    let rawOut = ''
    if (typeof llmCallImpl === 'function') {
      const res = await llmCallImpl({
        system: VOICE_INTERPRETER_SYSTEM,
        prompt: promptLines.join('\n'),
        signal,
      })
      rawOut = typeof res === 'string' ? res : String(res?.text ?? '')
    } else if (config.mode === 'external' && config.externalBaseUrl) {
      const res = await streamViaExternalHttp({
        baseUrl: config.externalBaseUrl,
        apiKey: config.externalApiKey,
        model: config.externalModel,
        system: VOICE_INTERPRETER_SYSTEM,
        turns: [{ role: 'user', text: promptLines.join('\n') }],
        maxTokens: 140,
        temperature: 0,
        signal,
      })
      rawOut = res?.text || ''
    } else if (ctx?.get?.('llm') || ctx?.llm) {
      const res = await streamViaDshLlm({
        ctx,
        provider: config.provider,
        model: config.model,
        system: VOICE_INTERPRETER_SYSTEM,
        turns: [{ role: 'user', text: promptLines.join('\n') }],
        maxTokens: 140,
        temperature: 0,
        signal,
      })
      rawOut = res?.text || ''
    }

    const parsed = parseJsonObjectLoose(rawOut)
    const allowed = awaiting
      ? new Set(['approve', 'skip', 'retarget', 'abort_approval', 'ignore'])
      : new Set(['stop', 'retarget', 'steer', 'ignore'])

    if (parsed && allowed.has(parsed.intent)) {
      return {
        intent: parsed.intent,
        text: cleaned,
        newGoal: String(parsed.newGoal || '').trim(),
        steer: String(parsed.steer || '').trim(),
        reply: parsed.intent === 'ignore'
          ? String(parsed.reply || '').trim()
          : (String(parsed.reply || '').trim() || '收到，马上按你说的办～'),
        routeMode: 'llm_semantic',
        interpretMs: +(performance.now() - t0).toFixed(1),
      }
    }
  } catch {
    // 进入下方安全降级（绝不靠正则关键字猜审批）
  }

  // Fail-closed 降级：高危审批绝不靠正则猜批准，保持挂起提示手动点击
  if (awaiting) {
    return {
      intent: 'unresolved',
      text: cleaned,
      newGoal: '',
      steer: '',
      reply: '刚刚语义理解开小差了，为安全起见请直接点下方按钮确认哦～',
      routeMode: 'fail_closed_approval',
    }
  }

  // 运行/暂停态若语义路由暂不可用，原样把完整自然口语转交下一帧视觉模型理解
  return {
    intent: 'steer',
    text: cleaned,
    newGoal: '',
    steer: cleaned,
    reply: `收到：「${cleaned.slice(0, 18)}${cleaned.length > 18 ? '…' : ''}」`,
    routeMode: 'passthrough_steer',
  }
}

export function getSpeechService(ctx) {
  try {
    return ctx?.get?.('speechToText') ?? ctx?.speechToText ?? null
  } catch {
    return null
  }
}

export function getVoiceStatus(ctx, config = {}) {
  const stt = getSpeechService(ctx)
  const customUrl = String(config.voiceAsrUrl || '').trim()
  if (!stt) {
    return {
      available: Boolean(customUrl),
      dshSpeechMounted: false,
      preferredProvider: customUrl ? 'custom-http' : 'none',
      senseVoicePhase: 'not_mounted',
      senseVoiceReady: false,
      providers: [],
      customAsrUrl: customUrl,
    }
  }

  let snap = null
  try {
    snap = typeof stt.snapshot === 'function' ? stt.snapshot() : null
  } catch { /* ignore */ }

  let providers = []
  try {
    providers = typeof stt.listProviders === 'function' ? stt.listProviders() : []
  } catch { /* ignore */ }

  const readPhase = (sp, fallback = 'unknown') => sp?.preparation?.phase || sp?.phase || fallback
  const svState = snap?.providers?.find?.((p) => p.id === 'sensevoice-local') || null
  const svInfo = providers.find((p) => p.id === 'sensevoice-local') || null
  const phase = svState ? readPhase(svState, 'unprepared') : (svInfo ? 'unprepared' : 'not_registered')
  const senseVoiceReady = RECORDABLE_PHASES.has(phase)

  const mappedProviders = providers.map((p) => {
    const sp = snap?.providers?.find?.((x) => x.id === p.id)
    return {
      id: p.id,
      name: p.name,
      languages: p.languages,
      phase: readPhase(sp, 'unknown'),
    }
  })

  const activeAuto = senseVoiceReady
    ? 'sensevoice-local'
    : (mappedProviders.find((p) => RECORDABLE_PHASES.has(p.phase))?.id || 'sensevoice-local')

  return {
    available: Boolean(svInfo || providers.length || customUrl),
    dshSpeechMounted: true,
    preferredProvider: config.voiceProvider && config.voiceProvider !== 'auto' ? config.voiceProvider : activeAuto,
    senseVoicePhase: phase,
    senseVoiceReady,
    senseVoicePreparation: svState?.preparation || null,
    providers: mappedProviders,
    customAsrUrl: customUrl,
  }
}

export function prepareLocalSenseVoice(ctx) {
  const stt = getSpeechService(ctx)
  if (!stt || typeof stt.prepare !== 'function') {
    return { ok: false, error: '当前 DSH 未挂载 speechToText 服务（请先启用 @deepseek-ai/dsh-experimental-voice-input-bundle）' }
  }
  try {
    stt.prepare('sensevoice-local')
    return { ok: true, status: getVoiceStatus(ctx) }
  } catch (err) {
    return { ok: false, error: String(err?.message ?? err) }
  }
}

/**
 * 将 16kHz PCM16 WAV 字节流转写为文本：
 * 优先走 DSH 本地 SenseVoiceSmall ONNX Worker；未预热完前 auto 模式自动回退已就绪 provider；支持自定义本地 ASR HTTP 端点
 */
export async function transcribeWav({ ctx, wavBytes, language = 'auto', config = {}, signal, fetchImpl = fetch }) {
  const bytes = wavBytes instanceof Uint8Array ? wavBytes : new Uint8Array(wavBytes)
  if (!bytes || bytes.byteLength < 64) {
    throw new Error('音频数据过短，无法转写')
  }

  const t0 = performance.now()
  const customUrl = String(config.voiceAsrUrl || '').trim()
  const preferCustom = config.voiceProvider === 'custom-http' && Boolean(customUrl)

  if (!preferCustom) {
    const stt = getSpeechService(ctx)
    if (stt && typeof stt.resolve === 'function' && typeof stt.transcribe === 'function') {
      const status = getVoiceStatus(ctx, config)
      const requested = config.voiceProvider && config.voiceProvider !== 'auto' ? config.voiceProvider : ''
      const fallbackReady = status.providers.find((p) => RECORDABLE_PHASES.has(p.phase))?.id
      const providerId = requested || (status.senseVoiceReady ? 'sensevoice-local' : fallbackReady)

      if (providerId === 'sensevoice-local' && !status.senseVoiceReady) {
        if (typeof stt.prepare === 'function') {
          try { stt.prepare('sensevoice-local') } catch { /* ignore */ }
        }
        throw new Error(`本地 SenseVoiceSmall 尚未就绪（当前状态：${status.senseVoicePhase}），已自动触发准备，请稍候片刻再试`)
      }

      const spec = stt.resolve({
        audio: bytes,
        language: language || 'auto',
        ...(providerId ? { providerId } : {}),
      })
      const ac = signal || new AbortController().signal
      const res = await stt.transcribe(spec, ac)
      const rawText = typeof res === 'string' ? res : String(res?.text ?? '')
      return {
        text: cleanTranscript(rawText),
        provider: spec.provider?.info?.id || providerId || 'dsh-stt',
        sttMs: +(performance.now() - t0).toFixed(1),
        audioSeconds: typeof res?.audioSeconds === 'number' ? res.audioSeconds : null,
        inferenceSeconds: typeof res?.inferenceSeconds === 'number' ? res.inferenceSeconds : null,
      }
    }
  }

  if (customUrl) {
    const isOpenAiForm = /\/audio\/transcriptions/i.test(customUrl)
    let resp
    if (isOpenAiForm) {
      const form = new FormData()
      form.append('file', new Blob([bytes], { type: 'audio/wav' }), 'utterance.wav')
      form.append('model', config.voiceAsrModel || 'sensevoice-small')
      if (language && language !== 'auto') form.append('language', language)
      resp = await fetchImpl(customUrl, { method: 'POST', body: form, signal })
    } else {
      resp = await fetchImpl(customUrl, {
        method: 'POST',
        headers: { 'content-type': 'audio/wav' },
        body: Buffer.from(bytes),
        signal,
      })
    }
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '')
      throw new Error(`自定义本地 ASR 返回 HTTP ${resp.status}: ${errText.slice(0, 160)}`)
    }
    const json = await resp.json()
    return {
      text: cleanTranscript(json?.text ?? json?.transcript ?? ''),
      provider: 'custom-http',
      sttMs: +(performance.now() - t0).toFixed(1),
      audioSeconds: null,
      inferenceSeconds: null,
    }
  }

  throw new Error('未检测到本地 SenseVoiceSmall（请先运行 install:dsh 启用语音包）且未配置外部本地 ASR 地址')
}
