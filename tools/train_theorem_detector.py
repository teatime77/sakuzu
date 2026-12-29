"""
定理適用モードAI（TheoremDetectorNet：左右反転・上下反転・任意回転対応、目標指向 [curr, goal] 6ch 物体検出器）
のテンプレート出力・合成データ学習・推論デコードスクリプト（Phase 4）。

特徴:
    - 入力は通常モードAIと同じ共通ビューポートの [curr(3ch), goal(3ch)] 6ch @ 512x512。
    - CenterNet-OBB 型アンカーフリー検出器（出力 64x64）により、以下を同時予測する:
        1. cls_logits  : (B, num_theorems, 64, 64) 各定理の回転矩形中心ヒートマップ（Focal Loss）
        2. wh_pred     : (B, 2, 64, 64) 回転矩形の正規化幅・高さ (w_norm, h_norm)
        3. off_pred    : (B, 2, 64, 64) サブピクセル中心オフセット (dx, dy)
        4. angle_pred  : (B, 2, 64, 64) 回転角の連続ベクトル (sin θ, cos θ)（360°境界不連続なし）
        5. flip_logits : (B, 4, 64, 64) 反転4クラス (none / flipH / flipV / flipH+flipV)
    - 39定理テンプレートからのオンザフライ合成データ（任意回転・左右反転・上下反転・ランダム背景図形重畳・
      Goal Dropout）と、generate_dataset.py --ai-workspace が出力する実データ（theorem_detections.json）、
      および通常操作ステップの実盤面ハードネガティブ負例（workspace_samples.json）を統合して学習できる。

使い方:
    1. 全39定理のテンプレートPNGを1回だけ書き出す（npm run dev 起動中）:
         python tools/train_theorem_detector.py --export-templates \
             --drawings-dir public/drawings --template-dir theorem_templates
    2. 学習（合成データ＋任意で実データ混合）:
         python tools/train_theorem_detector.py \
             --template-dir theorem_templates \
             --real-dataset-dir dataset_workspace \
             --output-dir checkpoints/theorem_detector \
             --epochs 40 --samples-per-epoch 1600 --batch-size 8 --grad-accum 2
    3. PyTorch なしでのテンプレート・データ確認:
         python tools/train_theorem_detector.py --template-dir theorem_templates --dry-run
"""

from __future__ import annotations

import argparse
import base64
import json
import math
from pathlib import Path
import random
import re
from typing import Any


FLIP_CLASS_TO_FLAGS: tuple[tuple[bool, bool], ...] = (
    (False, False),
    (True, False),
    (False, True),
    (True, True),
)


def flip_flags_to_class(flip_h: bool, flip_v: bool) -> int:
    """(flip_h, flip_v) を 0..3 の反転クラスIDへ変換する。"""
    return (1 if flip_h else 0) + (2 if flip_v else 0)


def canonicalize_o2_transform(
    angle_deg: float,
    flip_h: bool,
    flip_v: bool,
) -> tuple[float, bool, bool]:
    """
    2D直交群 O(2) の 2重表現（上下反転＋回転 ＝ 左右反転トグル＋180°回転）を解消し、
    flip_v=False・angle_deg∈[-180, 180) の一意な標準形へ正規化する。
    左右反転・上下反転・任意回転のすべての変換を漏れなく一意に表現できる。
    """
    if flip_v:
        flip_h = not flip_h
        flip_v = False
        angle_deg += 180.0
    angle_deg = ((angle_deg + 180.0) % 360.0) - 180.0
    return angle_deg, flip_h, flip_v


def decode_data_url_png(data_url: str) -> bytes:
    """DataURL形式のPNG画像をバイト列へデコードする。"""
    prefix = "data:image/png;base64,"
    if not data_url.startswith(prefix):
        raise ValueError(f"Unexpected image data URL: {data_url[:32]}")
    return base64.b64decode(data_url[len(prefix):])


