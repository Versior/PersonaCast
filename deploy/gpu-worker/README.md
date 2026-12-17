# PersonaCast V14.0 GPU Worker 部署指南

PersonaCast 默认依然零权重、零强制云 GPU 开箱运行：内置真人形象、`realtime-video-canvas`、VRM 与 Live2D 都不要求本机下载模型，也不要求租用显卡。

本套件是可选的进阶路径，用 **本机 Windows NVIDIA 显卡**（RTX 3060 / 4070 / 4090）或 **按小时租用的云端 GPU**（AutoDL / 恒源云）运行全身实时真人数字人，再通过 WebRTC 低延迟回传到 PersonaCast 舞台。V14.0 把素材转换、权重下载、模型选择和启动流程收敛为三条一键脚本；它不替代唯一的 `AppRuntime`，也不改变本机 Sidecar 默认监听 `127.0.0.1:8765` 的边界。

## 0. 三步一键开播（推荐 · V14.0）

### 第 1 步：放好素材视频

在 `deploy/gpu-worker/raw_videos/`（云端脚本默认使用 `${WORK_DIR}/raw_videos`）准备：

- 主视频 `raw_videos/anchor.mp4`：`1080p`、`25fps`、固定机位、`8–15 秒`自然闭口呼吸循环。
- 可选动作视频 `raw_videos/actions/2-wave.mp4`、`3-showcase.mp4`、`4-dance.mp4`、`5-walk.mp4` 等。文件名开头的数字就是 LiveTalking `audiotype` ID，范围为 `2..99`；`0` 和 `1` 是内置保留状态。

`prepare-videos.sh` 会自动生成头像目录、动作 `img/` 帧序列、`aud.wav` 与 `avatars/custom_video.json`。无音轨的 MP4 会按视频时长补齐 `16kHz` 单声道静音 WAV；已有完整输出默认复用，设置 `FORCE_REBUILD=1` 可强制重建。

### 第 2 步：运行一键部署脚本

- **AutoDL / 恒源云 / Linux NVIDIA GPU**：

  ```bash
  bash deploy/gpu-worker/oneclick-autodl.sh
  ```

  脚本会自动识别 `/root/autodl-tmp` 持久化盘、配置国内镜像源、按显存推荐 `musetalk` 或 `wav2lip`、安装依赖、下载缺失权重、调用 `prepare-videos.sh` 转换素材，并在 `8010` 端口启动 LiveTalking。

- **本机 Windows NVIDIA RTX**：

  ```powershell
  powershell -ExecutionPolicy Bypass -File deploy\gpu-worker\oneclick-windows.ps1
  ```

  支持 `-Mode auto|docker|conda -Model musetalk|wav2lip -AvatarId avator_1 -Port 8010`，以及 `-SkipInstall` 跳过 Conda/Python 模式的依赖安装。

### 第 3 步：粘贴地址进 PersonaCast 控制台

填写 `http://127.0.0.1:8010`（本机或 SSH 隧道）或对应的局域网 / 云端地址，点击「探测连通性」并启用。进入「才艺库」后可把 `livetalking_audiotype` 绑定为 `2..99` 的动作编号，或通过 `POST /api/live-engine/action` 实时切换全身动作；`GET /api/live-engine/status` 可查看当前会话与动作状态。

AutoDL / 恒源云自定义服务端口映射与 WebRTC UDP/TURN 限制见 3.3 与第 7 节；SSH 隧道通常只能转发 TCP，不能单独解决媒体 UDP 通路。

## 1. 定位说明与运行边界

```text
PersonaCast 控制台
  -> 本机 Sidecar / AppRuntime
       -> GET /api/live-engine/status
       -> POST /api/live-engine/probe
       -> POST /api/live-engine/offer
       -> POST /api/live-engine/interrupt
       -> POST /api/live-engine/action
            -> GPU Worker（LiveTalking 或 EchoMimicV3 桥接服务）
                 -> WebRTC 视频/音频
                      -> PersonaCast 舞台视频层
```

