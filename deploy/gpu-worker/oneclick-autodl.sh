#!/usr/bin/env bash
set -euo pipefail

log() {
  printf '[oneclick-autodl] %s\n' "$*"
}

warn() {
  printf '[oneclick-autodl] WARN: %s\n' "$*" >&2
}

fail() {
  printf '[oneclick-autodl] ERROR: %s\n' "$*" >&2
  exit 1
}

is_uint_in_range() {
  local value="$1"
  local min="$2"
  local max="$3"

  [[ "$value" =~ ^[0-9]+$ ]] || return 1
  (( 10#$value >= min && 10#$value <= max ))
}

make_absolute() {
  local path="$1"

  if [[ "$path" != /* ]]; then
    path="${PWD}/${path}"
  fi
  printf '%s\n' "$path"
}

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
PREPARE_SCRIPT="${SCRIPT_DIR}/prepare-videos.sh"
START_SCRIPT="${SCRIPT_DIR}/start-livetalking.sh"

[[ -f "$PREPARE_SCRIPT" ]] || fail "缺少同目录脚本：${PREPARE_SCRIPT}"
[[ -f "$START_SCRIPT" ]] || fail "缺少同目录脚本：${START_SCRIPT}"

if [[ -z "${WORK_DIR:-}" ]]; then
  if [[ -d "/root/autodl-tmp" && -w "/root/autodl-tmp" ]]; then
    WORK_DIR="/root/autodl-tmp/personacast-livetalking"
  else
    WORK_DIR="${PWD}/livetalking-workspace"
  fi
fi
WORK_DIR="$(make_absolute "$WORK_DIR")"
mkdir -p -- "$WORK_DIR" || fail "无法创建持久化工作目录：${WORK_DIR}"
WORK_DIR="$(cd -- "$WORK_DIR" && pwd -P)"

export HF_ENDPOINT="${HF_ENDPOINT:-https://hf-mirror.com}"
export PIP_INDEX_URL="${PIP_INDEX_URL:-https://pypi.tuna.tsinghua.edu.cn/simple}"
export PIP_TRUSTED_HOST="${PIP_TRUSTED_HOST:-pypi.tuna.tsinghua.edu.cn}"

log "工作目录：${WORK_DIR}"
log "镜像源：HF_ENDPOINT=${HF_ENDPOINT}, PIP_INDEX_URL=${PIP_INDEX_URL}"

command -v nvidia-smi >/dev/null 2>&1 ||
  fail "未找到 nvidia-smi。请在带 NVIDIA GPU 驱动的 AutoDL / 恒源云 Ubuntu 实例中运行本脚本。"

GPU_INFO="$(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits 2>/dev/null || true)"
GPU_INFO="${GPU_INFO//$'\r'/}"
GPU_INFO="${GPU_INFO%%$'\n'*}"
if [[ -z "$GPU_INFO" || "$GPU_INFO" != *,* ]]; then
  fail "nvidia-smi 无法读取 GPU 名称与显存。请确认 NVIDIA 驱动和容器 GPU 直通正常。"
fi

GPU_NAME="${GPU_INFO%%,*}"
GPU_VRAM_MIB="${GPU_INFO#*,}"
GPU_VRAM_MIB="${GPU_VRAM_MIB//[[:space:]]/}"
[[ "$GPU_VRAM_MIB" =~ ^[0-9]+$ ]] ||
  fail "无法解析 GPU 显存（MiB）：${GPU_INFO}"

GPU_VRAM_GIB="$(awk -v mib="$GPU_VRAM_MIB" 'BEGIN { printf "%.1f", mib / 1024 }')"
log "检测到 GPU：${GPU_NAME}，显存约 ${GPU_VRAM_GIB} GiB（${GPU_VRAM_MIB} MiB）"

if (( GPU_VRAM_MIB >= 10240 )); then
  RECOMMENDED_MODEL="musetalk"
else
  RECOMMENDED_MODEL="wav2lip"
fi
log "显存推荐模型：${RECOMMENDED_MODEL}（>=10 GiB 推荐 musetalk，否则推荐 wav2lip）"

if [[ -n "${LIVETALKING_MODEL:-}" ]]; then
  case "$LIVETALKING_MODEL" in
    musetalk | wav2lip) ;;
    *) fail "LIVETALKING_MODEL 只能是 musetalk 或 wav2lip：${LIVETALKING_MODEL}" ;;
  esac
  log "沿用显式指定模型：${LIVETALKING_MODEL}"
else
  LIVETALKING_MODEL="$RECOMMENDED_MODEL"
  log "未显式指定模型，已自动选择：${LIVETALKING_MODEL}"
fi
export LIVETALKING_MODEL

LIVETALKING_DIR="${LIVETALKING_DIR:-${WORK_DIR}/LiveTalking}"
LIVETALKING_DIR="$(make_absolute "$LIVETALKING_DIR")"
LIVETALKING_REPO="${LIVETALKING_REPO:-https://github.com/lipku/LiveTalking.git}"

if [[ ! -f "${LIVETALKING_DIR}/app.py" ]]; then
  command -v git >/dev/null 2>&1 ||
    fail "未找到 git，无法克隆 LiveTalking。请先安装 git（例如 apt-get install -y git）。"
  if [[ -e "$LIVETALKING_DIR" && ! -d "$LIVETALKING_DIR" ]]; then
    fail "LIVETALKING_DIR 已存在但不是目录：${LIVETALKING_DIR}"
  fi
  if [[ -d "$LIVETALKING_DIR" ]] &&
    [[ -n "$(find "$LIVETALKING_DIR" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]]; then
    fail "${LIVETALKING_DIR} 非空但缺少 app.py。为避免覆盖现有文件，请清空该目录、改用新的 LIVETALKING_DIR，或手动修复 LiveTalking 克隆。"
  fi

  mkdir -p -- "$(dirname -- "$LIVETALKING_DIR")" ||
    fail "无法创建 LiveTalking 父目录：$(dirname -- "$LIVETALKING_DIR")"
  log "克隆 LiveTalking：${LIVETALKING_REPO} -> ${LIVETALKING_DIR}"
  if ! git clone --depth 1 "$LIVETALKING_REPO" "$LIVETALKING_DIR"; then
    fail "克隆 LiveTalking 失败。可改用国内镜像后重试：LIVETALKING_REPO=<镜像仓库地址> bash \"$0\""
  fi
  [[ -f "${LIVETALKING_DIR}/app.py" ]] ||
    fail "克隆完成但未找到 ${LIVETALKING_DIR}/app.py，请检查 LIVETALKING_REPO。"
else
  log "复用已有 LiveTalking：${LIVETALKING_DIR}"
fi
LIVETALKING_DIR="$(cd -- "$LIVETALKING_DIR" && pwd -P)"
export LIVETALKING_DIR

if [[ -z "${PYTHON_BIN:-}" ]]; then
  if [[ -n "${CONDA_PREFIX:-}" && -x "${CONDA_PREFIX}/bin/python" ]]; then
    PYTHON_BIN="${CONDA_PREFIX}/bin/python"
  else
    PYTHON_BIN="$(command -v python3 2>/dev/null || true)"
  fi
fi
[[ -n "$PYTHON_BIN" ]] ||
  fail "找不到 Python。请激活包含 PyTorch 的 Conda 环境，或设置 PYTHON_BIN=/path/to/python。"

if [[ "$PYTHON_BIN" == */* ]]; then
  [[ -x "$PYTHON_BIN" ]] || fail "PYTHON_BIN 不可执行：${PYTHON_BIN}"
  PYTHON_BIN="$(cd -- "$(dirname -- "$PYTHON_BIN")" && pwd -P)/$(basename -- "$PYTHON_BIN")"
else
  PYTHON_BIN="$(command -v "$PYTHON_BIN" 2>/dev/null || true)"
  [[ -n "$PYTHON_BIN" ]] || fail "找不到 Python 可执行文件：${PYTHON_BIN:-未设置}"
fi
export PYTHON_BIN
log "Python：${PYTHON_BIN}"

if [[ "${SKIP_PIP_INSTALL:-0}" == "1" ]]; then
  log "SKIP_PIP_INSTALL=1，跳过 requirements.txt 安装。"
else
  REQUIREMENTS_FILE="${LIVETALKING_DIR}/requirements.txt"
  [[ -f "$REQUIREMENTS_FILE" ]] ||
    fail "未找到 LiveTalking 依赖清单：${REQUIREMENTS_FILE}"

  REQUIREMENTS_HASH="$("$PYTHON_BIN" - "$REQUIREMENTS_FILE" <<'PY'
import hashlib
import sys

digest = hashlib.sha256()
with open(sys.argv[1], "rb") as handle:
    for chunk in iter(lambda: handle.read(1024 * 1024), b""):
        digest.update(chunk)
print(digest.hexdigest())
PY
)"
  REQUIREMENTS_MARKER="${WORK_DIR}/.livetalking-requirements.installed"
  MARKER_VALUE="${REQUIREMENTS_HASH}:${PYTHON_BIN}"

  if [[ -f "$REQUIREMENTS_MARKER" ]] &&
    [[ "$(cat -- "$REQUIREMENTS_MARKER")" == "$MARKER_VALUE" ]]; then
    log "依赖未变化且安装标记匹配，跳过 pip 安装。"
  else
    "$PYTHON_BIN" -m pip --version >/dev/null 2>&1 ||
      fail "当前 Python 缺少 pip。请安装 pip，或设置 SKIP_PIP_INSTALL=1 后手动准备依赖。"
    log "安装 LiveTalking Python 依赖：${REQUIREMENTS_FILE}"
    if ! "$PYTHON_BIN" -m pip install -r "$REQUIREMENTS_FILE"; then
      fail "Python 依赖安装失败。请检查网络、镜像源和当前 CUDA 版 PyTorch 环境后重试。"
    fi
    printf '%s\n' "$MARKER_VALUE" >"${REQUIREMENTS_MARKER}.tmp" ||
      fail "无法写入依赖安装标记：${REQUIREMENTS_MARKER}.tmp"
    mv -- "${REQUIREMENTS_MARKER}.tmp" "$REQUIREMENTS_MARKER" ||
      fail "无法保存依赖安装标记：${REQUIREMENTS_MARKER}"
  fi
fi

if ! command -v ffmpeg >/dev/null 2>&1 || ! command -v ffprobe >/dev/null 2>&1; then
  warn "未找到 ffmpeg 或 ffprobe。请执行：apt-get update && apt-get install -y ffmpeg"
  fail "缺少 FFmpeg，无法准备视频或启动 LiveTalking。"
fi

if CUDA_STATE="$("$PYTHON_BIN" -c 'import torch; print("1" if torch.cuda.is_available() else "0")' 2>/dev/null)"; then
  if [[ "$CUDA_STATE" == "1" ]]; then
    log "PyTorch CUDA 检测通过：torch.cuda.is_available() = True"
  else
    warn "PyTorch CUDA 检测为 False。请确认已安装与 NVIDIA 驱动匹配的 CUDA 版 PyTorch，并重启当前 Python 环境。"
  fi
else
  warn "无法导入 torch 或执行 CUDA 检测。请安装 LiveTalking 依赖及 CUDA 版 PyTorch 后再启动。"
fi

MODELS_DIR="${LIVETALKING_DIR}/models"
mkdir -p -- "$MODELS_DIR" || fail "无法创建模型目录：${MODELS_DIR}"

download_repo_asset() {
  local repo="$1"
  local include_pattern="$2"
  local local_dir="$3"
  local tool

  mkdir -p -- "$local_dir" || return 1
  for tool in huggingface-cli hf modelscope; do
    command -v "$tool" >/dev/null 2>&1 || continue
    log "使用 ${tool} 下载 ${repo}（${include_pattern}）"
    case "$tool" in
      huggingface-cli | hf)
        if "$tool" download "$repo" --include "$include_pattern" --local-dir "$local_dir"; then
          return 0
        fi
        ;;
      modelscope)
        if modelscope download --model "$repo" --include "$include_pattern" --local_dir "$local_dir"; then
          return 0
        fi
        ;;
    esac
    warn "${tool} 下载未成功：${repo}（${include_pattern}）"
  done
  return 1
}

