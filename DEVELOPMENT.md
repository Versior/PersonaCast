# PersonaCast 工程开发宪章与协作规范

> **项目代号**：`PersonaCast`
>
> **产品形态**：macOS Apple Silicon `arm64` 与 Windows `x64` 独立桌面软件。
>
> **架构基线**：[`ARCHITECTURE_CONTRACT.md`](./ARCHITECTURE_CONTRACT.md)。该文件是唯一技术契约，任何实现、Schema、类型与本文冲突时，以契约为准。
>
> **成本基线**：只支付火山引擎豆包 TTS WebSocket V3 与多模态 LLM API 两项云服务费用。零云 GPU 租金，零第三方数字人 SaaS 费用。
>
> **冻结日期**：2026-12-16

---

## 一、生产级交付与重构宪章

本节是 PersonaCast 的最高工程标准，适用于所有实现、重构、修复与文档任务。任何局部便利、既有实现或“最小改动”偏好都不得覆盖本节。

### 1. 默认生产级交付

- 正确性、代码审美、可读性、概念一致性与长期可维护性是默认优先级。
- 不得因为工作量、改动范围或交付速度而缩小必要范围、保留错误结构或降低设计质量。
- “能跑”不是完成标准；交付必须可理解、可验证、可演进。

### 2. 边界、命名与唯一概念

- 模块边界必须清晰，名称必须准确表达职责，数据流必须自然且可追踪。
- 每个领域概念只能有一个规范名称与一套规范 Schema。
- 禁止同义词并行、重复模型、字段别名、隐式映射层，以及文档、Python、TypeScript 之间的概念漂移。

### 3. 架构决定改动范围

- 不为追求最小 Diff 而叠加补丁、特判分支或与目标结构冲突的临时代码。
- 当现有结构阻碍正确实现时，应主动重构；当实现已经过时时，应直接重写；被替换代码必须删除。
- 改动范围由目标架构、真实调用链与契约决定，不由“少改几个文件”决定。

### 4. 单一运行现实

- 除非少爷明确要求，不得新增遗留字段别名、兼容 Shim、双写、已废弃路径或第二套执行入口。
- 禁止静默删除少爷的数据。涉及数据删除、结构迁移或不可逆变化时，必须有明确需求、安全迁移方案或少爷的明确授权。
- 已替换的实现必须彻底退出生产路径，不以注释、死代码或隐藏开关继续存在。

### 5. 只构建当前需要

- 仅实现当前需求直接需要的抽象、接口、配置与依赖。
- 禁止预想式扩展点、未使用依赖、无人调用的通用框架和为低概率假设增加的分支。
- 复用必须有真实收益；抽象必须有稳定职责；新增复杂度必须能由当前需求证明。

---

## 二、最高研发铁律

### 1. 本机零构建、零安装、零编译

严禁在本地 macOS 机器执行以下任何命令：

- `npm install`
- `pnpm install`
- `yarn`
- `npm run build`
- `vite build`
- `tsc` 项目构建
- `pip install`
- `uv sync`
- `poetry install`
- `pyinstaller`
- `electron-builder`
- `docker build`
- 任何等价的前端打包、Python 依赖安装、二进制编译或容器构建命令

本机只允许：

1. 读取与检索源码。
2. 使用 `apply_patch` 等工具编写或修改源码。
3. 运行 `git status`、`git diff`、`git log` 等版本检查。
4. 审阅文档、Schema、接口契约与 Diff。
5. 提交并推送 Git。

依赖安装、TypeScript 编译、Vite 打包、PyInstaller 打包、Electron 安装包生成，全部在 GitHub Actions 云端完成。本地不产生 `node_modules`、`.venv`、`dist`、`build`、`release` 等构建产物。

### 2. 唯一云构建阵地

活动工作流的唯一权威文件：

```text
.github/workflows/build-desktop.yml
```

`deploy/workflows/build-desktop.yml` 是同步镜像。`verify-and-prepare` 会用 `cmp -s` 检查镜像与活动工作流一致。

该工作流使用双平台矩阵：

