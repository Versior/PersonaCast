#!/usr/bin/env bash
set -euo pipefail

log() {
  printf '[livetalking] %s\n' "$*"
}

fail() {
  printf '[livetalking] ERROR: %s\n' "$*" >&2
  exit 1
}

is_uint_in_range() {
  local value="$1"
  local min="$2"
  local max="$3"

  [[ "$value" =~ ^[0-9]+$ ]] || return 1
  (( 10#$value >= min && 10#$value <= max ))
}

same_directory() {
  local left
  local right

  [[ -d "$1" && -d "$2" ]] || return 1
  left="$(cd -- "$1" 2>/dev/null && pwd -P)" || return 1
  right="$(cd -- "$2" 2>/dev/null && pwd -P)" || return 1
  [[ "$left" == "$right" ]]
}

if [[ -z "${LIVETALKING_DIR:-}" ]]; then
  if [[ -f "/app/app.py" ]]; then
    LIVETALKING_DIR="/app"
  else
    LIVETALKING_DIR="$PWD"
  fi
fi

[[ -d "$LIVETALKING_DIR" ]] || fail "LIVETALKING_DIR 不存在：${LIVETALKING_DIR}"
LIVETALKING_DIR="$(cd -- "$LIVETALKING_DIR" && pwd -P)"
[[ -f "${LIVETALKING_DIR}/app.py" ]] || fail "未找到 app.py：${LIVETALKING_DIR}/app.py"

PYTHON_BIN="${PYTHON_BIN:-python3}"
if [[ "$PYTHON_BIN" == */* ]]; then
  [[ -x "$PYTHON_BIN" ]] || fail "PYTHON_BIN 不可执行：${PYTHON_BIN}"
  PYTHON_BIN="$(cd -- "$(dirname -- "$PYTHON_BIN")" && pwd -P)/$(basename -- "$PYTHON_BIN")"
else
  PYTHON_BIN="$(command -v "$PYTHON_BIN" 2>/dev/null || true)"
  [[ -n "$PYTHON_BIN" ]] || fail "找不到 Python 可执行文件；请设置 PYTHON_BIN。"
fi

MODEL="${LIVETALKING_MODEL:-musetalk}"
case "$MODEL" in
  musetalk | wav2lip | ultralight) ;;
  *) fail "LIVETALKING_MODEL 必须是 musetalk、wav2lip 或 ultralight：${MODEL}" ;;
esac

LISTEN_PORT="${LIVETALKING_LISTEN_PORT:-${LIVETALKING_PORT:-8010}}"
is_uint_in_range "$LISTEN_PORT" 1 65535 || fail "监听端口必须在 1 到 65535 之间：${LISTEN_PORT}"

AVATAR_ID="${LIVETALKING_AVATAR_ID:-avator_1}"
[[ -n "$AVATAR_ID" && "$AVATAR_ID" != */* && "$AVATAR_ID" != "." && "$AVATAR_ID" != ".." ]] ||
  fail "LIVETALKING_AVATAR_ID 必须是非空的目录名：${AVATAR_ID}"

MAX_SESSION="${LIVETALKING_MAX_SESSION:-2}"
is_uint_in_range "$MAX_SESSION" 1 64 || fail "LIVETALKING_MAX_SESSION 必须在 1 到 64 之间：${MAX_SESSION}"

FPS="${LIVETALKING_FPS:-25}"
is_uint_in_range "$FPS" 1 120 || fail "LIVETALKING_FPS 必须在 1 到 120 之间：${FPS}"

AVATAR_DIR="${LIVETALKING_AVATAR_DIR:-./avatars}"
if [[ "$AVATAR_DIR" != /* ]]; then
  AVATAR_DIR="${PWD}/${AVATAR_DIR}"
fi

if [[ ! -d "$AVATAR_DIR" ]]; then
  [[ ! -e "$AVATAR_DIR" ]] || fail "LIVETALKING_AVATAR_DIR 不是目录：${AVATAR_DIR}"
  mkdir -p -- "$AVATAR_DIR" || fail "无法创建头像目录：${AVATAR_DIR}"
  log "头像目录不存在，已创建：${AVATAR_DIR}。请放入已准备好的头像或动作素材。"
fi
AVATAR_DIR="$(cd -- "$AVATAR_DIR" && pwd -P)"

CUSTOM_CONFIG="${LIVETALKING_CUSTOM_OPT:-}"
if [[ -n "$CUSTOM_CONFIG" ]]; then
  if [[ "$CUSTOM_CONFIG" != /* ]]; then
    CUSTOM_CONFIG="${PWD}/${CUSTOM_CONFIG}"
  fi
  [[ -f "$CUSTOM_CONFIG" ]] || fail "LIVETALKING_CUSTOM_OPT 指向的 JSON 文件不存在：${CUSTOM_CONFIG}"
  log "使用指定的自定义动作配置：${CUSTOM_CONFIG}"
else
  for candidate_name in action_config.json custom_video.json; do
    candidate="${AVATAR_DIR}/${candidate_name}"
    if [[ -f "$candidate" ]]; then
      CUSTOM_CONFIG="$candidate"
      log "自动检测到自定义动作配置：${CUSTOM_CONFIG}"
      break
    fi
  done
fi

if [[ -n "$CUSTOM_CONFIG" ]]; then
  CUSTOM_CONFIG="$(cd -- "$(dirname -- "$CUSTOM_CONFIG")" && pwd -P)/$(basename -- "$CUSTOM_CONFIG")"
  "$PYTHON_BIN" -m json.tool "$CUSTOM_CONFIG" >/dev/null ||
    fail "自定义动作配置不是合法 JSON：${CUSTOM_CONFIG}"
fi

mkdir -p -- "${LIVETALKING_DIR}/data" || fail "无法创建 ${LIVETALKING_DIR}/data"
LIVE_AVATAR_ROOT="${LIVETALKING_DIR}/data/avatars"

if [[ -L "$LIVE_AVATAR_ROOT" ]]; then
  same_directory "$LIVE_AVATAR_ROOT" "$AVATAR_DIR" ||
    fail "${LIVE_AVATAR_ROOT} 已链接到其他目录；请设置 LIVETALKING_AVATAR_DIR 指向该目标，或手动调整链接。"
  log "头像路径兼容链接已就绪：${LIVE_AVATAR_ROOT} -> ${AVATAR_DIR}"
elif [[ -e "$LIVE_AVATAR_ROOT" ]]; then
  [[ -d "$LIVE_AVATAR_ROOT" ]] || fail "${LIVE_AVATAR_ROOT} 已存在但不是目录。"
  if same_directory "$LIVE_AVATAR_ROOT" "$AVATAR_DIR"; then
    log "LiveTalking 直接使用头像目录：${AVATAR_DIR}"
  elif [[ -d "${AVATAR_DIR}/${AVATAR_ID}" ]]; then
    AVATAR_LINK="${LIVE_AVATAR_ROOT}/${AVATAR_ID}"
    if [[ -e "$AVATAR_LINK" || -L "$AVATAR_LINK" ]]; then
      same_directory "$AVATAR_LINK" "${AVATAR_DIR}/${AVATAR_ID}" ||
        fail "LiveTalking 的 ${AVATAR_LINK} 已存在且指向不同目录；为避免覆盖，请先处理该冲突。"
      log "头像兼容链接已就绪：${AVATAR_LINK} -> ${AVATAR_DIR}/${AVATAR_ID}"
    else
      ln -s -- "${AVATAR_DIR}/${AVATAR_ID}" "$AVATAR_LINK" ||
        fail "无法创建头像兼容链接：${AVATAR_LINK}"
      log "已链接头像 ${AVATAR_ID}：${AVATAR_LINK}"
    fi
  else
    log "自定义头像目录中没有 ${AVATAR_ID}；LiveTalking 将尝试使用 ${LIVE_AVATAR_ROOT}/${AVATAR_ID}。"
  fi
else
  ln -s -- "$AVATAR_DIR" "$LIVE_AVATAR_ROOT" ||
    fail "无法创建目录兼容链接：${LIVE_AVATAR_ROOT}"
  log "已建立头像目录兼容链接：${LIVE_AVATAR_ROOT} -> ${AVATAR_DIR}"
fi

# 当前上游把解析结果存为 opt.customopt，但 CLI 参数名是 --customvideo_config。
# 同时兼容仅暴露 --customopt 的旧版或定制分支，避免启动时被 argparse 拒绝。
CUSTOM_CONFIG_FLAG="--customvideo_config"
for source_file in "${LIVETALKING_DIR}/config.py" "${LIVETALKING_DIR}/app.py"; do
  [[ -f "$source_file" ]] || continue
  if grep -q -- "--customvideo_config" "$source_file"; then
    CUSTOM_CONFIG_FLAG="--customvideo_config"
    break
  fi
  if grep -q -- "--customopt" "$source_file"; then
    CUSTOM_CONFIG_FLAG="--customopt"
    break
  fi
done

ARGS=(
  "${LIVETALKING_DIR}/app.py"
  --transport webrtc
  --model "$MODEL"
  --listenport "$LISTEN_PORT"
  --avatar_id "$AVATAR_ID"
  --max_session "$MAX_SESSION"
  --fps "$FPS"
)

if [[ -n "$CUSTOM_CONFIG" ]]; then
  ARGS+=("$CUSTOM_CONFIG_FLAG" "$CUSTOM_CONFIG")
fi

if [[ -n "${LIVETALKING_EXTRA_ARGS:-}" ]]; then
  read -r -a EXTRA_ARGS_ARRAY <<<"$LIVETALKING_EXTRA_ARGS"
  if (( ${#EXTRA_ARGS_ARRAY[@]} > 0 )); then
    ARGS+=("${EXTRA_ARGS_ARRAY[@]}")
  fi
fi

log "启动 LiveTalking"
log "  model: ${MODEL}"
log "  listen port: ${LISTEN_PORT}"
log "  avatar_id: ${AVATAR_ID}"
log "  avatar_dir: ${AVATAR_DIR}"
log "  max_session: ${MAX_SESSION}, fps: ${FPS}"
log "  PersonaCast 服务地址：http://<host>:${LISTEN_PORT}（本机或 SSH 隧道用 http://127.0.0.1:${LISTEN_PORT}）"

cd -- "$LIVETALKING_DIR"
exec "$PYTHON_BIN" "${ARGS[@]}"
