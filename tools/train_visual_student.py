"""
非言語・純粋視覚生徒AI（PureClickGeometryNet）の学習スクリプト（Phase 3）。

特徴:
    - LLM・テキスト・定理名・数式・shapeId・ツール番号入力を一切使用しない。
    - 入力は「現在統合画面 (curr, 3ch) + 目標画面 (goal, 3ch)」の 6ch @ 512x512（完全マルコフ状態）。
    - 出力は単一の 2D 空間クリックヒートマップ (128x128) のみ。
      （op_head / tool_head / enum_head / done はすべて廃止）
    - 正規化層には疎な白背景線画でも安定する GroupNorm を採用し、ボトルネックに
      2D 位置エンコーディング付き Multi-Head Self-Attention を配置して大域構造・左右2分割を捉える。
    - 損失関数は sakuzu が距離場から厳密計算したターゲットマップとの 2D 空間クロスエントロピー損失。
    - 学習中は設計書 6.4 節の 3 軸ヒントカリキュラム（サイズ拡大・不透明度減衰・確率的ドロップアウト）を
      動的に適用し、検証（val）は常にヒントなしで評価して真の汎化性能で best.pt を選抜する。

使い方:
    1. データ生成（npm run dev 起動中）:
         python tools/generate_dataset.py --input public/drawings --output dataset_workspace --ai-workspace
    2. 学習:
         python tools/train_visual_student.py \
             --dataset-dir dataset_workspace \
             --output-dir checkpoints/pure_click_v1 \
             --epochs 40 --batch-size 8 --grad-accum 2
    3. PyTorch なしでのデータ・カリキュラム確認:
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


def base_theorem_group(theorem_dir: Path, dataset_root: Path) -> str:
    """拡張サフィックス（__aug01 等）を除いた元定理グループキーを返す。"""
    rel = theorem_dir.relative_to(dataset_root).as_posix()
    return re.sub(r"__aug\d+$", "", rel)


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


def apply_visual_perturbation_pil(img_rgb: Any, rng: random.Random) -> Any:
    """
    座標位置や色相（青=仮定 / 赤=主張 / 等角等長色分け）を一切変えずに、
    線幅（軽微な膨張/軟化）とコントラスト・明度のみをランダム摂動する（5A-3 視覚拡張）。
    """
    from PIL import Image, ImageEnhance, ImageFilter

    out = img_rgb
    # 1. 軽微な線幅・アンチエイリアス変動（白背景上の暗い線画を太らせたりわずかに軟化）
    stroke_roll = rng.random()
    if stroke_roll < 0.30:
        thick = out.filter(ImageFilter.MinFilter(3))
        out = Image.blend(out, thick, rng.uniform(0.15, 0.45))
    elif stroke_roll < 0.45:
        soft = out.filter(ImageFilter.GaussianBlur(radius=rng.uniform(0.35, 0.65)))
        out = Image.blend(out, soft, rng.uniform(0.25, 0.55))

    # 2. 軽微なコントラスト・明度変動（色相は不変）
    if rng.random() < 0.70:
        out = ImageEnhance.Contrast(out).enhance(rng.uniform(0.85, 1.15))
    if rng.random() < 0.60:
        out = ImageEnhance.Brightness(out).enhance(rng.uniform(0.94, 1.06))
    return out


def collect_workspace_samples(dataset_root: Path) -> tuple[list[dict[str, Any]], dict[str, Any]]:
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
        group_key = base_theorem_group(tdir, dataset_root)
        rel_parts = tdir.relative_to(dataset_root).parts
        source_group = rel_parts[0] if rel_parts else dataset_root.name

        for item in payload.get("samples", []):
            curr_path = tdir / item["curr_image"]
            goal_path = tdir / item["goal_image"]
            map_path = tdir / item["target_map"]
            targets = item.get("targets", [])
            if not (curr_path.exists() and goal_path.exists() and map_path.exists() and targets):
                continue
            rows.append({
                "group": group_key,
                "source_group": source_group,
                "curr_image": str(curr_path),
                "goal_image": str(goal_path),
                "target_map": str(map_path),
                "targets": targets,
                "op_kind": str(item.get("op_kind", "click")),
                "mode": str(item.get("mode", "normal")),
                "peak_x": float(item.get("peak_x", 0.5)),
                "peak_y": float(item.get("peak_y", 0.5)),
                "frame_size": frame_size,
                "grid_size": grid_size,
            })

    meta = {
        "arch": "PureClickGeometryNet",
        "frame_size": frame_size,
        "source_grid_size": grid_size,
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
        単一の 2D 空間クリックヒートマップ (H/4 x W/4) を出力する完全マルコフ純粋視覚ネットワーク。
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

        def forward(self, img_pair: torch.Tensor) -> torch.Tensor:
            e1 = self.enc1(img_pair)            # 512
            e2 = self.enc2(self.pool(e1))       # 256
            e3 = self.enc3(self.pool(e2))       # 128
            e4 = self.enc4(self.pool(e3))       # 64
            e5 = self.enc5(self.pool(e4))       # 32
            b = self.bottleneck_conv(self.pool(e5))  # 16
            b = self.attn2(self.attn1(b))

            d5 = self.dec5(torch.cat([self.up5(b), e5], dim=1))   # 32
            d4 = self.dec4(torch.cat([self.up4(d5), e4], dim=1))  # 64
            d3 = self.dec3(torch.cat([self.up3(d4), e3], dim=1))  # 128
            return self.heatmap_head(d3).squeeze(1)               # (B, 128, 128)

    return PureClickGeometryNet


def train(args: argparse.Namespace) -> None:
    """PureClickGeometryNet を 3 軸ヒントカリキュラム＋距離場ターゲット損失で学習する。"""
    import torch
    import torch.nn.functional as F
    from PIL import Image
    from torch.utils.data import DataLoader, Dataset

    samples, meta = collect_workspace_samples(Path(args.dataset_dir))
    if not samples:
        raise SystemExit(
            f"学習可能な workspace_samples.json が見つかりません: {args.dataset_dir}\n"
            "先に `python tools/generate_dataset.py --ai-workspace` でデータセットを生成してください。"
        )

    visual_aug_prob = float(getattr(args, "visual_aug_prob", 0.5))
    if visual_aug_prob < 0.0 or visual_aug_prob > 1.0:
        raise SystemExit("--visual-aug-prob は 0.0〜1.0 の範囲で指定してください。")

    train_samples, val_samples = split_by_group(samples, args.val_ratio, args.seed)
    img_size = int(args.img_size)
    hm_size = img_size // 4
    sample_summary = summarize_workspace_samples(samples)
    print(
        f"PureClick dataset ready: total={len(samples)} (train={len(train_samples)}, val={len(val_samples)}, "
        f"{sample_summary}), visual_aug_prob={visual_aug_prob:.2f}, img_size={img_size}, hm_size={hm_size}"
    )

    class PureClickDataset(Dataset):
        """[curr, goal] 6ch テンソルと距離場ターゲットマップを返すデータセット（動的ヒント重畳・視覚摂動対応）。"""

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
            if self.apply_hints and not args.no_hints:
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
            if do_visual_aug:
                curr_img = apply_visual_perturbation_pil(curr_img, random)
                goal_img = apply_visual_perturbation_pil(goal_img, random)

            img_pair = torch.cat([self._pil_to_tensor(curr_img), self._pil_to_tensor(goal_img)], dim=0)
            if do_visual_aug and random.random() < 0.60:
                noise_std = random.uniform(0.005, 0.020)
                img_pair = (img_pair + torch.randn_like(img_pair) * noise_std).clamp(0.0, 1.0)

            src_grid = int(r["grid_size"])
            raw_vals = load_target_map_f16z(Path(r["target_map"]), src_grid)
            tmap = torch.tensor(raw_vals, dtype=torch.float32).view(1, 1, src_grid, src_grid)
            if src_grid != hm_size:
                tmap = F.interpolate(tmap, size=(hm_size, hm_size), mode="bilinear", align_corners=False)
            tmap = tmap.squeeze(0).squeeze(0).clamp_min(0.0)
            s = tmap.sum()
            if s > 0:
                tmap = tmap / s

            return {
                "img_pair": img_pair,
                "target_map": tmap,
                "peak_x": torch.tensor(float(r["peak_x"]), dtype=torch.float32),
                "peak_y": torch.tensor(float(r["peak_y"]), dtype=torch.float32),
                "hint_applied": torch.tensor(1.0 if hint_applied else 0.0, dtype=torch.float32),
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
    total_params = sum(p.numel() for p in model.parameters())
    amp_label = (f"amp={str(amp_dtype).replace('torch.', '')}" if use_amp else "amp=off(fp32)")
    print(f"Device: {device} ({amp_label}) | PureClickGeometryNet params: {total_params:,}")

    train_ds = PureClickDataset(train_samples, apply_hints=True, apply_visual_aug=True)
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

    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, args.epochs))

    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    best_val_loss = math.inf
    best_val_hit = -1.0
    best_from_no_hint_stage = False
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
            if use_scaler and "scaler_state" in r_ckpt:
                scaler.load_state_dict(r_ckpt["scaler_state"])
            best_val_loss = float(r_ckpt.get("best_val_loss", math.inf))
            best_val_hit = float(r_ckpt.get("best_val_hit", -1.0))
            best_from_no_hint_stage = bool(r_ckpt.get("best_from_no_hint_stage", False))
            start_epoch = int(r_ckpt.get("epoch", 0)) + 1
            hist_path = out_dir / "history.json"
            if hist_path.exists():
                history = json.loads(hist_path.read_text(encoding="utf-8"))
            print(
                f"Resumed from {resume_path} "
                f"(next epoch={start_epoch}, best_val_hit={best_val_hit:.4f}, best_val_loss={best_val_loss:.5f})"
            )

    def run_epoch(loader: DataLoader, is_train: bool) -> dict[str, float]:
        model.train(is_train)
        loss_sum = 0.0
        err_sum = 0.0
        hit_sum = 0.0
        hint_sum = 0.0
        n_total = 0

        if is_train:
            optimizer.zero_grad(set_to_none=True)

        for step_i, batch in enumerate(loader):
            img_pair = batch["img_pair"].to(device, non_blocking=pin_mem)
            target_map = batch["target_map"].to(device, non_blocking=pin_mem)
            peak_x = batch["peak_x"].to(device, non_blocking=pin_mem)
            peak_y = batch["peak_y"].to(device, non_blocking=pin_mem)
            hint_sum += float(batch["hint_applied"].sum().item())

            with torch.set_grad_enabled(is_train):
                with torch.amp.autocast("cuda", enabled=use_amp, dtype=amp_dtype):
                    logits = model(img_pair)  # (B, hm_size, hm_size)
                # 空間 Cross-Entropy は数値安定性のため FP32 で計算する
                logits_f32 = logits.float()
                log_probs = F.log_softmax(logits_f32.flatten(1), dim=1)
                target_flat = target_map.flatten(1)
                loss = -(target_flat * log_probs).sum(dim=1).mean()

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

            bs = img_pair.size(0)
            loss_sum += float(loss.item()) * bs
            n_total += bs

            pred_idx = logits_f32.flatten(1).argmax(dim=1)
            py = (pred_idx // hm_size).float().add(0.5) / hm_size
            px = (pred_idx % hm_size).float().add(0.5) / hm_size
            dist = torch.hypot(px - peak_x, py - peak_y)
            err_sum += float(dist.sum().item())

            # 予測ピーク位置がターゲットマップ上の高確率領域（最大値の25%以上）に命中したか
            pred_t = target_flat.gather(1, pred_idx.unsqueeze(1)).squeeze(1)
            max_t = target_flat.max(dim=1).values.clamp_min(1e-12)
            hits = (pred_t >= 0.25 * max_t).float()
            hit_sum += float(hits.sum().item())

        return {
            "loss": loss_sum / max(1, n_total),
            "click_err": err_sum / max(1, n_total),
            "hit_rate": hit_sum / max(1, n_total),
            "hint_frac": hint_sum / max(1, n_total),
        }

    for epoch in range(start_epoch, args.epochs + 1):
        progress = (epoch - 1) / max(1, args.epochs - 1) if args.epochs > 1 else 1.0
        train_ds.set_progress(progress)
        size_scale, alpha, drop_prob = (
            (1.0, 0.0, 1.0) if args.no_hints else compute_hint_curriculum(progress)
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
            "train_err": round(tr["click_err"], 4),
            "train_hit": round(tr["hit_rate"], 4),
        }
        msg = (
            f"Epoch {epoch:03d}/{args.epochs:03d} "
            f"[hint s={size_scale:.1f} a={alpha:.2f} drop={drop_prob:.2f} actual={tr['hint_frac']:.2f}] | "
            f"train loss={tr['loss']:.4f} hit={tr['hit_rate']:.3f} err={tr['click_err']:.4f}"
        )

        if val_loader is not None:
            va = run_epoch(val_loader, is_train=False)
            row["val_loss"] = round(va["loss"], 5)
            row["val_err"] = round(va["click_err"], 4)
            row["val_hit"] = round(va["hit_rate"], 4)
            msg += f" | val(no-hint) loss={va['loss']:.4f} hit={va['hit_rate']:.3f} err={va['click_err']:.4f}"
            eval_loss = va["loss"]
            eval_hit = va["hit_rate"]
        else:
            eval_loss = tr["loss"]
            eval_hit = tr["hit_rate"]

        # ヒント0%仕上げフェーズ（progress >= 0.65 または --no-hints）に入ったら、
        # 実戦精度に直結する val_hit 最大（同率時は val_loss 最小）で best.pt を優先選抜する。
        in_no_hint_stage = bool(args.no_hints or progress >= 0.65)
        if in_no_hint_stage and not best_from_no_hint_stage:
            is_best = True
            best_from_no_hint_stage = True
            best_val_hit = eval_hit
            best_val_loss = eval_loss
        elif in_no_hint_stage:
            is_best = (eval_hit > best_val_hit + 1e-6) or (
                abs(eval_hit - best_val_hit) <= 1e-6 and eval_loss < best_val_loss
            )
            if is_best:
                best_val_hit = eval_hit
                best_val_loss = eval_loss
        else:
            is_best = eval_loss < best_val_loss
            if is_best:
                best_val_loss = eval_loss
                best_val_hit = max(best_val_hit, eval_hit)

        if is_best:
            msg += " [BEST]"

        history.append(row)
        print(msg, flush=True)

        ckpt = {
            "arch": "PureClickGeometryNet",
            "model_state": model.state_dict(),
            "optimizer_state": optimizer.state_dict(),
            "scheduler_state": scheduler.state_dict(),
            "scaler_state": scaler.state_dict() if use_scaler else None,
            "best_val_loss": best_val_loss,
            "best_val_hit": best_val_hit,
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
    parser.add_argument("--resume", default=None, help="途中再開するチェックポイント（last.pt 等）")
    parser.add_argument("--no-hints", action="store_true", help="ヒントカリキュラムを使わず最初からヒントなしで学習する")
    parser.add_argument(
        "--visual-aug-prob",
        type=float,
        default=0.5,
        help="学習時の軽微な線幅・コントラスト・ノイズ摂動の適用確率（0で無効化、既定: 0.5）",
    )
    parser.add_argument("--dry-run", action="store_true", help="PyTorchを使わずデータ件数・内訳・カリキュラムのみ確認する")
    args = parser.parse_args()

    if args.dry_run:
        samples, meta = collect_workspace_samples(Path(args.dataset_dir))
        train_s, val_s = split_by_group(samples, args.val_ratio, args.seed)
        op_counts: dict[str, int] = {}
        mode_counts: dict[str, int] = {}
        for s in samples:
            op_counts[s["op_kind"]] = op_counts.get(s["op_kind"], 0) + 1
            mode_counts[s["mode"]] = mode_counts.get(s["mode"], 0) + 1
        sample_summary = summarize_workspace_samples(samples)
        print(
            f"[dry-run] arch={meta['arch']} total={len(samples)} "
            f"(train={len(train_s)}, val={len(val_s)}, {sample_summary}), "
            f"visual_aug_prob={args.visual_aug_prob}, "
            f"op_kinds={op_counts}, modes={mode_counts}"
        )
        for p in (0.0, 0.20, 0.35, 0.45, 0.55, 0.65, 0.85, 1.0):
            sz, al, dr = compute_hint_curriculum(p)
            print(f"  curriculum p={p:.2f} -> size={sz:.2f}x, alpha={al:.2f}, drop={dr:.2f}")
        return

    train(args)


if __name__ == "__main__":
    main()
