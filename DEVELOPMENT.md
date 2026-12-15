# PersonaCast · 工程开发宪章与研发协作规范

> **项目代号**：`PersonaCast`（全云端双模多模态实时数字人直播系统）  
> **核心定位**：零本地显卡依赖、零大厂黑盒绑定，支持**超写实真人（Ditto / MuseTalk 1.5 / Simli）**与 **3D VRM / Live2D** 双形象热切换，覆盖**电商带货、游戏陪玩、深夜讲故事、实时语音连麦**四大场景的秒级互动直播引擎。

---

## 一、 最高研发铁律（全体 Agent 必须死守）

### 1. 严禁本机编译与依赖安装（100% GitHub 云端构建）
- **本机零构建**：严禁在本地开发机（macOS）执行 `npm install`、`pnpm install`、`yarn`、`vite build`、`pip install`、`poetry install`、`docker build` 等任何依赖安装、前端打包、二进制编译或容器构建操作。
- **本机职责边界**：本地工作区仅用于源码编写、静态代码审阅（Diff Review）、配置文件维护与 Git 版本提交推送。
- **唯一构建阵地**：所有编译、类型检查、前端打包及 Docker 镜像构建（推送至 GHCR `ghcr.io/versior/personacast`）**全部交由 GitHub Actions 云端流水线**自动完成。

### 2. 主控与编码职责彻底分离（Boop 督导 + Codex 三模型执行）
- **Boop（主控架构师 / 审核官）**：
  - **只管方向与审核，不亲自手写业务代码**。
  - 负责架构设计、模块接口定义、任务拆解派发、代码 Diff 逐行审核、把控工程边界，以及核验 GitHub Actions 云端构建状态。
- **Codex 子代理军团（唯一编码与工程执行者）**：
  - 所有具体代码编写、文件修改、脚本实现，一律由主控调用子代理驱动 `codex`（Provider: `magpie`），且**严格限定仅使用以下三个指定模型**：

| 指定模型显示名称 | Codex 精确模型 ID (`-m`) | 角色分工与适用任务 |
| :--- | :--- | :--- |
| **6.3 Astra · 大肥鱼工益** | `apikey/gpt-6.3-astra` | **核心攻坚模型**：负责高并发/强状态核心逻辑（`Pipecat` 全双工流式打断管道、火山豆包 TTS V3 二进制双向流式客户端、音画 PTS 同步、四大场景导演状态机） |
| **6.2 Sol · 大肥鱼工益** | `apikey/gpt-6.2-sol` | **全栈主力模型**：负责 `stage-web` 前端统一 1080P 舞台（React + `@pixiv/three-vrm` + `pixi-live2d-display` + 真人 WebRTC 图层）、运营夺权控制台、弹幕网关与无头云推流脚本 |
| **DeepSeek V4.1 Flash · 公益** | `agentrouter/deepseek-v4.1-flash` | **极速轻量模型**：负责数据 Schema/接口类型定义、配置文件、违禁词库整理、样板代码生成、小范围快速修补与文档同步 |

#### 标准子代理调用范式
主控通过子代理（`invoke_subagent` / `paseo`）调用非交互式 Codex 执行编码任务：
```bash
# 示例 1：派发核心架构模块给 6.3 Astra
codex exec -m "apikey/gpt-6.3-astra" -s workspace-write -C "/Users/versior/Desktop/数字人" "<明确的文件范围、接口契约与禁止本机编译约束>"

# 示例 2：派发前后端常规功能给 6.2 Sol
codex exec -m "apikey/gpt-6.2-sol" -s workspace-write -C "/Users/versior/Desktop/数字人" "<明确的文件范围、接口契约与禁止本机编译约束>"

# 示例 3：派发轻量配置与快速修补给 DeepSeek V4.1 Flash
codex exec -m "agentrouter/deepseek-v4.1-flash" -s workspace-write -C "/Users/versior/Desktop/数字人" "<明确的文件范围与修改指令>"
```

### 3. 极简验证纪律（拒绝过度测试）
- **不做多余测试**：严禁编写庞大的单元测试套件、形式主义的 Mock 测试、无意义的覆盖率填充测试或脱离真实运行链路的假测试脚本。
- **最小充分验收**：
  1. 主控静态审核代码逻辑、状态流转、异常边界与契约一致性；
  2. 推送到 GitHub 后，由 **GitHub Actions 云端编译与镜像构建通过**作为编译级验收标准；
  3. 部署到云端算力机后，直接用真实 API 跑最小端到端冒烟链路验证。

---

## 二、 锁定的系统架构与模块边界

详细技术方案见同目录 [终极落地方案_全云端多功能数字人直播系统.md](./终极落地方案_全云端多功能数字人直播系统.md)。核心架构约束如下：

1. **后端大脑 (`backend/`)**：
   - Python 3.11 + `FastAPI` + `Pipecat` 流式帧编排。
   - **多模态感知**：接入多模态大模型（`Doubao-1.5-vision-pro` 等），统一输出 `<ctrl emotion="..." motion="..." ui="..."/>` 首包控制指令 + 口语台词，按首个短句标点极速切分。
   - **语音合成**：接入**火山引擎豆包 TTS WebSocket V3 双向流式**（`24kHz PCM` + 80+ 情绪标签 + `enable_timestamp` 字级时间戳）。
   - **互动调度与防封**：8 秒过期弹幕丢弃、`P0(硬打断)/P1(句末插队)/P2(刷屏聚合)` 队列、毫秒级《广告法》极限词与敏感词拦截网。
   - **四大导演状态机**：`ECOMMERCE`（带货断点续讲 + 商品 RAG）、`GAMING`（`0.5 FPS` 抽帧 + 突变触发看屏吐槽）、`STORY`（剧本节拍 + BGM 闪避 + 15s 弹幕分支投票）、`VOICE_CHAT`（连麦 VAD 打断 + 运营后台真人一键夺权）。
2. **统一直播舞台与控制台 (`stage-web/`)**：
   - React + TypeScript + Vite 构建单一 `1920×1080` 舞台页（`LiveStage`）及运营控制台（`AdminPanel`）。
   - 双形象图层热切换：支持**真人超写实 WebRTC 图层**（对接云端 `LiveTalking` `Ditto/MuseTalk 1.5` 或 `Simli` API）与**虚拟形象透明画布**（`@pixiv/three-vrm` 3D VRM + `pixi-live2d-display` Live2D）。
3. **云端无桌面推流 (`deploy/`)**：
   - 面向仙宫云 / AutoDL 等 Linux GPU 云实例，使用 `Xvfb` + `Headless Chromium (--use-gl=egl)` + `PulseAudio` + `FFmpeg (h264_nvenc)` 直接硬编推流至抖音 / B站 RTMP，零 OBS 依赖。

---

## 三、 标准开发工作流（Git & CI 闭环）

1. **任务派单**：Boop 拆解当前阶段子任务，指派对应梯队的 Codex 模型（`6.3 Astra` / `6.2 Sol` / `DeepSeek V4.1 Flash`）在工作区写入源码（严禁在本地装包或编译）。
2. **主控审核**：Boop 审查 `git status` 与 `git diff`，核对代码是否精炼、无冗余防御分支、无多余测试文件、无硬编码密钥。
3. **云端编译**：提交并推送至 GitHub `Versior/PersonaCast`，由 GitHub Actions 自动执行前端构建、Python 静态语法校验与云端容器镜像编译；若云端构建报错，Boop 提取日志指派 Codex 子代理精准修复。
