"""
非言語・純粋視覚AI（通常モード PureClickGeometryNet ＋ 定理適用モード TheoremDetectorNet）の
チェックポイント（best.pt）を使い、Playwright 経由で sakuzu の 512x512 統合画面を純粋クリックのみで
ライブ操作させて証明テストを行う2モード統合推論スクリプト（Phase 3 / Phase 4）。

特徴:
    - 定理名・テキスト・shapeId・ツール番号を一切 AI へ渡さない。
    - 入力は [curr(3ch), goal(3ch)] の 6ch @ 512x512 のみ。
    - 通常モードAI（PureClickGeometryNet）は 128x128 空間クリックヒートマップのみを出力する。
    - 同一盤面での無変化ループや振動を防ぐため、状態ハッシュ単位で空間 NMS 極大ピークを順に試す。
    - 定理適用アイコンをクリックすると定理適用モードAI（TheoremDetectorNet）を起動し、
      任意回転・左右/上下反転対応の OBB 候補群を sakuzu へ渡して通常モード（対応付け）へ復帰する。
    - --headed 指定時は、ブラウザ上に AI の 512x512 統合画面・ヒートマップ・クリック位置・
      検出 OBB・目標画面・ステップログをリアルタイム表示するライブモニターを重ねる。
    - 証明完了は sakuzu 側の自動目標達成判定（goalEvaluation.completed）で終了する。

使い方:
    # Phase 4: 2モード完全自律評価（通常モードAI + 定理検出AI）
    python tools/eval_visual_student.py \
        --drawing public/drawings/01_直線と角/平行線の錯角は等しい.json \
        --checkpoint checkpoints/pure_click/best.pt \
        --detector-checkpoint checkpoints/theorem_detector/best.pt \
        --output eval_runs/two_mode_test1 --headed --speed 1.0
"""

from __future__ import annotations

import argparse
import base64
import hashlib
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


def encode_png_data_url(png_bytes: bytes) -> str:
    """PNGバイト列をブラウザ表示用のDataURL文字列へエンコードする。"""
    return "data:image/png;base64," + base64.b64encode(png_bytes).decode("ascii")


def render_or_save_heatmap_overlay(
    png_bytes: bytes,
    heatmap_2d: Any,
    out_path: Path | None,
    click_uv: tuple[float, float] | None = None,
) -> bytes:
    """空間ヒートマップ（0..1）を元の統合画面PNGへ半透明赤色で重ね、選択クリック位置（緑十字）を描く。out_path指定時は保存する。"""
    from PIL import Image, ImageDraw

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
    if click_uv is not None:
        cx = click_uv[0] * w
        cy = click_uv[1] * h
        draw = ImageDraw.Draw(blended)
        draw.ellipse((cx - 9, cy - 9, cx + 9, cy + 9), outline=(22, 163, 74), width=3)
        draw.line((cx - 14, cy, cx + 14, cy), fill=(22, 163, 74), width=2)
        draw.line((cx, cy - 14, cx, cy + 14), fill=(22, 163, 74), width=2)

    buf = io.BytesIO()
    blended.save(buf, format="PNG")
    out_bytes = buf.getvalue()
    if out_path is not None:
        out_path.write_bytes(out_bytes)
    return out_bytes


def render_or_save_detection_overlay(
    png_bytes: bytes,
    detections: list[dict[str, Any]],
    out_path: Path | None,
) -> bytes:
    """定理適用モードAIが検出した回転矩形（OBB）群を元の統合画面PNGへ重畳描画する。out_path指定時は保存する。"""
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

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    out_bytes = buf.getvalue()
    if out_path is not None:
        out_path.write_bytes(out_bytes)
    return out_bytes


