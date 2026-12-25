"""
非言語・純粋視覚生徒AI（VisualGeometryNet）のチェックポイント（best.pt）を使い、
Playwright 経由で sakuzu をライブ操作させて証明テストを行う推論スクリプト。

特徴:
    - 定理名・テキスト・shapeId を一切AIへ渡さない。
    - ラベルなしの純粋図形画像（現在＋直前）と選択中ツール番号のみから、
      AIが空間ヒートマップ（64x64）で直感的にクリック位置とツールを出力する。
    - 予測したヒートマップを画像へ重ねた可視化PNG（heatmap_XXXX.png）も保存する。

使い方:
    python tools/eval_visual_student.py \
        --drawing public/drawings/03_相似・線分の比・三平方の定理/平行線と線分の比.json \
        --checkpoint checkpoints/visual_student/best.pt \
        --output eval_runs/visual_test1 --headed --speed 1.0
"""

from __future__ import annotations

import argparse
import base64
import io
import json
from pathlib import Path
import time
from typing import Any

from playwright.sync_api import sync_playwright

from train_visual_student import ID_TO_OP, build_model_class


def decode_data_url_png(data_url: str) -> bytes:
    """DataURL形式のPNG画像をバイト列へデコードする。"""
    prefix = "data:image/png;base64,"
    if not data_url.startswith(prefix):
        raise ValueError(f"Unexpected image data URL: {data_url[:32]}")
    return base64.b64decode(data_url[len(prefix):])


def save_heatmap_overlay(png_bytes: bytes, heatmap_2d: Any, out_path: Path) -> None:
    """空間ヒートマップ（0..1）を元の図形PNGへ半透明赤色で重ねて保存する。"""
    from PIL import Image

    base = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
    w, h = base.size

    hm = heatmap_2d.detach().cpu()
    hm = hm - hm.min()
    max_v = float(hm.max().item())
    if max_v > 0:
        hm = hm / max_v

    gh, gw = hm.shape
    alpha_bytes = bytearray(int(min(255, max(0, float(v) * 180.0))) for v in hm.flatten().tolist())
    alpha_img = Image.frombytes("L", (gw, gh), bytes(alpha_bytes)).resize((w, h), Image.BILINEAR)
    red_layer = Image.new("RGBA", (w, h), (239, 68, 68, 0))
    red_layer.putalpha(alpha_img)

    blended = Image.alpha_composite(base, red_layer).convert("RGB")
    blended.save(out_path)


