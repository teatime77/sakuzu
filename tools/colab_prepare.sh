#!/usr/bin/env bash
# ==============================================================================
# sakuzu Colab Pro 学習用バンドル作成スクリプト（ローカル実行用）
#
# 処理内容:
#   1. 必要に応じ Vite 開発サーバー（127.0.0.1:5173）を一時起動
#   2. 全定理テンプレートPNG出力（theorem_templates/）
#   3. 統合ワークスペース実データ＋実データOBB生成（dataset_workspace/）
#   4. 学習スクリプト＋データ一式を tmp/colab_bundle.tar にまとめる
#   5. （任意）rclone 指定時は Google Drive へそのままアップロード
#
# 使い方:
#   ./tools/colab_prepare.sh --colab-generate           # 【推奨・超軽量】dist/＋JSON＋スクリプトのみ梱包（約15MB、データ生成はColab側で実行）
#   ./tools/colab_prepare.sh --colab-generate --skip-build  # 既存 dist/ を使って軽量バンドルを再梱包
#   ./tools/colab_prepare.sh                            # ローカル生成: 39定理＋public/exercises 各5パターン拡張（計6倍）
#   ./tools/colab_prepare.sh --variants 2 --workers 4   # ローカル生成: 幾何拡張2パターン（計3倍）・4並列
#   ./tools/colab_prepare.sh --variants 0               # ローカル生成: 幾何拡張なし（元JSONのみ）
#   ./tools/colab_prepare.sh --no-exercises             # public/exercises を含めず39定理のみで生成
#   ./tools/colab_prepare.sh --exercises-dir <dir>      # 演習問題ディレクトリを明示指定
#   ./tools/colab_prepare.sh --distilled-dir <dir>      # Phase 5B-3 蒸留データセット同梱先を指定（既定: dataset_distilled）
#   ./tools/colab_prepare.sh --no-distilled             # dataset_distilled が存在しても同梱しない
#   ./tools/colab_prepare.sh --rollouts-dir <dir>       # Phase 5C GRPO ロールアウト同梱先を指定（既定: eval_runs/5c_rollouts）
#   ./tools/colab_prepare.sh --no-rollouts              # ロールアウト出力が存在しても同梱しない
#   ./tools/colab_prepare.sh --skip-generate            # 既存データ＋最新スクリプト（＋蒸留/ロールアウト）だけ再梱包
#   ./tools/colab_prepare.sh --workers 6                # 3/4 のデータ生成ワーカー数を指定（既定: CPU数から自動算出）
#   ./tools/colab_prepare.sh --rclone-remote gdrive:sakuzu
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

VENV_DIR="${VENV_DIR:-${VIRTUAL_ENV:-$HOME/venv/sakuzu}}"
URL="${SAKUZU_URL:-http://127.0.0.1:5173/plane/}"
BUNDLE_PATH="${BUNDLE_PATH:-tmp/colab_bundle.tar}"
VARIANTS="${AUG_VARIANTS:-5}"
EXERCISES_DIR="${EXERCISES_DIR:-public/exercises}"
DISTILLED_DIR="${DISTILLED_DIR:-dataset_distilled}"
ROLLOUTS_DIR="${ROLLOUTS_DIR:-eval_runs/5c_rollouts}"
DEFAULT_CPU_COUNT="$(nproc 2>/dev/null || echo 4)"
DEFAULT_WORKERS=$(( DEFAULT_CPU_COUNT > 2 ? DEFAULT_CPU_COUNT - 2 : 1 ))
if [[ "$DEFAULT_WORKERS" -gt 6 ]]; then
    DEFAULT_WORKERS=6
fi
WORKERS="${GEN_WORKERS:-$DEFAULT_WORKERS}"
INCLUDE_EXERCISES=1
INCLUDE_DISTILLED=1
INCLUDE_ROLLOUTS=1
SKIP_GENERATE=0
COLAB_GENERATE=0
SKIP_BUILD=0
RCLONE_REMOTE=""

while [[ $# -gt 0 ]]; do
    case "$1" in
        --colab-generate)
            COLAB_GENERATE=1
            shift
            ;;
        --skip-build)
            SKIP_BUILD=1
            shift
            ;;
        --skip-generate)
            SKIP_GENERATE=1
            shift
            ;;
        --variants)
            VARIANTS="${2:?--variants requires an integer (0 to disable augmentation)}"
            shift 2
            ;;
        --exercises-dir)
            EXERCISES_DIR="${2:?--exercises-dir requires a directory path}"
            shift 2
            ;;
        --no-exercises)
            INCLUDE_EXERCISES=0
            shift
            ;;
        --distilled-dir)
            DISTILLED_DIR="${2:?--distilled-dir requires a directory path}"
            shift 2
            ;;
        --no-distilled)
            INCLUDE_DISTILLED=0
            shift
            ;;
        --rollouts-dir)
            ROLLOUTS_DIR="${2:?--rollouts-dir requires a directory path}"
            shift 2
            ;;
        --no-rollouts)
            INCLUDE_ROLLOUTS=0
            shift
            ;;
        --rclone-remote)
            RCLONE_REMOTE="${2:?--rclone-remote requires a remote path (e.g. gdrive:sakuzu)}"
            shift 2
            ;;
        --bundle)
            BUNDLE_PATH="${2:?--bundle requires a file path}"
            shift 2
            ;;
        --workers)
            WORKERS="${2:?--workers requires a positive integer}"
            shift 2
            ;;
        -h|--help)
            sed -n '2,26p' "$0"
            exit 0
            ;;
        *)
            echo "Unknown option: $1" >&2
            exit 1
            ;;
    esac
