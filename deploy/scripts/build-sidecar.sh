#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
BACKEND_ROOT="$REPO_ROOT/backend"
STATIC_ROOT="$BACKEND_ROOT/static"
PYTHON_BIN="${PYTHON_BIN:-python3}"
EXECUTABLE_PATH="$BACKEND_ROOT/dist/personacast-backend/personacast-backend"
MISSING_ENTRYPOINTS=""

for entrypoint in stage.html console.html; do
  if [[ ! -f "$STATIC_ROOT/$entrypoint" ]]; then
    MISSING_ENTRYPOINTS="${MISSING_ENTRYPOINTS:+$MISSING_ENTRYPOINTS, }$entrypoint"
  fi
done

if [[ -n "$MISSING_ENTRYPOINTS" ]]; then
  echo "Missing canonical static entrypoints in $STATIC_ROOT: $MISSING_ENTRYPOINTS. Run node deploy/scripts/prepare-static.mjs first." >&2
  exit 1
fi

if [[ ! -f "$BACKEND_ROOT/main.py" ]]; then
  echo "Missing backend/main.py. Cannot build the PersonaCast sidecar." >&2
  exit 1
fi

if [[ ! -f "$BACKEND_ROOT/personacast-backend.spec" ]]; then
  echo "Missing backend/personacast-backend.spec. Cannot build the PersonaCast sidecar." >&2
  exit 1
fi

if ! "$PYTHON_BIN" -c "import PyInstaller" >/dev/null 2>&1; then
  echo "PyInstaller is unavailable for $PYTHON_BIN. Install build dependencies in CI first." >&2
  exit 1
fi

mkdir -p "$BACKEND_ROOT/dist" "$BACKEND_ROOT/build/pyinstaller"

echo "Building PersonaCast sidecar with $PYTHON_BIN"
(
  "$PYTHON_BIN" -m PyInstaller --clean --noconfirm --distpath "$BACKEND_ROOT/dist" --workpath "$BACKEND_ROOT/build/pyinstaller" "$BACKEND_ROOT/personacast-backend.spec"
)

if [[ ! -f "$EXECUTABLE_PATH" ]]; then
  echo "Sidecar build did not produce executable: $EXECUTABLE_PATH" >&2
  exit 1
fi

chmod +x "$EXECUTABLE_PATH"
if [[ ! -x "$EXECUTABLE_PATH" ]]; then
  echo "Sidecar executable is not runnable: $EXECUTABLE_PATH" >&2
  exit 1
fi
echo "Sidecar ready: $EXECUTABLE_PATH"