- 浏览器只访问本机 Sidecar。外接 GPU 的探测、SDP 握手和打断都由 Sidecar 代理，因此不依赖浏览器直连 GPU Worker 的 CORS。
- `GET /api/live-engine/status` 返回 `enabled`、`base_url`、`push_audio`、`active_sessionid`、`current_audiotype` 与 `speaking`；`POST /api/live-engine/action` 会把 `audiotype`（`0..99`）与 `reinit` 转发到 LiveTalking `/set_audiotype`，用于实时切换全身动作。没有活动外接会话时返回 `200` 且 `applied=false`，非法 `audiotype` 返回 `400 INVALID_ARGUMENT`。
- 外接引擎关闭、GPU Worker 不可达、握手失败或连接中断时，舞台保留本地形象渲染，字幕、商品卡与舞台浮层继续工作。
- 本套件不保存 API Key、TTS 凭据或 PersonaCast 的 `config.json`。GPU Worker 只负责实时视频引擎。
- `docker-compose.livetalking.yml` 会把 `8010` 发布到宿主机所有网卡。请用防火墙限制为可信局域网，不要把裸端口直接暴露到公网；云端请使用受控隧道、TURN 或带访问控制的网关。

## 2. 硬件与显存参考

下表是部署规划口径，不是固定跑分。实际显存和帧率取决于头像分辨率、`batch_size`、模型精度、并发会话、驱动、Docker 镜像与是否同时运行浏览器和 OBS。LiveTalking 的 `--fps` 是输出目标，不代表每张显卡都能稳定跑满；请为系统、浏览器和视频编解码留出约 `2–4 GB` 显存余量。

| 引擎 | 显存需求与 25fps 参考 | RTX 3060 12GB | RTX 4070 12GB | RTX 4090 24GB | 适用场景 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `MuseTalk 1.5`（LiveTalking） | 约 `8–12GB` 起步，建议 `12GB+`；输出目标 `25fps`，实际稳定帧率受分辨率和并发影响 | 可跑单会话，需降低 `batch_size` / 分辨率并观察是否掉帧 | 单会话较稳，适合日常直播 | 24GB 余量充足，可考虑多会话 | 推荐实时直播、商品讲解与全身动作循环 |
| `Wav2Lip`（LiveTalking） | 约 `4–6GB`；在 12GB 卡上通常有较多余量，适合作为 `25fps` 低保底 | 可运行，适合降级与低显存环境 | 运行轻松，适合并发调试 | 余量充足 | 显存不足、追求稳定出流时的备选 |
| `EchoMimicV3` | 官方测试覆盖 `V100 16GB` / `RTX 4090D 24GB`；12GB 主要适合量化或降规格实验 | 不建议作为默认实时方案；仅量化低规格试验 | 12GB 较紧，建议 `16GB+` 或量化 | 推荐 `16–24GB` 档位，建议单会话 | 需要更丰富的全身肢体与手势协同；原生是扩散生成与 Gradio 推理，需桥接后才能成为实时 WebRTC 流 |

`EchoMimicV3` 的定位与 LiveTalking 不同：它更偏向高质量音频驱动视频生成，官方仓库提供 Gradio HTTP UI 与离线推理脚本，不原生提供 LiveTalking 那样的 `/offer` WebRTC 服务。不要因为 HTTP 页面能打开，就认为 PersonaCast 已经能直接建立 WebRTC。

## 3. 方案 A：`lipku/LiveTalking`

这是推荐的实时直播方案：`MuseTalk 1.5` 或 `Wav2Lip` 负责口型，LiveTalking 的 `webrtc` transport 负责低延迟出流，`custom_video.json` 负责行走、跳舞和商品展示等动作循环。

### 3.1 准备目录与权重

在 `deploy/gpu-worker/` 下准备以下目录：