| Job | Runner | 目标 | 产物 |
| :--- | :--- | :--- | :--- |
| `verify-and-prepare` | `ubuntu-latest` | Python 编译检查、TypeScript 类型检查、Vite 构建 | `stage-web-dist` |
| `package-macos` | `macos-15` | `arm64`，PyInstaller Sidecar + Electron 打包 | `PersonaCast-macOS-arm64.dmg`、`PersonaCast-macOS-arm64.zip` |
| `package-windows` | `windows-latest` | `x64`，PyInstaller Sidecar + Electron 打包 | `PersonaCast-Windows-x64-Setup.exe`、`PersonaCast-Windows-x64-Portable.exe` |
| `release` | `ubuntu-latest` | 标签 `v*` 发布 | GitHub Release + `SHA256SUMS.txt` |

固定工具链：Python `3.11`、Node.js `22`、pnpm `9`。

`deploy/workflows/cloud-build.yml` 是旧流程，已废弃，不得作为构建、验证或发布依据。

### 3. 产品与架构锁定

PersonaCast 由三层组成：

```text
desktop/     Electron 桌面壳：窗口、单实例、Sidecar 生命周期、桌面截屏
stage-web/   React + Vite：OBS 舞台、运营控制台、VRM/Live2D/真人渲染
backend/     Python 3.11 + FastAPI：协议、导演、TTS、LLM、弹幕、资产
```

固定本地地址：

| 用途 | 地址 |
| :--- | :--- |
| Sidecar Base URL | `http://127.0.0.1:8765` |
| 运营控制台 | `http://127.0.0.1:8765/console` |
| OBS 透明舞台 | `http://127.0.0.1:8765/stage?transparent=1` |
| 不透明预览 | `http://127.0.0.1:8765/stage` |
| 全双工 WebSocket | `ws://127.0.0.1:8765/ws/stage` |

付费云服务只有两项：

1. 火山引擎豆包 TTS WebSocket V3 双向流式：`24kHz Int16 PCM`、字级时间戳、80+ 情绪标签、ICL 声音复刻。
2. OpenAI-compatible 多模态 LLM API：`doubao-1.5-vision-pro`、`qwen-vl`、`gemini` 等。

不得引入云 GPU 租用、按分钟数字人 SaaS、云端无头浏览器推流服务器或第三家 ASR API。

### 4. 密钥与隐私

- 严禁硬编码 API Key、Access Token、Cookie、密码、真实用户数据。
- 仓库只允许提交 `.env.example`；真实密钥写入用户数据目录的 `config.json`。
- macOS 配置路径：`~/Library/Application Support/PersonaCast/config.json`。
- Windows 配置路径：`%APPDATA%\PersonaCast\config.json`。
- `config.json` 权限 `0600`，原子写入。
- 日志中的 `api_key`、`access_token`、`cookie` 必须脱敏。
- 不得在公开网络、Issue、PR、CI 日志中暴露真实身份、位置、学术或技术背景。

---

## 三、角色分工与三模型协作

### 1. Boop（主控架构师 / 审核官）

Boop 的职责严格限定为：

1. 维护架构方向、模块边界与技术契约。
2. 拆解任务，指定文件范围与契约章节。
3. 审查 `git diff`，检查契约一致性、密钥泄露、无关改动、冗余防御与测试文件。
4. 核验 GitHub Actions 双平台构建状态。
5. 维护 `ARCHITECTURE_CONTRACT.md`、`DEVELOPMENT.md`、`终极落地方案_全云端多功能数字人直播系统.md`、`README.md` 等文档。

Boop 不手写业务代码，不直接修改 `backend/`、`stage-web/`、`desktop/` 的业务源码。业务代码与工程文件只能由 Codex 子代理执行。

### 2. Codex 子代理（唯一编码执行者）

所有业务源码与工程文件的编写、修改、脚本实现，必须由 Boop 派发子代理完成。只允许以下三个模型：

