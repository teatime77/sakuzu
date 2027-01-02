#!/usr/bin/env python3
"""UnifiedAlphaZeroNet 向け単一マルチタスクトレーナー（Policy + Value + Theorem OBB + KL-GRPO）。

Phase R4-3 + 高速化:
    - 旧世代の個別学習スクリプトを 1 本へ統合し、`src/py/env/dataset_utils.py` のみへ依存する。
    - Policy+Value・合成/実フィードバック Theorem OBB・検証ローダーをすべて
      マルチワーカー `DataLoader(num_workers, pin_memory, persistent_workers)` で
      非同期先読みし、L4/A100 GPU での CPU 律速を解消する。
    - `--export-templates` で Node Skia による全公理・定理テンプレート出力も単一コマンドで実行できる。

使い方:
    # テンプレート出力（既定: public/drawings -> work/theorem_templates）
    python3 src/py/train/train_alphazero.py --export-templates

    # マルチタスク学習（既定: work/dataset_workspace + work/theorem_templates -> work/checkpoints/unified）
    python3 src/py/train/train_alphazero.py --epochs 60 --batch-size 12 --num-workers 4

コマンドラインオプション:
    --export-templates           Node Skia 経由で全公理・定理テンプレート PNG を出力して終了する
    --template-size <N>          テンプレート画像の 1 辺ピクセル数（既定: 256）
    --dataset-dir <dir>          基本ワークスペースデータセットディレクトリ（既定: work/dataset_workspace）
    --extra-dataset-dir <dir>    追加蒸留データセット（複数指定可）
    --extra-repeat <N>           追加蒸留 Policy サンプルの反復倍率（既定: 1）
    --template-dir <dir>         公理・定理テンプレートディレクトリ（既定: work/theorem_templates）
    --theorem-feedback-dir <dir> distill_trajectories.py --export-theorem-feedback 出力先（複数指定可）
    --rollout-dir <dir>          KL-GRPO 学習用ロールアウトディレクトリ（複数指定可）
    --drawings-root <dir>        公理・定理クラス一覧の既定ルート（既定: public/drawings）
    --init-from <ckpt>           転移初期化チェックポイント（形状一致テンソルのみロード）
    --ref-checkpoint <ckpt>      KL-GRPO 用の凍結参照モデル（省略時は --init-from）
    --output-dir <dir>           チェックポイント・学習履歴出力先（既定: work/checkpoints/unified）
    --img-size <N>               入力画像サイズ（既定: 512）
    --hm-size <N>                Click Policy ヒートマップ解像度（既定: 128）
    --base-ch <N>                モデル基本チャネル数（既定: 32）
    --epochs <N>                 学習エポック数（既定: 10）
    --batch-size <N>             バッチサイズ（既定: 16）
    --num-workers <N>            DataLoader 並列ワーカー数（既定: -1 = CUDA 時 4 / CPU 時 0）
    --lr <float>                 AdamW 学習率（既定: 2e-4）
    --value-weight <float>       Value 損失重み（既定: 0.5）
    --theorem-weight <float>     Theorem OBB 損失重み（既定: 0.5）
    --theorem-mix-ratio <p>      1 ステップあたり定理 OBB バッチを混合する確率（既定: 0.35）
    --theorem-steps-per-epoch <N> dataset-dir 未指定時の 1 エポックあたり OBB ステップ数（既定: 50）
    --hint-strength <h>          学習時の動的フラット黄色ヒント適用強度 h ∈ [0, 1]（既定: 0.0）
    --val-ratio <float>          元定理グループ単位の検証データ割合（既定: 0.15）
    --value-gamma <float>        成功エピソード Value ターゲット割引率 γ（既定: 0.96）
    --kl-beta <float>            KL-GRPO の KL 正則化係数（既定: 0.04）
    --clip-eps <float>           KL-GRPO の方策比クリッピング幅（既定: 0.2）
    --seed <int>                 乱数シード（既定: 42）
    --log-interval-sec <sec>     エポック途中の進捗ログ出力間隔（秒、既定: 60.0。0 で無効）
    --dry-run                    データ件数・クラス数のみ確認して終了する

出力ファイルフォーマット:
    1. テンプレート出力時（--export-templates -> <template_dir>/）:
       - th_XXX_hyp.png / th_XXX_goal.png : 各公理・定理の仮定 / 目標 PNG（256x256 等）
       - catalog.json :
         {
           "drawings_dir": "public/drawings",
           "template_size": 256,
           "theorems": [
             {
               "id": 0,
               "theorem_file": "00_axioms/...",
               "hyp_image": "th_000_hyp.png",
               "goal_image": "th_000_goal.png",
               "size": 256,
               "box_width_norm": 0.72,
               "box_height_norm": 0.65
             }
           ]
         }
    2. チェックポイント（<output_dir>/best.pt および last.pt、PyTorch dict）:
       {
         "arch": "UnifiedAlphaZeroNet",
         "img_size": 512,
         "hm_size": 128,
         "base_ch": 32,
         "theorem_files": ["00_axioms/...", ...],
         "has_value_head": true,
         "epoch": 42,
         "val_loss": 0.312,
         "val_brier": 0.041,
         "model_state": { ... }
       }
    3. 学習サマリー（<output_dir>/train_summary.json）:
       {
         "arch": "UnifiedAlphaZeroNet",
         "best_val_loss": 0.312,
         "theorem_classes": 46,
         "history": [
           {
             "epoch": 1,
             "train_policy_loss": 2.41,
             "train_value_loss": 0.52,
             "train_theorem_loss": 1.85,
             "train_grpo_loss": 0.0,
             "val_loss": 2.18,
             "val_brier": 0.19,
             "elapsed_sec": 18.4
           }
         ]
       }

サマリー出力の意味:
    1. 学習完了時:
       例: [OK] train_alphazero summary: epochs=60, best_val_loss=0.3120, theorem_classes=46 -> work/checkpoints/unified/train_summary.json
       - [OK] / [FAIL]    : 有限な検証損失で全エポック完了し best.pt / train_summary.json を保存できたら [OK]
       - epochs           : 完了した総エポック数
       - best_val_loss    : ヒントなし検証セットで達成した最小合成損失（Policy + Value）
       - theorem_classes  : Theorem OBB Head に登録された公理・定理クラス数
    2. --dry-run 時:
       例: [OK] train_alphazero summary (dry-run): policy_train=..., policy_val=..., theorem_classes=46, templates=46, grpo_steps=0
    3. --export-templates 時:
       例: [OK] export_theorem_templates summary: exported=46/46 -> work/theorem_templates/catalog.json
       - exported         : 書き出しに成功した公理・定理テンプレート数 / 対象件数
"""

from __future__ import annotations

import argparse
import contextlib
import json
import math
from pathlib import Path
import random
import sys
import time
from typing import Any

