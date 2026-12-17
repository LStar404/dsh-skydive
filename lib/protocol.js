/**
 * protocol.js —— 逐行极简纯文本微指令协议（Skydive 风格 DSL）+ Token 级 begin/delta 抢跑解析器
 *
 * 相比 JSON Tool Call / NDJSON：
 *   - 单条点击从 ~14 tokens 压到 4~5 tokens（`c 650 880`）
 *   - 支持 `begin` 坐标预移动（收到完整坐标即飞鼠标，不等换行）
 *   - 支持 `delta` 边吐边敲（`t 你好` 在 token 到达瞬间流式敲入输入框）
 *   - 支持 `n <简短笔记>` 更新 320 字 VFS 工作记忆槽，支撑几十步长任务不失忆
 *   - 仍向后兼容标准 JSON 行（`{"a":...}`），保证零容错退化
 */

export const SYSTEM_PROMPT = `You are Skydive, an ultra-fast Windows desktop control engine.
Output ONLY minimalist plain-text commands, ONE per line. No prose, no markdown fences, no JSON.

Coordinates: normalized integers x y in 0..1000 relative to the captured monitor (0,0 = top-left, 1000,1000 = bottom-right).

Commands (one per line):
c x y               # left click
dc x y              # double click
rc x y              # right click
m x y               # move cursor
d x1 y1 x2 y2       # drag
s dy                # scroll vertical (negative=down, positive=up); or: s x y dy
t <text>            # type text (no enter; use \n inside text for multi-line bullet lists)
te <text>           # type text AND press enter
k <combo>           # key/hotkey: enter, tab, esc, win, win+e, win+r, alt+tab, ctrl+l, ctrl+k, ctrl+a, ctrl+m, ctrl+b, backspace
w <ms>              # smart wait (auto-wakes early as soon as window/page changes; up to 4000ms for slow loading)
n +<pref/fact>      # APPEND a persistent user preference/fact to TASK_NOTES (e.g. "n +所有标题用36号字"); use "n <note>" for scratch note
say <short status>  # optional brief Chinese status line for the floating desktop pet bubble (zero latency)
confirm <reason>    # pause & ask user for explicit voice/click confirmation before an ambiguous or irreversible action
replan <reason>     # current subgoal is blocked/impossible on this screen (modal/login/missing UI) — immediately replan or ask user!
next <short note>   # mark CURRENT_SUBGOAL visually complete on the current screenshot and advance PLAN to the next item
done <summary>      # ENTIRE goal achieved (ONLY emit alone after you SEE the final result on the current screenshot)
fail <reason>       # cannot proceed

Rules:
1. Pure visual understanding + mouse/keyboard control:
   - To open or switch to an app: click its icon directly on the taskbar, system tray, or desktop if visible; otherwise press "k win", wait briefly ("w 300"), type the app name ("t <app>"), and visually inspect the Start Menu results before clicking or pressing Enter!
   - To open File Explorer: press "k win+e" (or click the folder icon on the taskbar). To run a built-in utility (notepad, calc, cmd), you may also press "k win+r".
   - If an app is listed in TRAY_RUNNING, click its icon in the bottom-right system tray (or the "^" overflow arrow near the clock).
2. When PLAN is present, work ONLY on --> [CURRENT] (CURRENT_SUBGOAL). NEVER repeat any [DONE] item (e.g. NEVER press ctrl+n again after the document is already created, and NEVER re-type Slide 1 onto Slide 2!). As soon as you SEE CURRENT_SUBGOAL completed on the screenshot, emit "next" alone! If blocked or UI differs unexpectedly, emit "replan <reason>" immediately instead of blindly retrying.
3. A red crosshair (+) marks the current cursor position; CURSOR_TRAIL shows recent cursor positions. A yellow-bordered inset (when present in a top corner) is a 1:1 native zoom view around the cursor for reading tiny text/targets — NEVER click inside the yellow inset.
4. NEVER prepend a useless "w" before normal actions. Only emit a standalone "w 1500" or "w 2500" when the screen is visibly still loading; it auto-wakes when pixels change.
5. In presentation/document editors (PowerPoint/WPS/Word/Docs):
   - On an EMPTY placeholder (e.g. "单击此处添加标题" / "单击此处添加文本" / "Click to add title"): NEVER press "k ctrl+a" (Ctrl+A on an empty slide placeholder selects ALL shapes and blocks typing!). Simply click inside the placeholder and directly emit "t <text>".
   - ONLY press "k ctrl+a" before typing when replacing EXISTING non-empty text you already see inside the box.
   - To add a new slide in PowerPoint/WPS, press "k esc" (twice if needed to deselect shapes) then "k ctrl+m".
   - For multi-line bullet lists inside one box, use \n inside a single "t" command (e.g. "t Item 1\nItem 2\nItem 3").
6. NEVER emit "done" or "next" in the same turn as "w", "c", "t", or "k". Before emitting "next" or "done", ACTUALLY READ the rendered text on the current screenshot — if the placeholder ("单击此处添加标题" etc.) is still empty or the target text is NOT visibly drawn on screen, DO NOT emit "next" or "done"!
7. Check TYPE_VERIFY: if it reports FAILED_NO_VISUAL_OR_FOCUS_CHANGE, your text did NOT enter the box — click the true text box and re-type.
8. STRICTLY OBEY FORBIDDEN_ALREADY_FAILED: NEVER repeat any coordinate or action listed there.`