if ! command -v huggingface-cli >/dev/null 2>&1 &&
  ! command -v hf >/dev/null 2>&1 &&
  ! command -v modelscope >/dev/null 2>&1; then
  warn "未找到 huggingface-cli、hf 或 modelscope，将跳过自动权重下载。"
fi

if [[ "$LIVETALKING_MODEL" == "musetalk" ]]; then
  if [[ ! -s "${MODELS_DIR}/musetalkV15/unet.pth" ||
    ! -s "${MODELS_DIR}/musetalkV15/musetalk.json" ]]; then
    download_repo_asset "TMElyralab/MuseTalk" "musetalkV15/*" "$MODELS_DIR" ||
      warn "MuseTalk V15 权重下载失败或下载工具不可用。"
  fi
  if [[ ! -s "${MODELS_DIR}/sd-vae-ft-mse/config.json" ]]; then
    download_repo_asset "stabilityai/sd-vae-ft-mse" "*" "${MODELS_DIR}/sd-vae-ft-mse" ||
      warn "sd-vae-ft-mse 权重下载失败或下载工具不可用。"
  fi
  if [[ ! -s "${MODELS_DIR}/whisper/config.json" &&
    ! -s "${MODELS_DIR}/whisper/tiny.pt" ]]; then
    download_repo_asset "openai/whisper-tiny" "*" "${MODELS_DIR}/whisper" ||
      warn "Whisper 权重下载失败或下载工具不可用。"
  fi
  if [[ ! -s "${MODELS_DIR}/dwpose/dw-ll_ucoco_384.pth" ]]; then
    download_repo_asset "yzd-v/DWPose" "dw-ll_ucoco_384.pth" "${MODELS_DIR}/dwpose" ||
      warn "DWPose 权重下载失败或下载工具不可用。"
  fi
  if [[ ! -s "${MODELS_DIR}/face-parse-bisent/79999_iter.pth" ||
    ! -s "${MODELS_DIR}/face-parse-bisent/resnet18-5c106cde.pth" ]]; then
    download_repo_asset "TMElyralab/MuseTalk" "face-parse-bisent/*" "$MODELS_DIR" ||
      warn "人脸解析权重下载失败或下载工具不可用。"
  fi
