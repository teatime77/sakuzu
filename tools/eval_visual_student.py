"""
非言語・純粋視覚AI（通常モード PureClickGeometryNet ＋ 定理適用モード TheoremDetectorNet）の
チェックポイント（best.pt）を使い、Playwright 経由で sakuzu の 512x512 統合画面を純粋クリックのみで
ライブ操作させて証明テストを行う2モード統合推論スクリプト（Phase 3 / Phase 4）。

特徴:
    - 定理名・テキスト・shapeId・ツール番号を一切 AI へ渡さない。
    - 入力は [curr(3ch), goal(3ch)] の 6ch @ 512x512 のみ。
    - 通常モードAI（PureClickGeometryNet）は 128x128 空間クリックヒートマップのみを出力する。
    - 定理適用アイコンをクリックすると定理適用モードAI（TheoremDetectorNet）を起動し、
      任意回転・左右/上下反転対応の OBB 候補群を sakuzu へ渡して通常モード（対応付け）へ復帰する。
    - 証明完了は sakuzu 側の自動目標達成判定（goalEvaluation.completed）で終了する。
    - --detector-checkpoint 省略時に --oracle-theorem-detect を指定すると、Phase 3 互換の
      オラクル候補投入による通常モード単体テストも引き続き実行できる。

使い方:
    # Phase 4: 2モード完全自律評価（通常モードAI + 定理検出AI）
    python tools/eval_visual_student.py \
        --drawing public/drawings/01_直線と角/平行線の錯角は等しい.json \
        --checkpoint checkpoints/pure_click/best.pt \
        --detector-checkpoint checkpoints/theorem_detector/best.pt \
        --output eval_runs/two_mode_test1 --headed --speed 1.0

    # Phase 3 互換: オラクル定理候補による通常モード単体評価
    python tools/eval_visual_student.py \
        --drawing public/drawings/01_直線と角/平行線の錯角は等しい.json \
        --checkpoint checkpoints/pure_click/best.pt \
        --output eval_runs/pure_click_test1 --oracle-theorem-detect
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import math
from pathlib import Path
import time
from typing import Any

from train_theorem_detector import build_detector_model_class, decode_theorem_detections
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


def save_detection_overlay(
    png_bytes: bytes,
    detections: list[dict[str, Any]],
    out_path: Path,
) -> None:
    """定理適用モードAIが検出した回転矩形（OBB）群を元の統合画面PNGへ重畳保存する（人間確認用）。"""
    from PIL import Image, ImageDraw

    img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
    w, h = img.size
    draw = ImageDraw.Draw(img)

    palette = [
        (124, 58, 237),  # Top-1: 紫
        (2, 132, 199),   # Top-2: シアン
        (217, 119, 6),   # Top-3: アンバー
        (16, 185, 129),  # Top-4+: エメラルド
    ]

    for rank, det in enumerate(detections[:6]):
        color = palette[min(rank, len(palette) - 1)]
        cx = float(det["cx_norm"]) * w
        cy = float(det["cy_norm"]) * h
        bw = float(det["w_norm"]) * w
        bh = float(det["h_norm"]) * h
        rad = math.radians(float(det["angle_deg"]))
        cos_a = math.cos(rad)
        sin_a = math.sin(rad)

        hw = bw * 0.5
        hh = bh * 0.5
        corners: list[tuple[float, float]] = []
        for lx, ly in ((-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)):
            px = cx + cos_a * lx - sin_a * ly
            py = cy + sin_a * lx + cos_a * ly
            corners.append((px, py))

        draw.polygon(corners, outline=color, width=3 if rank == 0 else 2)
        # 上辺向きを示す短い方向線
        top_x = cx + sin_a * hh
        top_y = cy - cos_a * hh
        draw.line((cx, cy, top_x, top_y), fill=color, width=2)
        draw.ellipse((cx - 3, cy - 3, cx + 3, cy + 3), fill=color)

        flip_tag = ""
        if det.get("flip_h"):
            flip_tag += "H"
        if det.get("flip_v"):
            flip_tag += "V"
        label = f"#{rank + 1} s={float(det['score']):.2f} a={float(det['angle_deg']):.0f}" + (
            f" {flip_tag}" if flip_tag else ""
        )
        draw.text((max(4, int(cx - hw)), max(4, int(cy - hh) - 12)), label, fill=color)

    img.save(out_path)


def convert_detection_to_candidate(
    det: dict[str, Any],
    main_viewport: dict[str, Any],
    drawings_root: Path,
    frame_size: float = 512.0,
    theorem_json_cache: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    TheoremDetectorNet の正規化画像座標検出結果 (0..1) を、sakuzu の
    submitTheoremCandidates が受け取る作図座標系 AiTheoremCandidate へ変換する。
    """
    vp_cx = float(main_viewport["x"]) + float(main_viewport["width"]) * 0.5
    vp_cy = float(main_viewport["y"]) + float(main_viewport["height"]) * 0.5
    scale = max(1e-6, float(main_viewport["scale"]))

    cx_px = float(det["cx_norm"]) * frame_size
    cy_px = float(det["cy_norm"]) * frame_size
    cx_draw = float(main_viewport["centerX"]) + (cx_px - vp_cx) / scale
    cy_draw = float(main_viewport["centerY"]) - (cy_px - vp_cy) / scale
    w_draw = (float(det["w_norm"]) * frame_size) / scale
    h_draw = (float(det["h_norm"]) * frame_size) / scale

    th_file = str(det["theorem_file"])
    if theorem_json_cache is not None and th_file in theorem_json_cache:
        th_json = theorem_json_cache[th_file]
    else:
        th_path = drawings_root / th_file
        th_json = json.loads(th_path.read_text(encoding="utf-8")) if th_path.exists() else None
        if theorem_json_cache is not None:
            theorem_json_cache[th_file] = th_json

    angle_deg = float(det["angle_deg"])
    return {
        "theoremFile": th_file,
        "theoremJson": th_json,
        "obb": {
            "cx": round(cx_draw, 6),
            "cy": round(cy_draw, 6),
            "w": round(w_draw, 6),
            "h": round(h_draw, 6),
            "angleDeg": angle_deg,
        },
        "angleDeg": angle_deg,
        "flipH": bool(det["flip_h"]),
        "flipV": bool(det["flip_v"]),
        "score": float(det["score"]),
    }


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
    """学習済み PureClickGeometryNet（＋任意で TheoremDetectorNet）を読み込み、sakuzu 上でライブ証明テストを実行する。"""
    import torch
    from PIL import Image
    from playwright.sync_api import sync_playwright

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    ckpt = torch.load(args.checkpoint, map_location=device, weights_only=False)
    img_size = int(ckpt["img_size"])
    hm_size = int(ckpt["hm_size"])
    base_ch = int(ckpt.get("base_ch", 32))

    PureClickGeometryNet = build_model_class()
    model = PureClickGeometryNet(base_ch=base_ch).to(device)
    model.load_state_dict(ckpt["model_state"])
    model.eval()

    # Phase 4: 定理適用モードAI（TheoremDetectorNet）の読み込み
    detector_model: Any = None
    det_theorem_files: list[str] = []
    det_img_size = img_size
    if args.detector_checkpoint:
        det_ckpt = torch.load(args.detector_checkpoint, map_location=device, weights_only=False)
        det_theorem_files = [str(f) for f in det_ckpt["theorem_files"]]
        det_img_size = int(det_ckpt.get("img_size", 512))
        det_base_ch = int(det_ckpt.get("base_ch", 32))
        TheoremDetectorNet = build_detector_model_class()
        detector_model = TheoremDetectorNet(
            num_classes=len(det_theorem_files),
            base_ch=det_base_ch,
        ).to(device)
        detector_model.load_state_dict(det_ckpt["model_state"])
        detector_model.eval()

    detector_mode = (
        "detector" if detector_model is not None
        else ("oracle" if args.oracle_theorem_detect else "none")
    )

    def png_to_tensor(png_bytes: bytes, target_size: int) -> torch.Tensor:
        img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
        if img.size != (target_size, target_size):
            img = img.resize((target_size, target_size), Image.BILINEAR)
        data = torch.frombuffer(bytearray(img.tobytes()), dtype=torch.uint8)
        return data.view(target_size, target_size, 3).permute(2, 0, 1).float() / 255.0

    drawing_path = Path(args.drawing)
    drawing_data = json.loads(drawing_path.read_text(encoding="utf-8"))
    drawings_root = Path(args.drawings_root)
    oracle_candidates = build_oracle_candidates(drawing_data, drawings_root) if args.oracle_theorem_detect else []
    theorem_json_cache: dict[str, Any] = {}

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

        # 2. 2モード自律推論ループ（通常モード: PureClickGeometryNet / 定理適用モード: TheoremDetectorNet）
        for step_i in range(args.max_steps):
            cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
            curr_bytes = decode_data_url_png(cap["currDataUrl"])
            goal_bytes = decode_data_url_png(cap["goalDataUrl"])
            (images_dir / f"curr_{step_i:04d}.png").write_bytes(curr_bytes)
            if step_i == 0:
                (images_dir / "goal_0000.png").write_bytes(goal_bytes)

            img_pair = torch.cat(
                [png_to_tensor(curr_bytes, img_size), png_to_tensor(goal_bytes, img_size)],
                dim=0,
            ).unsqueeze(0).to(device)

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

            # 定理適用モード要求が返ったら、定理検出AI（またはオラクル）で候補を取得して投入する
            theorem_detect_res: dict[str, Any] | None = None
            raw_detections: list[dict[str, Any]] | None = None
            if click_res.get("requestTheoremDetect"):
                if detector_model is not None:
                    det_pair = (
                        img_pair
                        if det_img_size == img_size
                        else torch.cat(
                            [png_to_tensor(curr_bytes, det_img_size), png_to_tensor(goal_bytes, det_img_size)],
                            dim=0,
                        ).unsqueeze(0).to(device)
                    )
                    with torch.no_grad():
                        det_out = detector_model(det_pair)
                    raw_detections = decode_theorem_detections(
                        det_out,
                        det_theorem_files,
                        score_threshold=args.detector_threshold,
                        top_k=args.detector_top_k,
                    )
                    save_detection_overlay(curr_bytes, raw_detections, images_dir / f"detect_{step_i:04d}.png")
                    main_vp = cap["render"]["layout"]["mainViewport"]
                    frame_size = float(cap["render"]["layout"].get("frameSize", 512))
                    candidates = [
                        convert_detection_to_candidate(
                            d,
                            main_vp,
                            drawings_root,
                            frame_size=frame_size,
                            theorem_json_cache=theorem_json_cache,
                        )
                        for d in raw_detections
                    ]
                elif args.oracle_theorem_detect:
                    candidates = oracle_candidates
                else:
                    candidates = []

                theorem_detect_res = page.evaluate(
                    "async (cands) => await window.__sakuzuAutomation.submitTheoremCandidates(cands)",
                    candidates,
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
                "detected_candidates": raw_detections,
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
        "arch": "PureClickGeometryNet+TheoremDetectorNet" if detector_model is not None else "PureClickGeometryNet",
        "detector_mode": detector_mode,
        "detector_checkpoint": str(args.detector_checkpoint) if args.detector_checkpoint else None,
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
        f"Done: theorem={drawing_path.stem} mode={detector_mode} stop={stop_reason} proved={summary['proved']} "
        f"steps={len(trace)} new_shapes=+{summary['new_shapes']} "
        f"new_relations=+{summary['new_relations']}"
    )


