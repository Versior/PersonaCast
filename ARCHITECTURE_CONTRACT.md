# PersonaCast 架构契约

**Single Source of Truth · Contract v2.0.0 · V13.0 Delivery Baseline**

> 冻结日期：2026-12-17
>
> 适用范围：`backend/`、`stage-web/`、`desktop/`、`deploy/` 的全部实现与 CI。
>
> 冲突裁决：本文件 > `DEVELOPMENT.md` > `终极落地方案_全云端多功能数字人直播系统.md` > `README.md`。任何代码、Schema、类型或文档与本文件冲突，以本文件为准。
>
> 变更规则：破坏性字段变更必须提升主版本号，并在同一个 PR 内同步修改 `backend/schemas.py`、`stage-web/src/types/contract.ts` 与本文件。

---

## 0. 契约总则

### 0.1 产品边界

PersonaCast 是独立跨平台桌面软件，由三层组成：

1. `desktop/`：Electron 桌面壳，负责窗口、单实例、Sidecar 生命周期、桌面截屏与系统权限。
2. `stage-web/`：React + Vite 的直播舞台与运营控制台，由本地 Sidecar 以 HTTP 提供。
3. `backend/`：Python 3.11 + FastAPI 本地 Sidecar，负责协议、导演、云 API 编排、资产与状态。

本地 Sidecar 只监听回环地址 `127.0.0.1:8765`。它同时提供：

- 运营控制台：`http://127.0.0.1:8765/console`
- OBS 透明舞台（横屏默认）：`http://127.0.0.1:8765/stage?transparent=1`
- OBS 竖屏透明舞台：`http://127.0.0.1:8765/stage?transparent=1&layout=portrait`
- 不透明预览舞台：`http://127.0.0.1:8765/stage`
- 全双工 WebSocket：`ws://127.0.0.1:8765/ws/stage`

舞台查询参数：

- `layout=portrait`：启用 `1080×1920`（9:16）竖屏电商舞台；省略时默认横屏 `1920×1080`（16:9）。
- `ai_badge=1|0`：控制 AI 虚拟主播合规角标（“AI 虚拟主播” / compliance indicator）。竖屏模式默认 `1`，横屏模式默认 `0`；显式参数覆盖默认值。

付费云服务只有两项：

1. 火山引擎豆包 TTS WebSocket V3 双向流式。
2. OpenAI-compatible 多模态 LLM API。

不租用云 GPU，不购买第三方数字人按分钟 SaaS，不要求云端 Linux 推流服务器。VRM、Live2D、`realtime-video-canvas` 与可选本地神经驱动都在用户本机运行。

### 0.2 命名与数据约定

| 约定 | 规则 |
| :--- | :--- |
| JSON 字段 | 一律 `snake_case`，区分大小写 |
| TypeScript 接口 | 字段名与 JSON 完全一致，继续使用 `snake_case`，不做 camelCase 映射 |
| Python 类 | `PascalCase`；模块、函数、变量使用 `snake_case` |
| 时间戳 | Unix 毫秒，UTC，64 位整数；字段名以 `_ms` 结尾 |
| 浮点数 | JSON number；金额保留两位小数；比例范围在字段定义中写明 |
| 空值 | 只有明确标注可空的字段才允许 `null`；其余字段不得省略 |
| Base64 | 标准 Base64，带 `=` 填充；解码后为原始二进制 |
| PCM | signed 16-bit little-endian，单声道，无文件头 |
| ID | 见 0.3 |
| 请求体 | UTF-8 JSON，`Content-Type: application/json`；上传接口除外 |
| 未知字段 | 请求体禁止未知字段；服务端返回 `400 INVALID_ARGUMENT` |

### 0.3 ID 规范

| 对象 | 格式 | 示例 |
| :--- | :--- | :--- |
| `session_id` | `sess_` + ULID | `sess_01J8Z3K4M5N6P7Q8R9S0T1U2V3` |
| `utterance_id` | `utt_` + ULID | `utt_01J8Z3K4M5N6P7Q8R9S0T1U2V3` |
| `asset_id` | `asset_` + ULID | `asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3` |
| `product_id` | `prod_` + ULID | `prod_01J8Z3K4M5N6P7Q8R9S0T1U2V3` |
| `talent_id` | `tal_` + ULID | `tal_01J8Z3K4M5N6P7Q8R9S0T1U2V3` |
| `story_id` | `story_` + ULID | `story_01J8Z3K4M5N6P7Q8R9S0T1U2V3` |
| `danmaku_id` | `dm_` + ULID | `dm_01J8Z3K4M5N6P7Q8R9S0T1U2V3` |
| `alert_id` | `alert_` + ULID | `alert_01J8Z3K4M5N6P7Q8R9S0T1U2V3` |
| `handoff_id` | `handoff_` + ULID | `handoff_01J8Z3K4M5N6P7Q8R9S0T1U2V3` |
| `review_id` | `review_` + ULID | `review_01J8Z3K4M5N6P7Q8R9S0T1U2V3` |
| `chapter_id` | `ch_` + 8 位小写十六进制 | `ch_7f3a2c91` |
| `beat_id` | `beat_` + 8 位小写十六进制 | `beat_4d8e1a02` |
| `option_id` | `opt_` + 8 位小写十六进制 | `opt_a91c4f20` |

ULID 使用 26 位 Crockford Base32 大写字符，字符集为 `0123456789ABCDEFGHJKMNPQRSTVWXYZ`。服务端生成所有运行时 ID；故事章节、节拍、投票选项的 ID 由控制台生成并提交，服务端校验格式与唯一性。

### 0.4 统一响应信封

所有 REST 接口使用统一信封。

成功：

```json
{
  "ok": true,
  "data": {}
}
```

失败：

```json
{
  "ok": false,
  "error": {
    "code": "INVALID_ARGUMENT",
    "message": "字段 price 必须大于等于 0"
  }
}
```

`error` 只包含 `code` 与 `message` 两个字段。`message` 为面向用户的中文说明，不得包含密钥、令牌、完整请求体或堆栈。HTTP 状态码与错误码的完整映射见 4.1。

### 0.5 版本与健康

- 应用版本使用语义化版本，由 `desktop/package.json` 的 `version` 注入 `PERSONACAST_APP_VERSION`。
- 契约版本固定为 `2.0.0`，由 `GET /api/health` 的 `contract_version` 返回。
- 前端与后端启动时必须校验 `contract_version` 主版本一致；不一致时控制台显示阻断错误，不启动会话。

Contract 2.0.0 对 `state_snapshot.payload` 作破坏性 Schema 升级，新增必需字段 `started_at_ms`、`current_slot_index` 与可空的 `active_stage_clip`。消费者按本版字段和语义运行，Electron 仅接受主版本 `2`；后文 V1 历史章节继续记录其当时契约状态。

---

## 1. 运行时拓扑与网络绑定

### 1.1 进程拓扑

```text
┌──────────────────────────────────────────────────────────────┐
│ Electron Main Process (desktop/)                            │
│  ├─ 单实例锁、窗口、菜单、系统权限                           │
│  ├─ 启动并守护 Python Sidecar                               │
│  └─ desktopCapturer -> WebSocket screen_frame               │
│                                                              │
│ Electron Renderer (Chromium)                                │
│  └─ http://127.0.0.1:8765/console                           │
└──────────────────────────────┬───────────────────────────────┘
                               │ loopback only
┌──────────────────────────────▼───────────────────────────────┐
│ Python 3.11 FastAPI Sidecar (backend/)                      │
│  ├─ /console  /stage  /assets  /media                       │
│  ├─ /api/*                                                  │
│  ├─ /ws/stage                                               │
│  ├─ directors/  四场景导演                                  │
│  ├─ services/   云 API、硬件、渲染、弹幕、资产              │
│  └─ 本地 config.json / avatar.json / products.json /         │
│     stories.json / talents.json / knowledge.json /          │
│     reviews.json                                            │
└───────────────┬──────────────────────────────┬───────────────┘
                │ TLS                          │ loopback
┌───────────────▼──────────────┐  ┌────────────▼───────────────┐
│ 火山豆包 TTS WebSocket V3    │  │ OBS Browser Source          │
│ 多模态 LLM API               │  │ /stage?transparent=1        │
└──────────────────────────────┘  └────────────────────────────┘
```

### 1.2 固定网络绑定

| 项目 | 固定值 |
| :--- | :--- |
| 监听地址 | `127.0.0.1` |
| 监听端口 | `8765` |
| Sidecar Base URL | `http://127.0.0.1:8765` |
| 控制台 | `http://127.0.0.1:8765/console` |
| 透明舞台（横屏默认） | `http://127.0.0.1:8765/stage?transparent=1` |
| 透明舞台（竖屏电商） | `http://127.0.0.1:8765/stage?transparent=1&layout=portrait` |
| 不透明预览 | `http://127.0.0.1:8765/stage` |
| 舞台画幅 | `layout=portrait` 对应 `1080×1920`（9:16）；省略或 `landscape` 对应 `1920×1080`（16:9） |
| AI 合规角标 | `ai_badge=1\|0`；竖屏默认 `1`，横屏默认 `0`，显式查询参数优先 |
| WebSocket | `ws://127.0.0.1:8765/ws/stage` |
| WebSocket 角色查询参数 | `?role=stage` 或 `?role=console`，缺省为 `stage` |

端口不得改为 `0.0.0.0`，不得暴露到局域网。若 `8765` 已被其他进程占用，Electron 必须显示阻断对话框并退出，不得静默改用其他端口，因为 OBS 地址与浏览器源是固定契约。

### 1.3 HTTP 路由与静态资源

| Method | Path | 行为 |
| :--- | :--- | :--- |
| `GET` | `/` | `302` 跳转到 `/console` |
| `GET` | `/console` | 返回 `backend/static/console.html` |
| `GET` | `/console/` | 同上 |
| `GET` | `/stage` | 返回 `backend/static/stage.html`；无 `transparent` 参数时为不透明预览 |
| `GET` | `/stage/` | 同上 |
| `GET` | `/stage?transparent=1` | 返回同一 HTML；默认横屏 `1920×1080`，页面根背景为 `rgba(0,0,0,0)`，供 OBS 浏览器源采集 Alpha |
| `GET` | `/stage?transparent=1&layout=portrait` | 返回同一 HTML；启用 `1080×1920`（9:16）竖屏电商舞台与透明背景 |
| `GET` | `/assets/*` | 前端构建产物，长缓存 `Cache-Control: public, max-age=31536000, immutable` |
| `GET` | `/demo/*` | 内置演示肖像与视频，随安装包分发，长缓存 `Cache-Control: public, max-age=31536000, immutable` |
| `GET` | `/media/*` | 用户上传资产，`Cache-Control: public, max-age=3600` |
| `GET` | `/api/health` | Sidecar 健康检查 |
| `WS` | `/ws/stage` | 舞台与控制台全双工通道 |

`backend/static/` 由 CI 从 `stage-web/dist/` 复制生成，不提交到 Git。`/assets/*`、`/demo/*` 与 `/media/*` 必须分离，避免前端构建文件名、内置演示资源与用户上传文件名冲突。

舞台按 `layout` 选择画幅：省略或 `layout=landscape` 为横屏 `1920×1080`，`layout=portrait` 为竖屏 `1080×1920`。`ai_badge=1` 显示合规角标，`ai_badge=0` 关闭；省略时仅竖屏默认显示，横屏默认关闭。

### 1.4 OBS Browser Source 契约

OBS 使用以下固定配置：

| 配置项 | 横屏（默认） | 竖屏电商 |
| :--- | :--- | :--- |
| URL | `http://127.0.0.1:8765/stage?transparent=1` | `http://127.0.0.1:8765/stage?transparent=1&layout=portrait` |
| 宽 | `1920` | `1080` |
| 高 | `1080` | `1920` |
| 画幅 | `16:9` | `9:16` |
| FPS | `60` | `60` |
| AI 合规角标 | 默认关闭；`ai_badge=1` 开启 | 默认开启；`ai_badge=0` 关闭 |
| 使用自定义帧率 | 开启 | 开启 |
| 关闭源时关闭 | 关闭 | 关闭 |
| 场景激活时刷新浏览器 | 关闭 | 关闭 |
| 通过 OBS 控制音频 | 开启 | 开启 |
| 自定义 CSS | `body { background: rgba(0,0,0,0); margin: 0; overflow: hidden; }` | `body { background: rgba(0,0,0,0); margin: 0; overflow: hidden; }` |

舞台页面在 `transparent=1` 时必须：

1. 设置 `html`、`body`、`#root` 背景为透明。
2. 不渲染控制台导航、边栏、提示条与调试面板。
3. 按 `layout` 使用对应逻辑坐标：横屏 `1920×1080`（16:9），竖屏 `1080×1920`（9:16）；使用 CSS `transform: scale()` 适配实际视口并保持画幅比例。
4. 字幕、商品卡、优惠券、投票与弹幕浮层必须位于舞台安全区内；竖屏模式必须遵守 14.4 的独立占位带与最小间距，任何浮层不得互相覆盖。
5. `ai_badge` 生效时显示“AI 虚拟主播” / compliance indicator 合规角标；竖屏默认开启，横屏默认关闭，显式 `ai_badge=1|0` 覆盖默认值。
6. 不自动播放带声音的音频，所有声音由 WebSocket `audio_chunk` 驱动。

### 1.5 WebSocket 角色

| 角色 | 连接方式 | 用途 |
| :--- | :--- | :--- |
| `stage` | `ws://127.0.0.1:8765/ws/stage?role=stage` | OBS 或预览舞台；接收音频、字幕、控制事件、可选真实帧 |
| `console` | `ws://127.0.0.1:8765/ws/stage?role=console` | 运营控制台；接收状态、字幕、遥测与告警，不接收音频与真实帧 |

角色由查询参数决定。`client_ready.role` 必须与查询参数一致，否则连接以 `1008 policy_violation` 关闭，关闭原因 `role_mismatch`。

### 1.6 Electron Sidecar 生命周期契约

#### 1.6.1 可执行文件定位

| 运行形态 | Sidecar 入口 |
| :--- | :--- |
| macOS 打包态 | `process.resourcesPath/backend/personacast-backend` |
| Windows 打包态 | `process.resourcesPath/backend/personacast-backend.exe` |
| 开发态 | `python -m backend.main`，工作目录为仓库根目录 |

开发态仅在 `PERSONACAST_DEV=1` 且本地 Python 3.11 环境已存在时启用。严禁为了让开发态运行而在本机执行依赖安装。打包态必须优先，且不依赖用户安装 Python。

#### 1.6.2 启动参数与环境变量

Sidecar 启动参数固定为：

```text
--host 127.0.0.1 --port 8765
```

Electron 注入以下环境变量：

| 变量 | 必填 | 含义 |
| :--- | :--- | :--- |
| `PERSONACAST_APP_VERSION` | 是 | Electron 应用版本，用于健康校验 |
| `PERSONACAST_DATA_DIR` | 是 | 用户数据目录，存放配置、形象、商品、故事、才艺、资产与日志 |
| `PERSONACAST_MODELS_DIR` | 是 | 可选本地权重目录 |
| `PERSONACAST_LOG_DIR` | 是 | Sidecar 日志目录 |
| `PERSONACAST_PARENT_PID` | 是 | Electron 主进程 PID，用于孤儿进程看门狗 |
| `PERSONACAST_DEV` | 否 | `1` 表示开发态 |

数据目录默认值：

| 平台 | 默认路径 |
| :--- | :--- |
| macOS | `~/Library/Application Support/PersonaCast` |
| Windows | `%APPDATA%\PersonaCast` |

`PERSONACAST_DATA_DIR` 存在时优先于默认路径。Sidecar 启动时创建目录，权限为当前用户可读写。

用户启用 VPN、Clash 或系统代理时，本机回环流量必须绕过代理：

- Electron 在 `app.whenReady()` 前调用 `app.commandLine.appendSwitch("proxy-bypass-list", "127.0.0.1;localhost;::1;<local>")`，renderer 对 `http://127.0.0.1:8765` 的 HTTP 与 WebSocket 连接不经过系统代理。
- 启动 Sidecar 时，Electron 合并既有 `NO_PROXY` 与 `no_proxy` 的条目，按逗号拆分、去除首尾空白、忽略空项、大小写不敏感去重，保留首次出现的写法与顺序，并补齐 `127.0.0.1`、`localhost`、`::1`，再将同一个去重结果同时写入两个变量。
- `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY` 及其小写形式保持原值，LLM 与火山引擎 API 的外部请求仍可使用用户代理。

#### 1.6.3 就绪探测

1. Electron 每 `250ms` 轮询 `GET http://127.0.0.1:8765/api/health`，单次超时 `500ms`。
2. 就绪条件：HTTP `200`，`ok=true`，`data.status` 为 `ok` 或 `degraded`，`data.version` 与 `PERSONACAST_APP_VERSION` 完全一致，`data.contract_version` 主版本为 `2`。
3. 启动超时 `30000ms`。超时后 Electron 终止 Sidecar，显示日志路径与失败原因。
4. 就绪前显示 `desktop/renderer/loading.html`；就绪后加载 `http://127.0.0.1:8765/console`。
5. 端口被非 PersonaCast 进程占用时，立即显示阻断对话框，文案包含“端口 8765 已被占用”，随后退出。

#### 1.6.4 优雅关闭

关闭顺序固定：

1. Electron 收到 `before-quit` 后，先调用 `POST /api/session/stop`，超时 `2000ms`。无活动会话时该调用仍是幂等成功。
2. 向 Sidecar 发送 `SIGTERM`。
3. 等待 `5000ms`。
4. macOS 仍未退出则发送 `SIGKILL`；Windows 执行 `taskkill /PID <pid> /T /F`，确保子进程树全部终止。

Sidecar 自身每 `5000ms` 检查 `PERSONACAST_PARENT_PID`。父进程不存在时，执行与 `POST /api/session/stop` 等价的清理并退出，避免孤儿进程占用 `8765`。

#### 1.6.5 日志、单实例与桌面窗口

- Sidecar 的 `stdout`、`stderr` 写入 `PERSONACAST_LOG_DIR/backend.log`。
- 单文件上限 `10MB`，保留 `3` 个滚动文件。
- 日志中的 `api_key`、`access_token`、`cookie` 必须脱敏为 `****` 加末四位。
- Electron 使用 `app.requestSingleInstanceLock()`。第二次启动只聚焦已有窗口，不启动第二个 Sidecar。
- 主进程只创建主控制台窗口、专用 `PersonaCast 直播舞台` 窗口与透明桌面挂件窗口。直播舞台由 `openStageWindow(options?)` 创建或聚焦，按 `layout` 保持 `landscape` 16:9 或 `portrait` 9:16 画幅，加载带匹配 `layout` 与可选 `ai_badge` 查询参数的 `/stage`，且仅在 Sidecar `ready` 后可用。透明桌面挂件由 `openDesktopPetWindow()` 创建，仅在 Sidecar `ready` 后可用；尺寸约 `420×640`，按 `screen.getPrimaryDisplay().workArea` 右下角定位并保留 `24px` 边距，启用 `transparent: true`、`frame: false`、`hasShadow: false`、`alwaysOnTop: true`、`resizable: true`，加载 `http://127.0.0.1:8765/stage?transparent=1`。
- 桌面挂件窗口使用与主窗口、舞台预览相同的严格 `webPreferences` 与导航守卫；窗口关闭时清空 `desktopPetWindow`，`before-quit` 在停止 Sidecar 前先关闭该窗口。
- `CmdOrCtrl+Shift+T` 打开透明桌面挂件舞台；`CmdOrCtrl+Shift+A` 切换已存在舞台预览的置顶状态，没有舞台预览时返回 `false`，不新开窗口。
- 所有外部链接通过 `shell.openExternal` 打开；renderer 不得创建任意 `BrowserWindow`，受控窗口只能由主进程固定入口创建。

#### 1.6.6 Preload 暴露接口

`desktop/electron/preload.ts` 通过 `contextBridge.exposeInMainWorld("personacast", api)` 暴露以下接口，字段名固定：

```ts
type SidecarPhase =
  | "idle"
  | "preflight"
  | "starting"
  | "waiting"
  | "ready"
  | "stopping"
  | "stopped"
  | "error";

interface SidecarStatus {
  phase: SidecarPhase;
  message: string;
  detail: string | null;
  base_url: string;
  port: number;
  app_version: string;
  data_dir: string;
  models_dir: string;
  log_dir: string;
  log_path: string;
  timestamp_ms: number;
}

interface PersonaCastBridge {
  getSidecarInfo(): Promise<{
    base_url: string;
    data_dir: string;
    models_dir: string;
    log_dir: string;
    version: string;
  }>;
  openModelsFolder(): Promise<void>;
  openLogsFolder(): Promise<void>;
  openExternal(url: string): Promise<void>;
  restartSidecar(): Promise<void>;
  getScreenCaptureSources(): Promise<Array<{
    id: string;
    name: string;
    type: "screen" | "window";
    thumbnail_data_url: string;
  }>>;
  quit(): void;
  getLoadingState(): Promise<SidecarStatus>;
  onLoadingStatus(listener: (status: SidecarStatus) => void): () => void;
  openStageWindow(options?: { layout?: "landscape" | "portrait"; aiBadge?: boolean }): Promise<void>;
  openDesktopPetWindow(): Promise<void>;
  copyObsUrl(): Promise<string>;
  startScreenCapture(config: {
    source_id: string;
    width?: number;
    height?: number;
    fps?: number;
    jpeg_quality?: number;
  }): Promise<void>;
  stopScreenCapture(): Promise<void>;
}
```

`stage-web` 只能依赖 `window.personacast`，不得直接调用 Electron 模块。`openStageWindow(options?)` 创建或聚焦专用 `PersonaCast 直播舞台` 窗口：`layout` 省略时默认 `landscape`，窗口内容区保持对应 `16:9` 或 `9:16` 比例；加载 `http://127.0.0.1:8765/stage?layout=landscape` 或 `http://127.0.0.1:8765/stage?layout=portrait`，仅在显式提供 `aiBadge` 时追加 `ai_badge=1` 或 `ai_badge=0`，省略时沿用舞台默认角标策略。`openStageWindow` 与 `openDesktopPetWindow` 均要求本地引擎 `ready`。`getScreenCaptureSources` 仅用于控制台选择显示器；实际抓帧由 `desktop/electron/screen-capture.ts` 在主进程完成。`openExternal` 只允许打开以 `http://127.0.0.1:8765/stage` 开头的舞台预览地址，其他 URL 一律拒绝。`onLoadingStatus` 返回取消订阅函数。

### 1.7 会话状态机与并发约束

```text
IDLE -> STARTING -> RUNNING -> STOPPING -> IDLE
```

| 状态 | 允许的操作 |
| :--- | :--- |
| `IDLE` | 修改配置、模式、形象、商品、故事、屏幕采集；启动会话 |
| `STARTING` | 仅允许健康检查与状态查询；重复启动返回 `409 SESSION_ALREADY_ACTIVE` |
| `RUNNING` | 全双工对话、弹幕注入、运营接管、打断、模式与形象热切换 |
| `STOPPING` | 仅允许状态查询；停止完成后回到 `IDLE` |

并发规则：

1. 同一时刻最多一个活动会话。
2. 同一时刻最多一个活动 TTS 播报 utterance。
3. 新播报开始前必须清空旧音频队列；`interrupt` 必须先于新 utterance 的任何 `audio_chunk` 下发。
4. 一个 utterance 的 `subtitle_delta.seq` 从 `1` 单调递增；`audio_chunk.seq` 从 `0` 单调递增。
5. 会话停止、模式切换、形象切换、运营接管与 P0 弹幕都可以触发打断；打断原因必须写入 `interrupt.reason`。

### 1.8 安全与同源策略

- 只监听 `127.0.0.1`，不设置 `Access-Control-Allow-Origin: *`。
- 生产态前端、API、WebSocket 同源，均为 `http://127.0.0.1:8765`。
- 开发态 Vite 运行在 `http://127.0.0.1:5173`，通过 `stage-web/vite.config.ts` 将 `/api` 与 `/ws` 代理到 `8765`，因此不需要 CORS。
- Electron 启用 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，只通过 `desktop/electron/preload.ts` 暴露最小 API。
- 上传文件只作为静态媒体读取，不执行、不解析为代码；文件名做 basename 化与路径穿越校验。
- `config.json` 含密钥，文件权限为 `0600`；其余数据文件为 `0644`。
- `avatar.json`、`products.json`、`stories.json`、`talents.json`、`knowledge.json` 与 `reviews.json` 使用临时文件加原子替换写入；文件缺失时读取规范默认值，文件存在但无法解析时必须明确报错，不得用默认值覆盖用户数据。

---

## 2. 硬件自适应与形象渲染模式

### 2.1 硬件能力载荷

`GET /api/system/hardware` 返回 `HardwareProfile`，由 `backend/services/hardware_detector.py` 生成。字段固定如下：

```json
{
  "platform": "macos",
  "arch": "arm64",
  "cpu_cores": 10,
  "ram_gb": 32.0,
  "gpu_vendor": "apple",
  "gpu_name": "Apple M2 Pro",
  "vram_gb": 0.0,
  "accelerators": ["webgl2", "metal", "mlx", "coreml"],
  "recommended_driver": "realtime-video-canvas",
  "available_drivers": ["realtime-video-canvas"],
  "models_detected": {
    "musetalk-mlx": false,
    "onnx-coreml": false,
    "musetalk-cuda": false,
    "ditto-cuda": false,
    "onnx-directml": false
  }
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `platform` | `"macos" \| "windows" \| "linux" \| "unknown"` | 当前产品支持 `macos` 与 `windows` |
| `arch` | `"arm64" \| "x64" \| "other"` | macOS 仅支持 `arm64`；Windows 仅支持 `x64` |
| `cpu_cores` | integer | 逻辑核心数，`>= 1` |
| `ram_gb` | number | 物理内存 GB，保留一位小数，`>= 0.1` |
| `gpu_vendor` | `"apple" \| "nvidia" \| "amd" \| "intel" \| "none"` | 无法识别时为 `none` |
| `gpu_name` | string | 无法识别时为 `"Unknown"`，不得为空字符串 |
| `vram_gb` | number | 独立显存 GB；Apple Silicon 统一内存与集成显卡返回 `0.0` |
| `accelerators` | string[] | 只能取 `metal`、`mlx`、`coreml`、`cuda`、`directml`、`webgl2`；按此固定顺序输出 |
| `recommended_driver` | `RealDriver` | 必须属于 `available_drivers` |
| `available_drivers` | `RealDriver[]` | 永远包含 `realtime-video-canvas`；按 2.5 的优先级顺序输出 |
| `models_detected` | object | 固定五个键，值为 boolean |

`webgl2` 在硬件载荷中表示平台基线支持 Chromium WebGL2；实际渲染能力以 `client_ready.renderer_capabilities.webgl2` 为准。若客户端报告 `webgl2=false`，舞台拒绝 `vrm` 与 `live2d` 渲染，并显示阻断提示；`realtime-video-canvas` 仍可用 Canvas2D 运行。

### 2.2 加速器探测规则

| 加速器 | 平台 | 探测条件 |
| :--- | :--- | :--- |
| `metal` | macOS arm64 | 固定可用 |
| `webgl2` | macOS / Windows | 平台基线可用；客户端二次确认 |
| `mlx` | macOS arm64 | `importlib.util.find_spec("mlx")` 成功，且 macOS 版本 `>= 13.5` |
| `coreml` | macOS arm64 | `onnxruntime.get_available_providers()` 包含 `CoreMLExecutionProvider` |
| `cuda` | Windows x64 | `nvidia-smi` 成功，且 ONNX Runtime 包含 `CUDAExecutionProvider` 或 PyTorch 报告 `torch.cuda.is_available()=true` |
| `directml` | Windows x64 | `onnxruntime.get_available_providers()` 包含 `DmlExecutionProvider` |

探测使用子进程时，单条命令超时 `3000ms`；超时视为该能力不可用。硬件探测结果缓存 `10000ms`，`GET /api/system/hardware?refresh=1` 强制刷新。

GPU 名称与显存探测顺序：

1. Windows NVIDIA：`nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits`。
2. Windows 其他：`Get-CimInstance Win32_VideoController` 获取名称与厂商；显存读取注册表 `HardwareInformation.qwMemorySize`，失败时为 `0.0`。
3. macOS：`system_profiler SPDisplaysDataType -json` 获取芯片名称；`gpu_vendor` 固定 `apple`；`vram_gb` 固定 `0.0`。

### 2.3 本地权重目录与清单

权重目录解析优先级：

1. 环境变量 `PERSONACAST_MODELS_DIR`。
2. 开发态：仓库根目录 `models/`。
3. 打包态：`PERSONACAST_DATA_DIR/models/`。

每个驱动一个子目录，目录名必须与 `RealDriver` 完全一致：

```text
models/
├── musetalk-mlx/
│   ├── manifest.json
│   └── model.safetensors
├── onnx-coreml/
│   ├── manifest.json
│   └── model.onnx
├── musetalk-cuda/
│   ├── manifest.json
│   └── model.onnx
├── ditto-cuda/
│   ├── manifest.json
│   └── model.onnx
└── onnx-directml/
    ├── manifest.json
    └── model.onnx
