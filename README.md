# PersonaCast

**Mac Apple Silicon `arm64` + Windows `x64` 独立桌面 AI 数字人直播软件。** 安装后填入两项云 API 凭据即可开播；数字人渲染、口型驱动、动作切换、弹幕互动、商品卡、故事投票与 OBS 透明舞台都在本机完成。

PersonaCast 不租云 GPU，不购买按分钟计费的第三方数字人 SaaS，也不需要云端推流服务器。经常性云成本只有两项：**火山引擎豆包 TTS WebSocket V3** 和 **多模态 LLM API**。软件本身与本地渲染不按分钟收费。

## PersonaCast 是什么 · What It Is

| 维度 | 说明 |
| :--- | :--- |
| 产品形态 | Mac Apple Silicon 与 Windows x64 独立桌面直播软件 |
| 云成本 | 仅火山引擎豆包 TTS V3 + 多模态 LLM API，按实际用量计费 |
| 零 GPU 租金 | 本机 Metal / Direct3D / CPU 渲染，无云显卡实例 |
| 开箱形象 | 内置真实棚拍风格真人、二次元 2D 插画与 3D VRM 预置，无需先下载权重 |
| 直播模式 | 电商带货、游戏陪玩、深夜故事、语音连麦 |
| OBS 出口 | `http://127.0.0.1:8765/stage?transparent=1`，`1920×1080`、`60fps`、Alpha 透明 |
| 本地服务 | 控制台 `http://127.0.0.1:8765/console`，WebSocket `ws://127.0.0.1:8765/ws/stage` |

## 两项云 API · Two Cloud APIs

1. **火山引擎豆包 TTS WebSocket V3 双向流式**：`24kHz Int16 PCM`、字级时间戳、80+ 情绪标签、ICL 声音复刻。
2. **多模态 LLM API**：完整兼容 OpenAI API 生态，支持多模态模型与本地 Ollama，并内置 8 个服务商预设和实时模型发现。

除此之外没有云 GPU 租金、数字人按分钟授权费或推流服务器订阅费。本地 VRM、Live2D、`realtime-video-canvas` 渲染与可选 MLX/CoreML/CUDA/DirectML 神经驱动都在用户电脑上运行。

## 核心能力 · Highlights

- **零权重开箱**：内置真实棚拍风格真人、二次元 2D 插画与 3D VRM 预置形象，不需要预先下载模型。
- **硬件自适应**：macOS 使用 Metal WebGL2、MLX、CoreML；Windows 使用 Direct3D/WebGL2、CUDA、DirectML。`backend/services/hardware_detector.py` 自动推荐驱动，`real_avatar_engine.py` 负责帧输出。
- **四种直播导演**：`ECOMMERCE` 电商带货、`GAMING` 游戏陪玩、`STORY` 深夜故事、`VOICE_CHAT` 语音连麦。
- **`<ctrl>` 流式协议**：LLM 首包控制情绪、动作与舞台 UI；标签在 TTS 与字幕前剥离。
- **弹幕兼容**：Bilibili `proto_ver=2/3` 的 zlib / Brotli 压缩包在 macOS 与 Windows 打包 sidecar 中均可直接解包；抖音连接器与商品卡、故事投票、人工接管同样可用。
- **V3.0 运营台**：快捷话术板、`Ctrl/Cmd+Shift+X` 硬打断、实时麦克风 VU、4 个内置人设预设与抖音 Webhook 外部转发。
- **V4.0 稳定性**：代理/VPN 下的回环安全、透明桌面挂件舞台（`CmdOrCtrl+Shift+T`）与舞台预览置顶切换（`CmdOrCtrl+Shift+A`）。
- **V5.0 导播工作台**：4 模式分段顶部导播条、实时开播计时器与常驻紧急硬打断，内置实时 AI 对话与多轮记忆面板，支持弹幕筛选与一键回复、全中文形象调节及定时暖场轮播。
- **V6.0 多平台直播**：9 平台统一弹幕接入、原生 / 外部 WebSocket / 官方中控台桥接三轨并行，新增 `order` 实时播报、`like` 聚合与 `product_name` 商品关联，以及 `1080×1920` 竖屏电商舞台和 AI 合规角标。
- **V7.0 音视频与桌面体验**：系统音频输出可路由至 `BlackHole` / `VB-Cable`，总览舞台支持监听静音与语音连麦麦克风输入，`GamingDirector` 可在无画面时回复弹幕，macOS Dock 图标遵循 HIG `824/1024` 规范。
- **V8.0 OpenAI 全兼容生态**：8 个服务商一键预设、实时 `/models` 发现、基础地址自动规范化与本机回环免密模式；非视觉模型在 HTTP `400/422` 后自动改用纯文本重试，连接测试提供脱敏中文诊断。控制台内置 `GuidePanel` 交互式图解教程。
- **V9.0 极简设置与形象演播台**：Cherry Studio 风格 4 标签页设置中心与底部固定保存栏，支持保存前用 `POST /api/config/test` 实测草稿；OpenAI-compatible 中继支持 `/v1` 自动回退与同源密钥复用，火山 V3 TTS 仅凭 `App ID` + `Access Token` 自动探测资源与音色；内置 3 套即开即用的 3D VRM / 2D Live2D / 真人预置形象与 Amica / AIRI 风格双栏形象演播台。
- **V10.0 真实棚拍 / 2D / 3D-VRM 预置形象与对称演播台**：内置 4 套真实棚拍风格真人形象、二次元 2D 插画与 3D VRM 模型，全部开箱即用、无需下载权重；控制台完成对称布局打磨，并修复 Live2D 眨眼网格纵向衰减。
- **V11.0 一键选软件开播中心**：自动检测抖音直播伴侣、OBS Studio、快手直播伴侣、微信视频号助手、淘宝直播、哔哩哔哩直播姬与 `BlackHole` / `VB-Cable` 虚拟音频设备；一键准备画幅、模式、会话、专用舞台窗口、剪贴板地址与安全启动，并支持导出可直接导入 OBS 的场景集合 JSON。
- **V12.0 全自动真人演艺与商品实演导演**：新增跳舞/才艺库、商品展示与使用实演视频调度，支持弹幕关键词与礼物阈值自动触发、优先级和冷却仲裁、BGM 同步，以及持久化真人默认形象与竖屏无重叠浮层布局。
- **V13.0 外接 GPU 全身引擎、演播室氛围包装与弹幕规则中控**：可选对接本机或云端 `LiveTalking`（MuseTalk 1.5 / Wav2Lip）/ `EchoMimicV3` WebRTC 全身真人流，新增演播室氛围包装（`stage_decor`）、本机弹幕规则中控与 AI 调用预算护栏及实时统计，并附带 `deploy/gpu-worker/` 一键部署套件。
- **V14.0 LiveTalking 一键 GPU 部署与全身动作实时控制**：新增 `prepare-videos.sh`、`oneclick-autodl.sh` 与 `oneclick-windows.ps1`，自动转换主视频与编号动作素材并生成 `custom_video.json`；新增 `GET /api/live-engine/status` 状态查询与 `POST /api/live-engine/action` 实时切换 LiveTalking `/set_audiotype` 全身动作，才艺库可通过 `TalentClip.livetalking_audiotype` 绑定动作编号。
- **V15.0 知识库与自动直播审核**：本地 FAQ 知识库零依赖注入 LLM 提示词，自动欢迎与礼物感谢按冷却和阈值触发，屏蔽词与用户以 `blocked` 丢弃，支持自定义行业违禁词、话术轮播防重复与精简 8 项控制台导航。
- **V16.0 Broadcast Studio Pro 演播室、实时监控与复盘报告**：重构专业深色演播室 UI，以实时遥测与分级告警时间线监控直播链路；将复杂提问与售后问题归集至人工交接队列，并一键生成可导出 Markdown 的场次复盘报告。
- **V17.0 Live Cockpit 现场台**：集中提供素材库、真实舞台预览、SKU 轮播清单、最近弹幕与本机计数器，并支持在现场台内手动选择讲解商品。
- **OBS 透明舞台**：浏览器源直接加载 `http://127.0.0.1:8765/stage?transparent=1`，`1920×1080`、`60fps`、Alpha 透明。
- **本地全双工**：`ws://127.0.0.1:8765/ws/stage` 承载字幕、24kHz PCM、打断、弹幕、商品、投票与遥测。