```text
deploy/gpu-worker/
├── docker-compose.livetalking.yml
├── start-livetalking.sh
├── avatars/
│   ├── avator_1/                  # 按 LiveTalking 流程准备好的完整头像目录
│   ├── actions/
│   │   ├── walk/frames/           # 00000000.png、00000001.png ...
│   │   ├── dance/frames/
│   │   └── product-demo/frames/
│   └── custom_video.json          # 可选，动作循环配置
└── models/
    ├── musetalkV15/
    │   ├── musetalk.json
    │   └── unet.pth
    ├── sd-vae-ft-mse/
    ├── whisper/
    ├── face-parse-bisent/
    │   ├── resnet18-5c106cde.pth
    │   └── 79999_iter.pth
    └── wav2lip.pth
```

头像目录不是普通视频文件夹。请按 LiveTalking 对应模型的 `genavatar` 流程生成 `data/avatars/<avatar_id>/`，不要把未处理的 MP4 直接当成头像目录。MuseTalk 头像通常包含 `full_imgs/`、`coords.pkl`、`latents.pt` 等准备产物；Wav2Lip 头像按其上游说明准备 `full_imgs/`、`coords.pkl` 等文件。

| 权重 | 常见路径 | 说明 |
| :--- | :--- | :--- |
| MuseTalk 1.5 | `models/musetalkV15/musetalk.json`、`models/musetalkV15/unet.pth` | 口型主模型；与 `models/sd-vae-ft-mse/` 配套 |
| VAE | `models/sd-vae-ft-mse/` | MuseTalk 图像编码与解码依赖 |
| Whisper | `models/whisper/` | 音频特征提取依赖；MuseTalk 启动前会加载 |
| 人脸解析 | `models/face-parse-bisent/` | MuseTalk 面部融合与解析依赖 |
| Wav2Lip | `models/wav2lip.pth` | 使用 Wav2Lip 时必须存在；上游 README 若要求重命名，请按对应发布包处理 |

权重版本要成套使用。不要只替换 `unet.pth` 而保留旧版 VAE、Whisper 或解析权重；这类混用通常表现为启动成功但出流花屏、口型错位或推理报错。

`start-livetalking.sh` 会把 `LIVETALKING_AVATAR_DIR` 与 LiveTalking 固定的 `data/avatars` 路径对齐：

- 若 `data/avatars` 不存在，脚本创建指向头像目录的兼容链接。
- 若 `data/avatars` 已存在，脚本只在不会覆盖现有文件的前提下，为当前 `avatar_id` 创建兼容链接。
- 发现冲突时脚本会明确退出，不会静默删除或覆盖原有头像。

### 3.2 路径 A1：本机 Windows NVIDIA GPU

推荐使用 **Docker Desktop + WSL2**。这样 Windows 显卡由 NVIDIA Windows 驱动提供给 WSL2 和 Docker，LiveTalking 仍运行在熟悉的 Linux CUDA 环境里。

#### 3.2.1 Docker Compose 启动

1. 在 Windows 安装支持当前显卡的 NVIDIA 驱动，并安装 WSL2 与 Docker Desktop。Docker Desktop 使用 WSL2 backend，并为需要使用的 WSL 发行版开启集成。
2. 在 WSL2 终端确认显卡可见：

   ```bash
   nvidia-smi
   docker run --rm --gpus all nvidia/cuda:12.1.1-base-ubuntu22.04 nvidia-smi
   ```

   如果第二条命令失败，先检查 Docker Desktop 的 WSL2 GPU 集成；使用原生 Linux Docker Engine 时，再安装 NVIDIA Container Toolkit。

3. 把 `deploy/gpu-worker/` 放到 WSL2 可访问的路径，准备 `avatars/` 与 `models/`，然后启动：

   ```bash
   cd /path/to/PersonaCast/deploy/gpu-worker
   mkdir -p avatars models
   docker compose -f docker-compose.livetalking.yml up -d
   ```