```

`manifest.json` 固定结构：

```json
{
  "schema_version": 1,
  "driver": "musetalk-mlx",
  "display_name": "MuseTalk 1.5 (MLX)",
  "entry": "model.safetensors",
  "files": ["model.safetensors", "config.json"]
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `schema_version` | integer | 固定为 `1` |
| `driver` | `RealDriver` | 必须与目录名一致，且不是 `realtime-video-canvas` |
| `display_name` | string | 1 到 80 字符 |
| `entry` | string | 必须出现在 `files` 中 |
| `files` | string[] | 非空；相对路径，不得包含 `..`，每个文件必须存在且大小大于 0 |

任一条件不满足，`models_detected[driver]` 为 `false`。后端不得在运行时下载权重，不得联网补全清单。

### 2.4 形象类型与渲染驱动

`avatar_type` 固定枚举：

- `"vrm"`
- `"live2d"`
- `"real_human"`

`real_driver` 固定枚举：

- `"realtime-video-canvas"`
- `"musetalk-mlx"`
- `"onnx-coreml"`
- `"musetalk-cuda"`
- `"ditto-cuda"`
- `"onnx-directml"`

| `avatar_type` | 渲染技术 | `real_driver` | 权重 | 平台 |
| :--- | :--- | :--- | :--- | :--- |
| `vrm` | WebGL2 + Three.js + `@pixiv/three-vrm`，60fps | `null` | 内置程序化骨架或上传 `.vrm` | macOS / Windows |
| `live2d` | Canvas2D + `model3.json` 预合成图层，60fps | `null` | 内置程序化 2D 傀儡或上传 Live2D ZIP | macOS / Windows |
| `real_human` | 视频状态机、单图 2.5D 网格、WASM/WebGL 口型 | `"realtime-video-canvas"` | 零权重 | macOS / Windows |
| `real_human` | MLX 神经推理 | `"musetalk-mlx"` | `models/musetalk-mlx/` | macOS arm64 |
| `real_human` | ONNX CoreMLExecutionProvider | `"onnx-coreml"` | `models/onnx-coreml/` | macOS arm64 |
| `real_human` | ONNX CUDAExecutionProvider | `"musetalk-cuda"` | `models/musetalk-cuda/` | Windows x64 NVIDIA |
| `real_human` | ONNX CUDAExecutionProvider | `"ditto-cuda"` | `models/ditto-cuda/` | Windows x64 NVIDIA |
| `real_human` | ONNX DirectMLExecutionProvider | `"onnx-directml"` | `models/onnx-directml/` | Windows x64 |

底层模型对应关系：

| 驱动 | 底层模型 |
| :--- | :--- |
| `musetalk-mlx` | MuseTalk 1.5 的 MLX 端口 |
| `onnx-coreml` | FeatherTalk 或 Ultralight 的 CoreML ONNX 导出 |
| `musetalk-cuda` | MuseTalk 1.5 的 CUDA ONNX 导出 |
| `ditto-cuda` | Ditto 的 CUDA ONNX 导出 |
| `onnx-directml` | FeatherTalk 或 Ultralight 的 DirectML ONNX 导出 |

`vrm` 与 `live2d` 的 `real_driver` 必须为 `null`。`real_human` 的 `real_driver` 不得为 `null`。

### 2.5 驱动可用性与推荐算法

`available_drivers` 的计算条件：

| 驱动 | 硬件条件 | 权重条件 |
| :--- | :--- | :--- |
| `realtime-video-canvas` | 无 | 无，永远可用 |
| `musetalk-mlx` | macOS arm64，`mlx` 可用，`ram_gb >= 16` | `models_detected["musetalk-mlx"]=true` |
| `onnx-coreml` | macOS arm64，`coreml` 可用，`ram_gb >= 16` | `models_detected["onnx-coreml"]=true` |
| `musetalk-cuda` | Windows x64，`cuda` 可用，`vram_gb >= 6` | `models_detected["musetalk-cuda"]=true` |
| `ditto-cuda` | Windows x64，`cuda` 可用，`vram_gb >= 8` | `models_detected["ditto-cuda"]=true` |
| `onnx-directml` | Windows x64，`directml` 可用，且 `vram_gb >= 4` 或 `ram_gb >= 16` | `models_detected["onnx-directml"]=true` |

推荐优先级：

| 平台 | 优先级（从高到低） |
| :--- | :--- |
| macOS arm64 | `musetalk-mlx` > `onnx-coreml` > `realtime-video-canvas` |
| Windows x64 NVIDIA | `musetalk-cuda` > `ditto-cuda` > `onnx-directml` > `realtime-video-canvas` |
| Windows x64 非 NVIDIA | `onnx-directml` > `realtime-video-canvas` |
| 其他 | `realtime-video-canvas` |

`recommended_driver` 取 `available_drivers` 中优先级最高的一项。无权重时它必须是 `realtime-video-canvas`。

`PUT /api/avatar` 请求的 `real_driver` 不在 `available_drivers` 中时，返回 `409 AVATAR_DRIVER_UNAVAILABLE`，不得静默降级。运行中神经驱动连续两次初始化失败时，后端必须：

1. 发送 `interrupt`，`reason="driver_fallback"`，`clear_audio_queue=true`，`filler_motion="listen"`。
2. 切换到 `realtime-video-canvas`。
3. 发送新的 `state_snapshot`。

### 2.6 零权重开箱能力

打包产物必须内置以下能力，首次启动不需要下载任何模型：

| 能力 | 实现文件 | 说明 |
| :--- | :--- | :--- |
| 程序化 3D VRM 兼容形象 | `stage-web/src/stage/ProceduralAvatar.ts` | 代码生成骨架、头身、眼睛、嘴部与基础表情；音频 RMS 与 viseme 驱动 |
| 程序化 2D Live2D 风格傀儡 | `stage-web/src/stage/ProceduralPuppet.ts` | Canvas2D 绘制；眼睛、嘴部、头部摆动与呼吸动画 |
| 单图 2.5D 真人 | `stage-web/src/stage/RealtimeVideoCanvas.ts` | 内置演示肖像 + WebGL 网格；jaw/lip/eye/head 参数驱动 |
| 多状态真人视频图 | `stage-web/src/stage/RealtimeVideoCanvas.ts` | `video_states` 状态机；缺失状态回退 `idle`；`talk` 循环 |

内置演示资源固定放在 `stage-web/public/demo/`：

- `stage-web/public/demo/portrait.webp`
- `stage-web/public/demo/avatar-idle.webm`

两个文件必须随安装包分发，且不得在运行时从网络拉取。对应 URL 为 `http://127.0.0.1:8765/demo/portrait.webp` 与 `http://127.0.0.1:8765/demo/avatar-idle.webm`。`realtime-video-canvas` 不加载 CUDA、DirectML、CoreML 或 MLX 模型，因此不占用神经推理所需的显存，适合游戏模式与低显存机器。

### 2.7 渲染行为

- `vrm`：优先加载 `asset_id`/`model_url` 指向的 `.vrm`；未配置时使用 `ProceduralAvatar.ts`。口型由 `audio_chunk.rms` 与 `audio_chunk.viseme` 混合驱动，目标 60fps。
- `live2d`：优先加载上传的 Live2D ZIP 解压后的 `model3.json`；未配置时使用 `ProceduralPuppet.ts`。目标 60fps。
- `real_human` + `realtime-video-canvas`：若 `video_states.talk` 存在，使用视频状态机；否则使用单图网格。口型由 WASM/WebGL 参数化网格驱动；状态切换交叉淡入 `120ms`，缺失状态回退 `idle`。
- `real_human` + 神经驱动：后端通过 `real_frame` 下发 JPEG/WebP 帧，舞台只负责解码与显示；帧率上限 `25fps`，允许丢帧，舞台始终显示最新帧。

---

## 3. `<ctrl>` 流式控制协议

### 3.1 标签语法

LLM 每次回复的第一个非空白字符必须是完整自闭合标签：

```text
<ctrl emotion="happy" motion="point_card" ui="highlight_price"/>
```

属性固定为 `emotion`、`motion`、`ui`，顺序不限。XML 风格，双引号，自闭合，标签内不得换行。允许在流式回复中途再次发送完整 `<ctrl .../>`，用于切换动作或 UI；后出现的标签覆盖先前的状态，从下一个音频块开始生效。

### 3.2 允许枚举

`emotion`：

- `"neutral"`
- `"happy"`
- `"excited"`
- `"surprised"`
- `"sad"`
- `"angry"`
- `"thinking"`
- `"whisper"`

`motion`：

- `"idle"`
- `"talk"`
- `"wave"`
- `"point_card"`
- `"nod"`
- `"cheer"`
- `"shocked"`
- `"listen"`

`ui`：

- `"none"`
- `"highlight_price"`
- `"show_coupon"`
- `"flash_alert"`
- `"vote_start"`
- `"vote_end"`

### 3.3 合法示例

```text
<ctrl emotion="excited" motion="point_card" ui="highlight_price"/>家人们看一号链接！今天直降五十！
```

```text
<ctrl emotion="thinking" motion="nod" ui="none"/>让我想想这个问题的关键在哪里。
```

```text
<ctrl emotion="happy" motion="wave" ui="none"/><ctrl emotion="excited" motion="cheer" ui="flash_alert"/>恭喜这位家人中奖！
```

### 3.4 解析器状态机

`backend/protocol/ctrl_parser.py` 必须实现以下规则：

1. 流开始时进入 `WAITING_PREFIX`，跳过 BOM、换行与空白。
2. 若首个非空白字符不是 `<`，判定无控制标签，立即发出默认 `neutral`/`talk`/`none` 的 `ctrl_event`，并把已缓冲文本作为正文继续处理。
3. 若以 `<ctrl` 开头，持续缓冲直到遇到 `/>`。前缀缓冲上限 `256` 个字符。
4. 在 `256` 个字符内未闭合，判定标签损坏，发出默认 `ctrl_event`，将缓冲内容按普通文本处理，并记录一条警告日志。
5. 标签解析使用正则 `<ctrl\\s+([^>]*?)\\s*/>`；属性解析使用 `([a-zA-Z_][a-zA-Z0-9_]*)="([^"]*)"`。
6. 未知属性忽略；重复属性以最后一次出现为准；单引号属性不支持，按缺失处理。
7. 每个属性独立校验。缺失或非法值只回退该属性：`emotion="neutral"`、`motion="talk"`、`ui="none"`。
8. 进入 `STREAMING` 后，正文中出现的合法 `<ctrl .../>` 必须被剥离并发出新的 `ctrl_event`；未闭合的 `<ctrl` 片段按字面文本输出。
9. 所有 `<ctrl .../>` 标签在进入字幕与 TTS 前必须完全移除，不得朗读，不得显示。
10. `ctrl_event` 必须先于同一段文本的第一个 `subtitle_delta` 与第一个 `audio_chunk` 下发。

### 3.5 首句切分

`backend/protocol/sentence_splitter.py` 使用固定规则，目标是把首个可播报片段尽快送入 TTS：

1. 在去除 `<ctrl>` 后的正文上扫描。
2. 首个切分点为主标点：`。`、`！`、`？`、`!`、`?`、`；`、`;`、换行。
3. 若主标点出现在第 `1` 个字符之后，切在主标点之后。
4. 若尚未遇到主标点，但逗号 `，` 或 `,` 出现在第 `12` 个字符之后，切在逗号之后。
5. 若累计达到 `32` 个字符仍无切分点，强制在 `32` 字符处切分。
6. 流结束时 flush 剩余文本。
7. 空白片段不送入 TTS；纯标点片段不送入 TTS。
8. 切分后的每个片段独立经过合规过滤，再送入 TTS。

### 3.6 广告法与敏感内容过滤

`backend/services/compliance_filter.py` 负责所有进入 TTS 与字幕的文本。规则固定：

1. 默认开启，配置项为 `compliance_filter_enabled`。
2. 内置词库位于 `backend/data/compliance_terms.txt`，UTF-8，一行一词，`#` 开头为注释；有效词库由内置词条与 `Config.custom_banned_words` 合并组成，`custom_banned_words` 每项 1 到 40 字符，默认 `[]`。
3. 匹配前执行 NFKC 归一化、转小写、移除零宽字符 `\u200b-\u200d\ufeff`、移除汉字之间的空白。
4. 使用 Aho-Corasick 在归一化文本上匹配，并把命中位置映射回原文。
5. 每个命中词替换为 `***`，保留原句结构与标点。
6. 若整段文本只剩余 `***`、空白或标点，替换为固定安全话术：`这个就不展开啦，咱们看下一个亮点。`
7. 日志只记录命中词条编号、utterance_id 与替换次数，不记录完整原文。
8. `compliance_filter_enabled=false` 时跳过替换，但会话启动日志必须写入一条 `compliance_filter_disabled` 警告。

词库至少覆盖以下类别，具体词条由 `backend/data/compliance_terms.txt` 维护：

- 绝对化用语与无法证明的最高级表述。
- 虚假承诺、保证收益、保证治愈。
- 医疗、保健、金融投资领域的违规功效表述。
- 诱导私下交易、站外引流与规避平台监管的表述。
- 平台直播规则禁止的低俗、辱骂与危险行为引导。

### 3.7 情绪到火山引擎 TTS 的映射

| `emotion` | `tts_emotion` | 行首风格标签 | `emotion_scale` |
| :--- | :--- | :--- | :--- |
| `neutral` | `neutral` | 无 | `1.0` |
| `happy` | `happy` | `[happy]` | `1.2` |
| `excited` | `excited` | `[excited]` | `1.4` |
| `surprised` | `surprised` | `[surprised]` | `1.3` |
| `sad` | `sad` | `[sad]` | `1.1` |
| `angry` | `angry` | `[angry]` | `1.2` |
| `thinking` | `neutral` | `[thinking]` | `1.0` |
| `whisper` | `neutral` | `[whispering]` | `0.8` |

`backend/services/volcengine_tts.py` 在每次合成请求中：

1. 传入 `tts_emotion` 与 `emotion_scale`。
2. 在文本前插入一次风格标签；字幕与 `subtitle_delta` 中不得出现该标签。
3. 请求 `24kHz`、单声道、signed 16-bit little-endian PCM。
4. 请求字级时间戳；时间戳相对于 utterance 起点，单位为毫秒。
5. 若服务端拒绝某个风格标签，剥离标签后仅使用 `tts_emotion` 重试一次；不得改变文本内容。

### 3.8 下发顺序

一个 utterance 的固定顺序：

```text
ctrl_event
subtitle_delta(seq=1)
audio_chunk(seq=0)
subtitle_delta(seq=2)
audio_chunk(seq=1)
audio_chunk(seq=k)          # 2 <= k <= n-1，按 seq 递增
audio_chunk(seq=n, is_final=true)
subtitle_delta(seq=m, is_final=true)
```

允许音频与字幕交错，但 `ctrl_event` 必须最先，`is_final=true` 的音频块必须最后出现一次。打断时立即发送 `interrupt`，随后旧 utterance 不得再出现新的音频块。

### 3.9 LLM 系统提示词硬约束

所有导演在调用 LLM 时，必须在系统提示词中包含以下约束原文：

```text
你是 PersonaCast 的直播数字人。每次回复必须以 <ctrl emotion="..." motion="..." ui="..."/> 开头，标签后紧接口语台词。不得输出 Markdown、JSON、括号说明或舞台指令。emotion、motion、ui 只能使用系统给定的枚举值。
```

导演可以在其后追加场景话术、商品信息、剧情节拍与合规要求，但不得删除或弱化上述约束。

### 3.10 火山引擎 TTS V3 持久连接与 LLM→TTS 流水线

#### 3.10.1 WebSocket 连接复用

`backend/services/volcengine_tts.py` 的 `VolcengineTTS` 负责连接生命周期，规则固定：

1. 首次合成由 `_ensure_connection()` 建立到 `wss://openspeech.bytedance.com/api/v3/tts/bidirection` 的 WebSocket，发送 `StartConnection(1)` 并等待 `ConnectionStarted(50)`。
2. 连接指纹由 WebSocket URL、`app_id`、`access_token`、`resource_id`、`cluster`（可选，可为空字符串）、`voice_type`、`speed_ratio`、`loudness_ratio` 与固定 `24000` 采样率组成。指纹不变且连接为 `OPEN` 时，后续合成直接复用同一连接。
3. `update_config()` 只在指纹变化时发送 `FinishConnection(2)` 并关闭旧连接；配置未变化时保留现有连接。`PUT /api/config` 在指纹变化时立即关闭旧连接，但不在保存阶段新建连接；下一次合成按新指纹重建。
4. `_connection_lock` 串行化整段合成，同一时刻最多一个活动 TTS session。并发调用必须等待当前合成释放锁。
5. 连接异常、异常断开或会话未能干净排空时关闭；下一次 `synthesize_stream()` 重新建连。会话停止只清除 `tts_connected` 会话标志，正常路径不主动关闭复用的 WebSocket；取消排空失败时按 3.10.2 关闭。应用退出时由 `AudioPipeline.close()` 或 `AppRuntime.shutdown()` 关闭。
6. 建连参数固定为 `open_timeout=10s`、`ping_interval=20s`、`ping_timeout=20s`、`close_timeout=0.25s`，接收帧不设大小上限。
7. 建连请求头固定包含 `X-Api-App-Key`（`app_id`）、`X-Api-Access-Key`（`access_token`）、`X-Api-Resource-Id`（`resource_id`）与随机 `X-Api-Connect-Id`。V3 双向流式路由由 `X-Api-Resource-Id` 决定，`tts.cluster` 为可选字段，允许空字符串，不是路由或会话启动的必需条件。

#### 3.10.2 单会话多片段双向流

1. `synthesize_stream(text_stream, *, emotion, cancel_event)` 每次调用以一条活动 TTS session 为单位：生成 `session_id`，发送 `StartSession(100)`，等待 `SessionStarted(150)`。异常重连或风格标签重试会在同一调用内结束旧 session 并新建 session。
2. `StartSession(100)` 与 `SubmitText(200)` 的 JSON 载荷必须使用官方 `BidirectionalTTS` 结构：`namespace` 固定为 `"BidirectionalTTS"`，通过 `req_params` 承载参数。`req_params` 包含 `speaker`（取自 `voice_type`）与 `audio_params`（`format: "pcm"`、`sample_rate: 24000`、由 `speed_ratio` / `loudness_ratio` 派生的 `speech_rate` / `loudness_rate`）；`audio_params` 可附带 `enable_timestamp` 与可选的 `emotion`（3.7 的 `tts_emotion`）/ `emotion_scale`，`req_params` 可附带可选的 `additions`（JSON 字符串，如 `disable_markdown_filter`）；`SubmitText(200)` 另在 `req_params.text` 中携带片段文本。不得继续使用旧版 `app` / `audio` 载荷字段。
3. `_feed_text_stream()` 将 `text_stream` 的每个非空片段写入内部队列；`_send_text_requests()` 按顺序为每个片段发送 `SubmitText(200)`。同一条 session 可连续提交多个片段，不按片段重新建连或重新 `StartSession`。
4. 文本流结束后只发送一次 `FinishSession(102)`，收到 `SessionFinished(152)` 后结束会话。会话内 PCM 与字级时间戳连续累计，音频按 `1920` 字节切块；`24kHz` 单声道下每块为 `40ms`，最后一块标记 `is_final=true`。
5. `350`、`351`、`352` 帧中的 JSON 载荷解析为字级时间戳；`352` 的非 JSON 载荷与 `0x0B` 音频帧追加 PCM。音频块结构为 `AudioChunk(pcm, seq, timestamps, rms, viseme, openness, is_final)`。
6. 风格标签只附加在会话首个 `SubmitText(200)`。服务端拒绝 `(连接指纹, 风格标签)` 时记录该组合，并在新 session 中剥离标签重放已发送片段一次；文本内容不得改变。
7. 取消时停止文本生产与接收，发送 `FinishSession(102)` 并最多等待 `500ms` 排空。排空成功保留连接，否则关闭连接。`synthesize()` 是单文本适配器，内部调用 `synthesize_stream()`。

`StartSession(100)` 的 `req_params` 载荷结构如下；`SubmitText(200)` 复用同一 `req_params` 结构并在 `text` 字段中携带片段文本：

```json
{
  "user": { "uid": "personacast" },
  "namespace": "BidirectionalTTS",
  "event": 100,
  "req_params": {
    "speaker": "zh_female_shuangkuaisisi_moon_bigtts",
    "audio_params": {
      "format": "pcm",
      "sample_rate": 24000,
      "speech_rate": 0,
      "loudness_rate": 0,
      "enable_timestamp": true,
      "emotion": "happy",
      "emotion_scale": 1.2
    },
    "additions": "{\"disable_markdown_filter\":true}"
  }
}
```

#### 3.10.3 并发 LLM→TTS 生产者消费者流水线

1. `AudioPipeline.speak_llm()` 为一个 utterance 创建容量为 `16` 的 `asyncio.Queue` 与两个并发任务：`llm-producer-{utterance_id}` 执行 `_produce_llm()`，`tts-consumer-{utterance_id}` 执行 `_consume_llm_queue()`。
2. 生产者读取 LLM 流，`CtrlParser` 解析 `<ctrl>`，`SentenceSplitter` 切句，合规过滤后广播 `subtitle_delta`，并把 `_CtrlItem` 或 `_TextItem(text, emotion)` 放入队列；未取消时，正常结束放入 `_PRODUCER_DONE`，异常先放入 `_ProducerFailure`，`finally` 再放入 `_PRODUCER_DONE`。
3. 消费者遇到 `_CtrlItem` 立即广播 `ctrl_event`；把连续同情绪 `_TextItem` 通过 `_text_group()` 合并为一个文本流，交给一次 `synthesize_stream()`。音频块经 `_hold_audio_chunk()` 延迟一块发送，以便最后一块正确标记 `is_final=true`。
4. 生产与合成并行：LLM 生成后续句子时，TTS 消费已入队句子；队列满 `16` 时生产者等待，形成背压，不丢弃文本。
5. 生产者异常触发 `interrupt(reason="llm_error")`；TTS 异常触发 `interrupt(reason="tts_error")` 并以 `_TTSFailure` 向上抛出，不归类为 LLM 错误。取消或打断时清空队列、取消两个任务，旧 utterance 不得再输出音频。
6. 同一时刻最多一个活动 utterance；`speak_llm()` 结束、失败或取消后释放 utterance 状态。

### 3.11 导演人设注入与自动欢迎

1. `BaseDirector.build_system_prompt(scene_rules="")` 每次调用都读取 `AppRuntime._runtime_config["persona"]`，不缓存人设。`PUT /api/config` 更新 `persona.name` 或 `persona.system_prompt` 后，下一次 LLM 调用立即使用新值。
2. 系统提示词按固定顺序拼接：`主播身份：{persona.name}`、`人设设定：{persona.system_prompt}`、可选的 `scene_rules.strip()`，最后追加 3.9 的 `SYSTEM_PROMPT_CONSTRAINT` 原文。场景导演只能通过 `scene_rules` 追加约束，不得绕过该拼接。
3. `AppRuntime.start_session()` 在设置会话状态、调用 `current_director.on_enter()` 并广播 `state_snapshot` 后读取 `persona.welcome_text`。文本非空且 `audio_pipeline` 存在时，创建名为 `session-welcome` 的异步任务执行 `_speak_welcome()`。
4. `_speak_welcome()` 调用 `audio_pipeline.speak_direct(welcome_text, emotion="happy", motion="wave", ui="none")`，`speaker` 使用默认值 `"avatar"`。欢迎播报异步进行，`POST /api/session/start` 不等待播报完成；播报异常通过 `record_upstream_error()` 记录。
5. `AppRuntime.stop_session()` 先中断音频，再通过 `_cancel_welcome_task()` 取消并等待未完成的欢迎任务，之后调用 `current_director.on_exit()`。`welcome_text` 为空时不创建任务。

### 3.12 Bilibili 弹幕自动重连

1. `DanmakuHub._bilibili_loop()` 首次连接后维护 `reconnect_delay=2.0`。连接异常且停止标志未置位、平台仍处于连接状态时，设置 `connected=false`、`connection_state="reconnecting"`，递增 `reconnect_count`，写入 `last_error`，并标记下次重连前刷新房间信息。
2. 每次失败后等待当前 `reconnect_delay`，再执行 `reconnect_delay = min(reconnect_delay * 2, 30.0)`。退避序列为 `2s`、`4s`、`8s`、`16s`、`30s`、`30s`……，不得低于 `2s` 或高于 `30s`。
3. 刷新房间信息时重新调用 `_lookup_bilibili()` 获取真实房间号、Token 与弹幕服务器地址，再建立新的 `wss://` 连接并发送 `protover=3` 认证包。
4. 连接稳定存活超过 `30s` 后再次断开时，重置 `reconnect_delay=2.0`。连接期间每 `30s` 发送一次心跳包。
5. `DELETE /api/danmaku/connect` 或应用停止会移除连接并结束重连循环；不得在用户主动断开后继续后台重连。

---

## 4. REST API 精确规范

### 4.0 通用规则

- Base URL：`http://127.0.0.1:8765`
- API 前缀：`/api`
- 请求与响应编码：UTF-8
- JSON 响应头：`Content-Type: application/json; charset=utf-8`
- 成功响应统一为 `{"ok": true, "data": <object>}`
- 失败响应统一为 `{"ok": false, "error": {"code": "<string>", "message": "<string>"}}`
- 所有请求体使用 Pydantic `extra="forbid"` 语义，未知字段返回 `400 INVALID_ARGUMENT`
- FastAPI 的默认 `422` 校验响应必须被异常处理器改写为 `400 INVALID_ARGUMENT`
- 列表接口不分页；本地数据量上限：商品 `200` 条、故事 `50` 条、每故事章节 `50` 个、每章节节拍 `200` 个
- 所有写操作在返回前完成内存状态更新；需要广播的变更在响应发出后立即广播
- `POST /api/session/stop`、`POST /api/operator/interrupt`、`POST /api/talents/stop`、`DELETE /api/danmaku/connect` 为幂等操作

### 4.1 HTTP 状态码与错误码

| HTTP | `error.code` | 触发条件 |
| :--- | :--- | :--- |
| `400` | `INVALID_ARGUMENT` | 字段缺失、类型错误、范围错误、未知字段、非法枚举 |
| `403` | `SCREEN_PERMISSION_DENIED` | 系统屏幕录制权限被拒绝 |
| `404` | `NOT_FOUND` | 资源、路径或关联 ID 不存在 |
| `405` | `METHOD_NOT_ALLOWED` | 路径存在但方法不支持 |
| `409` | `SESSION_ALREADY_ACTIVE` | 已有活动会话时再次启动 |
| `409` | `SESSION_NOT_ACTIVE` | 需要活动会话的运营操作在空闲态调用 |
| `409` | `CONFIG_INCOMPLETE` | 启动会话所需配置缺失 |
| `409` | `AVATAR_DRIVER_UNAVAILABLE` | 请求的 `real_driver` 不在 `available_drivers` |
| `409` | `DANMAKU_ALREADY_CONNECTED` | 同一平台已有活动连接 |
| `409` | `SLOT_CONFLICT` | `slot_index` 与其他商品重复 |
| `409` | `DUPLICATE_ID` | 故事、章节、节拍、选项 ID 重复 |
| `409` | `VOTE_CLOSED` | 当前章节没有进行中的投票 |
| `409` | `DUPLICATE_VOTE` | 同一 `voter_id` 在本轮已投票 |
| `409` | `STORY_NOT_ACTIVE` | 对未激活故事发起投票 |
| `413` | `PAYLOAD_TOO_LARGE` | 上传文件超过类别上限 |
| `415` | `UNSUPPORTED_MEDIA_TYPE` | 上传扩展名或内容类型不在允许列表 |
| `500` | `INTERNAL_ERROR` | 未捕获异常 |
| `502` | `UPSTREAM_AUTH_FAILED` | 火山 TTS 或 LLM 鉴权失败 |
| `502` | `UPSTREAM_UNAVAILABLE` | 火山 TTS 或 LLM 不可达、超时、限流 |
| `502` | `PLATFORM_CONNECT_FAILED` | 弹幕平台连接失败 |
| `503` | `SERVICE_UNAVAILABLE` | Sidecar 正在启动或关闭 |

### 4.2 公共对象

#### 4.2.1 `HardwareProfile`

字段与 2.1 完全一致。

#### 4.2.2 `AvatarState`

```json
{
  "avatar_type": "real_human",
  "asset_id": "asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
  "model_url": null,
  "real_driver": "realtime-video-canvas",
  "video_states": {
    "idle": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/idle.mp4",
    "talk": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/talk.mp4",
    "wave": null,
    "point_card": null,
    "nod": null,
    "cheer": null,
    "shocked": null,
    "listen": null
  },
  "scale": 1.0,
  "offset_x": 0,
  "offset_y": 0
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `avatar_type` | `"vrm" \| "live2d" \| "real_human"` | 必填 |
| `asset_id` | string \| null | 与 `model_url` 最多一个非空；`vrm`/`live2d` 允许两者都为 `null`，表示使用内置程序化形象 |
| `model_url` | string \| null | 只允许以 `http://127.0.0.1:8765/media/` 或 `http://127.0.0.1:8765/demo/` 开头的本地 URL，或 `https://` URL |
| `real_driver` | `RealDriver` \| null | `vrm`/`live2d` 必须为 `null`；`real_human` 必须非空 |
| `video_states` | object | 固定 8 个键：`idle`、`talk`、`wave`、`point_card`、`nod`、`cheer`、`shocked`、`listen`；值为 URL 或 `null` |
| `scale` | number | `0.1` 到 `4.0`，默认 `1.0` |
| `offset_x` | integer | `-1920` 到 `1920`，默认 `0`，单位：舞台像素 |
| `offset_y` | integer | `-1080` 到 `1080`，默认 `0`，单位：舞台像素 |

`real_human` 必须有且只有一个非空的 `asset_id` 或 `model_url`。`real_human` + `realtime-video-canvas` 时，`video_states.talk` 非空，或 `asset_id` 属于 `real_image`/`real_video` 类别，或 `model_url` 以 `.png`/`.jpg`/`.jpeg`/`.webp` 结尾，三者至少满足一个。内置演示可使用 `model_url="http://127.0.0.1:8765/demo/real-ecommerce.webp"`。

`AvatarStore` 将当前 `AvatarState` 持久化为用户数据目录中的 `avatar.json`，并在 `PUT /api/avatar` 校验与运行时应用成功后原子写入。`avatar.json` 不存在时使用以下规范默认值；`video_states` 的 8 个键必须全部存在且默认为 `null`。

```json
{
  "avatar_type": "real_human",
  "asset_id": null,
  "model_url": "http://127.0.0.1:8765/demo/real-ecommerce.webp",
  "real_driver": "realtime-video-canvas",
  "video_states": {
    "idle": null,
    "talk": null,
    "wave": null,
    "point_card": null,
    "nod": null,
    "cheer": null,
    "shocked": null,
    "listen": null
  },
  "scale": 1.0,
  "offset_x": 0,
  "offset_y": 0
}
```

#### 4.2.3 `Product`

```json
{
  "id": "prod_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
  "name": "冷萃咖啡液",
  "price": 59.90,
  "original_price": 79.90,
  "coupon_text": "满 59 减 10",
  "selling_points": ["0 糖 0 脂", "冷萃 12 小时"],
  "image_url": "http://127.0.0.1:8765/media/product_image/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/cover.webp",
  "showcase_video_url": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/showcase.mp4",
  "usage_video_url": "",
  "is_active": true,
  "slot_index": 0,
  "stock": 320
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `id` | string | 服务端生成，`prod_` + ULID |
| `name` | string | 1 到 120 字符 |
| `price` | number | `>= 0`，两位小数 |
| `original_price` | number | `>= 0`，两位小数；可为 `0` 表示不展示划线价 |
| `coupon_text` | string | 0 到 64 字符；空字符串表示无优惠券 |
| `selling_points` | string[] | 0 到 12 项，每项 1 到 80 字符 |
| `image_url` | string | 本地 `/media` URL 或 `https://` URL |
| `showcase_video_url` | string | 可选展示视频；空字符串默认表示未配置并跳过展示桥段；非空时只允许本地 `/media`、`/demo` URL 或 `https://` URL |
| `usage_video_url` | string | 可选使用实演视频；规则同 `showcase_video_url` |
| `is_active` | boolean | 是否参与本轮带货 |
| `slot_index` | integer | `0` 到 `99`；全局唯一，决定讲解顺序 |
| `stock` | integer \| null | 可选，`>= 0`；`0` 表示无库存，`null` 表示未提供库存，不得推断为 0 |

`ProductCreateRequest` 使用上表除 `id` 外的全部字段；`showcase_video_url` 与 `usage_video_url` 省略时均取空字符串。`ProductUpdateRequest` 同样不含 `id`，并以完整替换语义提交；两个视频字段类型为 `string | null`、默认 `null`，省略或传 `null` 时保留既有值，传空字符串时清除。

#### 4.2.4 `Story`

```json
{
  "id": "story_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
  "title": "雾港最后一班列车",
  "synopsis": "一位失忆的列车员在午夜车站寻找失踪的乘客。",
  "is_active": true,
  "entry_chapter_id": "ch_7f3a2c91",
  "chapters": [
    {
      "chapter_id": "ch_7f3a2c91",
      "title": "第一章：空站台",
      "script": "午夜十一点四十七分，雾港站只剩下最后一盏灯。",
      "beats": [
        {
          "beat_id": "beat_4d8e1a02",
          "text": "你听见了吗？广播里有人在念你的名字。",
          "emotion": "whisper",
          "motion": "listen",
          "ui": "none",
          "pause_ms": 800
        }
      ],
      "bgm_url": "http://127.0.0.1:8765/media/bgm/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/rain.mp3",
      "bgm_ducking_db": -12,
      "vote": {
        "enabled": true,
        "timer_sec": 15,
        "prompt": "要推开 3 号车厢的门，还是沿站台继续走？",
        "options": [
          {
            "option_id": "opt_a91c4f20",
            "label": "推开 3 号车厢",
            "next_chapter_id": "ch_2b6d9e10"
          },
          {
            "option_id": "opt_b02d7c31",
            "label": "沿站台继续走",
            "next_chapter_id": "ch_3c8e0f42"
          }
        ]
      }
    }
  ],
  "created_at_ms": 1765900000000,
  "updated_at_ms": 1765900000000
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `id` | string | 服务端生成，`story_` + ULID |
| `title` | string | 1 到 120 字符 |
| `synopsis` | string | 0 到 500 字符 |
| `is_active` | boolean | 全局最多一个活动故事 |
| `entry_chapter_id` | string | 必须存在于 `chapters` |
| `chapters` | Chapter[] | 1 到 50 个；`chapter_id` 全局唯一 |
| `created_at_ms` | integer | 服务端生成 |
| `updated_at_ms` | integer | 服务端维护 |

`Chapter`：

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `chapter_id` | string | `ch_` + 8 位小写十六进制；故事内唯一 |
| `title` | string | 1 到 120 字符 |
| `script` | string | 0 到 20000 字符；`beats` 为空时作为旁白 |
| `beats` | Beat[] | 0 到 200 个；非空时按顺序播报，忽略 `script` |
| `bgm_url` | string | 空字符串表示无 BGM |
| `bgm_ducking_db` | number | `-40` 到 `0`，默认 `-12` |
| `vote` | VoteConfig | 必填 |

`Beat`：

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `beat_id` | string | `beat_` + 8 位小写十六进制；故事内唯一 |
| `text` | string | 1 到 1000 字符 |
| `emotion` | `Emotion` | 见 3.2 |
| `motion` | `Motion` | 见 3.2 |
| `ui` | `UI` | 见 3.2 |
| `pause_ms` | integer | `0` 到 `10000`，默认 `0` |

`VoteConfig`：

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `enabled` | boolean | 是否在本章结束开启投票 |
| `timer_sec` | integer | `5` 到 `120` |
| `prompt` | string | 0 到 200 字符 |
| `options` | VoteOption[] | `enabled=true` 时 2 到 4 项；`enabled=false` 时 0 项 |

`VoteOption`：

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `option_id` | string | `opt_` + 8 位小写十六进制；本章节唯一 |
| `label` | string | 1 到 40 字符 |
| `next_chapter_id` | string | 必须存在于同一故事；空字符串表示故事结束 |

#### 4.2.5 `ScreenCaptureConfig`

```json
{
  "enabled": false,
  "fps": 0.5,
  "diff_threshold": 0.08,
  "monitor_index": 0,
  "capture_source": "electron_desktop",
  "max_width": 960
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `enabled` | boolean | 默认 `false` |
| `fps` | number | `0.1` 到 `5.0`，默认 `0.5` |
| `diff_threshold` | number | `0.0` 到 `1.0`，默认 `0.08`；帧差比例达到阈值才送入导演 |
| `monitor_index` | integer | `0` 到 `15`，从 `0` 开始编号 |
| `capture_source` | `"electron_desktop" \| "backend_mss"` | 默认 `electron_desktop` |
| `max_width` | integer | `320` 到 `1920`，默认 `960`；高度按原比例计算并取偶数 |

#### 4.2.6 `OperatorTakeover`

```json
{
  "active": false,
  "action": "none",
  "since_ms": null
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `active` | boolean | 是否处于人工接管态 |
| `action` | `"none" \| "speak_text" \| "mic"` | 当前接管动作 |
| `since_ms` | integer \| null | 进入当前状态的时间；`active=false` 时为 `null` |

#### 4.2.7 `Config`

```json
{
  "llm": {
    "base_url": "https://ark.cn-beijing.volces.com/api/v3",
    "model": "doubao-1.5-vision-pro",
    "api_key": "****a1b2",
    "temperature": 0.7,
    "max_tokens": 1024,
    "timeout_sec": 30
  },
  "tts": {
    "app_id": "1234567890",
    "access_token": "****c3d4",
    "resource_id": "volc.service_type.10029",
    "voice_type": "zh_female_shuangkuaisisi_moon_bigtts",
    "cluster": "",
    "sample_rate": 24000,
    "speed_ratio": 1.0,
    "loudness_ratio": 1.0
  },
  "persona": {
    "name": "PersonaCast",
    "system_prompt": "你是一位专业、亲切、反应迅速的中文直播数字人。",
    "welcome_text": "家人们晚上好，欢迎来到直播间！",
    "language": "zh-CN"
  },
  "compliance_filter_enabled": true,
  "custom_banned_words": [],
  "obs": {
    "stage_url": "http://127.0.0.1:8765/stage?transparent=1",
    "transparent": true,
    "width": 1920,
    "height": 1080,
    "fps": 60
  },
  "audio": {
    "output_device": "default",
    "input_device": "default",
    "monitor_gain_db": 0,
    "bgm_gain_db": -12
  },
  "stage_decor": {
    "background_preset": "studio_warm",
    "background_url": "",
    "particle_effect": "starlight",
    "banner_enabled": false,
    "banner_title": "",
    "banner_subtitle": "",
    "vignette_glow": true
  },
  "live_engine": {
    "enabled": false,
    "provider": "livetalking",
    "base_url": "http://127.0.0.1:8010",
    "push_audio": true
  },
  "danmaku_rules": [
    {
      "id": "dmr_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
      "keywords": ["多少钱", "价格"],
      "reply_text": "价格以直播间商品卡为准。",
      "talent_id": null,
      "enabled": true
    }
  ],
  "danmaku_ai_budget": 0,
  "live_moderator": {
    "welcome_enabled": false,
    "welcome_cooldown_sec": 20,
    "welcome_templates": [],
    "gift_thanks_enabled": true,
    "gift_min_value": 0,
    "gift_templates": [],
    "blocked_keywords": [],
    "blocked_users": []
  }
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `llm.base_url` | string | 0 到 500 字符；非空时必须 `https://`、`http://127.0.0.1` 或 `http://localhost` 开头；服务端自动去除尾部 `/` 及误填的 `/chat/completions` 或 `/models` 后缀；省略 `/v1` 的根地址回退规则见 4.3.3.1 |
| `llm.model` | string | 0 到 120 字符 |
| `llm.api_key` | string | 0 到 512 字符；GET 时非空值脱敏；PUT 时见 4.3.3 |
| `llm.temperature` | number | `0.0` 到 `2.0`，默认 `0.7` |
| `llm.max_tokens` | integer | `1` 到 `8192`，默认 `1024` |
| `llm.timeout_sec` | integer | `5` 到 `120`，默认 `30` |
| `tts.app_id` | string | 0 到 64 字符，明文返回 |
| `tts.access_token` | string | 0 到 512 字符；GET 时非空值脱敏；PUT 时见 4.3.3 |
| `tts.resource_id` | string | 0 到 120 字符 |
| `tts.voice_type` | string | 0 到 120 字符 |
| `tts.cluster` | string | 可选，默认空字符串；0 到 64 字符；V3 双向流式由 `X-Api-Resource-Id`（`resource_id`）决定路由，`cluster` 可为空字符串，不参与会话启动必填校验 |
| `tts.sample_rate` | integer | 固定 `24000`；传入其他值返回 `400 INVALID_ARGUMENT` |
| `tts.speed_ratio` | number | `0.5` 到 `2.0`，默认 `1.0` |
| `tts.loudness_ratio` | number | `0.5` 到 `2.0`，默认 `1.0` |
| `persona.name` | string | 1 到 40 字符 |
| `persona.system_prompt` | string | 1 到 8000 字符 |
| `persona.welcome_text` | string | 0 到 500 字符 |
| `persona.language` | string | 固定 `"zh-CN"` |
| `compliance_filter_enabled` | boolean | 默认 `true` |
| `custom_banned_words` | string[] | 自定义行业或房间违禁词，默认 `[]`；每项 1 到 40 字符；与内置合规词库共同参与过滤 |
| `obs.stage_url` | string | 只读；由 `obs.transparent` 计算 |
| `obs.transparent` | boolean | 默认 `true` |
| `obs.width` | integer | `640` 到 `3840`，默认 `1920` |
| `obs.height` | integer | `360` 到 `2160`，默认 `1080` |
| `obs.fps` | integer | 只能为 `30` 或 `60`，默认 `60` |
| `audio.output_device` | string | 1 到 200 字符，默认 `"default"` |
| `audio.input_device` | string | 1 到 200 字符，默认 `"default"` |
| `audio.monitor_gain_db` | number | `-60` 到 `12`，默认 `0` |
| `audio.bgm_gain_db` | number | `-60` 到 `0`，默认 `-12` |
| `stage_decor.background_preset` | `"none" \| "studio_warm" \| "moonlight_sea" \| "cyber_neon" \| "cozy_radio" \| "custom"` | 背景预设，默认 `"studio_warm"` |
| `stage_decor.background_url` | string | 自定义背景地址，默认 `""`；空字符串或 `http://127.0.0.1:8765/media/`、`http://127.0.0.1:8765/demo/` 或 `https://` 开头的 URL；`background_preset="custom"` 时使用 |
| `stage_decor.particle_effect` | `"none" \| "starlight" \| "warm_dust"` | 粒子特效，默认 `"starlight"` |
| `stage_decor.banner_enabled` | boolean | 是否显示主题横幅，默认 `false` |
| `stage_decor.banner_title` | string | 横幅标题，最多 60 字符，默认 `""` |
| `stage_decor.banner_subtitle` | string | 横幅副标题，最多 100 字符，默认 `""` |
| `stage_decor.vignette_glow` | boolean | 是否显示柔光暗角，默认 `true` |
| `live_engine.enabled` | boolean | 是否启用外接 GPU 实时引擎，默认 `false` |
| `live_engine.provider` | `"livetalking"` | 外接引擎提供方，固定为 `"livetalking"`，默认 `"livetalking"` |
| `live_engine.base_url` | string | 外接引擎地址，0 到 500 字符，默认 `"http://127.0.0.1:8010"`；Schema 仅限制最大长度，实际调用时校验为 `http`/`https` URL（含主机名、端口 1–65535、不含凭据/查询参数/片段）并去除尾部 `/`，空字符串回退默认地址 |
| `live_engine.push_audio` | boolean | 是否向活动外接会话推送合成 PCM 音频，默认 `true` |
| `danmaku_rules` | `DanmakuQuickRule[]` | 本机弹幕快捷规则数组，默认 `[]`；每项字段见下表 |
| `danmaku_ai_budget` | integer | AI 回复预算，`0` 到 `10000`，默认 `0`；`0` 表示不限 AI 回复数，`> 0` 表示 AI 回复总数上限 |
| `live_moderator` | `LiveModeratorConfig` | 自动直播审核器配置，字段见下表 |

`LiveModeratorConfig` 的字段集合固定如下：

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `welcome_enabled` | boolean | 是否启用自动欢迎，默认 `false` |
| `welcome_cooldown_sec` | integer | 自动欢迎冷却秒数，`5` 到 `300`，默认 `20` |
| `welcome_templates` | string[] | 自动欢迎模板 |
| `gift_thanks_enabled` | boolean | 是否启用礼物感谢，默认 `true` |
| `gift_min_value` | number | 礼物感谢阈值，`0` 到 `100000`，默认 `0` |
| `gift_templates` | string[] | 礼物感谢模板 |
| `blocked_keywords` | string[] | 命中的弹幕关键词；命中事件以 `"blocked"` 丢弃 |
| `blocked_users` | string[] | 被屏蔽的用户；命中事件以 `"blocked"` 丢弃 |

`DanmakuQuickRule` 的字段集合固定如下：

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `id` | string | 规则 ID，1 到 64 字符 |
| `keywords` | string[] | 触发关键词，默认 `[]`；每项 1 到 32 字符 |
| `reply_text` | string | 命中规则时使用的回复，1 到 300 字符 |
| `talent_id` | string \| null | 绑定的 Talent ID，最多 64 字符；`null` 表示不绑定，默认 `null` |
| `enabled` | boolean | 是否启用该规则，默认 `true` |

V13.0 的 `stage_decor`、`live_engine`、`danmaku_rules` 与 `danmaku_ai_budget` 均严格使用 `snake_case`。`ConfigPatch.stage_decor` 与 `ConfigPatch.live_engine` 是各配置节的部分字段，`ConfigPatch.danmaku_rules` 接受 `DanmakuQuickRule[]`，`ConfigPatch.danmaku_ai_budget` 接受 `0` 到 `10000` 的整数或 `null`；补丁中的 `null` 字段不修改原值。V15.0 的 `ConfigPatch.live_moderator` 是 `LiveModeratorConfig` 的可选部分字段，`ConfigPatch.custom_banned_words` 接受可选的 `string[]`；数组字段按请求值整体替换。

持久化位置：

| 平台 | 文件 |
| :--- | :--- |
| macOS | `~/Library/Application Support/PersonaCast/config.json` |
| Windows | `%APPDATA%\PersonaCast\config.json` |

`PERSONACAST_DATA_DIR` 存在时使用该目录下的 `config.json`。写入采用 `config.json.tmp` + `os.replace` 原子替换；文件权限 `0600`。密钥只从本地配置读取，不得硬编码，不得写入代码、CI 日志或发布产物。

#### 4.2.8 `TalentClip`

`TalentClip` 是才艺库中的唯一持久化对象。`category` 统一使用 `TalentCategory`：`"dance"`、`"showcase"`、`"usage"`、`"gesture"`、`"idle"`、`"talk"`。

```json
{
  "id": "tal_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
  "name": "元气开场舞",
  "category": "dance",
  "video_url": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/dance.mp4",
  "bgm_url": "http://127.0.0.1:8765/media/bgm/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/dance.mp3",
  "duration_sec": 18.5,
  "trigger_keywords": ["跳舞", "来支舞"],
  "trigger_on_gift": true,
  "min_gift_value": 10.0,
  "enabled": true,
  "livetalking_audiotype": 4,
  "created_at_ms": 1765900000000,
  "updated_at_ms": 1765900000000
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `id` | string | 服务端生成，`tal_` + ULID |
| `name` | string | 1 到 80 字符 |
| `category` | `TalentCategory` | 必填；决定舞台片段类别与默认循环行为 |
| `video_url` | string | 可省略，默认 `""`；只允许本地 `/media`、`/demo` URL 或 `https://` URL；当 `livetalking_audiotype` 非空时可为 `""`；与 `livetalking_audiotype` 至少提供一项 |
| `bgm_url` | string | 可省略，默认空字符串；空字符串表示无独立 BGM；非空时 URL 规则同 `video_url` |
| `duration_sec` | number \| null | 可省略，默认 `null`；非空时范围为 `1` 到 `180`，单位为秒 |
| `trigger_keywords` | string[] | 可省略，默认 `[]`；每项 1 到 32 字符 |
| `trigger_on_gift` | boolean | 可省略，默认 `false`；是否启用礼物/醒目留言阈值触发 |
| `min_gift_value` | number | 可省略，默认 `0`，且 `>= 0`；礼物触发阈值 |
| `enabled` | boolean | 可省略，默认 `true`；为 `false` 时不参与自动触发 |
| `livetalking_audiotype` | `integer \| null` | 可省略，默认 `null`；非空时范围为 `0` 到 `99`（`0`/`1` 为 LiveTalking 内置默认状态，`2` 到 `99` 对应 `custom_video.json` 中的自定义全身动作编号）；与 `video_url` 至少提供一项；当外接 LiveTalking 会话活动时，表演该才艺可同步触发对应动作 |
| `created_at_ms` | integer | 服务端创建时间，Unix 毫秒 |
| `updated_at_ms` | integer | 服务端最后更新时间，Unix 毫秒 |

`TalentClip` 支持纯 GPU 才艺：`video_url=""` 且 `livetalking_audiotype` 为 `0` 到 `99` 的整数时有效；两者同时为空或 `null` 时校验失败。`TalentClip` 不保存循环、冷却或调度优先级字段。`loop` 与 `duration_sec` 在生成 `stage_clip` 时决定；冷却与优先级属于运行时调度策略，见 14.2。

#### 4.2.9 `KnowledgeEntry`

`KnowledgeEntry` 是本地知识库的唯一持久化对象，保存在 `<data_dir>/knowledge.json`，用于零依赖 RAG 提示词注入。

```json
{
  "id": "kb_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
  "title": "春季外套尺码建议",
  "category": "product",
  "keywords": ["尺码", "身高", "体重"],
  "content": "身高 160cm 到 170cm 可参考 M 码，具体以商品尺码表为准。",
  "enabled": true,
  "created_at_ms": 1765900000000,
  "updated_at_ms": 1765900000000
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `id` | string | 服务端生成的条目 ID |
| `title` | string | 条目标题 |
| `category` | `"product" \| "shipping" \| "aftersale" \| "promo" \| "general"` | 条目分类 |
| `keywords` | string[] | 检索关键词 |
| `content` | string | 注入提示词的知识内容 |
| `enabled` | boolean | 是否启用；启用条目参与 RAG 注入 |
| `created_at_ms` | integer | 服务端创建时间，Unix 毫秒 |
| `updated_at_ms` | integer | 服务端最后更新时间，Unix 毫秒 |

#### 4.2.10 本地集合持久化

| Store | 文件 | 顶层结构 | 缺失时默认值 | 写入方 |
| :--- | :--- | :--- | :--- | :--- |
| `AvatarStore` | `<data_dir>/avatar.json` | 单个 `AvatarState` 对象 | 4.2.2 的 `real_human` + `/demo/real-ecommerce.webp` 默认值 | `PUT /api/avatar` |
| `ProductsStore` | `<data_dir>/products.json` | `Product[]` | `[]` | 商品 CRUD 与模板种子 |
| `StoriesStore` | `<data_dir>/stories.json` | `Story[]` | `[]` | 故事 CRUD 与模板种子 |
| `TalentsStore` | `<data_dir>/talents.json` | `TalentClip[]` | `[]` | 才艺 CRUD |
| `KnowledgeStore` | `<data_dir>/knowledge.json` | `KnowledgeEntry[]` | `[]` | 知识库 CRUD 与种子 |
| `ReviewsStore` | `<data_dir>/reviews.json` | `ReviewReport[]` | `[]` | 复盘报告生成与删除 |

所有集合由唯一的 `AppRuntime` 持有，读写必须串行化，并沿用 `JsonCollectionStore` 的临时文件加原子替换规则。`AvatarStore` 保存完整形象配置，不在启动时退回 `vrm`；`TalentsStore` 保持列表写入顺序，不把冷却或当前活动片段写回 JSON。冷却与当前活动片段属于运行时状态。

#### 4.2.11 `AlertItem`

`AlertItem` 是 `Monitor.watch()` 获取的告警时间线条目。告警只保存在当前 Sidecar 进程内，不写入本地集合文件。

```json
{
  "id": "alert_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
  "level": "warning",
  "source": "tts",
  "message": "火山 TTS 首包等待超过 2 秒，请检查网络与凭据。",
  "ts_ms": 1766025600000
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `id` | string | 服务端生成的告警唯一 ID，长度 1..64 |
| `level` | `"info" \| "warning" \| "critical"` | 告警级别（`AlertLevel`） |
| `source` | string | 告警来源模块或子系统标识（如 `tts`、`llm`、`danmaku`、`live_engine`、`runtime`），长度 1..40 |
| `message` | string | 面向运营者的中文脱敏告警说明，长度 1..300 |
| `ts_ms` | integer | 告警产生时间戳，Unix 毫秒，`>= 0` |

#### 4.2.12 `ManualHandoffItem`

`ManualHandoffItem` 是运行期人工交接队列条目。符合人工跟进条件的观众消息自动入队，不写入本地集合文件。

```json
{
  "id": "handoff_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
  "user": "夜航星",
  "platform": "douyin",
  "text": "定制的尺寸不合适，已经拆封还可以退换吗？",
  "reason": "复杂售后问题超出知识库覆盖范围，需要运营人工确认。",
  "created_at_ms": 1766025600000
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `id` | string | 服务端生成的交接条目 ID，长度 1..64 |
| `user` | string | 触发人工交接的观众昵称，长度 1..128 |
| `platform` | string | 来源直播平台，长度 1..32 |
| `text` | string | 观众原始弹幕或提问文本，长度 1..500 |
| `reason` | string | 触发人工交接的原因说明（如超出知识库覆盖、敏感/售后纠纷或高意向人工介入），长度 1..160 |
| `created_at_ms` | integer | 入队时间戳，Unix 毫秒，`>= 0` |

#### 4.2.13 `MonitorStatusData`

`MonitorStatusData` 是 `GET /api/monitor/status` 的实时健康与遥测载荷，也是 `Monitor.watch()` 的响应模型。服务端按请求时点返回当前状态快照，不持久化该对象。

```json
{
  "session_active": true,
  "mode": "ECOMMERCE",
  "uptime_sec": 4200,
  "stage_clients": 1,
  "console_clients": 1,
  "danmaku_connected": true,
  "live_engine_enabled": true,
  "live_engine_connected": false,
  "llm_ttft_ms": 540,
  "tts_ttfb_ms": 280,
  "pending_handoffs": 2,
  "compliance_hits": 1,
  "alerts": [
    {
      "id": "alert_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
      "level": "warning",
      "source": "danmaku",
      "message": "抖音弹幕连接已断开，当前会话继续运行并等待重连。",
      "ts_ms": 1766025590000
    },
    {
      "id": "alert_01J8Z3K4M5N6P7Q8R9S0T1U2V4",
      "level": "info",
      "source": "runtime",
      "message": "已切换至电商带货模式。",
      "ts_ms": 1766022000000
    }
  ]
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `session_active` | boolean | 是否存在活动会话 |
| `mode` | `Mode` | 当前直播模式 |
| `uptime_sec` | integer | Sidecar 已运行秒数，`>= 0` |
| `stage_clients` | integer | 当前连接本机 WebSocket 的舞台客户端数量，`>= 0` |
| `console_clients` | integer | 当前连接本机 WebSocket 的控制台客户端数量，`>= 0` |
| `danmaku_connected` | boolean | 任一平台存在活动弹幕连接时为 `true` |
| `live_engine_enabled` | boolean | 配置中是否启用外接 LiveTalking |
| `live_engine_connected` | boolean | 外接 LiveTalking 存在活动会话时为 `true`；未启用或未连接时为 `false` |
| `llm_ttft_ms` | integer \| null | 最近一次成功 LLM 请求从发出到收到首个非空白 token 的耗时，单位毫秒，`>= 0`；尚无样本时为 `null` |
| `tts_ttfb_ms` | integer \| null | 最近一次成功 TTS 请求从提交首段文本到收到首个音频块的耗时，单位毫秒，`>= 0`；尚无样本时为 `null` |
| `pending_handoffs` | integer | 当前人工交接队列中的待处理条目数，`>= 0` |
| `compliance_hits` | integer | 当前场次开始后合规过滤累计命中次数，`>= 0`；无活动场次或尚未命中时为 `0` |
| `alerts` | `AlertItem[]` | 当前进程的告警时间线，按 `ts_ms` 降序排列；无告警时为 `[]` |

`POST /api/monitor/alerts/clear` 只清空 `alerts`，不改变 `pending_handoffs`、`compliance_hits` 或场次累计统计。

#### 4.2.14 `ReviewReport`

`ReviewReport` 是一次本机复盘快照，由服务端根据生成时的会话状态、互动统计、合规命中、人工交接与告警统计生成，并通过 `ReviewsStore` 持久化至 `<data_dir>/reviews.json`。场次结束时服务端自动生成报告；也可通过 `POST /api/reviews/generate` 在任意时刻生成当前快照。

```json
{
  "id": "review_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
  "session_id": "sess_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
  "mode": "ECOMMERCE",
  "started_at_ms": 1766018400000,
  "ended_at_ms": 1766022000000,
  "duration_sec": 3600,
  "total_danmaku": 1430,
  "total_joins": 86,
  "welcomed_count": 84,
  "replied_count": 330,
  "local_rule_hits": 18,
  "ai_reply_count": 312,
  "handoff_count": 9,
  "compliance_hits": 14,
  "top_products": [
    "冷萃咖啡液",
    "春季轻薄外套"
  ],
  "alerts_summary": [
    {
      "id": "alert_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
      "level": "warning",
      "source": "tts",
      "message": "火山 TTS 首包等待超过 2 秒，请检查网络与凭据。",
      "ts_ms": 1766025590000
    }
  ],
  "next_actions": [
    "将频繁未答问题整理为知识库 FAQ（知识库）或快捷规则（零成本规则）。",
    "复核违禁词，并收紧系统提示词与合规边界。"
  ]
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `id` | string | 服务端生成的复盘报告 ID，长度 1..64 |
| `session_id` | string \| null | 被复盘会话的 ID；生成时无活动会话为 `null` |
| `mode` | `Mode` | 直播模式 |
| `started_at_ms` | integer | 报告统计窗口开始时间戳，Unix 毫秒；有活动会话时为会话开始时间，否则等于 `ended_at_ms` |
| `ended_at_ms` | integer | 报告统计窗口结束时间戳，Unix 毫秒 |
| `duration_sec` | integer | 统计窗口时长，单位为秒，按 `(ended_at_ms - started_at_ms) / 1000` 向下取整，`>= 0` |
| `total_danmaku` | integer | 已统计的弹幕事件总数（不含进场事件），`>= 0` |
| `total_joins` | integer | 进场事件数，`>= 0` |
| `welcomed_count` | integer | 已发送进场欢迎语音的次数，`>= 0` |
| `replied_count` | integer | 已回复总数（含本机快捷规则回复与 AI 回复），`>= 0` |
| `local_rule_hits` | integer | 本机快捷规则命中数，`>= 0` |
| `ai_reply_count` | integer | AI 回复数，`>= 0` |
| `handoff_count` | integer | 场次内加入人工交接队列的累计条目数，不因后续删除而减少，`>= 0` |
| `compliance_hits` | integer | 场次开始后合规过滤累计命中次数，`>= 0` |
| `top_products` | string[] | 生成时涉及的启用商品名称列表，当前讲解商品优先并去重；无商品时为 `[]` |
| `alerts_summary` | `AlertItem[]` | 时间戳落在 `[started_at_ms, ended_at_ms]` 内的告警快照，按 `ts_ms` 降序；无告警时为 `[]` |
| `next_actions` | string[] | 面向下一场直播的中文改进建议；无可用建议时为 `[]` |

生成后各字段保持快照语义，后续删除交接条目、清空实时告警或调整商品不会改写既有报告。`next_actions` 由服务端根据人工交接、合规命中、规则命中、弹幕量与告警统计生成，不得写入密钥、令牌或完整原始弹幕。

### 4.3 端点定义

#### 4.3.1 `GET /api/health`

请求：无。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "status": "ok",
    "version": "1.0.0",
    "contract_version": "2.0.0",
    "uptime_sec": 42,
    "session_active": false,
    "ws_clients": 1,
    "tts_connected": false,
    "llm_configured": true
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `status` | `"ok" \| "degraded"` | 配置缺失或最近 60 秒内有上游错误时为 `degraded` |
| `version` | string | 应用版本 |
| `contract_version` | string | 固定 `2.0.0` |
| `uptime_sec` | integer | Sidecar 运行秒数 |
| `session_active` | boolean | 是否有活动会话 |
| `ws_clients` | integer | 当前 WebSocket 连接总数 |
| `tts_connected` | boolean | 会话级 TTS 标志；会话启动时置为 `true`，停止时置为 `false` |
| `llm_configured` | boolean | LLM 必填字段是否齐全 |

健康检查不得主动请求外部 API。进程存活时始终返回 `200`。

#### 4.3.2 `GET /api/system/hardware`

请求：无可选查询参数 `refresh=1`；存在时跳过缓存并重新探测。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "hardware": {
      "platform": "windows",
      "arch": "x64",
      "cpu_cores": 16,
      "ram_gb": 32.0,
      "gpu_vendor": "nvidia",
      "gpu_name": "NVIDIA GeForce RTX 4070",
      "vram_gb": 12.0,
      "accelerators": ["webgl2", "cuda", "directml"],
      "recommended_driver": "realtime-video-canvas",
      "available_drivers": ["realtime-video-canvas"],
      "models_detected": {
        "musetalk-mlx": false,
        "onnx-coreml": false,
        "musetalk-cuda": false,
        "ditto-cuda": false,
        "onnx-directml": false
      }
    }
  }
}
```

错误：`500 INTERNAL_ERROR`。

#### 4.3.3 `GET /api/config` 与 `PUT /api/config`

`GET /api/config` 响应 `200`：

```json
{
  "ok": true,
  "data": {
    "config": {
      "llm": {
        "base_url": "https://ark.cn-beijing.volces.com/api/v3",
        "model": "doubao-1.5-vision-pro",
        "api_key": "****a1b2",
        "temperature": 0.7,
        "max_tokens": 1024,
        "timeout_sec": 30
      },
      "tts": {
        "app_id": "1234567890",
        "access_token": "****c3d4",
        "resource_id": "volc.service_type.10029",
        "voice_type": "zh_female_shuangkuaisisi_moon_bigtts",
        "cluster": "",
        "sample_rate": 24000,
        "speed_ratio": 1.0,
        "loudness_ratio": 1.0
      },
      "persona": {
        "name": "PersonaCast",
        "system_prompt": "你是一位专业、亲切、反应迅速的中文直播数字人。",
        "welcome_text": "家人们晚上好，欢迎来到直播间！",
        "language": "zh-CN"
      },
      "compliance_filter_enabled": true,
      "custom_banned_words": [],
      "obs": {
        "stage_url": "http://127.0.0.1:8765/stage?transparent=1",
        "transparent": true,
        "width": 1920,
        "height": 1080,
        "fps": 60
      },
      "audio": {
        "output_device": "default",
        "input_device": "default",
        "monitor_gain_db": 0,
        "bgm_gain_db": -12
      },
      "stage_decor": {
        "background_preset": "studio_warm",
        "background_url": "",
        "particle_effect": "starlight",
        "banner_enabled": false,
        "banner_title": "",
        "banner_subtitle": "",
        "vignette_glow": true
      },
      "live_engine": {
        "enabled": false,
        "provider": "livetalking",
        "base_url": "http://127.0.0.1:8010",
        "push_audio": true
      },
      "danmaku_rules": [],
      "danmaku_ai_budget": 0,
      "live_moderator": {
        "welcome_enabled": false,
        "welcome_cooldown_sec": 20,
        "welcome_templates": [],
        "gift_thanks_enabled": true,
        "gift_min_value": 0,
        "gift_templates": [],
        "blocked_keywords": [],
        "blocked_users": []
      }
    }
  }
}
```

脱敏规则：

1. `llm.api_key` 与 `tts.access_token` 固定返回 `"****"` + 原值末四位。
2. 原值长度小于 `8` 时固定返回 `"****"`。
3. 原值为空字符串时返回空字符串，不使用掩码。
4. `tts.app_id`、`resource_id`、`voice_type`、`cluster` 明文返回。

`PUT /api/config` 请求体为 `Config` 的深度合并补丁：

- 省略的字段保持原值。
- 嵌套对象按字段合并，不整体替换。
- `llm.api_key`、`tts.access_token` 省略、为 `null`、或值包含 `****` 时保持原值。
- 上述密钥字段传空字符串时清空该密钥。
- `obs.stage_url` 为只读字段，出现时忽略。
- `tts.sample_rate` 只允许 `24000`。
- 数组字段按请求值整体替换；`custom_banned_words` 传 `[]` 时清空自定义违禁词。

请求示例：

```json
{
  "llm": {
    "base_url": "https://ark.cn-beijing.volces.com/api/v3",
    "model": "doubao-1.5-vision-pro",
    "api_key": "****a1b2",
    "temperature": 0.6,
    "max_tokens": 1200,
    "timeout_sec": 30
  },
  "tts": {
    "app_id": "1234567890",
    "access_token": "****c3d4",
    "resource_id": "volc.service_type.10029",
    "voice_type": "zh_female_shuangkuaisisi_moon_bigtts",
    "cluster": "",
    "sample_rate": 24000,
    "speed_ratio": 1.0,
    "loudness_ratio": 1.0
  },
  "persona": {
    "name": "PersonaCast",
    "system_prompt": "你是一位专业、亲切、反应迅速的中文直播数字人。",
    "welcome_text": "家人们晚上好，欢迎来到直播间！",
    "language": "zh-CN"
  },
  "compliance_filter_enabled": true,
  "custom_banned_words": [],
  "obs": {
    "transparent": true,
    "width": 1920,
    "height": 1080,
    "fps": 60
  },
  "audio": {
    "output_device": "default",
    "input_device": "default",
    "monitor_gain_db": 0,
    "bgm_gain_db": -12
  },
  "live_moderator": {
    "welcome_enabled": false,
    "welcome_cooldown_sec": 20,
    "welcome_templates": [],
    "gift_thanks_enabled": true,
    "gift_min_value": 0,
    "gift_templates": [],
    "blocked_keywords": [],
    "blocked_users": []
  }
}
```

响应 `200`：返回脱敏后的完整 `config`，结构同 GET。

错误：`400 INVALID_ARGUMENT`、`500 INTERNAL_ERROR`。

会话运行中允许修改配置。TTS 连接参数保存后立即参与连接指纹比较：指纹变化时关闭旧连接，下一次合成按新配置重建；新的 LLM 参数在 Sidecar 重启后生效。`compliance_filter_enabled`、`custom_banned_words`、`live_moderator`、`persona.system_prompt` 与 `persona.welcome_text` 立即生效。

#### 4.3.3.1 `POST /api/config/models`

请求：

```json
{
  "base_url": "https://api.openai.com/v1",
  "api_key": "****a1b2"
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `base_url` | `string \| null` | 可省略；提供非空且不含 `****` 的值时使用请求值；省略、`null` 或包含 `****` 时回退已保存的 `config.llm.base_url`；规范化后须满足 4.2.7 的 `llm.base_url` 约束 |
| `api_key` | `string \| null` | 可省略；提供且不含 `****` 的值时使用请求值，空字符串表示显式不提供密钥；省略、`null` 或包含 `****` 时，仅当本次生效的 `base_url` 与已保存的 `config.llm.base_url` 同源才复用已保存的 `config.llm.api_key`，跨源时视为空字符串，绝不复用已保存密钥 |

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "base_url": "https://api.openai.com/v1",
    "models": ["gpt-4o", "gpt-4o-mini"],
    "count": 2
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `base_url` | string | 规范化后实际请求成功的 API 基础地址；发生 `/v1` 回退时为追加 `/v1` 后的地址 |
| `models` | `string[]` | 上游返回的模型 ID 列表 |
| `count` | integer | 发现到的模型数量，等于 `models.length` |

OpenAI-compatible 行为（V8.0 / V9.0）：

- **URL 规范化**：请求 `{base_url}/models` 或 `{base_url}/chat/completions` 前，服务端统一去除尾部 `/` 与误填的 `/chat/completions` 或 `/models` 后缀。
- **`/v1` 自动回退（V9.0）**：基础地址为站点根路径、省略 `/v1`（如 `https://api.deepseek.com`）时，若首次请求 `{base_url}/models` 或 `{base_url}/chat/completions` 返回 HTTP `404`/`405`，或返回 HTML 页面而非 API JSON/SSE，则自动改用 `{base_url}/v1/models` 或 `{base_url}/v1/chat/completions` 重试一次；`401`、`403`、`429`、超时与其他错误不触发回退。已有路径的地址（如 `/v1`、`/api/v3`）不追加 `/v1`。回退仅作用于本次请求，不改写 `config.json`；同一规则适用于 `POST /api/config/test`（4.4.1）与保存配置后的 LLM 请求。
- **同源密钥复用（V9.0）**：同源指协议、主机与端口完全一致（省略端口按协议默认端口归一化）。`api_key` 省略、为 `null` 或包含 `****` 时，只有生效的 `base_url` 与已保存的 `config.llm.base_url` 同源才复用已保存密钥；跨源时视为空字符串，不得把已保存密钥发送给其他源。
- **本机回环免密模式**：`127.0.0.1` 与 `localhost` 上的 OpenAI-compatible 服务（如 Ollama、LM Studio、vLLM）允许 `api_key` 为空；密钥为空时省略 `Authorization` 请求头。
- **非视觉模型自动降级**：多模态请求包含图片负载且上游返回 HTTP `400` 或 `422` 时，LLM 客户端自动改用纯文本负载重试一次，使仅支持文本的 OpenAI-compatible 模型仍可工作。
- **脱敏错误**：失败统一返回脱敏中文说明，不得暴露 API Key、上游原始错误或堆栈。

错误：`400 INVALID_ARGUMENT`、`502 UPSTREAM_ERROR`、`504 UPSTREAM_TIMEOUT`、`500 INTERNAL_ERROR`。

#### 4.3.3.2 `POST /api/config/tts/probe`

`POST /api/config/tts/probe` 执行火山引擎 TTS V3 的 key-only 资源与音色库自动发现：仅需 `app_id` 与 `access_token` 即可探测候选 V3 资源的授权状态，返回已授权与未授权资源、推荐 `resource_id` 及可直接使用的 `voice_type`。探测不依赖已保存的 `resource_id`、`voice_type` 或 `cluster`，不创建持久 TTS 连接，也不写入 `config.json`。

请求：

```json
{
  "app_id": "1234567890",
  "access_token": "****c3d4"
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `app_id` | `string \| null` | 可省略；省略、`null` 或包含 `****` 时回退已保存的 `config.tts.app_id`；显式空字符串不回退；最长 64 字符 |
| `access_token` | `string \| null` | 可省略；省略、`null` 或包含 `****` 时回退已保存的 `config.tts.access_token`；显式空字符串不回退；最长 512 字符 |

仅允许 `app_id` 与 `access_token`，未知字段返回 `400 INVALID_ARGUMENT`。回退后缺少 `app_id` 或 `access_token` 时返回 `400 INVALID_ARGUMENT`；若提交的 `app_id` 与已保存值不同，则不复用已保存的 `access_token`。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "granted": [
      {
        "resource_id": "seed-tts-2.0",
        "label": "豆包语音合成大模型 2.0",
        "granted": true,
        "reason": null,
        "recommended_voices": [
          {
            "label": "爽快思思 2.0",
            "voice_type": "zh_female_shuangkuaisisi_uranus_bigtts"
          }
        ]
      }
    ],
    "denied": [
      {
        "resource_id": "seed-tts-1.0",
        "label": "豆包语音合成大模型 1.0",
        "granted": false,
        "reason": "未在火山控制台开通此资源权限",
        "recommended_voices": [
          {
            "label": "爽快思思",
            "voice_type": "zh_female_shuangkuaisisi_moon_bigtts"
          }
        ]
      }
    ],
    "suggested_resource_id": "seed-tts-2.0",
    "suggested_voice_type": "zh_female_shuangkuaisisi_uranus_bigtts"
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `granted` | object[] | 已授权资源列表；每项含 `resource_id`（string）、`label`（string）、`granted`（固定 `true`）、`reason`（固定 `null`）与 `recommended_voices`（`{ label: string, voice_type: string }[]`） |
| `denied` | object[] | 未授权资源列表；每项结构同 `granted`，`granted` 固定 `false`，`reason` 为脱敏中文原因（最多 200 字符），`recommended_voices` 仍可给出该资源的候选音色 |
| `suggested_resource_id` | `string \| null` | 推荐已授权 V3 资源 ID；优先选择首个含推荐音色的已授权资源（按 `seed-tts-2.0`、`seed-tts-1.0`、`volc.service_type.10029` 顺序），否则取首个已授权资源；无已授权资源时为 `null` |
| `suggested_voice_type` | `string \| null` | `suggested_resource_id` 对应资源的首个 `recommended_voices[].voice_type`；无推荐音色或资源时为 `null` |

规则与错误处理：

1. 探测遍历候选资源目录，至少覆盖 `seed-tts-2.0`、`seed-tts-1.0`、`volc.service_type.10029`、`seed-icl-2.0`、`seed-icl-1.0`，并以 `X-Api-Resource-Id` 指定候选资源、以 `X-Api-App-Key` 与 `X-Api-Access-Key` 携带凭据。每个候选独立探测并返回一条结果；单个资源未开通、无权限或超时只记入 `denied` 并附带脱敏 `reason`，不中断其余资源探测，部分或全部资源被拒时仍返回 `200`。
2. `granted` 中每项的 `reason` 为 `null`，`denied` 中每项的 `granted` 为 `false` 且 `reason` 非空；声音复刻资源的 `recommended_voices` 可为空数组。
3. 仅当凭据在服务层被整体拒绝、无法形成任何资源级结果时返回 `502 UPSTREAM_ERROR`，不得把单个资源的常规拒绝误判为接口失败。
4. V3 双向流式路由由 `X-Api-Resource-Id`（`resource_id`）决定，`tts.cluster` 为可选字段且允许空字符串；探测结果中的 `suggested_resource_id` 与 `suggested_voice_type` 可直接用于保存配置与 `POST /api/config/test` 草稿。
5. 所有拒绝原因与错误消息必须脱敏为中文说明，不得包含原始 `access_token`、请求头、上游原始错误正文或堆栈。缺少最终可用的 `app_id` / `access_token` 返回 `400 INVALID_ARGUMENT`；上游不可达、非预期响应或凭据被整体拒绝返回 `502 UPSTREAM_ERROR`；上游超时返回 `504 UPSTREAM_TIMEOUT`；未捕获异常返回 `500 INTERNAL_ERROR`。

错误：`400 INVALID_ARGUMENT`、`502 UPSTREAM_ERROR`、`504 UPSTREAM_TIMEOUT`、`500 INTERNAL_ERROR`。

#### 4.3.4 `POST /api/session/start`

请求：

```json
{
  "mode": "ECOMMERCE"
}
```

`mode` 可省略，省略时沿用当前模式。`mode` 枚举：`"ECOMMERCE" | "GAMING" | "STORY" | "VOICE_CHAT"`。

启动前置条件：

1. `llm.base_url`、`llm.model`、`llm.api_key` 非空。
2. `tts.app_id`、`tts.access_token`、`tts.resource_id`、`tts.voice_type` 非空。`tts.cluster` 为可选字段，允许空字符串，V3 双向流式由 `X-Api-Resource-Id`（`resource_id`）决定路由；缺失 `tts.cluster` 不得导致 `409 CONFIG_INCOMPLETE`。
3. 当前状态不是 `STARTING` 或 `RUNNING`。
4. `tts_client` 已装配；启动响应中的 `tts_connected` 是会话级标志，实际 WebSocket 由首次合成按 3.10.1 懒建连。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "session_id": "sess_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "mode": "ECOMMERCE",
    "started_at_ms": 1765900000000,
    "tts_connected": true,
    "llm_configured": true
  }
}
```

错误：

- `409 SESSION_ALREADY_ACTIVE`
- `409 CONFIG_INCOMPLETE`，`message` 列出缺失字段名
- `502 UPSTREAM_AUTH_FAILED`
- `502 UPSTREAM_UNAVAILABLE`

副作用：

1. 广播 `state_snapshot`。
2. `persona.welcome_text` 非空时，创建 `session-welcome` 异步任务，以 `emotion="happy"`、`motion="wave"`、`ui="none"`、`speaker="avatar"` 播报欢迎词；启动响应不等待播报完成。

#### 4.3.5 `POST /api/session/stop`

请求：`{}`。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "session_id": "sess_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "stopped": true,
    "stopped_at_ms": 1765900060000
  }
}
```

空闲态调用返回 `session_id=null`、`stopped=false`、`stopped_at_ms=null`，HTTP 仍为 `200`。

副作用：活动会话时清空音频队列，发送 `interrupt(reason="session_stop")`，取消未完成的欢迎任务，将 `tts_connected` 置为 `false`，广播 `state_snapshot`。复用的 TTS WebSocket 在正常停止路径不关闭；取消排空失败时按 3.10.2 关闭。空闲态不发送 `interrupt`。弹幕连接与屏幕采集配置保留。

#### 4.3.5.1 `POST /api/session/chat`

请求：

```json
{
  "text": "这款冷萃咖啡液适合什么人群？",
  "user": "运营",
  "interrupt": true
}
```

`extra="forbid"`，未知字段返回 `400 INVALID_ARGUMENT`。

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `text` | string | 必填；去首尾空白后 1 到 500 字符 |
| `user` | string | 可省略，默认 `"主播测试"`；提供时为 1 到 64 字符，例如 `"运营"` 或观众昵称 |
| `interrupt` | boolean | 可省略，默认 `true`；回复前是否打断当前正在播报的语音 |

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "mode": "ECOMMERCE",
    "user_text": "这款冷萃咖啡液适合什么人群？",
    "spoken_text": "这款零糖零脂，特别适合上班族和减脂期家人日常提神。",
    "history_turns": 1
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `mode` | `Mode` | 本次回复使用的当前模式 |
| `user_text` | string | 服务端校验并 trim 后的用户输入 |
| `spoken_text` | string | 剥离 `<ctrl>` 标签后进入字幕与 TTS 的播报文本 |
| `history_turns` | integer | 写入本次问答后，当前模式历史中已保存的对话轮数（每轮包含 1 条 `user` 与 1 条 `assistant` 消息） |

语义：

1. 要求存在活动会话；无活动会话返回 `409 SESSION_NOT_ACTIVE`。
2. 请求经当前模式的 director 处理，携带当前场景上下文与观众记忆，回复追加到当前模式的有界多轮历史，不跨模式共享。
3. 回复通过 `/ws/stage` 流式下发 `<ctrl>` 标签、字幕与 TTS 音频。

错误：`400 INVALID_ARGUMENT`、`409 SESSION_NOT_ACTIVE`、`502 UPSTREAM_AUTH_FAILED`、`502 UPSTREAM_UNAVAILABLE`、`503 SERVICE_UNAVAILABLE`。

#### 4.3.5.2 `GET /api/session/history`

查询参数：

| 参数 | 类型 | 约束 |
| :--- | :--- | :--- |
| `mode` | `Mode` | 可省略；省略时取当前生效模式；`Mode` 为 `"ECOMMERCE" \| "GAMING" \| "STORY" \| "VOICE_CHAT"` |

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "mode": "ECOMMERCE",
    "max_turns": 6,
    "messages": [
      {
        "role": "user",
        "content": "这款冷萃咖啡液适合什么人群？"
      },
      {
        "role": "assistant",
        "content": "这款零糖零脂，特别适合上班族和减脂期家人日常提神。"
      }
    ]
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `mode` | `Mode` | 本次查询的模式 |
| `max_turns` | integer | 该模式历史保留的对话轮数上限（默认 `6` 轮，对应最多 `12` 条 `user`/`assistant` 消息） |
| `messages` | array | 按时间顺序排列的历史消息，最多保留最近 `max_turns` 轮（`max_turns * 2` 条） |
| `messages[].role` | `"user" \| "assistant"` | 消息角色 |
| `messages[].content` | string | 消息文本 |

错误：`400 INVALID_ARGUMENT`、`503 SERVICE_UNAVAILABLE`。

#### 4.3.5.3 `DELETE /api/session/history`

查询参数：

| 参数 | 类型 | 约束 |
| :--- | :--- | :--- |
| `mode` | `Mode` | 可省略；`all=false` 时省略取当前生效模式；`Mode` 为 `"ECOMMERCE" \| "GAMING" \| "STORY" \| "VOICE_CHAT"` |
| `all` | boolean | 可省略，默认 `false`；仅接受 `true` 或 `false`；`true` 时清空全部 4 个模式 |

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "mode": "ECOMMERCE",
    "cleared_count": 4
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `mode` | `Mode \| null` | 本次清理的模式；`all=true` 时为 `null` |
| `cleared_count` | integer | 实际清除的消息条数 |

语义：

1. `all=true` 时清空全部 4 个模式的对话历史，`mode` 不限定清理范围。
2. `all=false` 时清空指定 `mode`，未提供 `mode` 时清空当前生效模式。
3. 清理幂等；历史已空时返回 `cleared_count=0`，HTTP 仍为 `200`。

错误：`400 INVALID_ARGUMENT`、`503 SERVICE_UNAVAILABLE`。

#### 4.3.6 `PUT /api/mode`

请求：

```json
{
  "mode": "GAMING"
}
```

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "mode": "GAMING"
  }
}
```

错误：`400 INVALID_ARGUMENT`。

副作用：会话活动时发送 `interrupt(reason="mode_switch", clear_audio_queue=true, filler_motion="nod")`，清空当前 utterance，广播 `state_snapshot`。

#### 4.3.7 `PUT /api/avatar`

请求：

```json
{
  "avatar_type": "real_human",
  "asset_id": "asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
  "model_url": null,
  "real_driver": "realtime-video-canvas",
  "video_states": {
    "idle": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/idle.mp4",
    "talk": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/talk.mp4",
    "wave": null,
    "point_card": null,
    "nod": null,
    "cheer": null,
    "shocked": null,
    "listen": null
  },
  "scale": 1.0,
  "offset_x": 0,
  "offset_y": 0
}
```

校验：

1. `asset_id` 与 `model_url` 最多一个非空；`real_human` 必须恰好一个非空；`vrm`/`live2d` 允许两者都为 `null`，表示使用内置程序化形象；`asset_id` 必须存在。
2. `vrm` 只接受 `.vrm` 资产或 `.vrm` URL。
3. `live2d` 只接受 Live2D ZIP 资产或 `model3.json` URL。
4. `real_human` 的 `real_driver` 必须属于 `available_drivers`。
5. `real_human` + `realtime-video-canvas` 必须满足 4.2.2 的媒体条件。
6. `video_states` 的 8 个键必须全部出现；值必须是以 `http://127.0.0.1:8765/media/` 或 `http://127.0.0.1:8765/demo/` 开头的本地 URL、`https://` URL，或 `null`。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "avatar": {
      "avatar_type": "real_human",
      "asset_id": "asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
      "model_url": null,
      "real_driver": "realtime-video-canvas",
      "video_states": {
        "idle": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/idle.mp4",
        "talk": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/talk.mp4",
        "wave": null,
        "point_card": null,
        "nod": null,
        "cheer": null,
        "shocked": null,
        "listen": null
      },
      "scale": 1.0,
      "offset_x": 0,
      "offset_y": 0
    }
  }
}
```

错误：`400 INVALID_ARGUMENT`、`404 NOT_FOUND`、`409 AVATAR_DRIVER_UNAVAILABLE`。

副作用：会话活动时发送 `interrupt(reason="avatar_switch", clear_audio_queue=true, filler_motion="listen")`，广播 `state_snapshot`。

#### 4.3.8 商品 CRUD

##### `GET /api/products`

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "products": [
      {
        "id": "prod_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
        "name": "冷萃咖啡液",
        "price": 59.90,
        "original_price": 79.90,
        "coupon_text": "满 59 减 10",
        "selling_points": ["0 糖 0 脂", "冷萃 12 小时"],
        "image_url": "http://127.0.0.1:8765/media/product_image/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/cover.webp",
        "showcase_video_url": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/showcase.mp4",
        "usage_video_url": "",
        "is_active": true,
        "slot_index": 0,
        "stock": 320
      }
    ]
  }
}
```

排序：`slot_index ASC, id ASC`。

##### `POST /api/products`

请求：

```json
{
  "name": "冷萃咖啡液",
  "price": 59.90,
  "original_price": 79.90,
  "coupon_text": "满 59 减 10",
  "selling_points": ["0 糖 0 脂", "冷萃 12 小时"],
  "image_url": "http://127.0.0.1:8765/media/product_image/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/cover.webp",
  "showcase_video_url": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/showcase.mp4",
  "usage_video_url": "",
  "is_active": true,
  "stock": 320
}
```

`is_active` 可省略，默认 `true`。`slot_index` 可省略，服务端取当前最大值加一；无商品时为 `0`；超过 `99` 时返回 `400 INVALID_ARGUMENT`。`stock` 可省略或为 `null`，表示暂未提供库存信息；`0` 表示无库存。`showcase_video_url` 与 `usage_video_url` 均可省略，默认空字符串。

响应 `201`：

```json
{
  "ok": true,
  "data": {
    "product": {
      "id": "prod_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
      "name": "冷萃咖啡液",
      "price": 59.90,
      "original_price": 79.90,
      "coupon_text": "满 59 减 10",
      "selling_points": ["0 糖 0 脂", "冷萃 12 小时"],
      "image_url": "http://127.0.0.1:8765/media/product_image/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/cover.webp",
      "showcase_video_url": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/showcase.mp4",
      "usage_video_url": "",
      "is_active": true,
      "slot_index": 0,
      "stock": 320
    }
  }
}
```

##### `PUT /api/products/{product_id}`

请求为完整 `Product`（不含 `id`）。路径中的 `product_id` 为准。`stock` 可省略；省略时保留该商品既有库存值。`showcase_video_url` 与 `usage_video_url` 省略或传 `null` 时保留既有值，显式传空字符串时清除对应视频。

响应 `200`：`{"ok": true, "data": {"product": <Product>}}`。

错误：`400 INVALID_ARGUMENT`、`404 NOT_FOUND`、`409 SLOT_CONFLICT`。

##### `DELETE /api/products/{product_id}`

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "deleted_id": "prod_01J8Z3K4M5N6P7Q8R9S0T1U2V3"
  }
}
```

错误：`404 NOT_FOUND`。

##### `POST /api/products/{product_id}/select`

请求体固定为 `{}`：

```json
{}
```

路径可选择任意已存在的 `Product`，不要求 `is_active=true`；未知 `product_id` 返回 `404 NOT_FOUND`。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "product": {
      "id": "prod_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
      "name": "冷萃咖啡液",
      "price": 59.90,
      "original_price": 79.90,
      "coupon_text": "满 59 减 10",
      "selling_points": ["0 糖 0 脂", "冷萃 12 小时"],
      "image_url": "http://127.0.0.1:8765/media/product_image/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/cover.webp",
      "showcase_video_url": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/showcase.mp4",
      "usage_video_url": "",
      "is_active": true,
      "slot_index": 0,
      "stock": 320
    },
    "active_product_id": "prod_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "current_slot_index": 0
  }
}
```

