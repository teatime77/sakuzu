#!/usr/bin/env bash
# ==============================================================================
# sakuzu Step AZ-1 Colab 自動起動スクリプト
#
# 処理内容:
#   1. dist/（未生成または --force-build 時のみ npx vite build）＋ AZ-1 必要ファイル群を
#      tmp/colab_az1_bundle.tar に梱包
#   2. バンドル（colab_az1_bundle.tar）と専用ノートブック（tools/colab_az1_backplay.ipynb）を
#      Google Drive の指定フォルダ（既定: sakuzu）へアップロード／上書き更新
#   3. アップロードしたノートブックの Colab URL（https://colab.research.google.com/drive/<FILE_ID>）
#      をブラウザで自動で開く（--no-open で省略可）
#
# アップロード手段（--uploader auto|gdrive|rclone|none）:
#   - gdrive : Antigravity の gdrive プラグイン CLI が PATH にある場合に使用
#   - rclone : rclone が導入済みの場合に使用（既定リモート: gdrive:sakuzu）
#   - none   : バンドル作成のみ実施
#
# 使い方:
#   ./tools/colab_launch_az1.sh
#   ./tools/colab_launch_az1.sh --force-build
#   ./tools/colab_launch_az1.sh --uploader rclone --rclone-remote gdrive:sakuzu
#   ./tools/colab_launch_az1.sh --uploader none
#   ./tools/colab_launch_az1.sh --no-open
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

BUNDLE_PATH="${BUNDLE_PATH:-tmp/colab_az1_bundle.tar}"
NOTEBOOK_PATH="${NOTEBOOK_PATH:-tools/colab_az1_backplay.ipynb}"
DRIVE_FOLDER="${DRIVE_FOLDER:-sakuzu}"
RCLONE_REMOTE="${RCLONE_REMOTE:-gdrive:sakuzu}"
UPLOADER="${UPLOADER:-auto}"
FORCE_BUILD=0
INCLUDE_EXERCISES=1
AUTO_OPEN=1

while [[ $# -gt 0 ]]; do
    case "$1" in
        --force-build)
            FORCE_BUILD=1
            shift
            ;;
        --no-exercises)
            INCLUDE_EXERCISES=0
            shift
            ;;
        --bundle)
            BUNDLE_PATH="${2:?--bundle requires a path}"
            shift 2
            ;;
        --notebook)
            NOTEBOOK_PATH="${2:?--notebook requires a path}"
            shift 2
            ;;
        --drive-folder)
            DRIVE_FOLDER="${2:?--drive-folder requires a folder name}"
            shift 2
            ;;
        --uploader)
            UPLOADER="${2:?--uploader requires auto|gdrive|rclone|none}"
            shift 2
            ;;
        --rclone-remote)
            RCLONE_REMOTE="${2:?--rclone-remote requires a remote path (e.g. gdrive:sakuzu)}"
            shift 2
            ;;
        --no-open)
            AUTO_OPEN=0
            shift
            ;;
        -h|--help)
            sed -n '2,25p' "$0"
            exit 0
            ;;
        *)
            echo "Unknown option: $1" >&2
            exit 1
            ;;
    esac
done

# ------------------------------------------------------------------------------
# 1. フロントエンド確認 ＆ AZ-1 バンドル作成
# ------------------------------------------------------------------------------
if [[ "$FORCE_BUILD" -eq 1 ]] || [[ ! -f "dist/plane/index.html" ]]; then
    echo "[colab_launch_az1] 1/3 Building static frontend (npx vite build) -> dist/"
    npx vite build
else
    echo "[colab_launch_az1] 1/3 Using existing dist/plane/index.html (--force-build to rebuild)."
fi

for req in \
    "$NOTEBOOK_PATH" \
    dist/plane/index.html \
    public/drawings \
    tools/serve_dist.py \
    tools/build_backplay_traces.py \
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
    tools/build_backplay_traces.py
    tools/eval_visual_student.py
    tools/train_visual_student.py
    tools/train_theorem_detector.py
    tools/compare_eval_runs.py
    tools/distill_trajectories.py
)

