#!/usr/bin/env bash
# ==============================================================================
# sakuzu Colab Pro 評価・蒸留・ロールアウト用バンドル作成スクリプト（ローカル実行用）
#
# 処理内容:
#   1. 必要に応じ `npx vite build` で静的フロントエンド（dist/）を生成
#   2. dist/・問題JSON群・評価/蒸留/比較/配信スクリプトを tmp/colab_eval_bundle.tar にまとめる
#   3. （任意）rclone 指定時は Google Drive へそのままアップロード
#
# 使い方:
#   ./tools/colab_prepare_eval.sh                           # ビルド＋評価バンドル作成（軽量: 約10〜20MB）
#   ./tools/colab_prepare_eval.sh --skip-build              # 既存の dist/ を使って再梱包のみ
#   ./tools/colab_prepare_eval.sh --no-exercises            # public/exercises を含めない
#   ./tools/colab_prepare_eval.sh --auto-dir <dir>          # Phase 5D 自律生成問題ディレクトリも同梱
#   ./tools/colab_prepare_eval.sh --rclone-remote gdrive:sakuzu
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

BUNDLE_PATH="${BUNDLE_PATH:-tmp/colab_eval_bundle.tar}"
SKIP_BUILD=0
INCLUDE_EXERCISES=1
AUTO_DIR="${AUTO_DIR:-public/exercises_auto}"
RCLONE_REMOTE=""

while [[ $# -gt 0 ]]; do
    case "$1" in
        --skip-build)
            SKIP_BUILD=1
            shift
            ;;
        --no-exercises)
            INCLUDE_EXERCISES=0
            shift
            ;;
        --auto-dir)
            AUTO_DIR="${2:?--auto-dir requires a directory path}"
            shift 2
            ;;
        --bundle)
            BUNDLE_PATH="${2:?--bundle requires a file path}"
            shift 2
            ;;
        --rclone-remote)
            RCLONE_REMOTE="${2:?--rclone-remote requires a remote path (e.g. gdrive:sakuzu)}"
            shift 2
            ;;
        -h|--help)
            sed -n '2,16p' "$0"
            exit 0
            ;;
        *)
            echo "Unknown option: $1" >&2
            exit 1
            ;;
    esac
done

if [[ "$SKIP_BUILD" -eq 0 ]]; then
    echo "[colab_prepare_eval] 1/2 Building static frontend (npx vite build) -> dist/"
    npx vite build
else
    echo "[colab_prepare_eval] 1/2 Skipping vite build (--skip-build)."
fi

for req in \
    dist/plane/index.html \
    public/drawings \
    tools/serve_dist.py \
    tools/eval_visual_student.py \
    tools/train_visual_student.py \
    tools/train_theorem_detector.py \
    tools/compare_eval_runs.py \
    tools/distill_trajectories.py; do
    if [[ ! -e "$req" ]]; then
        echo "ERROR: Required path missing: $req" >&2
        exit 1
    fi
done

TAR_ITEMS=(
    dist
    public/drawings
    tools/serve_dist.py
    tools/eval_visual_student.py
    tools/train_visual_student.py
    tools/train_theorem_detector.py
    tools/compare_eval_runs.py
    tools/distill_trajectories.py
)

if [[ -f "tools/train_grpo.py" ]]; then
    TAR_ITEMS+=(tools/train_grpo.py)
fi

if [[ "$INCLUDE_EXERCISES" -eq 1 ]] && [[ -d "public/exercises" ]]; then
    EX_COUNT="$(find public/exercises -type f -name '*.json' | wc -l | tr -d ' ')"
    if [[ "$EX_COUNT" -gt 0 ]]; then
        echo "[colab_prepare_eval] Including public/exercises ($EX_COUNT JSON files)"
        TAR_ITEMS+=(public/exercises)
    fi
fi

if [[ -n "$AUTO_DIR" ]] && [[ -d "$AUTO_DIR" ]]; then
    AUTO_COUNT="$(find "$AUTO_DIR" -type f -name '*.json' | wc -l | tr -d ' ')"
    if [[ "$AUTO_COUNT" -gt 0 ]]; then
        echo "[colab_prepare_eval] Including auto-generated exercises: $AUTO_DIR ($AUTO_COUNT JSON files)"
        TAR_ITEMS+=("$AUTO_DIR")
    fi
fi

echo "[colab_prepare_eval] 2/2 Creating Colab eval bundle -> $BUNDLE_PATH"
mkdir -p "$(dirname "$BUNDLE_PATH")"
tar -cf "$BUNDLE_PATH" "${TAR_ITEMS[@]}"

SIZE_H="$(du -h "$BUNDLE_PATH" | cut -f1)"
echo "[colab_prepare_eval] Bundle ready: $BUNDLE_PATH ($SIZE_H)"

if [[ -n "$RCLONE_REMOTE" ]]; then
    if ! command -v rclone >/dev/null 2>&1; then
        echo "ERROR: rclone is not installed." >&2
        exit 1
    fi
    echo "[colab_prepare_eval] Uploading via rclone -> ${RCLONE_REMOTE}/"
    rclone copy --progress "$BUNDLE_PATH" "${RCLONE_REMOTE}/"
    echo "[colab_prepare_eval] Upload complete."
else
    echo ""
    echo "次の手順:"
    echo "  1. $BUNDLE_PATH を Google Drive の「マイドライブ/sakuzu/colab_eval_bundle.tar」へアップロード"
    echo "  2. VS Code で tools/colab_eval.ipynb を開き、Select Kernel -> Colab (GPU: L4 推奨) で実行"
fi
