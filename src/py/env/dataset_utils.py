#!/usr/bin/env python3
"""UnifiedAlphaZeroNet 学習・評価で共有するデータセット・合成 OBB・テンプレート出力ヘルパー。

旧 3 本立て学習スクリプト（train_visual_student.py / train_theorem_detector.py /
train_grpo.py）から必要な共通データ処理関数のみを抽出した軽量モジュール。
"""

from __future__ import annotations

from dataclasses import dataclass
import json
import math
from pathlib import Path
import random
import re
import struct
from typing import Any
import zlib


# ---------------------------------------------------------------------------
# ワークスペース学習データ収集・グループ分割・.f16z・ヒント描画
# ---------------------------------------------------------------------------


def normalize_theorem_group(raw_group: str) -> str:
    """拡張・蒸留サフィックスやソース接頭辞を除いた正規化元定理グループキーを返す。"""
    rel = raw_group.replace("\\", "/").strip("/")
    for prefix in ("clean/", "mcts_policy/", "recovery/", "failed_value/", "drawings/"):
        if rel.startswith(prefix):
            rel = rel[len(prefix) :]
    rel = re.sub(r"__(?:aug\d+|distill[^/]*|mcts[^/]*|recovery[^/]*|fail[^/]*)$", "", rel)
    return rel


def base_theorem_group(theorem_dir: Path, dataset_root: Path) -> str:
    """拡張・蒸留サフィックスを除いた元定理グループキーを返す。"""
    rel = theorem_dir.relative_to(dataset_root).as_posix()
    return normalize_theorem_group(rel)


def load_target_map_f16z(path: Path, grid_size: int) -> list[float]:
    """zlib 圧縮された IEEE 754 float16 距離場ターゲットマップを読み込んで float リストを返す。"""
    raw = zlib.decompress(path.read_bytes())
    expected = grid_size * grid_size
    return list(struct.unpack(f"<{expected}e", raw))


