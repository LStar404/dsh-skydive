# ⚡ dsh-skydive

[English](README.md) | [简体中文](README.zh-CN.md)

面向 **DeepSeek Harness (`dsh >= 0.2.0-rc.1`)** 的超低延迟、Skydive 风格 Windows 桌面操控（Computer Use）与系统级语音桌宠原生插件。

全程 **零外部 npm 依赖**，强制 **关闭思考（Thinking OFF）** 压低首字延迟，结合常驻 Win32 C# 原生守护进程、硬件合成透明桌面鲸鱼娘气泡桌宠、20ms 本地 VAD 开口打断 + 零关键字完整自然语音指挥，以及 `<1ms` 本地高危自动刹车。

<p align="center">
  <img src="assets/pet/pet-inspect.png" width="110" alt="盯屏操控 / 聆听中" />
  <img src="assets/pet/pet-happy.png" width="110" alt="待命 / 已完成" />
  <img src="assets/pet/pet-ask.png" width="110" alt="高危确认 / 已暂停" />
  <img src="assets/pet/pet-dizzy.png" width="110" alt="已急停 / 异常" />
</p>

## ✨ 核心特性

1. **强制关闭思考（`reasoningEffort: 'off'`）**
   - 直接调用 DSH 宿主 `ctx.llm.stream({ reasoningEffort: 'off' })`，底层映射为 `thinking: { type: 'disabled' }`——免另配 API Key、跳过全部思维链直降 TTFT 首字延迟，且**绝不影响**你正常 DSH 对话的思考深度配置。
2. **极简流式微指令 + 边吐边执行**
   - 采用超紧凑纯文本单行协议（`c 650 880`、`t 你好`、`f notepad`、`w 1500`）替代冗长 JSON Tool Call。
   - 在模型吐字途中抢跑执行（`begin` 预移光标 + `delta` 流式打字），配合后台帧预采、`LockBits` 真实像素差分、1:1 局部放大镜与 UIA 焦点文本回读校验。
3. **常驻原生 Windows C# 守护进程（`SkydiveNative.cs`）**
   - 零 npm 依赖，首次运行由系统自带 `.NET 4.x csc.exe` 自动编译为按内容哈希命名的不可变产物（`SkydiveNative-<hash>.exe`，热更新不锁文件）。
   - GDI `StretchBlt` 内存采屏与 UIA 控件树双线程并行、原生 DPI 归一化 `SendInput`（0..1000 坐标 + Unicode 直输中文）、系统托盘主窗口一键唤醒 + 精确匹配与 AI 歧义消解，以及 `WH_KEYBOARD_LL` / `WH_MOUSE_LL` 毫秒级物理抢占（`Esc` / `Ctrl+Shift+Space` / 物理动鼠标）。
4. **Windows 系统级真透明桌面桌宠 + 悬浮气泡**
   - 基于 Win32 `UpdateLayeredWindow` 32 位逐像素抗锯齿合成（DWM 硬件合成零闪烁、透明边缘自动鼠标穿透）。
   - 可自由拖拽到 **Windows 桌面任意位置**，悬浮在飞书、浏览器、Steam 或桌面壁纸之上；启用 `WS_EX_NOACTIVATE` 点击气泡按钮**绝不抢占前台焦点**，启用 `WDA_EXCLUDEFROMCAPTURE` 对 Skydive 自身截屏**完全隐形**。
