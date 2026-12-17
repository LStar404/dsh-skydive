# ⚡ dsh-skydive

面向 **DeepSeek Harness (`dsh >= 0.2.0-rc.1`)** 的超低延迟、极简极速桌面操控（Computer Use）与语音桌宠原生插件，借鉴 Skydive 连续流工程设计并针对 Windows + DeepSeek 深度优化。

## 核心设计

1. **强制关闭思考（Thinking OFF）**：直接注入 DSH 宿主 `ctx.llm.stream({ reasoningEffort: 'off' })`，底层自动下发 `thinking: { type: 'disabled' }`，复用已登录账号免另配 API Key，跳过思维链压低首字 TTFT，且绝不影响正常对话的思考配置。
2. **极简纯文本微指令流 + 抢跑执行**：采用单行紧凑 DSL（`c 650 880` / `t 你好` / `f notepad`），支持 `begin` 坐标预移与 `delta` 流式边吐边敲、后台帧预采与客观像素/UIA 焦点回读验证。
3. **常驻原生 Windows C# 守护进程（`SkydiveNative.exe`）**：零外部 npm 依赖，由系统自带 `.NET 4.x csc.exe` 编译：
   - GDI `StretchBlt` 内存直缩采屏 + `LockBits` 真实像素差分 + 1:1 局部放大镜 + 并行 UIA 控件树；
   - 原生 `SendInput`（0..1000 归一化坐标、Unicode 直输中文、`f <app>` 毫秒切窗/直启、画变早醒智能等待）；
   - 底层钩子 `WH_KEYBOARD_LL` + `WH_MOUSE_LL`（忽略自身注入事件），支持 `Esc` / `Ctrl+Shift+Space` 毫秒急停与物理移动鼠标无缝接管暂停。
4. **零延迟高危自动刹车（`<1ms`）**：纯本地规则拦截密码框（`IsPassword`）、不可逆删除/格式化、支付下单、对外发送消息等高危动作，挂起队列等待确认。
5. **鲸鱼娘语音桌宠 + 零关键字完整语音指挥**：
   - 前端 20ms 本地能量 VAD（160ms 开口瞬时 `barge-in` 打断释放按键 + 900ms 长句换气不断句 + 最长 30s 口述，支持「⚡ 说完了」秒发）；
   - 后端直连 DSH 内置 `ctx.speechToText`（优先本地 ONNX INT8 `sensevoice-local`，未预热前自动回退已就绪 provider，也支持自定义本地 ASR HTTP 端点）；
   - **零关键字作弊**：空闲态完整自然语音直接起飞；运行/暂停/高危确认态由关闭思考的 `deepseek-flash` 纯文本语义理解器判断真实意图（支持自然语言改任务、纠偏、停手、批准并追加后续步骤、拒发并修改内容），并在鲸鱼娘悬浮气泡中给出自然口语回复；模型不可用时高危审批严格 Fail-Closed。

## 快速开始

```bash
cd <path-to-dsh-skydive>

# 1. 运行单元测试
npm test

# 2. 编译并实测本机采屏 + 并行 UIA 耗时
npm run bench

# 3. 检查环境与挂载状态
npm run doctor

# 4. 自动备份并挂载到 ~/.dsh/profiles/{desktop,web}
npm run install:dsh
```

挂载后在对应 profile 目录执行一次 `pnpm install` 并重启 DeepSeek Harness，点击左下角 **⚡ Skydive** 或右下角鲸鱼娘悬停条的 **🎤语音操控** 即可直接语音指挥；同时可在任意对话中调用 4 个原生工具：`skydive_run` / `skydive_stop` / `skydive_status` / `skydive_observe`。