def render_uniform_hints_pil(
    base_rgb: Any,
    targets: list[dict[str, Any]],
    frame_size: int,
    size_scale: float,
    alpha: float,
) -> Any:
    """ベース画像（PIL RGB）へ一様色の半透明黄色ヒント（#facc15）を動的描画して返す。"""
    if not targets or alpha <= 1e-4:
        return base_rgb

    from PIL import Image, ImageDraw

    w, h = base_rgb.size
    sx = w / float(frame_size)
    sy = h / float(frame_size)
    s_avg = 0.5 * (sx + sy)

    mask = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(mask)

    for tgt in targets:
        kind = tgt.get("kind")
        if kind == "button":
            cx = (float(tgt["x"]) + float(tgt["width"]) * 0.5) * sx
            cy = (float(tgt["y"]) + float(tgt["height"]) * 0.5) * sy
            base_r = (math.hypot(float(tgt["width"]) * 0.5, float(tgt["height"]) * 0.5) + 4.0) * s_avg
            r = base_r * size_scale
            draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
        elif kind == "point":
            raw_x = tgt.get("x", tgt.get("xPx"))
            raw_y = tgt.get("y", tgt.get("yPx"))
            if raw_x is None or raw_y is None:
                continue
            cx = float(raw_x) * sx
            cy = float(raw_y) * sy
            r = float(tgt.get("radiusPx", 16.0)) * s_avg * size_scale
            draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
        elif kind == "segment":
            x1 = float(tgt["x1"]) * sx
            y1 = float(tgt["y1"]) * sy
            x2 = float(tgt["x2"]) * sx
            y2 = float(tgt["y2"]) * sy
            half_w = float(tgt.get("halfWidthPx", 12.0)) * s_avg * size_scale
            line_w = max(2, int(round(half_w * 2.0)))
            draw.line((x1, y1, x2, y2), fill=255, width=line_w)
            draw.ellipse((x1 - half_w, y1 - half_w, x1 + half_w, y1 + half_w), fill=255)
            draw.ellipse((x2 - half_w, y2 - half_w, x2 + half_w, y2 + half_w), fill=255)
        elif kind == "ray":
            ox = float(tgt["ox"]) * sx
            oy = float(tgt["oy"]) * sy
            dx = float(tgt["dx"])
            dy = float(tgt["dy"])
            dlen = math.hypot(dx, dy)
            if dlen > 1e-8:
                ux = dx / dlen
                uy = dy / dlen
                ray_len = float(tgt.get("lengthPx", 120.0)) * s_avg
                ex = ox + ux * ray_len
                ey = oy + uy * ray_len
                half_w = float(tgt.get("halfWidthPx", 12.0)) * s_avg * size_scale
                line_w = max(2, int(round(half_w * 2.0)))
                draw.line((ox, oy, ex, ey), fill=255, width=line_w)
                draw.ellipse((ox - half_w, oy - half_w, ox + half_w, oy + half_w), fill=255)
                draw.ellipse((ex - half_w, ey - half_w, ex + half_w, ey + half_w), fill=255)
        elif kind == "line":
            ox = float(tgt["ox"]) * sx
            oy = float(tgt["oy"]) * sy
            dx = float(tgt["dx"])
            dy = float(tgt["dy"])
            dlen = math.hypot(dx, dy)
            if dlen > 1e-8:
                ux = dx / dlen
                uy = dy / dlen
                span = max(w, h) * 1.5
                half_w = float(tgt.get("halfWidthPx", 12.0)) * s_avg * size_scale
                line_w = max(2, int(round(half_w * 2.0)))
                draw.line((ox - ux * span, oy - uy * span, ox + ux * span, oy + uy * span), fill=255, width=line_w)
        elif kind == "circle":
            cx = float(tgt["cx"]) * sx
            cy = float(tgt["cy"]) * sy
            r = float(tgt["radiusPx"]) * s_avg
            half_band = float(tgt.get("bandHalfWidthPx", 12.0)) * s_avg * size_scale
            outer_r = r + half_band
            inner_r = max(0.0, r - half_band)
            ring_mask = Image.new("L", (w, h), 0)
            rdraw = ImageDraw.Draw(ring_mask)
            rdraw.ellipse((cx - outer_r, cy - outer_r, cx + outer_r, cy + outer_r), fill=255)
            if inner_r > 0.5:
                rdraw.ellipse((cx - inner_r, cy - inner_r, cx + inner_r, cy + inner_r), fill=0)
            mask.paste(255, (0, 0), ring_mask)
        elif kind == "angle_arc":
            cx = float(tgt["cx"]) * sx
            cy = float(tgt["cy"]) * sy
            r = float(tgt["radiusPx"]) * s_avg
            start = float(tgt["startAngle"])
            end = float(tgt["endAngle"])
            two_pi = 2.0 * math.pi
            span = ((end - start) % two_pi + two_pi) % two_pi
            half_band = float(tgt.get("bandHalfWidthPx", 12.0)) * s_avg * size_scale
            steps = max(8, int(math.ceil((span / two_pi) * 36)))
            pts = [
                (
                    cx + math.cos(start + span * i / steps) * r,
                    cy - math.sin(start + span * i / steps) * r,
                )
                for i in range(steps + 1)
            ]
            line_w = max(2, int(round(half_band * 2.0)))
            if len(pts) >= 2:
                draw.line(pts, fill=255, width=line_w, joint="curve")
                for px_i, py_i in (pts[0], pts[-1]):
                    draw.ellipse((px_i - half_band, py_i - half_band, px_i + half_band, py_i + half_band), fill=255)

    alpha_val = int(round(min(1.0, max(0.0, alpha)) * 255))
    scaled_mask = mask.point(lambda v: alpha_val if v > 0 else 0)
    yellow_layer = Image.new("RGBA", (w, h), (250, 204, 21, 0))
    yellow_layer.putalpha(scaled_mask)
    return Image.alpha_composite(base_rgb.convert("RGBA"), yellow_layer).convert("RGB")