## 下载与系统要求 · Download

正式安装包从 GitHub Releases 下载：

- macOS Apple Silicon：`PersonaCast-macOS-arm64.dmg`
- Windows x64：`PersonaCast-Windows-x64-Setup.exe`

仅支持 Apple Silicon Mac 与 Windows x64。Intel Mac 与 Windows ARM 不在支持范围。下载后可对照 Release 中的 `SHA256SUMS.txt` 校验文件。

## 首次启动与开播 · First Launch

1. **启动 PersonaCast。** 应用会在本机启动 sidecar，并打开控制台 `http://127.0.0.1:8765/console`。等待本地引擎就绪后再操作。
2. **在「设置」中填入两项云 API。**
   - **多模态 LLM**：`API 地址`、`模型`、`API Key`；可一键发现模型，基础地址省略 `/v1` 时会自动回退补全。
   - **火山引擎 TTS**：`App ID`、`Access Token`；可点击「自动探测」发现已授权的 `Resource ID` 与音色。`集群` 为可选项，V3 双向流式由 `Resource ID` 路由，留空即可。
   - 可先测试当前草稿确认链路，再点击「保存设置」。凭据只写入本机用户数据目录，下次开播时生效。
3. **在「形象」选择数字人。** 类型可选 `VRM`（3D）、`Live2D` 或 `真人`（Photorealistic）。内置真实棚拍真人、二次元 2D 与 3D VRM 预置形象，无需上传即可选中即用，也可上传自己的资产；调整缩放、偏移后点击「应用构图」。
4. **切换直播模式。** 在控制台顶部选择「电商带货」`ECOMMERCE`、「游戏陪玩」`GAMING`、「深夜故事」`STORY` 或「语音连麦」`VOICE_CHAT`，然后点击「开始直播」。
5. **一键准备开播（推荐）。** 打开「一键选软件开播中心」，从抖音直播伴侣、OBS Studio、快手直播伴侣、微信视频号助手、淘宝直播或哔哩哔哩直播姬中选择目标软件。PersonaCast 会检测本机安装状态与 `BlackHole` / `VB-Cable` 虚拟音频设备，按所选应用自动配置横屏 `16:9` 或竖屏 `9:16`、推荐导演模式，并可选直接启动会话；准备完成后会打开专用 `PersonaCast 直播舞台` 窗口、把舞台地址复制到剪贴板，并安全启动已安装的目标软件。OBS Studio 还可一键导出可直接导入的 Scene Collection JSON，无需手工填写浏览器源参数。
6. **手动接入或调整 OBS。** 如需手动配置，在 OBS 中添加「浏览器」源，横屏 URL 填：
   ```text
   http://127.0.0.1:8765/stage?transparent=1
   ```
   竖屏 URL 填 `http://127.0.0.1:8765/stage?transparent=1&layout=portrait`。横屏分辨率设为 `1920 × 1080`，竖屏设为 `1080 × 1920`，FPS 均设为 `60`。也可在 OBS 的「场景集合 → 导入」中载入一键开播中心导出的 `PersonaCast-landscape-obs-scene.json` 或 `PersonaCast-portrait-obs-scene.json`。控制台总览页的「复制 OBS 地址」可再次复制地址；若画面出现不透明背景，确认 URL 带 `transparent=1`，并移除自定义 CSS 中的不透明背景。需要由 OBS 直接控制舞台音频时，勾选浏览器源的「Control audio via OBS」；否则使用系统音频采集。