done

if [[ "$COLAB_GENERATE" -eq 0 ]]; then
    if [[ ! -f "$VENV_DIR/bin/activate" ]]; then
        echo "ERROR: Python virtualenv not found at: $VENV_DIR" >&2
        echo "Set VENV_DIR=/path/to/venv and retry." >&2
        exit 1
    fi
    # shellcheck disable=SC1090
    source "$VENV_DIR/bin/activate"
fi

VITE_PID=""
cleanup() {
    if [[ -n "$VITE_PID" ]] && kill -0 "$VITE_PID" 2>/dev/null; then
        echo "[colab_prepare] Stopping temporary Vite server (PID=$VITE_PID)..."
        kill "$VITE_PID" 2>/dev/null || true
        wait "$VITE_PID" 2>/dev/null || true
    fi
}
trap cleanup EXIT

ensure_vite() {
    if python3 -c "import urllib.request; urllib.request.urlopen('$URL', timeout=2)" 2>/dev/null; then
        echo "[colab_prepare] Using running dev server at $URL"
        return 0
    fi
    echo "[colab_prepare] Starting temporary Vite server on 127.0.0.1:5173..."
    mkdir -p tmp
    npm run dev -- --host 127.0.0.1 --port 5173 > tmp/colab_prepare_vite.log 2>&1 &
    VITE_PID=$!

    for _ in $(seq 1 40); do
        if python3 -c "import urllib.request; urllib.request.urlopen('$URL', timeout=1)" 2>/dev/null; then
            echo "[colab_prepare] Vite server is ready."
            return 0
        fi
        sleep 0.5
    done
    echo "ERROR: Vite server did not become ready. See tmp/colab_prepare_vite.log" >&2
    exit 1
}

if [[ "$COLAB_GENERATE" -eq 1 ]]; then
    if [[ "$SKIP_BUILD" -eq 0 ]]; then
        echo "[colab_prepare] 1/2 Building static frontend (npx vite build) -> dist/"
        npx vite build
    else
        echo "[colab_prepare] 1/2 Skipping vite build (--skip-build)."
    fi

    for req in \
        dist/plane/index.html \
        public/drawings \
        tools/serve_dist.py \
        tools/augment_drawings.py \
        tools/generate_dataset.py \
        tools/train_visual_student.py \
        tools/train_theorem_detector.py; do
        if [[ ! -e "$req" ]]; then
            echo "ERROR: Required path missing: $req" >&2
            exit 1
        fi
    done

    TAR_ITEMS=(
        dist
        public/drawings
        tools/serve_dist.py
        tools/augment_drawings.py
        tools/generate_dataset.py
        tools/train_visual_student.py
        tools/train_theorem_detector.py
    )

    if [[ "$INCLUDE_EXERCISES" -eq 1 ]] && [[ -d "$EXERCISES_DIR" ]]; then
        EX_COUNT="$(find "$EXERCISES_DIR" -type f -name '*.json' | wc -l | tr -d ' ')"
        if [[ "$EX_COUNT" -gt 0 ]]; then
            echo "[colab_prepare] Including exercises for Colab generation: $EXERCISES_DIR ($EX_COUNT JSON files)"
            TAR_ITEMS+=("$EXERCISES_DIR")
        fi
    fi