`data` 固定包含 `product`、`active_product_id` 与整数 `current_slot_index`。成功选择会切换当前讲解 SKU，并将卖点游标重置为 `0`，因此响应中的 `current_slot_index` 为 `0`。

选择只改变运行时状态：若存在当前 `ECOMMERCE` 播报，仅通过既有 `operator_manual` 原因打断该播报；随后广播 `product_update` 并更新商品卡与 `state_snapshot`。选择不会修改持久化的商品顺序或 `is_active`。仅执行选择不会调用 TTS 或 LLM，正常 `ECOMMERCE` 空闲循环会在选择后恢复。

##### 商品状态与广播

- `is_active=true` 的商品参与自动带货轮播；可有多个。
- `slot_index` 在所有商品中全局唯一，决定自动轮播的商品顺序。
- 自动轮播由导演按 `slot_index` 升序选择活动商品并推进卖点；`current_slot_index` 表示当前商品的卖点游标。
- `active_product_id` 表示当前运行时讲解商品。自动轮播通常从活动商品中选择；人工选品可将其指向任意已保存商品，包括 `is_active=false` 的商品，且不改变持久化的 `slot_index` 或 `is_active`。
- `POST /api/products/{product_id}/select`、商品 CRUD 成功，以及导演自动切换 SKU 或卖点游标变化后，广播 `product_update`（5.3.7）并更新 `state_snapshot`（5.3.1）。

