# PersonaCast

**跨平台桌面 AI 数字人直播软件。** 支持 macOS Apple Silicon `arm64` 与 Windows `x64`，安装后填入两项云 API 密钥即可开播。

PersonaCast 把数字人导演、语音合成、口型驱动、动作切换、弹幕互动、商品卡、故事投票与 OBS 透明舞台装进一台本地电脑。它不租云 GPU，不购买按分钟计费的第三方数字人 SaaS，也不要求云端推流服务器。

## 只付两项云 API

1. **火山引擎豆包 TTS WebSocket V3 双向流式**：`24kHz Int16 PCM`、字级时间戳、80+ 情绪标签、ICL 声音复刻。
2. **多模态 LLM API**：OpenAI-compatible，支持 `doubao-1.5-vision-pro`、`qwen-vl`、`gemini` 等。

除此之外固定成本为 `0`。本地 VRM、Live2D、`realtime-video-canvas` 渲染与可选 MLX/CoreML/CUDA/DirectML 神经驱动都在用户电脑上运行。

## 核心能力

- **零权重开箱**：内置程序化 3D VRM 兼容形象、2D Live2D 风格傀儡、单图 2.5D 真人与多状态真人视频图，不需要预先下载模型。
- **硬件自适应**：macOS 使用 Metal WebGL2、MLX、CoreML；Windows 使用 Direct3D/WebGL2、CUDA、DirectML。`backend/services/hardware_detector.py` 自动推荐驱动，`real_avatar_engine.py` 负责帧输出。
- **四种直播导演**：`ECOMMERCE` 电商带货、`GAMING` 游戏陪玩、`STORY` 深夜故事、`VOICE_CHAT` 语音连麦。
- **`<ctrl>` 流式协议**：LLM 首包控制情绪、动作与舞台 UI；标签在 TTS 与字幕前剥离。
- **OBS 透明舞台**：浏览器源直接加载 `http://127.0.0.1:8765/stage?transparent=1`，`1920×1080`、`60fps`、Alpha 透明。
- **本地全双工**：`ws://127.0.0.1:8765/ws/stage` 承载字幕、24kHz PCM、打断、弹幕、商品、投票与遥测。

## 快速开始

1. 发布后，从 GitHub Releases 下载 `PersonaCast-macOS-arm64.dmg` 或 `PersonaCast-Windows-x64-Setup.exe`。
2. 启动 PersonaCast，打开控制台 `http://127.0.0.1:8765/console`。
3. 填入火山 TTS 的 `app_id`、`access_token`、`resource_id`、`voice_type`、`cluster`。
4. 填入多模态 LLM 的 `base_url`、`model`、`api_key`。
5. 选择形象与模式，启动会话。
6. 在 OBS 添加浏览器源：`http://127.0.0.1:8765/stage?transparent=1`，设为 `1920×1080`、`60fps`，开启透明背景与 OBS 音频控制。

当前仓库处于架构契约冻结与实现阶段。安装包由 CI 构建，不在本地生成。

## 文档索引

- **[架构契约 ARCHITECTURE_CONTRACT.md](./ARCHITECTURE_CONTRACT.md)**：唯一技术准绳。固定运行时拓扑、硬件载荷、`<ctrl>` 协议、REST/WebSocket 全量 Schema、目录树与 CI 契约。
- **[工程开发宪章 DEVELOPMENT.md](./DEVELOPMENT.md)**：零本地构建、Boop 审核 + Codex 三模型协作、双平台云构建、极简验证与安全规则。
- **[终极落地方案 终极落地方案_全云端多功能数字人直播系统.md](./终极落地方案_全云端多功能数字人直播系统.md)**：产品形态、两项云 API、硬件自适应、四导演、成本模型与分阶段路线图。
- **前期调研档案**：
  - [独立小项目与小网站数字人实战方案.md](./独立小项目与小网站数字人实战方案.md)
  - [电商与主流云端数字人商业架构调研.md](./电商与主流云端数字人商业架构调研.md)
  - [数字人直播深度调研与架构方案.md](./数字人直播深度调研与架构方案.md)

## 构建规则

本项目采用 **100% GitHub Actions 双平台云端构建**：

| Runner | 目标 | 产物 |
| :--- | :--- | :--- |
| `macos-latest` | `arm64` | `PersonaCast-macOS-arm64.dmg`、`PersonaCast-macOS-arm64.zip` |
| `windows-latest` | `x64` | `PersonaCast-Windows-x64-Setup.exe`、`PersonaCast-Windows-x64-Portable.exe` |

唯一工作流是 `deploy/workflows/build-desktop.yml`。它负责 Vite 构建、PyInstaller Sidecar 打包、Electron 安装包生成与 `SHA256SUMS.txt`。

本地 macOS 机器严禁执行 `npm install`、`pnpm install`、`yarn`、`vite build`、`pip install`、`uv sync`、`pyinstaller`、`electron-builder`、`docker build` 或任何等价安装/编译/打包命令。本地只写源码、审 Diff、跑 Git。