if [[ -f "tools/generate_dataset.py" ]]; then
    TAR_ITEMS+=(tools/generate_dataset.py)
fi

if [[ -f "tools/train_grpo.py" ]]; then
    TAR_ITEMS+=(tools/train_grpo.py)
fi

if [[ -f "tools/run_alphazero_backplay.py" ]]; then
    TAR_ITEMS+=(tools/run_alphazero_backplay.py)
fi

if [[ "$INCLUDE_EXERCISES" -eq 1 ]] && [[ -d "public/exercises" ]]; then
    EX_COUNT="$(find public/exercises -type f -name '*.json' | wc -l | tr -d ' ')"
    if [[ "$EX_COUNT" -gt 0 ]]; then
        echo "[colab_launch_az1] Including public/exercises ($EX_COUNT JSON files)"
        TAR_ITEMS+=(public/exercises)
    fi
fi

if [[ -d "public/exercises_holdout" ]]; then
    HO_COUNT="$(find public/exercises_holdout -type f -name '*.json' | wc -l | tr -d ' ')"
    if [[ "$HO_COUNT" -gt 0 ]]; then
        echo "[colab_launch_az1] Including public/exercises_holdout ($HO_COUNT JSON files)"
        TAR_ITEMS+=(public/exercises_holdout)
    fi
fi

mkdir -p "$(dirname "$BUNDLE_PATH")"
tar -cf "$BUNDLE_PATH" "${TAR_ITEMS[@]}"
SIZE_H="$(du -h "$BUNDLE_PATH" | cut -f1)"
echo "[colab_launch_az1] Bundle ready: $BUNDLE_PATH ($SIZE_H)"

# ------------------------------------------------------------------------------
# 2. アップロード手段の解決 ＆ Google Drive へのアップロード
# ------------------------------------------------------------------------------
if [[ "$UPLOADER" == "auto" ]]; then
    if command -v gdrive >/dev/null 2>&1; then
        UPLOADER="gdrive"
    elif command -v rclone >/dev/null 2>&1; then
        UPLOADER="rclone"
    else
        UPLOADER="none"
    fi
fi

extract_first_id_from_json() {
    python3 -c '
import json, sys
raw = sys.stdin.read().strip()
if not raw:
    sys.exit(0)
data = json.loads(raw)
if isinstance(data, dict):
    if isinstance(data.get("files"), list):
        items = data["files"]
    elif "id" in data:
        print(data["id"])
        sys.exit(0)
    else:
        items = []
elif isinstance(data, list):
    items = data
else:
    items = []
for item in items:
    if isinstance(item, dict) and item.get("id"):
        print(item["id"])
        sys.exit(0)
'
}

gdrive_upsert_file() {
    local local_file="$1"
    local parent_id="$2"
    local mime_type="${3:-}"
    local base_name
    base_name="$(basename "$local_file")"

    local existing_id=""
    existing_id="$(gdrive readonly search --parent-id "$parent_id" --name-exact "$base_name" --json | extract_first_id_from_json || true)"

    if [[ -n "$existing_id" ]]; then
        echo "[colab_launch_az1] Updating existing Drive file: $base_name (id=$existing_id)" >&2
        if [[ -n "$mime_type" ]]; then
            gdrive mutate update "$existing_id" "$local_file" --mime-type "$mime_type" >/dev/null
        else
            gdrive mutate update "$existing_id" "$local_file" >/dev/null
        fi
        printf '%s\n' "$existing_id"
    else
        echo "[colab_launch_az1] Uploading new Drive file: $base_name -> folder=$parent_id" >&2
        local up_json=""
        if [[ -n "$mime_type" ]]; then
            up_json="$(gdrive mutate upload "$local_file" --parent "$parent_id" --mime-type "$mime_type" --json)"
        else
            up_json="$(gdrive mutate upload "$local_file" --parent "$parent_id" --json)"
        fi
        printf '%s' "$up_json" | extract_first_id_from_json
    fi
}

COLAB_URL=""