else
  if [[ ! -s "${MODELS_DIR}/wav2lip.pth" ]]; then
    download_repo_asset "camenduru/wav2lip" "wav2lip.pth" "$MODELS_DIR" ||
      warn "Wav2Lip 权重下载失败或下载工具不可用。"
  fi
fi

WEIGHTS_COMPLETE=1
if [[ "$LIVETALKING_MODEL" == "musetalk" ]]; then
  [[ -s "${MODELS_DIR}/musetalkV15/unet.pth" ]] || WEIGHTS_COMPLETE=0
  [[ -s "${MODELS_DIR}/musetalkV15/musetalk.json" ]] || WEIGHTS_COMPLETE=0
  [[ -s "${MODELS_DIR}/sd-vae-ft-mse/config.json" ]] || WEIGHTS_COMPLETE=0
  if [[ ! -s "${MODELS_DIR}/whisper/config.json" &&
    ! -s "${MODELS_DIR}/whisper/tiny.pt" ]]; then
    WEIGHTS_COMPLETE=0
  fi
  [[ -s "${MODELS_DIR}/dwpose/dw-ll_ucoco_384.pth" ]] || WEIGHTS_COMPLETE=0
  [[ -s "${MODELS_DIR}/face-parse-bisent/79999_iter.pth" ]] || WEIGHTS_COMPLETE=0
  [[ -s "${MODELS_DIR}/face-parse-bisent/resnet18-5c106cde.pth" ]] || WEIGHTS_COMPLETE=0
