#!/usr/bin/env bash
set -euo pipefail

log() {
  printf '[prepare-videos] %s\n' "$*"
}

warn() {
  printf '[prepare-videos] WARN: %s\n' "$*" >&2
}

fail() {
  printf '[prepare-videos] ERROR: %s\n' "$*" >&2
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

same_directory() {
  local left
  local right

  [[ -d "$1" && -d "$2" ]] || return 1
  left="$(cd -- "$1" 2>/dev/null && pwd -P)" || return 1
  right="$(cd -- "$2" 2>/dev/null && pwd -P)" || return 1
  [[ "$left" == "$right" ]]
}

script_has_flag() {
  local script_path="$1"
  local flag="$2"

  grep -Fq -- "$flag" "$script_path"
}

CURRENT_STAGING=""
CURRENT_JSON_TMP=""
WORK_TEMP_DIR=""

cleanup() {
  if [[ -n "${CURRENT_STAGING:-}" && -d "$CURRENT_STAGING" ]]; then
    rm -rf -- "$CURRENT_STAGING" || true
  fi
  if [[ -n "${CURRENT_JSON_TMP:-}" && -e "$CURRENT_JSON_TMP" ]]; then
    rm -f -- "$CURRENT_JSON_TMP" || true
  fi
  if [[ -n "${WORK_TEMP_DIR:-}" && -d "$WORK_TEMP_DIR" ]]; then
    rm -rf -- "$WORK_TEMP_DIR" || true
  fi
}

trap cleanup EXIT

RAW_VIDEO_DIR="${RAW_VIDEO_DIR:-./raw_videos}"
if [[ -z "${ANCHOR_VIDEO:-}" ]]; then
  ANCHOR_VIDEO="${RAW_VIDEO_DIR}/anchor.mp4"
fi
if [[ -z "${ACTIONS_DIR:-}" ]]; then
  ACTIONS_DIR="${RAW_VIDEO_DIR}/actions"
fi

if [[ -z "${LIVETALKING_DIR:-}" ]]; then
  if [[ -f "/app/app.py" ]]; then
    LIVETALKING_DIR="/app"
  elif [[ -f "${PWD}/LiveTalking/app.py" ]]; then
    LIVETALKING_DIR="${PWD}/LiveTalking"
  else
    LIVETALKING_DIR="$PWD"
  fi
fi

LIVETALKING_MODEL="${LIVETALKING_MODEL:-musetalk}"
LIVETALKING_AVATAR_ID="${LIVETALKING_AVATAR_ID:-avator_1}"
AVATAR_DIR="${AVATAR_DIR:-${LIVETALKING_AVATAR_DIR:-./avatars}}"
FPS="${FPS:-25}"
PYTHON_BIN="${PYTHON_BIN:-python3}"
CONTAINER_AVATAR_ROOT="${CONTAINER_AVATAR_ROOT:-}"
FORCE_REBUILD="${FORCE_REBUILD:-0}"
SKIP_ANCHOR="${SKIP_ANCHOR:-0}"

case "$LIVETALKING_MODEL" in
  musetalk | wav2lip) ;;
  *) fail "LIVETALKING_MODEL 只能是 musetalk 或 wav2lip：${LIVETALKING_MODEL}" ;;
esac