5. **零关键字完整自然语音指挥**
   - **20ms 本地 Web Audio 能量 VAD**：开口 ~160ms 瞬间触发 `barge-in` 掐断在途推理流并释放按键；句尾 900ms 换气不断句（最长 30 秒完整口述），并带一键「⚡ 说完了」秒发按钮；环境杂音误触返回空文本时自动静默续跑。
   - **本地 SenseVoiceSmall + 自动回退**：直连 DSH 内置 `ctx.speechToText`（优先本地 INT8 ONNX `sensevoice-local`，未下载权重前 `auto` 自动无缝回退已就绪 ASR，也支持自定义本地 ASR HTTP 接口）。
   - **无需任何触发关键字**：空闲时直接完整口述整个任务立即起飞；运行中或高危确认时任意自然对话（例如 *「先别发，把时间改成明天下午两点半」* 或 *「行发吧，发完顺便关掉窗口」*），由无图禁思考 `deepseek-flash` 在 ~350ms 内语义理解并给出桌宠口语回复。
6. **`<1ms` 高危自动刹车 & Windows UIPI 权限隔离感知**
   - 纯本地规则瞬时拦截密码框（`IsPassword`）、不可逆删除/格式化（`Shift+Delete`、`rm -rf` 等）、支付转账与通讯软件发送消息，在桌面悬浮气泡等待语音或一键确认（离线时严格 Fail-Closed，绝不误批）。
   - `<0.1ms` 检测前台窗口是否为管理员高权限（Windows UIPI），遇到管理员窗口/UAC 时立刻清晰提示暂停，绝不空耗步数。

## 📦 安装方式

### 方式一：在 DeepSeek Harness 中直接从 GitHub 安装（推荐）

```bash
dsh plugin add github:anfreshman/dsh-skydive
```

或在 **DeepSeek Harness 桌面端**：进入 **插件 → 添加插件**，输入 `github:anfreshman/dsh-skydive` 安装后重启即可。

> **本地语音提示**：如需启用离线本地 SenseVoiceSmall ONNX 语音识别，请在 DSH profile 的 `bundles` 中启用 `@deepseek-ai/dsh-experimental-voice-input-bundle`（使用下方 `npm run install:dsh` 会自动帮你挂载）。

### 方式二：本地开发挂载

```bash
git clone https://github.com/anfreshman/dsh-skydive.git
cd dsh-skydive

# 1. 运行完整测试套件（21 项单测 + 集成 + 原生进程冒烟）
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
- **直接自然说话**：无需记忆任何关键字，像聊天一样说出完整任务即可；执行途中随时开口打断、动鼠标接管，或按 **`Esc` / `Ctrl+Shift+Space`** 急停。
- **桌宠快捷交互**：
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
DSH 前端 (20ms VAD + 语音控制) ──POST /skydive/*──▶ DSH 插件宿主 (Cordis)
                                                      ├── lib/engine.js        (单轮状态机 + 流式抢跑队列 + UIPI 守卫)
                                                      ├── lib/llm-fast.js      (ctx.llm.stream 强制 reasoningEffort='off')
                                                      ├── lib/voice.js         (SenseVoiceSmall 转写 + 零关键字语义理解器)
                                                      ├── lib/protocol.js      (极简文本 DSL + Token 级 begin/delta 解析)
                                                      ├── lib/safety.js        (<1ms 本地高危自动刹车)
                                                      ├── lib/http.js          (/skydive/* REST + SSE + 桌宠静态资源)
                                                      ├── lib/tools.js         (4 个原生 DSH 工具)
                                                      └── lib/native-bridge.js ◀──NDJSON──▶ native/SkydiveNative.cs
                                                                                              ├── 并行 GDI 采屏 + LockBits 差分 + UIA
                                                                                              ├── 原生 SendInput + 托盘唤醒/歧义消解
                                                                                              ├── WH_KEYBOARD_LL / WH_MOUSE_LL 急停钩子
                                                                                              └── UpdateLayeredWindow 透明桌面桌宠
```

## 📋 运行环境

- **系统**：Windows 10 / 11 (x64)，内置 `.NET Framework 4.x`（`csc.exe`）
- **运行时**：Node.js `>= 22`
- **宿主**：DeepSeek Harness（`dsh >= 0.2.0-rc.1`）

## 📄 开源协议

[MIT](LICENSE) © 2026 anfreshman
