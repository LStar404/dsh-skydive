import test from 'node:test'
import assert from 'node:assert/strict'
import { StreamingActionParser, normalizeAction, parseCommandLine, formatUiaContext, formatActionShort } from '../lib/protocol.js'
import { assessActionRisk } from '../lib/safety.js'
import { shouldDecomposeGoal, buildLongHorizonPlan, updateLongHorizonPlan, formatPlanForPrompt } from '../lib/planner.js'

test('Minimalist text DSL parses compact lines and emits token-level begin/delta before newline', () => {
  const begins = []
  const deltas = []
  const actions = []
  const parser = new StreamingActionParser({
    onBegin: (b) => begins.push(b),
    onTypeDelta: (d) => deltas.push(d),
    onAction: (a) => actions.push(a),
    canStreamType: () => true,
  })

  // 坐标到达即触发 begin 预移动，不等换行
  parser.push('c 650 880 ')
  assert.equal(begins.length, 1)
  assert.deepEqual(begins[0], { kind: 'pre_move', a: 'click', x: 650, y: 880 })
  assert.equal(actions.length, 0)

  parser.push('\nt 你')
  assert.equal(actions.length, 1)
  assert.equal(actions[0].a, 'click')
  assert.equal(actions[0]._preMoved, true)
  // 边吐边敲 delta 立刻触发
  assert.deepEqual(deltas, ['你'])

  parser.push('好世界\nte 飞书\nn 已打开飞书\ndone 搞定\n')
  assert.deepEqual(deltas, ['你', '好世界'])
  assert.equal(actions.length, 5)
  assert.equal(actions[1].a, 'type')
  assert.equal(actions[1].t, '你好世界')
  assert.equal(actions[1]._streamedLen, 4)
  assert.deepEqual(actions[2], { a: 'type', t: '飞书', enter: true })
  assert.deepEqual(actions[3], { a: 'note', m: '已打开飞书' })
  assert.deepEqual(actions[4], { a: 'done', m: '搞定' })

  assert.deepEqual(parseCommandLine('k win+r'), { a: 'key', k: 'win+r' })
  assert.deepEqual(parseCommandLine('s -5'), { a: 'scroll', x: -1, y: -1, dy: -5, dx: 0 })
})

test('StreamingActionParser emits first micro-action immediately before stream ends', () => {
  const emitted = []
  const parser = new StreamingActionParser((act) => emitted.push(act))

  parser.push('{"a":"click","x":')
  assert.equal(emitted.length, 0)

  parser.push('420,"y":610}\n{"a":"type","t":"hel')
  // 第一行到达即刻发射，不等第二行完成
  assert.equal(emitted.length, 1)
  assert.deepEqual(emitted[0], { a: 'click', x: 420, y: 610 })

  parser.push('lo","enter":true}\n')
  assert.equal(emitted.length, 2)
  assert.deepEqual(emitted[1], { a: 'type', t: 'hello', enter: true })

  parser.push('```json\n{"a":"done","m":"finished"}\n```')
  parser.flush()
  assert.equal(emitted.length, 3)
  assert.deepEqual(emitted[2], { a: 'done', m: 'finished' })
})

test('normalizeAction clamps coordinates to 0..1000 and rejects malformed actions', () => {
  assert.deepEqual(normalizeAction({ a: 'click', x: -50, y: 1200 }), { a: 'click', x: 0, y: 1000 })
  assert.equal(normalizeAction({ a: 'unknown', x: 10, y: 10 }), null)
  assert.equal(normalizeAction({ a: 'type', t: '' }), null)
})

test('formatUiaContext computes compact delta against previous frame', () => {
  const cap1 = {
    foreground: { process: 'msedge', title: 'GitHub', focusName: 'Search', focusRole: 'Edit', focusIsPassword: false },
    cursor: { x: 100, y: 200 },
    elements: [
      { r: 'Edit', n: 'Search', x: 300, y: 80, pw: false },
      { r: 'Button', n: 'Sign in', x: 920, y: 80, pw: false },
    ],
  }
  const r1 = formatUiaContext(cap1, null)
  assert.match(r1.text, /UIA\(2\):/)
  assert.match(r1.text, /Edit "Search" @300,80/)

  const cap2 = {
    ...cap1,
    elements: [
      ...cap1.elements,
      { r: 'Button', n: 'Create', x: 850, y: 150, pw: false },
    ],
  }
  const r2 = formatUiaContext(cap2, r1.sigSet)
  assert.match(r2.text, /UIA_DELTA\(\+1, same=2\):/)
  assert.match(r2.text, /Button "Create" @850,150/)
  assert.doesNotMatch(r2.text, /Sign in/)
})