[[ -n "$LIVETALKING_AVATAR_ID" &&
  "$LIVETALKING_AVATAR_ID" != */* &&
  "$LIVETALKING_AVATAR_ID" != "." &&
  "$LIVETALKING_AVATAR_ID" != ".." ]] ||
  fail "LIVETALKING_AVATAR_ID 必须是非空目录名，且不能包含 /：${LIVETALKING_AVATAR_ID}"

is_uint_in_range "$FPS" 1 120 || fail "FPS 必须是 1 到 120 的整数：${FPS}"

case "$FORCE_REBUILD" in
  0 | 1) ;;
  *) fail "FORCE_REBUILD 只能是 0 或 1：${FORCE_REBUILD}" ;;
esac

case "$SKIP_ANCHOR" in
  0 | 1) ;;
  *) fail "SKIP_ANCHOR 只能是 0 或 1：${SKIP_ANCHOR}" ;;
esac

FFMPEG_BIN="$(command -v ffmpeg 2>/dev/null || true)"
FFPROBE_BIN="$(command -v ffprobe 2>/dev/null || true)"
if [[ -z "$FFMPEG_BIN" || -z "$FFPROBE_BIN" ]]; then
  cat >&2 <<'MSG'
[prepare-videos] ERROR: 未找到 ffmpeg 或 ffprobe，无法转换视频。
请先安装 FFmpeg，再重新运行：
  Ubuntu / AutoDL：apt-get update && apt-get install -y ffmpeg
  Conda：conda install -c conda-forge ffmpeg
  Windows：winget install Gyan.FFmpeg
MSG
  exit 1
fi

if [[ "$PYTHON_BIN" == */* ]]; then
  [[ -x "$PYTHON_BIN" ]] || fail "PYTHON_BIN 不可执行：${PYTHON_BIN}"
  PYTHON_BIN="$(cd -- "$(dirname -- "$PYTHON_BIN")" && pwd -P)/$(basename -- "$PYTHON_BIN")"
else
  PYTHON_BIN="$(command -v "$PYTHON_BIN" 2>/dev/null || true)"
  [[ -n "$PYTHON_BIN" ]] || fail "找不到 Python 可执行文件；请安装 Python 3 或设置 PYTHON_BIN。"
fi

RAW_VIDEO_DIR="$(make_absolute "$RAW_VIDEO_DIR")"
if [[ ! -e "$RAW_VIDEO_DIR" ]]; then
  cat >&2 <<MSG
[prepare-videos] ERROR: 素材目录不存在：${RAW_VIDEO_DIR}
请先创建目录并放入主视频：
  mkdir -p "${RAW_VIDEO_DIR}/actions"
  将 1080p、25fps、固定机位、8–15 秒自然闭口呼吸循环视频保存为：
  ${RAW_VIDEO_DIR}/anchor.mp4
可选动作视频放在 ${RAW_VIDEO_DIR}/actions/，文件名以 2..99 的整数开头，例如：
  2-wave.mp4、3-showcase.mp4、4-dance.mp4、5-walk.mp4
MSG
  exit 1
fi
[[ -d "$RAW_VIDEO_DIR" ]] || fail "RAW_VIDEO_DIR 不是目录：${RAW_VIDEO_DIR}"
RAW_VIDEO_DIR="$(cd -- "$RAW_VIDEO_DIR" && pwd -P)"

ACTIONS_DIR="$(make_absolute "$ACTIONS_DIR")"
if [[ ! -e "$ACTIONS_DIR" ]]; then
  mkdir -p -- "$ACTIONS_DIR" || fail "无法创建动作素材目录：${ACTIONS_DIR}"
  log "已创建动作素材目录：${ACTIONS_DIR}。可放入 2-wave.mp4 等编号动作视频。"
elif [[ ! -d "$ACTIONS_DIR" ]]; then
  fail "ACTIONS_DIR 不是目录：${ACTIONS_DIR}"
fi
ACTIONS_DIR="$(cd -- "$ACTIONS_DIR" && pwd -P)"

ANCHOR_VIDEO="$(make_absolute "$ANCHOR_VIDEO")"
AVATAR_DIR="$(make_absolute "$AVATAR_DIR")"
if [[ -e "$AVATAR_DIR" && ! -d "$AVATAR_DIR" ]]; then
  fail "AVATAR_DIR 已存在但不是目录：${AVATAR_DIR}"
fi
mkdir -p -- "$AVATAR_DIR" || fail "无法创建头像目录：${AVATAR_DIR}"
AVATAR_DIR="$(cd -- "$AVATAR_DIR" && pwd -P)"

ACTIONS_OUT_DIR="${AVATAR_DIR}/actions"
if [[ -e "$ACTIONS_OUT_DIR" && ! -d "$ACTIONS_OUT_DIR" ]]; then
  fail "动作输出路径已存在但不是目录：${ACTIONS_OUT_DIR}"