| 显示名称 | 精确模型 ID | 角色 |
| :--- | :--- | :--- |
| **6.3 Astra · 核心攻坚模型** | `apikey/gpt-6.3-astra` | 火山 TTS V3 双向流、全双工音频管线、`<ctrl>` 解析、四场景导演、`real_avatar_engine`、打断与状态机 |
| **6.2 Sol · 全栈主力模型** | `apikey/gpt-6.2-sol` | `stage-web` 舞台与控制台、Electron 桌面壳、Sidecar 生命周期、屏幕采集、资产上传 UI、WebSocket 客户端 |
| **DeepSeek V4.1 Flash · 极速轻量模型** | `agentrouter/deepseek-v4.1-flash` | `schemas.py`、`contract.ts`、配置样板、合规词库整理、小范围修补、文档同步 |

禁止使用未列出的模型执行编码任务。禁止把核心攻坚任务交给轻量模型，禁止让多个模型同时修改同一文件。

### 3. 标准派发范式

```bash
codex exec -m "apikey/gpt-6.3-astra" -s workspace-write -C "/Users/versior/Desktop/数字人" "<任务：文件范围、契约章节、验收标准、禁止本机构建>"

codex exec -m "apikey/gpt-6.2-sol" -s workspace-write -C "/Users/versior/Desktop/数字人" "<任务：文件范围、契约章节、验收标准、禁止本机构建>"

codex exec -m "agentrouter/deepseek-v4.1-flash" -s workspace-write -C "/Users/versior/Desktop/数字人" "<任务：文件范围、契约章节、轻量修改>"
```

每次派发必须包含：

1. 允许修改的文件绝对路径或目录范围。
2. 必须遵守的 `ARCHITECTURE_CONTRACT.md` 章节编号。
3. 明确的输入、输出、错误语义。
4. “禁止本机安装、构建、测试”的硬约束。
5. “不得新增测试文件、Mock 套件、覆盖率配置”的硬约束。
6. 交付时需要报告的改动、验证方式与未覆盖项。

### 4. 文件所有权

| 范围 | 主责模型 |
| :--- | :--- |
| `backend/services/volcengine_tts.py` | 6.3 Astra |
| `backend/services/real_avatar_engine.py` | 6.3 Astra |
| `backend/services/audio_pipeline.py` | 6.3 Astra |
| `backend/protocol/ctrl_parser.py` | 6.3 Astra |
| `backend/directors/` | 6.3 Astra |
| `stage-web/src/stage/` | 6.2 Sol |
| `stage-web/src/console/` | 6.2 Sol |
| `desktop/` | 6.2 Sol |
| `backend/services/hardware_detector.py` | 6.2 Sol |
| `backend/schemas.py` | DeepSeek V4.1 Flash |
| `stage-web/src/types/contract.ts` | DeepSeek V4.1 Flash |
| `backend/data/compliance_terms.txt` | DeepSeek V4.1 Flash |
| CI 工作流与打包配置 | 6.2 Sol，Boop 审核 |

同一文件同一时刻只允许一个模型写入。跨文件契约变更由 Boop 先更新契约，再拆分给对应模型。

---

## 四、锁定架构摘要

详细字段、端点与消息结构见 [`ARCHITECTURE_CONTRACT.md`](./ARCHITECTURE_CONTRACT.md)。本节只写实现者必须记住的边界。

### 1. 双平台硬件自适应

| 平台 | WebGL2 形象 | 零权重大真人 | 可选本地神经驱动 |
| :--- | :--- | :--- | :--- |
| macOS Apple Silicon `arm64` | Metal WebGL2，60fps VRM/Live2D | `realtime-video-canvas` | `musetalk-mlx`、`onnx-coreml` |
| Windows `x64` | Direct3D/WebGL2，60fps VRM/Live2D | `realtime-video-canvas` | `musetalk-cuda`、`ditto-cuda`、`onnx-directml` |

`backend/services/hardware_detector.py` 返回：

```text
platform, arch, cpu_cores, ram_gb, gpu_vendor, gpu_name, vram_gb,
accelerators, recommended_driver, available_drivers, models_detected
```

`backend/services/real_avatar_engine.py` 负责神经驱动生命周期与 `real_frame` 帧输出。可选权重放在 `models/<driver>/`，每个目录必须有合法 `manifest.json`。后端不得在运行时下载权重。

### 2. 零权重开箱

安装完成后，填入两项云 API 密钥即可开播，不需要下载任何模型：

