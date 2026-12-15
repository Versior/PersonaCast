# PersonaCast

**Mac Apple Silicon `arm64` + Windows `x64` 独立桌面 AI 数字人直播软件。** 安装后填入两项云 API 凭据即可开播；数字人渲染、口型驱动、动作切换、弹幕互动、商品卡、故事投票与 OBS 透明舞台都在本机完成。

PersonaCast 不租云 GPU，不购买按分钟计费的第三方数字人 SaaS，也不需要云端推流服务器。经常性云成本只有两项：**火山引擎豆包 TTS WebSocket V3** 和 **多模态 LLM API**。软件本身与本地渲染不按分钟收费。

## PersonaCast 是什么 · What It Is

| 维度 | 说明 |
| :--- | :--- |
| 产品形态 | Mac Apple Silicon 与 Windows x64 独立桌面直播软件 |
| 云成本 | 仅火山引擎豆包 TTS V3 + 多模态 LLM API，按实际用量计费 |
| 零 GPU 租金 | 本机 Metal / Direct3D / CPU 渲染，无云显卡实例 |
| 开箱形象 | 程序化 3D VRM、Live2D 风格、单图/视频真人，无需先下载权重 |
| 直播模式 | 电商带货、游戏陪玩、深夜故事、语音连麦 |
| OBS 出口 | `http://127.0.0.1:8765/stage?transparent=1`，`1920×1080`、`60fps`、Alpha 透明 |
| 本地服务 | 控制台 `http://127.0.0.1:8765/console`，WebSocket `ws://127.0.0.1:8765/ws/stage` |

## 两项云 API · Two Cloud APIs

1. **火山引擎豆包 TTS WebSocket V3 双向流式**：`24kHz Int16 PCM`、字级时间戳、80+ 情绪标签、ICL 声音复刻。
2. **多模态 LLM API**：OpenAI-compatible，支持 `doubao-1.5-vision-pro`、`qwen-vl`、`gemini` 等。

除此之外没有云 GPU 租金、数字人按分钟授权费或推流服务器订阅费。本地 VRM、Live2D、`realtime-video-canvas` 渲染与可选 MLX/CoreML/CUDA/DirectML 神经驱动都在用户电脑上运行。

## 核心能力 · Highlights

- **零权重开箱**：内置程序化 3D VRM 兼容形象、2D Live2D 风格傀儡、单图 2.5D 真人与多状态真人视频图，不需要预先下载模型。
- **硬件自适应**：macOS 使用 Metal WebGL2、MLX、CoreML；Windows 使用 Direct3D/WebGL2、CUDA、DirectML。`backend/services/hardware_detector.py` 自动推荐驱动，`real_avatar_engine.py` 负责帧输出。
- **四种直播导演**：`ECOMMERCE` 电商带货、`GAMING` 游戏陪玩、`STORY` 深夜故事、`VOICE_CHAT` 语音连麦。
- **`<ctrl>` 流式协议**：LLM 首包控制情绪、动作与舞台 UI；标签在 TTS 与字幕前剥离。
- **弹幕兼容**：Bilibili `proto_ver=2/3` 的 zlib / Brotli 压缩包在 macOS 与 Windows 打包 sidecar 中均可直接解包；抖音连接器与商品卡、故事投票、人工接管同样可用。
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
   - **多模态 LLM**：`API 地址`、`模型`、`API Key`。
   - **火山引擎 TTS**：`App ID`、`Access Token`、`Resource ID`、`音色`、`集群`。
   - 点击「保存设置」。凭据只写入本机用户数据目录，下次开播时生效。
3. **在「形象」选择数字人。** 类型可选 `VRM`（3D）、`Live2D` 或 `真人`（Photorealistic）。VRM 与 Live2D 内置程序化形象，也可上传自己的资产；真人默认使用内置示例，可替换为图片与状态视频。确认缩放、偏移后点击「应用形象」。
4. **切换直播模式。** 在控制台顶部选择「电商带货」`ECOMMERCE`、「游戏陪玩」`GAMING`、「深夜故事」`STORY` 或「语音连麦」`VOICE_CHAT`，然后点击「开始直播」。
5. **接入 OBS。** 添加「浏览器」源，URL 填：
   ```text
   http://127.0.0.1:8765/stage?transparent=1
   ```
   分辨率设为 `1920 × 1080`，FPS 设为 `60`。控制台总览页的「复制 OBS 地址」可直接复制。若画面出现不透明背景，确认 URL 带 `transparent=1`，并移除自定义 CSS 中的不透明背景。需要由 OBS 直接控制舞台音频时，勾选浏览器源的「Control audio via OBS」；否则使用系统音频采集。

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