fi
mkdir -p -- "$ACTIONS_OUT_DIR" || fail "无法创建动作输出目录：${ACTIONS_OUT_DIR}"

WORK_TEMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/personacast-prepare-videos.XXXXXX")" ||
  fail "无法创建临时工作目录。"

sync_generated_avatar() {
  local source_dir="$1"
  local target_dir="$2"
  local entry
  local name

  mkdir -p -- "$target_dir" || return 1
  for entry in "$source_dir"/* "$source_dir"/.[!.]* "$source_dir"/..?*; do
    [[ -e "$entry" || -L "$entry" ]] || continue
    name="${entry##*/}"
    rm -rf -- "${target_dir}/${name}" || return 1
    cp -a -- "$entry" "${target_dir}/" || return 1
  done
}

directory_has_newer_file() {
  local directory="$1"
  local marker="$2"

  [[ -n "$(find "$directory" -type f -newer "$marker" -print -quit 2>/dev/null)" ]]
}

write_action_audio() {
  local clip="$1"
  local output="$2"
  local audio_stream=""
  local duration=""

  if audio_stream="$("$FFPROBE_BIN" -v error -select_streams a:0 -show_entries stream=index -of csv=p=0 "$clip" 2>/dev/null)"; then
    if [[ -n "$audio_stream" ]]; then
      "$FFMPEG_BIN" -hide_banner -loglevel warning -y -i "$clip" -vn \
        -acodec pcm_s16le -ar 16000 -ac 1 "$output" || return 1
      [[ -s "$output" ]]
      return
    fi
  else
    warn "无法探测音频流，将按无音轨处理：${clip}"
  fi

  duration="$("$FFPROBE_BIN" -v error -show_entries format=duration \
    -of default=noprint_wrappers=1:nokey=1 "$clip" 2>/dev/null || true)"
  if ! awk -v value="$duration" \
    'BEGIN { exit !(value ~ /^[0-9]+([.][0-9]+)?$/ && value > 0) }'; then
    warn "无法读取视频时长，使用 10 秒静音音轨：${clip}"
    duration="10"
  fi

  "$FFMPEG_BIN" -hide_banner -loglevel warning -y \
    -f lavfi -i "anullsrc=r=16000:cl=mono" \
    -t "$duration" -acodec pcm_s16le "$output" || return 1
  [[ -s "$output" ]]
}

action_has_output() {
  local action_dir="$1"

  [[ -d "${action_dir}/img" && -s "${action_dir}/aud.wav" ]] || return 1
  [[ -n "$(find "${action_dir}/img" -maxdepth 1 -type f -iname '*.png' \
    -size +0c -print -quit 2>/dev/null)" ]]
}

if [[ "$SKIP_ANCHOR" == "1" ]]; then
  log "SKIP_ANCHOR=1，跳过主头像生成，仅处理动作素材。"
else
  if [[ ! -e "$ANCHOR_VIDEO" ]]; then
    cat >&2 <<MSG
[prepare-videos] ERROR: 未找到主视频：${ANCHOR_VIDEO}
请按以下步骤准备：
  1. 用固定机位、均匀布光拍摄或准备一段 1080p、25fps 的主播视频。
  2. 人物正面入镜，保持自然闭口呼吸，不要说话、挥手或大幅移动。
  3. 截取 8–15 秒首尾姿态接近的稳定循环。
  4. 保存为 ${ANCHOR_VIDEO}，然后重新运行本脚本。