def extract_nms_peaks(
    hm_probs: Any,
    kernel_size: int = 7,
    max_peaks: int = 16,
) -> list[tuple[float, float, float]]:
    """
    2次元確率ヒートマップ (H, W) から空間 NMS（局所最大）で離れた極大ピーク群を確率降順で抽出する。
    kernel_size=7 は 128x128 上で 28x28px 相当となり、隣接する 32x32px ツールアイコンや
    複数の注目図形を別ピークとして分離しつつ同一ピーク内の重複クリックを防ぐ。
    """
    import torch
    import torch.nn.functional as F

    gh, gw = hm_probs.shape
    pad = kernel_size // 2
    pooled = F.max_pool2d(
        hm_probs.unsqueeze(0).unsqueeze(0),
        kernel_size=kernel_size,
        stride=1,
        padding=pad,
    ).squeeze(0).squeeze(0)

    is_peak = (hm_probs == pooled) & (hm_probs > 0)
    coords = torch.nonzero(is_peak, as_tuple=False)  # (N, 2): [gy, gx]
    if coords.numel() == 0:
        flat_idx = int(torch.argmax(hm_probs).item())
        gy = flat_idx // gw
        gx = flat_idx % gw
        return [((gx + 0.5) / gw, (gy + 0.5) / gh, float(hm_probs[gy, gx].item()))]

    vals = hm_probs[coords[:, 0], coords[:, 1]]
    order = torch.argsort(vals, descending=True)[:max_peaks]
    peaks: list[tuple[float, float, float]] = []
    for idx in order.tolist():
        gy = int(coords[idx, 0].item())
        gx = int(coords[idx, 1].item())
        peaks.append(((gx + 0.5) / gw, (gy + 0.5) / gh, float(vals[idx].item())))
    return peaks


def install_headed_monitor(page: Any, theorem_name: str, detector_mode: str) -> None:
    """--headed 実行時に、AIの512x512統合画面・ヒートマップ・検出OBB・目標画面をライブ表示するHUDを注入する。"""
    page.evaluate(
        """({ theoremName, detectorMode }) => {
            const old = document.getElementById("sakuzu-ai-monitor");
            if (old) old.remove();
            const root = document.createElement("div");
            root.id = "sakuzu-ai-monitor";
            Object.assign(root.style, {
                position: "fixed",
                inset: "12px",
                zIndex: "99999",
                background: "rgba(15, 23, 42, 0.94)",
                color: "#f8fafc",
                borderRadius: "12px",
                padding: "14px 18px",
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                boxShadow: "0 16px 40px rgba(0, 0, 0, 0.5)",
                overflow: "auto",
            });
            root.innerHTML = `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid #334155;padding-bottom:8px;">
                    <div style="font-size:15px;font-weight:700;">
                        sakuzu AI Live Monitor — <span id="sakuzu-ai-title"></span>
                        <span style="font-size:12px;color:#94a3b8;margin-left:8px;">(${detectorMode})</span>
                    </div>
                    <div id="sakuzu-ai-status" style="font-size:13px;color:#38bdf8;">Initializing...</div>
                </div>
                <div style="display:flex;gap:16px;justify-content:center;flex-wrap:wrap;align-items:flex-start;">
                    <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
                        <div id="sakuzu-ai-left-caption" style="font-size:12px;color:#cbd5e1;">AI Vision (curr + heatmap + click)</div>
                        <img id="sakuzu-ai-left-img" style="width:512px;height:512px;border:2px solid #475569;border-radius:6px;background:#fff;" />
                    </div>
                    <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
                        <div style="font-size:12px;color:#cbd5e1;">Goal Channel (仮定=青 / 主張=赤)</div>
                        <img id="sakuzu-ai-right-img" style="width:512px;height:512px;border:2px solid #475569;border-radius:6px;background:#000;" />
                    </div>
                </div>
                <div id="sakuzu-ai-log" style="background:#020617;border:1px solid #334155;border-radius:6px;padding:8px 10px;font-size:12px;line-height:1.5;min-height:92px;white-space:pre-wrap;color:#e2e8f0;"></div>
            `;
            document.body.appendChild(root);
            document.getElementById("sakuzu-ai-title").textContent = theoremName;
        }""",
        {"theoremName": theorem_name, "detectorMode": detector_mode},
    )