4. 查看启动日志并等待模型预热：

   ```bash
   docker compose -f docker-compose.livetalking.yml logs -f livetalking
   curl -fsS http://127.0.0.1:8010/ >/dev/null
   ```

5. 默认镜像由 `LIVETALKING_IMAGE` 控制。若默认 GHCR tag 不存在，或需要与本机 CUDA 匹配的定制镜像，请在 Windows/WSL2 或云端 GPU 主机上按 `lipku/LiveTalking` 的 Dockerfile 构建，再覆盖镜像：

   ```bash
   docker build -t livetalking-cuda:local /path/to/LiveTalking
   LIVETALKING_IMAGE=livetalking-cuda:local \
     docker compose -f docker-compose.livetalking.yml up -d
   ```

   上面的 `docker build` 只应在 GPU 主机执行，不要在 macOS 开发机上执行。

6. 常用环境变量可以在 WSL2 的 shell 中覆盖：

   ```bash
   LIVETALKING_MODEL=musetalk \
   LIVETALKING_AVATAR_ID=avator_1 \
   LIVETALKING_PORT=8010 \
   LIVETALKING_MAX_SESSION=1 \
   docker compose -f docker-compose.livetalking.yml up -d
   ```

   Compose 中 `LIVETALKING_PORT` 是宿主机发布端口，容器内监听端口固定为 `8010`；因此改宿主机端口不会把容器监听和端口映射拆开。

7. 若 PersonaCast 也在同一台 Windows 机器上，填写 `http://127.0.0.1:8010`。若 PersonaCast 在另一台 Mac / Windows 机器上，使用 Windows 局域网地址，例如 `http://192.168.x.x:8010`，并仅在 Windows 防火墙中放行可信局域网到 TCP `8010`。

Docker bridge 不会自动保证 WebRTC 的 UDP ICE 路径。Windows 本机或同一局域网通常可以先验证 `/probe` 与 `/offer`；如果出现黑屏，请按第 7 节检查 UDP、防火墙和 TURN，不要只盯着 HTTP 端口。

#### 3.2.2 不使用 Docker：WSL2 / Conda 直接运行

这条路径适合已经熟悉 LiveTalking 依赖的 Windows 用户。建议在 WSL2 Ubuntu 中执行，而不是在 Windows 原生 PowerShell 中运行 Bash 脚本。

```bash
git clone https://github.com/lipku/LiveTalking.git
cd LiveTalking
conda create -n livetalking python=3.10 -y
conda activate livetalking

# 按 LiveTalking 当前 README 安装与你的 CUDA 匹配的 PyTorch，然后：
pip install -r requirements.txt
```

然后按上游 README 把 MuseTalk 1.5 / Wav2Lip / Whisper / 人脸解析权重放入 `models/`，把准备好的头像放入 `data/avatars/`。将本套件脚本复制到 LiveTalking 根目录并启动：

```bash
cp /path/to/PersonaCast/deploy/gpu-worker/start-livetalking.sh .
chmod +x start-livetalking.sh

LIVETALKING_DIR="$PWD" \
LIVETALKING_AVATAR_DIR="$PWD/data/avatars" \
LIVETALKING_MODEL=musetalk \
LIVETALKING_AVATAR_ID=avator_1 \
./start-livetalking.sh
```

脚本默认调用 `--transport webrtc`、`--listenport 8010`，并在存在动作配置时加载 `action_config.json` 或 `custom_video.json`。如果使用虚拟环境中的 Python，设置 `PYTHON_BIN="$CONDA_PREFIX/bin/python"` 即可。

### 3.3 路径 A2：云端 GPU 租用（AutoDL / 恒源云）