如果当前只想转换动作视频，可设置 SKIP_ANCHOR=1 后重试。
MSG
    exit 1
  fi
  [[ -f "$ANCHOR_VIDEO" && -r "$ANCHOR_VIDEO" ]] ||
    fail "ANCHOR_VIDEO 不是可读文件：${ANCHOR_VIDEO}"

  if [[ ! -d "$LIVETALKING_DIR" ]]; then
    fail "LIVETALKING_DIR 不存在：${LIVETALKING_DIR}。请指向已克隆的 lipku/LiveTalking，或先运行 oneclick-autodl.sh。"
  fi
  LIVETALKING_DIR="$(cd -- "$LIVETALKING_DIR" && pwd -P)"
  [[ -f "${LIVETALKING_DIR}/app.py" ]] ||
    fail "LIVETALKING_DIR 中没有 app.py：${LIVETALKING_DIR}。请将其设置为 lipku/LiveTalking 根目录，或先运行 oneclick-autodl.sh。"

  AVATAR_TARGET="${AVATAR_DIR}/${LIVETALKING_AVATAR_ID}"
  if [[ -d "${AVATAR_TARGET}/full_imgs" && "$FORCE_REBUILD" != "1" ]]; then
    log "主头像已存在，跳过重建：${AVATAR_TARGET}"
  else
    GENAVATAR_SCRIPT=""
    case "$LIVETALKING_MODEL" in
      musetalk)
        for candidate in \
          "${LIVETALKING_DIR}/musetalk/scripts/genavatar.py" \
          "${LIVETALKING_DIR}/musetalk/genavatar.py"; do
          if [[ -f "$candidate" ]]; then
            GENAVATAR_SCRIPT="$candidate"
            break
          fi
        done
        ;;
      wav2lip)
        candidate="${LIVETALKING_DIR}/wav2lip/genavatar.py"
        if [[ -f "$candidate" ]]; then
          GENAVATAR_SCRIPT="$candidate"
        fi
        ;;
    esac

    if [[ -z "$GENAVATAR_SCRIPT" ]]; then
      fail "在 ${LIVETALKING_DIR} 中找不到 ${LIVETALKING_MODEL} 的 genavatar.py。请将 LIVETALKING_DIR 设为已克隆的 lipku/LiveTalking 根目录，或先运行 oneclick-autodl.sh。"
    fi

    script_has_flag "$GENAVATAR_SCRIPT" "--video_path" ||
      fail "${GENAVATAR_SCRIPT} 不支持 --video_path，无法安全调用。请更新 LiveTalking 或检查模型目录。"
    script_has_flag "$GENAVATAR_SCRIPT" "--avatar_id" ||
      fail "${GENAVATAR_SCRIPT} 不支持 --avatar_id，无法生成指定头像目录。请更新 LiveTalking 或检查模型目录。"

    GENAVATAR_ARGS=(
      "$GENAVATAR_SCRIPT"
      --video_path "$ANCHOR_VIDEO"
      --avatar_id "$LIVETALKING_AVATAR_ID"
    )
    if [[ "$LIVETALKING_MODEL" == "musetalk" ]]; then
      if script_has_flag "$GENAVATAR_SCRIPT" "--version"; then
        GENAVATAR_ARGS+=(--version v15)
      fi
    elif script_has_flag "$GENAVATAR_SCRIPT" "--img_size"; then
      GENAVATAR_ARGS+=(--img_size 256)
    else
      log "当前 Wav2Lip genavatar.py 未声明 --img_size，沿用上游默认值。"
    fi

    GENAVATAR_MARKER="${WORK_TEMP_DIR}/genavatar.marker"
    touch -- "$GENAVATAR_MARKER" || fail "无法创建头像生成时间标记。"

    log "生成主头像：model=${LIVETALKING_MODEL}, avatar_id=${LIVETALKING_AVATAR_ID}"
    if ! (cd -- "$LIVETALKING_DIR" && "$PYTHON_BIN" "${GENAVATAR_ARGS[@]}"); then
      fail "LiveTalking genavatar.py 执行失败。请检查模型权重、CUDA/Python 依赖与 ${ANCHOR_VIDEO}。"
    fi

    UPSTREAM_AVATAR="${LIVETALKING_DIR}/data/avatars/${LIVETALKING_AVATAR_ID}"
    if same_directory "$UPSTREAM_AVATAR" "$AVATAR_TARGET"; then
      [[ -d "${AVATAR_TARGET}/full_imgs" ]] ||
        fail "genavatar.py 已结束，但目标头像缺少 full_imgs：${AVATAR_TARGET}"
      log "头像已直接生成到目标目录：${AVATAR_TARGET}"
    elif [[ -d "${UPSTREAM_AVATAR}/full_imgs" ]] &&
      directory_has_newer_file "$UPSTREAM_AVATAR" "$GENAVATAR_MARKER"; then
      sync_generated_avatar "$UPSTREAM_AVATAR" "$AVATAR_TARGET" ||
        fail "无法将上游头像产物同步到 ${AVATAR_TARGET}。"
      log "已同步上游头像产物：${UPSTREAM_AVATAR} -> ${AVATAR_TARGET}"
    elif [[ -d "${AVATAR_TARGET}/full_imgs" ]] &&
      directory_has_newer_file "$AVATAR_TARGET" "$GENAVATAR_MARKER"; then
      log "头像已直接生成到目标目录：${AVATAR_TARGET}"
    elif [[ -d "${UPSTREAM_AVATAR}/full_imgs" ]]; then
      sync_generated_avatar "$UPSTREAM_AVATAR" "$AVATAR_TARGET" ||
        fail "无法将上游头像产物同步到 ${AVATAR_TARGET}。"
      log "已同步上游头像产物：${UPSTREAM_AVATAR} -> ${AVATAR_TARGET}"
    elif [[ -d "${AVATAR_TARGET}/full_imgs" ]]; then
      log "检测到目标头像产物：${AVATAR_TARGET}"
    else
      fail "genavatar.py 已结束，但未在 ${AVATAR_TARGET} 或 ${UPSTREAM_AVATAR} 找到 full_imgs。请检查上游输出路径。"
    fi
  fi