def run_eval(args: argparse.Namespace) -> None:
    """学習済み VisualGeometryNet を読み込み、sakuzu 上でライブ証明テストを実行する。"""
    import torch
    from PIL import Image

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    ckpt = torch.load(args.checkpoint, map_location=device, weights_only=False)
    meta = ckpt["meta"]
    img_size = int(ckpt["img_size"])
    hm_size = int(ckpt["hm_size"])

    VisualGeometryNet = build_model_class()
    model = VisualGeometryNet(num_tools=meta["num_tools"], num_enums=meta["num_enums"]).to(device)
    model.load_state_dict(ckpt["model_state"])
    model.eval()

    tool_idx_to_name = {int(item["index"]): str(item["name"]) for item in meta.get("tool_catalog", [])}
    tool_name_to_idx = {v: k for k, v in tool_idx_to_name.items()}
    enum_values: list[int] = [int(v) for v in meta.get("enum_values", [])]

    def png_to_tensor(png_bytes: bytes) -> torch.Tensor:
        img = Image.open(io.BytesIO(png_bytes)).convert("RGB").resize((img_size, img_size), Image.BILINEAR)
        data = torch.frombuffer(bytearray(img.tobytes()), dtype=torch.uint8)
        return data.view(img_size, img_size, 3).permute(2, 0, 1).float() / 255.0

    drawing_path = Path(args.drawing)
    drawing_data = json.loads(drawing_path.read_text(encoding="utf-8"))
    all_ops: list[dict[str, Any]] = drawing_data.get("operations", [])
    start_idx = int(drawing_data.get("theoremStartIndex", len(all_ops)))
    hypothesis_ops = all_ops[:start_idx]

    out_dir = Path(args.output) / drawing_path.stem
    images_dir = out_dir / "images"
    images_dir.mkdir(parents=True, exist_ok=True)
    step_delay_ms = (400.0 / args.speed) if (args.headed and args.speed > 0) else 0.0

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=not args.headed)
        context = browser.new_context(viewport={"width": 1440, "height": 960}, device_scale_factor=1)
        page = context.new_page()
        page.goto(args.url, wait_until="networkidle")
        page.wait_for_function("() => document.documentElement.dataset.sakuzuReady === 'true'")

        # 1. 仮定部分を作図
        page.evaluate(
            "async (data) => await window.__sakuzuAutomation.loadDrawing(data)",
            {"version": drawing_data.get("version", 3), "operations": hypothesis_ops},
        )
        active_tool_idx = 0
        for op in hypothesis_ops:
            page.evaluate("async () => await window.__sakuzuAutomation.stepNext()")
            if op.get("op") == "tool" and op.get("name") in tool_name_to_idx:
                active_tool_idx = tool_name_to_idx[op["name"]]

        initial_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        prev_tensor: torch.Tensor | None = None
        trace: list[dict[str, Any]] = []
        predicted_ops: list[dict[str, Any]] = []
        stop_reason = "max_steps"
        t0 = time.perf_counter()

        # 2. 純粋視覚推論ループ（テキスト・定理名・ID一切なし）
        for step_i in range(args.max_steps):
            cap = page.evaluate(
                "(opts) => window.__sakuzuAutomation.captureAiCanvasWithViewport(opts)",
                {"size": args.ai_size, "showLabels": False},
            )
            png_bytes = decode_data_url_png(cap["dataUrl"])
            vp = cap["viewport"]
            (images_dir / f"step_{step_i:04d}.png").write_bytes(png_bytes)

            curr_tensor = png_to_tensor(png_bytes)
            if prev_tensor is None:
                prev_tensor = curr_tensor

            img_pair = torch.cat([prev_tensor, curr_tensor], dim=0).unsqueeze(0).to(device)
            tool_t = torch.tensor([active_tool_idx], dtype=torch.long, device=device)

            with torch.no_grad():
                out = model(img_pair, tool_t)
                op_id = int(out["op_logits"].argmax(dim=1).item())
                op_name = ID_TO_OP[op_id]
                hm_probs = torch.softmax(out["heatmap_logits"].flatten(1), dim=1).view(hm_size, hm_size)

            if op_name == "done":
                trace.append({"step": step_i, "op": "done", "ok": True, "error": None})
                stop_reason = "done"
                break

            action: dict[str, Any]
            if op_name == "tool":
                pred_tool_idx = int(out["tool_logits"].argmax(dim=1).item())
                pred_tool_name = tool_idx_to_name.get(pred_tool_idx, "SelectionTool")
                action = {"op": "tool", "name": pred_tool_name}
            elif op_name == "click":
                flat_idx = int(hm_probs.flatten().argmax().item())
                gy = flat_idx // hm_size
                gx = flat_idx % hm_size
                u = (gx + 0.5) / hm_size
                v = (gy + 0.5) / hm_size
                draw_x = float(vp["minX"]) + u * float(vp["span"])
                draw_y = float(vp["minY"]) + (1.0 - v) * float(vp["span"])
                action = {"op": "click", "x": round(draw_x, 4), "y": round(draw_y, 4)}
                save_heatmap_overlay(png_bytes, hm_probs, images_dir / f"heatmap_{step_i:04d}.png")
            elif op_name == "enum" and enum_values:
                pred_enum_cls = int(out["enum_logits"].argmax(dim=1).item())
                pred_enum_val = enum_values[min(pred_enum_cls, len(enum_values) - 1)]
                action = {"op": "enum", "value": pred_enum_val}
            else:
                stop_reason = "unsupported_op"
                break

            exec_res = page.evaluate(
                "async (op) => await window.__sakuzuAutomation.executeOperation(op)",
                action,
            )
            trace.append({
                "step": step_i,
                "action": action,
                "ok": bool(exec_res["ok"]),
                "error": exec_res["error"],
                "shapes_after": exec_res["shapesAfter"],
                "relations_after": exec_res["relationsAfter"],
            })

            if not exec_res["ok"]:
                stop_reason = "exec_error"
                break

            predicted_ops.append(action)
            if exec_res["currentTool"] in tool_name_to_idx:
                active_tool_idx = tool_name_to_idx[exec_res["currentTool"]]
            prev_tensor = curr_tensor

            if step_delay_ms > 0:
                page.wait_for_timeout(step_delay_ms)

        final_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        browser.close()

    elapsed = time.perf_counter() - t0
    summary = {
        "theorem": drawing_path.stem,
        "stop_reason": stop_reason,
        "predicted_steps": len(predicted_ops),
        "elapsed_sec": round(elapsed, 3),
        "new_shapes": final_state["shapeCount"] - initial_state["shapeCount"],
        "new_relations": final_state["relationCount"] - initial_state["relationCount"],
        "new_statements": final_state["statementCount"] - initial_state["statementCount"],
        "trace": trace,
    }
    (out_dir / "eval_result.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "predicted_drawing.json").write_text(
        json.dumps(
            {
                "version": drawing_data.get("version", 3),
                "operations": hypothesis_ops + predicted_ops,
                "theoremStartIndex": start_idx,
                "theoremConclusionShapeIds": drawing_data.get("theoremConclusionShapeIds", []),
            },
            ensure_ascii=False,
            indent=4,
        ),
        encoding="utf-8",
    )
    print(
        f"Done: theorem={drawing_path.stem} stop={stop_reason} steps={len(predicted_ops)} "
        f"new_shapes=+{summary['new_shapes']} new_relations=+{summary['new_relations']} "
        f"new_statements=+{summary['new_statements']}"
    )


def main() -> None:
    """CLI引数を解析して純粋視覚生徒AIの証明テストを実行する。"""
    parser = argparse.ArgumentParser(description="Evaluate non-linguistic VisualGeometryNet live on sakuzu")
    parser.add_argument("--url", default="http://127.0.0.1:5173/plane/", help="作図アプリのURL")
    parser.add_argument("--drawing", required=True, help="テスト対象の定理JSONファイル")
    parser.add_argument("--checkpoint", required=True, help="学習済みチェックポイント（best.pt）")
    parser.add_argument("--output", default="eval_runs/visual_latest", help="出力先ディレクトリ")
    parser.add_argument("--ai-size", type=int, default=672, help="キャプチャ正方形サイズ")
    parser.add_argument("--max-steps", type=int, default=40, help="最大ステップ数")
    parser.add_argument("--headed", action="store_true", help="ブラウザを表示して観察する")
    parser.add_argument("--speed", type=float, default=1.0, help="--headed時の再生速度倍率")
    args = parser.parse_args()
    run_eval(args)


if __name__ == "__main__":
    main()
