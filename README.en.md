# ⚡ dsh-skydive

[简体中文](README.md) | [English](README.en.md)

An ultra-low-latency, Skydive-style Windows desktop computer-use and OS-level voice desktop-pet plugin for **DeepSeek Harness (`dsh >= 0.2.0-rc.1`)**.

Built with **zero external npm dependencies**, hardcoded **Thinking OFF** (`reasoningEffort: 'off'`) for minimal TTFT, a pure visual-understanding + native mouse/keyboard paradigm, a resident Win32 native C# daemon, a hardware-composited transparent whale-girl desktop pet, a dual-layer sub-pixel Win32 HUD & freehand screen-circle overlay, Soft Barge-in full natural-language voice steering, a long-horizon milestone planner, and `<1ms` local high-risk safety braking.

<p align="center">
  <img src="assets/demo/dsh-skydive-preview.gif" width="760" alt="dsh-skydive Intro Demo" />
  <br />
  <sub><a href="assets/demo/dsh-skydive-intro.mp4">🎬 Watch / Download 720p 30fps HD Intro Video (MP4)</a></sub>
</p>

<p align="center">
  <img src="assets/pet/pet-inspect.png" width="96" alt="Inspecting / Running" />
  <img src="assets/pet/pet-happy.png" width="96" alt="Standby / Completed" />
  <img src="assets/pet/pet-ask.png" width="96" alt="Awaiting Confirmation / Paused" />
  <img src="assets/pet/pet-dizzy.png" width="96" alt="Stopped / Failed" />
</p>

## ✨ Highlights

1. **Strictly Thinking OFF (`reasoningEffort: 'off'`)**
   - Calls DSH's native `ctx.llm.stream({ reasoningEffort: 'off' })`, which maps to `thinking: { type: 'disabled' }` under the hood — zero extra API keys, zero chain-of-thought latency overhead, and **zero impact** on your normal DSH chat thinking settings.
2. **Minimalist Streaming Micro-Actions & Optional Dexter-1 Dual-Brain Motor**
   - Uses a compact single-line text DSL (`c 650 880`, `t hello`, `k win+e`, `d x1 y1 x2 y2`, `say Filling slide 2`, `confirm Overwrite file?`, `replan Login modal blocking`, `next`) instead of verbose JSON tool calls or brittle black-box window macros.
   - Adopts key real-time VLA reliability patterns inspired by `Steelman-Labs/dexter`: strict **`BatchStatus.HELD`** failure cut-off (prevents later `type`/`enter` commands from misfiring when an earlier step fails), **rolling `CURSOR_TRAIL` + proactive 1:1 cursor zoom**, **appendable `TASK_NOTES` preferences (`n +<pref>`)**, and instant **`replan`** on blocked subgoals.
   - **Optional System-1 / System-2 Dual-Brain Acceleration (`Dexter-1 0.8B`)**: zero-dependency native `vla_protocol v106` client (`lib/dexter-motor.js` + `lib/msgpack-lite.js`) over WebSocket (`ws://127.0.0.1:8765/ws`). The DSH Brain emits semantic `p <target>` batches alongside typing/hotkeys while a local CUDA `Dexter-1 0.8B` motor cortex drives the mouse at **~134ms / 5Hz with 30Hz smooth playback**.
   - **Long-Horizon Milestone Planner (`lib/planner.js`)**: breaks complex multi-step workflows (e.g., creating multi-slide PowerPoint decks) into a `[DONE] / --> [CURRENT] / [TODO]` checklist with live mid-flight voice plan revision.
3. **Dual-Layer Sub-Pixel Win32 Screen Overlay (Action HUD + Interactive Screen Circling)**
   - **AI Visual Feedback HUD**: draws tight-bounds click ripples and drag arrows (`~0.5ms` render, `0.1ms` async hot-path dispatch) with `WDA_EXCLUDEFROMCAPTURE` enabled (**0 pixel leakage** into AI screenshots).
   - **Interactive Freehand Screen Annotation (`✏️ 屏幕画圈`)**: draw red circles or arrows directly over any live app; releases cleanly back into click-through mode with `WDA_NONE` (measured **0.15px average error** at 2560×1600 @ 150% DPI) while also injecting normalized bounding-box coordinates into the next prompt.