def collect_workspace_samples(
    dataset_root: Path,
    value_gamma: float = 0.96,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """workspace_samples.json 群から Policy + Value 学習サンプルを収集する。"""
    sample_files = sorted(dataset_root.rglob("workspace_samples.json"))
    rows: list[dict[str, Any]] = []
    frame_size = 512
    grid_size = 128

    for sf in sample_files:
        tdir = sf.parent
        payload = json.loads(sf.read_text(encoding="utf-8"))
        if payload.get("status") == "error":
            continue
        frame_size = int(payload.get("frame_size", 512))
        grid_size = int(payload.get("grid_size", 128))
        raw_tg = payload.get("theorem_group")
        group_key = (
            normalize_theorem_group(str(raw_tg))
            if isinstance(raw_tg, str) and raw_tg.strip()
            else base_theorem_group(tdir, dataset_root)
        )
        rel_parts = tdir.relative_to(dataset_root).parts
        distill_kind = payload.get("distill_kind")
        if isinstance(distill_kind, str) and distill_kind:
            source_group = f"distill_{distill_kind}"
        else:
            source_group = rel_parts[0] if rel_parts else dataset_root.name

        goal_check = payload.get("goal_check")
        if "episode_completed" in payload:
            episode_completed = bool(payload["episode_completed"])
        elif isinstance(goal_check, dict) and int(goal_check.get("total_count", 0)) > 0:
            episode_completed = bool(goal_check.get("completed", True))
        else:
            episode_completed = True

        raw_items = payload.get("samples", [])
        total_steps = len(raw_items)

        for idx, item in enumerate(raw_items):
            curr_path = tdir / item["curr_image"]
            goal_path = tdir / item["goal_image"]
            if not (curr_path.exists() and goal_path.exists()):
                continue

            train_policy = bool(item.get("train_policy", True))
            targets = item.get("targets", [])
            raw_map_rel = item.get("target_map")
            map_path = (tdir / raw_map_rel) if raw_map_rel else None

            if train_policy:
                if map_path is None or not map_path.exists() or not targets:
                    continue

            if "value_target" in item and item["value_target"] is not None:
                val_target = min(1.0, max(0.0, float(item["value_target"])))
            elif episode_completed:
                remaining = max(0, (total_steps - 1) - idx)
                val_target = float(value_gamma**remaining)
            else:
                val_target = 0.0

            rows.append(
                {
                    "group": group_key,
                    "source_group": source_group,
                    "curr_image": str(curr_path),
                    "goal_image": str(goal_path),
                    "target_map": str(map_path) if map_path is not None else "",
                    "targets": targets if isinstance(targets, list) else [],
                    "op_kind": str(item.get("op_kind", "click")),
                    "mode": str(item.get("mode", "normal")),
                    "peak_x": float(item.get("peak_x", 0.5)),
                    "peak_y": float(item.get("peak_y", 0.5)),
                    "frame_size": frame_size,
                    "grid_size": grid_size,
                    "train_policy": train_policy,
                    "value_target": val_target,
                }
            )

    meta = {
        "arch": "UnifiedAlphaZeroNet",
        "frame_size": frame_size,
        "source_grid_size": grid_size,
        "has_value_head": True,
    }
    return rows, meta


def split_by_group(
    samples: list[dict[str, Any]],
    val_ratio: float,
    seed: int,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """元定理グループ単位で train / val に分割する。"""
    groups = sorted({s["group"] for s in samples})
    rng = random.Random(seed)
    rng.shuffle(groups)
    val_count = 0
    if len(groups) >= 2 and val_ratio > 0:
        val_count = max(1, int(round(len(groups) * val_ratio)))
        val_count = min(val_count, len(groups) - 1)
    val_groups = set(groups[:val_count])
    train = [s for s in samples if s["group"] not in val_groups]
    val = [s for s in samples if s["group"] in val_groups]
    return train, val


def collect_and_split_datasets(
    base_dir: Path,
    extra_dirs: list[Path],
    val_ratio: float,
    seed: int,
    value_gamma: float,
    extra_repeat: int = 1,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    """基本データセットと追加蒸留データセットをリークなく train / val へ分割収集する。"""
    base_samples, meta = collect_workspace_samples(base_dir, value_gamma=value_gamma)
    train_samples, val_samples = split_by_group(base_samples, val_ratio, seed)
    val_groups = {str(s["group"]) for s in val_samples}
    repeat_n = max(1, int(extra_repeat))

    for ed in extra_dirs:
        if not ed.exists():
            continue
        extra_rows, _ = collect_workspace_samples(ed, value_gamma=value_gamma)
        for s in extra_rows:
            is_policy = bool(s.get("train_policy", True))
            if str(s["group"]) in val_groups:
                if not is_policy:
                    val_samples.append(s)
                continue
            copies = repeat_n if is_policy else 1
            for _ in range(copies):
                train_samples.append(s)

    return train_samples, val_samples, meta


# ---------------------------------------------------------------------------
# 定理・公理 OBB 変換・合成・デコード・テンプレート出力
# ---------------------------------------------------------------------------


FLIP_CLASS_TO_FLAGS: tuple[tuple[bool, bool], ...] = (
    (False, False),
    (True, False),
    (False, True),
    (True, True),
)


def flip_flags_to_class(flip_h: bool, flip_v: bool) -> int:
    """(flip_h, flip_v) を 0..3 の反転クラス ID へ変換する。"""
    return (1 if flip_h else 0) + (2 if flip_v else 0)


def canonicalize_o2_transform(
    angle_deg: float,
    flip_h: bool,
    flip_v: bool,
) -> tuple[float, bool, bool]:
    """2D 直交群 O(2) の 2 重表現を flip_v=False・angle_deg∈[-180, 180) へ正規化する。"""
    if flip_v:
        flip_h = not flip_h
        flip_v = False
        angle_deg += 180.0
    angle_deg = ((angle_deg + 180.0) % 360.0) - 180.0
    return angle_deg, flip_h, flip_v


def white_to_transparent_rgba(img_rgb: Any, threshold: int = 246) -> Any:
    """白背景のテンプレート RGB 画像を白近傍透過 RGBA 画像へ変換する。"""
    from PIL import Image

    rgba = img_rgb.convert("RGBA")
    r, g, b, _ = rgba.split()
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
    """メインキャンバス領域へ無関係な線分・円・点をランダム描画する。"""
    from PIL import ImageDraw

    w, _h = img_rgb.size
    draw = ImageDraw.Draw(img_rgb)
    y0 = canvas_y + 8
    y1 = canvas_y + canvas_h - 8

    for _ in range(rng.randint(2, 8)):
        x_a = rng.randint(12, w - 12)
        y_a = rng.randint(y0, y1)
        x_b = rng.randint(12, w - 12)
        y_b = rng.randint(y0, y1)
        col = (51, 153, 255) if rng.random() < 0.25 else (30, 41, 59)
        draw.line((x_a, y_a, x_b, y_b), fill=col, width=2)

    for _ in range(rng.randint(0, 2)):
        cx = rng.randint(60, w - 60)
        cy = rng.randint(y0 + 40, y1 - 40)
        r = rng.randint(24, 95)
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(30, 41, 59), width=2)

    for _ in range(rng.randint(2, 6)):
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
    """テンプレート群から 512x512 の [curr, goal] 合成画像と OBB+反転正解ラベルを生成する。"""
    from PIL import Image, ImageDraw

    canvas_y = int(round(frame_size * (64.0 / 512.0)))
    canvas_h = int(round(frame_size * (384.0 / 512.0)))

    curr = Image.new("RGB", (frame_size, frame_size), (255, 255, 255))
    draw_curr = ImageDraw.Draw(curr)
    draw_curr.rectangle((0, 0, frame_size, canvas_y), fill=(248, 250, 252))
    draw_curr.line((0, canvas_y, frame_size, canvas_y), fill=(203, 213, 225), width=2)
    draw_curr.rectangle((0, canvas_y + canvas_h, frame_size, frame_size), fill=(241, 245, 249))
    draw_curr.line((0, canvas_y + canvas_h, frame_size, canvas_y + canvas_h), fill=(203, 213, 225), width=2)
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
        angle_deg, flip_h, flip_v = canonicalize_o2_transform(angle_deg, flip_h, flip_v)
        scale = rng.uniform(0.32, 0.85) if n_obj == 1 else rng.uniform(0.28, 0.58)
        target_side = max(72, int(round(canvas_h * scale)))

        def transform_template(src: Any) -> Any:
            """テンプレート画像に拡大縮小・反転・回転を適用して返す。"""
            img = src.resize((target_side, target_side), Image.BILINEAR)
            if flip_h:
                img = img.transpose(Image.FLIP_LEFT_RIGHT)
            if flip_v:
                img = img.transpose(Image.FLIP_TOP_BOTTOM)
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
        if not goal_dropout and obj_idx == 0:
            goal_rgba.alpha_composite(goal_t, dest=(paste_x, paste_y))

        w_norm = min(1.0, max(0.08, (target_side * float(item.get("box_width_norm", 0.85))) / frame_size))
        h_norm = min(1.0, max(0.08, (target_side * float(item.get("box_height_norm", 0.85))) / frame_size))

        annotations.append(
            {
                "theorem_id": th_id,
                "theorem_file": str(item["theorem_file"]),
                "cx_norm": cx / frame_size,
                "cy_norm": cy / frame_size,
                "w_norm": w_norm,
                "h_norm": h_norm,
                "angle_deg": angle_deg,
                "flip_h": flip_h,
                "flip_v": flip_v,
            }
        )

    final_curr = curr_rgba.convert("RGB")
    final_goal = goal_rgba.convert("RGB")
    d_goal = ImageDraw.Draw(final_goal)
    d_goal.rectangle((0, 0, frame_size, canvas_y - 1), fill=(0, 0, 0))
    d_goal.rectangle((0, canvas_y + canvas_h, frame_size, frame_size), fill=(0, 0, 0))
    return final_curr, final_goal, annotations


def decode_theorem_detections(
    outputs: dict[str, Any],
    theorem_files: list[str],
    score_threshold: float = 0.35,
    top_k: int = 10,
) -> list[dict[str, Any]]:
    """64x64 定理検出ヘッド出力 (B=1) から 3x3 NMS ピーク抽出しスコア降順で候補を返す。"""
    import torch
    import torch.nn.functional as F

    cls_prob = torch.sigmoid(outputs["cls_logits"][0])  # (C, H, W)
    _c_num, gh, gw = cls_prob.shape

    pooled = F.max_pool2d(cls_prob.unsqueeze(0), kernel_size=3, stride=1, padding=1).squeeze(0)
    keep = (cls_prob == pooled) & (cls_prob >= score_threshold)
    coords = torch.nonzero(keep, as_tuple=False)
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

        results.append(
            {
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
            }
        )

    return results


def export_theorem_templates(
    drawings_dir: Path,
    template_dir: Path,
    *,
    template_size: int = 256,
) -> None:
    """SakuzuEnv（Node Skia）経由で全公理・定理のテンプレート PNG を書き出す。"""
    import base64
    from src.py.env.sakuzu_env import SakuzuEnv

    json_files = sorted(drawings_dir.rglob("*.json"))
    if not json_files:
        raise SystemExit(f"定理 JSON が見つかりません: {drawings_dir}")

    template_dir.mkdir(parents=True, exist_ok=True)
    catalog: list[dict[str, Any]] = []

    def decode_b64_png(data_url: str) -> bytes:
        """data:image/png;base64,... 文字列からPNGバイト列をデコードする。"""
        prefix = "base64,"
        idx = data_url.find(prefix)
        return base64.b64decode(data_url[idx + len(prefix) :] if idx >= 0 else data_url)

    env = SakuzuEnv.from_node_worker(drawings_root=drawings_dir)
    try:
        for idx, jf in enumerate(json_files):
            rel = jf.relative_to(drawings_dir).as_posix()
            data = json.loads(jf.read_text(encoding="utf-8"))
            res = env.backend.capture_theorem_template(data, int(template_size))
            stem_id = f"th_{idx:03d}"
            hyp_rel = f"{stem_id}_hyp.png"
            goal_rel = f"{stem_id}_goal.png"
            (template_dir / hyp_rel).write_bytes(decode_b64_png(res["hypDataUrl"]))
            (template_dir / goal_rel).write_bytes(decode_b64_png(res["goalDataUrl"]))
            catalog.append(
                {
                    "id": idx,
                    "theorem_file": rel,
                    "hyp_image": hyp_rel,
                    "goal_image": goal_rel,
                    "size": int(res["size"]),
                    "box_width_norm": float(res["boxWidthNorm"]),
                    "box_height_norm": float(res["boxHeightNorm"]),
                }
            )
            print(f"[{idx + 1:02d}/{len(json_files):02d}] Exported template: {rel}", flush=True)
    finally:
        env.close()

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
    status = "OK" if len(catalog) == len(json_files) and len(catalog) > 0 else "FAIL"
    print(
        f"[{status}] export_theorem_templates summary: exported={len(catalog)}/{len(json_files)} -> {template_dir / 'catalog.json'}",
        flush=True,
    )


# ---------------------------------------------------------------------------
# GRPO ロールアウト読み込み
# ---------------------------------------------------------------------------


@dataclass
class GrpoStepSample:
    """GRPO 更新に用いる 1 ステップ分の学習サンプル。"""

    curr_path: Path
    goal_path: Path
    action_cell: int
    old_log_prob: float
    advantage: float
    value_target: float
    group_key: str
    proved: bool


def load_rollout_samples(
    rollout_dirs: list[Path],
    *,
    adv_clip: float = 3.0,
    min_reward_std: float = 1e-4,
    keep_zero_std_groups: bool = False,
    value_gamma: float = 0.96,
) -> tuple[list[GrpoStepSample], dict[str, Any]]:
    """rollout_group.json 群からグループ内正規化アドバンテージ付きサンプルを収集する。"""
    group_files: list[Path] = []
    for rd in rollout_dirs:
        if not rd.exists():
            raise FileNotFoundError(f"Rollout directory not found: {rd}")
        if rd.is_file() and rd.name == "rollout_group.json":
            group_files.append(rd)
        else:
            group_files.extend(sorted(rd.rglob("rollout_group.json")))

    if not group_files:
        return [], {"total_groups": 0, "active_groups": 0, "total_step_samples": 0}

    samples: list[GrpoStepSample] = []
    total_groups = 0
    active_groups = 0

    for gf in group_files:
        data = json.loads(gf.read_text(encoding="utf-8"))
        rollouts = data.get("rollouts") or []
        if not rollouts:
            continue
        total_groups += 1
        base_dir = gf.parent
        group_key = str(data.get("relative_path") or data.get("theorem") or gf.parent.name)
        rewards = [float(r.get("reward", 0.0)) for r in rollouts]
        mean_r = sum(rewards) / len(rewards)
        std_r = math.sqrt(sum((x - mean_r) ** 2 for x in rewards) / len(rewards))
        if std_r < min_reward_std and not keep_zero_std_groups:
            continue

        active_groups += 1
        denom = std_r + 1e-6
        for r in rollouts:
            r_val = float(r.get("reward", 0.0))
            adv = (r_val - mean_r) / denom if std_r >= min_reward_std else 0.0
            if adv_clip > 0.0:
                adv = max(-adv_clip, min(adv_clip, adv))
            traj = r.get("trajectory") or []
            is_proved = bool(r.get("proved", False))
            traj_len = len(traj)
            for s_idx, step in enumerate(traj):
                curr_p = base_dir / str(step["curr_image"])
                goal_p = base_dir / str(step["goal_image"])
                if not curr_p.is_file() or not goal_p.is_file():
                    continue
                rem_steps = max(0, traj_len - 1 - s_idx)
                val_target = (value_gamma**rem_steps) if is_proved else 0.0
                samples.append(
                    GrpoStepSample(
                        curr_path=curr_p,
                        goal_path=goal_p,
                        action_cell=int(step["action_cell"]),
                        old_log_prob=float(step["old_log_prob"]),
                        advantage=float(adv),
                        value_target=float(val_target),
                        group_key=group_key,
                        proved=is_proved,
                    )
                )

    meta = {
        "total_groups": total_groups,
        "active_groups": active_groups,
        "total_step_samples": len(samples),
    }
    return samples, meta