#### 4.3.9 故事 CRUD 与投票

##### `GET /api/story`

响应 `200`：`{"ok": true, "data": {"stories": [<Story>]}}`，按 `updated_at_ms DESC` 排序。

##### `POST /api/story`

请求为 `Story` 去掉 `id`、`created_at_ms`、`updated_at_ms`。`is_active` 可省略，默认 `false`。

响应 `201`：`{"ok": true, "data": {"story": <Story>}}`。

校验：

1. `entry_chapter_id` 必须存在于 `chapters`。
2. `chapter_id` 在故事内唯一；`beat_id` 在故事内唯一；`option_id` 在章节内唯一。
3. 每个 `next_chapter_id` 必须存在于同一故事，或为空字符串。
4. `is_active=true` 时，服务端把其他故事置为 `false`。
5. 每章的 `script` 与 `beats` 至少一个非空。

错误：`400 INVALID_ARGUMENT`、`409 DUPLICATE_ID`。

##### `PUT /api/story/{story_id}`

请求为完整 `Story`（不含 `id`、`created_at_ms`、`updated_at_ms`）。路径中的 `story_id` 为准。`updated_at_ms` 由服务端刷新。

响应 `200`：`{"ok": true, "data": {"story": <Story>}}`。

错误：`400 INVALID_ARGUMENT`、`404 NOT_FOUND`、`409 DUPLICATE_ID`。

##### `DELETE /api/story/{story_id}`

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "deleted_id": "story_01J8Z3K4M5N6P7Q8R9S0T1U2V3"
  }
}
```

错误：`404 NOT_FOUND`。

##### `POST /api/story/vote`

请求：

```json
{
  "option_id": "opt_a91c4f20",
  "voter_id": "viewer_88421",
  "source": "danmaku"
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `option_id` | string | 必填，必须是当前投票轮次的选项 |
| `voter_id` | string \| null | 可省略；1 到 64 字符；同一轮次去重 |
| `source` | `"danmaku" \| "console" \| "api"` | 可省略，默认 `"api"` |

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "story_id": "story_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "chapter_id": "ch_7f3a2c91",
    "option_id": "opt_a91c4f20",
    "accepted": true,
    "votes": [
      {
        "option_id": "opt_a91c4f20",
        "votes": 12
      },
      {
        "option_id": "opt_b02d7c31",
        "votes": 9
      }
    ],
    "remaining_sec": 9
  }
}
```

错误：

- `404 NOT_FOUND`：故事、章节或选项不存在
- `409 STORY_NOT_ACTIVE`
- `409 VOTE_CLOSED`
- `409 DUPLICATE_VOTE`

投票生命周期：

1. `STORY` 导演在某章节播报结束且 `vote.enabled=true` 时开启投票。
2. 开启时广播 `ctrl_event(ui="vote_start")` 与 `story_vote_update`。
3. 每接受一次投票，广播 `story_vote_update`；服务端最多每 `250ms` 合并广播一次。
4. `timer_sec` 到期后关闭投票，票数最高者获胜。
5. 票数相同者，`option_id` 字典序最小者获胜。
6. 关闭时广播 `ctrl_event(ui="vote_end")` 与带 `winner_option_id` 的 `story_vote_update`。
7. 获胜选项的 `next_chapter_id` 为空时结束故事；否则跳转该章节。

#### 4.3.10 `POST /api/danmaku/inject`

请求：

```json
{
  "user": "夜航星",
  "text": "主播这个支持七天无理由吗？",
  "event_type": "chat",
  "priority": "P1",
  "gift_name": null,
  "gift_value": null,
  "product_name": "春季通勤外套"
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `user` | string | 1 到 64 字符 |
| `text` | string | 1 到 500 字符 |
| `event_type` | `"chat" \| "gift" \| "superchat" \| "join" \| "order" \| "like"` | 必填 |
| `priority` | `"P0" \| "P1" \| "P2"` | 可省略；省略时按下方默认优先级映射 |
| `gift_name` | string \| null | 0 到 64 字符 |
| `gift_value` | number \| null | `>= 0` |
| `product_name` | string \| null | 可选、可空；0 到 120 字符；用于 `order` 事件或关联商品的观众消息 |

`priority` 省略时的默认映射：

- `gift` / `superchat` / `order` -> `"P0"`：立即打断当前播报，执行高优先级广播。
- `chat` -> `"P1"`：排入当前句末后的插队队列。
- `join` / `like` -> `"P2"`：进入聚合窗口；高频 `join` / `like` 在 `P2` 窗口内聚合，避免刷屏。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "danmaku_id": "dm_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "priority": "P1",
    "queued": true,
    "dropped": false,
    "drop_reason": null
  }
}
```

队列规则：

- 命中 `config.live_moderator.blocked_users` 或 `blocked_keywords` 的事件直接丢弃，返回 `queued=false`、`dropped=true`、`drop_reason="blocked"`，不进入优先级队列。
- `P0`：立即打断当前播报；`interrupt.reason="danmaku_p0"`；清空音频队列。总队列达到容量上限时，可驱逐一个更低优先级（`P1`/`P2`）的已入队事件后入队；没有可驱逐项时拒绝并返回 `drop_reason="queue_full"`。
- `P1`：排入当前句末后的插队队列。总队列达到容量上限时，仅可驱逐更低优先级的 `P2` 事件；没有可驱逐的 `P2` 时拒绝并返回 `drop_reason="queue_full"`。
- `P2`：按 `2000ms` 窗口聚合；窗口内第一条进入队列，后续事件返回 `queued=false, dropped=true, drop_reason="p2_aggregated"`；聚合缓冲最多 `50` 条，超出后返回 `drop_reason="p2_queue_full"`。若总队列容量阻止入队，则返回 `drop_reason="queue_full"`。
- 总容量导致的拒绝或驱逐统一使用 `drop_reason="queue_full"`，不得静默丢弃；`p2_queue_full` 仅表示 P2 聚合缓冲达到上限。
- 同一平台、同一房间、同一用户、同一文本在 `1000ms` 内重复出现时，第二次及后续事件返回 `queued=false, dropped=true, drop_reason="duplicate"`。
- 入队事件在出队时年龄超过 `8000ms`，标记 `dropped=true, drop_reason="ttl_expired"`，并再次广播同 `id` 的 `danmaku_event`。
- 每次注入都广播 `danmaku_event`；被丢弃的事件也广播，供控制台诊断。

错误：`400 INVALID_ARGUMENT`。

#### 4.3.11 `POST /api/operator/takeover`

请求：

```json
{
  "action": "speak_text",
  "text": "欢迎新进来的家人，左下角关注一下。",
  "emotion": "happy",
  "motion": "wave",
  "ui": "none",
  "interrupt": true
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `action` | `"speak_text" \| "mic_start" \| "mic_stop" \| "release"` | 必填 |
| `text` | string \| null | `speak_text` 必填，1 到 1000 字符；其他动作必须为 `null` 或省略 |
| `emotion` | `Emotion` \| null | 仅 `speak_text` 有效；默认 `"neutral"` |
| `motion` | `Motion` \| null | 仅 `speak_text` 有效；默认 `"talk"` |
| `ui` | `UI` \| null | 仅 `speak_text` 有效；默认 `"none"` |
| `interrupt` | boolean | 仅 `speak_text`/`mic_start` 有效；默认 `true` |

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "operator_takeover": {
      "active": true,
      "action": "speak_text",
      "since_ms": 1765900000000
    },
    "utterance_id": "utt_01J8Z3K4M5N6P7Q8R9S0T1U2V3"
  }
}
```

`utterance_id` 仅 `speak_text` 非空，其他动作为 `null`。

动作语义：

| 动作 | 语义 |
| :--- | :--- |
| `speak_text` | AI 暂停；打断当前播报；用指定情绪/动作/UI 播报文本；播完后接管仍保持，`action` 变为 `none` |
| `mic_start` | AI 暂停；打断当前播报；`action="mic"`；接受 `voice_input_pcm(source="operator_mic")` |
| `mic_stop` | 停止运营麦克风；接管仍保持；`action="none"`；AI 继续暂停 |
| `release` | 退出接管；恢复 AI；`active=false`，`action="none"` |

错误：`400 INVALID_ARGUMENT`、`409 SESSION_NOT_ACTIVE`。

#### 4.3.12 `POST /api/operator/interrupt`

请求：

```json
{
  "reason": "operator_manual",
  "play_filler": true
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `reason` | string | 可省略，默认 `"operator_manual"`；1 到 120 字符 |
| `play_filler` | boolean | 可省略，默认 `true` |

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "interrupted_utterance_id": "utt_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "clear_audio_queue": true
  }
}
```

无活动 utterance 时 `interrupted_utterance_id=null`，HTTP 仍为 `200`。

副作用：广播 `interrupt`；`play_filler=true` 时 `filler_motion="shocked"`，否则 `"listen"`。

#### 4.3.13 `POST /api/danmaku/connect` 与 `DELETE /api/danmaku/connect`

`DanmakuPlatform` 的规范取值为：

```text
"taobao" | "douyin" | "kuaishou" | "wechat_channels" | "jd" | "xiaohongshu" | "pinduoduo" | "bilibili" | "mock"
```

`POST` 请求：

```json
{
  "platform": "bilibili",
  "room_id": "123456",
  "cookie": "SESSDATA=example",
  "bridge_ws_url": null
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `platform` | `DanmakuPlatform` | 必填；取值见本节规范枚举 |
| `room_id` | string | 1 到 64 字符；`mock` 可为 `"mock"` |
| `cookie` | string \| null | 可省略，0 到 8192 字符；不返回、不落盘、不写日志 |
| `bridge_ws_url` | string \| null | 可省略、可空；非空时必须以 `ws://` 或 `wss://` 开头，用于连接 BarrageGrab、douyinLive 等外部 WebSocket 采集器 |

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "connection": {
      "platform": "bilibili",
      "room_id": "123456",
      "connected": true,
      "connected_at_ms": 1765900000000
    }
  }
}
```

规则：

1. 每个平台最多一个活动连接；同一平台已连接时再次 `POST` 返回 `409 DANMAKU_ALREADY_CONNECTED`。
2. 不同平台允许并发连接，多个平台可同时保持活动状态。
3. `bridge_ws_url` 省略或为 `null` 时使用该平台的默认连接器；为外部采集器地址时，通过该 WebSocket 地址接收采集器转发的事件。
4. `mock` 忽略 `cookie`。
5. 连接状态写入 `DanmakuHub._connections`；后续生成的 `state_snapshot` 通过 `danmaku_connected` 反映该状态，`connect` 与 `disconnect` 路由本身不主动广播快照。

`DELETE` 使用查询参数，不使用请求体：

```text
DELETE /api/danmaku/connect?platform=bilibili&room_id=123456
```

`platform` 必须是全部 9 个 `DanmakuPlatform` 规范值之一：`taobao`、`douyin`、`kuaishou`、`wechat_channels`、`jd`、`xiaohongshu`、`pinduoduo`、`bilibili` 或 `mock`。`room_id` 可省略；省略时断开该平台的全部连接。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "platform": "bilibili",
    "room_id": "123456",
    "disconnected": true
  }
}
```

无匹配连接时 `disconnected=false`，HTTP 仍为 `200`。`DELETE` 错误：`400 INVALID_ARGUMENT`；`POST` 错误：`400 INVALID_ARGUMENT`、`409 DANMAKU_ALREADY_CONNECTED`、`502 PLATFORM_CONNECT_FAILED`。

#### 4.3.14 `POST /api/danmaku/webhook/{platform}`

路径参数 `platform` 为 `DanmakuPlatform`：

```text
"taobao" | "douyin" | "kuaishou" | "wechat_channels" | "jd" | "xiaohongshu" | "pinduoduo" | "bilibili" | "mock"
```

Webhook 接入适用于全部电商与直播平台，以抖音外部转发器为例，固定使用：

```text
http://127.0.0.1:8765/api/danmaku/webhook/douyin
```

单条请求：

```json
{
  "user": "夜航星",
  "text": "主播，这件外套适合春天通勤穿吗？",
  "event_type": "chat",
  "priority": "P1",
  "product_name": "春季通勤外套",
  "room_id": "douyin-room-1234567890"
}
```

批量请求：

```json
{
  "events": [
    {
      "user": "夜航星",
      "text": "主播，这件外套适合春天通勤穿吗？",
      "event_type": "chat",
      "priority": "P1",
      "product_name": "春季通勤外套",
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

单条事件字段：

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `user` | string | 1 到 64 字符；兼容别名 `nickname` |
| `text` | string | 1 到 500 字符；兼容别名 `content`、`comment` |
| `event_type` | `"chat" \| "gift" \| "superchat" \| "join" \| "order" \| "like"` | 可省略，默认 `"chat"`；兼容别名 `type` |
| `priority` | `"P0" \| "P1" \| "P2"` \| null | 可省略、可空；省略或为 `null` 时按下方默认优先级映射 |
| `gift_name` | string \| null | 可省略；0 到 64 字符 |
| `gift_value` | number \| null | 可省略；`>= 0` |
| `product_name` | string \| null | 可省略、可空；0 到 120 字符；用于 `order` 事件或关联商品的观众消息 |
| `room_id` | string \| null | 可省略；0 到 64 字符；省略且平台已连接时回填该连接的房间号 |

批量请求字段：

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `events` | array | 每个元素遵循上方单条事件字段；最多 `50` 个，与桥接脚本单次批次上限一致；空数组合法，返回全零计数；超过上限返回 `400 INVALID_ARGUMENT` |

`priority` 省略或为 `null` 时：

- `gift` / `superchat` / `order` -> `"P0"`。
- `chat` -> `"P1"`。
- `join` / `like` -> `"P2"`（高频 `join` / `like` 在 `P2` 窗口内聚合，避免刷屏）。

`order` 与 `like` 示例：

```json
{
  "events": [
    {
      "user": "橘子汽水",
      "text": "已下单冷萃咖啡液",
      "event_type": "order",
      "product_name": "冷萃咖啡液",
      "room_id": "douyin-room-1234567890"
    },
    {
      "user": "夜航星",
      "text": "点赞直播间",
      "event_type": "like",
      "room_id": "douyin-room-1234567890"
    }
  ]
}
```

未知字段返回 `400 INVALID_ARGUMENT`。单条请求直接提交事件对象；批量请求使用 `{"events": [...]}`。两种结构不得混用，未知顶层字段返回 `400 INVALID_ARGUMENT`。

响应 `200`：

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

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `platform` | `DanmakuPlatform` | 回显路径参数 |
| `accepted` | integer | `>= 0`；成功进入队列的事件数 |
| `dropped` | integer | `>= 0`；入库阶段被去重、P2 聚合或 P2 队列满丢弃的事件数 |
| `danmaku_ids` | string[] | `dm_` + ULID；每个输入事件一个 ID，顺序与输入一致，被丢弃事件同样返回 ID |

`accepted + dropped` 必须等于 `danmaku_ids` 长度。事件逐条进入统一弹幕流水线，复用 P0/P1/P2 优先级、`1000ms` 去重、P2 聚合与 `8000ms` TTL 规则；`P0` 事件仍可触发立即打断。TTL 过期发生在出队阶段，会标记并广播 `drop_reason="ttl_expired"`，但不回溯修改本响应计数。全部事件在入库阶段被丢弃时 HTTP 仍为 `200`。

该端点不要求先调用 `POST /api/danmaku/connect`。9 个规范平台均可登记 `external_webhook` 适配器状态；外部转发器或官方中控台桥接脚本可直接向对应平台的固定地址提交事件。

错误：`400 INVALID_ARGUMENT`、`503 SERVICE_UNAVAILABLE`。

#### 4.3.14.1 `GET /api/danmaku/platforms`

请求：无。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "platforms": [
      {
        "platform": "mock",
        "display_name": "Mock 调试",
        "category": "dev",
        "layout": "landscape",
        "compliance_level": "friendly",
        "compliance_note": "仅用于本地调试，不代表任何真实平台规则。",
        "supported_modes": ["native"],
        "streaming_guide": "仅用于本地联调，不得用于真实直播推流。",
        "console_url": null,
        "webhook_url": "http://127.0.0.1:8765/api/danmaku/webhook/mock",
        "connected": false,
        "room_id": null,
        "connection_state": "disconnected",
        "connected_at_ms": null
      }
    ],
    "active_count": 0
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `platforms` | `PlatformMetadata[]` | 全部 9 个 `DanmakuPlatform` 的平台元数据 |
| `platform` | `DanmakuPlatform` | 平台规范枚举值 |
| `display_name` | string | 平台中文名称 |
| `category` | string | 平台类别，例如 `"ecommerce"`、`"live"`、`"dev"` |
| `layout` | `"portrait" \| "landscape"` | 推荐直播画幅 |
| `compliance_level` | `"friendly" \| "moderate" \| "strict" \| "restricted"` | PersonaCast 平台接入元数据中的合规提示等级，不替代平台官方规则 |
| `compliance_note` | string | 平台 AI 主播 / 虚拟直播合规提示 |
| `supported_modes` | string[] | 该平台支持的接入轨道，例如 `"native"`、`"bridge_ws"`、`"webhook"`、`"browser_script"` |
| `streaming_guide` | string | OBS 或平台推流建议 |
| `console_url` | string \| null | 平台官方直播中控台 URL；没有固定地址时为 `null` |
| `webhook_url` | string | 固定回环地址 `http://127.0.0.1:8765/api/danmaku/webhook/{platform}` |
| `connected` | boolean | 当前平台是否已有活动连接 |
| `room_id` | string \| null | 当前活动连接的房间号；未连接时为 `null` |
| `connection_state` | string | 当前平台连接状态 |
| `connected_at_ms` | integer \| null | 当前连接建立时间（Unix 毫秒，UTC）；未连接时为 `null` |
| `active_count` | integer | `>= 0`；当前处于活动连接状态的平台数量 |

