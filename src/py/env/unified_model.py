#!/usr/bin/env python3
"""共有バックボーン 3 ヘッド統合モデル UnifiedAlphaZeroNet（Policy + Theorem OBB + Value）。

Phase R4-1:
    - 入力: [curr(3ch), goal(3ch)] 6ch @ 512x512
    - 共有エンコーダ: GroupNorm ResConvBlock ピラミッド (512->256->128->64->32->16)
      + 2D 正弦波位置エンコーディング付き Multi-Head Self-Attention (16x16)
    - Head 1 (Click Policy): FPN デコーダ 128x128 空間ロジット
    - Head 2 (Theorem/Axiom OBB): 64x64 (cls_logits, wh_pred, off_pred, angle_pred, flip_logits)
    - Head 3 (Value): GAP -> MLP -> スカラー value_logit (sigmoid で V(s) ∈ [0, 1])
    - 旧 PureClickGeometryNet / TheoremDetectorNet チェックポイントからの部分転移ロードに対応。
"""

from __future__ import annotations

import math
from typing import Any


def build_unified_model_class() -> Any:
    """UnifiedAlphaZeroNet クラスを定義して返す（torch 遅延インポート）。"""
    import torch
    import torch.nn as nn
    import torch.nn.functional as F

    def gn(channels: int) -> nn.GroupNorm:
        """チャネル数を割り切る最大8以下のグループ数でGroupNormを生成する。"""
        groups = 8
        while groups > 1 and channels % groups != 0:
            groups //= 2
        return nn.GroupNorm(groups, channels)

    class ResConvBlock(nn.Module):
        """Conv2d + GroupNorm + SiLU の 2 層残差ブロック。"""

        def __init__(self, in_ch: int, out_ch: int) -> None:
            """入出力チャネル数を指定して残差畳み込みブロックを初期化する。"""
            super().__init__()
            self.conv1 = nn.Conv2d(in_ch, out_ch, 3, padding=1, bias=False)
            self.gn1 = gn(out_ch)
            self.conv2 = nn.Conv2d(out_ch, out_ch, 3, padding=1, bias=False)
            self.gn2 = gn(out_ch)
            self.act = nn.SiLU(inplace=True)
            self.skip = nn.Conv2d(in_ch, out_ch, 1, bias=False) if in_ch != out_ch else nn.Identity()

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            """残差接続付きの2層畳み込みを順伝播する。"""
            h = self.act(self.gn1(self.conv1(x)))
            h = self.gn2(self.conv2(h))
            return self.act(h + self.skip(x))

    class SpatialAttentionBlock(nn.Module):
        """2D 正弦波位置エンコーディング付き Multi-Head Self-Attention ブロック。"""

        def __init__(self, dim: int, num_heads: int = 8) -> None:
            """埋め込み次元とヘッド数を指定して空間アテンションブロックを初期化する。"""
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
            """高さh・幅wの2次元正弦波位置エンコーディングテンソルを生成する。"""
            half = dim // 2
            quarter = half // 2
            omega = torch.exp(
                torch.arange(quarter, device=device, dtype=torch.float32)
                * (-math.log(10000.0) / max(1, quarter))
            )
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
            """2D特徴マップへ自己注意とFFNを適用して返す。"""
            b, c, h, w = x.shape
            tokens = x.flatten(2).transpose(1, 2)
            pos = self._build_2d_sincos_pos(h, w, c, x.device)
            qkv = self.norm1(tokens + pos)
            attn_out, _ = self.attn(qkv, qkv, qkv, need_weights=False)
            tokens = tokens + attn_out
            tokens = tokens + self.ffn(self.norm2(tokens))
            return tokens.transpose(1, 2).reshape(b, c, h, w)

    class UnifiedAlphaZeroNet(nn.Module):
        """1 回の順伝播で Click Policy / Theorem OBB / Value を同時推論する統合モデル。"""

        def __init__(self, num_theorem_classes: int = 0, base_ch: int = 32) -> None:
            """定理クラス数と基本チャネル数を指定して3ヘッド統合ネットワークを初期化する。"""
            super().__init__()
            self.num_theorem_classes = int(num_theorem_classes)
            self.base_ch = int(base_ch)
            c = self.base_ch

            # 共有ビジュアルエンコーダ（512 -> 256 -> 128 -> 64 -> 32 -> 16）
            self.pool = nn.MaxPool2d(2)
            self.enc1 = ResConvBlock(6, c)          # 512
            self.enc2 = ResConvBlock(c, c * 2)      # 256
            self.enc3 = ResConvBlock(c * 2, c * 4)  # 128
            self.enc4 = ResConvBlock(c * 4, c * 6)  # 64
            self.enc5 = ResConvBlock(c * 6, c * 8)  # 32
            self.bottleneck = ResConvBlock(c * 8, c * 8)  # 16
            self.attn1 = SpatialAttentionBlock(c * 8, num_heads=8)
            self.attn2 = SpatialAttentionBlock(c * 8, num_heads=8)

            # 共有 FPN デコーダ（16 -> 32 -> 64 -> 128）
            self.up5 = nn.ConvTranspose2d(c * 8, c * 8, 2, stride=2)
            self.dec5 = ResConvBlock(c * 16, c * 6)  # 32
            self.up4 = nn.ConvTranspose2d(c * 6, c * 6, 2, stride=2)
            self.dec4 = ResConvBlock(c * 12, c * 4)  # 64
            self.up3 = nn.ConvTranspose2d(c * 4, c * 4, 2, stride=2)
            self.dec3 = ResConvBlock(c * 8, c * 2)   # 128

            # Head 1: Click Policy (128x128 空間ロジット)
            self.policy_head = nn.Sequential(
                nn.Conv2d(c * 2, c, 3, padding=1, bias=False),
                gn(c),
                nn.SiLU(inplace=True),
                nn.Conv2d(c, 1, 1),
            )

            # Head 2: Theorem/Axiom OBB Detector (64x64)
            def make_det_head(out_ch: int) -> nn.Sequential:
                """64x64特徴マップから指定チャネル数のOBB検出出力を作る畳み込みヘッドを生成する。"""
                return nn.Sequential(
                    nn.Conv2d(c * 4, c * 2, 3, padding=1, bias=False),
                    gn(c * 2),
                    nn.SiLU(inplace=True),
                    nn.Conv2d(c * 2, out_ch, 1),
                )

            if self.num_theorem_classes > 0:
                self.cls_head = make_det_head(self.num_theorem_classes)
                # CenterNet 標準の事前確率バイアス初期化（初期 sigmoid ≈ 0.1）で負例過多による潰れを防ぐ
                nn.init.constant_(self.cls_head[-1].bias, -2.19)
                self.wh_head = make_det_head(2)
                self.off_head = make_det_head(2)
                self.angle_head = make_det_head(2)
                self.flip_head = make_det_head(4)
            else:
                self.cls_head = None
                self.wh_head = None
                self.off_head = None
                self.angle_head = None
                self.flip_head = None

            # Head 3: Value (GAP -> MLP -> スカラーロジット)
            self.value_head = nn.Sequential(
                nn.Linear(c * 8, c * 4),
                nn.SiLU(inplace=True),
                nn.Linear(c * 4, 1),
            )

        def encode_shared(
            self,
            img_pair: torch.Tensor,
        ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
            """共有エンコーダ＋FPN デコーダを実行し (b16, d4_64, d3_128, e3) を返す。"""
            e1 = self.enc1(img_pair)
            e2 = self.enc2(self.pool(e1))
            e3 = self.enc3(self.pool(e2))
            e4 = self.enc4(self.pool(e3))
            e5 = self.enc5(self.pool(e4))
            b = self.attn2(self.attn1(self.bottleneck(self.pool(e5))))

            d5 = self.dec5(torch.cat([self.up5(b), e5], dim=1))
            d4 = self.dec4(torch.cat([self.up4(d5), e4], dim=1))
            d3 = self.dec3(torch.cat([self.up3(d4), e3], dim=1))
            return b, d4, d3, e3

        def forward(
            self,
            img_pair: torch.Tensor,
            *,
            compute_theorem: bool = True,
        ) -> dict[str, Any]:
            """3 ヘッド統合順伝播。"""
            b, d4, d3, _ = self.encode_shared(img_pair)
            policy_logits = self.policy_head(d3).squeeze(1)  # (B, 128, 128)
            value_logit = self.value_head(b.mean(dim=(2, 3))).squeeze(-1)  # (B,)

            theorem_preds: dict[str, torch.Tensor] | None = None
            if compute_theorem and self.cls_head is not None:
                cls_logits = self.cls_head(d4)
                wh_pred = torch.sigmoid(self.wh_head(d4))
                off_pred = torch.tanh(self.off_head(d4)) * 0.5
                angle_pred = F.normalize(self.angle_head(d4), dim=1, eps=1e-6)
                flip_logits = self.flip_head(d4)
                theorem_preds = {
                    "cls_logits": cls_logits,
                    "wh_pred": wh_pred,
                    "off_pred": off_pred,
                    "angle_pred": angle_pred,
                    "flip_logits": flip_logits,
                }

            return {
                "policy_logits": policy_logits,
                "value_logit": value_logit,
                "theorem_preds": theorem_preds,
            }

    return UnifiedAlphaZeroNet


def load_unified_checkpoint(
    model: Any,
    ckpt: dict[str, Any],
    *,
    strict: bool = False,
) -> dict[str, Any]:
    """UnifiedAlphaZeroNet または旧 PureClickGeometryNet チェックポイントから重みをロード・転移する。"""
    raw_state = ckpt.get("model_state", ckpt)
    model_state = model.state_dict()
    loaded = 0
    skipped: list[str] = []

    if strict:
        model.load_state_dict(raw_state, strict=True)
        return {"loaded_keys": len(model_state), "total_keys": len(model_state), "skipped": []}

    compat: dict[str, Any] = {}
    for k, v in raw_state.items():
        # 旧 PureClickGeometryNet の head.* -> policy_head.* へ自動マッピング
        mapped_k = k.replace("head.", "policy_head.", 1) if k.startswith("head.") and k not in model_state else k
        if mapped_k in model_state and tuple(model_state[mapped_k].shape) == tuple(v.shape):
            compat[mapped_k] = v
            loaded += 1
        else:
            skipped.append(k)

    model.load_state_dict(compat, strict=False)
    return {
        "loaded_keys": loaded,
        "total_keys": len(model_state),
        "skipped": skipped,
    }