ROOT_DIR = Path(__file__).resolve().parents[3]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from src.py.env.dataset_utils import (
    base_theorem_group,
    canonicalize_o2_transform,
    collect_and_split_datasets,
    export_theorem_templates,
    flip_flags_to_class,
    load_rollout_samples,
    load_target_map_f16z,
    normalize_theorem_group,
    render_uniform_hints_pil,
    synthesize_detection_sample,
    white_to_transparent_rgba,
)
from src.py.env.theorem_dag import normalize_rel_path
from src.py.env.unified_model import build_unified_model_class, load_unified_checkpoint


# ---------------------------------------------------------------------------
# 共通テンソル変換 & 損失関数
# ---------------------------------------------------------------------------


def pil_to_tensor(img: Any, size: int) -> Any:
    """PIL RGB 画像を (3, size, size) float32 [0, 1] テンソルへ変換する。"""
    import torch
    from PIL import Image

    if img.size != (size, size):
        img = img.resize((size, size), Image.BILINEAR)
    raw = torch.frombuffer(bytearray(img.tobytes()), dtype=torch.uint8)
    return raw.view(size, size, 3).permute(2, 0, 1).float() / 255.0


def build_single_theorem_targets(
    anns: list[dict[str, Any]],
    num_classes: int,
    grid_size: int = 64,
) -> tuple[Any, Any, Any, Any, Any, Any]:
    """1 サンプル分の OBB アノテーションから 64x64 CenterNet ガウス＋回帰ターゲット群を構築する。"""
    import torch

    cls_tgt = torch.zeros((num_classes, grid_size, grid_size), dtype=torch.float32)
    wh_tgt = torch.zeros((2, grid_size, grid_size), dtype=torch.float32)
    off_tgt = torch.zeros((2, grid_size, grid_size), dtype=torch.float32)
    ang_tgt = torch.zeros((2, grid_size, grid_size), dtype=torch.float32)
    flip_tgt = torch.zeros((grid_size, grid_size), dtype=torch.long)
    pos_mask = torch.zeros((grid_size, grid_size), dtype=torch.bool)

    for ann in anns:
        cid = int(ann.get("theorem_id", -1))
        if cid < 0 or cid >= num_classes:
            continue
        cx = float(ann["cx_norm"]) * grid_size
        cy = float(ann["cy_norm"]) * grid_size
        gx = min(grid_size - 1, max(0, int(cx)))
        gy = min(grid_size - 1, max(0, int(cy)))
        dx = max(-0.5, min(0.5, cx - (gx + 0.5)))
        dy = max(-0.5, min(0.5, cy - (gy + 0.5)))
        w_norm = float(ann["w_norm"])
        h_norm = float(ann["h_norm"])

        # CenterNet 標準の 2D ガウス軟化ヒートマップを描画（ピークは必ず 1.0）
        radius = max(2, min(6, int(round(min(w_norm, h_norm) * grid_size * 0.25))))
        sigma = max(1.0, radius / 2.0)
        y0 = max(0, gy - radius)
        y1 = min(grid_size, gy + radius + 1)
        x0 = max(0, gx - radius)
        x1 = min(grid_size, gx + radius + 1)
        yy = torch.arange(y0, y1, dtype=torch.float32).unsqueeze(1) - float(gy)
        xx = torch.arange(x0, x1, dtype=torch.float32).unsqueeze(0) - float(gx)
        gauss = torch.exp(-(xx * xx + yy * yy) / (2.0 * sigma * sigma))
        cls_tgt[cid, y0:y1, x0:x1] = torch.maximum(cls_tgt[cid, y0:y1, x0:x1], gauss)
        cls_tgt[cid, gy, gx] = 1.0

        # O(2) 回転・反転の二重表現を標準形（flip_v=False, angle∈[-180, 180)）へ正規化
        angle_deg, flip_h, flip_v = canonicalize_o2_transform(
            float(ann.get("angle_deg", 0.0)),
            bool(ann.get("flip_h", False)),
            bool(ann.get("flip_v", False)),
        )
        wh_tgt[0, gy, gx] = w_norm
        wh_tgt[1, gy, gx] = h_norm
        off_tgt[0, gy, gx] = dx
        off_tgt[1, gy, gx] = dy
        rad = math.radians(angle_deg)
        ang_tgt[0, gy, gx] = math.sin(rad)
        ang_tgt[1, gy, gx] = math.cos(rad)
        flip_tgt[gy, gx] = flip_flags_to_class(flip_h, flip_v)
        pos_mask[gy, gx] = True

    return cls_tgt, wh_tgt, off_tgt, ang_tgt, flip_tgt, pos_mask


def compute_theorem_detection_loss(preds: dict[str, Any], targets: dict[str, Any]) -> Any:
    """CenterNet Modified Focal Loss（α=2, β=4）＋正例セルの OBB 回帰損失を計算する。"""
    import torch
    import torch.nn.functional as F

    cls_logits = preds["cls_logits"].float()
    cls_tgt = targets["cls_tgt"]
    probs = torch.sigmoid(cls_logits).clamp(1e-6, 1.0 - 1e-6)
    pos = cls_tgt == 1.0
    neg = ~pos
    # 中心近傍の負例ペナルティを (1 - Y)^4 で軟化（CenterNet 標準）
    neg_weights = torch.pow(1.0 - cls_tgt, 4.0)
    pos_loss = -((1.0 - probs) ** 2) * torch.log(probs) * pos.float()
    neg_loss = -(probs**2) * torch.log(1.0 - probs) * neg_weights * neg.float()
    n_pos = pos.float().sum().clamp(min=1.0)
    loss_cls = (pos_loss.sum() + neg_loss.sum()) / n_pos

    mask = targets["pos_mask"]
    if not bool(mask.any()):
        return loss_cls

    mask_2 = mask.unsqueeze(1).expand_as(targets["wh_tgt"])
    loss_wh = F.smooth_l1_loss(preds["wh_pred"].float()[mask_2], targets["wh_tgt"][mask_2])
    loss_off = F.smooth_l1_loss(preds["off_pred"].float()[mask_2], targets["off_tgt"][mask_2])
    # 角度は単位ベクトル (sin θ, cos θ) の余弦距離 1 - (u_hat · u) で最適化
    pred_ang = preds["angle_pred"].float().permute(0, 2, 3, 1)[mask]
    tgt_ang = targets["ang_tgt"].permute(0, 2, 3, 1)[mask]
    loss_ang = (1.0 - (pred_ang * tgt_ang).sum(dim=1)).mean()
    flip_logits = preds["flip_logits"].float().permute(0, 2, 3, 1)[mask]
    loss_flip = F.cross_entropy(flip_logits, targets["flip_tgt"][mask])
    return loss_cls + 2.0 * loss_wh + 1.0 * loss_off + 1.5 * loss_ang + 1.0 * loss_flip