def update_headed_monitor(
    page: Any,
    left_data_url: str,
    right_data_url: str,
    left_caption: str,
    status_text: str,
    log_lines: list[str],
) -> None:
    """--headed ライブモニターの画像とステータステキストを更新する。"""
    page.evaluate(
        """({ leftUrl, rightUrl, leftCaption, statusText, logText }) => {
            const lImg = document.getElementById("sakuzu-ai-left-img");
            const rImg = document.getElementById("sakuzu-ai-right-img");
            const lCap = document.getElementById("sakuzu-ai-left-caption");
            const st = document.getElementById("sakuzu-ai-status");
            const lg = document.getElementById("sakuzu-ai-log");
            if (lImg && leftUrl) lImg.src = leftUrl;
            if (rImg && rightUrl) rImg.src = rightUrl;
            if (lCap) lCap.textContent = leftCaption;
            if (st) st.textContent = statusText;
            if (lg) lg.textContent = logText;
        }""",
        {
            "leftUrl": left_data_url,
            "rightUrl": right_data_url,
            "leftCaption": left_caption,
            "statusText": status_text,
            "logText": "\n".join(log_lines[-6:]),
        },
    )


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


def extract_chapter_index(rel_path: str) -> int | None:
    """相対パス先頭の章番号（例: '01_直線と角/...' -> 1）を取得する。"""
    head = rel_path.replace("\\", "/").split("/", 1)[0]
    digits = ""
    for ch in head:
        if ch.isdigit():
            digits += ch
        else:
            break
    return int(digits) if digits else None


def is_allowed_theorem_candidate(cand_rel: str, target_rel: str) -> bool:
    """
    循環証明を防ぐため、証明対象自身およびより後の章に属する定理候補を除外する。
    """
    cand_norm = cand_rel.replace("\\", "/")
    target_norm = target_rel.replace("\\", "/")
    if cand_norm == target_norm or Path(cand_norm).stem == Path(target_norm).stem:
        return False
    cand_ch = extract_chapter_index(cand_norm)
    target_ch = extract_chapter_index(target_norm)
    if cand_ch is not None and target_ch is not None and cand_ch > target_ch:
        return False
    return True


def collect_drawing_files(target_path: Path, theorem_filter: str | None = None) -> tuple[Path, list[Path]]:
    """単一JSONファイルまたはディレクトリから評価対象の定理JSON一覧を収集する。"""
    if target_path.is_file():
        return target_path.parent, [target_path]
    if not target_path.exists():
        raise SystemExit(f"対象のファイルまたはディレクトリが見つかりません: {target_path}")
    files = sorted(target_path.rglob("*.json"))
    if theorem_filter:
        kw = theorem_filter.replace("\\", "/")
        files = [
            f for f in files
            if kw in f.relative_to(target_path).as_posix() or kw in f.stem
        ]
    if not files:
        raise SystemExit(f"評価対象の定理JSONが見つかりません: {target_path}")
    return target_path, files