1. 选择 **PyTorch + CUDA 12.1 或更高版本** 的镜像，Python 建议 `3.10` / `3.11`。MuseTalk 实时直播至少准备 `12GB` 显存；EchoMimicV3 优先 `16–24GB`。
2. 把仓库、`deploy/gpu-worker/` 套件、头像与权重放到持久化数据盘，例如 `/root/autodl-tmp/personacast-gpu-worker`。系统盘经常会被重置，不要只把权重放在临时目录。
3. 按 LiveTalking 上游 README 安装依赖，或使用兼容 CUDA 的镜像；确认 `python -c "import torch; print(torch.cuda.is_available())"` 返回 `True`。
4. 在数据盘启动，示例：

   ```bash
   cd /root/autodl-tmp/LiveTalking
   LIVETALKING_DIR="$PWD" \
   LIVETALKING_AVATAR_DIR="/root/autodl-tmp/personacast-gpu-worker/avatars" \
   LIVETALKING_MODEL=musetalk \
   LIVETALKING_AVATAR_ID=avator_1 \
   LIVETALKING_LISTEN_PORT=8010 \
   /root/autodl-tmp/personacast-gpu-worker/start-livetalking.sh
   ```

5. 如果使用 AutoDL / 恒源云自定义服务端口，把平台提供的 HTTP(S) 服务地址填到 PersonaCast 的服务地址。该映射通常只转发 TCP，足以让 `/probe` 和 `/offer` 信令通过，但不一定能承载 WebRTC 的 UDP 媒体。
6. 需要把服务映射到本机时，可以使用 SSH 本地端口转发：

   ```bash
   ssh -CNg -L 8010:127.0.0.1:8010 -p <ssh_port> root@<host>
   ```

   然后在 PersonaCast 中填写 `http://127.0.0.1:8010`。

**WebRTC 注意事项：** `ssh -L` 转发的是 TCP，不是 UDP。它可以帮助你验证 HTTP `/probe`、打开管理页面和提交 SDP，但浏览器与 GPU Worker 之间的媒体 ICE 仍需要 UDP 直连，或通过支持 TURN over TCP/TLS 的中继。若云端只有公网 TCP 端口、没有 UDP 入口或 TURN，常见现象就是“探测成功、舞台黑屏”。请优先选择支持公网 UDP 的实例网络，配置 TURN，或使用能够转发 UDP 的安全隧道/VPN；不要误把 TCP 端口转发当成 WebRTC 媒体通道。

## 4. 方案 B：`antgroup/echomimic_v3`

EchoMimicV3 适合需要更丰富的全身肢体与手势协同生成的场景，例如大幅动作讲解、商品展示和表演片段。建议 `16–24GB` 显存（RTX 4090、A10 或更高规格云端实例）；`12GB` 更适合量化或低规格试验，不应默认承诺稳定实时直播。

### 4.1 安装与权重准备

以下步骤在 Linux GPU 主机或云端实例执行：

```bash
git clone https://github.com/antgroup/echomimic_v3.git
cd echomimic_v3
conda create -n echomimic_v3 python=3.10 -y
conda activate echomimic_v3

# 先按 PyTorch 官方页面安装与 CUDA 匹配的 PyTorch，再安装项目依赖：
pip install -r requirements.txt
```

按官方仓库 README 的 Model Preparation 表，从 Hugging Face 或 ModelScope 下载 `EchoMimicV3-preview`、`EchoMimicV3-Flash`（如使用）、`wav2vec2-base` / `chinese-wav2vec2-base` 以及 flash 所需的 Wan 基础模型，并保持官方要求的目录结构。权重下载、模型路径和 license 以官方仓库及其模型页面为准。

### 4.2 先验证 HTTP 推理

官方仓库的 `app.py` 是 Gradio HTTP UI，不是 LiveTalking WebRTC 服务。可以先在云端或局域网启动它验证输入、显存和生成质量：

```bash
python app.py --server_name 0.0.0.0 --server_port 8010
```

打开 `http://<host>:8010/` 检查模型加载与一次短音频推理。如果这里就出现显存不足或权重缺失，不要继续接 PersonaCast；先按官方 README 修正权重路径和 CUDA 环境。