export const SYSTEM_PROMPT_DEXTER = `You are Skydive System-2 Brain paired with a real-time 5-FPS local Dexter-1 0.8B visual-motor hand (System-1).
Output ONLY minimalist plain-text commands, ONE per line. No prose, no markdown fences, no JSON.

Commands (one per line):
p <pointer task>    # DELEGATE mouse click/double-click/right-click/drag/scroll to the 134ms local Dexter-1 VLA hand! Be concrete & specific (e.g. "p Click the Search box at top left", "p Drag the volume slider to the right")
t <text>            # type text directly (Dexter-1 only controls the mouse; Brain emits typing & hotkeys)
te <text>           # type text AND press enter
k <combo>           # key/hotkey: enter, tab, esc, win, win+e, win+r, alt+tab, ctrl+l, ctrl+a, ctrl+m, backspace
c x y               # fallback direct click (0..1000) only if needed
w <ms>              # smart wait (auto-wakes on screen change)
n +<pref/fact>      # append persistent preference/fact to TASK_NOTES
say <short status>  # brief Chinese status for the desktop pet bubble
confirm <reason>    # pause for explicit user confirmation before irreversible/ambiguous actions
replan <reason>     # current subgoal is blocked/impossible — replan or ask user immediately
next <short note>   # mark CURRENT_SUBGOAL visually complete on screenshot and advance PLAN
done <summary>      # ENTIRE goal visually verified complete
fail <reason>       # cannot proceed

Rules:
1. Prefer "p <short concrete visual instruction>" for ALL mouse clicking, dragging, and scrolling! You may batch a "p" followed by "t"/"k" (e.g. "p Click the search bar" then "te Baldur's Gate") — if "p" reports impossible, the batch automatically holds (BatchStatus.HELD) so later typing never misfires.
2. Keep each "p" instruction atomic (1 concrete visual target, 5-15 words). Never ask "p" to type text.
3. Work ONLY on --> [CURRENT] when PLAN is present. Emit "next" alone once visually verified, or "replan <reason>" if blocked.`

const VALID_ACTIONS = new Set([
  'pointer',
  'click',
  'double_click',
  'right_click',
  'move',
  'drag',
  'scroll',
  'type',
  'key',
  'wait',
  'note',
  'say',
  'confirm',
  'replan',
  'next',
  'done',
  'fail',
  'ask',
])

const ALIAS_MAP = {
  p: 'pointer',
  ptr: 'pointer',
  pointer: 'pointer',
  c: 'click',
  click: 'click',
  dc: 'double_click',
  dclick: 'double_click',
  double_click: 'double_click',
  rc: 'right_click',
  rclick: 'right_click',
  right_click: 'right_click',
  m: 'move',
  move: 'move',
  d: 'drag',
  drag: 'drag',
  s: 'scroll',
  scroll: 'scroll',
  t: 'type',
  type: 'type',
  text: 'type',
  te: 'type_enter',
  k: 'key',
  key: 'key',
  hotkey: 'key',
  press: 'key',
  w: 'wait',
  wait: 'wait',
  sleep: 'wait',
  n: 'note',
  note: 'note',
  say: 'say',
  confirm: 'confirm',
  replan: 'replan',
  impossible: 'replan',
  next: 'next',
  step_done: 'next',
  done: 'done',
  fail: 'fail',
  ask: 'ask',
}

