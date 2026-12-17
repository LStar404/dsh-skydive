# ⚡ dsh-skydive

[English](README.md) | [简体中文](README.zh-CN.md)

An ultra-low-latency, Skydive-style Windows desktop computer-use and voice desktop-pet plugin for **DeepSeek Harness (`dsh >= 0.2.0-rc.1`)**.

Built with **zero external npm dependencies**, hardcoded **Thinking OFF** (`reasoningEffort: 'off'`) for minimal TTFT, a resident Win32 native C# daemon, a hardware-composited OS-level transparent desktop pet companion, full natural-language voice steering with 20ms local VAD barge-in, and `<1ms` local high-risk safety braking.

<p align="center">
  <img src="assets/pet/pet-inspect.png" width="110" alt="Inspecting / Running" />
  <img src="assets/pet/pet-happy.png" width="110" alt="Standby / Completed" />
  <img src="assets/pet/pet-ask.png" width="110" alt="Awaiting Confirmation / Paused" />
  <img src="assets/pet/pet-dizzy.png" width="110" alt="Stopped / Failed" />
</p>

## ✨ Highlights

1. **Strictly Thinking OFF (`reasoningEffort: 'off'`)**
   - Calls DSH's native `ctx.llm.stream({ reasoningEffort: 'off' })`, which maps to `thinking: { type: 'disabled' }` under the hood — zero extra API keys, zero chain-of-thought latency overhead, and **zero impact** on your normal DSH chat thinking settings.
2. **Minimalist Streaming Micro-Actions & Overlap Execution**
   - Uses a compact single-line text DSL (`c 650 880`, `t hello`, `f notepad`, `w 1500`) instead of verbose JSON tool calls.
   - Executes actions while tokens are still streaming (`begin` cursor pre-positioning + `delta` live typing), paired with background frame prefetching, objective `LockBits` pixel diff, 1:1 native zoom inset, and UIA focus text readback verification.
3. **Resident Native Windows C# Daemon (`SkydiveNative.cs`)**
   - Zero npm dependencies — automatically compiled on first run via Windows built-in `.NET 4.x csc.exe` into content-hashed immutable binaries (`SkydiveNative-<hash>.exe`).
   - Parallel GDI `StretchBlt` capture + UIA control tree extraction, native DPI-aware `SendInput` (normalized `0..1000` coordinates + Unicode text input), system-tray window wakeup + exact-match app launching with AI ambiguity resolution, and low-level `WH_KEYBOARD_LL` / `WH_MOUSE_LL` instant preemption (`Esc` / `Ctrl+Shift+Space` / physical mouse takeover).