## V3.0 运营台 · Operator Console

V3.0 把直播中的高频操作收敛到「人工接管」与「设置 → 主播人设」两块面板。

### 快捷话术板

- 内置 6 条话术：`欢迎新粉`、`321上链接`、`感谢打赏`、`提醒点关注`、`稍等看弹幕`、`下播预告`。每条预设情绪、动作；`321上链接` 还会触发 `highlight_price` 舞台 UI。
- 自定义话术名最多 40 字，播报内容最多 200 字，可选情绪与动作，最多保存 30 条。数据保存在本机浏览器 `localStorage`，不写入配置文件或云端。
- 点击话术调用 `POST /api/operator/takeover` 的 `speak_text`，按面板当前「优先级」决定是否打断。麦克风接管期间快捷话术不可用。

### 硬打断与麦克风 VU

- `Ctrl/Cmd+Shift+X`：控制台内全局硬打断。窗口内任意位置按下，立即调用 `POST /api/operator/interrupt`，发送 `reason="operator_manual"`、`play_filler=true`，清空当前音频队列并播放 `shocked` 填充动作。仅在会话活动且没有操作进行中时生效。
- 麦克风 VU：开麦后实时显示输入电平与峰值，状态为「待机」「安静」「正在说话」。采集在浏览器内重采样为 `16kHz` 单声道 Int16 PCM，每块 `640` 个采样，通过 `voice_input_pcm` 的 `source="operator_mic"` 发送。发送失败或连接断开时停止采集并提示。

### 4 个内置人设预设

在「设置 → 主播人设」点击预设，会填充「名称」「人设提示词」「开播欢迎词」三个字段；仍需点击「保存设置」才会持久化。

- `金牌带货销冠`：可信赖的带货主播，讲清适用人群、材质、功能、价格、售后与已知优惠，不夸大、不催逼。欢迎词为「欢迎进直播间，今天我会把商品的特点、适合谁用和需要留意的地方都讲明白。先逛一圈，有问题直接问我。」
- `毒舌电竞陪玩`：嘴快、有梗的电竞陪玩，吐槽操作但不羞辱观众，输赢坦然，先回应弹幕重点。欢迎词为「来了就坐，今天主打一个有话直说。操作失误我会吐槽，精彩操作我也绝不吝啬夸奖，弹幕里见真章。」
- `深夜故事电台`：温柔克制的故事主持，强调画面感与口播节奏，不把虚构故事说成真实经历。欢迎词为「夜色正好，欢迎来到深夜故事电台。把白天的忙碌放一放，找个舒服的位置，我们从今晚的故事慢慢开始。」
- `元气甜妹陪伴`：明亮俏皮的陪伴型主播，记住对话细节，积极回应但不过度承诺。欢迎词为「嗨，欢迎来找我玩呀！今天不管是想聊天、分享开心事，还是单纯听我说几句，都可以慢慢来。」

## V4.0 运行时升级 · Runtime Upgrades

V4.0 在 Contract `v1.0.0` 内强化长时间直播稳定性，本地服务仍只监听 `127.0.0.1:8765`。

| 范围 | 升级 |
| :--- | :--- |
| Backend | LLM HTTP 持久连接池与配置热更新；流式 `<think>...</think>` 过滤；按模式隔离的有界多轮记忆；`AudioPipeline` 取消安全队列与并发串行化。 |
| Stage/Web | VRM 头部/`Box3` 自动半身构图与 WebGL 上下文恢复；心跳 pong 超时重连；舞台浮层计时器清理；React `ErrorBoundary`。 |
| Desktop | 本地回环代理绕过，系统代理、VPN 与 Clash 不再劫持 Sidecar；透明无边框置顶桌面挂件舞台（`CmdOrCtrl+Shift+T`）；舞台预览置顶切换（`CmdOrCtrl+Shift+A`）。 |

## V5.0 导播级面板与多功能升级 · Studio Console Upgrades

V5.0 在 Contract `v1.0.0` 内引入导播工作台与 AI 交互面板，本地服务仍只监听 `127.0.0.1:8765`。

| 范围 | 升级 |
| :--- | :--- |
| 导播条 | 4 模式分段顶部导播条、实时开播计时器与常驻全局紧急硬打断（`Cmd/Ctrl+Shift+X`）。 |
| AI 对话 | 实时 AI 交互对话工作台（`POST /api/session/chat`），多轮记忆查看（`GET /api/session/history`）与按模式或全量重置（`DELETE /api/session/history`）。 |
| 舞台与形象 | 总览页一键启动透明桌面挂件舞台；形象面板提供全中文情绪/动作标签、构图缩放与 X/Y 偏移滑块，以及开播前本地实时预览。 |
| 弹幕与人工接管 | 按优先级（P0/P1/P2）与关键词实时筛选，单条弹幕一键 AI 回复；定时暖场话术轮播器与快捷键速查条。 |

## V6.0 多电商平台矩阵接入 · Multi-Ecommerce Live Platforms

V6.0 在 Contract `v1.0.0` 内把弹幕接入扩展到 8 个真实直播与电商平台，并保留 `mock` 作为本地调试平台。9 个规范值统一使用 `DanmakuPlatform`。

### 8 大直播与电商平台矩阵