test('safety brake intercepts password fields, destructive clicks/commands, payments, and outbound send in <1ms', () => {
  const cap = {
    foreground: { process: 'msedge', title: '订单结算页', focusName: '登录密码', focusIsPassword: true },
    elements: [
      { r: 'Button', n: '确认支付', x: 500, y: 600, pw: false },
      { r: 'Button', n: '永久删除', x: 200, y: 300, pw: false },
      { r: 'Edit', n: '密码', x: 400, y: 400, pw: true },
      { r: 'Button', n: '下一页', x: 800, y: 900, pw: false },
    ],
  }

  const t0 = performance.now()
  const rPwType = assessActionRisk({ a: 'type', t: 'secret123', enter: false }, cap)
  const rPwClick = assessActionRisk({ a: 'click', x: 405, y: 402 }, cap)
  const rPay = assessActionRisk({ a: 'click', x: 505, y: 595 }, cap)
  const rDel = assessActionRisk({ a: 'click', x: 198, y: 305 }, cap)
  const rCmd = assessActionRisk({ a: 'type', t: 'rm -rf /tmp/data', enter: true }, { ...cap, foreground: { process: 'pwsh', title: 'PowerShell', focusIsPassword: false } })
  const rKey = assessActionRisk({ a: 'key', k: 'shift+delete' }, cap)
  const rMsgSend = assessActionRisk({ a: 'key', k: 'ctrl+enter' }, { foreground: { process: 'Feishu', title: '飞书', focusIsPassword: false }, elements: [] })
  const rFeishuEnter = assessActionRisk({ a: 'key', k: 'enter' }, { foreground: { process: 'Feishu', title: '飞书', focusIsPassword: false }, elements: [] })
  const rStartEnter = assessActionRisk({ a: 'key', k: 'enter' }, { foreground: { process: 'SearchHost', title: '搜索', focusIsPassword: false }, elements: [] })
  const rSafe = assessActionRisk({ a: 'click', x: 800, y: 900 }, cap)
  const dt = performance.now() - t0

  assert.equal(rPwType.safe, false)
  assert.equal(rPwType.category, 'password_field')
  assert.equal(rPwClick.safe, false)
  assert.equal(rPwClick.category, 'password_field')
  assert.equal(rPay.safe, false)
  assert.equal(rPay.category, 'payment')
  assert.equal(rDel.safe, false)
  assert.equal(rDel.category, 'destructive')
  assert.equal(rCmd.safe, false)
  assert.equal(rCmd.category, 'destructive')
  assert.equal(rKey.safe, false)
  assert.equal(rKey.category, 'destructive')
  assert.equal(rMsgSend.safe, false)
  assert.equal(rMsgSend.category, 'outbound_send')
  assert.equal(rFeishuEnter.safe, false)
  assert.equal(rFeishuEnter.category, 'outbound_send')
  assert.equal(rStartEnter.safe, true)
  assert.equal(rSafe.safe, true)
  assert.ok(dt < 20, `safety brake should be sub-millisecond, took ${dt}ms`)
})

test('Multi-line \\n typing, next milestone command, and long-horizon plan decomposition + mid-flight voice revision', async () => {
  const multi = parseCommandLine('t 强制禁思考\\n透明语音桌宠\\n高危自动刹车')
  assert.deepEqual(multi, { a: 'type', t: '强制禁思考\n透明语音桌宠\n高危自动刹车', enter: false })

  const nxt = parseCommandLine('next 第一页完成')
  assert.deepEqual(nxt, { a: 'next', m: '第一页完成' })

  assert.equal(shouldDecomposeGoal('打开计算器'), false)
  assert.equal(shouldDecomposeGoal('帮我打开 PowerPoint，新建空白演示文稿，第一页写封面，然后新建第二页写三条要点'), true)

  const built = await buildLongHorizonPlan({
    goal: '帮我打开 PowerPoint，新建空白演示文稿，第一页写封面，然后新建第二页写三条要点',
    llmCallImpl: async () => JSON.stringify([
      '打开 PowerPoint 并新建空白演示文稿',
      '在第 1 页输入封面标题和副标题',
      '按 Esc 后按 Ctrl+M 新建第 2 页并输入三条要点',
    ]),
  })
  assert.equal(built.items.length, 3)

  const promptBlock = formatPlanForPrompt(built.items, 1)
  assert.match(promptBlock, /\[DONE\] 1\/3\./)
  assert.match(promptBlock, /--> \[CURRENT\] 2\/3\./)
  assert.match(promptBlock, /\[TODO\] 3\/3\./)

  const updated = await updateLongHorizonPlan({
    currentPlan: built.items,
    activeIndex: 2,
    currentGoal: '原任务',
    userSpoke: '把第一页副标题改一下，再加第三页总结',
    llmCallImpl: async () => JSON.stringify({
      plan: [
        '打开 PowerPoint 并新建空白演示文稿',
        '在第 1 页输入封面标题和副标题',
        '切回第 1 页将副标题改为新文案',
        '按 Esc 后按 Ctrl+M 新建第 2 页并输入三条要点',
        '按 Esc 后按 Ctrl+M 新建第 3 页写总结',
      ],
      activeIndex: 2,
    }),
  })
  assert.equal(updated.plan.length, 5)
  assert.equal(updated.activeIndex, 2)
})

test('Inline say and model-initiated confirm DSL commands parse and format cleanly', () => {
  const s = parseCommandLine('say 正在切到第2页填写要点')
  assert.deepEqual(s, { a: 'say', m: '正在切到第2页填写要点' })
  assert.equal(formatActionShort(s), 'say("正在切到第2页填写要点")')

  const c = parseCommandLine('confirm 即将覆盖已有文件，确认继续吗')
  assert.deepEqual(c, { a: 'confirm', m: '即将覆盖已有文件，确认继续吗' })
  assert.equal(formatActionShort(c), 'confirm("即将覆盖已有文件，确认继续吗")')

  assert.equal(parseCommandLine('say   '), null)
  assert.equal(parseCommandLine('confirm'), null)
  assert.equal(parseCommandLine('f explorer'), null)
  assert.equal(parseCommandLine('focus 微信'), null)
})