def compute_policy_and_value_loss(
    policy_logits: Any,
    value_logit: Any,
    target_maps: Any,
    train_policy_mask: Any,
    value_targets: Any,
    *,
    value_weight: float = 0.5,
) -> tuple[Any, Any, Any]:
    """128x128 空間ソフトクロスエントロピー方策損失と BCE 価値損失を計算する。"""
    import torch
    import torch.nn.functional as F

    val_loss = F.binary_cross_entropy_with_logits(value_logit.float(), value_targets.float())

    if bool(train_policy_mask.any()):
        sel_logits = policy_logits.float()[train_policy_mask].flatten(1)
        sel_targets = target_maps.float()[train_policy_mask].flatten(1)
        t_sum = sel_targets.sum(dim=1, keepdim=True).clamp(min=1e-6)
        sel_probs = sel_targets / t_sum
        log_probs = F.log_softmax(sel_logits, dim=1)
        pol_loss = -(sel_probs * log_probs).sum(dim=1).mean()
    else:
        pol_loss = torch.zeros((), device=policy_logits.device, dtype=torch.float32)

    total = pol_loss + float(value_weight) * val_loss
    return total, pol_loss, val_loss


# ---------------------------------------------------------------------------
# テンプレート & フィードバック読み込み
# ---------------------------------------------------------------------------


def load_theorem_template_catalog(
    template_dir: Path | None,
) -> tuple[list[dict[str, Any]], dict[int, tuple[str, str]], list[str]]:
    """theorem_templates/catalog.json からテンプレート定義と画像パス辞書を読み込む（ワーカー共有可能）。"""
    if template_dir is None:
        return [], {}, []
    cat_path = template_dir / "catalog.json"
    if not cat_path.is_file():
        return [], {}, []

    raw = json.loads(cat_path.read_text(encoding="utf-8"))
    if isinstance(raw, dict):
        templates = raw.get("theorems") or raw.get("templates") or []
    else:
        templates = raw
    template_paths: dict[int, tuple[str, str]] = {}
    theorem_files: list[str] = []
    valid_templates: list[dict[str, Any]] = []
    for item in templates:
        tf = normalize_rel_path(str(item.get("theorem_file", "")))
        hyp_rel = str(item.get("hyp_image") or item.get("hypothesis_image") or "")
        goal_rel = str(item.get("goal_image") or "")
        hyp_p = template_dir / hyp_rel if hyp_rel else Path("")
        goal_p = template_dir / goal_rel if goal_rel else Path("")
        if not (tf and hyp_rel and goal_rel and hyp_p.is_file() and goal_p.is_file()):
            continue
        item_copy = dict(item)
        item_copy["id"] = len(theorem_files)
        item_copy["theorem_file"] = tf
        theorem_files.append(tf)
        template_paths[item_copy["id"]] = (str(hyp_p), str(goal_p))
        valid_templates.append(item_copy)
    return valid_templates, template_paths, theorem_files


