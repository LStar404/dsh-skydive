# ⚡ dsh-skydive

[简体中文](README.md) | [English](README.en.md)

面向 **DeepSeek Harness (`dsh >= 0.2.0-rc.1`)** 的超低延迟、Skydive 风格 Windows 桌面操控（Computer Use）与系统级语音桌宠原生插件。

全程 **零外部 npm 依赖**，强制 **关闭思考（Thinking OFF）** 压低首字延迟，采用纯粹的「视觉理解 + 原生键鼠」范式，结合常驻 Win32 C# 原生守护进程、硬件合成透明鲸鱼娘桌宠、双层亚像素屏幕 HUD / 手绘画圈标注、Soft Barge-in 零关键字自然语音指挥、长程任务里程碑规划器，以及 `<1ms` 本地高危自动刹车。

<p align="center">
  <img src="assets/demo/dsh-skydive-preview.gif" width="760" alt="dsh-skydive 介绍演示" />
  <br />
  <sub><a href="assets/demo/dsh-skydive-intro.mp4">🎬 点击下载 / 播放 720p 30fps 高清介绍视频 (MP4)</a></sub>
</p>

<p align="center">
  <img src="assets/pet/pet-inspect.png" width="96" alt="盯屏操控 / 聆听中" />
  <img src="assets/pet/pet-happy.png" width="96" alt="待命 / 已完成" />
  <img src="assets/pet/pet-ask.png" width="96" alt="高危确认 / 已暂停" />
  <img src="assets/pet/pet-dizzy.png" width="96" alt="已急停 / 异常" />
</p>

## ✨ 核心特性

1. **强制关闭思考（`reasoningEffort: 'off'`）**
   - 直接调用 DSH 宿主 `ctx.llm.stream({ reasoningEffort: 'off' })`，底层映射为 `thinking: { type: 'disabled' }`——免另配 API Key、跳过全部思维链直降 TTFT 首字延迟，且**绝不影响**你正常 DSH 对话的思考深度配置。
2. **极简流式微指令 + 边吐边执行（纯视觉 + 原生键鼠 / 可选 Dexter-1 双脑）**
   - 采用超紧凑纯文本单行协议（`c 650 880`、`t 你好`、`k win+e`、`d x1 y1 x2 y2`、`say 正在填写第2页`、`confirm 确认覆盖`、`replan 弹出登录框`、`next`）替代冗长 JSON Tool Call，零黑盒切窗猜测。
   - 借鉴 `Steelman-Labs/dexter`：**`BatchStatus.HELD` 严格批次挂起**（同轮任一动作失败/受阻立即截断后续 `type/enter` 防错位误敲）、**最近光标轨迹（`CURSOR_TRAIL`）+ 常驻 1:1 光标放大镜**、**追加式任务偏好笔记（`n +<偏好>` / `TASK_NOTES`）**，以及 **`replan` 遇阻即刻回调大脑重规划**。
   - **可选 System 1 / System 2 双脑加速（`Dexter-1 0.8B`）**：原生零依赖实现 `vla_protocol v106`（MessagePack over WebSocket，`lib/dexter-motor.js`）。开启后 DSH 大脑只发语义级 `p <目标>` 与键盘操作，本机 NVIDIA CUDA 上运行的开源 `Dexter-1 0.8B` 以 **~134ms / 5Hz + 30Hz 平滑轨迹** 接管鼠标点击与拖拽。
   - 内置**长程里程碑规划器（`lib/planner.js`）**：多步复杂任务（如从零制作多页 PPT）自动拆解为 `[DONE] / --> [CURRENT] / [TODO]` 清单，支持执行中途通过语音实时插改/追加步骤。