case "$UPLOADER" in
    gdrive)
        echo "[colab_launch_az1] 2/3 Uploading via gdrive CLI -> MyDrive/${DRIVE_FOLDER}/"
        FOLDER_ID="$(gdrive readonly search --name-exact "$DRIVE_FOLDER" --type folder --json | extract_first_id_from_json || true)"
        if [[ -z "$FOLDER_ID" ]]; then
            echo "[colab_launch_az1] Creating Drive folder: $DRIVE_FOLDER"
            FOLDER_ID="$(gdrive mutate mkdir "$DRIVE_FOLDER" --json | extract_first_id_from_json)"
        fi
        if [[ -z "$FOLDER_ID" ]]; then
            echo "ERROR: Failed to resolve or create Drive folder: $DRIVE_FOLDER" >&2
            exit 1
        fi

        BUNDLE_ID="$(gdrive_upsert_file "$BUNDLE_PATH" "$FOLDER_ID" "")"
        NOTEBOOK_ID="$(gdrive_upsert_file "$NOTEBOOK_PATH" "$FOLDER_ID" "application/vnd.google.colaboratory")"
        echo "[colab_launch_az1] Uploaded bundle (id=${BUNDLE_ID:-unknown}) and notebook (id=${NOTEBOOK_ID:-unknown})"
        if [[ -n "$NOTEBOOK_ID" ]]; then
            COLAB_URL="https://colab.research.google.com/drive/${NOTEBOOK_ID}"
        fi
        ;;
    rclone)
        echo "[colab_launch_az1] 2/3 Uploading via rclone -> ${RCLONE_REMOTE}/"
        rclone copy --progress "$BUNDLE_PATH" "${RCLONE_REMOTE}/"
        rclone copy --progress "$NOTEBOOK_PATH" "${RCLONE_REMOTE}/"
        NB_NAME="$(basename "$NOTEBOOK_PATH")"
        NOTEBOOK_ID="$(rclone lsjson "${RCLONE_REMOTE}/${NB_NAME}" | python3 -c '
import json, sys
items = json.load(sys.stdin)
for it in items:
    if isinstance(it, dict) and it.get("ID"):
        print(it["ID"])
        break
' || true)"
        if [[ -n "$NOTEBOOK_ID" ]]; then
            COLAB_URL="https://colab.research.google.com/drive/${NOTEBOOK_ID}"
        fi
        ;;
    none)
        echo "[colab_launch_az1] 2/3 Upload skipped (neither gdrive nor rclone found, or --uploader none)."
        echo "  手動手順:"
        echo "    1. $BUNDLE_PATH と $NOTEBOOK_PATH を Google Drive の「マイドライブ/${DRIVE_FOLDER}/」へアップロード"
        echo "    2. Google Drive 上の $(basename "$NOTEBOOK_PATH") を「Google Colaboratory で開く」"
        echo "  （ローカルから自動アップロードする場合は rclone を導入し --uploader rclone --rclone-remote gdrive:${DRIVE_FOLDER} を指定）"
        exit 0
        ;;
    *)
        echo "ERROR: Unsupported --uploader value: $UPLOADER (expected auto|gdrive|rclone|none)" >&2
        exit 1
        ;;
esac

# ------------------------------------------------------------------------------
# 3. ブラウザで Colab ノートブックを開く
# ------------------------------------------------------------------------------
if [[ -n "$COLAB_URL" ]]; then
    echo "[colab_launch_az1] 3/3 Colab URL: $COLAB_URL"
    if [[ "$AUTO_OPEN" -eq 1 ]]; then
        if command -v wslview >/dev/null 2>&1; then
            wslview "$COLAB_URL" >/dev/null 2>&1 &
        elif command -v xdg-open >/dev/null 2>&1; then
            xdg-open "$COLAB_URL" >/dev/null 2>&1 &
        elif command -v open >/dev/null 2>&1; then
            open "$COLAB_URL" >/dev/null 2>&1 &
        else
            echo "[colab_launch_az1] ブラウザ起動コマンドが見つからないため、上の URL をブラウザで開いてください。"
        fi
    fi
else
    echo "[colab_launch_az1] 3/3 ノートブック ID を取得できませんでした。Google Drive の「マイドライブ/${DRIVE_FOLDER}/$(basename "$NOTEBOOK_PATH")」を開いてください。"
fi