def main() -> None:
    """CLI引数を解析して2モード統合（または通常モード単体）のライブ証明テストを実行する。"""
    parser = argparse.ArgumentParser(description="Evaluate PureClickGeometryNet + TheoremDetectorNet live on sakuzu")
    parser.add_argument("--url", default="http://127.0.0.1:5173/plane/", help="作図アプリのURL")
    parser.add_argument("--drawing", required=True, help="テスト対象の定理JSONファイル")
    parser.add_argument("--checkpoint", required=True, help="通常モードAIチェックポイント（best.pt）")
    parser.add_argument("--detector-checkpoint", default=None, help="定理適用モードAIチェックポイント（best.pt、Phase 4）")
    parser.add_argument("--detector-threshold", type=float, default=0.35, help="定理検出スコア閾値（既定: 0.35）")
    parser.add_argument("--detector-top-k", type=int, default=10, help="定理検出の最大候補数（既定: 10）")
    parser.add_argument("--output", default="eval_runs/two_mode_latest", help="出力先ディレクトリ")
    parser.add_argument("--drawings-root", default="public/drawings", help="定理ファイル参照ルート")
    parser.add_argument("--max-steps", type=int, default=60, help="最大クリックステップ数")
    parser.add_argument(
        "--oracle-theorem-detect",
        action="store_true",
        help="detector未指定時に正解JSON内の定理を定理適用候補として返す（Phase 3互換）",
    )
    parser.add_argument("--headed", action="store_true", help="ブラウザを表示して観察する")
    parser.add_argument("--speed", type=float, default=1.0, help="--headed時の再生速度倍率")
    args = parser.parse_args()
    run_eval(args)


if __name__ == "__main__":
    main()
