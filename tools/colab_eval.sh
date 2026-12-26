#!/usr/bin/env bash
# ==============================================================================
# Colab で学習したチェックポイント（checkpoints/）をローカルでライブ評価するスクリプト
#
# 使い方:
#   ./tools/colab_eval.sh
#   ./tools/colab_eval.sh public/drawings/01_直線と角/平行線の錯角は等しい.json --headed --speed 1.0
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

VENV_DIR="${VENV_DIR:-${VIRTUAL_ENV:-$HOME/venv/sakuzu}}"
URL="${SAKUZU_URL:-http://127.0.0.1:5173/plane/}"
PURE_CLICK_CKPT="${PURE_CLICK_CKPT:-checkpoints/pure_click/best.pt}"
DETECTOR_CKPT="${DETECTOR_CKPT:-checkpoints/theorem_detector/best.pt}"
OUT_DIR="${OUT_DIR:-eval_runs/colab_two_mode}"

DRAWING="public/drawings/01_直線と角/平行線の錯角は等しい.json"
EXTRA_ARGS=()

if [[ $# -gt 0 && "$1" != -* ]]; then
    DRAWING="$1"
    shift
fi
EXTRA_ARGS=("$@")

if [[ ! -f "$VENV_DIR/bin/activate" ]]; then
    echo "ERROR: Python virtualenv not found at: $VENV_DIR" >&2
    exit 1
fi
# shellcheck disable=SC1090
source "$VENV_DIR/bin/activate"

if [[ ! -f "$PURE_CLICK_CKPT" ]]; then
    echo "ERROR: PureClick checkpoint not found: $PURE_CLICK_CKPT" >&2
    echo "Google Drive の sakuzu/checkpoints/pure_click/best.pt を配置してください。" >&2
    exit 1
fi

VITE_PID=""
cleanup() {
    if [[ -n "$VITE_PID" ]] && kill -0 "$VITE_PID" 2>/dev/null; then
        kill "$VITE_PID" 2>/dev/null || true
        wait "$VITE_PID" 2>/dev/null || true
    fi
}
trap cleanup EXIT

if ! python3 -c "import urllib.request; urllib.request.urlopen('$URL', timeout=2)" 2>/dev/null; then
    echo "[colab_eval] Starting temporary Vite server on 127.0.0.1:5173..."
    mkdir -p tmp
    npm run dev -- --host 127.0.0.1 --port 5173 > tmp/colab_eval_vite.log 2>&1 &
    VITE_PID=$!
    for _ in $(seq 1 40); do
        if python3 -c "import urllib.request; urllib.request.urlopen('$URL', timeout=1)" 2>/dev/null; then
            break
        fi
        sleep 0.5
    done
fi

CMD=(
    python tools/eval_visual_student.py
    --url "$URL"
    --drawing "$DRAWING"
    --checkpoint "$PURE_CLICK_CKPT"
    --output "$OUT_DIR"
)

if [[ -f "$DETECTOR_CKPT" ]]; then
    echo "[colab_eval] 2-mode evaluation: PureClick + TheoremDetector"
    CMD+=(--detector-checkpoint "$DETECTOR_CKPT")
else
    echo "[colab_eval] Detector checkpoint not found ($DETECTOR_CKPT); falling back to --oracle-theorem-detect"
    CMD+=(--oracle-theorem-detect)
fi

CMD+=("${EXTRA_ARGS[@]}")
echo "[colab_eval] Running: ${CMD[*]}"
"${CMD[@]}"