### 4.3 接入 PersonaCast 的 WebRTC 桥接要求

PersonaCast 的 V13.0 `live_engine` 配置只包含 `enabled` 与 `base_url`，外接引擎需要支持由 Sidecar 代理的 WebRTC 桥接协议。仓库本套件不伪造一个不存在的 EchoMimicV3 推理接口；要接入舞台，需要部署兼容桥接服务，并让它监听 `8010`（或由网关代理到 `8010`）：

| 能力 | 桥接服务必须满足 |
| :--- | :--- |
| 健康探测 | `GET /` 或健康端点返回可达状态，供 Sidecar `/api/live-engine/probe` 检查 |
| WebRTC Offer | `POST /offer` 接收 `{ "sdp": "...", "type": "offer" }`，返回远端 `{ "sdp": "...", "type": "answer" }`；上游结果中的 `sessionid` 等附加字段可随 Answer 返回 |
| 实时打断 | `POST /interrupt` 接收 `sessionid` 与 `reason`，取消当前推理/播报，并幂等返回结果 |
| 媒体输出 | 通过 WebRTC track 持续发送生成后的视频帧；音频按 PersonaCast 的播放链路处理，不要另开第二套舞台协议 |
| 资源边界 | 单会话队列、显存保护、取消任务、TURN/ICE 配置；至少为 16GB 显存预留安全余量 |

推荐的进程布局是：官方 Gradio 只监听内部回环地址 `127.0.0.1:7891` 作为调试入口；桥接服务监听 `8010`，调用 EchoMimicV3 的 Python 推理接口或任务队列，并向 PersonaCast 暴露 `/offer` 与 `/interrupt`。然后在控制台选择 `EchoMimicV3`，服务地址填 `http://<host>:8010`。

参数建议：

- 参考图使用完整全身、固定机位、清晰四肢与手部；9:16 竖屏可先按 `432×768` 生成，再在舞台侧等比放大。官方 README 给出的生成上限为 `768×768`，不要把它当作原生 `1080×1920` 实时输出。
- 优先使用 `EchoMimicV3-flash-pro` / Flash 路径做低延迟尝试；官方示例的 flash 推理使用 `num_inference_steps=8`。质量和速度需要按实例实测，不要同时开启多个重任务。
- `batch_size=1`、单会话、预加载模型，开启 FP16/BF16；12–16GB 显存优先考虑官方量化版本。
- 输入音频使用上游支持的 WAV 格式与采样率，按 `5–10 秒`短段送入；桥接层必须能取消当前段并清空队列，才能让 `/api/live-engine/interrupt` 真正生效。
- 如果桥接服务暂时没有部署，直接把 EchoMimicV3 生成的片段导入 PersonaCast 的 V12 才艺/商品片段库使用；不要把 Gradio 页面地址当成 WebRTC 引擎地址。

## 5. 自定义全身视频循环：行走 / 跳舞 / 商品实演

V14.0 推荐直接运行 `bash deploy/gpu-worker/prepare-videos.sh`：脚本会生成主头像、把编号动作视频转换为 `action_<id>/img/` 帧序列与 `aud.wav`，并写入排序后的 `avatars/custom_video.json`。下面的目录与命令保留用于手工排障或自定义路径。

### 5.1 素材规范

- 拍摄 `1080p`、`25fps`、固定机位；人物从头到脚完整入镜，手部不要被商品或画面边缘截断。
- 使用均匀、稳定的布光与纯色或干净背景。避免强烈频闪、快速推拉镜头和复杂背景运动，否则口型模型与动作切换更容易抖动。
- 每段从自然呼吸、闭口的稳定姿态开始，首尾帧尽量接近，方便循环时减少跳变。
- 行走、跳舞和商品展示尽量保持同一机位、同一焦段、同一光照与人物比例；切换动作时舞台才不会突然“跳镜头”。
- 舞蹈和商品实演可单独录制 `WAV` 循环音频；不配音频时只循环画面。不要在视频里叠加字幕、水印或平台 UI，舞台会负责叠加层。
- 单段建议 `8–15 秒`，动作完整、可循环；商品拿取与展示动作应让手、商品和脸同时保持可见。