fi

ACTION_LIST_FILE="${WORK_TEMP_DIR}/action-clips.bin"
"$PYTHON_BIN" - "$ACTIONS_DIR" >"$ACTION_LIST_FILE" <<'PY'
import os
import re
import sys

root = sys.argv[1]
try:
    names = os.listdir(root)
except OSError as exc:
    print(f"无法读取动作目录 {root}: {exc}", file=sys.stderr)
    raise SystemExit(1)

files = []
for name in names:
    if name.startswith(".") or not name.lower().endswith(".mp4"):
        continue
    path = os.path.join(root, name)
    if os.path.isfile(path):
        files.append(name)


def natural_key(value: str):
    parts = re.split(r"(\d+)", value.casefold())
    return [(0, int(part)) if part.isdigit() else (1, part) for part in parts]


files.sort(key=natural_key)
output = sys.stdout.buffer
for name in files:
    output.write(os.fsencode(os.path.join(root, name)) + b"\0")
PY

ACTION_IDS=()
ACTION_FILES=()
ACTION_STATES=()
ACTION_COUNT=0
SEEN_IDS=$'\n'

while IFS= read -r -d '' clip; do
  filename="${clip##*/}"

  if [[ "$filename" =~ ^0*([0-9]{1,2})([^0-9]|$) ]]; then
    action_id=$((10#${BASH_REMATCH[1]}))
  else
    warn "跳过 ${filename}：文件名必须以 2..99 的整数开头；0 和 1 是 LiveTalking 内置保留状态。"
    continue
  fi

  if (( action_id < 2 || action_id > 99 )); then
    warn "跳过 ${filename}：audiotype ${action_id} 无效；0 和 1 为 LiveTalking 保留状态，自定义动作只能使用 2..99。"
    continue
  fi

  if [[ "$SEEN_IDS" == *$'\n'"${action_id}"$'\n'* ]]; then
    warn "跳过 ${filename}：audiotype ${action_id} 已被前面的动作文件占用。"
    continue
  fi
  SEEN_IDS="${SEEN_IDS}${action_id}"$'\n'

  action_dir="${ACTIONS_OUT_DIR}/action_${action_id}"
  if [[ "$FORCE_REBUILD" != "1" ]] && action_has_output "$action_dir"; then
    action_state="已复用"
    log "动作输出已完整，跳过重建：audiotype=${action_id}, ${filename}"
  else
    CURRENT_STAGING="$(mktemp -d "${ACTIONS_OUT_DIR}/.action_${action_id}.tmp.XXXXXX")" ||
      fail "无法创建动作 ${action_id} 的临时输出目录。"
    staging_dir="$CURRENT_STAGING"
    img_dir="${staging_dir}/img"
    aud_wav="${staging_dir}/aud.wav"
    mkdir -p -- "$img_dir" || fail "无法创建帧输出目录：${img_dir}"

    log "转换动作视频：audiotype=${action_id}, ${filename}"
    if ! "$FFMPEG_BIN" -hide_banner -loglevel warning -y -i "$clip" \
      -vf "fps=${FPS}" -start_number 0 "${img_dir}/%08d.png"; then
      fail "抽帧失败：${clip}。请确认视频可正常播放。"
    fi
    if [[ -z "$(find "$img_dir" -maxdepth 1 -type f -iname '*.png' \
      -size +0c -print -quit 2>/dev/null)" ]]; then
      fail "抽帧后没有得到 PNG 帧：${clip}"
    fi

    if ! write_action_audio "$clip" "$aud_wav"; then
      fail "生成动作音轨失败：${clip}"
    fi

    if [[ -e "$action_dir" || -L "$action_dir" ]]; then
      rm -rf -- "$action_dir" || fail "无法替换旧动作输出：${action_dir}"
    fi
    mv -- "$staging_dir" "$action_dir" || fail "无法写入动作输出目录：${action_dir}"
    CURRENT_STAGING=""
    action_state="已生成"
  fi

  ACTION_IDS+=("$action_id")
  ACTION_FILES+=("$filename")
  ACTION_STATES+=("$action_state")
  ACTION_COUNT=$((ACTION_COUNT + 1))
done <"$ACTION_LIST_FILE"

CUSTOM_JSON="${AVATAR_DIR}/custom_video.json"
CURRENT_JSON_TMP="$(mktemp "${AVATAR_DIR}/.custom_video.json.XXXXXX")" ||
  fail "无法创建 custom_video.json 临时文件。"

if (( ACTION_COUNT > 0 )); then
  "$PYTHON_BIN" - "$CURRENT_JSON_TMP" "$CONTAINER_AVATAR_ROOT" "$AVATAR_DIR" \
    "${ACTION_IDS[@]}" <<'PY'
import json
import sys

output_path = sys.argv[1]
container_root = sys.argv[2]
avatar_dir = sys.argv[3]
action_ids = sorted({int(value) for value in sys.argv[4:]})

if container_root == "":
    prefix = avatar_dir.rstrip("/")
else:
    prefix = container_root.rstrip("/")

entries = [
    {
        "audiotype": audiotype,
        "imgpath": f"{prefix}/actions/action_{audiotype}/img",
        "audiopath": f"{prefix}/actions/action_{audiotype}/aud.wav",
    }
    for audiotype in action_ids
]

with open(output_path, "w", encoding="utf-8") as handle:
    json.dump(entries, handle, ensure_ascii=False, indent=2)
    handle.write("\n")
PY
else
  "$PYTHON_BIN" - "$CURRENT_JSON_TMP" <<'PY'
import json
import sys

with open(sys.argv[1], "w", encoding="utf-8") as handle:
    json.dump([], handle, ensure_ascii=False, indent=2)
    handle.write("\n")
PY
fi

"$PYTHON_BIN" -m json.tool "$CURRENT_JSON_TMP" >/dev/null ||
  fail "生成的 custom_video.json 不是合法 JSON。"
mv -- "$CURRENT_JSON_TMP" "$CUSTOM_JSON" || fail "无法写入 ${CUSTOM_JSON}"
CURRENT_JSON_TMP=""

log "已生成动作配置：${CUSTOM_JSON}"
if (( ACTION_COUNT > 0 )); then
  printf 'audiotype  状态    源文件\n'
  for ((index = 0; index < ACTION_COUNT; index++)); do
    printf '%-10s  %-6s  %s\n' \
      "${ACTION_IDS[$index]}" "${ACTION_STATES[$index]}" "${ACTION_FILES[$index]}"
  done
else
  warn "未发现有效的编号动作视频，custom_video.json 已写入空数组。"
fi

log "完成。请在 PersonaCast 才艺库中用 livetalking_audiotype 绑定上述 2..99 的动作编号。"