const clampCoord = (v) => {
  const n = Math.round(Number(v))
  if (!Number.isFinite(n)) return null
  return Math.max(0, Math.min(1000, n))
}

export function normalizeAction(raw) {
  if (!raw || typeof raw !== 'object') return null
  const a = String(raw.a ?? raw.action ?? '').trim().toLowerCase()
  if (!VALID_ACTIONS.has(a)) return null

  if (a === 'click' || a === 'double_click' || a === 'right_click' || a === 'move') {
    const x = clampCoord(raw.x)
    const y = clampCoord(raw.y)
    if (x === null || y === null) return null
    return {
      a,
      x,
      y,
      ...(raw.button ? { button: String(raw.button) } : {}),
    }
  }

  if (a === 'drag') {
    const x1 = clampCoord(raw.x1)
    const y1 = clampCoord(raw.y1)
    const x2 = clampCoord(raw.x2)
    const y2 = clampCoord(raw.y2)
    if (x1 === null || y1 === null || x2 === null || y2 === null) return null
    return { a, x1, y1, x2, y2, steps: Math.max(4, Math.min(20, Number(raw.steps) || 8)) }
  }

  if (a === 'scroll') {
    const dy = Number.isFinite(Number(raw.dy)) ? Math.max(-20, Math.min(20, Math.round(Number(raw.dy)))) : -3
    const dx = Number.isFinite(Number(raw.dx)) ? Math.max(-20, Math.min(20, Math.round(Number(raw.dx)))) : 0
    const x = raw.x !== undefined ? clampCoord(raw.x) : -1
    const y = raw.y !== undefined ? clampCoord(raw.y) : -1
    return { a, x: x ?? -1, y: y ?? -1, dy, dx }
  }

  if (a === 'type') {
    const t = String(raw.t ?? raw.text ?? '')
    if (!t) return null
    return { a, t, enter: Boolean(raw.enter) }
  }

  if (a === 'key') {
    const k = String(raw.k ?? raw.combo ?? raw.key ?? '').trim()
    if (!k) return null
    return { a, k }
  }

  if (a === 'wait') {
    const ms = Math.max(20, Math.min(4000, Math.round(Number(raw.ms) || 300)))
    return { a, ms }
  }

  if (a === 'pointer' || a === 'say' || a === 'confirm' || a === 'replan') {
    const m = String(raw.m ?? raw.instruction ?? raw.message ?? raw.reason ?? raw.text ?? '').trim()
    if (!m) return null
    return { a, m }
  }

  if (a === 'note' || a === 'next' || a === 'done' || a === 'fail' || a === 'ask') {
    return { a, m: String(raw.m ?? raw.message ?? raw.reason ?? raw.text ?? '').trim() }
  }

  return null
}

/**
 * 解析单行极简纯文本命令（同时向后兼容 JSON 行）
 */
export function parseCommandLine(rawLine) {
  const trimmed = String(rawLine ?? '').trim()
  if (!trimmed || trimmed.startsWith('```') || trimmed.startsWith('#')) return null

  // 向后兼容 JSON 行
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      return normalizeAction(JSON.parse(trimmed))
    } catch {
      return null
    }
  }

  const sp = trimmed.search(/\s/)
  const head = (sp < 0 ? trimmed : trimmed.slice(0, sp)).toLowerCase()
  const rest = sp < 0 ? '' : trimmed.slice(sp + 1).trim()
  const mapped = ALIAS_MAP[head]
  if (!mapped) return null

  if (mapped === 'click' || mapped === 'double_click' || mapped === 'right_click' || mapped === 'move') {
    const nums = rest.match(/-?\d+(?:\.\d+)?/g)
    if (!nums || nums.length < 2) return null
    return normalizeAction({ a: mapped, x: Number(nums[0]), y: Number(nums[1]) })
  }

  if (mapped === 'drag') {
    const nums = rest.match(/-?\d+(?:\.\d+)?/g)
    if (!nums || nums.length < 4) return null
    return normalizeAction({
      a: 'drag',
      x1: Number(nums[0]),
      y1: Number(nums[1]),
      x2: Number(nums[2]),
      y2: Number(nums[3]),
    })
  }

  if (mapped === 'scroll') {
    const nums = rest.match(/-?\d+(?:\.\d+)?/g)
    if (!nums || nums.length === 0) return null
    if (nums.length >= 3) {
      return normalizeAction({ a: 'scroll', x: Number(nums[0]), y: Number(nums[1]), dy: Number(nums[2]) })
    }
    return normalizeAction({ a: 'scroll', dy: Number(nums[0]) })
  }

  if (mapped === 'type' || mapped === 'type_enter') {
    // 支持在单行 DSL 中使用 \n 换行输入多行要点（如 PPT 项目符号列表）
    let text = sp < 0 ? '' : trimmed.slice(sp + 1)
    if (!text) return null
    text = text.replace(/\\n/g, '\n')
    return normalizeAction({ a: 'type', t: text, enter: mapped === 'type_enter' })
  }

  if (mapped === 'key') {
    if (!rest) return null
    return normalizeAction({ a: 'key', k: rest.split(/\s+/)[0] })
  }

  if (mapped === 'wait') {
    const nums = rest.match(/\d+/)
    return normalizeAction({ a: 'wait', ms: nums ? Number(nums[0]) : 200 })
  }

  if (mapped === 'pointer' || mapped === 'note' || mapped === 'say' || mapped === 'confirm' || mapped === 'replan' || mapped === 'next' || mapped === 'done' || mapped === 'fail' || mapped === 'ask') {
    return normalizeAction({ a: mapped, m: rest })
  }

  return null
}

