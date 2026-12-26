"""
非言語・純粋視覚生徒AI（PureClickGeometryNet）のチェックポイント（best.pt）を使い、
Playwright 経由で sakuzu の 512x512 統合画面を純粋クリックのみでライブ操作させて証明テストを行う推論スクリプト（Phase 3）。

特徴:
    - 定理名・テキスト・shapeId・ツール番号を一切 AI へ渡さない。
    - 入力は [curr(3ch), goal(3ch)] の 6ch @ 512x512 のみ。
    - 出力は 128x128 空間クリックヒートマップのみ。
    - 証明完了は sakuzu 側の自動目標達成判定（goalEvaluation.completed）で終了する。
    - Phase 4（物体検出AI）統合前の通常モード単体テスト用に、定理適用アイコンがクリックされた際に
      正解JSON内の定理を候補として渡す --oracle-theorem-detect オプションを備える。

使い方:
    python tools/eval_visual_student.py \
        --drawing public/drawings/01_直線と角/平行線の錯角は等しい.json \
        --checkpoint checkpoints/pure_click/best.pt \
        --output eval_runs/pure_click_test1 --oracle-theorem-detect --headed --speed 1.0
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

from train_visual_student import build_model_class


def decode_data_url_png(data_url: str) -> bytes:
    """DataURL形式のPNG画像をバイト列へデコードする。"""
    prefix = "data:image/png;base64,"
    if not data_url.startswith(prefix):
        raise ValueError(f"Unexpected image data URL: {data_url[:32]}")
    return base64.b64decode(data_url[len(prefix):])


def save_heatmap_overlay(png_bytes: bytes, heatmap_2d: Any, out_path: Path) -> None:
    """空間ヒートマップ（0..1）を元の統合画面PNGへ半透明赤色で重ねて保存する。"""
    from PIL import Image

    base = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
    w, h = base.size

    hm = heatmap_2d.detach().cpu()
    hm = hm - hm.min()
    max_v = float(hm.max().item())
    if max_v > 0:
        hm = hm / max_v

    gh, gw = hm.shape
    alpha_bytes = bytearray(int(min(255, max(0, float(v) * 185.0))) for v in hm.flatten().tolist())
    alpha_img = Image.frombytes("L", (gw, gh), bytes(alpha_bytes)).resize((w, h), Image.BILINEAR)
    red_layer = Image.new("RGBA", (w, h), (239, 68, 68, 0))
    red_layer.putalpha(alpha_img)

    blended = Image.alpha_composite(base, red_layer).convert("RGB")
    blended.save(out_path)


def build_oracle_candidates(drawing_data: dict[str, Any], drawings_root: Path) -> list[dict[str, Any]]:
    """Phase 3 単体評価用に、対象定理JSON内に含まれる定理適用候補をオラクル候補リストとして組み立てる。"""
    seen: set[str] = set()
    cands: list[dict[str, Any]] = []
    start_idx = int(drawing_data.get("theoremStartIndex", 0))
    for op in drawing_data.get("operations", [])[start_idx:]:
        if op.get("op") != "theorem":
            continue
        th_file = str(op.get("theoremFile", ""))
        if not th_file or th_file in seen:
            continue
        seen.add(th_file)
        th_path = drawings_root / th_file
        th_json = json.loads(th_path.read_text(encoding="utf-8")) if th_path.exists() else None
        cands.append({
            "theoremFile": th_file,
            "theoremJson": th_json,
            "score": 0.95 - 0.02 * len(cands),
            "angleDeg": 0.0,
            "flipH": False,
            "flipV": False,
        })
    return cands


def run_eval(args: argparse.Namespace) -> None:
    """学習済み PureClickGeometryNet を読み込み、sakuzu 上でライブ純粋クリック証明テストを実行する。"""
    import torch
    from PIL import Image

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    ckpt = torch.load(args.checkpoint, map_location=device, weights_only=False)
    img_size = int(ckpt["img_size"])
    hm_size = int(ckpt["hm_size"])
    base_ch = int(ckpt.get("base_ch", 32))

    PureClickGeometryNet = build_model_class()
    model = PureClickGeometryNet(base_ch=base_ch).to(device)
    model.load_state_dict(ckpt["model_state"])
    model.eval()

    def png_to_tensor(png_bytes: bytes) -> torch.Tensor:
        img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
        if img.size != (img_size, img_size):
            img = img.resize((img_size, img_size), Image.BILINEAR)
        data = torch.frombuffer(bytearray(img.tobytes()), dtype=torch.uint8)
        return data.view(img_size, img_size, 3).permute(2, 0, 1).float() / 255.0

    drawing_path = Path(args.drawing)
    drawing_data = json.loads(drawing_path.read_text(encoding="utf-8"))
    drawings_root = Path(args.drawings_root)
    oracle_candidates = build_oracle_candidates(drawing_data, drawings_root) if args.oracle_theorem_detect else []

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

        # 1. AI証明セッション初期化（仮定作図＋goal画面＋目標抽出）
        init_res = page.evaluate(
            "async (data) => await window.__sakuzuAutomation.initAiProofSession(data)",
            drawing_data,
        )
        initial_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        goal_eval = init_res["goalEvaluation"]
        trace: list[dict[str, Any]] = []
        stop_reason = "max_steps"
        consecutive_misses = 0
        t0 = time.perf_counter()

        # 2. Pure Click 推論ループ（[curr, goal] 6ch -> 128x128 クリック位置）
        for step_i in range(args.max_steps):
            cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
            curr_bytes = decode_data_url_png(cap["currDataUrl"])
            goal_bytes = decode_data_url_png(cap["goalDataUrl"])
            (images_dir / f"curr_{step_i:04d}.png").write_bytes(curr_bytes)
            if step_i == 0:
                (images_dir / "goal_0000.png").write_bytes(goal_bytes)

            img_pair = torch.cat([png_to_tensor(curr_bytes), png_to_tensor(goal_bytes)], dim=0).unsqueeze(0).to(device)

            with torch.no_grad():
                logits = model(img_pair)  # (1, hm_size, hm_size)
                hm_probs = torch.softmax(logits.flatten(1), dim=1).view(hm_size, hm_size)

            save_heatmap_overlay(curr_bytes, hm_probs, images_dir / f"heatmap_{step_i:04d}.png")

            # 無効クリックが続いた場合は Top-K 次点候補を試す（同一盤面での停滞回避）
            flat_sorted = torch.argsort(hm_probs.flatten(), descending=True)
            pick_rank = min(consecutive_misses, min(15, flat_sorted.numel() - 1))
            flat_idx = int(flat_sorted[pick_rank].item())
            gy = flat_idx // hm_size
            gx = flat_idx % hm_size
            u = (gx + 0.5) / hm_size
            v = (gy + 0.5) / hm_size

            click_res = page.evaluate(
                "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                {"u": u, "v": v},
            )

            # 定理適用モード要求が返ったら候補を投入して通常モード（対応付け）へ復帰
            theorem_detect_res: dict[str, Any] | None = None
            if click_res.get("requestTheoremDetect"):
                theorem_detect_res = page.evaluate(
                    "async (cands) => await window.__sakuzuAutomation.submitTheoremCandidates(cands)",
                    oracle_candidates,
                )

            goal_eval = click_res.get("goalEvaluation") or goal_eval
            trace.append({
                "step": step_i,
                "u": round(u, 4),
                "v": round(v, 4),
                "rank_used": pick_rank,
                "ok": bool(click_res["ok"]),
                "action_kind": click_res["actionKind"],
                "mode": click_res["mode"],
                "theorem_applied": bool(click_res["theoremApplied"]),
                "theorem_detect": theorem_detect_res,
                "message": click_res["message"],
                "goal_satisfied": goal_eval.get("satisfiedCount") if isinstance(goal_eval, dict) else None,
                "goal_total": goal_eval.get("totalCount") if isinstance(goal_eval, dict) else None,
            })

            if click_res.get("ok"):
                consecutive_misses = 0
            else:
                consecutive_misses += 1
                if consecutive_misses >= 10:
                    stop_reason = "too_many_misses"
                    break

            if isinstance(goal_eval, dict) and goal_eval.get("completed"):
                stop_reason = "proved"
                break

            if step_delay_ms > 0:
                page.wait_for_timeout(step_delay_ms)

        final_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        browser.close()

    elapsed = time.perf_counter() - t0
    summary = {
        "theorem": drawing_path.stem,
        "arch": "PureClickGeometryNet",
        "stop_reason": stop_reason,
        "proved": stop_reason == "proved",
        "steps": len(trace),
        "elapsed_sec": round(elapsed, 3),
        "goal_evaluation": goal_eval,
        "new_shapes": final_state["shapeCount"] - initial_state["shapeCount"],
        "new_relations": final_state["relationCount"] - initial_state["relationCount"],
        "new_statements": final_state["statementCount"] - initial_state["statementCount"],
        "trace": trace,
    }
    (out_dir / "eval_result.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(
        f"Done: theorem={drawing_path.stem} stop={stop_reason} proved={summary['proved']} "
        f"steps={len(trace)} new_shapes=+{summary['new_shapes']} "
        f"new_relations=+{summary['new_relations']}"
    )


def main() -> None:
    """CLI引数を解析して PureClickGeometryNet のライブ証明テストを実行する。"""
    parser = argparse.ArgumentParser(description="Evaluate PureClickGeometryNet live on sakuzu")
    parser.add_argument("--url", default="http://127.0.0.1:5173/plane/", help="作図アプリのURL")
    parser.add_argument("--drawing", required=True, help="テスト対象の定理JSONファイル")
    parser.add_argument("--checkpoint", required=True, help="学習済みチェックポイント（best.pt）")
    parser.add_argument("--output", default="eval_runs/pure_click_latest", help="出力先ディレクトリ")
    parser.add_argument("--drawings-root", default="public/drawings", help="定理ファイル参照ルート")
    parser.add_argument("--max-steps", type=int, default=60, help="最大クリックステップ数")
    parser.add_argument("--oracle-theorem-detect", action="store_true", help="Phase 3単体評価用に正解JSON内の定理を定理適用候補として返す")
    parser.add_argument("--headed", action="store_true", help="ブラウザを表示して観察する")
    parser.add_argument("--speed", type=float, default=1.0, help="--headed時の再生速度倍率")
    args = parser.parse_args()
    run_eval(args)


if __name__ == "__main__":
    main()