def collect_real_theorem_samples(
    dataset_roots: list[Path],
    file_to_id: dict[str, int],
    val_groups: set[str],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """workspace_samples.json から実データの定理 OBB 正例および通常盤面ハードネガティブをリークなく収集する。"""
    train_pos: list[dict[str, Any]] = []
    val_pos: list[dict[str, Any]] = []
    train_neg: list[dict[str, Any]] = []
    val_neg: list[dict[str, Any]] = []

    for root in dataset_roots:
        if not root.exists():
            continue
        for sf in sorted(root.rglob("workspace_samples.json")):
            tdir = sf.parent
            payload = json.loads(sf.read_text(encoding="utf-8"))
            if payload.get("status") == "error":
                continue
            raw_tg = payload.get("theorem_group")
            group_key = (
                normalize_theorem_group(str(raw_tg))
                if isinstance(raw_tg, str) and raw_tg.strip()
                else base_theorem_group(tdir, root)
            )
            is_val = group_key in val_groups

            det_curr_set: set[str] = set()
            for det in payload.get("theorem_detections") or []:
                tf = normalize_rel_path(str(det.get("theorem_file", "")))
                tid = file_to_id.get(tf, -1)
                if tid < 0:
                    continue
                curr_rel = str(det.get("curr_image", ""))
                goal_rel = str(det.get("goal_image", ""))
                curr_p = tdir / curr_rel
                goal_p = tdir / goal_rel
                if not (curr_rel and goal_rel and curr_p.is_file() and goal_p.is_file()):
                    continue
                det_curr_set.add(curr_rel)
                item = {
                    "curr_path": str(curr_p),
                    "goal_path": str(goal_p),
                    "theorem_id": tid,
                    "theorem_file": tf,
                    "obb": {
                        "cxNorm": float(det.get("cx_norm", 0.5)),
                        "cyNorm": float(det.get("cy_norm", 0.5)),
                        "wNorm": float(det.get("w_norm", 0.5)),
                        "hNorm": float(det.get("h_norm", 0.5)),
                        "angleDeg": float(det.get("angle_deg", 0.0)),
                        "flipH": bool(det.get("flip_h", False)),
                        "flipV": bool(det.get("flip_v", False)),
                    },
                }
                (val_pos if is_val else train_pos).append(item)

            # 通常盤面（定理適用ステップ以外）をハードネガティブ負例候補として間引き収集する
            samples = payload.get("samples") or []
            for s in samples[::3]:
                if str(s.get("mode", "normal")) != "normal":
                    continue
                op_kind = str(s.get("op_kind", ""))
                if "theorem" in op_kind:
                    continue
                curr_rel = str(s.get("curr_image", ""))
                goal_rel = str(s.get("goal_image", ""))
                if not curr_rel or curr_rel in det_curr_set:
                    continue
                curr_p = tdir / curr_rel
                goal_p = tdir / goal_rel
                if not (curr_p.is_file() and goal_p.is_file()):
                    continue
                neg_item = {
                    "curr_path": str(curr_p),
                    "goal_path": str(goal_p),
                    "theorem_id": -1,
                    "theorem_file": "",
                    "obb": {},
                }
                (val_neg if is_val else train_neg).append(neg_item)

    return train_pos, val_pos, train_neg, val_neg


def collect_theorem_feedback_samples(
    fb_dirs: list[Path],
    file_to_id: dict[str, int],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """distill_trajectories.py --export-theorem-feedback の positives / hard_negatives を収集する。"""
    positives: list[dict[str, Any]] = []
    hard_negs: list[dict[str, Any]] = []
    for root in fb_dirs:
        if not root.exists():
            continue
        for bucket, dest in (("positives", positives), ("hard_negatives", hard_negs)):
            bdir = root / bucket
            if not bdir.exists():
                continue
            for mf in sorted(bdir.rglob("meta.json")):
                meta = json.loads(mf.read_text(encoding="utf-8"))
                curr_p = mf.parent / "curr.png"
                goal_p = mf.parent / "goal.png"
                if not (curr_p.is_file() and goal_p.is_file()):
                    continue
                tf = normalize_rel_path(str(meta.get("theorem_file", "")))
                obb = meta.get("obb") or {}
                dest.append(
                    {
                        "curr_path": str(curr_p),
                        "goal_path": str(goal_p),
                        "theorem_id": file_to_id.get(tf, -1),
                        "theorem_file": tf,
                        "obb": obb,
                    }
                )
    return positives, hard_negs


# ---------------------------------------------------------------------------
# マルチワーカー DataLoader 用 Dataset クラス群
# ---------------------------------------------------------------------------


def _build_datasets() -> tuple[Any, Any]:
    """PyTorch Dataset サブクラス群を遅延定義して返す。"""
    import torch
    import torch.nn.functional as F
    from torch.utils.data import Dataset
    from PIL import Image

    class PolicyValueDataset(Dataset):
        """Policy + Value 学習用サンプルを CPU ワーカーで並列デコードする Dataset。"""

        def __init__(
            self,
            rows: list[dict[str, Any]],
            *,
            img_size: int,
            hm_size: int,
            hint_strength: float,
            apply_hint: bool,
            base_seed: int,
        ) -> None:
            """サンプル行リストと解像度・ヒント強度設定でPolicy/Valueデータセットを初期化する。"""
            self.rows = rows
            self.img_size = int(img_size)
            self.hm_size = int(hm_size)
            self.hint_strength = float(hint_strength)
            self.apply_hint = bool(apply_hint)
            self.base_seed = int(base_seed)

        def __len__(self) -> int:
            """データセットの総サンプル数を返す。"""
            return len(self.rows)

        def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
            """指定インデックスの6ch画像・方策ターゲット・価値ターゲット・重みを返す。"""
            r = self.rows[idx]
            with Image.open(r["curr_image"]) as c_raw:
                c_img = c_raw.convert("RGB")
            with Image.open(r["goal_image"]) as g_raw:
                g_img = g_raw.convert("RGB")

            if self.apply_hint and self.hint_strength > 0.0 and r.get("targets"):
                rng = random.Random(self.base_seed + idx * 1009 + random.randint(0, 10**6))
                if rng.random() < self.hint_strength:
                    c_img = render_uniform_hints_pil(
                        c_img,
                        r["targets"],
                        frame_size=int(r.get("frame_size", self.img_size)),
                        size_scale=1.8,
                        alpha=0.45 * self.hint_strength,
                    )

            img_pair = torch.cat(
                [pil_to_tensor(c_img, self.img_size), pil_to_tensor(g_img, self.img_size)],
                dim=0,
            )
            tp = bool(r.get("train_policy", True)) and bool(r.get("target_map"))
            if tp:
                src_g = int(r.get("grid_size", self.hm_size))
                t_vals = load_target_map_f16z(Path(r["target_map"]), src_g)
                t_arr = torch.tensor(t_vals, dtype=torch.float32).view(src_g, src_g)
                if t_arr.shape != (self.hm_size, self.hm_size):
                    t_arr = F.interpolate(
                        t_arr[None, None],
                        size=(self.hm_size, self.hm_size),
                        mode="bilinear",
                        align_corners=False,
                    )[0, 0]
            else:
                t_arr = torch.zeros((self.hm_size, self.hm_size), dtype=torch.float32)

            return (
                img_pair,
                t_arr,
                torch.tensor(tp, dtype=torch.bool),
                torch.tensor(float(r.get("value_target", 0.0)), dtype=torch.float32),
            )

    class TheoremObbDataset(Dataset):
        """公理・定理 OBB 合成＋実データ＋探索フィードバックサンプルを CPU ワーカーで並列生成する Dataset。"""

        def __init__(
            self,
            templates: list[dict[str, Any]],
            template_paths: dict[int, tuple[str, str]],
            real_pos: list[dict[str, Any]],
            fb_pos: list[dict[str, Any]],
            hard_negs: list[dict[str, Any]],
            *,
            num_classes: int,
            img_size: int,
            grid_size: int,
            length: int,
            base_seed: int,
        ) -> None:
            """定理テンプレート・実データ正例・フィードバック・負例から定理OBB学習データセットを初期化する。"""
            self.templates = templates
            self.template_paths = template_paths
            self.real_pos = real_pos
            self.fb_pos = fb_pos
            self.hard_negs = hard_negs
            self.num_classes = int(num_classes)
            self.img_size = int(img_size)
            self.grid_size = int(grid_size)
            self.length = max(1, int(length))
            self.base_seed = int(base_seed)
            self._loaded_rgba: dict[int, tuple[Any, Any]] | None = None

        def _ensure_rgba(self) -> dict[int, tuple[Any, Any]]:
            """各ワーカープロセス内でテンプレートRGBA画像を遅延ロードしてキャッシュする。"""
            if self._loaded_rgba is None:
                cache: dict[int, tuple[Any, Any]] = {}
                for tid, (hyp_p, goal_p) in self.template_paths.items():
                    with Image.open(hyp_p) as hr:
                        hyp_rgb = hr.convert("RGB")
                    with Image.open(goal_p) as gr:
                        goal_rgb = gr.convert("RGB")
                    cache[tid] = (
                        white_to_transparent_rgba(hyp_rgb),
                        white_to_transparent_rgba(goal_rgb),
                    )
                self._loaded_rgba = cache
            return self._loaded_rgba

        def __len__(self) -> int:
            """1エポックあたりの合成・実サンプル総数を返す。"""
            return self.length

        @staticmethod
        def _load_real_item(item: dict[str, Any]) -> tuple[Any, Any, list[dict[str, Any]]]:
            """実画像ペアと単一 OBB アノテーションを読み込む。"""
            with Image.open(item["curr_path"]) as cr:
                c_img = cr.convert("RGB")
            with Image.open(item["goal_path"]) as gr:
                g_img = gr.convert("RGB")
            tid = int(item.get("theorem_id", -1))
            if tid < 0:
                return c_img, g_img, []
            obb = item.get("obb") or {}
            anns = [
                {
                    "theorem_id": tid,
                    "cx_norm": float(obb.get("cxNorm", 0.5)),
                    "cy_norm": float(obb.get("cyNorm", 0.5)),
                    "w_norm": float(obb.get("wNorm", 0.5)),
                    "h_norm": float(obb.get("hNorm", 0.5)),
                    "angle_deg": float(obb.get("angleDeg", 0.0)),
                    "flip_h": bool(obb.get("flipH", False)),
                    "flip_v": bool(obb.get("flipV", False)),
                }
            ]
            return c_img, g_img, anns

        def __getitem__(
            self,
            idx: int,
        ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
            """実データ正例・探索フィードバック・ハードネガティブ・オンザフライ合成から 6ch 入力と OBB 教師群を返す。"""
            rng = random.Random(self.base_seed + idx * 7919 + random.randint(0, 10**6))
            roll = rng.random()
            if self.real_pos and roll < 0.35:
                c_img, g_img, anns = self._load_real_item(rng.choice(self.real_pos))
            elif self.fb_pos and roll < 0.50:
                c_img, g_img, anns = self._load_real_item(rng.choice(self.fb_pos))
            elif self.hard_negs and roll < 0.65:
                c_img, g_img, anns = self._load_real_item(rng.choice(self.hard_negs))
            elif self.templates:
                loaded_rgba = self._ensure_rgba()
                c_img, g_img, anns = synthesize_detection_sample(
                    self.templates,
                    loaded_rgba,
                    rng,
                    frame_size=self.img_size,
                )
            elif self.real_pos:
                c_img, g_img, anns = self._load_real_item(rng.choice(self.real_pos))
            else:
                c_img, g_img, anns = self._load_real_item(rng.choice(self.fb_pos))

            img_pair = torch.cat(
                [pil_to_tensor(c_img, self.img_size), pil_to_tensor(g_img, self.img_size)],
                dim=0,
            )
            cls_t, wh_t, off_t, ang_t, flip_t, pos_m = build_single_theorem_targets(
                anns,
                self.num_classes,
                grid_size=self.grid_size,
            )
            return img_pair, cls_t, wh_t, off_t, ang_t, flip_t, pos_m

    class FixedTheoremValDataset(Dataset):
        """未見の検証用定理 OBB サンプル（正例＋負例）を評価する Dataset。"""

        def __init__(
            self,
            items: list[dict[str, Any]],
            *,
            num_classes: int,
            img_size: int,
            grid_size: int,
        ) -> None:
            """検証サンプル一覧で固定 OBB 検証データセットを初期化する。"""
            self.items = items
            self.num_classes = int(num_classes)
            self.img_size = int(img_size)
            self.grid_size = int(grid_size)

        def __len__(self) -> int:
            """検証サンプル総数を返す。"""
            return len(self.items)

        def __getitem__(
            self,
            idx: int,
        ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
            """指定インデックスの 6ch 画像と OBB 教師テンソル群を返す。"""
            c_img, g_img, anns = TheoremObbDataset._load_real_item(self.items[idx])
            img_pair = torch.cat(
                [pil_to_tensor(c_img, self.img_size), pil_to_tensor(g_img, self.img_size)],
                dim=0,
            )
            cls_t, wh_t, off_t, ang_t, flip_t, pos_m = build_single_theorem_targets(
                anns,
                self.num_classes,
                grid_size=self.grid_size,
            )
            return img_pair, cls_t, wh_t, off_t, ang_t, flip_t, pos_m

    return PolicyValueDataset, TheoremObbDataset, FixedTheoremValDataset


# ---------------------------------------------------------------------------
# メインマルチタスク学習ループ
# ---------------------------------------------------------------------------


def train_alphazero(args: argparse.Namespace) -> dict[str, Any]:
    """UnifiedAlphaZeroNet を Policy + Value + Theorem OBB + 任意 GRPO で並列マルチタスク学習する。"""
    import torch
    import torch.nn.functional as F
    from torch.utils.data import DataLoader
    from PIL import Image

    rng = random.Random(int(args.seed))
    torch.manual_seed(int(args.seed))
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    # 1. データセット収集（Policy + Value）
    train_rows: list[dict[str, Any]] = []
    val_rows: list[dict[str, Any]] = []
    img_size = int(args.img_size)
    hm_size = int(args.hm_size)
    if args.dataset_dir and Path(args.dataset_dir).exists():
        extra_dirs = [Path(p) for p in (args.extra_dataset_dir or [])]
        train_rows, val_rows, _meta = collect_and_split_datasets(
            Path(args.dataset_dir),
            extra_dirs,
            val_ratio=float(args.val_ratio),
            seed=int(args.seed),
            value_gamma=float(args.value_gamma),
            extra_repeat=int(args.extra_repeat),
        )

    # 2. 公理・定理テンプレート＆実データ OBB＆フィードバック収集（Theorem OBB Head）
    templates, template_paths, theorem_files = load_theorem_template_catalog(
        Path(args.template_dir) if args.template_dir else None
    )
    if not theorem_files and args.drawings_root and Path(args.drawings_root).exists():
        theorem_files = sorted(
            normalize_rel_path(p.relative_to(args.drawings_root).as_posix())
            for p in Path(args.drawings_root).rglob("*.json")
        )
    file_to_id = {tf: i for i, tf in enumerate(theorem_files)}
    val_groups = {str(s["group"]) for s in val_rows}
    ds_roots: list[Path] = []
    if args.dataset_dir and Path(args.dataset_dir).exists():
        ds_roots.append(Path(args.dataset_dir))
    ds_roots.extend(Path(p) for p in (args.extra_dataset_dir or []) if Path(p).exists())
    real_th_train, real_th_val, real_hn_train, real_hn_val = collect_real_theorem_samples(
        ds_roots,
        file_to_id,
        val_groups,
    )
    fb_pos, fb_hn = collect_theorem_feedback_samples(
        [Path(p) for p in (args.theorem_feedback_dir or [])],
        file_to_id,
    )
    all_train_hn = real_hn_train + fb_hn

    # 3. GRPO ロールアウト収集（任意）
    grpo_samples: list[Any] = []
    if args.rollout_dir:
        grpo_samples, _ = load_rollout_samples(
            [Path(p) for p in args.rollout_dir],
            value_gamma=float(args.value_gamma),
        )

    req_workers = int(args.num_workers)
    eff_workers = req_workers if req_workers >= 0 else (4 if device.type == "cuda" else 0)
    pin_mem = device.type == "cuda"

    print(
        f"[train_alphazero] device={device} (num_workers={eff_workers}) "
        f"| policy_train={len(train_rows)}, policy_val={len(val_rows)} "
        f"| theorem_classes={len(theorem_files)}, templates={len(templates)}, "
        f"real_th={len(real_th_train)}/{len(real_th_val)}, fb_pos={len(fb_pos)}, hn={len(all_train_hn)} "
        f"| grpo_steps={len(grpo_samples)} | hint_strength={float(args.hint_strength):.2f}",
        flush=True,
    )

    if args.dry_run:
        dry_status = "OK" if (len(train_rows) > 0 or len(templates) > 0 or len(real_th_train) > 0 or len(grpo_samples) > 0) else "WARN"
        print(
            f"[{dry_status}] train_alphazero summary (dry-run): policy_train={len(train_rows)}, "
            f"policy_val={len(val_rows)}, theorem_classes={len(theorem_files)}, "
            f"templates={len(templates)}, real_th_train={len(real_th_train)}, real_th_val={len(real_th_val)}, "
            f"grpo_steps={len(grpo_samples)}",
            flush=True,
        )
        return {
            "dry_run": True,
            "policy_train": len(train_rows),
            "policy_val": len(val_rows),
            "theorem_classes": len(theorem_files),
            "templates": len(templates),
            "real_th_train": len(real_th_train),
            "real_th_val": len(real_th_val),
            "grpo_steps": len(grpo_samples),
        }

    # 4. モデル構築＆転移初期化
    UnifiedAlphaZeroNet = build_unified_model_class()
    model = UnifiedAlphaZeroNet(
        num_theorem_classes=len(theorem_files),
        base_ch=int(args.base_ch),
    ).to(device)

    ref_model: Any = None
    if args.init_from and Path(args.init_from).is_file():
        init_ckpt = torch.load(args.init_from, map_location=device, weights_only=False)
        info = load_unified_checkpoint(model, init_ckpt, strict=False)
        print(
            f"[train_alphazero] Initialized from {args.init_from}: "
            f"loaded {info['loaded_keys']}/{info['total_keys']} tensors",
            flush=True,
        )

    if grpo_samples:
        ref_path = args.ref_checkpoint or args.init_from
        if ref_path and Path(ref_path).is_file():
            ref_model = UnifiedAlphaZeroNet(
                num_theorem_classes=len(theorem_files),
                base_ch=int(args.base_ch),
            ).to(device)
            ref_ckpt = torch.load(ref_path, map_location=device, weights_only=False)
            load_unified_checkpoint(ref_model, ref_ckpt, strict=False)
            ref_model.eval()
            for p in ref_model.parameters():
                p.requires_grad_(False)

    optimizer = torch.optim.AdamW(model.parameters(), lr=float(args.lr), weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(
        optimizer,
        T_max=max(1, int(args.epochs)),
        eta_min=float(args.lr) * 0.05,
    )
    scaler = torch.amp.GradScaler("cuda", enabled=(device.type == "cuda"))
    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    hint_strength = max(0.0, min(1.0, float(args.hint_strength)))
    bsz = max(1, int(args.batch_size))
    th_bsz = max(2, bsz // 2)
    best_val_score = float("inf")
    best_val_loss = float("inf")
    history: list[dict[str, Any]] = []

    PolicyValueDataset, TheoremObbDataset, FixedTheoremValDataset = _build_datasets()
    dl_kwargs: dict[str, Any] = {
        "num_workers": eff_workers,
        "pin_memory": pin_mem,
        "persistent_workers": eff_workers > 0,
    }
    if eff_workers > 0:
        dl_kwargs["prefetch_factor"] = 2

    train_loader: Any = None
    if train_rows:
        train_ds = PolicyValueDataset(
            train_rows,
            img_size=img_size,
            hm_size=hm_size,
            hint_strength=hint_strength,
            apply_hint=True,
            base_seed=int(args.seed),
        )
        train_loader = DataLoader(train_ds, batch_size=bsz, shuffle=True, **dl_kwargs)

    val_loader: Any = None
    if val_rows:
        val_ds = PolicyValueDataset(
            val_rows,
            img_size=img_size,
            hm_size=hm_size,
            hint_strength=0.0,
            apply_hint=False,
            base_seed=int(args.seed) + 17,
        )
        val_loader = DataLoader(val_ds, batch_size=bsz, shuffle=False, **dl_kwargs)

    n_policy_batches = len(train_loader) if train_loader is not None else 0
    n_batches_per_epoch = max(1, n_policy_batches) if train_loader is not None else max(1, int(args.theorem_steps_per_epoch))
    has_th_sources = bool(templates or real_th_train or fb_pos)
    expected_th_batches = (
        max(1, int(math.ceil(n_batches_per_epoch * float(args.theorem_mix_ratio))))
        if (has_th_sources and model.cls_head is not None and float(args.theorem_mix_ratio) > 0.0)
        else 0
    )

    th_loader: Any = None
    if expected_th_batches > 0:
        th_ds = TheoremObbDataset(
            templates,
            template_paths,
            real_th_train,
            fb_pos,
            all_train_hn,
            num_classes=len(theorem_files),
            img_size=img_size,
            grid_size=64,
            length=max(expected_th_batches * th_bsz, th_bsz * 2),
            base_seed=int(args.seed) + 997,
        )
        th_loader = DataLoader(th_ds, batch_size=th_bsz, shuffle=False, **dl_kwargs)

    th_val_loader: Any = None
    if model.cls_head is not None and (real_th_val or real_hn_val):
        val_th_rng = random.Random(int(args.seed) + 2027)
        val_pos_sub = real_th_val if len(real_th_val) <= 240 else val_th_rng.sample(real_th_val, 240)
        val_neg_sub = real_hn_val if len(real_hn_val) <= 120 else val_th_rng.sample(real_hn_val, 120)
        th_val_ds = FixedTheoremValDataset(
            val_pos_sub + val_neg_sub,
            num_classes=len(theorem_files),
            img_size=img_size,
            grid_size=64,
        )
        th_val_loader = DataLoader(th_val_ds, batch_size=th_bsz, shuffle=False, num_workers=0, pin_memory=pin_mem)

    amp_ctx = (lambda: torch.amp.autocast("cuda", dtype=torch.float16)) if device.type == "cuda" else contextlib.nullcontext
    log_interval_sec = float(getattr(args, "log_interval_sec", 60.0))

    for epoch in range(1, int(args.epochs) + 1):
        t0 = time.perf_counter()
        last_log_t = t0
        model.train()
        ep_pol = 0.0
        ep_val = 0.0
        ep_th = 0.0
        ep_grpo = 0.0
        steps = 0

        policy_iter = iter(train_loader) if train_loader is not None else None
        th_iter = iter(th_loader) if th_loader is not None else None

        for _b_i in range(n_batches_per_epoch):
            optimizer.zero_grad(set_to_none=True)
            total_loss = torch.zeros((), device=device)

            with amp_ctx():
                # (A) Policy + Value バッチ（非同期並列プリフェッチ済み）
                if policy_iter is not None:
                    bx, bmap, bmask, bval = next(policy_iter)
                    bx = bx.to(device, non_blocking=pin_mem)
                    bmap = bmap.to(device, non_blocking=pin_mem)
                    bmask = bmask.to(device, non_blocking=pin_mem)
                    bval = bval.to(device, non_blocking=pin_mem)
                    out = model(bx, compute_theorem=False)
                    l_pv, l_p, l_v = compute_policy_and_value_loss(
                        out["policy_logits"],
                        out["value_logit"],
                        bmap,
                        bmask,
                        bval,
                        value_weight=float(args.value_weight),
                    )
                    total_loss = total_loss + l_pv
                    ep_pol += float(l_p.item())
                    ep_val += float(l_v.item())

                # (B) 定理/公理 OBB バッチ（非同期並列合成済み）
                if th_iter is not None and (policy_iter is None or rng.random() < float(args.theorem_mix_ratio)):
                    try:
                        th_batch = next(th_iter)
                    except StopIteration:
                        th_iter = iter(th_loader)
                        th_batch = next(th_iter)
                    th_x, cls_t, wh_t, off_t, ang_t, flip_t, pos_m = th_batch
                    th_x = th_x.to(device, non_blocking=pin_mem)
                    th_tgts = {
                        "cls_tgt": cls_t.to(device, non_blocking=pin_mem),
                        "wh_tgt": wh_t.to(device, non_blocking=pin_mem),
                        "off_tgt": off_t.to(device, non_blocking=pin_mem),
                        "ang_tgt": ang_t.to(device, non_blocking=pin_mem),
                        "flip_tgt": flip_t.to(device, non_blocking=pin_mem),
                        "pos_mask": pos_m.to(device, non_blocking=pin_mem),
                    }
                    th_out = model(th_x, compute_theorem=True)
                    l_th = compute_theorem_detection_loss(th_out["theorem_preds"], th_tgts)
                    total_loss = total_loss + float(args.theorem_weight) * l_th
                    ep_th += float(l_th.item())

                # (C) KL 正則化 GRPO バッチ（任意）
                if grpo_samples and rng.random() < 0.5:
                    g_chunk = rng.sample(grpo_samples, k=min(len(grpo_samples), th_bsz))
                    gx = torch.stack(
                        [
                            torch.cat(
                                [
                                    pil_to_tensor(Image.open(s.curr_path).convert("RGB"), img_size),
                                    pil_to_tensor(Image.open(s.goal_path).convert("RGB"), img_size),
                                ],
                                dim=0,
                            )
                            for s in g_chunk
                        ],
                        dim=0,
                    ).to(device, non_blocking=pin_mem)
                    g_cells = torch.tensor([s.action_cell for s in g_chunk], dtype=torch.long, device=device)
                    g_old_lp = torch.tensor([s.old_log_prob for s in g_chunk], dtype=torch.float32, device=device)
                    g_adv = torch.tensor([s.advantage for s in g_chunk], dtype=torch.float32, device=device)
                    g_v = torch.tensor([s.value_target for s in g_chunk], dtype=torch.float32, device=device)

                    g_out = model(gx, compute_theorem=False)
                    log_p_all = F.log_softmax(g_out["policy_logits"].float().flatten(1), dim=1)
                    new_lp = log_p_all.gather(1, g_cells.unsqueeze(1)).squeeze(1)
                    ratio = torch.exp(new_lp - g_old_lp)
                    eps = float(args.clip_eps)
                    surr = torch.minimum(ratio * g_adv, ratio.clamp(1.0 - eps, 1.0 + eps) * g_adv)
                    l_clip = -surr.mean()
                    l_gv = F.binary_cross_entropy_with_logits(g_out["value_logit"].float(), g_v)
                    l_kl = torch.zeros((), device=device)
                    if ref_model is not None and float(args.kl_beta) > 0.0:
                        with torch.no_grad():
                            ref_out = ref_model(gx, compute_theorem=False)
                            ref_lp_all = F.log_softmax(ref_out["policy_logits"].float().flatten(1), dim=1)
                        probs_all = log_p_all.exp()
                        l_kl = (probs_all * (log_p_all - ref_lp_all)).sum(dim=1).mean()
                    l_grpo = l_clip + float(args.kl_beta) * l_kl + float(args.value_weight) * l_gv
                    total_loss = total_loss + l_grpo
                    ep_grpo += float(l_grpo.item())

            if total_loss.requires_grad:
                scaler.scale(total_loss).backward()
                scaler.unscale_(optimizer)
                torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
                scaler.step(optimizer)
                scaler.update()
            steps += 1

            if log_interval_sec > 0.0 and steps < n_batches_per_epoch:
                now_t = time.perf_counter()
                if now_t - last_log_t >= log_interval_sec:
                    elapsed_ep = now_t - t0
                    pct = 100.0 * steps / max(1, n_batches_per_epoch)
                    eta_sec = elapsed_ep * (n_batches_per_epoch - steps) / max(1, steps)
                    print(
                        f"  [epoch {epoch}/{args.epochs}] step {steps}/{n_batches_per_epoch} ({pct:5.1f}%) "
                        f"| pol={ep_pol / steps:.4f} val={ep_val / steps:.4f} th={ep_th / steps:.4f} "
                        f"| elapsed={elapsed_ep / 60.0:.1f}m eta={eta_sec / 60.0:.1f}m",
                        flush=True,
                    )
                    last_log_t = now_t

        # 検証損失（Policy + Value + クリック命中率 + 定理 OBB 検出評価）
        val_loss = ep_pol / max(1, steps)
        val_brier = 0.0
        val_hit = 0.0
        if val_loader is not None:
            model.eval()
            v_tot = 0.0
            v_brier = 0.0
            v_hits = 0
            v_hit_n = 0
            v_n = 0
            with torch.inference_mode(), amp_ctx():
                for bx, bmap, bmask, bval in val_loader:
                    bx = bx.to(device, non_blocking=pin_mem)
                    bmap = bmap.to(device, non_blocking=pin_mem)
                    bmask = bmask.to(device, non_blocking=pin_mem)
                    bval = bval.to(device, non_blocking=pin_mem)
                    out = model(bx, compute_theorem=False)
                    l_pv, _, _ = compute_policy_and_value_loss(
                        out["policy_logits"],
                        out["value_logit"],
                        bmap,
                        bmask,
                        bval,
                        value_weight=float(args.value_weight),
                    )
                    v_pred = torch.sigmoid(out["value_logit"].float())
                    n_cur = int(bx.shape[0])
                    v_tot += float(l_pv.item()) * n_cur
                    v_brier += float(((v_pred - bval) ** 2).sum().item())
                    v_n += n_cur

                    # クリック命中率（予測ピーク位置のターゲット強度が最大値の 25% 以上なら命中）
                    if bool(bmask.any()):
                        p_flat = out["policy_logits"].float()[bmask].flatten(1)
                        t_flat = bmap.float()[bmask].flatten(1)
                        pred_idx = p_flat.argmax(dim=1, keepdim=True)
                        pred_t = t_flat.gather(1, pred_idx).squeeze(1)
                        max_t = t_flat.max(dim=1).values.clamp(min=1e-6)
                        v_hits += int((pred_t >= 0.25 * max_t).sum().item())
                        v_hit_n += int(p_flat.shape[0])
            val_loss = v_tot / max(1, v_n)
            val_brier = v_brier / max(1, v_n)
            val_hit = v_hits / max(1, v_hit_n)

        val_th_loss = 0.0
        val_th_pos_p = 0.0
        val_th_neg_fp = 0.0
        val_th_n = 0
        if th_val_loader is not None:
            model.eval()
            th_loss_sum = 0.0
            pos_p_sum = 0.0
            pos_p_n = 0
            neg_fp_sum = 0
            neg_fp_n = 0
            with torch.inference_mode(), amp_ctx():
                for th_x, cls_t, wh_t, off_t, ang_t, flip_t, pos_m in th_val_loader:
                    th_x = th_x.to(device, non_blocking=pin_mem)
                    th_tgts = {
                        "cls_tgt": cls_t.to(device, non_blocking=pin_mem),
                        "wh_tgt": wh_t.to(device, non_blocking=pin_mem),
                        "off_tgt": off_t.to(device, non_blocking=pin_mem),
                        "ang_tgt": ang_t.to(device, non_blocking=pin_mem),
                        "flip_tgt": flip_t.to(device, non_blocking=pin_mem),
                        "pos_mask": pos_m.to(device, non_blocking=pin_mem),
                    }
                    th_out = model(th_x, compute_theorem=True)
                    l_th_v = compute_theorem_detection_loss(th_out["theorem_preds"], th_tgts)
                    nb = int(th_x.shape[0])
                    th_loss_sum += float(l_th_v.item()) * nb
                    val_th_n += nb

                    probs = torch.sigmoid(th_out["theorem_preds"]["cls_logits"].float())
                    pooled = F.max_pool2d(probs, kernel_size=3, stride=1, padding=1)
                    cls_tgt_d = th_tgts["cls_tgt"]
                    for bi in range(nb):
                        peak_coords = torch.nonzero(cls_tgt_d[bi] == 1.0, as_tuple=False)
                        if peak_coords.numel() > 0:
                            cid_i = int(peak_coords[0, 0].item())
                            gy_i = int(peak_coords[0, 1].item())
                            gx_i = int(peak_coords[0, 2].item())
                            pos_p_sum += float(pooled[bi, cid_i, gy_i, gx_i].item())
                            pos_p_n += 1
                        else:
                            if float(probs[bi].max().item()) >= 0.35:
                                neg_fp_sum += 1
                            neg_fp_n += 1
            val_th_loss = th_loss_sum / max(1, val_th_n)
            val_th_pos_p = pos_p_sum / max(1, pos_p_n)
            val_th_neg_fp = neg_fp_sum / max(1, neg_fp_n)

        cur_lr = float(optimizer.param_groups[0]["lr"])
        scheduler.step()

        row_log = {
            "epoch": epoch,
            "lr": round(cur_lr, 6),
            "train_policy_loss": round(ep_pol / max(1, steps), 4),
            "train_value_loss": round(ep_val / max(1, steps), 4),
            "train_theorem_loss": round(ep_th / max(1, steps), 4),
            "train_grpo_loss": round(ep_grpo / max(1, steps), 4),
            "val_loss": round(val_loss, 4),
            "val_hit": round(val_hit, 4),
            "val_brier": round(val_brier, 4),
            "val_th_loss": round(val_th_loss, 4),
            "val_th_pos_p": round(val_th_pos_p, 4),
            "val_th_neg_fp": round(val_th_neg_fp, 4),
            "elapsed_sec": round(time.perf_counter() - t0, 2),
        }
        history.append(row_log)
        print(f"[epoch {epoch}/{args.epochs}] {row_log}", flush=True)

        ckpt_payload = {
            "arch": "UnifiedAlphaZeroNet",
            "img_size": img_size,
            "hm_size": hm_size,
            "base_ch": int(args.base_ch),
            "theorem_files": theorem_files,
            "has_value_head": True,
            "epoch": epoch,
            "val_loss": val_loss,
            "val_hit": val_hit,
            "val_brier": val_brier,
            "val_th_loss": val_th_loss,
            "val_th_pos_p": val_th_pos_p,
            "val_th_neg_fp": val_th_neg_fp,
            "model_state": model.state_dict(),
        }
        torch.save(ckpt_payload, out_dir / "last.pt")
        val_score = val_loss + (0.25 * val_th_loss if val_th_n > 0 else 0.0)
        if val_score <= best_val_score:
            best_val_score = val_score
            best_val_loss = val_loss
            torch.save(ckpt_payload, out_dir / "best.pt")

        # 途中切断時も学習曲線を残せるよう毎エポック train_summary.json を更新する
        summary = {
            "arch": "UnifiedAlphaZeroNet",
            "best_val_loss": round(best_val_loss, 4),
            "theorem_classes": len(theorem_files),
            "history": history,
        }
        (out_dir / "train_summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    summary = {
        "arch": "UnifiedAlphaZeroNet",
        "best_val_loss": round(best_val_loss, 4),
        "theorem_classes": len(theorem_files),
        "history": history,
    }
    (out_dir / "train_summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    train_status = "OK" if (len(history) > 0 and math.isfinite(best_val_loss)) else "FAIL"
    print(
        f"[{train_status}] train_alphazero summary: epochs={len(history)}, "
        f"best_val_loss={summary['best_val_loss']:.4f}, theorem_classes={len(theorem_files)} "
        f"-> {out_dir / 'train_summary.json'}",
        flush=True,
    )
    return summary


def main() -> None:
    """コマンドライン引数を解析して3ヘッド統合モデルの学習またはテンプレート出力を実行する。"""
    parser = argparse.ArgumentParser(description="Unified 3-head AlphaZero trainer (Policy + Value + Theorem OBB + KL-GRPO)")
    parser.add_argument("--export-templates", action="store_true", help="Node Skia 経由で全公理・定理テンプレート PNG を出力して終了する")
    parser.add_argument("--template-size", type=int, default=256, help="テンプレート画像の 1 辺ピクセル数")
    parser.add_argument("--dataset-dir", default="work/dataset_workspace", help="基本ワークスペースデータセットディレクトリ（既定: work/dataset_workspace）")
    parser.add_argument("--extra-dataset-dir", action="append", default=[], help="追加蒸留データセット（複数可）")
    parser.add_argument("--template-dir", default="work/theorem_templates", help="公理・定理テンプレートディレクトリ（既定: work/theorem_templates）")
    parser.add_argument("--theorem-feedback-dir", action="append", default=[], help="探索定理フィードバックディレクトリ")
    parser.add_argument("--rollout-dir", action="append", default=[], help="GRPO ロールアウトディレクトリ（任意）")
    parser.add_argument("--drawings-root", default="public/drawings", help="公理・定理クラス一覧の既定ルート")
    parser.add_argument("--init-from", default=None, help="転移初期化チェックポイント（Unified または旧 best.pt）")
    parser.add_argument("--ref-checkpoint", default=None, help="GRPO 参照モデル（省略時は --init-from）")
    parser.add_argument("--output-dir", default="work/checkpoints/unified")
    parser.add_argument("--img-size", type=int, default=512)
    parser.add_argument("--hm-size", type=int, default=128)
    parser.add_argument("--base-ch", type=int, default=32)
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--num-workers", type=int, default=-1, help="DataLoader ワーカー数（-1 で CUDA 時 4 / CPU 時 0）")
    parser.add_argument("--lr", type=float, default=2e-4)
    parser.add_argument("--value-weight", type=float, default=0.5)
    parser.add_argument("--theorem-weight", type=float, default=0.5)
    parser.add_argument("--theorem-mix-ratio", type=float, default=0.35)
    parser.add_argument("--theorem-steps-per-epoch", type=int, default=50)
    parser.add_argument("--hint-strength", type=float, default=0.0, help="ヒント強度 h ∈ [0, 1]（PLR から指定）")
    parser.add_argument("--val-ratio", type=float, default=0.15)
    parser.add_argument("--value-gamma", type=float, default=0.96)
    parser.add_argument("--extra-repeat", type=int, default=1)
    parser.add_argument("--kl-beta", type=float, default=0.04)
    parser.add_argument("--clip-eps", type=float, default=0.2)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--log-interval-sec", type=float, default=60.0, help="エポック途中の進捗ログ出力間隔（秒、0 で無効）")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    if args.export_templates:
        tpl_dir = Path(args.template_dir or "work/theorem_templates")
        export_theorem_templates(
            Path(args.drawings_root),
            tpl_dir,
            template_size=int(args.template_size),
        )
        return

    train_alphazero(args)


if __name__ == "__main__":
    main()