| 平台 | `platform` | 推荐画幅 | 合规等级 | 接入轨道 |
| :--- | :--- | :--- | :--- | :--- |
| 淘宝直播 | `taobao` | `9:16` 竖屏 | `moderate` | `bridge_ws`（采集器支持时）/ `browser_script` + `webhook` |
| 抖音电商 | `douyin` | `9:16` 竖屏 | `strict` | `bridge_ws`（采集器支持时）/ `browser_script` + `webhook` |
| 快手电商 | `kuaishou` | `9:16` 竖屏 | `strict` | `bridge_ws`（采集器支持时）/ `browser_script` + `webhook` |
| 微信视频号 | `wechat_channels` | `9:16` 竖屏 | `restricted` | `bridge_ws`（采集器支持时）/ `browser_script` + `webhook` |
| 京东直播 | `jd` | `9:16` 竖屏 | `moderate` | `bridge_ws`（采集器支持时）/ `browser_script` + `webhook` |
| 小红书 | `xiaohongshu` | `9:16` 竖屏 | `strict` | `bridge_ws`（采集器支持时）/ `browser_script` + `webhook` |
| 拼多多 | `pinduoduo` | `9:16` 竖屏 | `moderate` | `bridge_ws`（采集器支持时）/ `browser_script` + `webhook` |
| 哔哩哔哩 | `bilibili` | `16:9` 横屏 | `moderate` | `native` / `bridge_ws` / `browser_script` + `webhook` |

合规等级是 PersonaCast 接入元数据的风险提示，不替代各平台最新规则；实际等级、推荐画幅与可用轨道以 `GET /api/danmaku/platforms` 和平台官方说明为准。

### 三轨接入架构

1. **轨道一：原生直连。** 例如 Bilibili WebSocket 弹幕直连，断线后按自动退避策略重连。
2. **轨道二：外部 WS 采集器直连。** 在 `POST /api/danmaku/connect` 中填入 `bridge_ws_url`，对接 BarrageGrab、douyinLive 等第三方本地采集器；不同平台可以并发连接，每个平台最多一个活动连接。
3. **轨道三：官方中控台油猴 / 控制台桥接脚本。** 通过 `GET /api/danmaku/bridge-script/{platform}` 获取 Tampermonkey 或浏览器控制台脚本，在官方直播中控台监听弹幕与下单通知，并 POST 到本机回环 `http://127.0.0.1:8765/api/danmaku/webhook/{platform}`。

### `order` 下单实时播报与互动增强

- 新增 `order` 事件，默认优先级为 `P0`，可附带 `product_name`（0 到 120 字符）让带货导演实时播报成单并衔接商品讲解。
- 新增 `like` 事件，默认优先级为 `P2`，进入聚合窗口，避免高频点赞打断主播。
- `priority` 省略时，`gift` / `superchat` / `order` 为 `P0`，`chat` / `join` 为 `P1`，`like` 为 `P2`。

### 9:16 竖屏电商舞台与 AI 合规角标

OBS 竖屏浏览器源使用：

```text
http://127.0.0.1:8765/stage?transparent=1&layout=portrait
```

竖屏画幅为 `1080×1920`、`60fps`、透明背景；省略 `layout` 时保持横屏 `1920×1080`。`ai_badge=1|0` 控制“AI 虚拟主播” / compliance indicator 合规角标：竖屏默认开启，横屏默认关闭，可通过查询参数显式覆盖。

### 平台合规提示

各平台对虚拟主播 / AI 标识、实时互动、禁止纯录播及审核规范的要求不同，对应 `friendly`、`moderate`、`strict`、`restricted` 四档接入提示。使用者须遵循平台官方规则并开启 AI 合规标识，不得绕过平台鉴权或反风控机制。

## V7.0 音视频体验与桌面规范升级 · Audio Routing & Desktop Polish

V7.0 在 Contract `v1.0.0` 内完善本机音频路由、舞台交互、无画面弹幕回复与桌面图标规范，本地服务仍只监听 `127.0.0.1:8765`。

| 范围 | 升级 |
| :--- | :--- |
| 音频路由 | 枚举真实系统音频输出设备，并通过 `AudioContext.setSinkId` 路由至 `BlackHole`（macOS）/ `VB-Cable`（Windows）虚拟音频线，供 OBS 等外部软件采集。 |
| 舞台互动 | 总览页直播舞台提供监听静音/取消静音开关，并支持直达语音连麦的麦克风输入。 |
| 游戏互动 | `GamingDirector` 在屏幕采集没有活动画面帧时仍可响应弹幕并生成回复。 |
| 桌面图标 | macOS 按 HIG `824/1024` 内容比例生成 Dock 图标，保留透明安全边距与轻微投影；Windows ICO 使用 `0.92` 内容比例且不添加投影。 |

## V8.0 OpenAI 兼容生态与内置图解教程 · OpenAI Compatibility & Visual Guide

V8.0 在 Contract `v1.0.0` 内完善 OpenAI API 兼容服务接入，并在控制台加入内置图解教程中心，本地服务仍只监听 `127.0.0.1:8765`。

| 范围 | 升级 |
| :--- | :--- |
| 服务商预设 | 完整兼容 OpenAI API，内置 OpenAI、DeepSeek、阿里云百炼 DashScope、火山方舟 Volcengine Ark、硅基流动 SiliconFlow、智谱 BigModel、OpenRouter 与本地 Ollama 共 8 个一键预设。 |
| 模型发现与连接 | 通过 `POST /api/config/models` 实时发现模型；自动去除基础地址尾部 `/` 及误填的 `/chat/completions` 或 `/models` 后缀；`127.0.0.1` / `localhost` 上的 Ollama、LM Studio、vLLM 支持无密钥模式。 |
| 兼容与诊断 | 非视觉模型收到 HTTP `400/422` 时自动改用纯文本重试一次；连接测试以脱敏中文说明区分无效密钥、模型不存在、速率限制、本机服务拒绝连接与超时。 |
| 内置图解教程 | 控制台 `GuidePanel` 交互式图解教程中心涵盖开播流程、Live Companion / OBS 窗口采集与虚拟音频路由、`1080×1920` 竖屏电商安全区、三轨弹幕接入架构，以及快捷键速查表。 |