3. **Win32 双层亚像素屏幕绘制（动作 HUD + 人类手绘画圈）**
   - **AI 动作视觉反馈 HUD**：点击/拖拽时以局部紧致位图（`~0.5ms` 渲染、热路径异步派发 `0.1ms`）实时画出点击波纹与拖拽轨迹箭头，开启 `WDA_EXCLUDEFROMCAPTURE` 对 AI 截屏 **0 像素泄漏**。
   - **人类屏幕画圈标注（`✏️ 屏幕画圈`）**：一键直接在任意软件画面上用鼠标画红圈/箭头，松手即恢复鼠标穿透；开启 `WDA_NONE`（实测 2560×1600 @ 150% DPI 均值误差 **0.15px**），同时将手绘外接框坐标注入 Prompt，实现「视觉红圈 + 坐标」双保险指哪打哪。
4. **Windows 系统级真透明桌面桌宠 + 悬浮气泡**
   - 基于 Win32 `UpdateLayeredWindow` 32 位逐像素抗锯齿合成（DWM 硬件合成零闪烁、透明边缘自动鼠标穿透）。
   - 可自由拖拽到 **Windows 桌面任意位置**，悬浮在飞书、浏览器、Steam 或桌面壁纸之上；启用 `WS_EX_NOACTIVATE` 点击气泡按钮**绝不抢占前台焦点**，启用 `WDA_EXCLUDEFROMCAPTURE` 对 Skydive 自身截屏**完全隐形**；支持模型通过 `say` 边做边播报进度。
5. **Soft Barge-in 乐观打断 + 零关键字自然语音指挥**
   - **20ms 本地能量 VAD + Soft Barge-in**：录音与语义判定在后台并行，随口“嗯”/吐槽/杂音判定为 `ignore` 时对正在执行的任务 **0ms 打断、零卡顿**；仅在确认有效指令（`stop / retarget / steer`）时精准接管。
   - **本地 SenseVoiceSmall 优先 + 自动回退 + 外部 Omni 直通**：直连 DSH 内置 `ctx.speechToText`（优先 ~50ms 本地 INT8 ONNX `sensevoice-local`，未下载前自动回退已就绪 ASR）；外接 DashScope Qwen3-Omni / vLLM-Omni 时还支持 `externalOmniAudio` 原生 16kHz WAV `input_audio` 直通，彻底省去串行 STT。
   - **零关键字作弊**：空闲直接口述完整任务即刻起飞；运行中或高危审批时自然对话（如 *「先别发，把时间改成明天下午两点半」* 或 *「帮我打开桌面上的简历」*），由禁思考 `deepseek-flash` 语义路由处理。
6. **`<1ms` 高危自动刹车、精准 `SKYD` 抢占与 UIPI 权限感知**
   - 静态规则 + 模型主动 `confirm` 双重硬确认门禁：拦截密码框、不可逆删除、支付转账与外发消息，高危审批离线严格 Fail-Closed，绝不误批。
   - `SendInput` 写入专属 `SKYD`（`0x534B5944`）事件指纹，低级键鼠钩子仅放行自身合成事件，即便通过 RDP / Parsec / 触控板操作，动鼠标接管与 `Esc` 急停也 100% 灵敏生效。
   - `<0.1ms` 检测 Windows 管理员高权限窗口（UIPI），避免向提权窗口空发键鼠。

## 📦 安装方式

### 方式一：在 DeepSeek Harness 中直接从 GitHub 安装（推荐）

```bash
dsh plugin add github:anfreshman/dsh-skydive
```

或在 **DeepSeek Harness 桌面端**：进入 **插件 → 添加插件**，输入 `github:anfreshman/dsh-skydive` 安装后重启即可。

> **本地语音提示**：如需启用 ~50ms 离线本地 SenseVoiceSmall ONNX 语音识别，请在 DSH profile 的 `bundles` 中启用 `@deepseek-ai/dsh-experimental-voice-input-bundle`（使用下方 `npm run install:dsh` 会自动挂载），并在桌宠上点一次 **`⬇ 本地语音`** 预热模型。

### 方式二：本地开发挂载

```bash
git clone https://github.com/anfreshman/dsh-skydive.git
cd dsh-skydive

# 1. 运行完整测试套件（29 项单测 + 集成 + 真机亚像素屏幕绘制与原生冒烟测试）
npm test

# 2. 实测本机采屏 + 并行 UIA 耗时
npm run bench

# 3. 检查 Node / .NET / DSH 环境状态
npm run doctor

# 4. 自动备份并挂载到 ~/.dsh/profiles/{desktop,web}
npm run install:dsh
```