错误：`503 SERVICE_UNAVAILABLE`、`500 INTERNAL_ERROR`。

#### 4.3.14.2 `GET /api/danmaku/bridge-script/{platform}`

路径参数：

| 参数 | 类型 | 说明 |
| :--- | :--- | :--- |
| `platform` | `DanmakuPlatform` | 9 个规范平台枚举值之一 |

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "platform": "taobao",
    "display_name": "淘宝直播",
    "filename": "personacast-bridge-taobao.user.js",
    "console_url": null,
    "webhook_url": "http://127.0.0.1:8765/api/danmaku/webhook/taobao",
    "script": "// ==UserScript==\n// @name         PersonaCast Bridge - taobao\n// @namespace    http://127.0.0.1:8765/\n// @match        *://*.taobao.com/*\n// @grant        none\n// ==/UserScript==\n(() => {\n  const webhook_url = 'http://127.0.0.1:8765/api/danmaku/webhook/taobao';\n  window.personaCastBridge = {\n    forward(event) {\n      return fetch(webhook_url, {\n        method: 'POST',\n        headers: { 'Content-Type': 'application/json' },\n        body: JSON.stringify(event)\n      });\n    }\n  };\n})();"
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `platform` | `DanmakuPlatform` | 平台规范枚举值 |
| `display_name` | string | 平台中文名称 |
| `filename` | string | 下载文件名，例如 `personacast-bridge-taobao.user.js` |
| `console_url` | string \| null | 平台官方直播中控台地址，供用户在脚本运行页面打开 |
| `webhook_url` | string | 固定回环地址 `http://127.0.0.1:8765/api/danmaku/webhook/{platform}` |
| `script` | string | 可直接安装到 Tampermonkey 或粘贴到浏览器控制台的 Userscript；监听官方直播中控台的 DOM / 网络弹幕与下单通知，并转发至 `webhook_url` |

错误：`400 INVALID_ARGUMENT`、`503 SERVICE_UNAVAILABLE`、`500 INTERNAL_ERROR`。

#### 4.3.15 `PUT /api/screen/capture-config`

请求：

```json
{
  "enabled": true,
  "fps": 0.5,
  "diff_threshold": 0.08,
  "monitor_index": 0,
  "capture_source": "electron_desktop",
  "max_width": 960
}
```

所有字段必填。范围见 4.2.5。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "screen_capture_config": {
      "enabled": true,
      "fps": 0.5,
      "diff_threshold": 0.08,
      "monitor_index": 0,
      "capture_source": "electron_desktop",
      "max_width": 960
    }
  }
}
```

规则：

1. `capture_source="electron_desktop"` 时，后端等待客户端通过 WebSocket 发送 `screen_frame`。
2. `capture_source="backend_mss"` 时，后端使用本机 `mss` 抓屏；Electron 停止发送 `screen_frame`。
3. `backend_mss` 在 macOS 无屏幕录制权限时返回 `403 SCREEN_PERMISSION_DENIED`。
4. 配置变更后广播 `state_snapshot`。

错误：`400 INVALID_ARGUMENT`、`403 SCREEN_PERMISSION_DENIED`。

#### 4.3.16 `POST /api/assets/upload`

请求：`multipart/form-data`

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `file` | binary | 文件内容 |
| `category` | string | 见下表 |

类别、扩展名与大小上限：

| `category` | 允许扩展名 | 上限 |
| :--- | :--- | :--- |
| `vrm` | `.vrm` | 256 MB |
| `live2d` | `.zip` | 256 MB |
| `real_video` | `.mp4`、`.webm`、`.mov` | 512 MB |
| `real_image` | `.png`、`.jpg`、`.jpeg`、`.webp` | 32 MB |
| `product_image` | `.png`、`.jpg`、`.jpeg`、`.webp` | 32 MB |
| `bgm` | `.mp3`、`.wav`、`.m4a`、`.aac`、`.ogg` | 128 MB |
| `background` | `.png`、`.jpg`、`.jpeg`、`.webp`、`.mp4`、`.webm` | 512 MB |

响应 `201`：

```json
{
  "ok": true,
  "data": {
    "asset_id": "asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "category": "real_video",
    "filename": "idle-loop.mp4",
    "url": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/idle-loop.mp4",
    "size_bytes": 1843200
  }
}
```

存储规则：

1. 原始文件写入 `<data_dir>/assets/<category>/<asset_id>/<sanitized_filename>`。
2. `sanitized_filename` 只保留 basename，移除路径分隔符与控制字符。
3. `live2d` ZIP 解压到同目录，必须包含 `model3.json`；`url` 指向该 `model3.json`。
4. ZIP 解压禁止路径穿越；文件数上限 `500`，解压后总大小不得超过 `256MB`。
5. `filename` 返回原始文件名 basename；`size_bytes` 返回上传文件字节数。
6. 资产索引写入 `<data_dir>/assets/index.json`，字段与响应一致，另含 `stored_path` 与 `created_at_ms`。

资产消费关系：

| `category` | 消费方 |
| :--- | :--- |
| `vrm` | `PUT /api/avatar` 的 `asset_id` |
| `live2d` | `PUT /api/avatar` 的 `asset_id`，`url` 指向 `model3.json` |
| `real_video` | `PUT /api/avatar` 的 `video_states` 或 `asset_id` |
| `real_image` | `PUT /api/avatar` 的 `asset_id`，用于单图 2.5D |
| `product_image` | 商品 `image_url` |
| `bgm` | 故事章节 `bgm_url` |
| `background` | OBS 底层图片/视频源；舞台保持透明，PersonaCast 不合成背景 |

错误：

- `400 INVALID_ARGUMENT`：缺少字段、ZIP 结构非法、文件名非法
- `413 PAYLOAD_TOO_LARGE`
- `415 UNSUPPORTED_MEDIA_TYPE`

---

### 4.4 V2.0 增强端点

以下端点属于 V2.0 功能基线，路径、字段与错误语义不得另设别名。

| Method | Path | 用途 |
| :--- | :--- | :--- |
| `POST` | `/api/config/test` | 测试 LLM 与 TTS 链路，支持未保存草稿覆盖 |
| `GET` | `/api/compliance/audit` | 读取合规命中与延迟指标 |
| `POST` | `/api/templates/seed` | 幂等写入商品与故事模板 |
| `GET` | `/api/viewers` | 读取观看者记忆列表 |
| `DELETE` | `/api/viewers/{user}` | 删除单个观看者记忆 |

#### 4.4.1 `POST /api/config/test`

请求：

```json
{
  "target": "all",
  "sample_text": "你好，我是 PersonaCast，语音和模型链路已经就绪啦！",
  "llm": {
    "base_url": "https://api.deepseek.com",
    "model": "deepseek-chat",
    "api_key": "****a1b2",
    "temperature": 0.7,
    "max_tokens": 1024,
    "timeout_sec": 30
  },
  "tts": {
    "app_id": "1234567890",
    "access_token": "****c3d4",
    "resource_id": "seed-tts-2.0",
    "voice_type": "zh_female_shuangkuaisisi_uranus_bigtts",
    "cluster": "",
    "speed_ratio": 1.0,
    "loudness_ratio": 1.0
  }
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `target` | `"llm" \| "tts" \| "all"` | 可省略，默认 `"all"` |
| `sample_text` | string | 可省略；1 到 500 字符；默认见上方示例 |
| `llm` | object \| null | 可选草稿覆盖；对象字段为 `base_url`、`model`、`api_key`、`temperature`、`max_tokens`、`timeout_sec`，约束同 4.2.7；仅本次测试生效 |
| `tts` | object \| null | 可选草稿覆盖；对象字段为 `app_id`、`access_token`、`resource_id`、`voice_type`、`cluster`、`sample_rate`、`speed_ratio`、`loudness_ratio`，约束同 4.2.7；`cluster` 可为空字符串，`sample_rate` 仅允许 `24000`；仅本次测试生效 |

V9.0 草稿测试规则：

1. 测试以已保存配置为基线，`llm` 与 `tts` 草稿对象按字段覆盖本次测试参数。草稿字段省略或为 `null` 时沿用已保存值；提供的非密钥字段覆盖本次测试值。草稿对象仅允许上表列出的字段，未知字段返回 `400 INVALID_ARGUMENT`。
2. 草稿覆盖仅作用于本次请求，不写入 `config.json`，不调用 `PUT /api/config`，不改变运行时配置与 GET 配置的脱敏回显。
3. 密钥字段回退：`llm.api_key` 省略、为 `null` 或包含 `****` 时，仅当本次生效的 `llm.base_url` 与已保存的 `config.llm.base_url` 同源（协议、主机与端口完全一致，省略端口按协议默认端口归一化）才复用已保存密钥，跨源时视为空字符串，绝不复用；`tts.access_token` 省略、为 `null` 或包含 `****` 时，在 `app_id` 未改动或与已保存 `config.tts.app_id` 一致时回退已保存 token，`app_id` 被改为不同值时视为空字符串。显式提供非掩码密钥时直接使用；显式空字符串表示本次不提供密钥，不回退。
4. OpenAI-compatible 地址按 4.3.3.1 规范化并执行 `/v1` 自动回退：去除尾部 `/` 与误填的 `/chat/completions` 或 `/models` 后缀；站点根路径省略 `/v1` 且首次请求返回 HTTP `404`/`405` 或 HTML 页面时，自动追加 `/v1` 重试一次。回退仅作用于本次测试，不改写已保存配置。
5. `target="llm"` 时仅测试 LLM，`target="tts"` 时仅测试 TTS，`target="all"` 时两项都测试；未选中的分支不执行。每项测试超时上限 `12000ms`；LLM 探测将 `max_tokens` 限制为 `64`；TTS 使用 `neutral` 情绪并请求 `24kHz` 单声道 signed 16-bit LE PCM。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "llm": {
      "tested": true,
      "ok": true,
      "ttft_ms": 380,
      "preview": "语音和模型链路已经就绪。",
      "error": null
    },
    "tts": {
      "tested": true,
      "ok": true,
      "ttfb_ms": 260,
      "sample_pcm_b64": "AAAAAAAAAAAAAAAA",
      "sample_rate": 24000,
      "duration_ms": 1180,
      "error": null
    }
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `llm.tested` | boolean | 本次是否执行 LLM 测试 |
| `llm.ok` | boolean | LLM 是否通过 |
| `llm.ttft_ms` | integer \| null | 首 token 延迟，`>= 0` |
| `llm.preview` | string \| null | 最多 2000 字符的响应预览 |
| `llm.error` | string \| null | 最多 200 字符的脱敏失败说明 |
| `tts.tested` | boolean | 本次是否执行 TTS 测试 |
| `tts.ok` | boolean | TTS 是否通过 |
| `tts.ttfb_ms` | integer \| null | 首个 PCM 块延迟，`>= 0` |
| `tts.sample_pcm_b64` | string \| null | 标准 Base64 编码的 PCM 样本 |
| `tts.sample_rate` | integer | 固定 `24000` |
| `tts.duration_ms` | integer \| null | 样本时长，`>= 0` |
| `tts.error` | string \| null | 最多 200 字符的脱敏失败说明 |

未执行的分支返回 `tested=false`、`ok=false`，其余结果字段为 `null`；TTS 的 `sample_rate` 仍为 `24000`。草稿合并后缺少该链路必需的字段或密钥（本机回环 LLM 除外）时，对应分支返回 `tested=true`、`ok=false` 与脱敏中文提示，HTTP 仍为 `200`。上游鉴权、超时或连接失败同样属于测试结果，返回 HTTP `200` 且在对应分支设置 `ok=false`，不得把密钥或上游原始错误写入 `error`。连接测试返回脱敏中文诊断，可区分无效密钥（`401`）、模型不存在（`404`）、速率限制（`429`）、本机服务拒绝连接与超时，且不得暴露原始密钥或堆栈。成功测试会刷新合规审计中的最近 LLM/TTS 延迟指标。

错误：`400 INVALID_ARGUMENT`、`503 SERVICE_UNAVAILABLE`、`500 INTERNAL_ERROR`。

#### 4.4.2 `GET /api/compliance/audit`

请求：无参数。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "enabled": true,
    "total_records": 1,
    "records": [
      {
        "ts_ms": 1765900000000,
        "original_masked": "这是***产品，***有效。",
        "replaced": "这是***产品，***有效。",
        "matched_count": 2
      }
    ],
    "metrics": {
      "last_llm_ttft_ms": 380,
      "last_tts_ttfb_ms": 260,
      "viewer_count": 12
    }
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `enabled` | boolean | 当前合规过滤是否开启 |
| `total_records` | integer | 当前内存审计记录数，`>= 0` |
| `records` | `ComplianceAuditRecord[]` | 按时间倒序返回，最新记录在前 |
| `records[].ts_ms` | integer | 命中时间，Unix 毫秒 |
| `records[].original_masked` | string | 命中片段已替换为 `***`，未命中文本保留 |
| `records[].replaced` | string | 实际进入字幕与 TTS 的过滤结果 |
| `records[].matched_count` | integer | 本轮替换次数，`>= 0` |
| `metrics.last_llm_ttft_ms` | integer \| null | 最近一次 LLM 首 token 延迟 |
| `metrics.last_tts_ttfb_ms` | integer \| null | 最近一次 TTS 首包延迟 |
| `metrics.viewer_count` | integer | 当前观看者记忆条数，`>= 0` |

审计仅保存在进程内，容量上限 `256`，不写入日志和磁盘。未命中合规词或过滤关闭时不新增记录。错误：`503 SERVICE_UNAVAILABLE`、`500 INTERNAL_ERROR`。

#### 4.4.3 `POST /api/templates/seed`

请求：

```json
{
  "kind": "all"
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `kind` | `"ecommerce" \| "story" \| "all"` | 可省略，默认 `"all"` |

`kind` 语义：

| 值 | 行为 |
| :--- | :--- |
| `ecommerce` | 创建缺失的内置商品模板，不处理故事 |
| `story` | 创建缺失的内置故事模板，不处理商品 |
| `all` | 同时处理商品与故事模板 |

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "products_added": 0,
    "stories_added": 0,
    "products": [],
    "stories": []
  }
}
```

上方示例表示一次幂等重放且请求范围内没有对应模板；首次执行 `kind="all"` 时应返回新增数量，并在 `products`、`stories` 中返回完整的规范对象。

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `products_added` | integer | 本次新增商品数，`>= 0` |
| `stories_added` | integer | 本次新增故事数，`>= 0` |
| `products` | `Product[]` | 请求范围内全部内置商品模板，包含本次新增与已存在项 |
| `stories` | `Story[]` | 请求范围内全部内置故事模板，包含本次新增与已存在项 |

种子操作按商品 `name` 与故事 `title` 精确匹配，已有同名实体不覆盖、不重复创建；请求范围内无对应类型时返回空数组。并发调用必须串行执行。创建内容仍经过正常商品、故事校验与持久化流程。错误：`400 INVALID_ARGUMENT`、`503 SERVICE_UNAVAILABLE`、`500 INTERNAL_ERROR`。

#### 4.4.4 `GET /api/viewers` 与 `DELETE /api/viewers/{user}`

##### `GET /api/viewers`

查询参数：

| 参数 | 类型 | 约束 |
| :--- | :--- | :--- |
| `limit` | integer | 可省略，默认 `50`；范围 `1` 到 `500` |

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "viewers": [
      {
        "user": "夜航星",
        "platform": "bilibili",
        "interactions": 18,
        "gift_count": 3,
        "total_gift_value": 88.0,
        "recent_messages": [
          "主播这个支持七天无理由吗？"
        ],
        "tags": ["老粉", "送礼大佬", "关注商品"],
        "first_seen_ms": 1765810000000,
        "last_seen_ms": 1765899999000
      }
    ],
    "total": 1
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `viewers` | `ViewerProfile[]` | 按 `last_seen_ms DESC` 返回，最多 `limit` 条 |
| `viewers[].user` | string | 1 到 128 字符 |
| `viewers[].platform` | string | 1 到 32 字符 |
| `viewers[].interactions` | integer | 累计互动次数，`>= 0` |
| `viewers[].gift_count` | integer | 累计礼物事件次数，`>= 0` |
| `viewers[].total_gift_value` | number | 累计礼物价值，`>= 0` |
| `viewers[].recent_messages` | string[] | 最近消息，最多 `5` 条，每条最多 `500` 字符 |
| `viewers[].tags` | string[] | 推断标签，最多 `16` 项，每项 1 到 64 字符 |
| `viewers[].first_seen_ms` | integer | 首次出现时间，Unix 毫秒 |
| `viewers[].last_seen_ms` | integer | 最近互动时间，Unix 毫秒 |
| `total` | integer | 当前全部观看者数量，不受 `limit` 影响 |

观看者记忆仅保存在本地，最多 `500` 条。错误：`400 INVALID_ARGUMENT`、`503 SERVICE_UNAVAILABLE`、`500 INTERNAL_ERROR`。

##### `DELETE /api/viewers/{user}`

路径参数 `user` 为 URL 编码后的观看者标识，长度 `1` 到 `128`。该操作删除指定观看者的本地记忆记录，不删除其消息、礼物或直播间其他数据。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "user": "夜航星",
    "deleted": true
  }
}
```

记录不存在时仍返回 `200`，`deleted=false`，保证幂等。错误：`400 INVALID_ARGUMENT`、`503 SERVICE_UNAVAILABLE`、`500 INTERNAL_ERROR`。

### 4.5 V11.0 一键选软件开播中心端点

V11.0 通过 4 个规范端点完成本地直播软件检测、开播准备、OBS 实时接通与 OBS 场景导出。`app_id` 只允许 `douyin_companion`、`obs_studio`、`kuaishou_companion`、`wechat_channels`、`taobao_live`、`bilibili_livehime` 六个固定值，不提供别名。除 4.5.3 的文件下载外，响应均使用统一信封；请求体未知字段与非法枚举返回 `400 INVALID_ARGUMENT`。

#### 4.5.1 `GET /api/system/broadcast-apps`

请求：无查询参数、无请求体；传入未知查询参数时返回 `400 INVALID_ARGUMENT`。

端点即时扫描本机安装的 6 个允许列表直播软件与系统音频设备。macOS 以设备名包含 `BlackHole` 识别虚拟音频设备，Windows 以设备名包含 `VB-Cable` 识别；扫描只读取本机应用与设备元数据，不访问网络。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "apps": [
      {
        "app_id": "douyin_companion",
        "name": "抖音直播伴侣",
        "installed": false,
        "recommended_layout": "portrait",
        "recommended_mode": "ECOMMERCE",
        "capture_method": "window_capture",
        "executable_path": null
      },
      {
        "app_id": "obs_studio",
        "name": "OBS Studio",
        "installed": true,
        "recommended_layout": "landscape",
        "recommended_mode": "GAMING",
        "capture_method": "browser_source",
        "executable_path": "/Applications/OBS.app/Contents/MacOS/OBS"
      },
      {
        "app_id": "kuaishou_companion",
        "name": "快手直播伴侣",
        "installed": false,
        "recommended_layout": "portrait",
        "recommended_mode": "ECOMMERCE",
        "capture_method": "window_capture",
        "executable_path": null
      },
      {
        "app_id": "wechat_channels",
        "name": "微信视频号助手",
        "installed": false,
        "recommended_layout": "portrait",
        "recommended_mode": "ECOMMERCE",
        "capture_method": "window_capture",
        "executable_path": null
      },
      {
        "app_id": "taobao_live",
        "name": "淘宝直播",
        "installed": false,
        "recommended_layout": "portrait",
        "recommended_mode": "ECOMMERCE",
        "capture_method": "window_capture",
        "executable_path": null
      },
      {
        "app_id": "bilibili_livehime",
        "name": "哔哩哔哩直播姬",
        "installed": false,
        "recommended_layout": "landscape",
        "recommended_mode": "GAMING",
        "capture_method": "window_capture",
        "executable_path": null
      }
    ],
    "virtual_audio_detected": true,
    "virtual_audio_device": "BlackHole 2ch",
    "recommended_audio_tip": "在所选直播软件中添加音频采集并选择 BlackHole 2ch；未检测到虚拟声卡时，请先安装 BlackHole。"
  }
}
```

| 字段 | 类型 | 约束与说明 |
| :--- | :--- | :--- |
| `apps` | `BroadcastAppInfo[]` | 固定返回 6 项，顺序与 4.5.1 的 `app_id` 顺序一致 |
| `virtual_audio_detected` | boolean | 是否检测到当前系统的受支持虚拟音频设备 |
| `virtual_audio_device` | string \| null | 检测到的设备显示名；未检测到时为 `null` |
| `recommended_audio_tip` | string | 1 到 500 字符，始终非空；说明音频路由方式或缺失虚拟声卡的安装提示 |

`BroadcastAppInfo`：

| 字段 | 类型 | 约束与说明 |
| :--- | :--- | :--- |
| `app_id` | string | 六项封闭枚举之一 |
| `name` | string | 固定显示名：`抖音直播伴侣`、`OBS Studio`、`快手直播伴侣`、`微信视频号助手`、`淘宝直播`、`哔哩哔哩直播姬` |
| `installed` | boolean | 当前系统是否检测到该允许列表应用 |
| `recommended_layout` | `"landscape" \| "portrait"` | 该应用的开播默认画幅 |
| `recommended_mode` | `"ECOMMERCE" \| "GAMING" \| "STORY" \| "VOICE_CHAT"` | 该应用的开播默认导演模式 |
| `capture_method` | `"browser_source" \| "window_capture"` | `browser_source` 仅用于 OBS Studio；其余应用使用专用 `PersonaCast 直播舞台` 窗口采集 |
| `executable_path` | string \| null | 已安装时为规范化后的本机绝对可执行路径；未安装时为 `null`。该值仅供展示与受控启动内部校验，不接受客户端回传作为启动目标 |

规范推荐值与采集方式：

| `app_id` | `recommended_layout` | `recommended_mode` | `capture_method` |
| :--- | :--- | :--- | :--- |
| `douyin_companion` | `portrait` | `ECOMMERCE` | `window_capture` |
| `obs_studio` | `landscape` | `GAMING` | `browser_source` |
| `kuaishou_companion` | `portrait` | `ECOMMERCE` | `window_capture` |
| `wechat_channels` | `portrait` | `ECOMMERCE` | `window_capture` |
| `taobao_live` | `portrait` | `ECOMMERCE` | `window_capture` |
| `bilibili_livehime` | `landscape` | `GAMING` | `window_capture` |

未安装任何允许列表应用或虚拟音频设备属于正常扫描结果，仍返回 `200`。错误：`400 INVALID_ARGUMENT`、`503 SERVICE_UNAVAILABLE`、`500 INTERNAL_ERROR`。

#### 4.5.2 `POST /api/system/broadcast-apps/prepare`

请求：

```json
{
  "app_id": "obs_studio",
  "layout": "portrait",
  "mode": "ECOMMERCE",
  "start_session": true,
  "launch_app": true
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `app_id` | string | 必填；仅允许 4.5.1 的 6 个规范值 |
| `layout` | `"landscape" \| "portrait"` | 可省略；省略时使用该应用的 `recommended_layout` |
| `mode` | `"ECOMMERCE" \| "GAMING" \| "STORY" \| "VOICE_CHAT"` | 可省略；省略时使用该应用的 `recommended_mode` |
| `start_session` | boolean | 可省略，当前默认 `true` |
| `launch_app` | boolean | 可省略，当前默认 `true` |

字段不可为 `null`；未知字段、缺失必填字段、非法枚举或非布尔开关均返回 `400 INVALID_ARGUMENT`。

准备行为：

1. 重新扫描本机应用并解析请求。布局以请求值为准，省略时使用所选应用的推荐布局；模式的推荐切换规则见第 3 项。
2. 通过既有 `ConfigStore` 更新 PersonaCast 的 `config.json` 中 OBS 画布宽度、高度与透明设置。此操作只更新 PersonaCast 配置，不写入 OBS profile 或 Scene Collection，也不调用 OBS WebSocket。
3. 显式提供 `mode` 时切换到该模式；未提供且没有活动会话时，切换到应用推荐模式。请求 `start_session=true` 且当前没有活动会话时启动会话；会话已活动时不重复启动。`BroadcastPrepareRequest` 当前默认 `start_session=true`、`launch_app=true`。
4. `launch_app=true` 时按本机允许列表路径尝试启动所选应用，不接受请求传入的路径、命令或脚本，不经过 shell。当前实现通过 `Popen` 发起启动，不检测或聚焦既有进程。未安装、系统不支持自动启动或启动失败时仍返回 `200`，用 `app_launched=false` 与非空 `launch_note` 报告，已完成的 PersonaCast 配置、模式和会话不会回滚。
5. OBS 实际场景与浏览器源由 4.5.4 的接通端点管理。`prepare` 不等待 OBS WebSocket 就绪。成功响应后，控制台调用 `openStageWindow(options?)` 并将舞台地址复制到剪贴板；Sidecar 不创建 Electron 窗口或操作剪贴板。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "app": {
      "app_id": "obs_studio",
      "name": "OBS Studio",
      "installed": true,
      "recommended_layout": "landscape",
      "recommended_mode": "GAMING",
      "capture_method": "browser_source",
      "executable_path": "/Applications/OBS.app/Contents/MacOS/OBS"
    },
    "layout": "portrait",
    "stage_url": "http://127.0.0.1:8765/stage?layout=portrait&transparent=1&ai_badge=1",
    "session_started": true,
    "session_active": true,
    "app_launched": true,
    "launch_note": "已自动拉起 OBS Studio",
    "audio_tip": "在 OBS Studio 的音频采集设备中选择 BlackHole 2ch。",
    "first_time_steps": [
      "OBS WebSocket 连接成功后会自动配置 PersonaCast 场景与浏览器源。",
      "请自行将 OBS 全局视频画布设为 1080×1920。WebSocket 设置的浏览器源分辨率不会修改 OBS 全局画布，否则竖屏画面可能裁切。",
      "舞台地址填写 http://127.0.0.1:8765/stage?layout=portrait&transparent=1&ai_badge=1。OBS WebSocket 接通后，在预览中确认舞台画面正常。",
      "音频采集建议：在 OBS Studio 的音频采集设备中选择 BlackHole 2ch。"
    ]
  }
}
```

| 字段 | 类型 | 约束与说明 |
| :--- | :--- | :--- |
| `app` | `BroadcastAppInfo` | 本次准备所解析应用的最新扫描结果 |
| `layout` | `"landscape" \| "portrait"` | 本次实际应用的画幅 |
| `stage_url` | string | 与画幅匹配的规范 OBS 透明舞台地址 |
| `session_started` | boolean | 仅当本次调用将会话从 `IDLE` 启动时为 `true` |
| `session_active` | boolean | 响应发出时的会话活动状态 |
| `app_launched` | boolean | 仅当本次调用成功发起允许列表应用启动命令时为 `true`；未请求、未安装、系统不支持或启动失败时为 `false` |
| `launch_note` | string | 1 到 500 字符，始终非空；说明启动命令发起、未安装、系统不支持或失败结果 |
| `audio_tip` | string | 1 到 500 字符，始终非空；基于本次虚拟音频检测结果给出路由或安装提示 |
| `first_time_steps` | string[] | 1 到 8 项有序步骤，每项 1 到 240 字符；不含密钥或本机用户信息 |

`start_session=true` 且启动所需配置不完整时返回 `409 CONFIG_INCOMPLETE`。由于当前准备顺序先更新 PersonaCast 的 OBS 画布配置、再处理模式与会话，发生后续失败时已完成的前置修改不会回滚。错误：`400 INVALID_ARGUMENT`、`409 CONFIG_INCOMPLETE`、`409 SESSION_ALREADY_ACTIVE`、`503 SERVICE_UNAVAILABLE`、`500 INTERNAL_ERROR`。

#### 4.5.3 `GET /api/system/broadcast-apps/obs-scene`

查询参数：

| 参数 | 类型 | 约束 |
| :--- | :--- | :--- |
| `layout` | `"landscape" \| "portrait"` | 可省略，默认 `landscape`；其他值或重复参数返回 `400 INVALID_ARGUMENT` |

成功响应直接返回可下载的 OBS Studio Scene Collection JSON 文件，不使用统一信封；这是文件下载端点的明确例外。响应头固定包含：

```text
Content-Type: application/json
Content-Disposition: attachment; filename="PersonaCast-OBS-Scene.json"
```

Scene Collection 名称为 `PersonaCast`，其中的专用场景为 `PersonaCast 直播间`，浏览器源名称为 `PersonaCast 直播舞台`。浏览器源预配置如下：

| `layout` | 浏览器源 `url` | `width` | `height` | `fps` | 透明 CSS |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `landscape` | `http://127.0.0.1:8765/stage?transparent=1&ai_badge=1` | `1920` | `1080` | `60` | `body { background-color: rgba(0, 0, 0, 0); margin: 0px auto; overflow: hidden; }` |
| `portrait` | `http://127.0.0.1:8765/stage?layout=portrait&transparent=1&ai_badge=1` | `1080` | `1920` | `60` | `body { background-color: rgba(0, 0, 0, 0); margin: 0px auto; overflow: hidden; }` |

导出文件不包含凭据、本机用户路径或运行时会话状态；端点不要求 OBS Studio 已安装，不修改 OBS 配置或会话状态。错误响应恢复统一信封：`400 INVALID_ARGUMENT`、`503 SERVICE_UNAVAILABLE`、`500 INTERNAL_ERROR`。

#### 4.5.4 `POST /api/system/broadcast-apps/obs/connect`

此端点通过本机 OBS Studio 内置的 obs-websocket v5 确保 PersonaCast 场景与浏览器源存在、配置正确，并将 PersonaCast 场景切换为当前 Program 场景。前置条件为 OBS Studio 28+ 已启动，并在 `Tools → WebSocket Server Settings` 中启用 WebSocket Server。

请求体：

```json
{
  "layout": "landscape",
  "port": 4455,
  "password": ""
}
```

| 字段 | 类型 | 约束与说明 |
| :--- | :--- | :--- |
| `layout` | `"landscape" \| "portrait"` | 必填；决定舞台地址与浏览器源画幅 |
| `port` | integer | 可省略，默认 `4455`；范围 `1` 到 `65535` |
| `password` | string \| null | 可省略或为 `null`；最多 `256` 字符。空字符串只适用于 OBS 已关闭认证的情况 |

请求禁止未知字段。客户端不能传入 OBS host 或 URL，服务端仅连接 `127.0.0.1:<port>`。密码只在本次连接请求期间留在进程内存中，不写入 PersonaCast 配置，不记录到日志，也不出现在响应中。OBS Hello 提供认证参数时，空密码返回 `OBS_AUTH_FAILED`；非空密码按 v5 规则计算 `secret = base64(sha256(password + salt))` 与 `authentication = base64(sha256(secret + challenge))`，随后发送 Identify。Identify 阶段只有 WebSocket close code `4008` 映射为 `OBS_AUTH_FAILED`；`rcvd` 或 close code 缺失，以及其他 close code 均映射为 `OBS_CONNECT_FAILED`。错误响应不返回 challenge、服务端 payload 或密码。控制台只在组件内存中保留密码供失败重试，接通成功后清空，不写入 `localStorage`。

接通行为：

1. 以有限的 WebSocket open timeout 连接 `127.0.0.1:<port>`，显式绕过代理。连接被拒绝时只为 OBS 启动就绪作有限等待，累计不超过 `8s`；其他连接或握手错误不重试。拒绝非 v5 握手。
2. 查询 `GetSceneList`。不存在 `PersonaCast 直播间` 时调用 `CreateScene`；已存在时复用。
3. 查询 `GetInputList`。复用名为 `PersonaCast 直播舞台` 的 `browser_source`，按本契约更新舞台 URL、浏览器源分辨率、`60fps`、透明 CSS 与 OBS 音频路由；不存在时在专用场景中创建。相同名称但输入类型不是 `browser_source` 时返回名称冲突。浏览器源分辨率不会修改 OBS 全局视频画布。`portrait` 布局使用 `1080×1920`，用户必须自行把 OBS 全局画布设置为匹配尺寸，否则画面可能裁切；端点不调用 `SetVideoSettings`，以免修改用户其他场景依赖的全局设置。
4. 查询 `GetSceneItemList`。浏览器源尚未加入专用场景时创建场景项；已存在时不重复创建。若已有场景项的 `sceneItemEnabled` 为 `false`，先校验 `sceneItemId` 为整数，再调用 `SetSceneItemEnabled` 将其设为启用；缺少或非法的 `sceneItemId` 返回 `OBS_CONNECT_FAILED`。最后调用 `SetCurrentProgramScene` 将 `PersonaCast 直播间` 设为当前 Program 场景。