## V9.0 极简设置中心与预置形象演播台 · Streamlined Settings & Avatar Studio

V9.0 在 Contract `v1.0.0` 内把设置与形象流程收敛为向导式界面，本地服务仍只监听 `127.0.0.1:8765`。

| 范围 | 升级 |
| :--- | :--- |
| 极简设置中心 | Cherry Studio 风格 4 标签页（`LLM` / `语音 TTS` / `主播人设` / `系统与音频`），底部固定保存栏展示未保存修改（dirty state），并支持保存前用 `POST /api/config/test` 实测当前草稿。 |
| OpenAI-compatible 自动发现 | `POST /api/config/models` 实时发现模型；基础地址省略 `/v1` 时自动回退补全；草稿地址与已保存地址同源且未填新密钥时复用已保存密钥，跨源时绝不复用。 |
| 火山 V3 TTS 自动发现 | `POST /api/config/tts/probe` 仅凭 `App ID` 与 `Access Token` 自动探测已授权的 `Resource ID` 与可用音色；`集群` 可选可留空，双向流式使用官方 `BidirectionalTTS` `req_params`。 |
| 预置形象演播台 | 内置 3 套无需手动上传即可测试的预置形象（3D VRM / 2D Live2D / Photorealistic 真人）；Amica / AIRI 风格双栏 `Avatar Studio` 提供左侧预置库、视觉控制、变换滑块与可折叠多状态视频槽位，右侧吸顶实时预览与情绪/动作测试器。 |
| 草稿实测 | `POST /api/config/test` 支持可选的 `llm` / `tts` 草稿覆盖（含 `api_key`、`access_token` 等字段），仅用于本次测试，不写入 `config.json`。 |

## V10.0 真实棚拍与多风格预置形象 · Built-in Studio Avatars

V10.0 把内置演示形象从占位风格升级为可直接开播的棚拍与多风格资产，所有预置仍随应用提供，无需额外下载模型权重。

| 范围 | 升级 |
| :--- | :--- |
| 真实棚拍人像 | 内置 `portrait.webp`、`real-ecommerce.webp`、`real-male.webp` 与 `real-story.webp` 4 套 Photorealistic 真人预置，覆盖通用主播、电商主播、男主播与故事主播场景。 |
| 2D / 3D 预置 | 内置 `anime-2d.webp` 二次元 2D 插画与 `seed-san.vrm` 3D VRM 模型，选中即可在实时演播台预览和驱动。 |
| 演播台打磨 | 全控制台采用对称布局；Live2D 眨眼网格增加纵向衰减，眨眼不再牵动脸部下方区域。全部 `/demo/*` 资产使用 `Cache-Control: no-cache`，升级后无需清理旧缓存。 |

## V11.0 一键选软件开播中心 · One-Click Broadcast App Launcher

V11.0 把“选软件、配画幅、开窗口、复制地址、启动应用”收敛为一个本地准备流程，仍只监听 `127.0.0.1:8765`，不引入第二套运行时。

| 范围 | 升级 |
| :--- | :--- |
| 软件与音频检测 | 自动检测抖音直播伴侣、OBS Studio、快手直播伴侣、微信视频号助手、淘宝直播、哔哩哔哩直播姬 6 个本地直播软件，以及 macOS `BlackHole` / Windows `VB-Cable` 虚拟音频设备，并给出对应音频路由提示。 |
| 一键准备 | 选择目标软件后，自动应用横屏 `1920×1080` 或竖屏 `1080×1920`、推荐导演模式，可选立即启动会话；随后打开专用 `PersonaCast 直播舞台` 窗口、复制舞台地址，并仅安全启动允许列表内已安装的本机应用，不执行任意命令。 |
| 专用舞台窗口 | `PersonaCastBridge.openStageWindow(options?)` 创建或聚焦 `PersonaCast 直播舞台`，按 `landscape` 16:9 / `portrait` 9:16 调整画幅，并传递匹配的 `layout` 与可选 `ai_badge`。 |
| OBS 场景导出 | 通过 `GET /api/system/broadcast-apps/obs-scene?layout=landscape\|portrait` 下载可直接导入 OBS Studio 的 Scene Collection JSON；已预置 `PersonaCast 直播舞台` 浏览器源、`60fps`、透明 CSS 与正确的横竖屏地址。 |

## V12.0 全自动真人演艺与商品实演导演 · Full-Auto Performance & Showcase Director

V12.0 把才艺表演、商品展示与使用实演统一交给舞台片段调度，仍只监听 `127.0.0.1:8765`，并沿用唯一的 `AppRuntime` 与 WebSocket 舞台协议。

| 能力 | 说明 |
| :--- | :--- |
| 才艺与舞蹈库 | 通过 `GET/POST /api/talents` 与 `PUT/DELETE /api/talents/{talent_id}` 管理名称、类别、视频、独立 BGM、可选时长、触发关键词、礼物阈值和启用状态；`POST /api/talents/{talent_id}/perform` 手动表演，`POST /api/talents/preview-clip` 预演草稿，`POST /api/talents/stop` 幂等停止。 |
| BGM 与无缝切换 | 服务端广播 `stage_clip`，`RealtimeVideoCanvas` 以 `250ms` 交叉淡入淡出切换形象、舞蹈/才艺与商品片段；片段视频静音，独立 BGM 随活动片段启停并循环，替换片段不经过黑帧。 |
| 商品展示与使用实演 | 每个商品可配置可选 `showcase_video_url` 与 `usage_video_url`。电商导演在讲解阶段和观众“看看细节 / 怎么用 / 实测”等弹幕意图出现时自动调度对应片段；未配置时直接跳过，不阻断讲解，下一条片段或停止指令到达时切换。 |
| 弹幕与礼物自动触发 | 运行中的礼物/醒目留言按单次 `gift_value` 与 `min_gift_value` 阈值匹配，聊天内容按 `trigger_keywords` 包含匹配。统一调度器按人工操作、礼物、关键词的优先级与 `30s` 自动冷却仲裁；停止、模式切换与会话结束会清除当前片段。 |
| 持久化真人形象 | `AvatarStore` 将形象写入本机 `avatar.json`，首次启动默认 `real_human` + `/demo/real-ecommerce.webp` + `realtime-video-canvas`，不再默认回到 VRM；成功应用后跨重启保留。 |
| 竖屏干净叠层 | `1080×1920` 竖屏舞台为主视觉、商品卡、字幕与弹幕/优惠券划分独立占位带，相邻浮层至少间隔 `16px`；字幕、商品卡、弹幕、优惠券与 AI 合规角标互不覆盖，`stage_clip` 始终位于文字浮层下方。 |