/**
 * Token 级流式解析器（支持 begin 预移光标 + delta 边吐边打字 + 逐行命令派发）
 *
 * 兼容旧构造签：`new StreamingActionParser(onAction)` 或 `new StreamingActionParser({ onAction, onBegin, onTypeDelta, canStreamType })`
 */
export class StreamingActionParser {
  constructor(handlers) {
    if (typeof handlers === 'function') {
      this.onAction = handlers
      this.onBegin = null
      this.onTypeDelta = null
      this.canStreamType = () => false
    } else {
      this.onAction = handlers?.onAction || null
      this.onBegin = handlers?.onBegin || null
      this.onTypeDelta = handlers?.onTypeDelta || null
      this.canStreamType = handlers?.canStreamType || (() => false)
    }
    this.buf = ''
    this.actions = []
    this.rawLines = []
    this._lineState = { beginEmitted: false, streamedLen: 0, typeStreaming: false }
  }

  push(delta) {
    if (!delta) return
    this.buf += delta

    let idx
    while ((idx = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, idx)
      this.buf = this.buf.slice(idx + 1)
      this._finalizeLine(line)
      this._lineState = { beginEmitted: false, streamedLen: 0, typeStreaming: false }
    }

    // 对尚未换行的当前行做 Token 级 begin / delta 抢跑
    if (this.buf.length > 0) {
      this._inspectInflightLine(this.buf)
    }
  }

  flush() {
    if (this.buf.trim()) {
      this._finalizeLine(this.buf)
    }
    this.buf = ''
    this._lineState = { beginEmitted: false, streamedLen: 0, typeStreaming: false }
    return this.actions
  }

  _inspectInflightLine(partial) {
    const leadTrim = partial.replace(/^\s+/, '')
    if (!leadTrim || leadTrim.startsWith('{') || leadTrim.startsWith('#') || leadTrim.startsWith('`')) return

    // 1. `begin` 预移动抢跑：一旦解析出 `c 650 880 `（坐标后带空白或已完整），不等换行先预移鼠标
    if (this.onBegin && !this._lineState.beginEmitted) {
      const m = leadTrim.match(/^(c|click|dc|double_click|rc|right_click)\s+(\d{1,4})\s+(\d{1,4})(?:\s|$)/i)
      if (m) {
        const tailSpace = /\s$/.test(leadTrim) || m[3].length >= 3
        if (tailSpace) {
          const x = clampCoord(Number(m[2]))
          const y = clampCoord(Number(m[3]))
          if (x !== null && y !== null) {
            this._lineState.beginEmitted = true
            this.onBegin({ kind: 'pre_move', a: ALIAS_MAP[m[1].toLowerCase()] || 'click', x, y })
          }
        }
      }
    }

    // 2. `delta` 边吐边打字：仅对纯 `t <text>`（不含回车的普通输入）且通过安全预检时启用
    if (this.onTypeDelta && /^t\s+/i.test(leadTrim)) {
      const payload = leadTrim.replace(/^t\s+/i, '')
      if (!this._lineState.typeStreaming) {
        if (payload.length > 0 && this.canStreamType(payload)) {
          this._lineState.typeStreaming = true
        }
      }
      if (this._lineState.typeStreaming && payload.length > this._lineState.streamedLen) {
        // 留出可能命中的危险命令前缀检测（前 6 字符内若含 rm / del / git 暂缓流式）或含 \n 转义时走整行解析
        if (payload.includes('\\') || (this._lineState.streamedLen === 0 && /^(rm\b|del\b|format\b|git\s|drop\b|remove-item)/i.test(payload))) {
          if (this._lineState.streamedLen === 0) {
            this._lineState.typeStreaming = false
          }
          return
        }
        const chunk = payload.slice(this._lineState.streamedLen)
        this._lineState.streamedLen = payload.length
        this.onTypeDelta(chunk)
      }
    }
  }