else
  [[ -s "${MODELS_DIR}/wav2lip.pth" ]] || WEIGHTS_COMPLETE=0
fi

print_fallback_weight() {
  local source_path="$1"
  local target_path="$2"

  printf '  %s/%s -> %s\n' "${HF_ENDPOINT%/}" "$source_path" "$target_path"
}

if (( WEIGHTS_COMPLETE == 0 )); then
  cat >&2 <<MSG
[oneclick-autodl] 模型权重仍不完整。可先安装下载工具：
  ${PYTHON_BIN} -m pip install -U huggingface_hub
  或安装 ModelScope CLI；保持 HF_ENDPOINT=${HF_ENDPOINT} 后重新运行本脚本。
手动下载时，请把文件放到以下精确路径（也可使用对应 ModelScope 镜像）：
MSG
  if [[ "$LIVETALKING_MODEL" == "musetalk" ]]; then
    [[ -s "${MODELS_DIR}/musetalkV15/unet.pth" ]] ||
      print_fallback_weight "TMElyralab/MuseTalk/resolve/main/musetalkV15/unet.pth" "${MODELS_DIR}/musetalkV15/unet.pth"
    [[ -s "${MODELS_DIR}/musetalkV15/musetalk.json" ]] ||
      print_fallback_weight "TMElyralab/MuseTalk/resolve/main/musetalkV15/musetalk.json" "${MODELS_DIR}/musetalkV15/musetalk.json"
    [[ -s "${MODELS_DIR}/sd-vae-ft-mse/config.json" ]] ||
      print_fallback_weight "stabilityai/sd-vae-ft-mse/resolve/main/config.json" "${MODELS_DIR}/sd-vae-ft-mse/config.json"
    if [[ ! -s "${MODELS_DIR}/whisper/config.json" &&
      ! -s "${MODELS_DIR}/whisper/tiny.pt" ]]; then
      print_fallback_weight "openai/whisper-tiny/resolve/main/config.json" "${MODELS_DIR}/whisper/config.json"
      print_fallback_weight "openai/whisper-tiny/resolve/main/tiny.pt" "${MODELS_DIR}/whisper/tiny.pt"
    fi
    [[ -s "${MODELS_DIR}/dwpose/dw-ll_ucoco_384.pth" ]] ||
      print_fallback_weight "yzd-v/DWPose/resolve/main/dw-ll_ucoco_384.pth" "${MODELS_DIR}/dwpose/dw-ll_ucoco_384.pth"
    [[ -s "${MODELS_DIR}/face-parse-bisent/79999_iter.pth" ]] ||
      print_fallback_weight "TMElyralab/MuseTalk/resolve/main/face-parse-bisent/79999_iter.pth" "${MODELS_DIR}/face-parse-bisent/79999_iter.pth"
    [[ -s "${MODELS_DIR}/face-parse-bisent/resnet18-5c106cde.pth" ]] ||
      print_fallback_weight "TMElyralab/MuseTalk/resolve/main/face-parse-bisent/resnet18-5c106cde.pth" "${MODELS_DIR}/face-parse-bisent/resnet18-5c106cde.pth"
  else
    [[ -s "${MODELS_DIR}/wav2lip.pth" ]] ||
      print_fallback_weight "camenduru/wav2lip/resolve/main/wav2lip.pth" "${MODELS_DIR}/wav2lip.pth"
  fi
  fail "模型权重不完整，请按上面的精确目标路径补齐后重新运行本脚本。"