商品视频在该商品进入展示/使用讲解节拍，或观众弹幕明确要求查看与试用时触发。才艺表演可由关键词、礼物或人工操作启动；`loop=true` 会持续到显式停止、模式/会话结束或被新片段替换。所有片段都通过同一条 `stage_clip` 消息驱动，不另开旁路播放器或第二套 WebSocket。

## V13.0 外接 GPU 全身引擎、演播室包装与弹幕规则中控 · GPU WebRTC Engine, Stage Decor & Danmaku Control

V13.0 保持零权重、零强制云 GPU 的开箱默认，同时把外接实时引擎、演播室包装与本机弹幕治理收进同一条 `AppRuntime` 链路。

| 能力 | 说明 |
| :--- | :--- |
| 外接 GPU 全身引擎 | 可选连接本机或云端 `LiveTalking`（MuseTalk 1.5 / Wav2Lip）或符合桥接契约的 `EchoMimicV3`，通过 `POST /api/live-engine/probe`、`/offer`、`/interrupt` 完成探测、WebRTC 握手与统一打断；`live_engine` 配置固定为 `enabled`、`provider`（固定 `"livetalking"`）、`base_url` 与 `push_audio` 四个字段，引擎不可用时保留本地形象渲染。 |
| GPU Worker 一键部署套件 | [`deploy/gpu-worker/README.md`](./deploy/gpu-worker/README.md) 提供 Windows NVIDIA / AutoDL / 恒源云部署步骤、显存参考、权重说明与全身动作循环规范，并配套 `docker-compose.livetalking.yml` 与 `start-livetalking.sh`。 |
| 演播室氛围包装 | `stage_decor` 提供背景预设与自定义图片/视频、粒子特效、主题横幅标题/副标题及柔光暗角；装饰层不侵入 14.4 安全带，并兼容 OBS `transparent=1` 透明舞台。 |
| 本机弹幕规则与 AI 预算护栏 | `danmaku_rules` 以关键词、`reply_text` 与可选 `talent_id` 组成快捷规则；`danmaku_ai_budget` 为 `0` 时不限 AI 回复数，为 `1` 到 `10000` 的整数时限制 AI 回复总数；`GET /api/danmaku/stats` 与 `POST /api/danmaku/stats/reset` 提供统计与计数重置。 |

## V14.0 LiveTalking 一键 GPU 部署与全身动作控制 · One-Click GPU Deployment & Action Control

V14.0 把 LiveTalking 的素材准备、权重获取与启动收敛为三条开箱脚本，并把状态查询与全身动作切换纳入现有 `/api/live-engine/*` 代理链路。

| 能力 | 说明 |
| :--- | :--- |
| 视频素材预处理 | `deploy/gpu-worker/prepare-videos.sh` 从 `raw_videos/anchor.mp4` 生成主头像，扫描 `raw_videos/actions/2-wave.mp4` 等 `2..99` 编号动作，输出 `action_<id>/img/`、16kHz `aud.wav` 与按 `audiotype` 排序的 `avatars/custom_video.json`；无音轨自动补齐静音 WAV。 |
| Linux / 云端一键部署 | `deploy/gpu-worker/oneclick-autodl.sh` 面向 AutoDL / 恒源云 / Ubuntu NVIDIA GPU，自动选择持久化目录、配置国内镜像源、按显存推荐 `musetalk` / `wav2lip`、安装依赖、检查并下载权重、转换素材并启动 `8010`。 |
| Windows 一键部署 | `deploy/gpu-worker/oneclick-windows.ps1` 面向本机 Windows NVIDIA RTX，支持 `-Mode`（`auto` / `docker` / `conda`）、`-Model`、`-AvatarId`、`-Port` 与 `-SkipInstall`，自动对齐头像目录并输出本机与局域网 PersonaCast 地址。 |
| 实时状态查询 | `GET /api/live-engine/status` 返回 `enabled`、`base_url`、`push_audio`、`active_sessionid`、`current_audiotype` 与 `speaking`，浏览器仍只访问本机 Sidecar。 |
| 全身动作实时切换 | `POST /api/live-engine/action` 以 `audiotype`（`0..99`）与 `reinit`（默认 `true`）桥接 LiveTalking `/set_audiotype`；无活动外接会话时返回 `200` 与 `applied=false`，非法编号返回 `400 INVALID_ARGUMENT`。 |
| 才艺库联动 | `TalentClip.livetalking_audiotype` 可绑定 `custom_video.json` 中的动作编号；纯 GPU 才艺可令 `video_url=""`，但 `video_url` 与 `livetalking_audiotype` 至少提供一项。外接 LiveTalking 会话活动时，表演才艺会同步切换全身动作；`PUT /api/talents/{talent_id}` 传 `null` 可清除绑定，前提是保留非空 `video_url`。 |

## V15.0 知识库与自动直播审核 · Knowledge Base & Live Moderator

V15.0 把高频问答、自动欢迎与感谢、行业违禁词和直播审核收进本机 Sidecar，不引入外部向量数据库或第三项云服务。