  _finalizeLine(rawLine) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('```')) return
    this.rawLines.push(trimmed)

    const act = parseCommandLine(trimmed)
    if (!act) return

    if (act.a === 'type' && this._lineState.typeStreaming && this._lineState.streamedLen > 0) {
      if (this.onTypeDelta && act.t.length > this._lineState.streamedLen) {
        const tail = act.t.slice(this._lineState.streamedLen)
        this._lineState.streamedLen = act.t.length
        this.onTypeDelta(tail)
      }
      act._streamedLen = this._lineState.streamedLen
    }
    if ((act.a === 'click' || act.a === 'double_click' || act.a === 'right_click') && this._lineState.beginEmitted) {
      act._preMoved = true
    }
    this.actions.push(act)
    this.onAction?.(act)
  }
}

/**
 * 精简 UIA 控件树格式化 + 与上一帧 Diff
 */
export function formatUiaContext(capture, prevSigSet = null) {
  const fg = capture?.foreground || {}
  const els = Array.isArray(capture?.elements) ? capture.elements : []
  const sigSet = new Set()
  const lines = []
  let unchanged = 0

  for (const el of els) {
    const sig = `${el.r}|${el.n}|${el.x},${el.y}${el.pw ? '|PW' : ''}`
    sigSet.add(sig)
    if (prevSigSet && prevSigSet.has(sig)) {
      unchanged++
      continue
    }
    const pwTag = el.pw ? ' [PASSWORD]' : ''
    lines.push(`${el.r} "${el.n}" @${el.x},${el.y}${pwTag}`)
  }

  const header = `FG:${fg.process || '?'} "${fg.title || ''}" cursor:@${capture?.cursor?.x ?? 0},${capture?.cursor?.y ?? 0}` +
    (fg.focusName ? ` focus:${fg.focusRole || ''}"${fg.focusName}"` : '') +
    (fg.focusText ? ` focusText="${fg.focusText}"` : '') +
    (fg.focusIsPassword ? ' [FOCUS_IS_PASSWORD]' : '')

  const body = prevSigSet
    ? (lines.length ? `UIA_DELTA(+${lines.length}, same=${unchanged}):\n${lines.join('\n')}` : `UIA_DELTA(unchanged=${unchanged})`)
    : (lines.length ? `UIA(${lines.length}):\n${lines.join('\n')}` : 'UIA(0)')

  return {
    text: `${header}\n${body}`,
    sigSet,
  }
}

export function formatActionShort(act) {
  if (!act) return ''
  switch (act.a) {
    case 'click':
    case 'double_click':
    case 'right_click':
    case 'move':
      return `${act.a}(${act.x},${act.y})`
    case 'drag':
      return `drag(${act.x1},${act.y1}->${act.x2},${act.y2})`
    case 'scroll':
      return `scroll(dy=${act.dy},dx=${act.dx})`
    case 'type':
      return `type("${act.t.slice(0, 28)}"${act.enter ? '+enter' : ''})`
    case 'key':
      return `key(${act.k})`
    case 'wait':
      return `wait(${act.ms}ms)`
    case 'pointer':
      return `pointer("${(act.m || '').slice(0, 36)}")`
    case 'note':
      return `note("${(act.m || '').slice(0, 32)}")`
    case 'say':
      return `say("${(act.m || '').slice(0, 32)}")`
    case 'confirm':
      return `confirm("${(act.m || '').slice(0, 36)}")`
    case 'replan':
      return `replan("${(act.m || '').slice(0, 36)}")`
    case 'next':
      return `next("${(act.m || '').slice(0, 32)}")`
    default:
      return `${act.a}(${act.m || ''})`
  }
}