fi
log "模型权重检查通过：${MODELS_DIR}"

LIVETALKING_AVATAR_ID="${LIVETALKING_AVATAR_ID:-avator_1}"
[[ -n "$LIVETALKING_AVATAR_ID" &&
  "$LIVETALKING_AVATAR_ID" != */* &&
  "$LIVETALKING_AVATAR_ID" != "." &&
  "$LIVETALKING_AVATAR_ID" != ".." ]] ||
  fail "LIVETALKING_AVATAR_ID 必须是非空目录名，且不能包含 /：${LIVETALKING_AVATAR_ID}"

LISTEN_PORT="${LIVETALKING_LISTEN_PORT:-${LIVETALKING_PORT:-8010}}"
is_uint_in_range "$LISTEN_PORT" 1 65535 ||
  fail "LIVETALKING_LISTEN_PORT 必须在 1 到 65535 之间：${LISTEN_PORT}"

if [[ -z "${RAW_VIDEO_DIR:-}" ]]; then
  RAW_VIDEO_DIR="${WORK_DIR}/raw_videos"
  if [[ ! -f "${RAW_VIDEO_DIR}/anchor.mp4" && -d "${SCRIPT_DIR}/raw_videos" ]]; then
    RAW_VIDEO_DIR="${SCRIPT_DIR}/raw_videos"
  fi
fi
RAW_VIDEO_DIR="$(make_absolute "$RAW_VIDEO_DIR")"
ANCHOR_VIDEO="${ANCHOR_VIDEO:-${RAW_VIDEO_DIR}/anchor.mp4}"
ACTIONS_DIR="${ACTIONS_DIR:-${RAW_VIDEO_DIR}/actions}"
AVATAR_DIR="${LIVETALKING_AVATAR_DIR:-${WORK_DIR}/avatars}"
AVATAR_DIR="$(make_absolute "$AVATAR_DIR")"
export LIVETALKING_AVATAR_DIR="$AVATAR_DIR"

if [[ -f "$ANCHOR_VIDEO" ]] &&
  { [[ ! -d "${AVATAR_DIR}/${LIVETALKING_AVATAR_ID}" ]] || [[ "${FORCE_REBUILD:-0}" == "1" ]]; }; then
  log "检测到主视频，开始自动预处理头像与动作素材：${ANCHOR_VIDEO}"
  if ! env \
    RAW_VIDEO_DIR="$RAW_VIDEO_DIR" \
    ANCHOR_VIDEO="$ANCHOR_VIDEO" \
    ACTIONS_DIR="$ACTIONS_DIR" \
    LIVETALKING_DIR="$LIVETALKING_DIR" \
    LIVETALKING_MODEL="$LIVETALKING_MODEL" \
    LIVETALKING_AVATAR_ID="$LIVETALKING_AVATAR_ID" \
    AVATAR_DIR="$AVATAR_DIR" \
    FPS="${FPS:-25}" \
    PYTHON_BIN="$PYTHON_BIN" \
    CONTAINER_AVATAR_ROOT="${CONTAINER_AVATAR_ROOT:-}" \
    FORCE_REBUILD="${FORCE_REBUILD:-0}" \
    bash "$PREPARE_SCRIPT"; then
    fail "素材预处理失败。请根据上方 prepare-videos.sh 的提示修复后重新运行。"
  fi
fi

if [[ ! -d "${AVATAR_DIR}/${LIVETALKING_AVATAR_ID}" &&
  ! -d "${LIVETALKING_DIR}/data/avatars/${LIVETALKING_AVATAR_ID}" ]]; then
  cat >&2 <<MSG
[oneclick-autodl] ERROR: 未找到可用头像 ${LIVETALKING_AVATAR_ID}。
请按以下步骤准备主视频：
  1. 录制或准备 1080p、25fps、固定机位、8–15 秒自然闭口呼吸循环。
  2. 保存为 ${RAW_VIDEO_DIR}/anchor.mp4。
  3. 可选动作视频放到 ${RAW_VIDEO_DIR}/actions/，例如 2-wave.mp4、4-dance.mp4。
  4. 重新运行：bash "${SCRIPT_DIR}/oneclick-autodl.sh"
MSG
  fail "主视频尚未准备完成，已停止启动以避免 LiveTalking 启动后报错。"
fi

log "PersonaCast 服务地址（本机或 SSH 隧道）：http://127.0.0.1:${LISTEN_PORT}"
log "SSH 隧道：ssh -CNg -L ${LISTEN_PORT}:127.0.0.1:${LISTEN_PORT} -p <SSH_PORT> root@<HOST>"
log "AutoDL / 恒源云自定义服务：把平台端口（常用 6006 或 8010）映射到实例的 127.0.0.1:${LISTEN_PORT}，再把平台提供的 URL 填入 PersonaCast。"
warn "SSH -L 与常见自定义 HTTP 服务通常只转发 TCP；WebRTC 媒体仍需公网 UDP、TURN 或可转发 UDP 的隧道，否则可能出现“探测成功但舞台黑屏”。"

export LIVETALKING_DIR
export LIVETALKING_AVATAR_DIR="$AVATAR_DIR"
export LIVETALKING_MODEL
export LIVETALKING_AVATAR_ID
export LIVETALKING_LISTEN_PORT="$LISTEN_PORT"
export PYTHON_BIN

log "启动 LiveTalking：model=${LIVETALKING_MODEL}, avatar_id=${LIVETALKING_AVATAR_ID}, port=${LISTEN_PORT}"
if [[ -x "$START_SCRIPT" ]]; then
  exec "$START_SCRIPT"
fi
exec bash "$START_SCRIPT"