else
    if [[ "$SKIP_GENERATE" -eq 0 ]]; then
        ensure_vite

        USE_EXERCISES=0
        if [[ "$INCLUDE_EXERCISES" -eq 1 ]] && [[ -d "$EXERCISES_DIR" ]]; then
            EX_COUNT="$(find "$EXERCISES_DIR" -type f -name '*.json' | wc -l | tr -d ' ')"
            if [[ "$EX_COUNT" -gt 0 ]]; then
                USE_EXERCISES=1
                echo "[colab_prepare] Exercises enabled: $EXERCISES_DIR ($EX_COUNT JSON files)"
            else
                echo "[colab_prepare] No exercise JSON files found in $EXERCISES_DIR (using public/drawings only)."
            fi
        elif [[ "$INCLUDE_EXERCISES" -eq 0 ]]; then
            echo "[colab_prepare] Exercises disabled (--no-exercises)."
        else
            echo "[colab_prepare] Exercises directory not found: $EXERCISES_DIR (using public/drawings only)."
        fi

        echo "[colab_prepare] 1/4 Exporting theorem templates (39 fixed classes from public/drawings) -> theorem_templates/"
        python tools/train_theorem_detector.py --export-templates \
            --url "$URL" \
            --drawings-dir public/drawings \
            --template-dir theorem_templates

        DATASET_INPUT_ARGS=(--input public/drawings)
        if [[ "$VARIANTS" -gt 0 ]]; then
            AUG_INPUT_ARGS=(--input public/drawings)
            if [[ "$USE_EXERCISES" -eq 1 ]]; then
                AUG_INPUT_ARGS+=(--input "$EXERCISES_DIR")
            fi
            echo "[colab_prepare] 2/4 Augmenting drawings (variants=$VARIANTS) -> drawings_augmented/"
            rm -rf drawings_augmented
            python tools/augment_drawings.py \
                "${AUG_INPUT_ARGS[@]}" \
                --output drawings_augmented \
                --variants "$VARIANTS"
            DATASET_INPUT_ARGS=(--input drawings_augmented)
        else
            echo "[colab_prepare] 2/4 Skipping geometric augmentation (--variants 0)."
            if [[ "$USE_EXERCISES" -eq 1 ]]; then
                DATASET_INPUT_ARGS+=(--input "$EXERCISES_DIR")
            fi
        fi

        echo "[colab_prepare] 3/4 Generating AI workspace dataset (+ real OBB + pairing order aug, workers=$WORKERS) -> dataset_workspace/"
        rm -rf dataset_workspace
        python tools/generate_dataset.py --ai-workspace \
            --url "$URL" \
            --drawings-root public/drawings \
            --workers "$WORKERS" \
            "${DATASET_INPUT_ARGS[@]}" \
            --output dataset_workspace
    else
        echo "[colab_prepare] Skipping data generation (--skip-generate)."
    fi

    for req in tools/train_visual_student.py tools/train_theorem_detector.py theorem_templates/catalog.json dataset_workspace; do
        if [[ ! -e "$req" ]]; then
            echo "ERROR: Required path missing: $req" >&2
            exit 1
        fi
    done

    TAR_ITEMS=(
        tools/train_visual_student.py
        tools/train_theorem_detector.py
        theorem_templates
        dataset_workspace
    )
fi

if [[ -f "tools/train_grpo.py" ]]; then
    TAR_ITEMS+=(tools/train_grpo.py)
fi

if [[ "$INCLUDE_DISTILLED" -eq 1 ]] && [[ -d "$DISTILLED_DIR" ]]; then
    DIST_COUNT="$(find "$DISTILLED_DIR" -type f -name 'workspace_samples.json' | wc -l | tr -d ' ')"
    if [[ "$DIST_COUNT" -gt 0 ]]; then
        echo "[colab_prepare] Including Phase 5B-3 distilled dataset: $DISTILLED_DIR ($DIST_COUNT episodes)"
        TAR_ITEMS+=("$DISTILLED_DIR")
    fi
fi

if [[ "$INCLUDE_ROLLOUTS" -eq 1 ]] && [[ -d "$ROLLOUTS_DIR" ]]; then
    ROLLOUT_COUNT="$(find "$ROLLOUTS_DIR" -type f -name 'rollout_group.json' | wc -l | tr -d ' ')"
    if [[ "$ROLLOUT_COUNT" -gt 0 ]]; then
        echo "[colab_prepare] Including Phase 5C rollout groups: $ROLLOUTS_DIR ($ROLLOUT_COUNT groups)"
        TAR_ITEMS+=("$ROLLOUTS_DIR")
    fi
fi

echo "[colab_prepare] 4/4 Creating Colab bundle -> $BUNDLE_PATH"
mkdir -p "$(dirname "$BUNDLE_PATH")"
# PNG と .f16z は既に圧縮済みのため無圧縮 tar の方が作成・Colab展開ともに高速
tar -cf "$BUNDLE_PATH" "${TAR_ITEMS[@]}"

SIZE_H="$(du -h "$BUNDLE_PATH" | cut -f1)"
echo "[colab_prepare] Bundle ready: $BUNDLE_PATH ($SIZE_H)"

if [[ -n "$RCLONE_REMOTE" ]]; then
    if ! command -v rclone >/dev/null 2>&1; then
        echo "ERROR: rclone is not installed." >&2
        exit 1
    fi
    echo "[colab_prepare] Uploading via rclone -> ${RCLONE_REMOTE}/"
    rclone copy --progress "$BUNDLE_PATH" "${RCLONE_REMOTE}/"
    echo "[colab_prepare] Upload complete."
else
    echo ""
    echo "次の手順:"
    echo "  1. $BUNDLE_PATH を Google Drive の「マイドライブ/sakuzu/colab_bundle.tar」へアップロード"
    echo "     （Antigravity にアップロードを依頼するか、Google Drive / rclone で転送）"
    echo "  2. VS Code で tools/colab_train.ipynb を開き、Select Kernel -> Colab (GPU: L4 または A100) で実行"
fi