成功响应 `200`：

```json
{
  "ok": true,
  "data": {
    "layout": "landscape",
    "stage_url": "http://127.0.0.1:8765/stage?transparent=1&ai_badge=1",
    "scene_name": "PersonaCast 直播间",
    "source_name": "PersonaCast 直播舞台",
    "program_scene_selected": true
  }
}
```

| 字段 | 类型 | 约束与说明 |
| :--- | :--- | :--- |
| `layout` | `StageLayout` | 本次配置的画幅 |
| `stage_url` | string | 与画幅匹配的透明舞台地址 |
| `scene_name` | string | 固定为 `PersonaCast 直播间` |
| `source_name` | string | 固定为 `PersonaCast 直播舞台` |
| `program_scene_selected` | boolean | 仅在 OBS 成功确认 Program 场景切换后为 `true` |

错误响应使用统一信封：`400 INVALID_ARGUMENT` 表示请求字段、端口或密码长度无效；`409 OBS_SCENE_CONFLICT` 表示 OBS 中发生 PersonaCast 场景或来源名称冲突，其中 `CreateScene` 与 `CreateInput` 仅在 OBS request status code 为 `701`（`ResourceAlreadyExists`）时映射为该错误；其他请求失败映射为 `OBS_CONNECT_FAILED`。`502 OBS_AUTH_FAILED` 仅表示 Identify 阶段收到 close code `4008`；`502 OBS_CONNECT_FAILED` 表示连接、v5 握手或其他请求失败。

控制台在 `prepare` 成功后调用此端点。连接成功后，OBS 引导以接通成功提示替换手动导入 Scene Collection 或添加 Browser Source 的步骤，同时保留音频路由提示与画布设置提示。连接失败时保留已完成的 PersonaCast 会话与舞台准备结果，提示 OBS WebSocket 的人工检查步骤，并保留 `4.5.3` 的 Scene Collection 导出入口。抖音、快手、微信视频号、淘宝与直播姬等 companion 在没有可用官方控制接口时，仍需按各自指引手动添加舞台或窗口采集。

### 4.6 V12.0 才艺库与实演端点

本节端点均返回统一响应信封。所有 `TalentClip` 写操作经 `TalentsStore` 原子持久化；`preview-clip` 与运行时表演状态不写入 `talents.json`。

#### 4.6.1 `GET /api/talents`

请求：无。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "talents": [
      {
        "id": "tal_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
        "name": "元气开场舞",
        "category": "dance",
        "video_url": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/dance.mp4",
        "bgm_url": "",
        "duration_sec": 18.5,
        "trigger_keywords": ["跳舞", "来支舞"],
        "trigger_on_gift": false,
        "min_gift_value": 0,
        "enabled": true,
        "created_at_ms": 1765900000000,
        "updated_at_ms": 1765900000000
      }
    ]
  }
}
```

列表保持 `talents.json` 的写入顺序，不按时间或优先级重排。未保存任何才艺时返回 `talents: []`。

#### 4.6.2 `POST /api/talents`

请求体为 `TalentCreateRequest`，字段与 4.2.8 相同但不含 `id`、`created_at_ms` 与 `updated_at_ms`。`name` 与 `category` 必填；其余字段可省略并使用 4.2.8 的默认值。`video_url` 与 `livetalking_audiotype` 均可省略，默认分别为 `""` 与 `null`，但两者至少提供一项：`video_url` 去除首尾空白后为空且 `livetalking_audiotype=null` 时返回 `400 INVALID_ARGUMENT`。`livetalking_audiotype` 非空时必须是 `0` 到 `99` 的整数。

响应 `201`：`{"ok": true, "data": {"talent": <TalentClip>}}`。服务端生成 `tal_` + ULID 与两个时间戳，保存后返回完整对象。

#### 4.6.3 `PUT /api/talents/{talent_id}`

请求体为 `TalentUpdateRequest`，与 `TalentCreateRequest` 字段相同但全部可省略。服务端只合并请求中实际提供的字段，省略字段保持原值；`duration_sec=null` 清除显式时长，`bgm_url=""` 清除独立 BGM，`livetalking_audiotype=null` 清除 LiveTalking 动作绑定。合并结果仍须满足 `video_url` 与 `livetalking_audiotype` 至少提供一项：`video_url=""` 仅在保留非空 `livetalking_audiotype` 时有效，`livetalking_audiotype=null` 仅在保留非空 `video_url` 时有效，否则返回 `400 INVALID_ARGUMENT`。路径中的 `talent_id` 为准，不能出现在请求体中。

响应 `200`：`{"ok": true, "data": {"talent": <TalentClip>}}`。更新只影响后续表演；已经开始的片段继续使用启动时的快照，直到自然结束、被停止或被新片段替换。

错误：`400 INVALID_ARGUMENT`、`404 NOT_FOUND`。

#### 4.6.4 `DELETE /api/talents/{talent_id}`

端点从 `TalentsStore` 删除对应对象并返回删除 ID。已广播的活动片段是运行时快照，不因库记录删除而自动变化；需要停止时调用 `POST /api/talents/stop`、切换片段或结束会话。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "deleted_id": "tal_01J8Z3K4M5N6P7Q8R9S0T1U2V3"
  }
}
```

错误：`404 NOT_FOUND`。

#### 4.6.5 `POST /api/talents/{talent_id}/perform`

请求：无。表演参数完全取自已保存的 `TalentClip`。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "clip": {
      "clip_id": "tal_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
      "active": true,
      "title": "元气开场舞",
      "category": "dance",
      "video_url": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/dance.mp4",
      "bgm_url": "",
      "loop": false,
      "duration_sec": 18.5
    }
  }
}
```

`clip_id` 等于 Talent ID；`loop` 仅在 `category` 为 `"idle"` 或 `"talk"` 时为 `true`，其他类别为 `false`。手动 `perform` 直接广播新的活动片段并替换当前片段。

错误：`404 NOT_FOUND`。

#### 4.6.6 `POST /api/talents/preview-clip`

请求体：

```json
{
  "title": "预览：元气开场舞",
  "category": "dance",
  "video_url": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/dance.mp4",
  "bgm_url": "http://127.0.0.1:8765/media/bgm/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/dance.mp3",
  "loop": false,
  "duration_sec": null
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `video_url` | string | 实际请求必填；只允许本地 `/media`、`/demo` URL 或 `https://` URL |
| `bgm_url` | string | 可省略，默认 `""`；非空时使用与视频一致的 URL 规则 |
| `title` | string | 可省略，默认 `""`；为空时服务端使用 `"舞台片段预览"`；最长 80 字符 |
| `category` | `TalentCategory` | 可省略，默认 `"showcase"` |
| `loop` | boolean | 可省略，默认 `false` |
| `duration_sec` | number \| null | 可省略，默认 `null`；非空时为 `1` 到 `180` 秒 |

响应 `200`：`{"ok": true, "data": {"clip": <StageClipPayload>}}`，其中 `active=true`、`clip_id=null`。该端点用于舞台预演，不创建或修改 Talent、不占用 Talent 冷却、不写入 `talents.json`；它替换当前活动片段。

#### 4.6.7 `POST /api/talents/stop`

请求：无。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "clip": {
      "clip_id": null,
      "active": false,
      "title": "",
      "category": null,
      "video_url": null,
      "bgm_url": "",
      "loop": false,
      "duration_sec": null
    }
  }
}
```

服务端广播该 `stage_clip.active=false`，舞台停止视频与 BGM、执行 `250ms` 交叉淡出并恢复形象画面。重复调用返回相同结果，端点幂等。

### 4.7 V13.0/V14.0 外接 GPU 实时引擎与本机弹幕统计端点

本节端点均返回统一 REST 响应信封。`live-engine` 请求中的草稿覆盖只影响当前请求，不写入 `config.json`；Sidecar 负责代理外接 GPU 引擎请求，浏览器不直接访问 GPU Worker。

#### 4.7.1 `POST /api/live-engine/probe`

探测外接 GPU 实时引擎的连通性。请求体可省略、可为 `{}`，也可携带一个可选草稿覆盖：

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `base_url` | string \| null | 可选的本次探测覆盖值，最多 500 字符；省略、为 `null` 或去除首尾空白后为空时，使用已保存的 `config.live_engine.base_url`；该值也为空字符串时回退 `"http://127.0.0.1:8010"` |

请求示例：

```json
{
  "base_url": "http://127.0.0.1:8010"
}
```

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "reachable": true,
    "base_url": "http://127.0.0.1:8010",
    "latency_ms": 42,
    "message": "LiveTalking 服务连接正常"
  }
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `reachable` | boolean | 外接引擎是否可达；收到 `2xx`/`3xx` 响应，或收到 `400`/`401`/`403`/`429` 的拒绝响应时为 `true` |
| `base_url` | string | 本次实际使用的引擎地址；有效地址会去除尾部 `/`，地址无效时回显原始输入 |
| `latency_ms` | integer \| null | 探测耗时（毫秒）；地址无效、连接失败或超时未收到响应时为 `null` |
| `message` | string | 探测结果说明；地址无效时仍返回 `200`，并以 `reachable=false` 与错误说明表达 |

#### 4.7.2 `POST /api/live-engine/offer`

代理 WebRTC SDP Offer/Answer 握手至外接 GPU 引擎。请求体为 `LiveEngineOfferRequest`：

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `sdp` | string | 必填；SDP Offer；去除首尾空白后为空时返回 `400 INVALID_ARGUMENT` |
| `type` | `"offer"` | 可选，默认 `"offer"`；只能为 `"offer"` |
| `base_url` | string \| null | 可选，最多 500 字符；省略、为 `null` 或去除首尾空白后为空时，使用已保存的 `config.live_engine.base_url`；该值也为空字符串时回退 `"http://127.0.0.1:8010"` |

请求示例：

```json
{
  "sdp": "v=0\r\n...",
  "type": "offer",
  "base_url": "http://127.0.0.1:8010"
}
```

响应 `200` 的 `data` 为 `LiveEngineOfferData`：

```json
{
  "ok": true,
  "data": {
    "sdp": "v=0\r\n...",
    "type": "answer",
    "sessionid": 123456
  }
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `sdp` | string | SDP Answer |
| `type` | string | 上游返回的 SDP 类型，通常为 `"answer"` |
| `sessionid` | integer | 上游会话编号，由服务端解析为整数并保存为当前活动外接会话 |

`data` 固定为上述三个字段，上游响应中的其他字段不会透传。错误：`400 INVALID_ARGUMENT`（SDP 为空、`type` 非法或 `base_url` 无效）、`502 UPSTREAM_UNAVAILABLE`（上游不可达、超时或响应格式无效）。

#### 4.7.3 `POST /api/live-engine/interrupt`

向外接 GPU 引擎发起打断。请求无参数，请求体可省略。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "interrupted": false,
    "sessionid": null
  }
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `interrupted` | boolean | 打断请求是否成功；没有活动外接会话或上游调用失败时为 `false` |
| `sessionid` | integer \| null | 当前活动外接会话编号；没有活动外接会话时为 `null` |

没有活动外部会话时仍返回 `200`，保持幂等。

#### 4.7.4 `GET /api/danmaku/stats`

返回本机弹幕规则与 AI 回复的统计快照。请求无参数。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "stats": {
      "total_danmaku": 0,
      "total_joins": 0,
      "welcomed_count": 0,
      "replied_count": 0,
      "local_rule_hits": 0,
      "ai_reply_count": 0,
      "ai_budget": 0
    }
  }
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `stats.total_danmaku` | integer | 已统计的弹幕事件总数（不含进场事件） |
| `stats.total_joins` | integer | 进场事件数 |
| `stats.welcomed_count` | integer | 已发送进场欢迎语音的次数 |
| `stats.replied_count` | integer | 已回复总数（含本机快捷规则回复与 AI 回复） |
| `stats.local_rule_hits` | integer | 本机快捷规则命中数 |
| `stats.ai_reply_count` | integer | AI 回复数 |
| `stats.ai_budget` | integer | 当前配置的 AI 回复预算，`0` 到 `10000`；`0` 表示不限 |

#### 4.7.5 `POST /api/danmaku/stats/reset`

请求无参数，请求体可省略。端点清零统计计数并返回当前预算下的统计快照：

```json
{
  "ok": true,
  "data": {
    "stats": {
      "total_danmaku": 0,
      "total_joins": 0,
      "welcomed_count": 0,
      "replied_count": 0,
      "local_rule_hits": 0,
      "ai_reply_count": 0,
      "ai_budget": 0
    }
  }
}
```

`stats.ai_budget` 返回当前配置的 `danmaku_ai_budget` 整数（`0` 表示不限）。重置只清空统计计数，不修改 `config.json`。

#### 4.7.6 `GET /api/live-engine/status`

返回外接 GPU 实时引擎的当前配置与运行状态。请求无参数。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "enabled": false,
    "base_url": "http://127.0.0.1:8010",
    "push_audio": true,
    "active_sessionid": null,
    "current_audiotype": 0,
    "speaking": false
  }
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `enabled` | boolean | 是否启用外接 GPU 实时引擎；`false` 时不建立或维持外部会话 |
| `base_url` | string | 当前生效的 LiveTalking 基础地址；配置为空字符串时回退 `http://127.0.0.1:8010` |
| `push_audio` | boolean | 活动外接会话存在时是否向 LiveTalking 推送合成音频 |
| `active_sessionid` | `integer \| null` | 当前活动外接会话编号；没有活动会话时为 `null` |
| `current_audiotype` | integer | 当前 LiveTalking 动作编号，范围 `0` 到 `99`；`0`/`1` 为内置默认/待机状态，`2` 到 `99` 对应 `custom_video.json` 中的自定义全身动作 |
| `speaking` | boolean | 当前外接会话是否处于播报状态 |

#### 4.7.7 `POST /api/live-engine/action`

实时切换活动 LiveTalking 会话的全身动作。请求体为 `LiveEngineActionRequest`：

```json
{
  "audiotype": 4,
  "reinit": true
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `audiotype` | integer | 必填；范围 `0` 到 `99`。`0`/`1` 为 LiveTalking 内置默认/待机动作，`2` 到 `99` 对应 `custom_video.json` 中的自定义全身动作编号 |
| `reinit` | boolean | 可省略，默认 `true`；传递给 LiveTalking `/set_audiotype`，用于立即重新初始化动作循环 |

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "applied": true,
    "audiotype": 4,
    "sessionid": 123456,
    "message": "已切换 LiveTalking 动作 #4"
  }
}
```

| 字段 | 类型 | 约束 |
| :--- | :--- | :--- |
| `applied` | boolean | 是否已把动作切换应用到活动外接会话；没有活动外接会话时为 `false` |
| `audiotype` | integer | 本次请求的动作编号，范围 `0` 到 `99` |
| `sessionid` | `integer \| null` | 接收动作切换的活动外接会话编号；没有活动会话时为 `null` |
| `message` | string | 切换结果或未应用原因的诊断说明 |

行为规则：

1. 存在活动外接会话时，Sidecar 将请求转发到 LiveTalking `/set_audiotype`，并透传 `reinit`；成功后返回 `applied=true`、当前 `sessionid` 与中文说明。
2. 没有活动外接会话时仍返回 `200`，响应 `applied=false`、`sessionid=null`，并在 `message` 中说明未应用原因。
3. `audiotype` 不在 `0..99` 范围内或缺失时返回 `400 INVALID_ARGUMENT`。

### 4.8 V15.0 知识库端点

本节端点均返回统一响应信封。知识库对象保存在 `<data_dir>/knowledge.json`，所有写操作均原子持久化。

#### 4.8.1 `GET /api/knowledge`

请求：无。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "entries": [
      {
        "id": "kb_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
        "title": "春季外套尺码建议",
        "category": "product",
        "keywords": ["尺码", "身高", "体重"],
        "content": "身高 160cm 到 170cm 可参考 M 码，具体以商品尺码表为准。",
        "enabled": true,
        "created_at_ms": 1765900000000,
        "updated_at_ms": 1765900000000
      }
    ]
  }
}
```

`entries` 为 `KnowledgeEntry[]`，保持 `knowledge.json` 的写入顺序；未保存任何条目时返回 `[]`。

#### 4.8.2 `POST /api/knowledge`

请求体包含 `KnowledgeEntry` 的可编辑字段 `title`、`category`、`keywords`、`content` 与 `enabled`；`id`、`created_at_ms` 与 `updated_at_ms` 由服务端生成。

响应 `201`：`{"ok": true, "data": {"entry": <KnowledgeEntry>}}`。

#### 4.8.3 `PUT /api/knowledge/{entry_id}`

请求体包含 `KnowledgeEntry` 的可编辑字段，路径中的 `entry_id` 为准。服务端保存更新并刷新 `updated_at_ms`。

响应 `200`：`{"ok": true, "data": {"entry": <KnowledgeEntry>}}`。

错误：`400 INVALID_ARGUMENT`、`404 NOT_FOUND`。

#### 4.8.4 `DELETE /api/knowledge/{entry_id}`

请求：无。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "deleted_id": "kb_01J8Z3K4M5N6P7Q8R9S0T1U2V3"
  }
}
```

错误：`404 NOT_FOUND`。

#### 4.8.5 `POST /api/knowledge/seed`

请求：无。端点写入内置知识条目并返回本次新增数量与当前完整条目列表。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "added": 0,
    "entries": []
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `added` | integer | 本次新增条目数，`>= 0` |
| `entries` | `KnowledgeEntry[]` | 种子操作完成后的全部知识条目 |

### 4.9 V16.0 实时监控告警、人工交接队列与复盘报告端点

本节 8 个端点均使用统一响应信封。`MonitorStatusData`、`AlertItem` 与 `ManualHandoffItem` 是运行期对象；`ReviewReport` 由 `ReviewsStore` 持久化至 `<data_dir>/reviews.json`，所有写入均按 4.2.10 的原子替换规则执行。

#### 4.9.1 `GET /api/monitor/status`

请求：无请求体。`Monitor.watch()` 以本端点获取活动会话、连接与客户端数量、延迟、待处理人工交接数、合规命中数与告警时间线。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "session_active": true,
    "mode": "ECOMMERCE",
    "uptime_sec": 4200,
    "stage_clients": 1,
    "console_clients": 1,
    "danmaku_connected": true,
    "live_engine_enabled": true,
    "live_engine_connected": false,
    "llm_ttft_ms": 540,
    "tts_ttfb_ms": 280,
    "pending_handoffs": 2,
    "compliance_hits": 1,
    "alerts": [
      {
        "id": "alert_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
        "level": "warning",
        "source": "danmaku",
        "message": "抖音弹幕连接已断开，当前会话继续运行并等待重连。",
        "ts_ms": 1766025590000
      },
      {
        "id": "alert_01J8Z3K4M5N6P7Q8R9S0T1U2V4",
        "level": "info",
        "source": "runtime",
        "message": "已切换至电商带货模式。",
        "ts_ms": 1766022000000
      }
    ]
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `session_active` | boolean | 是否存在活动会话 |
| `mode` | `Mode` | 当前直播模式 |
| `uptime_sec` | integer | Sidecar 运行秒数，`>= 0` |
| `stage_clients` | integer | 当前舞台客户端数量，`>= 0` |
| `console_clients` | integer | 当前控制台客户端数量，`>= 0` |
| `danmaku_connected` | boolean | 是否存在活动弹幕连接 |
| `live_engine_enabled` | boolean | 是否启用外接 LiveTalking |
| `live_engine_connected` | boolean | 是否存在活动 LiveTalking 会话 |
| `llm_ttft_ms` | integer \| null | 最近一次 LLM 首 token 延迟，单位毫秒 |
| `tts_ttfb_ms` | integer \| null | 最近一次 TTS 首音频块延迟，单位毫秒 |
| `pending_handoffs` | integer | 当前待处理人工交接条目数 |
| `compliance_hits` | integer | 当前场次合规过滤累计命中次数 |
| `alerts` | `AlertItem[]` | 按时间倒序排列的告警时间线 |

完整字段约束见 4.2.13。错误：无。

#### 4.9.2 `POST /api/monitor/alerts/clear`

请求：无请求体。清空当前进程的告警时间线；队列与场次累计统计保持不变。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "cleared": 2
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `cleared` | integer | 本次清空的告警条数，`>= 0` |

重复调用是幂等操作；时间线已为空时返回 `cleared=0`。错误：无。

#### 4.9.3 `GET /api/handoffs`

请求：无请求体。返回当前运行期人工交接队列，顺序与 `ManualHandoff` 入队顺序一致。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "items": [
      {
        "id": "handoff_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
        "user": "夜航星",
        "platform": "douyin",
        "text": "定制的尺寸不合适，已经拆封还可以退换吗？",
        "reason": "复杂售后问题超出知识库覆盖范围，需要运营人工确认。",
        "created_at_ms": 1766025600000
      }
    ]
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `items` | `ManualHandoffItem[]` | 当前人工交接队列；空队列返回 `[]` |

条目字段见 4.2.12。错误：无。

#### 4.9.4 `DELETE /api/handoffs/{handoff_id}`

请求：无请求体。路径参数 `handoff_id` 为目标条目 ID。服务端从队列删除该条目，并同步减少当前待处理数量。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "deleted_id": "handoff_01J8Z3K4M5N6P7Q8R9S0T1U2V3"
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `deleted_id` | string | 已删除的交接条目 ID |

错误：`404 NOT_FOUND`，`handoff_id` 不在当前队列中。

#### 4.9.5 `GET /api/reviews`

请求：无请求体。返回 `reviews.json` 中保存的全部复盘报告，保持集合写入顺序；文件缺失时返回空列表。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "reports": [
      {
        "id": "review_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
        "session_id": "sess_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
        "mode": "ECOMMERCE",
        "started_at_ms": 1766018400000,
        "ended_at_ms": 1766022000000,
        "duration_sec": 3600,
        "total_danmaku": 1430,
        "total_joins": 86,
        "welcomed_count": 84,
        "replied_count": 330,
        "local_rule_hits": 18,
        "ai_reply_count": 312,
        "handoff_count": 9,
        "compliance_hits": 14,
        "top_products": [
          "冷萃咖啡液",
          "春季轻薄外套"
        ],
        "alerts_summary": [
          {
            "id": "alert_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
            "level": "warning",
            "source": "tts",
            "message": "火山 TTS 首包等待超过 2 秒，请检查网络与凭据。",
            "ts_ms": 1766025590000
          }
        ],
        "next_actions": [
          "将频繁未答问题整理为知识库 FAQ（知识库）或快捷规则（零成本规则）。",
          "复核违禁词，并收紧系统提示词与合规边界。"
        ]
      }
    ]
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `reports` | `ReviewReport[]` | 已持久化的复盘报告；无报告时返回 `[]` |

报告字段见 4.2.14。错误：无。

#### 4.9.6 `POST /api/reviews/generate`

请求：无请求体。服务端按调用时刻的运行时状态生成一份复盘快照并写入 `ReviewsStore`，不要求场次已结束，空闲时也可调用。`ended_at_ms` 取生成时刻；若存在活动会话，`started_at_ms` 取该会话开始时间且 `session_id` 为当前会话 ID，否则 `started_at_ms` 等于 `ended_at_ms` 且 `session_id` 为 `null`。指标取生成时的当前累计统计，`alerts_summary` 只收集时间戳落在 `[started_at_ms, ended_at_ms]` 内的当前告警。服务端分配报告 `id`，保存后返回完整报告；报告不含创建时间字段。

响应 `201`：