- 内置程序化 3D VRM 兼容形象。
- 内置程序化 2D Live2D 风格傀儡。
- 内置单图 2.5D 真人网格。
- 内置多状态真人视频图状态机。

本地神经 GPU 推理是可选增强，不是启动前置条件。

### 3. OBS 透明浏览器源

OBS 直接添加：

```text
http://127.0.0.1:8765/stage?transparent=1
```

固定 `1920×1080`、`60fps`、透明背景、OBS 控制音频。不需要桌面窗口捕获，不需要虚拟摄像头，不需要云推流服务器。

### 4. 四个导演

| 模式 | 导演 | 核心职责 |
| :--- | :--- | :--- |
| `ECOMMERCE` | `backend/directors/ecommerce.py` | 商品 RAG、价格防幻觉、SKU 游标、断点续讲 |
| `GAMING` | `backend/directors/gaming.py` | 抽帧、帧差触发、看屏吐槽、低显存模式 |
| `STORY` | `backend/directors/story.py` | 章节/节拍、BGM 闪避、15 秒投票分支 |
| `VOICE_CHAT` | `backend/directors/voice_chat.py` | 连麦 VAD、打断、运营麦克风接管 |

`VOICE_CHAT` 的观众语音只在当前多模态 LLM 支持音频输入时启用；否则保留运营麦克风接管，不引入第三家 ASR API。

### 5. `<ctrl>` 流式协议

LLM 每次回复必须以完整标签开头：

```text
<ctrl emotion="happy" motion="point_card" ui="highlight_price"/>
```

允许枚举、解析规则、非法值回退、首句切分、合规过滤与 TTS 情绪映射，全部以契约第 3 节为准。实现者不得自定义第二套标签、字段名或枚举。

### 6. 统一状态与消息

- REST 成功：`{"ok": true, "data": {}}`
- REST 失败：`{"ok": false, "error": {"code": "...", "message": "..."}}`
- WebSocket：`{"type": "...", "ts": 1765900000000, "payload": {}}`
- WebSocket 服务端十类状态消息与客户端五类消息，字段名以契约第 5 节为准。

---

## 五、标准开发工作流

### 1. 任务冻结

Boop 先确认：

1. 本次改动属于哪个契约章节。
2. 涉及哪些文件。
3. 是否改变 REST、WebSocket、配置或目录结构。
4. 是否需要同步 `schemas.py` 与 `contract.ts`。

契约未冻结前，不派发实现任务。

### 2. 子代理实现

Codex 子代理只在指定文件范围内写入源码，遵守：

- 不安装依赖。
- 不构建。
- 不新增测试。
- 不写死密钥。
- 不引入第二套协议。
- 不修改无关文件。

### 3. Boop 静态审核

必查项：

1. `git status` 是否只包含预期文件。
2. `git diff` 是否字段名、枚举、URL、错误码与契约一致。
3. 是否存在硬编码密钥、Cookie、真实用户数据。
4. 是否新增 `tests/`、`__tests__/`、`*.test.ts`、`*.spec.ts`、Mock 套件。
5. 是否引入本地构建脚本、云端 GPU 依赖、第三方数字人 SaaS。
6. 是否新增契约未定义的端点、消息类型或配置字段。
7. 是否能由现有状态机与错误语义解释所有分支。

### 4. 推送与云端构建

审核通过后推送 GitHub。GitHub Actions 自动执行：

1. `verify-and-prepare`：Python 编译检查、TypeScript 类型检查、Vite 构建。
2. `package-macos`：PyInstaller Sidecar + Electron `arm64` 打包。
3. `package-windows`：PyInstaller Sidecar + Electron `x64` 打包。
4. 标签构建触发 `release`。

本地不执行上述任何步骤。

### 5. 真实 API 冒烟

云端构建通过后，在真实桌面环境执行最小冒烟：