| 能力 | 说明 |
| :--- | :--- |
| 知识库 FAQ 防幻觉 RAG | `knowledge.json` 保存商品、物流、售后、活动与通用问答；启用条目经零依赖本地检索后注入 LLM 提示词，用本机事实约束回复，并提供知识库 CRUD 与一键种子接口。 |
| 自动直播审核 | `live_moderator` 支持带冷却的自动欢迎、按礼物价值阈值与模板触发的感谢，以及按屏蔽关键词和用户过滤弹幕；命中事件以 `"blocked"` 丢弃，不进入互动队列。 |
| 自定义行业违禁词与话术轮播 | `custom_banned_words` 与内置合规词库共同过滤字幕和 TTS 内容；话术轮播减少重复播报。 |
| 8 项精简控制台 | 控制台收敛为 8 项直播工作流导航，移除冗余的 `HardwarePanel` 与 `GuidePanel`。 |

## V16.0 Broadcast Studio Pro 演播室、实时监控与复盘报告 · Broadcast Studio Pro, Monitor & Session Review

V16.0 把专业演播室视觉、实时健康观测、人工交接与场次复盘整合进现有本机控制台，直播画面与数据仍只经过 `127.0.0.1:8765`。

| 能力 | 说明 |
| :--- | :--- |
| Broadcast Studio Pro 全新专业深色演播室 UI | 统一深色控制台层级、高对比度演播状态与专业导播信息密度，让直播状态、关键操作和异常提示更易扫读。 |
| 实时监控遥测与告警时间线 | `Monitor.watch()` 通过 `GET /api/monitor/status` 展示运行时健康、连接与延迟遥测、待处理交接数和 `info` / `warning` / `critical` 告警；`POST /api/monitor/alerts/clear` 可清空告警时间线。 |
| 人工交接队列 | `ManualHandoff` 归集高意向、复杂售后与待接管弹幕；通过 `GET /api/handoffs` 查看，并用 `DELETE /api/handoffs/{handoff_id}` 核销处理。 |
| 一键 Markdown 场次复盘报告 | `Review.report()` 自动汇总互动、弹幕、AI、合规、交接与告警数据，保存至 `reviews.json`；支持 `GET /api/reviews`、`POST /api/reviews/generate`、`GET /api/reviews/{report_id}/markdown` 与 `DELETE /api/reviews/{report_id}`。 |

## V17.0 Live Cockpit 现场台 · Live Cockpit

V17.0 将直播现场所需的素材、画面、商品进度、互动与计数集中到 Live Cockpit。

| 能力 | 说明 |
| :--- | :--- |
| Live Cockpit 素材库 | 集中查看直播可用素材。 |
| 真实舞台预览 | 在现场台内查看实际舞台画面。 |
| SKU 轮播清单 | 展示商品轮播顺序与当前卖点进度，并可通过 `POST /api/products/{product_id}/select` 手动选择任意已保存商品。 |
| 最近弹幕 | 集中查看最近进入直播的弹幕。 |
| 本机计数器 | 在本机显示现场计数。 |

## 抖音弹幕外部转发 · Douyin Webhook

从 V6.0 起，`/api/danmaku/webhook/{platform}` 接受全部 9 个平台，并支持 `order`、`like` 与可选 `product_name`；以下保留抖音转发示例。

抖音或第三方弹幕转发器向以下固定回环地址 `POST` JSON：

```text
http://127.0.0.1:8765/api/danmaku/webhook/douyin
```

请求体支持单条事件，或 `{ "events": [...] }` 批量数组。响应位于统一信封的 `data` 中，字段为 `platform`、`accepted`、`dropped` 与 `danmaku_ids`。

单条事件：

```json
{
  "user": "夜航星",
  "text": "主播，这件外套适合春天通勤穿吗？",
  "event_type": "chat",
  "priority": "P1",
  "room_id": "douyin-room-1234567890"
}
```

批量事件：

```json
{
  "events": [
    {
      "user": "夜航星",
      "text": "主播，这件外套适合春天通勤穿吗？",
      "event_type": "chat",
      "priority": "P1",
      "room_id": "douyin-room-1234567890"
    },
    {
      "user": "橘子汽水",
      "text": "送出小心心",
      "event_type": "gift",
      "priority": "P0",
      "gift_name": "小心心",
      "gift_value": 1,
      "room_id": "douyin-room-1234567890"
    }
  ]
}
```

响应：

```json
{
  "ok": true,
  "data": {
    "platform": "douyin",
    "accepted": 2,
    "dropped": 0,
    "danmaku_ids": [
      "dm_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
      "dm_01J8Z3K4M5N6P7Q8R9S0T1U2W4"
    ]
  }
}
```

- `accepted + dropped` 等于 `danmaku_ids` 长度；每个输入事件都会返回一个 `dm_` ID，被丢弃事件也有 ID。
- `event_type` 可省略，默认 `chat`；`gift` / `superchat` / `order` 省略 `priority` 时按 `P0` 处理，`chat` / `join` 按 `P1`，`like` 按 `P2`。
- 兼容别名：`nickname`、`content`、`comment` 与 `type`。未知字段返回 `400 INVALID_ARGUMENT`。
- 事件进入统一弹幕队列，复用 P0/P1/P2 优先级、去重、P2 聚合与 TTL 规则；重复、P2 聚合或 P2 队列满计入响应 `dropped`，HTTP 仍为 `200`。TTL 过期在出队时标记为 `dropped` 并广播，不回溯修改该响应计数。
- 该端点无需先连接抖音平台，转发器与 PersonaCast 运行在同一台电脑即可；服务只监听 `127.0.0.1`，不会暴露到局域网。

## GitHub Actions 云端构建 · Cloud Builds

仓库采用 100% 云端构建。依赖安装、Vite 编译、PyInstaller sidecar 和 Electron 安装包都只在 GitHub Actions runner 上执行；本地 macOS 不运行安装或编译命令。