### 5.2 目录组织与帧序列

LiveTalking 的自定义动作读取的是按数字顺序排列的图片帧，而不是直接把 MP4 路径写进 JSON。可先抽出帧：

```bash
mkdir -p avatars/actions/walk/frames
ffmpeg -i walk.mp4 -vf "fps=25" avatars/actions/walk/frames/%08d.png
```

建议组织为：

```text
avatars/
├── avator_1/                       # 主头像目录
└── actions/
    ├── walk/
    │   └── frames/00000000.png ...
    ├── dance/
    │   ├── frames/00000000.png ...
    │   └── loop.wav
    └── product-demo/
        └── frames/00000000.png ...
```

由 `prepare-videos.sh` 生成时，动作目录固定为 `avatars/actions/action_<id>/img/` 与 `avatars/actions/action_<id>/aud.wav`，配置由脚本自动写入 `avatars/custom_video.json`。

### 5.3 `custom_video.json` 示例

将以下 JSON 保存为 `avatars/custom_video.json`。`audiotype` 使用大于 `1` 的整数；`0` 和 `1` 是 LiveTalking 内部保留状态。`imgpath` 是帧目录，`audiopath` 可选；不需要声音的动作直接省略 `audiopath`。

```json
[
  {
    "audiotype": 2,
    "imgpath": "/app/data/avatars/actions/walk/frames"
  },
  {
    "audiotype": 3,
    "imgpath": "/app/data/avatars/actions/dance/frames",
    "audiopath": "/app/data/avatars/actions/dance/loop.wav"
  },
  {
    "audiotype": 4,
    "imgpath": "/app/data/avatars/actions/product-demo/frames"
  }
]
```

容器内路径以 `/app/data/avatars` 为准。非 Docker 模式运行在 LiveTalking 根目录时，可将路径改为 `./data/avatars/actions/...`，或直接使用绝对路径。配置中的路径必须能被 LiveTalking 进程读取；只把文件放在宿主机但忘记挂载进容器，会表现为动作配置存在但帧目录为空。

脚本在 `LIVETALKING_CUSTOM_OPT` 为空时会依次检测 `avatars/action_config.json` 与 `avatars/custom_video.json`，自动记录并加载。当前上游 LiveTalking 的 CLI 参数名是 `--customvideo_config`（解析后的字段名为 `opt.customopt`）；脚本也会兼容只接受 `--customopt` 的旧版或定制分支，启动日志会显示实际采用的参数名。

## 6. 接入 PersonaCast 控制台

1. 打开 PersonaCast 控制台，左侧进入「形象」，展开「外接 GPU 全身真人引擎」。
2. 填写外接引擎服务地址并启用实时驱动：
   - 本机或 SSH 隧道：`http://127.0.0.1:8010`
   - 局域网 Windows 显卡机：`http://192.168.x.x:8010`
   - 云端自定义服务：填写平台提供的 `http://` 或 `https://` 地址；不要填浏览器会直连的跨域页面地址。
3. 点击「探测连通性」。控制台通过本机 Sidecar 的 `POST /api/live-engine/probe` 代理检测，不需要在浏览器里处理 CORS；可先不保存配置，探测草稿不会写入 `config.json`。
4. 确认探测可达后，启用外接 GPU 引擎并点击应用。舞台会自动通过 `POST /api/live-engine/offer` 建立 WebRTC 实时视频流，实现全身实景渲染、口型同步；播报被打断时由统一打断链路调用 `POST /api/live-engine/interrupt`，并与 `AppRuntime` 的其他打断动作保持一致。
5. 外接引擎关闭、不可用、握手失败或流中断时，舞台使用本地形象渲染；配置中没有单独的回退开关。