1. 启动安装包，确认 `GET /api/health` 返回 `ok` 或预期的 `degraded`。
2. 填入火山 TTS 与多模态 LLM 密钥，保存配置。
3. 启动会话，确认 `state_snapshot` 到达。
4. 触发一句回复，确认 `<ctrl>` 被剥离、字幕出现、24kHz PCM 播放、口型与动作同步。
5. 触发一次打断，确认旧音频队列清空、`interrupt` 先于新音频。
6. 打开 OBS 浏览器源，确认透明背景与 60fps 舞台。
7. 如启用本地神经驱动，确认 `real_frame` 到达且显存/帧率可接受。

冒烟结果写入交付说明。未执行的项必须明确标注。

---

## 六、验证纪律

### 1. 不做过度测试

严禁：

- 大型单元测试套件。
- 形式主义 Mock 测试。
- 覆盖率填充。
- 脱离真实调用链的假集成测试。
- 为每个 helper 建立独立测试文件。

### 2. 唯一验收组合

1. Boop 静态审核。
2. GitHub Actions 双平台云端构建。
3. 真实 API 最小冒烟。

静态审阅不能冒充运行通过；云端构建不能冒充真实 API 可用；真实 API 冒烟不能替代双平台打包验证。

### 3. 失败处理

同类失败连续 3 次时停止盲试，向 Boop 报告：

1. 失败现象。
2. 已排除项。
3. 当前假设。
4. 下一步最小验证。

不得通过增加重试、降级分支、Mock 或吞错来掩盖失败。

---

## 七、安全、合规与边界

### 1. 网络边界

- Sidecar 只监听 `127.0.0.1:8765`。
- 不绑定 `0.0.0.0`，不暴露到局域网。
- 生产态前端、API、WebSocket 同源。
- 开发态 Vite 通过代理访问 `8765`，不开启通配 CORS。

### 2. 资产边界

- 上传文件只作为静态媒体读取，不执行。
- 文件名做 basename 化与路径穿越校验。
- Live2D ZIP 解压限制文件数与总大小。
- `backend/static`、`node_modules`、模型权重、日志、`.env` 不提交。

### 3. 内容合规

- 《广告法》极限词、虚假承诺、医疗/金融违规表述由 `backend/services/compliance_filter.py` 统一过滤。
- 过滤发生在 TTS 与字幕之前，`<ctrl>` 标签不得进入 TTS。
- 数字人形象、真人肖像、声音复刻必须获得明确授权。
- 直播内容按要求标注 AI 生成或数字人身份，遵守平台规则。
- 不得用数字人冒充真实人物、伪造身份或绕过平台审核。

### 4. 成本边界

- 固定云成本为 `0`。
- 变动成本只来自 TTS 字符用量与 LLM token 用量。
- 不新增云 GPU、SaaS、CDN、数据库或第三方 ASR 账单。
- 任何新增付费依赖必须先说明计费方式、用量估算与替代方案。

---

## 八、文档优先级与同步

文档优先级：

```text
ARCHITECTURE_CONTRACT.md
  > DEVELOPMENT.md
  > 终极落地方案_全云端多功能数字人直播系统.md
  > README.md
```

同步规则：

1. 修改 REST 字段、WebSocket 字段、枚举、错误码、URL、目录树，必须先改契约。
2. 契约变更后，同一个 PR 内同步 `backend/schemas.py` 与 `stage-web/src/types/contract.ts`。
3. `DEVELOPMENT.md` 只写协作与流程，不复制完整字段表。
4. `终极落地方案_全云端多功能数字人直播系统.md` 只写产品方案、成本、架构与路线图。
5. `README.md` 只写用户可见定位、文档索引、安装使用与构建原则。

---

## 九、交付完成定义

一次实现任务完成，必须同时满足：

1. 改动严格落在任务指定文件范围。
2. 字段、枚举、错误码、URL 与 `ARCHITECTURE_CONTRACT.md` 完全一致。
3. 未新增测试文件、Mock 套件或覆盖率配置。
4. 未在本地安装依赖、构建或打包。
5. 未硬编码密钥、Cookie、真实用户数据。
6. GitHub Actions `verify-and-prepare` 通过。
7. 对应平台 `package-macos` 或 `package-windows` 通过。
8. 真实 API 冒烟结果已记录，未覆盖项已说明。
9. 交付说明包含改动摘要、验证结果、风险与后续事项。