4. **OS-Level Transparent Desktop Pet + Floating Speech Bubble**
   - Rendered via Win32 `UpdateLayeredWindow` (32-bit per-pixel alpha, DWM hardware-composited, zero flicker, click-through transparent edges).
   - Draggable **anywhere on the Windows desktop** above Feishu, Chrome, Steam, or your wallpaper (`WS_EX_NOACTIVATE` so clicking buttons never steals keyboard focus; `WDA_EXCLUDEFROMCAPTURE` so it stays completely invisible to Skydive's own screenshots). Supports inline `say` narration straight into the pet bubble with zero extra LLM calls.
5. **Soft Barge-in & Full Natural-Language Voice Control (Zero Keywords)**
   - **20ms local Web Audio VAD + Soft Barge-in**: records and classifies speech asynchronously in the background so ambient noise, coughs, or filler words (`ignore`) cause **0ms interruption** to active tasks; only verified instructions (`stop / retarget / steer`) interrupt and redirect.
   - **Local SenseVoiceSmall + Auto Fallback + Optional External Omni Audio-In**: plugs directly into DSH's built-in `ctx.speechToText` (`~50ms` local INT8 ONNX `sensevoice-local` with seamless auto-fallback until local weights are downloaded), plus optional native 16kHz WAV `input_audio` pass-through (`externalOmniAudio`) for DashScope Qwen3-Omni / vLLM-Omni endpoints.
   - **No magic keywords**: speak full natural instructions when idle to launch immediately; speak naturally mid-flight or during high-risk confirmation (e.g., *"Don't send yet, change the time to 2:30 PM"* or *"Open the resume file on the desktop"*).
6. **`<1ms` High-Risk Auto-Brake, `SKYD` Input Fingerprinting & Windows UIPI Guard**
   - Static local rules + model-initiated `confirm` hard confirmation gate: pauses on password fields (`IsPassword`), destructive commands/clicks, payments, and outbound sends, requiring explicit voice or one-click approval (fail-closed if offline).
   - Stamps all synthetic `SendInput` events with custom `dwExtraInfo = 0x534B5944 ("SKYD")` so low-level hooks ignore only our own inputs — human mouse takeover and `Esc` abort still work seamlessly over RDP, Parsec, RustDesk, and touchpad drivers.
   - Detects Administrator-elevated windows (Windows UIPI) in `<0.1ms` and pauses cleanly with user guidance.

## 📦 Installation

### Option 1: Install from GitHub in DeepSeek Harness (Recommended)

```bash
dsh plugin add github:anfreshman/dsh-skydive
```

Or in **DeepSeek Harness Desktop**: open **Plugins → Add Plugin**, paste `github:anfreshman/dsh-skydive`, and restart DSH.

> **Optional local voice pack**: to enable `~50ms` offline local SenseVoiceSmall ONNX transcription, make sure `@deepseek-ai/dsh-experimental-voice-input-bundle` is enabled in your DSH profile bundles (automatically added when using `npm run install:dsh`), then click **`⬇ 本地语音`** once on the pet to prepare local weights.

### Option 2: Local Development Mount

```bash
git clone https://github.com/anfreshman/dsh-skydive.git
cd dsh-skydive

# 1. Run full test suite (29 unit + integration + live sub-pixel overlay & native smoke tests)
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

- **Wake the Voice Desktop Pet**: click **`⚡ Skydive`** in the bottom-left sidebar footer (or click **`🎤语音操控`** on the `dsh-soul-fish` corner pet if installed — both share coordinates and hand off automatically without overlapping).
- **Talk Naturally**: speak your full task directly — no trigger words required. Interrupt at any moment by speaking a real instruction, moving the mouse, or pressing **`Esc` / `Ctrl+Shift+Space`**.
- **Desktop Pet Controls**:
  - **Click `✏️ 屏幕画圈`**: freehand-circle any region directly on your desktop; releases automatically into click-through mode so AI sees your mark immediately (right-click undo, `Esc` clear).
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
DSH Client (20ms Soft-VAD + Voice UI) ──POST /skydive/*──▶ DSH Host Plugin (Cordis)
                                                             ├── lib/engine.js       (1-turn state machine + BatchStatus.HELD + cursor trail + HUD)
                                                             ├── lib/planner.js      (long-horizon checklist + replan + live voice revision)
                                                             ├── lib/dexter-motor.js (optional System-1 Dexter-1 0.8B vla_protocol v106 client)
                                                             ├── lib/msgpack-lite.js (zero-dependency RFC MessagePack encoder/decoder)
                                                             ├── lib/llm-fast.js     (ctx.llm.stream Thinking OFF + Omni audio-in)
                                                             ├── lib/voice.js        (SenseVoiceSmall STT + zero-keyword semantic router)
                                                             ├── lib/protocol.js     (minimalist line DSL + say/confirm/next parser)
                                                             ├── lib/safety.js       (<1ms local high-risk safety brake)
                                                             ├── lib/http.js         (/skydive/* REST + SSE + overlay + pet assets)
                                                             ├── lib/tools.js        (4 native DSH tools)
                                                             └── lib/native-bridge.js ◀──NDJSON──▶ native/SkydiveNative.cs
                                                                                                     ├── Parallel GDI StretchBlt + LockBits + UIA
                                                                                                     ├── Native SendInput (SKYD tag) + LL hooks
                                                                                                     ├── UpdateLayeredWindow OS Desktop Pet
                                                                                                     └── Dual-layer Sub-Pixel HUD & Freehand Overlay
```

## 📋 Requirements

- **OS**: Windows 10 / 11 (x64) with built-in `.NET Framework 4.x` (`csc.exe`)
- **Runtime**: Node.js `>= 22`
- **Host**: DeepSeek Harness (`dsh >= 0.2.0-rc.1`)

## 📄 License

[MIT](LICENSE) © 2026 anfreshman
