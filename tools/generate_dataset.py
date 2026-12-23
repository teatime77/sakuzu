"""
作図集・定理集のJSONをPlaywright経由で作図アプリ上で1ステップずつ自動実行し、
各ステップのキャンバス画像（PNG）と教師データ（ツール番号・クリック座標等）を保存するスクリプト。

使い方:
    1. 作図アプリのdevサーバーを起動する:
         npm run dev
    2. 本スクリプトを実行する:
         python tools/generate_dataset.py --input public/drawings --output dataset_out
"""

import argparse
import base64
import json
from pathlib import Path
from typing import Any

from playwright.sync_api import sync_playwright


def save_data_url_png(data_url: str, output_path: Path) -> None:
    """DataURL形式のPNG画像をファイルへ保存する。"""
    prefix = "data:image/png;base64,"
    if not data_url.startswith(prefix):
        raise ValueError(f"Unexpected image data URL format: {data_url[:32]}")
    raw = base64.b64decode(data_url[len(prefix):])
    output_path.write_bytes(raw)


def process_drawing(page: Any, json_path: Path, out_dir: Path) -> dict[str, Any]:
    """1つの作図JSONをステップ実行し、画像群とsteps.jsonを保存する。"""
    drawing_data = json.loads(json_path.read_text(encoding="utf-8"))
    drawing_dir = out_dir / json_path.stem
    drawing_dir.mkdir(parents=True, exist_ok=True)

    load_info = page.evaluate(
        "async (data) => await window.__sakuzuAutomation.loadDrawing(data)",
        drawing_data,
    )
    canvas_info = page.evaluate("() => window.__sakuzuAutomation.getCanvasInfo()")

    steps: list[dict[str, Any]] = []
    step_idx = 0

    while True:
        # 操作実行「直前」のキャンバス画像を保存する（生徒AIへの入力画像）。
        image_name = f"step_{step_idx:04d}.png"
        data_url = page.evaluate("() => window.__sakuzuAutomation.captureCanvasPngBase64()")
        save_data_url_png(data_url, drawing_dir / image_name)

        result = page.evaluate("async () => await window.__sakuzuAutomation.stepNext()")
        if result["op"] == "done":
            break

        steps.append({
            "step": step_idx,
            "image": image_name,
            "op": result["op"],
            "tool_index": result["toolIndex"],
            "tool_name": result["toolName"],
            "pixel_x": result["pixelX"],
            "pixel_y": result["pixelY"],
            "norm_x": result["normX"],
            "norm_y": result["normY"],
            "shape_id": result["shapeId"],
            "enum_value": result["enumValue"],
        })
        step_idx += 1

        if result["done"]:
            # 最終状態（証明・作図完了後）の画像も保存する。
            final_image = f"step_{step_idx:04d}.png"
            final_url = page.evaluate("() => window.__sakuzuAutomation.captureCanvasPngBase64()")
            save_data_url_png(final_url, drawing_dir / final_image)
            break

    meta = {
        "source": str(json_path),
        "total_operations": load_info["totalSteps"],
        "canvas": canvas_info,
        "steps": steps,
    }
    (drawing_dir / "steps.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return meta


def main() -> None:
    """CLI引数を解析し、指定ディレクトリまたは単一JSONからデータセットを生成する。"""
    parser = argparse.ArgumentParser(description="Playwright dataset generator for sakuzu")
    parser.add_argument(
        "--url",
        default="http://127.0.0.1:5173/plane/",
        help="作図アプリのURL（既定: http://127.0.0.1:5173/plane/）",
    )
    parser.add_argument(
        "--input",
        default="public/drawings",
        help="入力JSONファイルまたはディレクトリ（既定: public/drawings）",
    )
    parser.add_argument(
        "--output",
        default="tmp/dataset",
        help="画像と教師データの出力ディレクトリ（既定: tmp/dataset）",
    )
    parser.add_argument(
        "--headed",
        action="store_true",
        help="ブラウザウィンドウを表示して実行する",
    )
    args = parser.parse_args()

    input_path = Path(args.input)
    if input_path.is_file():
        json_files = [input_path]
    else:
        json_files = sorted(input_path.glob("*.json"))

    if not json_files:
        raise SystemExit(f"JSONファイルが見つかりません: {input_path}")

    out_dir = Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=not args.headed)
        page = browser.new_page(viewport={"width": 1440, "height": 960})
        page.goto(args.url, wait_until="networkidle")
        page.wait_for_function("() => document.documentElement.dataset.sakuzuReady === 'true'")

        # ツール番号とツール名の対応表を保存する。
        catalog = page.evaluate("() => window.__sakuzuAutomation.getToolCatalog()")
        (out_dir / "tool_catalog.json").write_text(
            json.dumps(catalog, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

        for json_file in json_files:
            print(f"Processing: {json_file.name}")
            meta = process_drawing(page, json_file, out_dir)
            print(f"  -> {len(meta['steps'])} steps saved to {out_dir / json_file.stem}")

        browser.close()


if __name__ == "__main__":
    main()