def run_eval(args: argparse.Namespace) -> None:
    """学習済み PureClickGeometryNet（＋任意で TheoremDetectorNet）を読み込み、単一定理または全定理一括のライブ証明テストを実行する。"""
    import torch
    from PIL import Image
    from playwright.sync_api import sync_playwright

    input_root, drawing_files = collect_drawing_files(Path(args.drawing), args.theorem)
    is_batch = len(drawing_files) > 1 or Path(args.drawing).is_dir()
    save_images = not bool(args.no_save_images)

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

    drawings_root = Path(args.drawings_root)
    out_root = Path(args.output)
    out_root.mkdir(parents=True, exist_ok=True)
    theorem_json_cache: dict[str, Any] = {}
    step_delay_ms = (600.0 / args.speed) if (args.headed and args.speed > 0) else 0.0

    def eval_one(page: Any, drawing_path: Path, idx: int, total: int) -> dict[str, Any]:
        drawing_data = json.loads(drawing_path.read_text(encoding="utf-8"))
        try:
            target_rel_from_drawings = drawing_path.resolve().relative_to(drawings_root.resolve()).as_posix()
        except ValueError:
            target_rel_from_drawings = drawing_path.relative_to(input_root).as_posix()
        oracle_candidates = build_oracle_candidates(drawing_data, drawings_root) if args.oracle_theorem_detect else []
        out_dir = out_root / drawing_path.stem
        out_dir.mkdir(parents=True, exist_ok=True)
        images_dir = out_dir / "images"
        if save_images:
            images_dir.mkdir(parents=True, exist_ok=True)

        if args.headed:
            install_headed_monitor(page, f"[{idx + 1}/{total}] {drawing_path.stem}", detector_mode)

        page.evaluate("() => window.__sakuzuAutomation.reset()")
        init_res = page.evaluate(
            "async (data) => await window.__sakuzuAutomation.initAiProofSession(data)",
            drawing_data,
        )
        initial_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        goal_eval = init_res["goalEvaluation"]
        trace: list[dict[str, Any]] = []
        monitor_logs: list[str] = []
        stop_reason = "max_steps"
        # 同一画面ハッシュごとに試行済みNMSピーク順位を保持し、無変化ループ・2手振動を自動で脱出する
        tried_rank_by_state: dict[str, int] = {}
        # 直近クリック格子座標（128x128基準）を記録し、重複図形生成による1手/2手反復サイクルを検知する
        recent_click_cells: list[tuple[int, int]] = []
        last_action_kind: str | None = None
        # 自動定理検出で未却下候補が尽きた盤面キー（shapeCount:relationCount）を記録する
        exhausted_auto_detect_boards: set[str] = set()
        t0 = time.perf_counter()

        # 2モード自律推論ループ（通常モード: PureClickGeometryNet / 定理適用モード: TheoremDetectorNet）
        for step_i in range(args.max_steps):
            cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
            curr_bytes = decode_data_url_png(cap["currDataUrl"])
            goal_bytes = decode_data_url_png(cap["goalDataUrl"])
            curr_hash = hashlib.sha256(curr_bytes).hexdigest()
            if save_images:
                (images_dir / f"curr_{step_i:04d}.png").write_bytes(curr_bytes)
                if step_i == 0:
                    (images_dir / "goal_0000.png").write_bytes(goal_bytes)

            img_pair = torch.cat(
                [png_to_tensor(curr_bytes, img_size), png_to_tensor(goal_bytes, img_size)],
                dim=0,
            ).unsqueeze(0).to(device)

            # オプション: 盤面変化直後かつ途中操作なしの通常モード時に sakuzu 側が自動で定理検出AIを走らせる
            # ツール選択直後はAIがそのツールを使おうとしているため割り込まない
            if (
                args.auto_theorem_detect
                and detector_model is not None
                and cap["mode"] == "normal"
                and last_action_kind not in ("tool_select", "enter_enum_select", "enum_select")
            ):
                board_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
                board_key = f"{board_state['shapeCount']}:{board_state['relationCount']}"
                progress_info = (cap.get("render") or {}).get("progress") or {}
                completed_slots = int(progress_info.get("completedSlots", 0))
                if (
                    completed_slots == 0
                    and not cap.get("theoremDetectDisabled", False)
                    and board_key not in exhausted_auto_detect_boards
                ):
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
                    auto_detections = [
                        d for d in decode_theorem_detections(
                            det_out,
                            det_theorem_files,
                            score_threshold=args.auto_detect_threshold,
                            top_k=args.detector_top_k,
                        )
                        if is_allowed_theorem_candidate(str(d["theorem_file"]), target_rel_from_drawings)
                    ]
                    if auto_detections:
                        main_vp = cap["render"]["layout"]["mainViewport"]
                        frame_size = float(cap["render"]["layout"].get("frameSize", 512))
                        auto_candidates = [
                            convert_detection_to_candidate(
                                d,
                                main_vp,
                                drawings_root,
                                frame_size=frame_size,
                                theorem_json_cache=theorem_json_cache,
                            )
                            for d in auto_detections
                        ]
                        auto_sub_res = page.evaluate(
                            "async (args) => await window.__sakuzuAutomation.submitTheoremCandidates(args.cands, args.opts)",
                            {"cands": auto_candidates, "opts": {"disableOnEmpty": False}},
                        )
                        if auto_sub_res.get("accepted"):
                            auto_detect_bytes: bytes | None = None
                            if save_images or args.headed:
                                target_path = (
                                    images_dir / f"detect_auto_{step_i:04d}.png"
                                    if save_images
                                    else None
                                )
                                auto_detect_bytes = render_or_save_detection_overlay(
                                    curr_bytes,
                                    auto_detections,
                                    target_path,
                                )
                            goal_sat = goal_eval.get("satisfiedCount", 0) if isinstance(goal_eval, dict) else 0
                            goal_tot = goal_eval.get("totalCount", 0) if isinstance(goal_eval, dict) else 0
                            sel_name = Path(str(auto_sub_res.get("selectedTheoremFile", ""))).stem
                            top_d = auto_detections[0]
                            monitor_logs.append(
                                f"Step {step_i:02d} [AUTO-DETECT] ({len(auto_detections)} hits) -> "
                                f"selected={sel_name} (top s={top_d['score']:.2f}, a={top_d['angle_deg']:.0f}°)"
                            )
                            trace.append({
                                "step": step_i,
                                "u": None,
                                "v": None,
                                "rank_used": None,
                                "peak_prob": None,
                                "ok": True,
                                "action_kind": "auto_theorem_detect",
                                "mode": auto_sub_res.get("mode", "theorem_matching"),
                                "theorem_applied": False,
                                "detected_candidates": auto_detections,
                                "theorem_detect": auto_sub_res,
                                "message": f"auto-detected: {sel_name}",
                                "goal_satisfied": goal_sat,
                                "goal_total": goal_tot,
                            })
                            if args.headed and auto_detect_bytes is not None:
                                update_headed_monitor(
                                    page,
                                    left_data_url=encode_png_data_url(auto_detect_bytes),
                                    right_data_url=cap["goalDataUrl"],
                                    left_caption=f"Auto TheoremDetectorNet OBB -> {sel_name}",
                                    status_text=f"Step {step_i + 1}/{args.max_steps} | AUTO DETECT | goal={goal_sat}/{goal_tot} | {sel_name}",
                                    log_lines=monitor_logs,
                                )
                                if step_delay_ms > 0:
                                    page.wait_for_timeout(step_delay_ms * 1.1)
                            last_action_kind = "auto_theorem_detect"
                            recent_click_cells.clear()
                            continue
                    # 閾値以上の未適用・未却下候補がないため、この盤面では通常モードAIへ委ねる
                    exhausted_auto_detect_boards.add(board_key)

            with torch.no_grad():
                logits = model(img_pair)  # (1, hm_size, hm_size)
                hm_probs = torch.softmax(logits.flatten(1), dim=1).view(hm_size, hm_size)

            peaks = extract_nms_peaks(hm_probs, kernel_size=7, max_peaks=16)
            pick_rank = tried_rank_by_state.get(curr_hash, 0)
            max_rank = min(len(peaks), 12)
            while pick_rank < max_rank:
                cand_u, cand_v, _ = peaks[pick_rank]
                cand_cell = (int(round(cand_u * hm_size)), int(round(cand_v * hm_size)))
                is_1step_loop = (
                    len(recent_click_cells) >= 2
                    and recent_click_cells[-1] == cand_cell
                    and recent_click_cells[-2] == cand_cell
                )
                is_2step_loop = (
                    len(recent_click_cells) >= 4
                    and recent_click_cells[-2] == cand_cell
                    and recent_click_cells[-4] == cand_cell
                    and recent_click_cells[-1] == recent_click_cells[-3]
                )
                if not is_1step_loop and not is_2step_loop:
                    break
                pick_rank += 1
            if pick_rank >= max_rank:
                stop_reason = "stalled"
                monitor_logs.append(f"Step {step_i:02d}: all top-{pick_rank} NMS peaks exhausted on this state -> stop")
                break
            tried_rank_by_state[curr_hash] = pick_rank + 1
            u, v, peak_prob = peaks[pick_rank]
            recent_click_cells.append((int(round(u * hm_size)), int(round(v * hm_size))))
            if len(recent_click_cells) > 12:
                recent_click_cells = recent_click_cells[-12:]

            heatmap_bytes: bytes | None = None
            if save_images or args.headed:
                hm_path = images_dir / f"heatmap_{step_i:04d}.png" if save_images else None
                heatmap_bytes = render_or_save_heatmap_overlay(
                    curr_bytes,
                    hm_probs,
                    hm_path,
                    click_uv=(u, v),
                )

            goal_sat = goal_eval.get("satisfiedCount", 0) if isinstance(goal_eval, dict) else 0
            goal_tot = goal_eval.get("totalCount", 0) if isinstance(goal_eval, dict) else 0
            if args.headed and heatmap_bytes is not None:
                update_headed_monitor(
                    page,
                    left_data_url=encode_png_data_url(heatmap_bytes),
                    right_data_url=cap["goalDataUrl"],
                    left_caption=f"AI Vision — Step {step_i + 1}/{args.max_steps} (NMS peak #{pick_rank}, p={peak_prob:.3f})",
                    status_text=f"Step {step_i + 1}/{args.max_steps} | mode={cap['mode']} | goal={goal_sat}/{goal_tot} | clicking ({u:.3f}, {v:.3f})",
                    log_lines=monitor_logs,
                )
                if step_delay_ms > 0:
                    page.wait_for_timeout(step_delay_ms * 0.45)

            click_res = page.evaluate(
                "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                {"u": u, "v": v},
            )
            last_action_kind = str(click_res.get("actionKind", ""))

            # 定理適用モード要求が返ったら、定理検出AI（またはオラクル）で候補を取得して投入する
            theorem_detect_res: dict[str, Any] | None = None
            raw_detections: list[dict[str, Any]] | None = None
            detect_bytes: bytes | None = None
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
                    raw_detections = [
                        d for d in decode_theorem_detections(
                            det_out,
                            det_theorem_files,
                            score_threshold=args.detector_threshold,
                            top_k=args.detector_top_k,
                        )
                        if is_allowed_theorem_candidate(str(d["theorem_file"]), target_rel_from_drawings)
                    ]
                    if save_images or args.headed:
                        det_path = images_dir / f"detect_{step_i:04d}.png" if save_images else None
                        detect_bytes = render_or_save_detection_overlay(
                            curr_bytes,
                            raw_detections,
                            det_path,
                        )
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
            goal_sat = goal_eval.get("satisfiedCount", 0) if isinstance(goal_eval, dict) else 0
            goal_tot = goal_eval.get("totalCount", 0) if isinstance(goal_eval, dict) else 0

            log_entry = (
                f"Step {step_i:02d} [peak#{pick_rank}] ({u:.3f},{v:.3f}) -> "
                f"{click_res['actionKind']} (mode={click_res['mode']}, ok={click_res['ok']})"
            )
            if raw_detections is not None:
                top_str = (
                    f"{Path(raw_detections[0]['theorem_file']).stem} s={raw_detections[0]['score']:.2f} "
                    f"a={raw_detections[0]['angle_deg']:.0f}°"
                    if raw_detections
                    else "0 hits"
                )
                log_entry += f" | detect({len(raw_detections)}): {top_str}"
            if theorem_detect_res is not None:
                log_entry += f" -> accepted={theorem_detect_res.get('accepted')}"
            if click_res.get("message"):
                log_entry += f" | {click_res['message']}"
            monitor_logs.append(log_entry)

            trace.append({
                "step": step_i,
                "u": round(u, 4),
                "v": round(v, 4),
                "rank_used": pick_rank,
                "peak_prob": round(peak_prob, 5),
                "ok": bool(click_res["ok"]),
                "action_kind": click_res["actionKind"],
                "mode": click_res["mode"],
                "theorem_applied": bool(click_res["theoremApplied"]),
                "detected_candidates": raw_detections,
                "theorem_detect": theorem_detect_res,
                "message": click_res["message"],
                "goal_satisfied": goal_sat,
                "goal_total": goal_tot,
            })

            if args.headed:
                if detect_bytes is not None:
                    update_headed_monitor(
                        page,
                        left_data_url=encode_png_data_url(detect_bytes),
                        right_data_url=cap["goalDataUrl"],
                        left_caption=f"TheoremDetectorNet OBB ({len(raw_detections or [])} candidates)",
                        status_text=f"Step {step_i + 1}/{args.max_steps} | mode={click_res['mode']} | goal={goal_sat}/{goal_tot} | {click_res['actionKind']}",
                        log_lines=monitor_logs,
                    )
                    if step_delay_ms > 0:
                        page.wait_for_timeout(step_delay_ms * 1.1)
                else:
                    post_cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
                    update_headed_monitor(
                        page,
                        left_data_url=post_cap["currDataUrl"],
                        right_data_url=post_cap["goalDataUrl"],
                        left_caption=f"After Step {step_i + 1} — {click_res['actionKind']}",
                        status_text=f"Step {step_i + 1}/{args.max_steps} | mode={click_res['mode']} | goal={goal_sat}/{goal_tot}",
                        log_lines=monitor_logs,
                    )
                    if step_delay_ms > 0:
                        page.wait_for_timeout(step_delay_ms * 0.55)

            if isinstance(goal_eval, dict) and goal_eval.get("completed"):
                stop_reason = "proved"
                break

        final_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        if args.headed:
            final_cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
            update_headed_monitor(
                page,
                left_data_url=final_cap["currDataUrl"],
                right_data_url=final_cap["goalDataUrl"],
                left_caption=f"Finished ({stop_reason})",
                status_text=f"DONE | proved={stop_reason == 'proved'} | stop={stop_reason} | steps={len(trace)}",
                log_lines=monitor_logs + [f"=== Finished: stop={stop_reason}, proved={stop_reason == 'proved'} ==="],
            )
            page.wait_for_timeout(1200 if not is_batch else 600)

        elapsed = time.perf_counter() - t0
        rel_posix = drawing_path.relative_to(input_root).as_posix()
        summary = {
            "theorem": drawing_path.stem,
            "relative_path": rel_posix,
            "arch": "PureClickGeometryNet+TheoremDetectorNet" if detector_model is not None else "PureClickGeometryNet",
            "detector_mode": detector_mode,
            "auto_theorem_detect": bool(args.auto_theorem_detect),
            "auto_detect_threshold": float(args.auto_detect_threshold),
            "detector_checkpoint": str(args.detector_checkpoint) if args.detector_checkpoint else None,
            "stop_reason": stop_reason,
            "proved": stop_reason == "proved",
            "steps": len(trace),
            "elapsed_sec": round(elapsed, 3),
            "goal_evaluation": goal_eval,
            "new_shapes": final_state["shapeCount"] - initial_state["shapeCount"],
            "new_relations": final_state["relationCount"] - initial_state["relationCount"],
            "new_statements": final_state["statementCount"] - initial_state["statementCount"],
            "error": None,
            "trace": trace,
        }
        (out_dir / "eval_result.json").write_text(
            json.dumps(summary, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        return summary

    batch_t0 = time.perf_counter()
    batch_rows: list[dict[str, Any]] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=not args.headed)
        context = browser.new_context(viewport={"width": 1280, "height": 840}, device_scale_factor=1)
        page = context.new_page()
        page.goto(args.url, wait_until="networkidle")
        page.wait_for_function("() => document.documentElement.dataset.sakuzuReady === 'true'")

        total_n = len(drawing_files)
        for idx, jf in enumerate(drawing_files):
            try:
                res = eval_one(page, jf, idx, total_n)
            except Exception as exc:
                res = {
                    "theorem": jf.stem,
                    "relative_path": jf.relative_to(input_root).as_posix(),
                    "proved": False,
                    "stop_reason": "error",
                    "steps": 0,
                    "elapsed_sec": 0.0,
                    "goal_evaluation": None,
                    "new_shapes": 0,
                    "new_relations": 0,
                    "new_statements": 0,
                    "error": str(exc),
                }
            mark = "OK" if res["proved"] else ("ER" if res.get("error") else "--")
            if is_batch:
                print(
                    f"[{idx + 1:02d}/{total_n:02d}] [{mark}] {res['theorem']} | "
                    f"steps={res['steps']:2d} stop={res['stop_reason']} "
                    f"+{res['new_shapes']}s +{res['new_relations']}r ({res['elapsed_sec']:.1f}s)",
                    flush=True,
                )
            else:
                print(
                    f"Done: theorem={res['theorem']} mode={detector_mode} stop={res['stop_reason']} "
                    f"proved={res['proved']} steps={res['steps']} "
                    f"new_shapes=+{res['new_shapes']} new_relations=+{res['new_relations']}",
                    flush=True,
                )
            ge = res.get("goal_evaluation") or {}
            batch_rows.append({
                "theorem": res["theorem"],
                "relative_path": res["relative_path"],
                "proved": bool(res["proved"]),
                "stop_reason": res["stop_reason"],
                "steps": int(res["steps"]),
                "elapsed_sec": float(res["elapsed_sec"]),
                "new_shapes": int(res["new_shapes"]),
                "new_relations": int(res["new_relations"]),
                "goal_satisfied": ge.get("satisfiedCount") if isinstance(ge, dict) else None,
                "goal_total": ge.get("totalCount") if isinstance(ge, dict) else None,
                "error": res.get("error"),
            })

        browser.close()

    if is_batch:
        batch_elapsed = time.perf_counter() - batch_t0
        proved_cnt = sum(1 for r in batch_rows if r["proved"])
        batch_summary = {
            "total": len(batch_rows),
            "proved_count": proved_cnt,
            "proved_rate": round(proved_cnt / max(1, len(batch_rows)), 4),
            "elapsed_sec": round(batch_elapsed, 2),
            "detector_mode": detector_mode,
            "auto_theorem_detect": bool(args.auto_theorem_detect),
            "auto_detect_threshold": float(args.auto_detect_threshold),
            "checkpoint": str(args.checkpoint),
            "detector_checkpoint": str(args.detector_checkpoint) if args.detector_checkpoint else None,
            "results": batch_rows,
        }
        summary_path = out_root / "summary.json"
        summary_path.write_text(
            json.dumps(batch_summary, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        print(
            f"\nBatch complete: Proved {proved_cnt} / {len(batch_rows)} "
            f"({batch_summary['proved_rate'] * 100:.1f}%) in {batch_elapsed:.1f}s -> {summary_path}",
            flush=True,
        )


def main() -> None:
    """CLI引数を解析して2モード統合（または通常モード単体）のライブ証明テストを実行する。"""
    parser = argparse.ArgumentParser(description="Evaluate PureClickGeometryNet + TheoremDetectorNet live on sakuzu")
    parser.add_argument("--url", default="http://127.0.0.1:5173/plane/", help="作図アプリのURL")
    parser.add_argument("--drawing", required=True, help="テスト対象の定理JSONファイルまたはディレクトリ（例: public/drawings）")
    parser.add_argument("--theorem", default=None, help="ディレクトリ指定時に定理名で絞り込む部分一致キーワード（任意）")
    parser.add_argument("--checkpoint", required=True, help="通常モードAIチェックポイント（best.pt）")
    parser.add_argument("--detector-checkpoint", default=None, help="定理適用モードAIチェックポイント（best.pt、Phase 4）")
    parser.add_argument("--detector-threshold", type=float, default=0.35, help="定理検出スコア閾値（既定: 0.35）")
    parser.add_argument("--detector-top-k", type=int, default=10, help="定理検出の最大候補数（既定: 10）")
    parser.add_argument(
        "--auto-theorem-detect",
        action="store_true",
        help="盤面変化直後かつ途中操作なしの通常モード時に自動で定理検出AIを実行し、高スコア候補があれば自動で定理対応付けへ入る",
    )
    parser.add_argument(
        "--auto-detect-threshold",
        type=float,
        default=0.55,
        help="--auto-theorem-detect 時の自動起動スコア閾値（既定: 0.55）",
    )
    parser.add_argument("--output", default="eval_runs/two_mode_latest", help="出力先ディレクトリ")
    parser.add_argument("--drawings-root", default="public/drawings", help="定理ファイル参照ルート")
    parser.add_argument("--max-steps", type=int, default=60, help="最大クリックステップ数")
    parser.add_argument(
        "--oracle-theorem-detect",
        action="store_true",
        help="detector未指定時に正解JSON内の定理を定理適用候補として返す（Phase 3互換）",
    )
    parser.add_argument("--no-save-images", action="store_true", help="各ステップPNGのディスク保存を省略してバッチ評価を高速化する")
    parser.add_argument("--headed", action="store_true", help="ブラウザ上にライブモニターを表示して観察する")
    parser.add_argument("--speed", type=float, default=1.0, help="--headed時の再生速度倍率")
    args = parser.parse_args()
    run_eval(args)


if __name__ == "__main__":
    main()