```json
{
  "ok": true,
  "data": {
    "report": {
      "id": "review_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
      "session_id": "sess_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
      "mode": "ECOMMERCE",
      "started_at_ms": 1766018400000,
      "ended_at_ms": 1766022000000,
      "duration_sec": 3600,
      "total_danmaku": 1430,
      "total_joins": 86,
      "welcomed_count": 84,
      "replied_count": 330,
      "local_rule_hits": 18,
      "ai_reply_count": 312,
      "handoff_count": 9,
      "compliance_hits": 14,
      "top_products": [
        "冷萃咖啡液",
        "春季轻薄外套"
      ],
      "alerts_summary": [
        {
          "id": "alert_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
          "level": "warning",
          "source": "tts",
          "message": "火山 TTS 首包等待超过 2 秒，请检查网络与凭据。",
          "ts_ms": 1766025590000
        }
      ],
      "next_actions": [
        "将频繁未答问题整理为知识库 FAQ（知识库）或快捷规则（零成本规则）。",
        "复核违禁词，并收紧系统提示词与合规边界。"
      ]
    }
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `report` | `ReviewReport` | 已生成并持久化的完整复盘报告 |

错误：无。

#### 4.9.7 `GET /api/reviews/{report_id}/markdown`

请求：无请求体。路径参数 `report_id` 为目标报告 ID。端点返回 Markdown 文本数据，不直接返回 `text/markdown` 文件响应。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "report_id": "review_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "filename": "review_01J8Z3K4M5N6P7Q8R9S0T1U2V3.md",
    "markdown": "# 场次复盘报告\n\n- 会话：sess_01J8Z3K4M5N6P7Q8R9S0T1U2V3\n- 模式：ECOMMERCE\n- 时长：3600 秒\n\n## 数据摘要\n\n- 有效互动：418 次\n- AI 回复：312 次\n- 人工交接：9 条（待处理 2 条）\n- 告警：6 条（info 3 / warning 2 / critical 1）\n\n## 亮点\n\n- 冷萃咖啡液讲解段互动率达到整场峰值。\n\n## 改进建议\n\n- 补充春季外套尺码对照表，减少同类人工交接。"
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `report_id` | string | 导出的复盘报告 ID |
| `filename` | string | 服务端生成的安全 Markdown 文件名，固定为 `<report_id>.md`，不包含路径分隔符 |
| `markdown` | string | 完整 UTF-8 Markdown 文档，包含场次信息、数据摘要、亮点与改进建议 |

错误：`404 NOT_FOUND`，`report_id` 不存在。

#### 4.9.8 `DELETE /api/reviews/{report_id}`

请求：无请求体。路径参数 `report_id` 为目标报告 ID。服务端删除报告并原子持久化剩余集合。

响应 `200`：

```json
{
  "ok": true,
  "data": {
    "deleted_id": "review_01J8Z3K4M5N6P7Q8R9S0T1U2V3"
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `deleted_id` | string | 已删除的复盘报告 ID |

错误：`404 NOT_FOUND`，`report_id` 不存在。

---

## 5. WebSocket 精确协议

### 5.1 连接与握手

URL：

```text
ws://127.0.0.1:8765/ws/stage?role=stage
ws://127.0.0.1:8765/ws/stage?role=console
```

握手顺序：

1. 客户端连接，`role` 缺省为 `stage`。
2. 服务端接受连接并立即发送一条 `state_snapshot`。
3. 客户端发送 `client_ready`，声明角色、透明模式与渲染能力。
4. 服务端校验 `client_ready.role` 与查询参数一致；不一致时以 `1008` 关闭，原因 `role_mismatch`。
5. 服务端更新能力并再发送一条 `state_snapshot`。
6. 客户端每 `15000ms` 发送一次 `ping`；服务端回复 `pong`。
7. 服务端在 `45000ms` 内未收到任何客户端消息时，以 `1000` 关闭连接，原因 `idle_timeout`。
8. 客户端断线后按 `500ms`、`1000ms`、`2000ms`、`4000ms`、`5000ms` 退避重连；连接成功后重置为 `500ms`。重连成功后必须重新发送 `client_ready`。

### 5.2 统一消息结构

所有应用层消息使用：

```json
{
  "type": "message_type",
  "ts": 1765900000000,
  "payload": {}
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `type` | string | 消息类型，见 5.3 与 5.4 |
| `ts` | integer | 服务端发送时间；客户端消息为客户端发送时间，Unix 毫秒 |
| `payload` | object | 该类型的固定载荷 |

WebSocket 只接受文本帧。二进制帧以 `1003 unsupported_data` 关闭。

### 5.3 Server -> Client 消息

#### 5.3.1 `state_snapshot`

```json
{
  "type": "state_snapshot",
  "ts": 1765900000000,
  "payload": {
    "session_active": false,
    "started_at_ms": null,
    "mode": "ECOMMERCE",
    "avatar": {
      "avatar_type": "vrm",
      "asset_id": null,
      "model_url": null,
      "real_driver": null,
      "video_states": {
        "idle": null,
        "talk": null,
        "wave": null,
        "point_card": null,
        "nod": null,
        "cheer": null,
        "shocked": null,
        "listen": null
      },
      "scale": 1.0,
      "offset_x": 0,
      "offset_y": 0
    },
    "active_product": null,
    "current_slot_index": 0,
    "active_stage_clip": null,
    "story_state": null,
    "danmaku_connected": true,
    "screen_capture_config": {
      "enabled": false,
      "fps": 0.5,
      "diff_threshold": 0.08,
      "monitor_index": 0,
      "capture_source": "electron_desktop",
      "max_width": 960
    },
    "hardware": {
      "platform": "macos",
      "arch": "arm64",
      "cpu_cores": 10,
      "ram_gb": 32.0,
      "gpu_vendor": "apple",
      "gpu_name": "Apple M2 Pro",
      "vram_gb": 0.0,
      "accelerators": ["webgl2", "metal", "mlx", "coreml"],
      "recommended_driver": "realtime-video-canvas",
      "available_drivers": ["realtime-video-canvas"],
      "models_detected": {
        "musetalk-mlx": false,
        "onnx-coreml": false,
        "musetalk-cuda": false,
        "ditto-cuda": false,
        "onnx-directml": false
      }
    },
    "operator_takeover": {
      "active": false,
      "action": "none",
      "since_ms": null
    }
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `session_active` | boolean | 是否有活动会话 |
| `started_at_ms` | nullable integer | 活动会话开始时间，Unix 毫秒；会话未活动时为 `null` |
| `mode` | `Mode` | `"ECOMMERCE" \| "GAMING" \| "STORY" \| "VOICE_CHAT"` |
| `avatar` | `AvatarState` | 4.2.2 |
| `active_product` | `Product` \| null | 当前运行时讲解商品；人工选品可指向 `is_active=false` 的商品 |
| `current_slot_index` | integer | 大于等于 `0`；`ECOMMERCE` 且存在活动商品时为当前讲解槽位索引，其他模式或无活动商品时为 `0` |
| `active_stage_clip` | `StageClipPayload` \| null | 当前活动舞台片段；无活动片段时为 `null` |
| `story_state` | object \| null | 见下 |
| `danmaku_connected` | boolean | 任一平台已连接时为 `true` |
| `screen_capture_config` | `ScreenCaptureConfig` | 4.2.5 |
| `hardware` | `HardwareProfile` | 2.1 |
| `operator_takeover` | `OperatorTakeover` | 4.2.6 |

连接或重新同步时，舞台与控制台用 `active_stage_clip` 恢复当前片段。`null` 表示清除舞台片段。快照只恢复该当前状态，不重放断线期间的字幕或音频。

`story_state` 固定结构：

```json
{
  "story_id": "story_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
  "chapter_id": "ch_7f3a2c91",
  "voting_active": true,
  "remaining_sec": 12,
  "options": [
    {
      "id": "opt_a91c4f20",
      "label": "推开 3 号车厢",
      "votes": 12
    },
    {
      "id": "opt_b02d7c31",
      "label": "沿站台继续走",
      "votes": 9
    }
  ],
  "winner_option_id": null
}
```

- 无活动故事时为 `null`。
- `voting_active=false` 时 `remaining_sec=0`。
- `winner_option_id` 在投票关闭前为 `null`。
- `options[].id` 等于 REST `VoteOption.option_id`。

状态变更时向所有连接广播新的 `state_snapshot`。以下事件必须触发广播：会话启停、模式切换、形象切换、商品 CRUD、人工选品、自动轮播切换 SKU 或卖点游标变化、故事 CRUD、投票开启/关闭、弹幕连接/断开、屏幕采集配置变更、运营接管状态变化、驱动回退。

#### 5.3.2 `ctrl_event`

```json
{
  "type": "ctrl_event",
  "ts": 1765900000000,
  "payload": {
    "utterance_id": "utt_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "emotion": "excited",
    "motion": "point_card",
    "ui": "highlight_price",
    "ui_data": {
      "product_id": "prod_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
      "price": 59.90,
      "original_price": 79.90,
      "coupon_text": "满 59 减 10"
    }
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `utterance_id` | string | 当前播报 ID |
| `emotion` | `Emotion` | 3.2 |
| `motion` | `Motion` | 3.2 |
| `ui` | `UI` | 3.2 |
| `ui_data` | object | `ui != "none"` 时必填；`ui="none"` 时省略 |

`ui_data` 固定结构：

| `ui` | `ui_data` |
| :--- | :--- |
| `highlight_price` | `{"product_id": string, "price": number, "original_price": number, "coupon_text": string}` |
| `show_coupon` | `{"coupon_text": string}` |
| `flash_alert` | `{"text": string, "level": "info" \| "warning" \| "critical"}` |
| `vote_start` | `{"story_id": string, "chapter_id": string, "timer_sec": integer, "options": [{"id": string, "label": string}]}` |
| `vote_end` | `{"story_id": string, "chapter_id": string, "winner_option_id": string, "votes": [{"id": string, "votes": integer}]}` |
| `none` | 省略 |

同一 utterance 可以有多个 `ctrl_event`；后到的 UI 指令覆盖先前的 UI。`highlight_price` 与 `show_coupon` 的显示时长由舞台控制，默认 `6000ms`。

#### 5.3.3 `subtitle_delta`

```json
{
  "type": "subtitle_delta",
  "ts": 1765900000000,
  "payload": {
    "utterance_id": "utt_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "seq": 1,
    "text_delta": "家人们看一号链接！",
    "full_text": "家人们看一号链接！",
    "is_final": false,
    "speaker": "avatar"
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `utterance_id` | string | 播报 ID |
| `seq` | integer | 从 `1` 开始，同一 utterance 内单调递增 |
| `text_delta` | string | 本段新增文本 |
| `full_text` | string | 截至本段的累计文本 |
| `is_final` | boolean | 该 utterance 的最后一段字幕为 `true` |
| `speaker` | `"avatar" \| "operator" \| "user"` | 说话者 |

`text_delta` 与 `full_text` 必须已经移除 `<ctrl>` 标签、TTS 风格标签，并完成合规替换。不得包含 Markdown。

#### 5.3.4 `audio_chunk`

```json
{
  "type": "audio_chunk",
  "ts": 1765900000000,
  "payload": {
    "utterance_id": "utt_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "seq": 0,
    "pcm_b64": "AAAAAAAA",
    "sample_rate": 24000,
    "channels": 1,
    "timestamps": [
      {
        "word": "家人",
        "start_ms": 0,
        "end_ms": 180
      }
    ],
    "rms": 0.420,
    "viseme": "aa",
    "is_final": false
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `utterance_id` | string | 播报 ID |
| `seq` | integer | 从 `0` 开始，同一 utterance 内单调递增 |
| `pcm_b64` | string | Base64 编码的 24kHz 单声道 signed 16-bit LE PCM |
| `sample_rate` | integer | 固定 `24000` |
| `channels` | integer | 固定 `1` |
| `timestamps` | array | 字级时间戳；可为空数组；每个词在全 utterance 中只出现一次 |
| `rms` | number | `0.0` 到 `1.0`，保留三位小数 |
| `viseme` | `"sil" \| "aa" \| "ee" \| "ih" \| "oh" \| "ou"` | 当前块主导口型 |
| `is_final` | boolean | 该 utterance 最后一块为 `true` |

音频块时长固定 `40ms`（`960` 个采样，`1920` 字节），最后一块可短于 `40ms`。`pcm_b64` 解码后长度必须为偶数。`timestamps[].start_ms` 与 `end_ms` 相对于 utterance 起点。

只向 `stage` 角色发送 `audio_chunk`。

#### 5.3.5 `interrupt`

```json
{
  "type": "interrupt",
  "ts": 1765900000000,
  "payload": {
    "utterance_id": "utt_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "reason": "danmaku_p0",
    "clear_audio_queue": true,
    "filler_motion": "shocked"
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `utterance_id` | string \| null | 被中断的 utterance；无活动播报时为 `null` |
| `reason` | string | 见下方固定原因 |
| `clear_audio_queue` | boolean | 固定 `true` |
| `filler_motion` | `"shocked" \| "listen" \| "nod"` | 过渡动作 |

固定 `reason`：

- `"user_barge_in"`
- `"operator_takeover"`
- `"operator_manual"`
- `"mode_switch"`
- `"avatar_switch"`
- `"session_stop"`
- `"danmaku_p0"`
- `"driver_fallback"`
- `"llm_error"`
- `"tts_error"`

#### 5.3.6 `danmaku_event`

```json
{
  "type": "danmaku_event",
  "ts": 1765900000000,
  "payload": {
    "id": "dm_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "platform": "bilibili",
    "user": "夜航星",
    "text": "主播这个支持七天无理由吗？",
    "event_type": "chat",
    "priority": "P1",
    "product_name": "春季通勤外套",
    "dropped": false,
    "drop_reason": null,
    "created_at_ms": 1765899999000
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | string | `dm_` + ULID |
| `platform` | `"taobao" \| "douyin" \| "kuaishou" \| "wechat_channels" \| "jd" \| "xiaohongshu" \| "pinduoduo" \| "bilibili" \| "mock"` | 来源平台，对应 `DanmakuPlatform` |
| `user` | string | 用户名 |
| `text` | string | 原文 |
| `event_type` | `"chat" \| "gift" \| "superchat" \| "join" \| "order" \| "like"` | 事件类型 |
| `priority` | `"P0" \| "P1" \| "P2"` | 已完成默认映射的调度优先级 |
| `product_name` | string \| null | 关联商品名称；用于 `order` 事件或商品关联观众消息，0 到 120 字符 |
| `dropped` | boolean | 是否被丢弃 |
| `drop_reason` | string \| null | 见下 |
| `created_at_ms` | integer | 事件产生时间 |

`drop_reason` 固定枚举：`"ttl_expired"`、`"p2_aggregated"`、`"p2_queue_full"`、`"queue_full"`、`"duplicate"`、`"blocked"`，未丢弃时为 `null`。

同一 `id` 可以在出队时再次广播，用于把 `dropped` 从 `false` 更新为 `true`。舞台与控制台按 `id` 去重，以最后一条为准。

入队请求省略 `priority` 时，`gift` / `superchat` / `order` 映射为 `"P0"`，`chat` 映射为 `"P1"`，`join` / `like` 映射为 `"P2"`（高频 `join` / `like` 在 `P2` 窗口内聚合，避免刷屏）；`danmaku_event` 广播的是映射后的最终值。

#### 5.3.7 `product_update`

```json
{
  "type": "product_update",
  "ts": 1765900000000,
  "payload": {
    "products": [
      {
        "id": "prod_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
        "name": "冷萃咖啡液",
        "price": 59.90,
        "original_price": 79.90,
        "coupon_text": "满 59 减 10",
        "selling_points": ["0 糖 0 脂", "冷萃 12 小时"],
        "image_url": "http://127.0.0.1:8765/media/product_image/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/cover.webp",
        "showcase_video_url": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/showcase.mp4",
        "usage_video_url": "",
        "is_active": true,
        "slot_index": 0
      }
    ],
    "active_product_id": "prod_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "current_slot_index": 0,
    "highlight_price": true,
    "show_coupon": false
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `products` | `Product[]` | 全量商品，按 `slot_index ASC, id ASC` 排序 |
| `active_product_id` | string \| null | 当前运行时讲解商品 ID；人工选品可指向 `is_active=false` 的商品 |
| `current_slot_index` | integer | 当前商品的卖点游标；人工选品后为 `0` |
| `highlight_price` | boolean | 是否高亮价格 |
| `show_coupon` | boolean | 是否展示优惠券 |

商品 CRUD、人工选品、导演自动切换 SKU、卖点游标或 `highlight_price`/`show_coupon` 状态变化时广播。

#### 5.3.8 `story_vote_update`

```json
{
  "type": "story_vote_update",
  "ts": 1765900000000,
  "payload": {
    "story_id": "story_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "chapter_id": "ch_7f3a2c91",
    "voting_active": true,
    "remaining_sec": 12,
    "options": [
      {
        "id": "opt_a91c4f20",
        "label": "推开 3 号车厢",
        "votes": 12
      },
      {
        "id": "opt_b02d7c31",
        "label": "沿站台继续走",
        "votes": 9
      }
    ],
    "winner_option_id": null
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `story_id` | string | 故事 ID |
| `chapter_id` | string | 当前章节 |
| `voting_active` | boolean | 投票是否进行中 |
| `remaining_sec` | integer | 剩余秒数，向上取整；关闭后为 `0` |
| `options` | array | `{id, label, votes}`；`id` 等于 REST `option_id` |
| `winner_option_id` | string \| null | 关闭后获胜选项 |

#### 5.3.9 `hardware_telemetry`

```json
{
  "type": "hardware_telemetry",
  "ts": 1765900000000,
  "payload": {
    "cpu_percent": 18.4,
    "ram_percent": 42.1,
    "gpu_util_percent": 37,
    "vram_used_mb": 2048,
    "active_real_driver": "realtime-video-canvas",
    "tts_latency_ms": 320,
    "llm_ttft_ms": 480
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `cpu_percent` | number | `0.0` 到 `100.0` |
| `ram_percent` | number | `0.0` 到 `100.0` |
| `gpu_util_percent` | number | 可省略；`0.0` 到 `100.0` |
| `vram_used_mb` | integer | 可省略；`>= 0` |
| `active_real_driver` | `RealDriver` | 当前真人驱动 |
| `tts_latency_ms` | integer | 可省略；最近一次 TTS 首包延迟 |
| `llm_ttft_ms` | integer | 可省略；最近一次 LLM 首 token 延迟 |
| `stage_fps` | number | 可省略；舞台上报的渲染帧率 |

会话运行期间每 `2000ms` 广播一次。未知的可选字段省略，不发送 `null`。v1 不采集 `stage_fps`，后端固定省略该字段；舞台在本地 HUD 显示自身帧率。

#### 5.3.10 `real_frame`

```json
{
  "type": "real_frame",
  "ts": 1765900000000,
  "payload": {
    "utterance_id": "utt_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "frame_seq": 1,
    "mime": "image/jpeg",
    "frame_b64": "/9j/4AAQSkZJRg==",
    "width": 512,
    "height": 512,
    "pts_ms": 40
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `utterance_id` | string | 当前播报 |
| `frame_seq` | integer | 从 `1` 开始，会话内单调递增 |
| `mime` | `"image/jpeg" \| "image/webp"` | 帧格式 |
| `frame_b64` | string | Base64 编码的图片 |
| `width` | integer | 偶数，`2` 到 `1920` |
| `height` | integer | 偶数，`2` 到 `1080` |
| `pts_ms` | integer | 相对会话起点的显示时间 |

仅在 `real_human` 且本地神经驱动处于活动状态时发送。帧率上限 `25fps`，允许丢帧；单帧 Base64 后不得超过 `2MB`。只向 `stage` 角色发送。

#### 5.3.11 `pong`

`pong` 是协议控制消息，不属于舞台状态消息。

```json
{
  "type": "pong",
  "ts": 1765900000000,
  "payload": {
    "client_ts": 1765899999990,
    "server_ts": 1765900000000
  }
}
```

`server_ts` 与顶层 `ts` 相同。

#### 5.3.12 `stage_clip`

`stage_clip` 驱动 `RealtimeVideoCanvas` 在全屏才艺片段、商品展示/使用片段与当前形象之间无缝切换。活动片段示例：

```json
{
  "type": "stage_clip",
  "ts": 1765900000000,
  "payload": {
    "clip_id": "tal_01J8Z3K4M5N6P7Q8R9S0T1U2V3",
    "active": true,
    "title": "元气开场舞",
    "category": "dance",
    "video_url": "http://127.0.0.1:8765/media/real_video/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/dance.mp4",
    "bgm_url": "http://127.0.0.1:8765/media/bgm/asset_01J8Z3K4M5N6P7Q8R9S0T1U2V3/dance.mp3",
    "loop": false,
    "duration_sec": 18.5
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `clip_id` | string \| null | 可省略，默认 `null`；Talent 表演使用 `tal_` ID，商品片段使用 `product:<product_id>:<showcase\|usage>`，预演与停止消息为 `null` |
| `active` | boolean | `true` 开始或替换片段；`false` 立即淡出并恢复当前形象 |
| `title` | string | 默认 `""`；Talent 表演取 `TalentClip.name`，商品片段使用“展示商品 · 名称”或“实测使用 · 名称” |
| `category` | `TalentCategory \| null` | 默认 `null`；活动片段使用 4.2.8 的 6 个类别值 |
| `video_url` | string \| null | 默认 `null`；活动时必须是有效的本地 `/media`、`/demo` URL 或 `https://` URL |
| `bgm_url` | string | 默认 `""`；非空时必须是有效的本地 `/media`、`/demo` URL 或 `https://` URL |
| `loop` | boolean | 默认 `false`；决定视频是否循环 |
| `duration_sec` | number \| null | 默认 `null`；非空时由舞台按显式秒数结束片段，`null` 时使用媒体自然结束或 `loop` 状态 |

舞台行为固定如下：

1. `active=true` 时，`RealtimeVideoCanvas` 使用双媒体层以 `250ms` 交叉淡入新片段；直接替换另一个活动片段时不得经过黑帧或先露出背景。
2. `active=false` 时，舞台停止视频与独立 BGM、淡出并恢复当前形象。停止消息是全局清除指令，不按 `clip_id` 匹配。
3. 片段视频固定静音，避免与舞台口播或独立 BGM 重音；`bgm_url` 非空时由独立音频播放器按当前片段启停并循环，空字符串时不播放片段 BGM。两者的活动状态统一由 `stage_clip` 驱动。
4. 片段层位于形象渲染层之上、字幕/商品卡/AI 合规角标等舞台 UI 之下；跨片段与恢复形象时不得遮挡或移动浮层。
5. `loop=false` 的片段在媒体 `ended` 后自动淡出；`duration_sec` 非空时还按显式时长计时结束。`loop=true` 持续到新的活动片段或 `active=false` 到达。
6. `stage_clip` 广播给所有已连接客户端；只有舞台执行视频与 BGM，控制台只用于状态展示。

### 5.4 Client -> Server 消息

#### 5.4.1 `ping`

```json
{
  "type": "ping",
  "ts": 1765899999990,
  "payload": {
    "client_ts": 1765899999990
  }
}
```

`client_ts` 必须为整数。服务端回复 `pong`，原样带回 `client_ts`。

#### 5.4.2 `client_ready`

```json
{
  "type": "client_ready",
  "ts": 1765900000000,
  "payload": {
    "role": "stage",
    "transparent": true,
    "renderer_capabilities": {
      "webgl2": true,
      "audio_context": true
    }
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `role` | `"stage" \| "console"` | 必须与查询参数一致 |
| `transparent` | boolean | 舞台是否以透明模式运行 |
| `renderer_capabilities.webgl2` | boolean | 是否支持 WebGL2 |
| `renderer_capabilities.audio_context` | boolean | 是否可创建 AudioContext |

服务端收到后再次发送 `state_snapshot`。`renderer_capabilities.webgl2=false` 时，服务端不阻止连接；舞台负责拒绝 `vrm`/`live2d` 并显示阻断提示。

#### 5.4.3 `voice_input_pcm`

```json
{
  "type": "voice_input_pcm",
  "ts": 1765900000000,
  "payload": {
    "pcm_b64": "AAAAAAAA",
    "sample_rate": 16000,
    "is_speech_end": false,
    "source": "viewer_mic"
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `pcm_b64` | string | Base64 编码的 16kHz 单声道 signed 16-bit LE PCM |
| `sample_rate` | integer | 固定 `16000` |
| `is_speech_end` | boolean | 是否为该语音段最后一块 |
| `source` | `"viewer_mic" \| "operator_mic"` | 声音来源 |

单块时长 `20ms` 到 `100ms`。`source="operator_mic"` 只在运营接管 `action="mic"` 时处理；其他状态丢弃。`viewer_mic` 只在 `VOICE_CHAT` 模式且当前 LLM 支持音频输入时处理，其他状态丢弃；不引入第三家 ASR API。

#### 5.4.4 `manual_interrupt`

```json
{
  "type": "manual_interrupt",
  "ts": 1765900000000,
  "payload": {
    "reason": "user_barge_in",
    "play_filler": true
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `reason` | string | 1 到 120 字符 |
| `play_filler` | boolean | 是否播放过渡动作 |

服务端等价于调用 `POST /api/operator/interrupt`，并广播 `interrupt`。

#### 5.4.5 `screen_frame`

```json
{
  "type": "screen_frame",
  "ts": 1765900000000,
  "payload": {
    "mime": "image/jpeg",
    "frame_b64": "/9j/4AAQSkZJRg==",
    "width": 960,
    "height": 540,
    "diff_score": 0.12,
    "captured_at_ms": 1765899999980
  }
}
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `mime` | `"image/jpeg" \| "image/webp"` | 帧格式 |
| `frame_b64` | string | Base64 图片，不得超过 `2MB` |
| `width` | integer | `2` 到 `1920` |
| `height` | integer | `2` 到 `1080` |
| `diff_score` | number | `0.0` 到 `1.0`，相对上一帧的变化比例 |
| `captured_at_ms` | integer | 截屏时间 |

处理规则：

1. `screen_capture_config.enabled=false` 时丢弃。
2. `capture_source != "electron_desktop"` 时丢弃。
3. `captured_at_ms` 距当前超过 `5000ms` 时丢弃。
4. 服务端按配置 `fps` 限流，最新帧覆盖旧帧。
5. `diff_score` 小于 `diff_threshold` 时不触发游戏导演分析。
6. Electron 主进程使用独立的 `?role=console` 连接发送 `screen_frame`，发送前先发送 `client_ready`，`transparent=false`；该连接不接收 `audio_chunk` 与 `real_frame`。

### 5.5 顺序、路由与背压

- 单个连接内，服务端严格按发送顺序投递消息。
- `ctrl_event` 必须先于同一 utterance 的 `subtitle_delta` 与 `audio_chunk`。
- `interrupt` 必须先于新 utterance 的任何消息。
- `audio_chunk` 与 `real_frame` 只发送给 `stage` 角色。
- `state_snapshot`、`ctrl_event`、`subtitle_delta`、`interrupt`、`danmaku_event`、`product_update`、`story_vote_update`、`hardware_telemetry` 与 `stage_clip` 发送给所有角色。
- `pong` 只发送给发起 `ping` 的连接。
- 每个连接的服务端发送队列上限 `8MB`。超限时先丢弃该连接的 `real_frame`，再丢弃 `hardware_telemetry`；仍然超限时以 `1013 try_again_later` 关闭。
- 音频块不得静默丢弃。客户端消费过慢导致持续积压时，关闭连接并由客户端重连获取新快照。

### 5.6 关闭码与协议错误

| 关闭码 | 原因 | 触发条件 |
| :--- | :--- | :--- |
| `1000` | `normal` / `idle_timeout` | 正常关闭或 45 秒无消息 |
| `1003` | `unsupported_data` | 收到二进制帧或非 UTF-8 文本 |
| `1008` | `role_mismatch` | `client_ready.role` 与查询参数不一致 |
| `1008` | `protocol_violation` | 10 秒内累计 5 条非法 JSON 或非法消息 |
| `1011` | `internal_error` | 服务端未捕获异常 |
| `1013` | `try_again_later` | 服务端关闭中或发送队列持续超限 |

非法 JSON 的判定：无法解析、顶层不是对象、缺少 `type`/`ts`/`payload`、`type` 未知、`payload` 不是对象。单条非法消息只记录警告；达到阈值后关闭连接。

---

## 6. 仓库目录树与模块边界

### 6.1 规范目录树

以下路径是唯一规范路径。并行工作者不得创建同义替代文件，例如 `server.py`、`app.py`、`types.ts`、`websocket.ts`、`main/index.ts`。

```text
.
├── ARCHITECTURE_CONTRACT.md
├── DEVELOPMENT.md
├── README.md
├── AGENTS.md
├── 终极落地方案_全云端多功能数字人直播系统.md
├── backend/
│   ├── main.py
│   ├── runtime.py
│   ├── schemas.py
│   ├── config_store.py
│   ├── requirements.txt
│   ├── requirements-macos.txt
│   ├── requirements-windows.txt
│   ├── personacast-backend.spec
│   ├── routers/
│   │   ├── __init__.py
│   │   ├── health.py
│   │   ├── system.py
│   │   ├── config.py
│   │   ├── session.py
│   │   ├── mode.py
│   │   ├── avatar.py
│   │   ├── products.py
│   │   ├── talents.py
│   │   ├── story.py
│   │   ├── danmaku.py
│   │   ├── operator.py
│   │   ├── screen.py
│   │   ├── assets.py
│   │   ├── compliance.py
│   │   ├── templates.py
│   │   └── viewers.py
│   ├── services/
│   │   ├── __init__.py
│   │   ├── hardware_detector.py
│   │   ├── real_avatar_engine.py
│   │   ├── volcengine_tts.py
│   │   ├── llm_client.py
│   │   ├── compliance_filter.py
│   │   ├── danmaku_hub.py
│   │   ├── stage_hub.py
│   │   ├── audio_pipeline.py
│   │   ├── screen_capture.py
│   │   ├── asset_store.py
│   │   └── viewer_memory.py
│   ├── directors/
│   │   ├── __init__.py
│   │   ├── base.py
│   │   ├── ecommerce.py
│   │   ├── gaming.py
│   │   ├── story.py
│   │   └── voice_chat.py
│   ├── protocol/
│   │   ├── __init__.py
│   │   ├── ctrl_parser.py
│   │   ├── sentence_splitter.py
│   │   └── messages.py
│   ├── data/
│   │   └── compliance_terms.txt
│   └── static/
│       ├── stage.html
│       ├── console.html
│       ├── favicon.svg
│       ├── assets/
│       └── demo/
├── stage-web/
│   ├── package.json
│   ├── pnpm-lock.yaml
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── stage.html
│   ├── console.html
│   ├── public/
│   │   ├── favicon.svg
│   │   └── demo/
│   │       ├── portrait.webp
│   │       └── avatar-idle.webm
│   └── src/
│       ├── main-stage.tsx
│       ├── main-console.tsx
│       ├── vite-env.d.ts
│       ├── types/
│       │   └── contract.ts
│       ├── hooks/
│       │   ├── useStageSocket.ts
│       │   ├── useAudioQueue.ts
│       │   └── useHardware.ts
│       ├── lib/
│       │   ├── api.ts
│       │   ├── base64.ts
│       │   ├── viseme.ts
│       │   └── stageClock.ts
│       ├── stage/
│       │   ├── LiveStage.tsx
│       │   ├── AvatarCanvas.tsx
│       │   ├── ProceduralAvatar.ts
│       │   ├── VrmRenderer.ts
│       │   ├── Live2DRenderer.ts
│       │   ├── ProceduralPuppet.ts
│       │   ├── RealtimeVideoCanvas.ts
│       │   ├── SubtitleOverlay.tsx
│       │   ├── ProductCard.tsx
│       │   ├── CouponBadge.tsx
│       │   ├── VoteOverlay.tsx
│       │   └── stage.css
│       └── console/
│           ├── ConsoleApp.tsx
│           ├── ConfigPanel.tsx
│           ├── HardwarePanel.tsx
│           ├── AvatarPanel.tsx
│           ├── ProductPanel.tsx
│           ├── StoryPanel.tsx
│           ├── DanmakuPanel.tsx
│           ├── OperatorPanel.tsx
│           ├── ScreenCapturePanel.tsx
│           └── console.css
├── desktop/
│   ├── package.json
│   ├── pnpm-lock.yaml
│   ├── tsconfig.json
│   ├── electron-builder.yml
│   ├── electron/
│   │   ├── main.ts
│   │   ├── preload.ts
│   │   ├── sidecar.ts
│   │   ├── screen-capture.ts
│   │   └── menu.ts
│   ├── renderer/
│   │   └── loading.html
│   └── build/
│       ├── icon.icns
│       ├── icon.ico
│       ├── icon.png
│       └── entitlements.mac.plist
├── deploy/
│   ├── workflows/
│   │   └── build-desktop.yml
│   └── scripts/
│       ├── prepare-static.mjs
│       ├── build-sidecar.sh
│       └── build-sidecar.ps1
└── models/
    ├── README.md
    ├── musetalk-mlx/
    │   └── manifest.json
    ├── onnx-coreml/
    │   └── manifest.json
    ├── musetalk-cuda/
    │   └── manifest.json
    ├── ditto-cuda/
    │   └── manifest.json
    └── onnx-directml/
        └── manifest.json
```

`backend/static/` 是 CI 构建产物，不提交到 Git。`models/` 下的真实权重不提交到 Git，只提交 `README.md` 与目录说明。

仓库中若仍存在 `deploy/workflows/cloud-build.yml`，它是旧流程，不得作为构建或发布依据。唯一有效工作流是 `deploy/workflows/build-desktop.yml`。

Vite 多页构建输出固定为：

```text
stage-web/dist/stage.html
stage-web/dist/console.html
stage-web/dist/favicon.svg
stage-web/dist/assets/
stage-web/dist/demo/
```

`stage.html` 与 `console.html` 是唯一规范 HTML 入口，两者必须同时存在。CI 将 `stage-web/dist/` 下的全部内容复制到 `backend/static/`，复制后再次校验两个入口；缺失任一入口时构建必须立即失败，不得生成替代入口、兼容重定向页或回退分支。PyInstaller 再把 `backend/static/` 打入 Sidecar。后端不得从 `stage-web/node_modules` 或源码目录直接读取前端文件。

### 6.2 模块职责

| 路径 | 唯一职责 |
| :--- | :--- |
| `backend/main.py` | FastAPI 应用工厂、生命周期、静态目录挂载、异常处理器；不写业务逻辑 |
| `backend/runtime.py` | 唯一的 `AppRuntime`：组装配置、存储、导演、服务与状态机；负责才艺/商品片段调度、活动片段状态与 `stage_clip` 广播；不得保留 `DirectorManager` 或第二套运行时 |
| `backend/schemas.py` | 所有 Pydantic 模型、枚举、请求/响应信封；字段以本文件为 Python 侧唯一来源 |
| `backend/config_store.py` | 配置与本地集合读取、原子写入、脱敏、默认值合并；承载 `AvatarStore`、`TalentsStore` 及既有集合 Store |
| `backend/services/hardware_detector.py` | 2.1 至 2.3 的硬件、加速器、权重探测 |
| `backend/services/real_avatar_engine.py` | 神经驱动生命周期、帧生成、驱动回退 |
| `backend/services/volcengine_tts.py` | 火山豆包 TTS WebSocket V3 双向流、PCM、时间戳、情绪映射 |
| `backend/services/llm_client.py` | OpenAI-compatible 多模态流式请求、`<ctrl>` 前缀约束、首 token 计时 |
| `backend/services/compliance_filter.py` | 3.6 的归一化、词库匹配、替换与日志 |
| `backend/services/danmaku_hub.py` | 9 个 `DanmakuPlatform`（`taobao`、`douyin`、`kuaishou`、`wechat_channels`、`jd`、`xiaohongshu`、`pinduoduo`、`bilibili`、`mock`）的连接器与平台元数据、P0/P1/P2 队列、TTL、平台去重 |
| `backend/services/stage_hub.py` | WebSocket 连接注册、角色路由、快照广播、背压 |
| `backend/services/audio_pipeline.py` | 切句、TTS 请求、音频块队列、打断清空、字幕同步 |
| `backend/services/screen_capture.py` | `backend_mss` 抓屏、缩放、帧差计算 |
| `backend/services/asset_store.py` | 上传校验、落盘、Live2D ZIP 解压、资产索引 |
| `backend/services/viewer_memory.py` | 有界、本地优先的观看者画像记忆、标签推断、持久化与删除 |
| `backend/directors/base.py` | 场景导演接口：`on_user_text`、`on_danmaku`、`on_screen_frame`、`on_story_vote`、`reset`；不承载应用运行时 |
| `backend/directors/ecommerce.py` | 商品 RAG、SKU 游标、断点续讲、价格防幻觉、展示/使用实演节拍与弹幕意图触发 |
| `backend/directors/gaming.py` | 抽帧触发、突变检测、看屏吐槽、低显存模式 |
| `backend/directors/story.py` | 章节/节拍、BGM 闪避、投票分支 |
| `backend/directors/voice_chat.py` | 连麦 VAD、打断、运营接管协同；仅在当前多模态 LLM 支持音频输入时启用 `viewer_mic`，否则保留 `operator_mic` 接管，不引入第三家 ASR API |
| `backend/protocol/ctrl_parser.py` | 3.4 的 `<ctrl>` 解析状态机 |
| `backend/protocol/sentence_splitter.py` | 3.5 的首句切分 |
| `backend/protocol/messages.py` | WebSocket 消息构造与校验，字段名与 5.3/5.4 完全一致 |
| `backend/routers/talents.py` | 4.6 的才艺 CRUD、预演、手动表演与停止端点；不复制调度逻辑 |
| `backend/routers/compliance.py` | 合规审计与延迟指标只读接口 |
| `backend/routers/templates.py` | 商品与故事模板的幂等种子接口 |
| `backend/routers/viewers.py` | 观看者列表、查询与删除接口 |
| `backend/routers/*.py` | 其余路径、请求校验、调用 service、返回统一信封；不复制业务逻辑 |
| `stage-web/src/types/contract.ts` | 本契约的 TypeScript 镜像；字段名保持 `snake_case` |
| `stage-web/src/hooks/useStageSocket.ts` | 单连接、重连退避、消息分发、ping/pong |
| `stage-web/src/hooks/useAudioQueue.ts` | WebAudio 队列、24kHz PCM 解码、打断清空 |
| `stage-web/src/stage/AvatarCanvas.tsx` | 按 `avatar_type`/`real_driver` 选择渲染器 |
| `stage-web/src/stage/RealtimeVideoCanvas.ts` | 零权重视频状态机、单图 2.5D 网格、`stage_clip` 双媒体层交叉淡入与 BGM 同步 |
| `stage-web/src/console/ConsoleApp.tsx` | 控制台布局与面板组合 |
| `desktop/electron/main.ts` | 单实例、窗口、菜单、权限、应用生命周期 |
| `desktop/electron/sidecar.ts` | 启动、健康轮询、优雅关闭、日志重定向 |
| `desktop/electron/preload.ts` | `contextBridge` 暴露最小 API |
| `desktop/electron/screen-capture.ts` | `desktopCapturer` 抓屏、缩放、帧差、`screen_frame` 发送 |
| `desktop/electron-builder.yml` | macOS arm64 与 Windows x64 的打包目标与资源拷贝 |
| `deploy/workflows/build-desktop.yml` | 唯一 GitHub Actions 双平台构建与发布流水线 |

### 6.3 导入与依赖边界

`stage-web` 契约登记的运行时依赖以源码实际导入为准：

| 依赖 | 职责 |
| :--- | :--- |
| `react` | 控制台与舞台组件、Hooks |
| `react-dom` | 两个页面入口的 React 根节点 |
| `three` | VRM 与程序化 3D 形象渲染 |
| `@pixiv/three-vrm` | VRM 加载、规范化与骨骼/表情控制 |

未在源码中实际导入的包不得登记为运行时依赖，也不得为假设中的未来功能加入新包。

1. `backend/` 不得导入 `stage-web/` 或 `desktop/` 的任何模块。
2. `stage-web/` 不得直接导入 Node.js、Electron 或 Python 模块。需要桌面能力时，只通过 `window.personacast` 调用 preload 暴露的接口。
3. `desktop/` 不得包含业务状态机、导演逻辑、API Schema 或数据库读写。
4. `deploy/` 只允许构建、复制、打包与发布脚本，不得改写源码语义。
5. Python 内部统一使用 `backend.*` 绝对导入；禁止跨顶层目录的相对导入。
6. `stage-web` 使用 `@/` 别名指向 `src/`；组件文件使用 PascalCase，工具与 Hook 使用 camelCase。
7. `contract.ts` 与 `schemas.py` 由人工同步，不引入代码生成器；修改任一字段必须在同一个 PR 内同时修改两者和本契约。
8. 禁止在 `backend/`、`stage-web/`、`desktop/` 下创建 `tests/`、`__tests__/`、`*.test.ts`、`*.spec.ts` 或 Mock 测试夹具。

### 6.4 GitHub Actions 双平台构建契约

唯一工作流：`deploy/workflows/build-desktop.yml`

触发：

- `push` 到 `main`
- `push` 标签 `v*`
- `pull_request`
- `workflow_dispatch`

运行环境：

| 项目 | 固定值 |
| :--- | :--- |
| Python | `3.11` |
| Node.js | `22` |
| pnpm | `9` |
| macOS Runner | `macos-15`，目标 `arm64` |
| Windows Runner | `windows-latest`，目标 `x64` |

Job 1：`verify-and-prepare`，`ubuntu-latest`

```text
actions/checkout@v4
actions/setup-python@v5 -> 3.11
pip install --no-cache-dir -r backend/requirements.txt
python -m compileall -q backend
actions/setup-node@v4 -> 22
pnpm/action-setup@v4 -> 9
pnpm --dir stage-web install --frozen-lockfile
pnpm --dir stage-web typecheck
pnpm --dir stage-web build
pnpm --dir desktop install --frozen-lockfile
pnpm --dir desktop typecheck
上传 stage-web-dist：stage-web/dist
```

Job 2：`package-macos`，`macos-15`

```text
actions/checkout@v4
actions/setup-python@v5 -> 3.11
pip install --no-cache-dir -r backend/requirements.txt -r backend/requirements-macos.txt
下载 stage-web-dist 并复制到 backend/static
pyinstaller --clean --noconfirm backend/personacast-backend.spec
actions/setup-node@v4 -> 22
pnpm/action-setup@v4 -> 9
pnpm --dir desktop install --frozen-lockfile
pnpm --dir desktop exec electron-builder --mac --arm64
上传 PersonaCast-macOS-arm64
```

Job 3：`package-windows`，`windows-latest`

```text
actions/checkout@v4
actions/setup-python@v5 -> 3.11
pip install --no-cache-dir -r backend/requirements.txt -r backend/requirements-windows.txt
下载 stage-web-dist 并复制到 backend/static
pyinstaller --clean --noconfirm backend/personacast-backend.spec
actions/setup-node@v4 -> 22
pnpm/action-setup@v4 -> 9
pnpm --dir desktop install --frozen-lockfile
pnpm --dir desktop exec electron-builder --win --x64
上传 PersonaCast-Windows-x64
```

Job 4：`release`，`ubuntu-latest`，仅标签 `v*`

```text
下载 macOS 与 Windows 构建产物
生成 SHA256SUMS.txt
使用 GitHub Release 附加全部安装包与校验文件
```

构建产物固定命名：

| 平台 | 文件 |
| :--- | :--- |
| macOS arm64 | `PersonaCast-macOS-arm64.dmg` |
| macOS arm64 | `PersonaCast-macOS-arm64.zip` |
| Windows x64 | `PersonaCast-Windows-x64-Setup.exe` |
| Windows x64 | `PersonaCast-Windows-x64-Portable.exe` |
| 校验 | `SHA256SUMS.txt` |

PyInstaller 契约：

1. 使用 `backend/personacast-backend.spec`，`onedir` 模式，产物名 `personacast-backend`。
2. `datas` 必须包含 `backend/static` 与 `backend/data/compliance_terms.txt`。
3. `hiddenimports` 必须包含 Uvicorn 的动态导入模块与当前平台可用的 ONNX Runtime provider。
4. 产物目录为 `backend/dist/personacast-backend/`。

平台运行时依赖：

| 文件 | 内容 |
| :--- | :--- |
| `backend/requirements.txt` | FastAPI、Uvicorn、Pydantic、httpx、websockets、python-multipart、psutil、mss、Pillow、platformdirs |
| `backend/requirements-macos.txt` | `mlx` 与 `onnxruntime`，提供 MLX 与 CoreMLExecutionProvider |
| `backend/requirements-windows.txt` | `onnxruntime-directml`，提供 DirectMLExecutionProvider |

默认 Windows 安装包内置 DirectML，保证 NVIDIA、AMD、Intel 都能开箱使用 `onnx-directml`。`musetalk-cuda` 与 `ditto-cuda` 是可选 CUDA 运行时构建：把 `onnxruntime-gpu` 打入 Sidecar 后，`hardware_detector` 才会报告 `cuda` 并把对应驱动加入 `available_drivers`。默认包不混装 `onnxruntime-directml` 与 `onnxruntime-gpu`，避免 provider 包冲突。

Electron Builder 契约：

1. `extraResources` 把 `../backend/dist/personacast-backend` 复制到 `resources/backend`。
2. macOS 目标：`dmg`、`zip`，`arch: arm64`。
3. Windows 目标：`nsis`、`portable`，`arch: x64`。
4. `files` 只包含 `electron/`、`renderer/`、`package.json` 与生产依赖。
5. 不把 `stage-web/node_modules`、`backend/.venv`、模型权重或测试文件打进安装包。

签名与公证：

- CI 中存在 `CSC_LINK`、`CSC_KEY_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID` 时，macOS 执行签名与公证。
- 不存在上述 Secrets 时，产物为未签名开发包，仍可作为 CI 验证工件；不得把未签名包标记为正式发布。
- Windows 存在 `WIN_CSC_LINK` 与 `WIN_CSC_KEY_PASSWORD` 时执行 Authenticode 签名。

### 6.5 禁止的替代实现

并行工作者不得引入以下内容：

1. 第二套 WebSocket 端点、REST 别名或字段命名映射层。
2. 任何本地依赖安装、前端打包、PyInstaller 或 Electron 打包命令。
3. 任何单元测试、集成测试、Mock 测试套件或覆盖率配置。
4. 任何云端 GPU 实例、第三方数字人 SaaS、云端无头浏览器推流脚本。
5. 任何硬编码密钥、令牌、Cookie 或真实用户数据。
6. 任何与本契约冲突的旧架构名称、旧驱动名或旧 URL，包括 `DirectorManager`、运行时代理别名和替代 HTML 入口。

### 6.6 交付完成定义

一个实现任务只有同时满足以下条件才算完成：

1. 改动严格落在任务指定的文件范围内。
2. `backend/schemas.py`、`stage-web/src/types/contract.ts` 与本契约字段完全一致。
3. GitHub Actions `verify-and-prepare` 通过。
4. 对应平台的 `package-macos` 或 `package-windows` 通过，产物可启动。
5. 不新增测试文件、不引入本地构建、不泄露密钥。
6. 变更说明明确指出影响面、验证结果与未覆盖项。

## 7. V4.0 运行时增强摘要

V4.0 在 Contract `v1.0.0` 的既有语义内强化长时间直播稳定性，不新增 REST 或 WebSocket 端点，不引入字段别名、兼容 Shim 或第二套执行入口。

### 7.1 Backend

- LLM HTTP 连接池持久复用，配置保存后热更新下一次请求参数，无需重启 Sidecar。
- 流式响应中的 `<think>...</think>` 推理片段在进入字幕与 TTS 前过滤，不对外输出。
- 对话按直播模式维护有界多轮记忆，跨模式隔离，避免上下文无限增长。
- `AudioPipeline` 使用取消安全队列与并发串行化，旧 utterance 在打断后不再输出音频。

### 7.2 Stage/Web

- VRM 根据头部骨骼与 `THREE.Box3` 包围盒自动完成半身构图，适配不同身高的模型。
- WebGL 上下文丢失与恢复有明确处理路径，舞台不因驱动重置而永久黑屏。
- WebSocket 心跳增加 pong 超时判定并触发重连，覆盖半开连接。
- 舞台浮层计时器在卸载与切换时清理，避免重复计时与过期回调。
- React 根节点使用 `ErrorBoundary` 隔离渲染异常，保留可恢复的舞台壳层。

### 7.3 Desktop

- Electron renderer 通过 `proxy-bypass-list` 绕过本机回环代理；Sidecar 的 `NO_PROXY` 与 `no_proxy` 合并回环条目，同时保留外部 HTTPS 代理配置。
- 新增无边框透明置顶桌面挂件舞台，快捷键 `CmdOrCtrl+Shift+T`。
- 舞台预览支持置顶切换，快捷键 `CmdOrCtrl+Shift+A`。

## 8. V5.0 导播台与多功能工作台升级

V5.0 在 Contract `v1.0.0` 上增量加入导播台与 AI 交互工作台能力，不引入字段别名、兼容 Shim 或第二套执行入口。会话对话与历史接口见 4.3.5.1 到 4.3.5.3。

### 8.1 顶部导播条

- 提供 4 模式分段切换栏：电商带货（`ECOMMERCE`）、游戏陪玩（`GAMING`）、深夜故事（`STORY`）、语音连麦（`VOICE_CHAT`）。
- 提供直播实时计时器，随活动会话推进计时。
- 常驻紧急硬打断按钮，与全局快捷键 `Cmd/Ctrl+Shift+X` 同步。

### 8.2 总览工作台

- 内置实时 AI 对话输入框，对接 `POST /api/session/chat`。
- 多轮记忆面板支持查看与清空，分别对接 `GET /api/session/history` 与 `DELETE /api/session/history`，可按模式清理或全量清空。
- 提供一键启动透明桌面挂件舞台的入口。

### 8.3 形象面板

- 情绪与动作标签使用全中文名称选择。
- 提供构图缩放与 X/Y 偏移滑块调节。
- 支持开播前本地实时预览。

### 8.4 弹幕面板

- 支持按优先级（`P0`、`P1`、`P2`）与关键词实时筛选弹幕。
- 支持对单条弹幕一键发起 AI 回复。

### 8.5 人工接管面板

- 提供定时暖场话术轮播器，按设定周期触发暖场播报。
- 提供快捷键速查条。

## 9. V6.0 多电商平台接入与竖屏直播升级

V6.0 在 Contract `v1.0.0` 内扩展弹幕平台矩阵与竖屏电商舞台，不引入字段别名、兼容 Shim 或第二套执行入口。

### 9.1 平台矩阵与三轨接入

- `DanmakuPlatform` 统一为 `taobao`、`douyin`、`kuaishou`、`wechat_channels`、`jd`、`xiaohongshu`、`pinduoduo`、`bilibili`、`mock` 9 个值；不同平台可并发连接，每个平台最多一个活动连接。
- 接入覆盖原生直连、通过 `bridge_ws_url` 连接外部 WebSocket 采集器、官方中控台 Userscript / 浏览器控制台脚本经 Webhook 回传三条轨道。
- `GET /api/danmaku/platforms` 返回平台元数据、合规提示、推荐画幅、接入轨道与连接状态；`GET /api/danmaku/bridge-script/{platform}` 返回可直接安装或执行的平台桥接脚本。

### 9.2 下单播报与商品关联

- `DanmakuEventType` 统一为 `chat`、`gift`、`superchat`、`join`、`order`、`like`；省略 `priority` 时，`gift` / `superchat` / `order` 默认 `P0`，`chat` 默认 `P1`，`join` / `like` 默认 `P2`（高频 `join` / `like` 在 `P2` 窗口内聚合，避免刷屏）。
- `order` 可携带 `product_name`，让带货导演立即播报成单并衔接对应商品讲解；`join` / `like` 进入聚合窗口，避免低价值高频事件打断主播。

### 9.3 竖屏电商舞台与合规角标

- `layout=portrait` 启用 `1080×1920`（9:16）竖屏电商舞台；省略时保持 `1920×1080`（16:9）横屏。
- `ai_badge=1|0` 控制“AI 虚拟主播” / compliance indicator 合规角标；竖屏默认开启，横屏默认关闭，显式查询参数覆盖默认值。
- OBS 竖屏浏览器源地址为 `http://127.0.0.1:8765/stage?transparent=1&layout=portrait`，使用 `60fps` 与透明背景。

## 10. V7.0 音视频体验与桌面规范升级

V7.0 在 Contract `v1.0.0` 内补齐本机音频路由、舞台交互、无画面弹幕回复与桌面图标规范，不引入字段别名、兼容 Shim 或第二套执行入口。

### 10.1 系统音频输出与虚拟声卡路由

- 枚举真实系统音频输出设备，并通过 `AudioContext.setSinkId` 将音频输出路由到所选设备。
- 支持选择 `BlackHole`（macOS）或 `VB-Cable`（Windows）虚拟音频线，供 OBS 等外部软件采集。

### 10.2 总览舞台监听与语音连麦

- 总览页直播舞台提供监听静音/取消静音开关，只控制本机监听，不改变直播输出。
- 提供直达语音连麦的麦克风输入入口，采集音频进入现有语音连麦链路。

### 10.3 `GamingDirector` 无画面弹幕回复

- `GamingDirector` 在屏幕采集未产生活动画面帧时仍可响应弹幕并生成回复，不因画面缺失中断文字互动。

### 10.4 桌面图标规范

- `deploy/scripts/generate-icons.mjs` 按 macOS HIG 以 `824/1024` 内容比例生成 Dock 图标，保留四边透明安全边距与轻微投影；macOS 主图用于生成 `icon.icns` 与 `512×512` 的 `icon.png`。
- Windows ICO 主图使用 `0.92` 内容比例且不添加投影，再缩放输出 `256`、`48`、`32`、`16` 四种尺寸。

## 11. V8.0 OpenAI 全兼容生态增强与内置图解教程

V8.0 在 Contract `v1.0.0` 内增强 OpenAI-compatible 服务接入与内置图解教程，不引入字段别名、兼容 Shim 或第二套执行入口。

### 11.1 OpenAI 全兼容服务商预设与实时模型发现

- 提供 8 个一键服务商预设：`OpenAI`、`DeepSeek`、`阿里云百炼 DashScope`、`火山方舟 Volcengine Ark`、`硅基流动 SiliconFlow`、`智谱 BigModel`、`OpenRouter`、`本地 Ollama`。
- 通过 `POST /api/config/models` 实时发现可用模型；调用 `/models` 或 `/chat/completions` 前自动去除基础地址尾部 `/` 与误填的 `/chat/completions` 或 `/models` 后缀。
- `127.0.0.1` 与 `localhost` 上的 Ollama、LM Studio、vLLM 等本机 OpenAI-compatible 服务支持无密钥运行；密钥为空时省略 `Authorization` 头。
- 含图片负载的多模态请求收到 HTTP `400` 或 `422` 时，自动改用纯文本负载重试一次，兼容非视觉模型。
- `POST /api/config/test` 返回脱敏中文诊断，区分无效密钥、模型不存在、速率限制、本机服务拒绝连接与超时，不暴露原始密钥或堆栈。

### 11.2 内置交互式图解教程中心（GuidePanel）

控制台内置 `GuidePanel` 图解教程中心，以可交互图示说明开播链路与关键配置：

1. 5 步端到端开播流程图：配置 API → 选形象 → 选模式开播 → 接入平台/OBS → 实时互动。
2. Live Companion / OBS 窗口采集与虚拟音频路由图，标明 `BlackHole` / `VB-Cable` 的音频走向。
3. `9:16` 竖屏电商安全区图，标出 `1080×1920` 画幅中顶部状态与 AI 角标、中部数字人与字幕及商品卡、底部弹幕与购物车避让区域。
4. 三轨弹幕接入架构图：原生直连、外部 WS 采集器、官方中控台桥接脚本 Webhook。
5. 交互式按键速查表，覆盖 `Cmd/Ctrl+Shift+X`、`Cmd/Ctrl+Shift+T`、`Cmd/Ctrl+Shift+A` 等快捷键。

## 12. V9.0 极简向导式设置中心与预置形象演播台重构

V9.0 在 Contract `v1.0.0` 内重构控制台设置中心与形象面板，不引入字段别名、兼容 Shim 或第二套执行入口；新增 `POST /api/config/tts/probe`（见 4.3.3.2），并让 `POST /api/config/test` 支持未保存草稿覆盖（见 4.4.1）。

### 12.1 Cherry Studio 风格 4 标签页极简设置中心

- 设置中心收敛为 4 个标签页：`LLM`、`语音 TTS`、`主播人设`、`系统与音频`；每页只呈现当前主题的字段与预设，不改变 4.2.7 的 `Config` 结构。
- 底部固定（sticky）保存栏展示未保存修改（dirty state），提供「保存设置」（`PUT /api/config`）与「测试当前草稿」（`POST /api/config/test`）；草稿覆盖仅用于本次测试，不写入 `config.json`。
- OpenAI-compatible 中继支持 key-only 自动发现：`POST /api/config/models` 实时发现模型，基础地址省略 `/v1` 时按 4.3.3.1 自动回退；草稿 `base_url` 与已保存地址同源且未提供新密钥时复用已保存 `llm.api_key`，跨源时不复用。
- 火山引擎 TTS 通过 `POST /api/config/tts/probe` 仅凭 `app_id` 与 `access_token` 自动探测已授权的 `resource_id` 与可用 `voice_type`；`cluster` 可选且允许留空，V3 双向流式使用官方 `BidirectionalTTS` `req_params`（`speaker`、`audio_params`、可选 `emotion` / `additions`）。

### 12.2 Amica / AIRI 风格双栏预置形象演播台

- 形象面板重构为双栏 `Avatar Studio`：左栏为预置形象库、视觉控制、缩放/位置变换滑块与可折叠的高级多状态视频槽位；右栏为吸顶（sticky）的实时交互预览与情绪/动作测试器。
- 内置 3 套开箱即用、无需手动上传即可测试的预置形象，分别覆盖 3D VRM、2D Live2D 与 Photorealistic 真人形象，沿用 2.4 至 2.7 的渲染驱动与零权重能力。
- 情绪/动作测试器复用现有 `PUT /api/avatar` 与 WebSocket 舞台协议驱动预览，不新增第二套形象状态或旁路协议。

## 13. V11.0 一键选软件开播中心与真实棚拍数字人资产

### 13.1 一键选软件开播中心（V11.0）

- `GET /api/system/broadcast-apps` 自动检测 6 个允许列表直播软件（抖音直播伴侣、OBS Studio、快手直播伴侣、微信视频号助手、淘宝直播、哔哩哔哩直播姬）以及 macOS `BlackHole` / Windows `VB-Cable` 虚拟音频设备，并返回布局、模式与采集方式推荐。
- `POST /api/system/broadcast-apps/prepare` 更新 PersonaCast 的 OBS 画布尺寸与透明配置，切换请求指定或应用推荐的导演模式，按需启动会话，并尝试启动允许列表内的本机应用。该端点不写 OBS profile 或 Scene Collection；会话与模式变更统一经过 `AppRuntime`。
- `POST /api/system/broadcast-apps/obs/connect` 通过 OBS Studio 28+ 的 obs-websocket v5 幂等确保 `PersonaCast 直播间` 与 `PersonaCast 直播舞台` Browser Source 已配置，并把该场景切成当前 Program 场景。连接固定回环地址，可使用 OBS WebSocket 密码认证；密码不写入配置、不记录日志、不返回客户端。
- 桌面端通过 `PersonaCastBridge.openStageWindow(options?)` 创建或聚焦专用 `PersonaCast 直播舞台` 窗口，按 `landscape` 16:9 / `portrait` 9:16 调整画幅并传递匹配的 `layout` 与可选 `ai_badge`；准备完成后将规范舞台地址复制到剪贴板，供外部直播软件或浏览器源使用。
- `GET /api/system/broadcast-apps/obs-scene` 导出可直接导入 OBS Studio 的 Scene Collection JSON，内含 `60fps`、透明 CSS 与匹配横竖屏地址的 `PersonaCast 直播舞台` 浏览器源，供 WebSocket 接通失败时人工导入。没有受支持官方控制接口的其他 companion 仍按开播指引手动添加舞台或窗口采集。

### 13.2 真实棚拍、二次元 2D 与 3D VRM 内置演示资产（V10.0）

- 以真实棚拍风格人像替代方块占位形象，内置 `stage-web/public/demo/portrait.webp`、`real-ecommerce.webp`、`real-male.webp`、`real-story.webp` 4 套真人预置，以及 `anime-2d.webp` 二次元 2D 插画与 `seed-san.vrm` 内置 3D VRM 模型，全部开箱即用且无需下载权重。
- 上述资产统一通过 `/demo/*` 提供，并设置 `Cache-Control: no-cache`，确保升级后及时取得新版本；同步完成全控制台对称布局打磨与 Live2D 眨眼网格纵向衰减修复。

## 14. V12.0 全自动真人演艺（跳舞/才艺）与商品展示/使用实演导演

V12.0 在 Contract `v1.0.0` 内新增才艺库、全自动商品实演导演与 `stage_clip` 舞台片段协议。唯一调度入口仍为 `AppRuntime`，唯一舞台片段出口仍为 `/ws/stage`，不引入第二套媒体播放器、旁路 WebSocket 或并行运行时。

### 14.1 商品展示与使用实演导演

- `Product`、`ProductCreateRequest` 与 `ProductUpdateRequest` 增加可选 `showcase_video_url` 与 `usage_video_url`。字段省略时按 4.2.3 与 4.3.8 的创建、更新语义处理；空字符串表示该桥段未配置，导演直接跳过，不生成占位片段、不阻断当前讲解。
- `ECOMMERCE` 导演按商品讲解阶段触发实演：`痛点开场`、`性价比对比`、`限时促单` 可播放 `showcase_video_url`，`核心体验` 可播放 `usage_video_url`；观众在弹幕中要求“展示、看看、细节、材质、颜色”等时也可触发展示片段，要求“怎么用、试用、演示、实测、上身”等时触发使用片段。
- 当前商品存在对应 URL 时，导演通过统一 `stage_clip` 广播 `category="showcase"` 或 `"usage"`；没有对应 URL 时不广播片段，继续原有讲解或才艺调度。商品片段固定使用 `clip_id="product:<product_id>:<kind>"`、`bgm_url=""`、`loop=true`、`duration_sec=null`，标题分别为“展示商品 · 商品名”和“实测使用 · 商品名”。
- `RealtimeVideoCanvas` 以 `250ms` 交叉淡入商品片段，视频层静音并位于字幕、商品卡与合规角标之下。片段保持循环，直到下一条 `stage_clip.active=true` 替换、`POST /api/talents/stop` 清除、会话停止或模式切换；停止时同步停止独立 BGM 并恢复当前形象。
- 商品更新不追改已经广播的活动片段，后续讲解使用新 URL；删除商品记录也不会隐式改写已发送的片段。加载失败或格式不受支持只显示舞台媒体错误并保留当前形象，不阻断商品讲解与 `product_update` 广播。

### 14.2 弹幕与礼物触发的跳舞/才艺表演

- 自动触发仅在会话状态为 `RUNNING` 时生效，且只读取未被丢弃的 `danmaku_event`。`gift` 与 `superchat` 先检查 `trigger_on_gift` 和单次 `gift_value >= min_gift_value`；不累计跨事件礼物。未命中礼物规则时，再以去除首尾空白并转为小写后的 `text` 包含匹配任一 `trigger_keywords`。
- 只有 `enabled=true` 且类别属于 `dance`、`gesture`、`showcase`、`usage` 的 Talent 参与自动匹配；`idle` 与 `talk` 仅由导演或人工选择。手动 `perform` 与 `preview-clip` 不受自动匹配类别、启用状态或冷却限制。
- 调度优先级固定为：人工 `perform`/`preview-clip` > 礼物/醒目留言阈值 > 关键词。自动调度对同一 Talent 采用 `30s` 冷却，冷却从自动片段成功广播时开始；人工操作不占用自动冷却。多个候选同级时按 `talents.json` 列表顺序选择第一个，不随机挑选。
- 同一事件同时满足礼物与关键词规则时只执行一次，礼物候选优先。无活动片段时开始最高优先级候选；已有自动片段时，同级或更低优先级事件不打断，人工操作始终替换当前片段。冷却与优先级是 `AppRuntime` 的运行状态，不写回 `talents.json`。
- 自动表演只通过 `stage_clip` 生效，不绕过统一协议直接操作 `<video>` 或音频节点。停止、替换、会话停止与模式切换均发送新的 `stage_clip.active=true` 或 `active=false`，由同一舞台生命周期停止旧视频与 BGM。
- `bgm_url` 非空时，独立 BGM 播放器随活动片段启停并循环，片段视频保持静音；`bgm_url=""` 时不播放片段 BGM。`loop` 由发送的片段决定：手动 Talent 表演在 `idle`/`talk` 类别下为 `true`，其他类别默认 `false`，预演与商品片段按请求或调度器给定值执行。

### 14.3 持久化默认真人形象

- `AvatarStore` 使用 `<data_dir>/avatar.json` 保存单个完整 `AvatarState`。首次启动或文件不存在时固定返回 4.2.2 的 `real_human` 默认值，`real_driver="realtime-video-canvas"`，`model_url="http://127.0.0.1:8765/demo/real-ecommerce.webp"`，不得再默认退回 `vrm`。
- `PUT /api/avatar` 先完成驱动可用性、媒体关系与渲染能力校验，再应用运行时并原子写入 `avatar.json`；写入失败必须返回错误且不能把未持久化的状态报告为成功。下次启动读取该文件恢复上次有效选择。
- `avatar.json` 损坏时明确报错并保留原文件，不静默覆盖。`AvatarStore` 只保存用户选择的形象，不保存会话状态、视频片段或临时表演进度。

### 14.4 竖屏舞台无重叠浮层布局

竖屏舞台使用 `1080×1920` 逻辑坐标，左右安全边距固定 `54px`。形象与 `stage_clip` 位于基础视觉层；商品卡、字幕、弹幕、优惠券与顶部状态使用独立占位带，相邻浮层带之间至少保留 `16px` 间隔。实际视口缩放必须整体等比缩放这些坐标。

| 占位带 | 纵坐标 | 最大范围与规则 |
| :--- | :--- | :--- |
| 顶部状态带 | `0–230` | 品牌、直播状态、AI 合规角标与实演标题胶囊；不得进入商品卡或字幕带 |
| 基础视觉带 | `165–1245` | `RealtimeVideoCanvas` 的形象或片段层；`object-fit: cover`，浮层可以叠加但不得改变其基准位置 |
| 弹幕/优惠券带 | `1199–1295` | 与商品卡至少间隔 `19px`；两者同时出现时按 `24px` 间距分成左右两列，每列最大宽度 `474px` |
| 商品卡带 | `1314–1490` | 左右边距 `54px`，高度固定上限 `176px`；标题最多两行，超出省略 |
| 字幕带 | `1534–1824` | 居中最大宽度 `972px`，最大高度 `290px`；与商品卡至少间隔 `44px`，内容只在本带内换行或裁切 |
| 底部状态带 | `1824–1888` | 仅预览状态、音频启用与提示信息；不得与字幕重叠 |

投票与告警使用顶部临时浮层区，不得到达商品卡带。商品卡、字幕、弹幕、优惠券、投票与告警必须使用互不重叠的占位规则；不得通过负边距、动态高度或绝对定位把字幕压到商品卡上。`stage_clip` 位于形象层之上、所有文字与卡片浮层之下，因此视频切换、循环与恢复形象时，字幕、商品卡与合规角标保持原位且始终可读。

## 15. V13.0 LiveTalking WebRTC GPU 引擎、演播室氛围包装与本机弹幕规则中控

V13.0 继续使用 Contract `v1.0.0`、唯一 `AppRuntime` 与 `127.0.0.1:8765` 本机 Sidecar。新增能力都是可选增强：PersonaCast 默认仍不要求下载权重、不要求本机或云端 GPU，外接引擎关闭或不可用时继续使用本地形象渲染路径。

### 15.1 外接 GPU 全身真人 WebRTC 引擎

- `live_engine` 的字段集合固定为 `enabled: boolean`（默认 `false`）、`provider: "livetalking"`（默认 `"livetalking"`，唯一允许值）、`base_url: string`（0 到 500 字符，默认 `"http://127.0.0.1:8010"`）与 `push_audio: boolean`（默认 `true`）。`enabled=false` 时不启动外接连接；`push_audio=true` 且存在活动外接会话时，`AppRuntime` 将合成 PCM 音频推送至 LiveTalking；`base_url` 为空字符串时实际调用回退 `"http://127.0.0.1:8010"`。
- 浏览器只请求本机 Sidecar，由 `AppRuntime` 统一代理 `POST /api/live-engine/probe`、`POST /api/live-engine/offer` 与 `POST /api/live-engine/interrupt`，不直接跨域访问 GPU Worker，也不新增第二套导演、会话状态机或旁路 WebSocket。
- `probe` 可携带本次 `base_url` 草稿覆盖（最多 500 字符），省略时使用已保存的 `config.live_engine.base_url`；响应 `data` 为 `{ reachable, base_url, latency_ms, message }`，其中 `latency_ms` 为 `integer | null`。`offer` 接收 `{ sdp, type?, base_url? }` 并返回 `{ sdp, type, sessionid }`，其中 `sessionid` 为整数。
- `interrupt` 无请求参数，响应 `data` 固定为 `{ interrupted: boolean, sessionid: integer | null }`；没有活动外部会话时返回 `interrupted=false`、`sessionid=null`，仍保持 `200` 幂等。
- 外接引擎不可用、握手失败或流中断时，舞台保留本地形象渲染，字幕、商品卡、弹幕与舞台协议不另开旁路。
- 一键部署套件位于 `deploy/gpu-worker/`：`README.md` 说明 Windows NVIDIA、AutoDL / 恒源云、权重与动作素材准备；`docker-compose.livetalking.yml` 提供单卡 CUDA Compose 服务；`start-livetalking.sh` 负责路径兼容、动作配置检测、参数校验与 `--transport webrtc` 启动。

### 15.2 演播室氛围包装（`stage_decor`）

- `stage_decor` 的字段集合固定为 `background_preset`、`background_url`、`particle_effect`、`banner_enabled`、`banner_title`、`banner_subtitle` 与 `vignette_glow`。
- `background_preset` 使用 `"none" | "studio_warm" | "moonlight_sea" | "cyber_neon" | "cozy_radio" | "custom"`，默认 `"studio_warm"`。选择 `"custom"` 时使用 `background_url`；`background_url` 为 `AvatarMediaUrlOrEmpty` 字符串，默认 `""`，空字符串或 `http://127.0.0.1:8765/media/`、`http://127.0.0.1:8765/demo/` 或 `https://` 开头的 URL。
- `particle_effect` 使用 `"none" | "starlight" | "warm_dust"`，默认 `"starlight"`。`banner_enabled` 控制主题横幅，默认 `false`；标题与副标题分别来自 `banner_title`（最多 60 字符，默认 `""`）与 `banner_subtitle`（最多 100 字符，默认 `""`）；`vignette_glow` 控制柔光暗角，默认 `true`。
- 背景、粒子与暗角层位于基础形象层下方，主题横幅位于上方文字浮层；装饰层不得侵入 14.4 的商品卡、字幕、弹幕/优惠券等安全带，也不得接收指针事件。OBS `transparent=1` 模式在 `background_preset="none"` 或未配置自定义背景时保持透明。

### 15.3 本机弹幕规则中控、AI 预算护栏与实时统计

- `danmaku_rules` 是 `DanmakuQuickRule[]`，默认 `[]`。每条规则只包含 `id: string`（1 到 64 字符）、`keywords: string[]`（默认 `[]`，每项 1 到 32 字符）、`reply_text: string`（1 到 300 字符）、`talent_id: string | null`（最多 64 字符，默认 `null`）与 `enabled: boolean`（默认 `true`）；`enabled` 控制是否启用，`keywords` 承载触发关键词，`reply_text` 承载回复内容，`talent_id` 可绑定 Talent 或为 `null`。
- `danmaku_ai_budget` 是 `0` 到 `10000` 的整数，默认 `0`。`0` 表示不限 AI 回复数；`> 0` 表示 AI 回复总数上限。
- `GET /api/danmaku/stats` 返回 `data.stats` 对象，字段固定为 `total_danmaku`、`total_joins`、`welcomed_count`、`replied_count`、`local_rule_hits`、`ai_reply_count` 与 `ai_budget`。`POST /api/danmaku/stats/reset` 请求无参数，清零统计计数并返回携带当前 `ai_budget` 的同一 `stats` 结构。
- 统计重置不修改 `config.json` 中的 `danmaku_rules` 或 `danmaku_ai_budget`，也不删除观众记忆。

### 15.4 V14.0 实时状态、全身动作控制与一键部署套件

- 新增 `GET /api/live-engine/status`（4.7.6），返回 `enabled`、`base_url`、`push_audio`、`active_sessionid`、`current_audiotype` 与 `speaking`，用于判断外接 LiveTalking 会话是否活动及当前动作。
- 新增 `POST /api/live-engine/action`（4.7.7），通过统一 `AppRuntime` 把 `audiotype` 与 `reinit` 桥接到 LiveTalking `/set_audiotype`；没有活动外接会话时返回 `200` 与 `applied=false`，非法动作编号返回 `400 INVALID_ARGUMENT`。
- `TalentClip` 增加可选 `livetalking_audiotype`（`integer | null`，默认 `null`，非空范围 `0..99`）；纯 GPU 才艺可令 `video_url=""`，但 `video_url` 与 `livetalking_audiotype` 至少提供一项；外接 LiveTalking 会话活动时，表演已绑定该字段的才艺会同步触发对应全身动作，`PUT /api/talents/{talent_id}` 传 `null` 可清除绑定，前提是保留非空 `video_url`。
- `deploy/gpu-worker/` 的 V14.0 一键部署套件新增 `prepare-videos.sh`、`oneclick-autodl.sh` 与 `oneclick-windows.ps1`：统一完成主头像生成、编号动作视频抽帧、16kHz 音频或静音轨生成、`custom_video.json` 写入、显存选型、镜像源、权重检查/下载与 LiveTalking 启动；`README.md` 同步三步开播与连接地址说明。

### 15.5 V15.0 知识库、自动直播审核与精简控制台

- 知识库零依赖 RAG：`knowledge.json` 中的启用条目经本地检索后注入 LLM 提示词，为直播问答提供事实锚点，减少幻觉；知识条目通过 `GET/POST /api/knowledge`、`PUT/DELETE /api/knowledge/{entry_id}` 与 `POST /api/knowledge/seed` 管理。
- 自动直播审核器：`live_moderator` 支持带冷却的自动欢迎、按礼物价值阈值与模板触发的感谢，以及按 `blocked_keywords`、`blocked_users` 过滤并返回 `"blocked"` 丢弃原因的反骚扰机制。
- 动态自定义违禁词：`custom_banned_words` 与内置合规词库共同参与字幕和 TTS 前的过滤，适配行业与房间规则。
- 精简 8 项控制台导航：移除冗余的 `HardwarePanel` 与 `GuidePanel`，保留核心直播工作流。

### 15.6 V16.0 Broadcast Studio Pro 演播室视觉重构、实时监控告警、人工交接队列与自动复盘报告

- **Broadcast Studio Pro 深色专业演播室设计系统重构**：统一深色控制台视觉层级、高对比度演播状态指示、专业导播信息密度与视觉规范，不改变本地回环拓扑与单一 `AppRuntime`。
- **实时监控与告警时间线（`Monitor.watch()`）**：通过 `GET /api/monitor/status` 提供实时链路健康、延迟遥测与分级告警时间线（`info` / `warning` / `critical`），并支持 `POST /api/monitor/alerts/clear` 清空告警。
- **人工交接队列（`ManualHandoff`）**：将需要运营人工跟进的高意向、复杂售后或待接管弹幕归集至交接队列，通过 `GET /api/handoffs` 查看并用 `DELETE /api/handoffs/{handoff_id}` 核销处理。
- **自动场次复盘报告与 Markdown 导出（`Review.report()`）**：基于会话运行与互动统计自动生成复盘报告并持久化至 `<data_dir>/reviews.json`（`ReviewsStore`），支持列表查询、生成、删除以及 `GET /api/reviews/{report_id}/markdown` 一键导出 Markdown 复盘文档。

### 15.7 V17.0 Live Cockpit 商品选择与本地现场台

- **Live Cockpit**：集中提供素材库、真实舞台预览、SKU 轮播清单、最近弹幕与本机计数器。
- **运行时商品选择**：`POST /api/products/{product_id}/select` 固定接收 `{}`，可选择任意已保存的 `Product`（包括 `is_active=false` 的商品），切换当前讲解 SKU 并将卖点游标重置为 `0`；响应 `data` 固定为 `{ product, active_product_id, current_slot_index }`，其中 `current_slot_index` 为整数 `0`。
- **非破坏性切换**：人工选品只更新运行时选择、商品卡与状态快照，不修改持久化的 `slot_index` 顺序或 `is_active`；仅以既有 `operator_manual` 原因打断当前 `ECOMMERCE` 播报，不单独调用 TTS 或 LLM，随后恢复正常 `ECOMMERCE` 空闲循环。