4. **OS-Level Transparent Desktop Pet + Floating Speech Bubble**
   - Rendered via Win32 `UpdateLayeredWindow` (32-bit per-pixel alpha, DWM hardware-composited, zero flicker, click-through transparent edges).
   - Draggable **anywhere on the Windows desktop** above Feishu, Chrome, Steam, or your wallpaper (`WS_EX_NOACTIVATE` so clicking buttons never steals keyboard focus; `WDA_EXCLUDEFROMCAPTURE` so it stays completely invisible to Skydive's own screenshots).
5. **Full Natural-Language Voice Control (Zero Keywords)**
   - **20ms local Web Audio Energy VAD**: triggers instant `barge-in` after ~160ms of speech (aborting in-flight LLM streams and releasing held inputs) with a generous 900ms pause hangover (up to 30s utterances) plus a one-click `⚡ Done` flush button.
   - **Local SenseVoiceSmall + Auto Fallback**: plugs directly into DSH's built-in `ctx.speechToText` (`sensevoice-local` INT8 ONNX worker, auto-falling back to any ready DSH ASR provider until local weights are downloaded, or an optional custom local ASR HTTP endpoint).
   - **No magic keywords**: speak full natural instructions when idle to launch immediately; speak naturally mid-flight or during high-risk confirmation (e.g., *"Don't send yet, change the time to 2:30 PM"* or *"Sure, send it and minimize the window"*) — interpreted in ~350ms by text-only `deepseek-flash (thinking=off)`.
6. **`<1ms` High-Risk Auto-Brake & Windows UIPI Awareness**
   - Pure local rules instantly pause on password fields (`IsPassword`), destructive actions/commands (`Shift+Delete`, `rm -rf`, permanent delete/format), payments/transfers, and outbound messaging sends, prompting in the floating desktop pet bubble for voice or one-click approval (fail-closed if offline).
   - Detects Administrator-elevated windows (Windows UIPI) in `<0.1ms` and pauses cleanly with user guidance instead of wasting steps against OS privilege isolation.

## 📦 Installation

### Option 1: Install from GitHub in DeepSeek Harness (Recommended)

```bash
dsh plugin add github:anfreshman/dsh-skydive
```

Or in **DeepSeek Harness Desktop**: open **Plugins → Add Plugin**, paste `github:anfreshman/dsh-skydive`, and restart DSH.

> **Optional local voice pack**: to enable offline local SenseVoiceSmall ONNX transcription, make sure `@deepseek-ai/dsh-experimental-voice-input-bundle` is enabled in your DSH profile bundles (automatically added when using `npm run install:dsh`).

### Option 2: Local Development Mount

```bash
git clone https://github.com/anfreshman/dsh-skydive.git
cd dsh-skydive

# 1. Run test suite (21 unit + integration + native smoke tests)
npm test

# 2. Benchmark local screen capture + parallel UIA latency
npm run bench

# 3. Check Node / .NET / DSH environment
npm run doctor

# 4. Auto-backup and link into ~/.dsh/profiles/{desktop,web}
npm run install:dsh
```

After linking locally, run `pnpm install` once inside your DSH profile directory and restart DeepSeek Harness.

## 🚀 Usage

- **Wake the Voice Desktop Pet**: click **`⚡ Skydive`** in the bottom-left sidebar footer (or click **`🎤 Voice`** on the `dsh-soul-fish` corner pet if installed — both share coordinates and hand off automatically without overlapping).
- **Talk Naturally**: speak your full task directly — no trigger words required. Interrupt at any moment by speaking, moving the mouse, or pressing **`Esc` / `Ctrl+Shift+Space`**.
- **Desktop Pet Controls**:
  - **Left-drag** the whale-girl or bubble: move anywhere across your Windows desktop (multi-monitor safe).
  - **Left-click** the whale-girl: toggle microphone listening.
  - **Right-click** the whale-girl (or click `—`): collapse to a compact floating pet widget (auto-expands when speaking, running, or requesting confirmation).
  - **Click `⚙`** (or right-click sidebar `⚡ Skydive`): open the detailed telemetry / benchmark / settings console.
- **Native DSH Tools** (available in any chat):
  - `skydive_run` — run a desktop automation task (Thinking OFF, safety brake ON by default)
  - `skydive_stop` — immediately abort the active run
  - `skydive_status` — inspect live state, per-step millisecond latency breakdown, and pending approvals
  - `skydive_observe` — capture current foreground window and compact interactive UIA tree without acting

## 🗂️ Architecture

```text
DSH Client (20ms VAD + Voice UI) ──POST /skydive/*──▶ DSH Host Plugin (Cordis)
                                                         ├── lib/engine.js       (1-turn state machine + overlap queue + UIPI guard)
                                                         ├── lib/llm-fast.js     (ctx.llm.stream with reasoningEffort='off')
                                                         ├── lib/voice.js        (SenseVoiceSmall STT + zero-keyword semantic router)
                                                         ├── lib/protocol.js     (minimalist line DSL + token begin/delta parser)
                                                         ├── lib/safety.js       (<1ms local high-risk safety brake)
                                                         ├── lib/http.js         (/skydive/* REST + SSE + static pet sprites)
                                                         ├── lib/tools.js        (4 native DSH tools)
                                                         └── lib/native-bridge.js ◀──NDJSON──▶ native/SkydiveNative.cs
                                                                                                 ├── Parallel GDI StretchBlt + LockBits diff + UIA
                                                                                                 ├── Native SendInput + Tray/Shortcut focus
                                                                                                 ├── WH_KEYBOARD_LL / WH_MOUSE_LL preemption
                                                                                                 └── UpdateLayeredWindow OS Desktop Pet
```

## 📋 Requirements

- **OS**: Windows 10 / 11 (x64) with built-in `.NET Framework 4.x` (`csc.exe`)
- **Runtime**: Node.js `>= 22`
- **Host**: DeepSeek Harness (`dsh >= 0.2.0-rc.1`)

## 📄 License

[MIT](LICENSE) © 2026 anfreshman