### 1. 授予 workflow scope

`.github/workflows/*` 需要 GitHub CLI 的 `workflow` scope。已经安装并登录 `gh` 后执行：

```bash
gh auth refresh -h github.com -s workflow
```

### 2. 启用工作流

仓库当前把工作流源文件放在 `deploy/workflows/build-desktop.yml`。在仓库根目录复制到 GitHub 识别的位置并提交：

```bash
mkdir -p .github/workflows
cp deploy/workflows/build-desktop.yml .github/workflows/build-desktop.yml
git add .github/workflows/build-desktop.yml
git commit -m "ci: enable PersonaCast desktop builds"
git push
```

Windows PowerShell 可用 `New-Item -ItemType Directory -Force .github/workflows` 与 `Copy-Item deploy/workflows/build-desktop.yml .github/workflows/build-desktop.yml` 完成同样的准备工作。

确保仓库 `Settings → Actions → General` 已允许 Actions 运行。

### 3. 触发与下载

- **自动**：推送 `main`、向 `main` 提 PR，或推送 `v*` 标签。
- **手动**：GitHub → Actions → `Build PersonaCast Desktop` → `Run workflow`。
- **正式 Release**：推送 `v*` 标签，例如：
  ```bash
  git tag v1.0.0
  git push origin v1.0.0
  ```
  macOS 与 Windows 打包成功后，工作流会创建 GitHub Release，上传安装包与 `SHA256SUMS.txt`。

| 位置 | 名称 | 产物 |
| :--- | :--- | :--- |
| Actions Artifacts | `PersonaCast-macOS-arm64` | `PersonaCast-macOS-arm64.dmg`、`PersonaCast-macOS-arm64.zip` |
| Actions Artifacts | `PersonaCast-Windows-x64` | `PersonaCast-Windows-x64-Setup.exe`、`PersonaCast-Windows-x64-Portable.exe` |
| GitHub Release | `v*` 标签 | 上述文件 + `SHA256SUMS.txt` |

Actions Artifacts 是 ZIP 包，默认保留 14 天；需要长期分发时使用 Release。未配置签名 `secrets` 时仍可产出安装包，但 macOS Gatekeeper 或 Windows SmartScreen 可能提示未知开发者；正式分发应配置签名与公证凭据。

## 可选：本地神经真人渲染 · Optional Neural Photorealistic Rendering

默认的 `realtime-video-canvas` 是零权重真人路径，开箱即可使用。只有当你想把真人形象升级为本地神经渲染时，才需要安装可选权重。PersonaCast 不在运行时联网下载模型。

| 平台 | 驱动目录 | 加速器 |
| :--- | :--- | :--- |
| macOS arm64 | `musetalk-mlx` | MLX |
| macOS arm64 | `onnx-coreml` | CoreML |
| Windows x64 | `musetalk-cuda`、`ditto-cuda` | CUDA |
| Windows x64 | `onnx-directml` | DirectML |

1. 按 [`models/`](./models/) 与 [`models/README.md`](./models/README.md) 准备权重、`manifest.json`、配置文件和 SHA-256 校验记录。
2. 在 PersonaCast 菜单选择「文件 → 打开模型目录」，把驱动目录放入该目录。
3. 回到控制台「形象」，选择「真人」，在「真人驱动」中选择已检测到的驱动并应用。

模型目录解析顺序为 `PERSONACAST_MODELS_DIR` → 开发态 `models/` → 用户数据目录。安装包只携带说明和 manifest，不包含权重；目录名、`manifest.json` 中的 `driver`、`entry` 与 `files` 必须一致。

## 文档索引 · Documentation

- **[架构契约 ARCHITECTURE_CONTRACT.md](./ARCHITECTURE_CONTRACT.md)**：唯一技术准绳。固定运行时拓扑、硬件载荷、`<ctrl>` 协议、REST/WebSocket 全量 Schema、目录树与 CI 契约。
- **[GPU Worker 部署指南 deploy/gpu-worker/README.md](./deploy/gpu-worker/README.md)**：外接 GPU 全身真人引擎的 Windows / 云端部署、权重与动作素材规范、PersonaCast 接入与排障。
- **[工程开发宪章 DEVELOPMENT.md](./DEVELOPMENT.md)**：零本地构建、Boop 审核 + Codex 三模型协作、双平台云构建、极简验证与安全规则。
- **[本地模型目录 models/README.md](./models/README.md)**：可选神经真人驱动的目录解析、manifest 规则、校验与故障定位。
- **[终极落地方案_全云端多功能数字人直播系统.md](./终极落地方案_全云端多功能数字人直播系统.md)**：产品形态、两项云 API、硬件自适应、四导演、成本模型与分阶段路线图。
- **前期调研档案**：
  - [独立小项目与小网站数字人实战方案.md](./独立小项目与小网站数字人实战方案.md)
  - [电商与主流云端数字人商业架构调研.md](./电商与主流云端数字人商业架构调研.md)
  - [数字人直播深度调研与架构方案.md](./数字人直播深度调研与架构方案.md)

## 构建规则 · Build Policy

本项目采用 **100% GitHub Actions 双平台云端构建**：`macos-latest` 产出 `arm64`，`windows-latest` 产出 `x64`。唯一工作流源文件是 `deploy/workflows/build-desktop.yml`；它负责 Vite 构建、PyInstaller Sidecar 打包、Electron 安装包生成与 `SHA256SUMS.txt`。启用方式与产物见上文「GitHub Actions 云端构建」。

本地 macOS 机器严禁执行 `npm install`、`pnpm install`、`yarn`、`vite build`、`pip install`、`uv sync`、`pyinstaller`、`electron-builder`、`docker build` 或任何等价安装/编译/打包命令。本地只写源码、审 Diff、跑 Git。