本地挂载后在对应 profile 目录执行一次 `pnpm install` 并重启 DeepSeek Harness。

## 🚀 使用方式

- **唤醒语音桌宠**：点击左下角 **`⚡ Skydive`**（如本机同时装了 `dsh-soul-fish`，也可直接点右下角鲸鱼娘悬停条的 **`🎤语音操控`**，两者自动避让无缝交接、绝不重叠）。
- **直接自然说话**：无需记忆任何关键字，像聊天一样说出完整任务即可；执行途中随时开口纠偏/改目标、动鼠标接管，或按 **`Esc` / `Ctrl+Shift+Space`** 急停。
- **桌宠快捷交互**：
  - **点 `✏️ 屏幕画圈`**：直接在当前桌面自由画红圈/箭头，松手即让 AI 看见并恢复鼠标穿透（右键撤销、`Esc` 清空）。
  - **左键拖拽鲸鱼娘或气泡**：自由拖到 Windows 桌面任意位置（支持多屏自动防越界）。
  - **左键单击鲸鱼娘**：一键开/关麦克风监听。
  - **右键鲸鱼娘（或点 `—`）**：折叠成迷你桌宠挂件（说话/跑任务/高危确认时自动展开气泡）。
  - **点 `⚙`（或右键左下角 `⚡ Skydive`）**：按需打开详细遥测、测速与高级参数面板。
- **4 个原生 DSH 工具**（任意对话可直接调用）：
  - `skydive_run` —— 启动桌面操控任务（强制禁思考，默认开启高危自动刹车）
  - `skydive_stop` —— 立即急停当前任务
  - `skydive_status` —— 查看状态、单步毫秒级延迟拆解与待审批高危动作
  - `skydive_observe` —— 极速抓取前台窗口与精简 UIA 控件树（不执行键鼠操作）

## 🗂️ 架构总览

```text
DSH 前端 (20ms Soft-VAD + 语音控制) ──POST /skydive/*──▶ DSH 插件宿主 (Cordis)
                                                          ├── lib/engine.js        (单轮状态机 + BatchStatus.HELD + 光标轨迹 + HUD 联动)
                                                          ├── lib/planner.js       (长程里程碑拆解 + replan 重规划 + 中途语音改计划)
                                                          ├── lib/dexter-motor.js  (可选 System-1 Dexter-1 0.8B vla_protocol v106 客户端)
                                                          ├── lib/msgpack-lite.js  (零依赖标准 MessagePack 编解码)
                                                          ├── lib/llm-fast.js      (ctx.llm.stream 禁思考 + 外部 Omni 音频直通)
                                                          ├── lib/voice.js         (SenseVoiceSmall 转写 + 零关键字语义理解器)
                                                          ├── lib/protocol.js      (极简文本 DSL + say/confirm/next 流式解析)
                                                          ├── lib/safety.js        (<1ms 本地高危自动刹车)
                                                          ├── lib/http.js          (/skydive/* REST + SSE + overlay + 桌宠静态资源)
                                                          ├── lib/tools.js         (4 个原生 DSH 工具)
                                                          └── lib/native-bridge.js ◀──NDJSON──▶ native/SkydiveNative.cs
                                                                                                  ├── 并行 GDI 采屏 + LockBits 差分 + UIA
                                                                                                  ├── 原生 SendInput (SKYD 指纹) + 钩子急停
                                                                                                  ├── UpdateLayeredWindow 透明桌面桌宠
                                                                                                  └── 双层亚像素屏幕 HUD & 手绘画圈画布
```

## 📋 运行环境

- **系统**：Windows 10 / 11 (x64)，内置 `.NET Framework 4.x`（`csc.exe`）
- **运行时**：Node.js `>= 22`
- **宿主**：DeepSeek Harness（`dsh >= 0.2.0-rc.1`）

## 📄 开源协议

[MIT](LICENSE) © 2026 anfreshman