def export_theorem_templates(
    url: str,
    drawings_dir: Path,
    template_dir: Path,
    template_size: int = 256,
) -> None:
    """Playwright 経由で全定理の仮定・目標テンプレートPNGを template_dir へ書き出す。"""
    from playwright.sync_api import sync_playwright

    json_files = sorted(drawings_dir.rglob("*.json"))
    if not json_files:
        raise SystemExit(f"定理JSONが見つかりません: {drawings_dir}")

    template_dir.mkdir(parents=True, exist_ok=True)
    catalog: list[dict[str, Any]] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1440, "height": 960}, device_scale_factor=1)
        page = context.new_page()
        page.goto(url, wait_until="networkidle")
        page.wait_for_function("() => document.documentElement.dataset.sakuzuReady === 'true'")

        for idx, jf in enumerate(json_files):
            rel = jf.relative_to(drawings_dir).as_posix()
            data = json.loads(jf.read_text(encoding="utf-8"))
            res = page.evaluate(
                "async (args) => await window.__sakuzuAutomation.captureTheoremTemplate(args.data, args.size)",
                {"data": data, "size": template_size},
            )
            stem_id = f"th_{idx:03d}"
            hyp_rel = f"{stem_id}_hyp.png"
            goal_rel = f"{stem_id}_goal.png"
            (template_dir / hyp_rel).write_bytes(decode_data_url_png(res["hypDataUrl"]))
            (template_dir / goal_rel).write_bytes(decode_data_url_png(res["goalDataUrl"]))
            catalog.append({
                "id": idx,
                "theorem_file": rel,
                "hyp_image": hyp_rel,
                "goal_image": goal_rel,
                "size": int(res["size"]),
                "box_width_norm": float(res["boxWidthNorm"]),
                "box_height_norm": float(res["boxHeightNorm"]),
            })
            print(f"[{idx + 1:02d}/{len(json_files):02d}] Exported template: {rel}")

        browser.close()

    (template_dir / "catalog.json").write_text(
        json.dumps(
            {
                "drawings_dir": str(drawings_dir),
                "template_size": template_size,
                "theorems": catalog,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"Exported {len(catalog)} theorem templates to {template_dir}")


def white_to_transparent_rgba(img_rgb: Any, threshold: int = 246) -> Any:
    """白背景のテンプレートRGB画像を、白近傍ピクセルを透過にした RGBA 画像へ変換する。"""
    from PIL import Image

    rgba = img_rgb.convert("RGBA")
    r, g, b, _ = rgba.split()
    # R, G, B すべてが threshold 以上の背景ピクセルを透明にする
    r_bytes = r.tobytes()
    g_bytes = g.tobytes()
    b_bytes = b.tobytes()
    alpha = bytearray(len(r_bytes))
    for i in range(len(r_bytes)):
        if r_bytes[i] >= threshold and g_bytes[i] >= threshold and b_bytes[i] >= threshold:
            alpha[i] = 0
        else:
            alpha[i] = 255
    alpha_img = Image.frombytes("L", rgba.size, bytes(alpha))
    rgba.putalpha(alpha_img)
    return rgba


def draw_background_noise_pil(img_rgb: Any, rng: random.Random, canvas_y: int = 64, canvas_h: int = 384) -> None:
    """複雑な作図盤面を再現するため、メインキャンバス領域へ無関係な線分・円・点をランダム描画する。"""
    from PIL import ImageDraw

    w, _h = img_rgb.size
    draw = ImageDraw.Draw(img_rgb)
    y0 = canvas_y + 8
    y1 = canvas_y + canvas_h - 8

    # ランダムな補助線分
    n_lines = rng.randint(2, 8)
    for _ in range(n_lines):
        x_a = rng.randint(12, w - 12)
        y_a = rng.randint(y0, y1)
        x_b = rng.randint(12, w - 12)
        y_b = rng.randint(y0, y1)
        col = (51, 153, 255) if rng.random() < 0.25 else (30, 41, 59)
        draw.line((x_a, y_a, x_b, y_b), fill=col, width=2)

    # ランダムな円（0〜2個）
    n_circles = rng.randint(0, 2)
    for _ in range(n_circles):
        cx = rng.randint(60, w - 60)
        cy = rng.randint(y0 + 40, y1 - 40)
        r = rng.randint(24, 95)
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(30, 41, 59), width=2)

    # ランダムな点
    n_pts = rng.randint(2, 6)
    for _ in range(n_pts):
        px = rng.randint(16, w - 16)
        py = rng.randint(y0 + 8, y1 - 8)
        draw.ellipse((px - 4, py - 4, px + 4, py + 4), fill=(15, 23, 42), outline=(255, 255, 255))


def synthesize_detection_sample(
    templates: list[dict[str, Any]],
    loaded_rgba: dict[int, tuple[Any, Any]],
    rng: random.Random,
    frame_size: int = 512,
    max_objects: int = 2,
) -> tuple[Any, Any, list[dict[str, Any]]]:
    """
    テンプレート群から 512x512 の [curr, goal] 合成画像と厳密な回転矩形(OBB)+反転正解ラベルを生成する。
    Goal Dropout（50% 定理目標そのまま / 25% 目標+ノイズ / 25% ゼロ埋め）を適用する。
    """
    from PIL import Image, ImageDraw

    canvas_y = int(round(frame_size * (64.0 / 512.0)))
    canvas_h = int(round(frame_size * (384.0 / 512.0)))

    curr = Image.new("RGB", (frame_size, frame_size), (255, 255, 255))
    draw_curr = ImageDraw.Draw(curr)
    # 上部ツールバー・下部ステータスバー帯の模擬（実入力フォーマットと統一）
    draw_curr.rectangle((0, 0, frame_size, canvas_y), fill=(248, 250, 252))
    draw_curr.line((0, canvas_y, frame_size, canvas_y), fill=(203, 213, 225), width=2)
    draw_curr.rectangle((0, canvas_y + canvas_h, frame_size, frame_size), fill=(241, 245, 249))
    draw_curr.line((0, canvas_y + canvas_h, frame_size, canvas_y + canvas_h), fill=(203, 213, 225), width=2)

    # 背景ノイズ図形
    draw_background_noise_pil(curr, rng, canvas_y=canvas_y, canvas_h=canvas_h)

    goal = Image.new("RGB", (frame_size, frame_size), (0, 0, 0))
    goal_mode_roll = rng.random()
    goal_dropout = goal_mode_roll >= 0.75
    if not goal_dropout:
        draw_goal = ImageDraw.Draw(goal)
        draw_goal.rectangle((0, canvas_y, frame_size, canvas_y + canvas_h), fill=(255, 255, 255))
        if goal_mode_roll >= 0.50:
            draw_background_noise_pil(goal, rng, canvas_y=canvas_y, canvas_h=canvas_h)

    n_obj = 1 if (max_objects <= 1 or rng.random() < 0.70) else 2
    chosen_items = rng.sample(templates, k=min(n_obj, len(templates)))
    annotations: list[dict[str, Any]] = []

    curr_rgba = curr.convert("RGBA")
    goal_rgba = goal.convert("RGBA")

    for obj_idx, item in enumerate(chosen_items):
        th_id = int(item["id"])
        hyp_rgba, g_rgba = loaded_rgba[th_id]

        flip_h = rng.random() < 0.5
        flip_v = rng.random() < 0.5
        angle_deg = rng.uniform(-180.0, 180.0)
        # O(2) の 2重表現を標準形へ統一（(flipV=True, θ) と (not flipH, flipV=False, θ+180°) は同一画像）
        angle_deg, flip_h, flip_v = canonicalize_o2_transform(angle_deg, flip_h, flip_v)
        scale = rng.uniform(0.32, 0.85) if n_obj == 1 else rng.uniform(0.28, 0.58)
        target_side = max(72, int(round(canvas_h * scale)))

        def transform_template(src: Any) -> Any:
            img = src.resize((target_side, target_side), Image.BILINEAR)
            if flip_h:
                img = img.transpose(Image.FLIP_LEFT_RIGHT)
            if flip_v:
                img = img.transpose(Image.FLIP_TOP_BOTTOM)
            # PIL の rotate は反時計回り正。画面座標系（時計回り正）の angle_deg に合わせるため -angle_deg。
            return img.rotate(-angle_deg, resample=Image.BILINEAR, expand=True)

        hyp_t = transform_template(hyp_rgba)
        goal_t = transform_template(g_rgba)
        tw, th = hyp_t.size

        margin = 16
        min_cx = max(margin + tw * 0.35, 32)
        max_cx = min(frame_size - margin - tw * 0.35, frame_size - 32)
        min_cy = max(canvas_y + margin + th * 0.35, canvas_y + 32)
        max_cy = min(canvas_y + canvas_h - margin - th * 0.35, canvas_y + canvas_h - 32)

        cx = rng.uniform(min_cx, max_cx) if min_cx < max_cx else frame_size * 0.5
        cy = rng.uniform(min_cy, max_cy) if min_cy < max_cy else canvas_y + canvas_h * 0.5

        paste_x = int(round(cx - tw * 0.5))
        paste_y = int(round(cy - th * 0.5))

        curr_rgba.alpha_composite(hyp_t, dest=(paste_x, paste_y))
        # 主対象（obj_idx == 0）は goal_dropout でなければ goal チャネルにも同じ向き・位置で合成する
        if not goal_dropout and obj_idx == 0:
            goal_rgba.alpha_composite(goal_t, dest=(paste_x, paste_y))

        w_norm = min(1.0, max(0.08, (target_side * float(item.get("box_width_norm", 0.85))) / frame_size))
        h_norm = min(1.0, max(0.08, (target_side * float(item.get("box_height_norm", 0.85))) / frame_size))

        annotations.append({
            "theorem_id": th_id,
            "theorem_file": str(item["theorem_file"]),
            "cx_norm": cx / frame_size,
            "cy_norm": cy / frame_size,
            "w_norm": w_norm,
            "h_norm": h_norm,
            "angle_deg": angle_deg,
            "flip_h": flip_h,
            "flip_v": flip_v,
        })

    # ツールバー・ステータスバー境界のクリッピングを保証する
    final_curr = curr_rgba.convert("RGB")
    final_goal = goal_rgba.convert("RGB")
    d_goal = ImageDraw.Draw(final_goal)
    d_goal.rectangle((0, 0, frame_size, canvas_y - 1), fill=(0, 0, 0))
    d_goal.rectangle((0, canvas_y + canvas_h, frame_size, frame_size), fill=(0, 0, 0))

    return final_curr, final_goal, annotations


def collect_real_detections(
    real_dataset_dirs: Path | list[Path],
    file_to_id: dict[str, int],
) -> list[dict[str, Any]]:
    """
    generate_dataset.py --ai-workspace が出力した theorem_detections.json 群を収集する。
    単一ディレクトリまたは複数ディレクトリに対応し、catalog（39定理）に含まれる定理のみを抽出する。
    """
    dirs = [real_dataset_dirs] if isinstance(real_dataset_dirs, Path) else list(real_dataset_dirs)
    rows: list[dict[str, Any]] = []
    seen_files: set[Path] = set()

    for real_dataset_dir in dirs:
        if not real_dataset_dir.exists():
            continue
        for df in sorted(real_dataset_dir.rglob("theorem_detections.json")):
            resolved = df.resolve()
            if resolved in seen_files:
                continue
            seen_files.add(resolved)
            tdir = df.parent
            rel_parts = tdir.relative_to(real_dataset_dir).parts
            source_group = rel_parts[0] if rel_parts else real_dataset_dir.name
            payload = json.loads(df.read_text(encoding="utf-8"))
            for det in payload.get("detections", []):
                th_file = str(det.get("theorem_file", ""))
                if th_file not in file_to_id:
                    continue
                curr_p = tdir / det["curr_image"]
                goal_p = tdir / det["goal_image"]
                if not (curr_p.exists() and goal_p.exists()):
                    continue
                c_angle, c_flip_h, c_flip_v = canonicalize_o2_transform(
                    float(det.get("angle_deg", 0.0)),
                    bool(det.get("flip_h", False)),
                    bool(det.get("flip_v", False)),
                )
                rows.append({
                    "curr_image": str(curr_p),
                    "goal_image": str(goal_p),
                    "source_group": source_group,
                    "annotation": {
                        "theorem_id": file_to_id[th_file],
                        "theorem_file": th_file,
                        "cx_norm": float(det["cx_norm"]),
                        "cy_norm": float(det["cy_norm"]),
                        "w_norm": float(det["w_norm"]),
                        "h_norm": float(det["h_norm"]),
                        "angle_deg": c_angle,
                        "flip_h": c_flip_h,
                        "flip_v": c_flip_v,
                    },
                })
    return rows


def summarize_real_detections(real_rows: list[dict[str, Any]], num_classes: int) -> str:
    """収集した実データ検出サンプルのソース別件数とカバー定理数の要約文字列を返す。"""
    if not real_rows:
        return "covered_theorems=0/{}".format(num_classes)
    by_source: dict[str, int] = {}
    covered_ids: set[int] = set()
    for r in real_rows:
        src = str(r.get("source_group", "unknown"))
        by_source[src] = by_source.get(src, 0) + 1
        covered_ids.add(int(r["annotation"]["theorem_id"]))
    src_str = ", ".join(f"{k}={v}" for k, v in sorted(by_source.items()))
    return f"covered_theorems={len(covered_ids)}/{num_classes}, by_source=({src_str})"


NON_NEGATIVE_OP_KINDS = {
    "theorem_icon",
    "theorem_click_source",
    "theorem_click_dest",
}


def collect_hard_negatives(real_dataset_dirs: Path | list[Path]) -> list[dict[str, Any]]:
    """
    generate_dataset.py --ai-workspace が出力した workspace_samples.json 群から、
    定理適用ではない通常盤面（mode == "normal" かつ定理適用ステップ以外）を
    ハードネガティブ負例として収集する。
    """
    dirs = [real_dataset_dirs] if isinstance(real_dataset_dirs, Path) else list(real_dataset_dirs)
    rows: list[dict[str, Any]] = []
    seen_files: set[Path] = set()

    for real_dataset_dir in dirs:
        if not real_dataset_dir.exists():
            continue
        for sf in sorted(real_dataset_dir.rglob("workspace_samples.json")):
            resolved = sf.resolve()
            if resolved in seen_files:
                continue
            seen_files.add(resolved)
            tdir = sf.parent
            payload = json.loads(sf.read_text(encoding="utf-8"))
            if payload.get("status") == "error":
                continue

            # 同一問題フォルダで正例定理検出として記録済みの画像は負例から確実に除外する
            pos_curr_images: set[str] = set()
            det_path = tdir / "theorem_detections.json"
            if det_path.exists():
                det_payload = json.loads(det_path.read_text(encoding="utf-8"))
                for det in det_payload.get("detections", []):
                    if det.get("curr_image"):
                        pos_curr_images.add(str(det["curr_image"]))

            rel_dir_posix = tdir.relative_to(real_dataset_dir).as_posix()
            rel_parts = tdir.relative_to(real_dataset_dir).parts
            source_group = rel_parts[0] if rel_parts else real_dataset_dir.name
            problem_group = re.sub(r"__aug\d+$", "", rel_dir_posix)

            for item in payload.get("samples", []):
                if str(item.get("mode", "normal")) != "normal":
                    continue
                op_kind = str(item.get("op_kind", ""))
                if op_kind in NON_NEGATIVE_OP_KINDS:
                    continue
                curr_rel = str(item.get("curr_image", ""))
                goal_rel = str(item.get("goal_image", ""))
                if not curr_rel or not goal_rel or curr_rel in pos_curr_images:
                    continue
                curr_p = tdir / curr_rel
                goal_p = tdir / goal_rel
                if not (curr_p.exists() and goal_p.exists()):
                    continue
                rows.append({
                    "curr_image": str(curr_p),
                    "goal_image": str(goal_p),
                    "source_group": source_group,
                    "problem_group": problem_group,
                    "op_kind": op_kind,
                })
    return rows


def collect_search_hard_negatives(hard_neg_dirs: Path | list[Path]) -> list[dict[str, Any]]:
    """
    Step AZ-3: distill_trajectories.py --export-theorem-feedback が出力した
    theorem_hard_negatives.json 群から、探索由来の誤発火ハードネガティブ負例を収集する。
    """
    dirs = [hard_neg_dirs] if isinstance(hard_neg_dirs, Path) else list(hard_neg_dirs)
    rows: list[dict[str, Any]] = []
    seen_files: set[Path] = set()

    for hn_root in dirs:
        if not hn_root.exists():
            continue
        for hf in sorted(hn_root.rglob("theorem_hard_negatives.json")):
            resolved = hf.resolve()
            if resolved in seen_files:
                continue
            seen_files.add(resolved)
            tdir = hf.parent
            payload = json.loads(hf.read_text(encoding="utf-8"))
            rel_dir_posix = tdir.relative_to(hn_root).as_posix()
            rel_parts = tdir.relative_to(hn_root).parts
            source_group = rel_parts[0] if rel_parts else hn_root.name
            problem_group = str(payload.get("theorem_group") or re.sub(r"__thhn[^/]*$", "", rel_dir_posix))

            for item in payload.get("samples", []):
                curr_rel = str(item.get("curr_image", ""))
                goal_rel = str(item.get("goal_image", ""))
                if not curr_rel or not goal_rel:
                    continue
                curr_p = tdir / curr_rel
                goal_p = tdir / goal_rel
                if not (curr_p.exists() and goal_p.exists()):
                    continue
                rows.append({
                    "curr_image": str(curr_p),
                    "goal_image": str(goal_p),
                    "source_group": f"search_hn:{source_group}",
                    "problem_group": problem_group,
                    "op_kind": str(item.get("op_kind", "search_fp")),
                })
    return rows


def resolve_detector_mix_ratios(
    *,
    real_mix_ratio: float,
    hard_neg_ratio: float,
    extra_real_ratio: float,
    extra_hard_neg_ratio: float,
    min_synth_ratio: float,
    has_real: bool,
    has_hard_neg: bool,
    has_extra_real: bool,
    has_extra_hard_neg: bool,
) -> tuple[float, float, float, float, float]:
    """
    合成・実データ・探索フィードバックの混合比率を正規化し、
    39 定理テンプレート合成データの最低サンプリング比率（min_synth_ratio）を必ず保証する。
    戻り値: (synth, real, extra_real, hard_neg, extra_hard_neg)
    """
    r_real = max(0.0, float(real_mix_ratio)) if has_real else 0.0
    r_ex_real = max(0.0, float(extra_real_ratio)) if has_extra_real else 0.0
    r_hn = max(0.0, float(hard_neg_ratio)) if has_hard_neg else 0.0
    r_ex_hn = max(0.0, float(extra_hard_neg_ratio)) if has_extra_hard_neg else 0.0

    min_synth = max(0.0, min(0.95, float(min_synth_ratio)))
    max_non_synth = max(0.0, 1.0 - min_synth)
    non_synth = r_real + r_ex_real + r_hn + r_ex_hn
    if non_synth > max_non_synth and non_synth > 0.0:
        scale = max_non_synth / non_synth
        r_real *= scale
        r_ex_real *= scale
        r_hn *= scale
        r_ex_hn *= scale
        non_synth = r_real + r_ex_real + r_hn + r_ex_hn

    r_synth = max(0.0, 1.0 - non_synth)
    return r_synth, r_real, r_ex_real, r_hn, r_ex_hn


def summarize_hard_negatives(hard_neg_rows: list[dict[str, Any]]) -> str:
    """収集したハードネガティブ負例のソース別件数と元問題グループ数の要約文字列を返す。"""
    if not hard_neg_rows:
        return "groups=0"
    by_source: dict[str, int] = {}
    groups: set[str] = set()
    for r in hard_neg_rows:
        src = str(r.get("source_group", "unknown"))
        by_source[src] = by_source.get(src, 0) + 1
        groups.add(str(r.get("problem_group", "")))
    src_str = ", ".join(f"{k}={v}" for k, v in sorted(by_source.items()))
    return f"groups={len(groups)}, by_source=({src_str})"


def split_hard_negatives_by_group(
    hard_neg_rows: list[dict[str, Any]],
    val_ratio: float = 0.15,
    seed: int = 42,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """元問題グループ単位でハードネガティブ負例を train / val に分割し、リークを防ぐ。"""
    if not hard_neg_rows:
        return [], []
    groups = sorted({str(r["problem_group"]) for r in hard_neg_rows})
    if len(groups) < 2 or val_ratio <= 0.0:
        return list(hard_neg_rows), list(hard_neg_rows)
    rng = random.Random(seed)
    rng.shuffle(groups)
    val_count = max(1, int(round(len(groups) * val_ratio)))
    val_count = min(val_count, len(groups) - 1)
    val_groups = set(groups[:val_count])
    train_rows = [r for r in hard_neg_rows if r["problem_group"] not in val_groups]
    val_rows = [r for r in hard_neg_rows if r["problem_group"] in val_groups]
    return train_rows, val_rows


def build_detector_model_class() -> Any:
    """[curr, goal] 6ch 入力から回転矩形(OBB)+反転+定理クラスを検出する TheoremDetectorNet を定義する。"""
    import torch
    import torch.nn as nn
    import torch.nn.functional as F

    def gn(channels: int) -> nn.GroupNorm:
        groups = 8
        while groups > 1 and channels % groups != 0:
            groups //= 2
        return nn.GroupNorm(groups, channels)

    class ResConvBlock(nn.Module):
        """Conv2d + GroupNorm + SiLU の 2 層残差ブロック。"""

        def __init__(self, in_ch: int, out_ch: int) -> None:
            super().__init__()
            self.conv1 = nn.Conv2d(in_ch, out_ch, 3, padding=1, bias=False)
            self.gn1 = gn(out_ch)
            self.conv2 = nn.Conv2d(out_ch, out_ch, 3, padding=1, bias=False)
            self.gn2 = gn(out_ch)
            self.act = nn.SiLU(inplace=True)
            self.skip = nn.Conv2d(in_ch, out_ch, 1, bias=False) if in_ch != out_ch else nn.Identity()

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            h = self.act(self.gn1(self.conv1(x)))
            h = self.gn2(self.conv2(h))
            return self.act(h + self.skip(x))

    class SpatialAttentionBlock(nn.Module):
        """2D 正弦波位置エンコーディング付き Multi-Head Self-Attention。"""

        def __init__(self, dim: int, num_heads: int = 8) -> None:
            super().__init__()
            self.norm1 = nn.LayerNorm(dim)
            self.attn = nn.MultiheadAttention(dim, num_heads, dropout=0.1, batch_first=True)
            self.norm2 = nn.LayerNorm(dim)
            self.ffn = nn.Sequential(
                nn.Linear(dim, dim * 2),
                nn.SiLU(inplace=True),
                nn.Linear(dim * 2, dim),
            )

        @staticmethod
        def _pos_2d(h: int, w: int, dim: int, device: torch.device) -> torch.Tensor:
            quarter = max(1, dim // 4)
            omega = torch.exp(torch.arange(quarter, device=device, dtype=torch.float32) * (-math.log(10000.0) / quarter))
            ys = torch.linspace(-1.0, 1.0, h, device=device)
            xs = torch.linspace(-1.0, 1.0, w, device=device)
            yy, xx = torch.meshgrid(ys, xs, indexing="ij")
            pe = torch.cat([
                (yy.reshape(-1, 1) * omega.unsqueeze(0)).sin(),
                (yy.reshape(-1, 1) * omega.unsqueeze(0)).cos(),
                (xx.reshape(-1, 1) * omega.unsqueeze(0)).sin(),
                (xx.reshape(-1, 1) * omega.unsqueeze(0)).cos(),
            ], dim=1)
            if pe.shape[1] < dim:
                pe = torch.cat([pe, torch.zeros((pe.shape[0], dim - pe.shape[1]), device=device)], dim=1)
            return pe.unsqueeze(0)

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            b, c, h, w = x.shape
            tokens = x.flatten(2).transpose(1, 2)
            qkv = self.norm1(tokens + self._pos_2d(h, w, c, x.device))
            attn_out, _ = self.attn(qkv, qkv, qkv, need_weights=False)
            tokens = tokens + attn_out
            tokens = tokens + self.ffn(self.norm2(tokens))
            return tokens.transpose(1, 2).reshape(b, c, h, w)

    class TheoremDetectorNet(nn.Module):
        """
        [curr(3ch), goal(3ch)] 6ch 入力から、回転・左右反転・上下反転に対応した
        定理適用可能矩形（OBB）を 64x64（H/8 x W/8）解像度で検出する CenterNet-OBB ネットワーク。
        """

        def __init__(self, num_classes: int, base_ch: int = 32) -> None:
            super().__init__()
            self.num_classes = num_classes
            c1 = base_ch          # 32  @ 512
            c2 = base_ch * 2      # 64  @ 256
            c3 = base_ch * 4      # 128 @ 128
            c4 = base_ch * 6      # 192 @ 64 (出力解像度)
            c5 = base_ch * 8      # 256 @ 32 -> pool 16

            self.pool = nn.MaxPool2d(2)
            self.enc1 = ResConvBlock(6, c1)
            self.enc2 = ResConvBlock(c1, c2)
            self.enc3 = ResConvBlock(c2, c3)
            self.enc4 = ResConvBlock(c3, c4)
            self.enc5 = ResConvBlock(c4, c5)

            self.bottleneck = ResConvBlock(c5, c5)
            self.attn1 = SpatialAttentionBlock(c5, num_heads=8)
            self.attn2 = SpatialAttentionBlock(c5, num_heads=8)

            self.up5 = nn.ConvTranspose2d(c5, c5, kernel_size=2, stride=2)  # 16 -> 32
            self.dec5 = ResConvBlock(c5 + c5, c4)
            self.up4 = nn.ConvTranspose2d(c4, c4, kernel_size=2, stride=2)  # 32 -> 64
            self.dec4 = ResConvBlock(c4 + c4, c4)

            def make_head(out_ch: int, prior_bias: float | None = None) -> nn.Sequential:
                conv_out = nn.Conv2d(c3, out_ch, kernel_size=1)
                if prior_bias is not None and conv_out.bias is not None:
                    nn.init.constant_(conv_out.bias, prior_bias)
                return nn.Sequential(
                    nn.Conv2d(c4, c3, kernel_size=3, padding=1, bias=False),
                    gn(c3),
                    nn.SiLU(inplace=True),
                    conv_out,
                )

            # CenterNet の初期バイアス -2.19 でスパースな中心ヒートマップ学習を安定化
            self.cls_head = make_head(num_classes, prior_bias=-2.19)
            self.wh_head = make_head(2)
            self.off_head = make_head(2)
            self.angle_head = make_head(2)
            self.flip_head = make_head(4)

        def forward(self, img_pair: torch.Tensor) -> dict[str, torch.Tensor]:
            e1 = self.enc1(img_pair)           # 512
            e2 = self.enc2(self.pool(e1))      # 256
            e3 = self.enc3(self.pool(e2))      # 128
            e4 = self.enc4(self.pool(e3))      # 64
            e5 = self.enc5(self.pool(e4))      # 32
            b = self.bottleneck(self.pool(e5)) # 16
            b = self.attn2(self.attn1(b))

            d5 = self.dec5(torch.cat([self.up5(b), e5], dim=1))   # 32
            d4 = self.dec4(torch.cat([self.up4(d5), e4], dim=1))  # 64

            cls_logits = self.cls_head(d4)
            wh_pred = torch.sigmoid(self.wh_head(d4))
            off_pred = torch.tanh(self.off_head(d4)) * 0.5
            angle_raw = self.angle_head(d4)
            angle_pred = F.normalize(angle_raw, dim=1, eps=1e-6)
            flip_logits = self.flip_head(d4)

            return {
                "cls_logits": cls_logits,
                "wh_pred": wh_pred,
                "off_pred": off_pred,
                "angle_pred": angle_pred,
                "flip_logits": flip_logits,
            }

    return TheoremDetectorNet


def decode_theorem_detections(
    outputs: dict[str, Any],
    theorem_files: list[str],
    score_threshold: float = 0.35,
    top_k: int = 10,
) -> list[dict[str, Any]]:
    """
    TheoremDetectorNet の単一バッチ出力 (B=1) から 3x3 NMS ピーク抽出し、
    スコア閾値以上の定理候補リストをスコア降順で返す。
    """
    import torch
    import torch.nn.functional as F

    cls_prob = torch.sigmoid(outputs["cls_logits"][0])  # (C, H, W)
    c_num, gh, gw = cls_prob.shape

    # 3x3 MaxPool による高速 NMS
    pooled = F.max_pool2d(cls_prob.unsqueeze(0), kernel_size=3, stride=1, padding=1).squeeze(0)
    keep = (cls_prob == pooled) & (cls_prob >= score_threshold)
    coords = torch.nonzero(keep, as_tuple=False)  # (N, 3): [cls, gy, gx]
    if coords.numel() == 0:
        return []

    scores = cls_prob[coords[:, 0], coords[:, 1], coords[:, 2]]
    order = torch.argsort(scores, descending=True)[:top_k]

    wh_map = outputs["wh_pred"][0]
    off_map = outputs["off_pred"][0]
    ang_map = outputs["angle_pred"][0]
    flip_map = outputs["flip_logits"][0]

    results: list[dict[str, Any]] = []
    for idx in order.tolist():
        cls_id = int(coords[idx, 0].item())
        gy = int(coords[idx, 1].item())
        gx = int(coords[idx, 2].item())
        score = float(scores[idx].item())

        dx = float(off_map[0, gy, gx].item())
        dy = float(off_map[1, gy, gx].item())
        cx_norm = min(1.0, max(0.0, (gx + 0.5 + dx) / gw))
        cy_norm = min(1.0, max(0.0, (gy + 0.5 + dy) / gh))
        w_norm = float(wh_map[0, gy, gx].item())
        h_norm = float(wh_map[1, gy, gx].item())

        sin_v = float(ang_map[0, gy, gx].item())
        cos_v = float(ang_map[1, gy, gx].item())
        angle_deg = math.degrees(math.atan2(sin_v, cos_v))

        flip_cls = int(flip_map[:, gy, gx].argmax().item())
        flip_h, flip_v = FLIP_CLASS_TO_FLAGS[flip_cls]

        results.append({
            "theorem_id": cls_id,
            "theorem_file": theorem_files[cls_id],
            "cx_norm": round(cx_norm, 4),
            "cy_norm": round(cy_norm, 4),
            "w_norm": round(w_norm, 4),
            "h_norm": round(h_norm, 4),
            "angle_deg": round(angle_deg, 2),
            "flip_h": flip_h,
            "flip_v": flip_v,
            "score": round(score, 4),
        })

    return results


def centernet_focal_loss(logits: Any, targets: Any) -> Any:
    """
    CenterNet 標準の Modified Focal Loss（α=2, β=4）を計算する。
    ハードネガティブのみのミニバッチ（pos_mask==0）でも安全に学習できるよう、
    正例0件時はバッチサイズで正規化する。
    """
    import torch

    probs = torch.sigmoid(logits).clamp(1e-6, 1.0 - 1e-6)
    pos_mask = targets.eq(1.0).float()
    neg_weights = torch.pow(1.0 - targets, 4.0)

    pos_loss = -torch.log(probs) * torch.pow(1.0 - probs, 2.0) * pos_mask
    neg_loss = -torch.log(1.0 - probs) * torch.pow(probs, 2.0) * neg_weights * (1.0 - pos_mask)

    num_pos_raw = pos_mask.sum()
    batch_denom = torch.tensor(float(logits.shape[0]), device=logits.device, dtype=logits.dtype)
    denom = torch.where(num_pos_raw > 0.0, num_pos_raw, batch_denom)
    return (pos_loss.sum() + neg_loss.sum()) / denom


def train_detector(args: argparse.Namespace) -> None:
    """合成データ＋任意の実データで TheoremDetectorNet を学習して best.pt を保存する。"""
    import torch
    import torch.nn.functional as F
    from PIL import Image
    from torch.utils.data import DataLoader, Dataset

    template_dir = Path(args.template_dir)
    catalog_path = template_dir / "catalog.json"
    if not catalog_path.exists():
        raise SystemExit(
            f"テンプレートカタログが見つかりません: {catalog_path}\n"
            "先に `python tools/train_theorem_detector.py --export-templates` を実行してください。"
        )
    catalog_data = json.loads(catalog_path.read_text(encoding="utf-8"))
    templates: list[dict[str, Any]] = catalog_data["theorems"]
    theorem_files = [str(t["theorem_file"]) for t in templates]
    file_to_id = {f: i for i, f in enumerate(theorem_files)}
    num_classes = len(theorem_files)

    loaded_rgba: dict[int, tuple[Any, Any]] = {}
    for item in templates:
        hyp_img = Image.open(template_dir / item["hyp_image"]).convert("RGB")
        goal_img = Image.open(template_dir / item["goal_image"]).convert("RGB")
        loaded_rgba[int(item["id"])] = (
            white_to_transparent_rgba(hyp_img),
            white_to_transparent_rgba(goal_img),
        )

    real_mix_ratio = float(args.real_mix_ratio)
    hard_neg_ratio = float(args.hard_neg_ratio)
    extra_real_ratio = float(getattr(args, "extra_real_ratio", 0.15))
    extra_hard_neg_ratio = float(getattr(args, "extra_hard_neg_ratio", 0.15))
    min_synth_ratio = float(getattr(args, "min_synth_ratio", 0.50))
    if any(v < 0.0 for v in (real_mix_ratio, hard_neg_ratio, extra_real_ratio, extra_hard_neg_ratio, min_synth_ratio)):
        raise SystemExit("混合比率オプションはすべて 0.0 以上で指定してください。")
    if min_synth_ratio >= 1.0:
        raise SystemExit("--min-synth-ratio は 1.0 未満で指定してください。")

    real_rows: list[dict[str, Any]] = []
    hard_neg_rows: list[dict[str, Any]] = []
    if args.real_dataset_dir:
        real_dirs = [Path(d) for d in args.real_dataset_dir]
        real_rows = collect_real_detections(real_dirs, file_to_id)
        if hard_neg_ratio > 0.0:
            hard_neg_rows = collect_hard_negatives(real_dirs)

    extra_real_rows: list[dict[str, Any]] = []
    if getattr(args, "extra_real_dataset_dir", None):
        extra_real_dirs = [Path(d) for d in args.extra_real_dataset_dir]
        extra_real_rows = collect_real_detections(extra_real_dirs, file_to_id)

    extra_hard_neg_rows: list[dict[str, Any]] = []
    if getattr(args, "extra_hard_neg_dir", None) and extra_hard_neg_ratio > 0.0:
        extra_hn_dirs = [Path(d) for d in args.extra_hard_neg_dir]
        extra_hard_neg_rows = collect_search_hard_negatives(extra_hn_dirs)

    train_hard_negs, val_hard_negs = split_hard_negatives_by_group(
        hard_neg_rows,
        val_ratio=0.15,
        seed=args.seed,
    )
    train_extra_hard_negs, val_extra_hard_negs = split_hard_negatives_by_group(
        extra_hard_neg_rows,
        val_ratio=0.15,
        seed=args.seed + 31,
    )
    combined_val_hard_negs = list(val_hard_negs) + list(val_extra_hard_negs)
    if len(combined_val_hard_negs) > args.val_neg_samples > 0:
        val_neg_rng = random.Random(args.seed + 777)
        combined_val_hard_negs = val_neg_rng.sample(combined_val_hard_negs, k=args.val_neg_samples)
    val_hard_negs = combined_val_hard_negs

    img_size = int(args.img_size)
    grid_size = img_size // 8
    real_summary = summarize_real_detections(real_rows, num_classes)
    extra_real_summary = summarize_real_detections(extra_real_rows, num_classes)
    hn_summary = summarize_hard_negatives(hard_neg_rows)
    extra_hn_summary = summarize_hard_negatives(extra_hard_neg_rows)
    eff_synth_ratio, eff_real_ratio, eff_extra_real_ratio, eff_hn_ratio, eff_extra_hn_ratio = resolve_detector_mix_ratios(
        real_mix_ratio=real_mix_ratio,
        hard_neg_ratio=hard_neg_ratio,
        extra_real_ratio=extra_real_ratio,
        extra_hard_neg_ratio=extra_hard_neg_ratio,
        min_synth_ratio=min_synth_ratio,
        has_real=bool(real_rows),
        has_hard_neg=bool(train_hard_negs),
        has_extra_real=bool(extra_real_rows),
        has_extra_hard_neg=bool(train_extra_hard_negs),
    )
    print(
        f"TheoremDetector ready: num_classes={num_classes}, real_detections={len(real_rows)} ({real_summary}), "
        f"extra_real={len(extra_real_rows)} ({extra_real_summary}), "
        f"hard_negatives={len(hard_neg_rows)} ({hn_summary}, train={len(train_hard_negs)}), "
        f"extra_hard_negatives={len(extra_hard_neg_rows)} ({extra_hn_summary}, train={len(train_extra_hard_negs)}), "
        f"val_negs={len(val_hard_negs)}, "
        f"mix=(synth={eff_synth_ratio:.2f}, real={eff_real_ratio:.2f}, extra_real={eff_extra_real_ratio:.2f}, "
        f"hard_neg={eff_hn_ratio:.2f}, extra_hn={eff_extra_hn_ratio:.2f}, min_synth={min_synth_ratio:.2f}), "
        f"img_size={img_size}, grid_size={grid_size}"
    )

    def pil_to_tensor(img: Any) -> torch.Tensor:
        if img.size != (img_size, img_size):
            img = img.resize((img_size, img_size), Image.BILINEAR)
        data = torch.frombuffer(bytearray(img.tobytes()), dtype=torch.uint8)
        return data.view(img_size, img_size, 3).permute(2, 0, 1).float() / 255.0

    class TheoremDetectorDataset(Dataset):
        """合成正例・実データ正例・探索由来正例・通常/探索ハードネガティブ負例を混合して OBB+反転ターゲットテンソルを返す。"""

        def __init__(
            self,
            num_samples: int,
            seed_offset: int,
            real_ratio: float,
            neg_ratio: float,
            neg_pool: list[dict[str, Any]],
            extra_real_ratio_ds: float = 0.0,
            extra_neg_ratio_ds: float = 0.0,
            extra_neg_pool: list[dict[str, Any]] | None = None,
        ) -> None:
            self.num_samples = num_samples
            self.seed_offset = seed_offset
            self.real_ratio = real_ratio if real_rows else 0.0
            self.extra_real_ratio = extra_real_ratio_ds if extra_real_rows else 0.0
            self.neg_ratio = neg_ratio if neg_pool else 0.0
            self.extra_neg_ratio = extra_neg_ratio_ds if (extra_neg_pool or []) else 0.0
            self.neg_pool = neg_pool
            self.extra_neg_pool = extra_neg_pool or []
            # DataLoader(persistent_workers=True) でも全ワーカーへ即時反映されるよう共有メモリテンソルで保持する
            self._epoch = torch.zeros(1, dtype=torch.int64).share_memory_()

        def set_epoch(self, epoch: int) -> None:
            self._epoch[0] = int(epoch)

        def get_epoch(self) -> int:
            return int(self._epoch[0].item())

        def __len__(self) -> int:
            return self.num_samples

        def __getitem__(self, idx: int) -> dict[str, torch.Tensor]:
            cur_epoch = self.get_epoch()
            rng = random.Random(args.seed + self.seed_offset + cur_epoch * 100003 + idx)
            roll = rng.random()

            c1 = self.neg_ratio
            c2 = c1 + self.extra_neg_ratio
            c3 = c2 + self.real_ratio
            c4 = c3 + self.extra_real_ratio

            if self.neg_pool and roll < c1:
                r = rng.choice(self.neg_pool)
                curr_img = Image.open(r["curr_image"]).convert("RGB")
                # 合成データと同様に 25% で Goal Dropout を適用し、目標非依存の誤発火も防ぐ
                if rng.random() < 0.25:
                    goal_img = Image.new("RGB", curr_img.size, (0, 0, 0))
                else:
                    goal_img = Image.open(r["goal_image"]).convert("RGB")
                anns: list[dict[str, Any]] = []
            elif self.extra_neg_pool and roll < c2:
                r = rng.choice(self.extra_neg_pool)
                curr_img = Image.open(r["curr_image"]).convert("RGB")
                if rng.random() < 0.25:
                    goal_img = Image.new("RGB", curr_img.size, (0, 0, 0))
                else:
                    goal_img = Image.open(r["goal_image"]).convert("RGB")
                anns = []
            elif real_rows and roll < c3:
                r = rng.choice(real_rows)
                curr_img = Image.open(r["curr_image"]).convert("RGB")
                goal_img = Image.open(r["goal_image"]).convert("RGB")
                anns = [r["annotation"]]
            elif extra_real_rows and roll < c4:
                r = rng.choice(extra_real_rows)
                curr_img = Image.open(r["curr_image"]).convert("RGB")
                goal_img = Image.open(r["goal_image"]).convert("RGB")
                anns = [r["annotation"]]
            else:
                curr_img, goal_img, anns = synthesize_detection_sample(
                    templates,
                    loaded_rgba,
                    rng,
                    frame_size=512,
                    max_objects=2,
                )

            img_pair = torch.cat([pil_to_tensor(curr_img), pil_to_tensor(goal_img)], dim=0)

            cls_target = torch.zeros((num_classes, grid_size, grid_size), dtype=torch.float32)
            wh_target = torch.zeros((2, grid_size, grid_size), dtype=torch.float32)
            off_target = torch.zeros((2, grid_size, grid_size), dtype=torch.float32)
            ang_target = torch.zeros((2, grid_size, grid_size), dtype=torch.float32)
            flip_target = torch.zeros((grid_size, grid_size), dtype=torch.long)
            pos_mask = torch.zeros((grid_size, grid_size), dtype=torch.bool)

            if anns:
                ys = torch.arange(grid_size, dtype=torch.float32)
                xs = torch.arange(grid_size, dtype=torch.float32)
                yy, xx = torch.meshgrid(ys, xs, indexing="ij")

                for ann in anns:
                    cid = int(ann["theorem_id"])
                    fx = float(ann["cx_norm"]) * grid_size
                    fy = float(ann["cy_norm"]) * grid_size
                    gx = min(grid_size - 1, max(0, int(fx)))
                    gy = min(grid_size - 1, max(0, int(fy)))

                    sigma = max(1.5, 0.14 * max(float(ann["w_norm"]), float(ann["h_norm"])) * grid_size)
                    gauss = torch.exp(-((xx - gx) ** 2 + (yy - gy) ** 2) / (2.0 * sigma * sigma))
                    cls_target[cid] = torch.maximum(cls_target[cid], gauss)
                    cls_target[cid, gy, gx] = 1.0

                    wh_target[0, gy, gx] = float(ann["w_norm"])
                    wh_target[1, gy, gx] = float(ann["h_norm"])
                    off_target[0, gy, gx] = fx - (gx + 0.5)
                    off_target[1, gy, gx] = fy - (gy + 0.5)

                    rad = math.radians(float(ann["angle_deg"]))
                    ang_target[0, gy, gx] = math.sin(rad)
                    ang_target[1, gy, gx] = math.cos(rad)
                    flip_target[gy, gx] = flip_flags_to_class(bool(ann["flip_h"]), bool(ann["flip_v"]))
                    pos_mask[gy, gx] = True

            return {
                "img_pair": img_pair,
                "cls_target": cls_target,
                "wh_target": wh_target,
                "off_target": off_target,
                "ang_target": ang_target,
                "flip_target": flip_target,
                "pos_mask": pos_mask,
            }

    class HardNegativeEvalDataset(Dataset):
        """検証用の通常盤面ハードネガティブ実画像を固定順序で返すデータセット。"""

        def __init__(self, rows: list[dict[str, Any]]) -> None:
            self.rows = rows

        def __len__(self) -> int:
            return len(self.rows)

        def __getitem__(self, idx: int) -> dict[str, torch.Tensor]:
            r = self.rows[idx]
            curr_img = Image.open(r["curr_image"]).convert("RGB")
            goal_img = Image.open(r["goal_image"]).convert("RGB")
            img_pair = torch.cat([pil_to_tensor(curr_img), pil_to_tensor(goal_img)], dim=0)
            return {"img_pair": img_pair}

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    amp_mode = str(getattr(args, "amp", "auto")).lower()
    use_amp = False
    amp_dtype = torch.float16
    if device.type == "cuda" and amp_mode != "off":
        major, _minor = torch.cuda.get_device_capability(device)
        if amp_mode == "bf16":
            use_amp = True
            amp_dtype = torch.bfloat16
        elif amp_mode == "fp16":
            use_amp = True
            amp_dtype = torch.float16
        elif amp_mode == "auto":
            if major >= 8 and torch.cuda.is_bf16_supported():
                use_amp = True
                amp_dtype = torch.bfloat16
            elif major >= 7:
                use_amp = True
                amp_dtype = torch.float16
    use_scaler = use_amp and (amp_dtype == torch.float16)
    scaler = torch.amp.GradScaler("cuda", enabled=use_scaler)

    TheoremDetectorNet = build_detector_model_class()
    model = TheoremDetectorNet(num_classes=num_classes, base_ch=args.base_ch).to(device)
    total_params = sum(p.numel() for p in model.parameters())
    amp_label = (f"amp={str(amp_dtype).replace('torch.', '')}" if use_amp else "amp=off(fp32)")
    print(f"Device: {device} ({amp_label}) | TheoremDetectorNet params: {total_params:,}")

    train_ds = TheoremDetectorDataset(
        args.samples_per_epoch,
        seed_offset=0,
        real_ratio=eff_real_ratio,
        neg_ratio=eff_hn_ratio,
        neg_pool=train_hard_negs,
        extra_real_ratio_ds=eff_extra_real_ratio,
        extra_neg_ratio_ds=eff_extra_hn_ratio,
        extra_neg_pool=train_extra_hard_negs,
    )
    val_ds = TheoremDetectorDataset(
        args.val_samples,
        seed_offset=9999999,
        real_ratio=0.0,
        neg_ratio=0.0,
        neg_pool=[],
    )

    pin_mem = device.type == "cuda"
    train_loader = DataLoader(
        train_ds,
        batch_size=args.batch_size,
        shuffle=True,
        num_workers=args.num_workers,
        pin_memory=pin_mem,
        persistent_workers=args.num_workers > 0,
    )
    val_loader = DataLoader(
        val_ds,
        batch_size=args.batch_size,
        shuffle=False,
        num_workers=args.num_workers,
        pin_memory=pin_mem,
        persistent_workers=args.num_workers > 0,
    )
    val_neg_loader: DataLoader | None = None
    if val_hard_negs:
        val_neg_ds = HardNegativeEvalDataset(val_hard_negs)
        val_neg_loader = DataLoader(
            val_neg_ds,
            batch_size=args.batch_size,
            shuffle=False,
            num_workers=args.num_workers,
            pin_memory=pin_mem,
            persistent_workers=args.num_workers > 0,
        )

    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, args.epochs))

    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    best_val_loss = math.inf
    history: list[dict[str, Any]] = []
    start_epoch = 1
    grad_accum = max(1, int(args.grad_accum))

    if getattr(args, "resume", None):
        resume_path = Path(args.resume)
        if resume_path.exists():
            r_ckpt = torch.load(resume_path, map_location=device, weights_only=False)
            model.load_state_dict(r_ckpt["model_state"])
            if "optimizer_state" in r_ckpt:
                optimizer.load_state_dict(r_ckpt["optimizer_state"])
            if "scheduler_state" in r_ckpt:
                scheduler.load_state_dict(r_ckpt["scheduler_state"])
            if use_scaler and r_ckpt.get("scaler_state") is not None:
                scaler.load_state_dict(r_ckpt["scaler_state"])
            best_val_loss = float(r_ckpt.get("best_val_loss", math.inf))
            start_epoch = int(r_ckpt.get("epoch", 0)) + 1
            hist_path = out_dir / "history.json"
            if hist_path.exists():
                history = json.loads(hist_path.read_text(encoding="utf-8"))
            print(f"Resumed from {resume_path} (next epoch={start_epoch}, best_val_loss={best_val_loss:.4f})")
    elif getattr(args, "init_from", None):
        init_path = Path(args.init_from)
        if not init_path.exists():
            raise SystemExit(f"--init-from チェックポイントが見つかりません: {init_path}")
        i_ckpt = torch.load(init_path, map_location=device, weights_only=False)
        model.load_state_dict(i_ckpt["model_state"])
        print(f"Initialized detector weights from {init_path} (fine-tune from epoch 1)")

    def run_epoch(loader: DataLoader, is_train: bool) -> dict[str, float]:
        model.train(is_train)
        loss_sum = 0.0
        cls_sum = 0.0
        ang_err_sum = 0.0
        flip_acc_sum = 0.0
        n_batches = 0
        n_pos_batches = 0

        if is_train:
            optimizer.zero_grad(set_to_none=True)

        for step_i, batch in enumerate(loader):
            img_pair = batch["img_pair"].to(device, non_blocking=pin_mem)
            cls_target = batch["cls_target"].to(device, non_blocking=pin_mem)
            wh_target = batch["wh_target"].to(device, non_blocking=pin_mem)
            off_target = batch["off_target"].to(device, non_blocking=pin_mem)
            ang_target = batch["ang_target"].to(device, non_blocking=pin_mem)
            flip_target = batch["flip_target"].to(device, non_blocking=pin_mem)
            pos_mask = batch["pos_mask"].to(device, non_blocking=pin_mem)

            with torch.set_grad_enabled(is_train):
                with torch.amp.autocast("cuda", enabled=use_amp, dtype=amp_dtype):
                    out = model(img_pair)

                # 各損失は数値安定性（特に Focal Loss と acos）のため FP32 で計算する
                cls_logits = out["cls_logits"].float()
                wh_pred = out["wh_pred"].float()
                off_pred = out["off_pred"].float()
                angle_pred = out["angle_pred"].float()
                flip_logits = out["flip_logits"].float()

                l_cls = centernet_focal_loss(cls_logits, cls_target)

                has_pos = bool(pos_mask.any().item())
                if has_pos:
                    mask_2 = pos_mask.unsqueeze(1).expand_as(wh_target)
                    n_pos = pos_mask.sum().clamp_min(1.0)
                    l_wh = F.smooth_l1_loss(wh_pred[mask_2], wh_target[mask_2], reduction="sum") / (2.0 * n_pos)
                    l_off = F.smooth_l1_loss(off_pred[mask_2], off_target[mask_2], reduction="sum") / (2.0 * n_pos)

                    pred_ang = angle_pred.permute(0, 2, 3, 1)[pos_mask]  # (P, 2)
                    true_ang = ang_target.permute(0, 2, 3, 1)[pos_mask]
                    cos_sim = (pred_ang * true_ang).sum(dim=1).clamp(-1.0, 1.0)
                    l_ang = (1.0 - cos_sim).mean()
                    ang_deg_err = float(torch.rad2deg(torch.acos(cos_sim)).mean().item())

                    pred_flip = flip_logits.permute(0, 2, 3, 1)[pos_mask]
                    true_flip = flip_target[pos_mask]
                    l_flip = F.cross_entropy(pred_flip, true_flip)
                    flip_acc = float((pred_flip.argmax(dim=1) == true_flip).float().mean().item())
                    n_pos_batches += 1
                    ang_err_sum += ang_deg_err
                    flip_acc_sum += flip_acc
                else:
                    zero = torch.tensor(0.0, device=device)
                    l_wh = zero
                    l_off = zero
                    l_ang = zero
                    l_flip = zero

                loss = l_cls + 2.0 * l_wh + 1.0 * l_off + 1.5 * l_ang + 1.0 * l_flip

                if is_train:
                    scaled_loss = loss / grad_accum
                    if use_scaler:
                        scaler.scale(scaled_loss).backward()
                    else:
                        scaled_loss.backward()
                    if ((step_i + 1) % grad_accum == 0) or (step_i + 1 == len(loader)):
                        if use_scaler:
                            scaler.unscale_(optimizer)
                        torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
                        if use_scaler:
                            scaler.step(optimizer)
                            scaler.update()
                        else:
                            optimizer.step()
                        optimizer.zero_grad(set_to_none=True)

            loss_sum += float(loss.item())
            cls_sum += float(l_cls.item())
            n_batches += 1

        denom = max(1, n_batches)
        pos_denom = max(1, n_pos_batches)
        return {
            "loss": loss_sum / denom,
            "cls_loss": cls_sum / denom,
            "ang_err_deg": ang_err_sum / pos_denom,
            "flip_acc": flip_acc_sum / pos_denom,
        }

    def run_neg_eval(loader: DataLoader) -> dict[str, float]:
        """検証用ハードネガティブ盤面で偽陽性率（val_neg_fp）・最大確率平均・1盤面あたり負例損失を計測する。"""
        model.eval()
        neg_loss_sum = 0.0
        max_p_sum = 0.0
        fp_count = 0.0
        n_samples = 0
        fp_thr = float(args.fp_threshold)

        with torch.no_grad():
            for batch in loader:
                img_pair = batch["img_pair"].to(device, non_blocking=pin_mem)
                with torch.amp.autocast("cuda", enabled=use_amp, dtype=amp_dtype):
                    out = model(img_pair)
                cls_logits = out["cls_logits"].float()
                probs = torch.sigmoid(cls_logits).clamp(1e-6, 1.0 - 1e-6)
                per_sample_loss = (-torch.log(1.0 - probs) * torch.pow(probs, 2.0)).sum(dim=(1, 2, 3))
                per_sample_max = probs.amax(dim=(1, 2, 3))

                neg_loss_sum += float(per_sample_loss.sum().item())
                max_p_sum += float(per_sample_max.sum().item())
                fp_count += float((per_sample_max >= fp_thr).float().sum().item())
                n_samples += int(img_pair.shape[0])

        denom = max(1, n_samples)
        return {
            "neg_loss": neg_loss_sum / denom,
            "neg_max_p": max_p_sum / denom,
            "neg_fp": fp_count / denom,
        }

    for epoch in range(start_epoch, args.epochs + 1):
        train_ds.set_epoch(epoch)
        tr = run_epoch(train_loader, is_train=True)
        scheduler.step()
        va = run_epoch(val_loader, is_train=False)
        va_neg = run_neg_eval(val_neg_loader) if val_neg_loader is not None else None

        row: dict[str, Any] = {
            "epoch": epoch,
            "train_loss": round(tr["loss"], 4),
            "train_ang_deg": round(tr["ang_err_deg"], 2),
            "train_flip_acc": round(tr["flip_acc"], 4),
            "val_loss": round(va["loss"], 4),
            "val_ang_deg": round(va["ang_err_deg"], 2),
            "val_flip_acc": round(va["flip_acc"], 4),
        }
        neg_log = ""
        val_select_loss = va["loss"]
        if va_neg is not None:
            row["val_neg_loss"] = round(va_neg["neg_loss"], 4)
            row["val_neg_max_p"] = round(va_neg["neg_max_p"], 4)
            row["val_neg_fp"] = round(va_neg["neg_fp"], 4)
            val_select_loss = va["loss"] + 0.5 * va_neg["neg_loss"]
            neg_log = (
                f" | val_neg loss={va_neg['neg_loss']:.4f} "
                f"fp={va_neg['neg_fp']:.3f} max_p={va_neg['neg_max_p']:.3f}"
            )

        history.append(row)
        print(
            f"Epoch {epoch:03d}/{args.epochs:03d} | "
            f"train loss={tr['loss']:.4f} ang={tr['ang_err_deg']:.1f}° flip={tr['flip_acc']:.3f} | "
            f"val loss={va['loss']:.4f} ang={va['ang_err_deg']:.1f}° flip={va['flip_acc']:.3f}{neg_log}",
            flush=True,
        )

        is_best = val_select_loss < best_val_loss
        if is_best:
            best_val_loss = val_select_loss

        ckpt = {
            "arch": "TheoremDetectorNet",
            "model_state": model.state_dict(),
            "optimizer_state": optimizer.state_dict(),
            "scheduler_state": scheduler.state_dict(),
            "scaler_state": scaler.state_dict() if use_scaler else None,
            "best_val_loss": best_val_loss,
            "theorem_files": theorem_files,
            "img_size": img_size,
            "grid_size": grid_size,
            "base_ch": args.base_ch,
            "epoch": epoch,
        }
        torch.save(ckpt, out_dir / "last.pt")
        if is_best:
            torch.save(ckpt, out_dir / "best.pt")
        (out_dir / "history.json").write_text(
            json.dumps(history, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    print(f"Detector training complete. Best checkpoint saved to: {out_dir / 'best.pt'}")


def main() -> None:
    """CLI引数を解析してテンプレート出力・dry-run・定理検出器学習を実行する。"""
    parser = argparse.ArgumentParser(description="Train rotation/flip-invariant TheoremDetectorNet (Phase 4)")
    parser.add_argument("--export-templates", action="store_true", help="Playwright経由で全定理テンプレートPNGを出力する")
    parser.add_argument("--url", default="http://127.0.0.1:5173/plane/", help="作図アプリのURL（--export-templates時）")
    parser.add_argument("--drawings-dir", default="public/drawings", help="定理JSONディレクトリ")
    parser.add_argument("--template-dir", default="theorem_templates", help="定理テンプレート保存先ディレクトリ")
    parser.add_argument("--template-size", type=int, default=256, help="テンプレートPNGの1辺ピクセル数（既定: 256）")
    parser.add_argument(
        "--real-dataset-dir",
        action="append",
        default=None,
        help="generate_dataset.py --ai-workspace の出力ディレクトリ（複数指定可、任意）",
    )
    parser.add_argument("--real-mix-ratio", type=float, default=0.25, help="実データ正例の混合比率（既定: 0.25）")
    parser.add_argument(
        "--hard-neg-ratio",
        type=float,
        default=0.25,
        help="通常盤面ハードネガティブ負例の混合比率（0で無効化、既定: 0.25）",
    )
    parser.add_argument(
        "--extra-real-dataset-dir",
        action="append",
        default=None,
        help="Step AZ-3: distill_trajectories.py --export-theorem-feedback が出力した探索由来正例ディレクトリ（複数指定可）",
    )
    parser.add_argument(
        "--extra-real-ratio",
        type=float,
        default=0.15,
        help="Step AZ-3: 探索由来正例の混合比率（既定: 0.15）",
    )
    parser.add_argument(
        "--extra-hard-neg-dir",
        action="append",
        default=None,
        help="Step AZ-3: distill_trajectories.py --export-theorem-feedback が出力した探索由来ハードネガティブディレクトリ（複数指定可）",
    )
    parser.add_argument(
        "--extra-hard-neg-ratio",
        type=float,
        default=0.15,
        help="Step AZ-3: 探索由来ハードネガティブ負例の混合比率（既定: 0.15）",
    )
    parser.add_argument(
        "--min-synth-ratio",
        type=float,
        default=0.50,
        help="Step AZ-3: 39 定理テンプレート合成データの最低サンプリング比率（希少定理の忘却防止、既定: 0.50）",
    )
    parser.add_argument(
        "--val-neg-samples",
        type=int,
        default=120,
        help="検証用ハードネガティブ評価の最大サンプル数（既定: 120）",
    )
    parser.add_argument(
        "--fp-threshold",
        type=float,
        default=0.35,
        help="検証用ハードネガティブ偽陽性率（val_neg_fp）の判定スコア閾値（既定: 0.35）",
    )
    parser.add_argument("--output-dir", default="checkpoints/theorem_detector", help="チェックポイント出力先")
    parser.add_argument("--img-size", type=int, default=512, help="入力画像サイズ（既定: 512）")
    parser.add_argument("--base-ch", type=int, default=32, help="基準チャネル数（既定: 32）")
    parser.add_argument("--epochs", type=int, default=40, help="エポック数（既定: 40）")
    parser.add_argument("--samples-per-epoch", type=int, default=1600, help="1エポックあたり合成/混合サンプル数（既定: 1600）")
    parser.add_argument("--val-samples", type=int, default=200, help="検証サンプル数（既定: 200）")
    parser.add_argument("--batch-size", type=int, default=8, help="バッチサイズ（既定: 8）")
    parser.add_argument("--grad-accum", type=int, default=2, help="勾配蓄積ステップ数（既定: 2）")
    parser.add_argument("--lr", type=float, default=3e-4, help="学習率（既定: 3e-4）")
    parser.add_argument("--num-workers", type=int, default=2, help="DataLoaderワーカー数（既定: 2）")
    parser.add_argument("--seed", type=int, default=42, help="乱数シード（既定: 42）")
    parser.add_argument(
        "--amp",
        choices=("auto", "bf16", "fp16", "off"),
        default="auto",
        help="混合精度学習モード（既定: auto=L4/A100でBF16, T4でFP16, Pascal/CPUでFP32）",
    )
    parser.add_argument("--resume", default=None, help="途中再開するチェックポイント（last.pt 等）")
    parser.add_argument("--init-from", default=None, help="既存チェックポイントから重みだけ引き継いで epoch 1 から微調整する（best.pt 等）")
    parser.add_argument("--dry-run", action="store_true", help="PyTorchを使わずテンプレートと実データ件数のみ確認する")
    args = parser.parse_args()

    if args.export_templates:
        export_theorem_templates(
            url=args.url,
            drawings_dir=Path(args.drawings_dir),
            template_dir=Path(args.template_dir),
            template_size=args.template_size,
        )
        return

    if args.dry_run:
        catalog_path = Path(args.template_dir) / "catalog.json"
        if not catalog_path.exists():
            raise SystemExit(f"テンプレートカタログが見つかりません: {catalog_path}")
        catalog_data = json.loads(catalog_path.read_text(encoding="utf-8"))
        theorems = catalog_data["theorems"]
        file_to_id = {str(t["theorem_file"]): int(t["id"]) for t in theorems}
        real_dirs = [Path(d) for d in args.real_dataset_dir] if args.real_dataset_dir else []
        real_rows = collect_real_detections(real_dirs, file_to_id) if real_dirs else []
        hard_neg_rows = collect_hard_negatives(real_dirs) if (real_dirs and args.hard_neg_ratio > 0.0) else []
        extra_real_dirs = [Path(d) for d in args.extra_real_dataset_dir] if args.extra_real_dataset_dir else []
        extra_real_rows = collect_real_detections(extra_real_dirs, file_to_id) if extra_real_dirs else []
        extra_hn_dirs = [Path(d) for d in args.extra_hard_neg_dir] if args.extra_hard_neg_dir else []
        extra_hn_rows = collect_search_hard_negatives(extra_hn_dirs) if (extra_hn_dirs and args.extra_hard_neg_ratio > 0.0) else []
        train_hn, val_hn = split_hard_negatives_by_group(hard_neg_rows, val_ratio=0.15, seed=args.seed)
        train_ex_hn, val_ex_hn = split_hard_negatives_by_group(extra_hn_rows, val_ratio=0.15, seed=args.seed + 31)
        eff_synth, eff_real, eff_ex_real, eff_hn, eff_ex_hn = resolve_detector_mix_ratios(
            real_mix_ratio=float(args.real_mix_ratio),
            hard_neg_ratio=float(args.hard_neg_ratio),
            extra_real_ratio=float(args.extra_real_ratio),
            extra_hard_neg_ratio=float(args.extra_hard_neg_ratio),
            min_synth_ratio=float(args.min_synth_ratio),
            has_real=bool(real_rows),
            has_hard_neg=bool(train_hn),
            has_extra_real=bool(extra_real_rows),
            has_extra_hard_neg=bool(train_ex_hn),
        )
        real_summary = summarize_real_detections(real_rows, len(theorems))
        extra_real_summary = summarize_real_detections(extra_real_rows, len(theorems))
        hn_summary = summarize_hard_negatives(hard_neg_rows)
        extra_hn_summary = summarize_hard_negatives(extra_hn_rows)
        print(
            f"[dry-run] arch=TheoremDetectorNet num_theorems={len(theorems)}, "
            f"real_detections={len(real_rows)} ({real_summary}), "
            f"extra_real={len(extra_real_rows)} ({extra_real_summary}), "
            f"hard_negatives={len(hard_neg_rows)} ({hn_summary}, train={len(train_hn)}/val={len(val_hn)}), "
            f"extra_hard_negatives={len(extra_hn_rows)} ({extra_hn_summary}, train={len(train_ex_hn)}/val={len(val_ex_hn)}), "
            f"mix=(synth={eff_synth:.2f}, real={eff_real:.2f}, extra_real={eff_ex_real:.2f}, "
            f"hard_neg={eff_hn:.2f}, extra_hn={eff_ex_hn:.2f}, min_synth={args.min_synth_ratio:.2f}), "
            f"img_size={args.img_size}, grid_size={args.img_size // 8}"
        )
        return

    train_detector(args)


if __name__ == "__main__":
    main()
