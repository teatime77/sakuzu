"""
非言語・純粋視覚生徒AI（PureClickGeometryNet: Policy + Value 2ヘッド構造）の学習スクリプト（Phase 3 / Phase 5B-2）。

特徴:
    - LLM・テキスト・定理名・数式・shapeId・ツール番号入力を一切使用しない。
    - 入力は「現在統合画面 (curr, 3ch) + 目標画面 (goal, 3ch)」の 6ch @ 512x512（完全マルコフ状態）。
    - 出力は以下の 2 ヘッド構造:
        1. Policy Head: 単一の 2D 空間クリックヒートマップ (128x128)
        2. Value Head (Phase 5B-2): ボトルネック特徴（256ch @ 16x16、2D Self-Attention 後）から
           Global Average Pooling -> MLP -> Sigmoid で証明完了到達確率 V(curr, goal) ∈ [0, 1] を推定
    - 既存 PureClickGeometryNet チェックポイント（方策のみ）からの互換重みロード（--init-from / --resume）に対応。
    - 正規化層には疎な白背景線画でも安定する GroupNorm を採用し、ボトルネックに
      2D 位置エンコーディング付き Multi-Head Self-Attention を配置して大域構造・左右2分割を捉える。
    - 損失関数は sakuzu が距離場から厳密計算したターゲットマップとの 2D 空間クロスエントロピー損失
      ＋ Value Head の二値交差エントロピー損失（残り手数割引ターゲット + 別定理 goal 不一致負例）。
    - 学習中は設計書 6.4 節の 3 軸ヒントカリキュラム（サイズ拡大・不透明度減衰・確率的ドロップアウト）を
      動的に適用し、検証（val）は常にヒントなしで評価して真の汎化性能で best.pt を選抜する。

使い方:
    1. データ生成（npm run dev 起動中）:
         python tools/generate_dataset.py --input public/drawings --output dataset_workspace --ai-workspace
    2. 学習（Policy + Value 同時学習）:
         python tools/train_visual_student.py \
             --dataset-dir dataset_workspace \
             --output-dir checkpoints/pure_click_v1 \
             --epochs 60 --batch-size 8 --grad-accum 2
    3. 既存チェックポイントから方策を引き継いで Value Head のみ高速追加学習:
         python tools/train_visual_student.py \
             --dataset-dir dataset_workspace \
             --init-from checkpoints/pure_click/best.pt \
             --freeze-policy --no-hints --epochs 15 --lr 5e-4 \
             --output-dir checkpoints/pure_click_value
    4. PyTorch なしでのデータ・カリキュラム確認:
         python tools/train_visual_student.py --dataset-dir dataset_workspace --dry-run
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import random
import re
import struct
from typing import Any
import zlib


def normalize_theorem_group(raw_group: str) -> str:
    """拡張・蒸留サフィックスやソース接頭辞を除いた正規化元定理グループキーを返す。"""
    rel = raw_group.replace("\\", "/").strip("/")
    for prefix in ("clean/", "mcts_policy/", "recovery/", "failed_value/", "drawings/"):
        if rel.startswith(prefix):
            rel = rel[len(prefix):]
    rel = re.sub(r"__(?:aug\d+|distill[^/]*|mcts[^/]*|recovery[^/]*|fail[^/]*)$", "", rel)
    return rel


def base_theorem_group(theorem_dir: Path, dataset_root: Path) -> str:
    """拡張・蒸留サフィックスを除いた元定理グループキーを返す。"""
    rel = theorem_dir.relative_to(dataset_root).as_posix()
    return normalize_theorem_group(rel)


def compute_hint_curriculum(progress: float) -> tuple[float, float, float]:
    """
    学習進行度 progress ∈ [0, 1] から 3 軸ヒントカリキュラムのパラメータを返す。
    戻り値: (size_scale, alpha, drop_prob)
        - Stage 1 (0.00 -> 0.20): size 1.0x, alpha 0.55 -> 0.45, dropout 0.10（初期導入）
        - Stage 2 (0.20 -> 0.45): size 1.0x -> 3.0x, alpha 0.45 -> 0.20, dropout 0.10 -> 0.60（拡大・減衰）
        - Stage 3 (0.45 -> 0.65): size 3.0x -> 5.0x, alpha 0.20 -> 0.00, dropout 0.60 -> 1.00（完全離脱）
        - Stage 4 (0.65 -> 1.00): size 5.0x, alpha 0.00, dropout 1.00（残り35%を完全ヒントなしで仕上げ）
    """
    p = min(1.0, max(0.0, float(progress)))
    if p <= 0.20:
        t = p / 0.20
        size_scale = 1.0
        alpha = 0.55 - 0.10 * t
        drop_prob = 0.10
    elif p <= 0.45:
        t = (p - 0.20) / 0.25
        size_scale = 1.0 + 2.0 * t
        alpha = 0.45 - 0.25 * t
        drop_prob = 0.10 + 0.50 * t
    elif p <= 0.65:
        t = (p - 0.45) / 0.20
        size_scale = 3.0 + 2.0 * t
        alpha = max(0.0, 0.20 * (1.0 - t))
        drop_prob = 0.60 + 0.40 * t
    else:
        size_scale = 5.0
        alpha = 0.0
        drop_prob = 1.0
    return size_scale, alpha, drop_prob


def load_target_map_f16z(path: Path, grid_size: int) -> list[float]:
    """zlib 圧縮された IEEE 754 float16 距離場ターゲットマップを読み込んで float リストを返す。"""
    raw = zlib.decompress(path.read_bytes())
    expected = grid_size * grid_size
    vals = list(struct.unpack(f"<{expected}e", raw))
    return vals


def render_uniform_hints_pil(
    base_rgb: Any,
    targets: list[dict[str, Any]],
    frame_size: int,
    size_scale: float,
    alpha: float,
) -> Any:
    """
    ベース画像（PIL RGB）へ一様色の半透明黄色ヒント（#facc15）を動的描画して返す。
    ピーク色検出のショートカット学習を防ぐため、領域内はグラデーションを付けずフラットに塗る。
    """
    if not targets or alpha <= 1e-4:
        return base_rgb

    from PIL import Image, ImageDraw

    w, h = base_rgb.size
    sx = w / float(frame_size)
    sy = h / float(frame_size)
    s_avg = 0.5 * (sx + sy)

    # バイナリマスクを作ってから一様アルファの黄色レイヤーとして合成する（重なりで色が濃くなるのを防ぐ）。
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
            cx = float(tgt["x"]) * sx
            cy = float(tgt["y"]) * sy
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


def apply_visual_perturbation_pil(
    img_rgb: Any,
    rng: random.Random,
    *,
    preserve_top_px: int = 0,
    allow_stroke_filter: bool = True,
) -> Any:
    """
    座標位置や色相（青=仮定 / 赤=主張 / 等角等長色分け）を一切変えずに、
    線幅（軽微な膨張/軟化）とコントラスト・明度のみをランダム摂動する（5A-3 視覚拡張）。
    preserve_top_px > 0 のときは上部ツールバー領域（小さなアイコン群）をぼかし・膨張から保護する。
    """
    from PIL import Image, ImageEnhance, ImageFilter

    out = img_rgb
    w, h = out.size
    top_h = max(0, min(h, int(preserve_top_px)))

    # 1. 軽微な線幅・アンチエイリアス変動（作図領域のみ。ツールバー・理由アイコン選択画面は保護）
    if allow_stroke_filter and top_h < h:
        stroke_roll = rng.random()
        if stroke_roll < 0.25:
            filtered = out.filter(ImageFilter.MinFilter(3))
            blended = Image.blend(out, filtered, rng.uniform(0.12, 0.35))
        elif stroke_roll < 0.40:
            filtered = out.filter(ImageFilter.GaussianBlur(radius=rng.uniform(0.30, 0.55)))
            blended = Image.blend(out, filtered, rng.uniform(0.20, 0.45))
        else:
            blended = None
        if blended is not None:
            if top_h > 0:
                canvas_crop = blended.crop((0, top_h, w, h))
                out = out.copy()
                out.paste(canvas_crop, (0, top_h))
            else:
                out = blended

    # 2. 軽微なコントラスト・明度変動（色相は不変）
    if rng.random() < 0.70:
        out = ImageEnhance.Contrast(out).enhance(rng.uniform(0.88, 1.12))
    if rng.random() < 0.60:
        out = ImageEnhance.Brightness(out).enhance(rng.uniform(0.95, 1.05))
    return out


def collect_workspace_samples(
    dataset_root: Path,
    value_gamma: float = 0.96,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """generate_dataset.py --ai-workspace 出力配下の workspace_samples.json 群から学習サンプルを収集する。"""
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
                val_target = float(value_gamma ** remaining)
            else:
                val_target = 0.0

            rows.append({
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
            })

    meta = {
        "arch": "PureClickGeometryNet",
        "frame_size": frame_size,
        "source_grid_size": grid_size,
        "has_value_head": True,
    }
    return rows, meta


def summarize_workspace_samples(samples: list[dict[str, Any]]) -> str:
    """収集した通常モードAIサンプルのグループ数・ソース別件数の要約文字列を返す。"""
    groups = {str(s["group"]) for s in samples}
    by_source: dict[str, int] = {}
    for s in samples:
        src = str(s.get("source_group", "unknown"))
        by_source[src] = by_source.get(src, 0) + 1
    src_str = ", ".join(f"{k}={v}" for k, v in sorted(by_source.items()))
    return f"groups={len(groups)}, by_source=({src_str})"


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
    """
    基本データセットと追加蒸留データセット（Phase 5B-3）を収集し、
    基本データセットの val_groups とリークしないよう元定理グループ単位で train / val へ分割する。
    """
    base_samples, meta = collect_workspace_samples(base_dir, value_gamma=value_gamma)
    train_samples, val_samples = split_by_group(base_samples, val_ratio, seed)
    val_groups = {str(s["group"]) for s in val_samples}
    repeat_n = max(1, int(extra_repeat))

    for ed in extra_dirs:
        if not ed.exists():
            print(f"Warning: --extra-dataset-dir not found, skipping: {ed}")
            continue
        extra_rows, _ = collect_workspace_samples(ed, value_gamma=value_gamma)
        for s in extra_rows:
            is_policy = bool(s.get("train_policy", True))
            if str(s["group"]) in val_groups:
                # 検証グループの蒸留方策サンプルは train へ漏らさず、価値専用負例のみ val の価値評価へ加える
                if not is_policy:
                    val_samples.append(s)
                continue
            copies = repeat_n if is_policy else 1
            for _ in range(copies):
                train_samples.append(s)

    return train_samples, val_samples, meta


def build_model_class() -> Any:
    """GroupNorm + 2D Self-Attention ボトルネックを備えた PureClickGeometryNet クラスを定義して返す。"""
    import torch
    import torch.nn as nn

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
        """2D 正弦波位置エンコーディング付き Multi-Head Self-Attention ブロック。"""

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
        def _build_2d_sincos_pos(h: int, w: int, dim: int, device: torch.device) -> torch.Tensor:
            half = dim // 2
            quarter = half // 2
            omega = torch.exp(torch.arange(quarter, device=device, dtype=torch.float32) * (-math.log(10000.0) / max(1, quarter)))
            ys = torch.linspace(-1.0, 1.0, h, device=device)
            xs = torch.linspace(-1.0, 1.0, w, device=device)
            yy, xx = torch.meshgrid(ys, xs, indexing="ij")
            pos_y = yy.reshape(-1, 1) * omega.unsqueeze(0)
            pos_x = xx.reshape(-1, 1) * omega.unsqueeze(0)
            pe = torch.cat([pos_y.sin(), pos_y.cos(), pos_x.sin(), pos_x.cos()], dim=1)
            if pe.shape[1] < dim:
                pad = torch.zeros((pe.shape[0], dim - pe.shape[1]), device=device)
                pe = torch.cat([pe, pad], dim=1)
            return pe.unsqueeze(0)

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            b, c, h, w = x.shape
            tokens = x.flatten(2).transpose(1, 2)  # (B, H*W, C)
            pos = self._build_2d_sincos_pos(h, w, c, x.device)
            qkv = self.norm1(tokens + pos)
            attn_out, _ = self.attn(qkv, qkv, qkv, need_weights=False)
            tokens = tokens + attn_out
            tokens = tokens + self.ffn(self.norm2(tokens))
            return tokens.transpose(1, 2).reshape(b, c, h, w)

    class PureClickGeometryNet(nn.Module):
        """
        [curr(3ch), goal(3ch)] の 6ch 統合画面のみから、
        1) 2D 空間クリックヒートマップ (H/4 x W/4)
        2) ボトルネック特徴（2D Self-Attention 後）から分岐する証明完了確率 V(curr, goal)（Value Head, Phase 5B-2）
        を出力する完全マルコフ純粋視覚ネットワーク。
        """

        def __init__(self, base_ch: int = 32) -> None:
            super().__init__()
            c1 = base_ch          # 32  @ 512
            c2 = base_ch * 2      # 64  @ 256
            c3 = base_ch * 4      # 128 @ 128 (出力解像度)
            c4 = base_ch * 6      # 192 @ 64
            c5 = base_ch * 8      # 256 @ 32 -> pool 16

            self.pool = nn.MaxPool2d(2)
            self.enc1 = ResConvBlock(6, c1)
            self.enc2 = ResConvBlock(c1, c2)
            self.enc3 = ResConvBlock(c2, c3)
            self.enc4 = ResConvBlock(c3, c4)
            self.enc5 = ResConvBlock(c4, c5)

            self.bottleneck_conv = ResConvBlock(c5, c5)
            self.attn1 = SpatialAttentionBlock(c5, num_heads=8)
            self.attn2 = SpatialAttentionBlock(c5, num_heads=8)

            # Phase 5B-2: ボトルネック特徴（256ch @ 16x16）から分岐する軽量な Value Head（ロジット出力）
            self.value_head = nn.Sequential(
                nn.AdaptiveAvgPool2d(1),
                nn.Flatten(1),
                nn.Linear(c5, max(32, c5 // 2)),
                nn.SiLU(inplace=True),
                nn.Linear(max(32, c5 // 2), 1),
            )

            self.up5 = nn.ConvTranspose2d(c5, c5, kernel_size=2, stride=2)  # 16 -> 32
            self.dec5 = ResConvBlock(c5 + c5, c4)
            self.up4 = nn.ConvTranspose2d(c4, c4, kernel_size=2, stride=2)  # 32 -> 64
            self.dec4 = ResConvBlock(c4 + c4, c3)
            self.up3 = nn.ConvTranspose2d(c3, c3, kernel_size=2, stride=2)  # 64 -> 128
            self.dec3 = ResConvBlock(c3 + c3, c3)

            self.heatmap_head = nn.Sequential(
                nn.Conv2d(c3, c2, kernel_size=3, padding=1, bias=False),
                gn(c2),
                nn.SiLU(inplace=True),
                nn.Conv2d(c2, 1, kernel_size=1),
            )

        def encode_bottleneck(
            self,
            img_pair: torch.Tensor,
        ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
            """エンコーダおよび 2D Self-Attention ボトルネック特徴を計算して返す。"""
            e1 = self.enc1(img_pair)                 # 512
            e2 = self.enc2(self.pool(e1))            # 256
            e3 = self.enc3(self.pool(e2))            # 128
            e4 = self.enc4(self.pool(e3))            # 64
            e5 = self.enc5(self.pool(e4))            # 32
            b = self.bottleneck_conv(self.pool(e5))  # 16
            b = self.attn2(self.attn1(b))            # 256ch @ 16x16
            return e3, e4, e5, b

        def forward_value(self, img_pair: torch.Tensor) -> torch.Tensor:
            """デコーダを通さずボトルネック特徴のみから価値ロジット (B,) を計算する。"""
            _, _, _, b = self.encode_bottleneck(img_pair)
            return self.value_head(b).squeeze(-1)

        def forward(
            self,
            img_pair: torch.Tensor,
            return_value: bool = False,
        ) -> torch.Tensor | tuple[torch.Tensor, torch.Tensor]:
            """空間クリックヒートマップロジット (B, H/4, W/4) を返す。return_value=True 時は (heatmap, value_logit) を返す。"""
            e3, e4, e5, b = self.encode_bottleneck(img_pair)
            d5 = self.dec5(torch.cat([self.up5(b), e5], dim=1))   # 32
            d4 = self.dec4(torch.cat([self.up4(d5), e4], dim=1))  # 64
            d3 = self.dec3(torch.cat([self.up3(d4), e3], dim=1))  # 128
            heatmap_logits = self.heatmap_head(d3).squeeze(1)     # (B, 128, 128)
            if return_value:
                value_logits = self.value_head(b).squeeze(-1)     # (B,)
                return heatmap_logits, value_logits
            return heatmap_logits

    return PureClickGeometryNet


def load_pure_click_checkpoint(
    model: Any,
    ckpt: dict[str, Any],
    strict_policy: bool = True,
) -> dict[str, Any]:
    """
    PureClickGeometryNet のチェックポイントを互換ロードする（Phase 5B-2）。
    旧チェックポイント（Value Head なし）から方策重みのみを引き継いでロードできる。
    """
    state_dict = ckpt["model_state"]
    incompatible = model.load_state_dict(state_dict, strict=False)
    missing = list(incompatible.missing_keys)
    unexpected = list(incompatible.unexpected_keys)

    non_value_missing = [k for k in missing if not k.startswith("value_head.")]
    if strict_policy and (non_value_missing or unexpected):
        raise RuntimeError(
            "PureClickGeometryNet チェックポイントの重み形状が一致しません: "
            f"missing={non_value_missing}, unexpected={unexpected}"
        )

    value_keys_loaded = any(k.startswith("value_head.") for k in state_dict.keys()) and not any(
        k.startswith("value_head.") for k in missing
    )
    has_trained_value_head = bool(ckpt.get("has_value_head", True)) if value_keys_loaded else False
    return {
        "has_value_head": has_trained_value_head,
        "value_keys_loaded": value_keys_loaded,
        "missing_keys": missing,
        "unexpected_keys": unexpected,
    }


def train(args: argparse.Namespace) -> None:
    """PureClickGeometryNet（Policy + Value 2ヘッド）を 3 軸ヒントカリキュラム＋距離場ターゲット損失＋価値損失で学習する。"""
    import torch
    import torch.nn.functional as F
    from PIL import Image
    from torch.utils.data import DataLoader, Dataset

    value_gamma = float(getattr(args, "value_gamma", 0.96))
    value_loss_weight = float(getattr(args, "value_loss_weight", 0.25))
    value_neg_ratio = float(getattr(args, "value_neg_ratio", 0.25))
    freeze_policy = bool(getattr(args, "freeze_policy", False))
    if value_gamma <= 0.0 or value_gamma > 1.0:
        raise SystemExit("--value-gamma は (0.0, 1.0] の範囲で指定してください。")
    if value_loss_weight < 0.0:
        raise SystemExit("--value-loss-weight は 0.0 以上で指定してください。")
    if value_neg_ratio < 0.0 or value_neg_ratio > 1.0:
        raise SystemExit("--value-neg-ratio は 0.0〜1.0 の範囲で指定してください。")
    if freeze_policy and value_loss_weight <= 0.0:
        value_loss_weight = 1.0

    extra_dirs = [Path(p) for p in (getattr(args, "extra_dataset_dir", None) or [])]
    extra_repeat = max(1, int(getattr(args, "extra_dataset_repeat", 1)))
    train_samples, val_samples, meta = collect_and_split_datasets(
        base_dir=Path(args.dataset_dir),
        extra_dirs=extra_dirs,
        val_ratio=args.val_ratio,
        seed=args.seed,
        value_gamma=value_gamma,
        extra_repeat=extra_repeat,
    )
    samples = train_samples + val_samples
    if not samples:
        raise SystemExit(
            f"学習可能な workspace_samples.json が見つかりません: {args.dataset_dir}\n"
            "先に `python tools/generate_dataset.py --ai-workspace` でデータセットを生成してください。"
        )

    visual_aug_prob = float(getattr(args, "visual_aug_prob", 0.5))
    if visual_aug_prob < 0.0 or visual_aug_prob > 1.0:
        raise SystemExit("--visual-aug-prob は 0.0〜1.0 の範囲で指定してください。")

    # 検証ミニバッチ内でも別定理グループ同士の goal 不一致負例を構成できるよう決定論的にシャッフルする
    if val_samples:
        random.Random(args.seed + 1).shuffle(val_samples)

    img_size = int(args.img_size)
    hm_size = img_size // 4
    sample_summary = summarize_workspace_samples(samples)
    print(
        f"PureClick dataset ready: total={len(samples)} (train={len(train_samples)}, val={len(val_samples)}, "
        f"{sample_summary}), visual_aug_prob={visual_aug_prob:.2f}, "
        f"value_w={value_loss_weight:.2f}, value_gamma={value_gamma:.3f}, value_neg_ratio={value_neg_ratio:.2f}, "
        f"freeze_policy={freeze_policy}, img_size={img_size}, hm_size={hm_size}"
    )

    class PureClickDataset(Dataset):
        """[curr, goal] 6ch テンソル・距離場ターゲットマップ・価値ターゲットを返すデータセット（動的ヒント重畳・視覚摂動対応）。"""

        def __init__(self, rows: list[dict[str, Any]], apply_hints: bool, apply_visual_aug: bool = False) -> None:
            self.rows = rows
            self.apply_hints = apply_hints
            self.apply_visual_aug = apply_visual_aug
            # DataLoader(persistent_workers=True) でも全ワーカーへ即時反映されるよう共有メモリテンソルで保持する
            self._progress = torch.zeros(1, dtype=torch.float64).share_memory_()

        def set_progress(self, progress: float) -> None:
            self._progress[0] = float(progress)

        def get_progress(self) -> float:
            return float(self._progress[0].item())

        def __len__(self) -> int:
            return len(self.rows)

        @staticmethod
        def _pil_to_tensor(img: Any) -> torch.Tensor:
            if img.size != (img_size, img_size):
                img = img.resize((img_size, img_size), Image.BILINEAR)
            data = torch.frombuffer(bytearray(img.tobytes()), dtype=torch.uint8)
            return data.view(img_size, img_size, 3).permute(2, 0, 1).float() / 255.0

        def __getitem__(self, idx: int) -> dict[str, Any]:
            r = self.rows[idx]
            curr_img = Image.open(r["curr_image"]).convert("RGB")
            goal_img = Image.open(r["goal_image"]).convert("RGB")

            hint_applied = False
            if self.apply_hints and not args.no_hints and r.get("targets"):
                cur_progress = self.get_progress()
                size_scale, alpha, drop_prob = compute_hint_curriculum(cur_progress)
                if alpha > 1e-4 and random.random() >= drop_prob:
                    curr_img = render_uniform_hints_pil(
                        curr_img,
                        r["targets"],
                        frame_size=int(r["frame_size"]),
                        size_scale=size_scale,
                        alpha=alpha,
                    )
                    hint_applied = True

            do_visual_aug = self.apply_visual_aug and visual_aug_prob > 0.0 and (random.random() < visual_aug_prob)
            toolbar_px = int(round(img_size * (68.0 / 512.0)))
            is_enum_screen = (str(r.get("mode", "")) == "enum_select") or (str(r.get("op_kind", "")) == "enum")
            if do_visual_aug:
                curr_img = apply_visual_perturbation_pil(
                    curr_img,
                    random,
                    preserve_top_px=toolbar_px,
                    allow_stroke_filter=not is_enum_screen,
                )
                goal_img = apply_visual_perturbation_pil(
                    goal_img,
                    random,
                    preserve_top_px=toolbar_px,
                    allow_stroke_filter=True,
                )

            img_pair = torch.cat([self._pil_to_tensor(curr_img), self._pil_to_tensor(goal_img)], dim=0)
            if do_visual_aug and random.random() < 0.50:
                noise_std = random.uniform(0.004, 0.015)
                noise = torch.randn_like(img_pair) * noise_std
                if toolbar_px > 0:
                    noise[:, :toolbar_px, :] = 0.0
                if is_enum_screen:
                    noise[:3, :, :] = 0.0
                img_pair = (img_pair + noise).clamp(0.0, 1.0)

            train_policy = bool(r.get("train_policy", True))
            if train_policy and r.get("target_map"):
                src_grid = int(r["grid_size"])
                raw_vals = load_target_map_f16z(Path(r["target_map"]), src_grid)
                tmap = torch.tensor(raw_vals, dtype=torch.float32).view(1, 1, src_grid, src_grid)
                if src_grid != hm_size:
                    tmap = F.interpolate(tmap, size=(hm_size, hm_size), mode="bilinear", align_corners=False)
                tmap = tmap.squeeze(0).squeeze(0).clamp_min(0.0)
                s = tmap.sum()
                if s > 0:
                    tmap = tmap / s
            else:
                tmap = torch.zeros((hm_size, hm_size), dtype=torch.float32)

            return {
                "img_pair": img_pair,
                "target_map": tmap,
                "peak_x": torch.tensor(float(r["peak_x"]), dtype=torch.float32),
                "peak_y": torch.tensor(float(r["peak_y"]), dtype=torch.float32),
                "hint_applied": torch.tensor(1.0 if hint_applied else 0.0, dtype=torch.float32),
                "train_policy": torch.tensor(1.0 if train_policy else 0.0, dtype=torch.float32),
                "value_target": torch.tensor(float(r.get("value_target", 1.0)), dtype=torch.float32),
                "group": str(r["group"]),
            }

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
            # Ampere/Ada/Hopper (L4/A100等, CC>=8.0) は BF16、Turing (T4等, CC>=7.0) は FP16 を自動選択。
            # Pascal (GTX 1070, CC 6.1) は Tensor Core 非搭載のため FP32 のままにする。
            if major >= 8 and torch.cuda.is_bf16_supported():
                use_amp = True
                amp_dtype = torch.bfloat16
            elif major >= 7:
                use_amp = True
                amp_dtype = torch.float16
    use_scaler = use_amp and (amp_dtype == torch.float16)
    scaler = torch.amp.GradScaler("cuda", enabled=use_scaler)

    PureClickGeometryNet = build_model_class()
    model = PureClickGeometryNet(base_ch=args.base_ch).to(device)
    inherited_value_head = False

    if getattr(args, "init_from", None):
        init_path = Path(args.init_from)
        if not init_path.exists():
            raise SystemExit(f"--init-from のチェックポイントが見つかりません: {init_path}")
        init_ckpt = torch.load(init_path, map_location=device, weights_only=False)
        ckpt_base_ch = int(init_ckpt.get("base_ch", args.base_ch))
        if ckpt_base_ch != int(args.base_ch):
            raise SystemExit(
                f"--init-from の base_ch={ckpt_base_ch} と指定 --base-ch={args.base_ch} が一致しません。"
            )
        load_info = load_pure_click_checkpoint(model, init_ckpt, strict_policy=True)
        inherited_value_head = bool(load_info["has_value_head"])
        print(
            f"Initialized weights from {init_path} "
            f"(value_head_loaded={load_info['value_keys_loaded']}, "
            f"missing={len(load_info['missing_keys'])})"
        )

    if freeze_policy:
        for name, param in model.named_parameters():
            param.requires_grad = name.startswith("value_head.")

    total_params = sum(p.numel() for p in model.parameters())
    trainable_params = sum(p.numel() for p in model.parameters() if p.requires_grad)
    value_params = sum(p.numel() for p in model.value_head.parameters())
    amp_label = (f"amp={str(amp_dtype).replace('torch.', '')}" if use_amp else "amp=off(fp32)")
    print(
        f"Device: {device} ({amp_label}) | PureClickGeometryNet params: "
        f"total={total_params:,} (trainable={trainable_params:,}, value_head={value_params:,})"
    )

    train_ds = PureClickDataset(train_samples, apply_hints=not freeze_policy, apply_visual_aug=True)
    val_ds = PureClickDataset(val_samples, apply_hints=False, apply_visual_aug=False) if val_samples else None

    pin_mem = device.type == "cuda"
    train_loader = DataLoader(
        train_ds,
        batch_size=args.batch_size,
        shuffle=True,
        num_workers=args.num_workers,
        pin_memory=pin_mem,
        persistent_workers=args.num_workers > 0,
    )
    val_loader = (
        DataLoader(
            val_ds,
            batch_size=args.batch_size,
            shuffle=False,
            num_workers=args.num_workers,
            pin_memory=pin_mem,
            persistent_workers=args.num_workers > 0,
        )
        if val_ds is not None
        else None
    )

    opt_params = [p for p in model.parameters() if p.requires_grad]
    optimizer = torch.optim.AdamW(opt_params, lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, args.epochs))

    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    best_val_loss = math.inf
    best_val_hit = -1.0
    best_val_value_loss = math.inf
    best_from_no_hint_stage = False
    history: list[dict[str, Any]] = []
    start_epoch = 1
    grad_accum = max(1, int(args.grad_accum))

    if getattr(args, "resume", None):
        resume_path = Path(args.resume)
        if resume_path.exists():
            r_ckpt = torch.load(resume_path, map_location=device, weights_only=False)
            r_load = load_pure_click_checkpoint(model, r_ckpt, strict_policy=True)
            inherited_value_head = inherited_value_head or bool(r_load["has_value_head"])
            if "optimizer_state" in r_ckpt and not r_load["missing_keys"] and not freeze_policy:
                try:
                    optimizer.load_state_dict(r_ckpt["optimizer_state"])
                except ValueError:
                    print("Warning: optimizer_state shape mismatch on resume; starting fresh optimizer state.")
            elif r_load["missing_keys"]:
                print(
                    "Note: Resumed from legacy checkpoint without value_head; "
                    "value_head initialized fresh and optimizer state reset."
                )
            if "scheduler_state" in r_ckpt:
                scheduler.load_state_dict(r_ckpt["scheduler_state"])
            if use_scaler and r_ckpt.get("scaler_state") is not None:
                scaler.load_state_dict(r_ckpt["scaler_state"])
            best_val_loss = float(r_ckpt.get("best_val_loss", math.inf))
            best_val_hit = float(r_ckpt.get("best_val_hit", -1.0))
            best_val_value_loss = float(r_ckpt.get("best_val_value_loss", math.inf))
            best_from_no_hint_stage = bool(r_ckpt.get("best_from_no_hint_stage", False))
            start_epoch = int(r_ckpt.get("epoch", 0)) + 1
            hist_path = out_dir / "history.json"
            if hist_path.exists():
                history = json.loads(hist_path.read_text(encoding="utf-8"))
            print(
                f"Resumed from {resume_path} "
                f"(next epoch={start_epoch}, best_val_hit={best_val_hit:.4f}, "
                f"best_val_loss={best_val_loss:.5f}, best_val_value_loss={best_val_value_loss:.5f})"
            )

    train_value_head = bool(value_loss_weight > 0.0 or freeze_policy)

    def run_epoch(loader: DataLoader, is_train: bool) -> dict[str, float]:
        model.train(is_train)
        if freeze_policy:
            # 凍結されたバックボーン・デコーダは推論モード（Attention dropout 無効）を維持し、Value Head のみ学習モードにする
            model.eval()
            model.value_head.train(is_train)

        loss_sum = 0.0
        policy_loss_sum = 0.0
        value_loss_sum = 0.0
        value_mae_sum = 0.0
        value_pos_pred_sum = 0.0
        value_neg_pred_sum = 0.0
        value_neg_count = 0
        err_sum = 0.0
        hit_sum = 0.0
        hint_sum = 0.0
        n_total = 0
        n_policy = 0

        if is_train:
            optimizer.zero_grad(set_to_none=True)

        for step_i, batch in enumerate(loader):
            img_pair = batch["img_pair"].to(device, non_blocking=pin_mem)
            target_map = batch["target_map"].to(device, non_blocking=pin_mem)
            peak_x = batch["peak_x"].to(device, non_blocking=pin_mem)
            peak_y = batch["peak_y"].to(device, non_blocking=pin_mem)
            policy_mask = batch["train_policy"].to(device, non_blocking=pin_mem)
            value_targets = batch["value_target"].to(device, non_blocking=pin_mem)
            groups = batch["group"]
            hint_sum += float(batch["hint_applied"].sum().item())
            bs = img_pair.size(0)

            with torch.set_grad_enabled(is_train):
                with torch.amp.autocast("cuda", enabled=use_amp, dtype=amp_dtype):
                    if train_value_head:
                        logits, value_logits = model(img_pair, return_value=True)
                    else:
                        logits = model(img_pair)
                        value_logits = None

                # 空間 Cross-Entropy と Value BCE は数値安定性のため FP32 で計算する
                logits_f32 = logits.float()
                log_probs = F.log_softmax(logits_f32.flatten(1), dim=1)
                target_flat = target_map.flatten(1)
                per_sample_pol = -(target_flat * log_probs).sum(dim=1)
                pol_denom = policy_mask.sum()
                if float(pol_denom.item()) > 0.0:
                    policy_loss = (per_sample_pol * policy_mask).sum() / pol_denom
                else:
                    policy_loss = torch.zeros((), device=device, dtype=torch.float32)

                value_loss = torch.zeros((), device=device, dtype=torch.float32)
                batch_neg_cnt = 0
                batch_neg_pred_sum = 0.0
                if train_value_head and value_logits is not None:
                    val_logits_f32 = value_logits.float()
                    pos_bce_sum = F.binary_cross_entropy_with_logits(
                        val_logits_f32,
                        value_targets,
                        reduction="sum",
                    )
                    val_preds = torch.sigmoid(val_logits_f32)
                    value_mae_sum += float((val_preds - value_targets).abs().sum().item())
                    value_pos_pred_sum += float(val_preds.sum().item())

                    total_bce_sum = pos_bce_sum
                    total_val_cnt = bs

                    # 別定理グループの goal と組み合わせた不一致負例 (V=0) を追加し、goal 比較能力を学習させる
                    if value_neg_ratio > 0.0 and bs >= 2:
                        neg_i: list[int] = []
                        neg_j: list[int] = []
                        for i in range(bs):
                            if is_train and random.random() >= value_neg_ratio:
                                continue
                            start_shift = random.randint(1, bs - 1) if is_train else 1
                            found_j = -1
                            for offset in range(bs - 1):
                                cand_j = (i + start_shift + offset) % bs
                                if groups[cand_j] != groups[i]:
                                    found_j = cand_j
                                    break
                            if found_j >= 0:
                                neg_i.append(i)
                                neg_j.append(found_j)
                        if neg_i:
                            idx_i = torch.tensor(neg_i, device=device, dtype=torch.long)
                            idx_j = torch.tensor(neg_j, device=device, dtype=torch.long)
                            neg_pair = torch.cat([img_pair[idx_i, :3], img_pair[idx_j, 3:]], dim=1)
                            with torch.amp.autocast("cuda", enabled=use_amp, dtype=amp_dtype):
                                neg_val_logits = model.forward_value(neg_pair)
                            neg_val_logits_f32 = neg_val_logits.float()
                            neg_targets = torch.zeros_like(neg_val_logits_f32)
                            neg_bce_sum = F.binary_cross_entropy_with_logits(
                                neg_val_logits_f32,
                                neg_targets,
                                reduction="sum",
                            )
                            total_bce_sum = total_bce_sum + neg_bce_sum
                            batch_neg_cnt = len(neg_i)
                            total_val_cnt += batch_neg_cnt
                            neg_preds = torch.sigmoid(neg_val_logits_f32)
                            batch_neg_pred_sum = float(neg_preds.sum().item())
                            value_mae_sum += batch_neg_pred_sum

                    value_loss = total_bce_sum / max(1, total_val_cnt)

                if freeze_policy:
                    loss = value_loss
                elif train_value_head:
                    loss = policy_loss + value_loss_weight * value_loss
                else:
                    loss = policy_loss

                if is_train and loss.requires_grad:
                    scaled_loss = loss / grad_accum
                    if use_scaler:
                        scaler.scale(scaled_loss).backward()
                    else:
                        scaled_loss.backward()
                    if ((step_i + 1) % grad_accum == 0) or (step_i + 1 == len(loader)):
                        if use_scaler:
                            scaler.unscale_(optimizer)
                        torch.nn.utils.clip_grad_norm_(opt_params, 2.0)
                        if use_scaler:
                            scaler.step(optimizer)
                            scaler.update()
                        else:
                            optimizer.step()
                        optimizer.zero_grad(set_to_none=True)

            loss_sum += float(loss.item()) * bs
            policy_loss_sum += float(policy_loss.item()) * float(pol_denom.item())
            value_loss_sum += float(value_loss.item()) * bs
            value_neg_pred_sum += batch_neg_pred_sum
            value_neg_count += batch_neg_cnt
            n_total += bs
            n_policy += int(round(float(pol_denom.item())))

            if float(pol_denom.item()) > 0.0:
                pred_idx = logits_f32.flatten(1).argmax(dim=1)
                py = (pred_idx // hm_size).float().add(0.5) / hm_size
                px = (pred_idx % hm_size).float().add(0.5) / hm_size
                dist = torch.hypot(px - peak_x, py - peak_y)
                err_sum += float((dist * policy_mask).sum().item())

                # 予測ピーク位置がターゲットマップ上の高確率領域（最大値の25%以上）に命中したか
                pred_t = target_flat.gather(1, pred_idx.unsqueeze(1)).squeeze(1)
                max_t = target_flat.max(dim=1).values.clamp_min(1e-12)
                hits = (pred_t >= 0.25 * max_t).float() * policy_mask
                hit_sum += float(hits.sum().item())

        return {
            "loss": loss_sum / max(1, n_total),
            "policy_loss": policy_loss_sum / max(1, n_policy),
            "value_loss": value_loss_sum / max(1, n_total),
            "value_mae": value_mae_sum / max(1, n_total + value_neg_count),
            "value_pos_mean": value_pos_pred_sum / max(1, n_total),
            "value_neg_mean": (value_neg_pred_sum / value_neg_count) if value_neg_count > 0 else 0.0,
            "click_err": err_sum / max(1, n_policy),
            "hit_rate": hit_sum / max(1, n_policy),
            "hint_frac": hint_sum / max(1, n_total),
        }

    for epoch in range(start_epoch, args.epochs + 1):
        progress = (epoch - 1) / max(1, args.epochs - 1) if args.epochs > 1 else 1.0
        train_ds.set_progress(progress)
        size_scale, alpha, drop_prob = (
            (1.0, 0.0, 1.0) if (args.no_hints or freeze_policy) else compute_hint_curriculum(progress)
        )

        tr = run_epoch(train_loader, is_train=True)
        scheduler.step()

        row: dict[str, Any] = {
            "epoch": epoch,
            "progress": round(progress, 3),
            "hint_size": round(size_scale, 2),
            "hint_alpha": round(alpha, 3),
            "hint_drop": round(drop_prob, 2),
            "train_hint_frac": round(tr["hint_frac"], 3),
            "train_loss": round(tr["loss"], 5),
            "train_policy_loss": round(tr["policy_loss"], 5),
            "train_value_loss": round(tr["value_loss"], 5),
            "train_value_mae": round(tr["value_mae"], 4),
            "train_value_pos": round(tr["value_pos_mean"], 4),
            "train_value_neg": round(tr["value_neg_mean"], 4),
            "train_err": round(tr["click_err"], 4),
            "train_hit": round(tr["hit_rate"], 4),
        }
        val_part_tr = (
            f" val={tr['value_loss']:.4f}(mae={tr['value_mae']:.3f},p={tr['value_pos_mean']:.2f},n={tr['value_neg_mean']:.2f})"
            if train_value_head
            else ""
        )
        msg = (
            f"Epoch {epoch:03d}/{args.epochs:03d} "
            f"[hint s={size_scale:.1f} a={alpha:.2f} drop={drop_prob:.2f} actual={tr['hint_frac']:.2f}] | "
            f"train loss={tr['loss']:.4f} (pol={tr['policy_loss']:.4f}{val_part_tr}) "
            f"hit={tr['hit_rate']:.3f} err={tr['click_err']:.4f}"
        )

        if val_loader is not None:
            va = run_epoch(val_loader, is_train=False)
            row["val_loss"] = round(va["loss"], 5)
            row["val_policy_loss"] = round(va["policy_loss"], 5)
            row["val_value_loss"] = round(va["value_loss"], 5)
            row["val_value_mae"] = round(va["value_mae"], 4)
            row["val_value_pos"] = round(va["value_pos_mean"], 4)
            row["val_value_neg"] = round(va["value_neg_mean"], 4)
            row["val_err"] = round(va["click_err"], 4)
            row["val_hit"] = round(va["hit_rate"], 4)
            val_part_va = (
                f" val={va['value_loss']:.4f}(mae={va['value_mae']:.3f},p={va['value_pos_mean']:.2f},n={va['value_neg_mean']:.2f})"
                if train_value_head
                else ""
            )
            msg += (
                f" | val(no-hint) loss={va['loss']:.4f} (pol={va['policy_loss']:.4f}{val_part_va}) "
                f"hit={va['hit_rate']:.3f} err={va['click_err']:.4f}"
            )
            eval_loss = va["loss"]
            eval_hit = va["hit_rate"]
            eval_value_loss = va["value_loss"]
        else:
            eval_loss = tr["loss"]
            eval_hit = tr["hit_rate"]
            eval_value_loss = tr["value_loss"]

        # best.pt 選抜基準:
        # - --freeze-policy 時: 方策固定のため val_value_loss 最小で選抜
        # - 通常時: ヒント0%仕上げフェーズ（progress >= 0.65 または --no-hints）突入後は val_hit 最大（同率時は val_loss 最小）
        if freeze_policy:
            is_best = eval_value_loss < best_val_value_loss
            if is_best:
                best_val_value_loss = eval_value_loss
                best_val_loss = eval_loss
                best_val_hit = max(best_val_hit, eval_hit)
        else:
            in_no_hint_stage = bool(args.no_hints or progress >= 0.65)
            if in_no_hint_stage and not best_from_no_hint_stage:
                is_best = True
                best_from_no_hint_stage = True
                best_val_hit = eval_hit
                best_val_loss = eval_loss
                best_val_value_loss = eval_value_loss
            elif in_no_hint_stage:
                is_best = (eval_hit > best_val_hit + 1e-6) or (
                    abs(eval_hit - best_val_hit) <= 1e-6 and eval_loss < best_val_loss
                )
                if is_best:
                    best_val_hit = eval_hit
                    best_val_loss = eval_loss
                    best_val_value_loss = eval_value_loss
            else:
                is_best = eval_loss < best_val_loss
                if is_best:
                    best_val_loss = eval_loss
                    best_val_hit = max(best_val_hit, eval_hit)
                    best_val_value_loss = min(best_val_value_loss, eval_value_loss)

        if is_best:
            msg += " [BEST]"

        history.append(row)
        print(msg, flush=True)

        ckpt = {
            "arch": "PureClickGeometryNet",
            "has_value_head": bool(train_value_head or inherited_value_head),
            "value_gamma": value_gamma,
            "model_state": model.state_dict(),
            "optimizer_state": optimizer.state_dict(),
            "scheduler_state": scheduler.state_dict(),
            "scaler_state": scaler.state_dict() if use_scaler else None,
            "best_val_loss": best_val_loss,
            "best_val_hit": best_val_hit,
            "best_val_value_loss": best_val_value_loss,
            "best_from_no_hint_stage": best_from_no_hint_stage,
            "meta": meta,
            "img_size": img_size,
            "hm_size": hm_size,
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

    print(f"Training complete. Best checkpoint saved to: {out_dir / 'best.pt'}")


def main() -> None:
    """CLI引数を解析して PureClickGeometryNet の確認または学習を実行する。"""
    parser = argparse.ArgumentParser(description="Train PureClickGeometryNet with 3-axis hint curriculum")
    parser.add_argument("--dataset-dir", default="dataset_workspace", help="generate_dataset.py --ai-workspace の出力ディレクトリ")
    parser.add_argument(
        "--extra-dataset-dir",
        action="append",
        default=None,
        help="Phase 5B-3 追加蒸留データセット（例: dataset_distilled、複数指定可）",
    )
    parser.add_argument(
        "--extra-dataset-repeat",
        type=int,
        default=1,
        help="追加蒸留データセットの方策サンプルを学習エポック内で繰り返す倍率（既定: 1）",
    )
    parser.add_argument("--output-dir", default="checkpoints/pure_click", help="チェックポイント出力先")
    parser.add_argument("--img-size", type=int, default=512, help="入力画像サイズ（既定: 512、hm_size = img_size // 4）")
    parser.add_argument("--base-ch", type=int, default=32, help="ネットワーク基準チャネル数（既定: 32）")
    parser.add_argument("--epochs", type=int, default=40, help="エポック数（既定: 40）")
    parser.add_argument("--batch-size", type=int, default=8, help="バッチサイズ（既定: 8）")
    parser.add_argument("--grad-accum", type=int, default=2, help="勾配蓄積ステップ数（既定: 2）")
    parser.add_argument("--lr", type=float, default=3e-4, help="学習率（既定: 3e-4）")
    parser.add_argument("--val-ratio", type=float, default=0.15, help="検証用へ回す元定理の割合（既定: 0.15）")
    parser.add_argument("--num-workers", type=int, default=2, help="DataLoader ワーカー数（既定: 2）")
    parser.add_argument("--seed", type=int, default=42, help="乱数シード（既定: 42）")
    parser.add_argument(
        "--amp",
        choices=("auto", "bf16", "fp16", "off"),
        default="auto",
        help="混合精度学習モード（既定: auto=L4/A100でBF16, T4でFP16, Pascal/CPUでFP32）",
    )
    parser.add_argument("--init-from", default=None, help="既存チェックポイントから方策（および存在すれば価値ヘッド）の重みを引き継いで初期化する")
    parser.add_argument("--resume", default=None, help="途中再開するチェックポイント（last.pt 等）")
    parser.add_argument("--freeze-policy", action="store_true", help="方策バックボーン・デコーダを凍結し、Value Head のみ学習する（Phase 5B-2）")
    parser.add_argument("--no-hints", action="store_true", help="ヒントカリキュラムを使わず最初からヒントなしで学習する")
    parser.add_argument(
        "--visual-aug-prob",
        type=float,
        default=0.5,
        help="学習時の軽微な線幅・コントラスト・ノイズ摂動の適用確率（0で無効化、既定: 0.5）",
    )
    parser.add_argument(
        "--value-loss-weight",
        type=float,
        default=0.25,
        help="Phase 5B-2 Value Head 損失の重み（0で価値ヘッド学習を無効化、既定: 0.25）",
    )
    parser.add_argument(
        "--value-gamma",
        type=float,
        default=0.96,
        help="Phase 5B-2 成功軌跡の残り手数に対する価値割引率 γ（既定: 0.96）",
    )
    parser.add_argument(
        "--value-neg-ratio",
        type=float,
        default=0.25,
        help="Phase 5B-2 別定理 goal との不一致負例（V=0）をミニバッチへ追加する比率（0で無効化、既定: 0.25）",
    )
    parser.add_argument("--dry-run", action="store_true", help="PyTorchを使わずデータ件数・内訳・カリキュラムのみ確認する")
    args = parser.parse_args()

    if args.dry_run:
        extra_dirs = [Path(p) for p in (args.extra_dataset_dir or [])]
        train_s, val_s, meta = collect_and_split_datasets(
            base_dir=Path(args.dataset_dir),
            extra_dirs=extra_dirs,
            val_ratio=args.val_ratio,
            seed=args.seed,
            value_gamma=args.value_gamma,
            extra_repeat=max(1, int(args.extra_dataset_repeat)),
        )
        samples = train_s + val_s
        op_counts: dict[str, int] = {}
        mode_counts: dict[str, int] = {}
        val_targets: list[float] = []
        policy_cnt = 0
        for s in samples:
            op_counts[s["op_kind"]] = op_counts.get(s["op_kind"], 0) + 1
            mode_counts[s["mode"]] = mode_counts.get(s["mode"], 0) + 1
            val_targets.append(float(s.get("value_target", 1.0)))
            if s.get("train_policy", True):
                policy_cnt += 1
        sample_summary = summarize_workspace_samples(samples)
        val_mean = (sum(val_targets) / len(val_targets)) if val_targets else 0.0
        val_min = min(val_targets) if val_targets else 0.0
        val_max = max(val_targets) if val_targets else 0.0
        print(
            f"[dry-run] arch={meta['arch']} total={len(samples)} "
            f"(train={len(train_s)}, val={len(val_s)}, policy_samples={policy_cnt}, {sample_summary}), "
            f"visual_aug_prob={args.visual_aug_prob}, "
            f"value_w={args.value_loss_weight}, value_gamma={args.value_gamma}, "
            f"value_neg_ratio={args.value_neg_ratio}, "
            f"value_target(min={val_min:.3f}, mean={val_mean:.3f}, max={val_max:.3f}), "
            f"op_kinds={op_counts}, modes={mode_counts}"
        )
        for p in (0.0, 0.20, 0.35, 0.45, 0.55, 0.65, 0.85, 1.0):
            sz, al, dr = compute_hint_curriculum(p)
            print(f"  curriculum p={p:.2f} -> size={sz:.2f}x, alpha={al:.2f}, drop={dr:.2f}")
        return

    train(args)


if __name__ == "__main__":
    main()