直播过程中可用 `GET /api/live-engine/status` 查看当前是否已启用、活动会话编号、当前动作与播报状态；调用 `POST /api/live-engine/action` 并传入 `{"audiotype": 4, "reinit": true}` 可实时切换到 `custom_video.json` 中的全身动作。才艺库的 `livetalking_audiotype` 绑定也会在活动外接会话中同步触发对应动作。

接入后可以用控制台的弹幕规则中控测试本机规则与 AI 预算护栏；实时统计由 `GET /api/danmaku/stats` 提供，重置运行时统计使用 `POST /api/danmaku/stats/reset`，不会修改 `config.json` 中的规则或观众记忆。

## 7. 常见问题排查

| 现象 | 先检查 | 处理 |
| :--- | :--- | :--- |
| `8010` 已被占用或容器启动后马上退出 | `docker compose logs livetalking`、`ss -ltnp` / Windows `netstat -ano` | 改宿主机发布端口，例如 `LIVETALKING_PORT=8011`；控制台同步改为 `http://127.0.0.1:8011`。容器内监听仍为 `8010` |
| `/probe` 返回不可达 | 服务是否已预热完成、`base_url` 是否包含正确协议和端口、防火墙是否放行 | 先在本机执行 `curl -fsS http://127.0.0.1:8010/`，再检查局域网地址与 Windows 防火墙；云端确认自定义端口映射到了 TCP `8010` |
| 浏览器报 CORS 或请求被拦截 | 是否绕过 Sidecar 直连了 GPU Worker | PersonaCast 的 `/api/live-engine/*` 请求必须由本机 Sidecar 代理；不要把 CORS 当成修复手段，先检查控制台地址仍是 `127.0.0.1:8765` |
| 探测成功但舞台黑屏、ICE failed | UDP 是否可达、Docker 是否使用 bridge、云端是否只有 TCP 端口 | 在 Linux 上优先使用 host network；检查 Windows/云安全组 UDP；云端配置 TURN（可优先 TURN over TCP/TLS）；`ssh -L` 不能转发 UDP，不能单独解决媒体通路 |
| 显存不足 `CUDA out of memory` | `nvidia-smi`、并发会话数、分辨率、`batch_size` | 切换 `LIVETALKING_MODEL=wav2lip`，设置 `LIVETALKING_MAX_SESSION=1`，关闭其他 GPU 程序；再按上游文档降低分辨率和批大小 |
| 启动时报头像或模型不存在 | `avatar_id` 是否与 `avatars/<avatar_id>/` 一致、权重是否在 `models/` 的固定路径 | 对照 LiveTalking README 修正目录；查看脚本日志中的兼容链接提示，不要手工删除已有 `data/avatars` |
| 动作 JSON 加载了但画面没有变化 | `audiotype` 是否大于 `1`、帧文件名是否为纯数字序号、容器内路径是否存在 | 重新抽帧为 `00000000.png` 这类格式；确认 `docker compose` 已挂载 `./avatars:/app/data/avatars`；检查 JSON 是否为数组 |
| EchoMimicV3 探测通过但 `/offer` 失败 | Gradio 是否被误当成 WebRTC 服务 | 部署兼容 `/offer`、`/interrupt` 与 WebRTC track 的桥接服务；或先用 Gradio 生成片段，再导入 PersonaCast 的片段库 |
| 想暴露给公网 | 是否已有认证、TLS、网络访问控制 | 不要把 `8010` 裸端口直接开放公网；优先本机回环、SSH/内网、受控 TURN 或带鉴权的网关 |

启动和排障时优先保留两类证据：`docker compose logs livetalking`（或直接运行时的终端日志）与 `curl -fsS http://127.0.0.1:8010/` 的结果。前者说明模型是否加载、端口是否监听、动作 JSON 是否被接受；后者只说明 HTTP 入口可达，不能替代 WebRTC ICE 与视频轨验证。
