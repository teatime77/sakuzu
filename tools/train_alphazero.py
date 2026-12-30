#!/usr/bin/env python3
"""UnifiedAlphaZeroNet 向け単一マルチタスクトレーナー（Policy + Value + Theorem OBB + KL-GRPO）。

Phase R4-3:
    - 旧 3 本の学習スクリプト（train_visual_student.py / train_theorem_detector.py /
      train_grpo.py）を 1 本へ統合する。
    - 固定ヒント減衰スケジュール（compute_hint_curriculum: 0.20/0.45/0.65）を廃止し、
      外部カリキュラム（PLR）または CLI 引数 `--hint-strength` で制御する。
    - 全公理・定理テンプレートのオンザフライ合成 OBB バッチを一定比率で混在学習し、
      希少定理の破滅的忘却を防ぐ。
    - 任意で `--rollout-dir` を渡すと参照方策に対する厳密 128x128 KL 正則化付き
      GRPO 更新を同一ループ内で実行する。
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

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))
if str(ROOT_DIR / "tools") not in sys.path:
    sys.path.insert(0, str(ROOT_DIR / "tools"))

from tools.theorem_dag import normalize_rel_path
from tools.unified_model import build_unified_model_class, load_unified_checkpoint
from train_grpo import load_rollout_samples
from train_theorem_detector import (
    flip_flags_to_class,
    synthesize_detection_sample,
    white_to_transparent_rgba,
)
from train_visual_student import (
    collect_and_split_datasets,
    load_target_map_f16z,
    render_uniform_hints_pil,
)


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


def build_theorem_targets_batch(
    annotations_list: list[list[dict[str, Any]]],
    num_classes: int,
    grid_size: int = 64,
    device: Any = None,
) -> dict[str, Any]:
    """合成・実 OBB アノテーション群から 64x64 検出学習ターゲットテンソルを構築する。"""
    import torch

    bsz = len(annotations_list)
    cls_tgt = torch.zeros((bsz, num_classes, grid_size, grid_size), dtype=torch.float32, device=device)
    wh_tgt = torch.zeros((bsz, 2, grid_size, grid_size), dtype=torch.float32, device=device)
    off_tgt = torch.zeros((bsz, 2, grid_size, grid_size), dtype=torch.float32, device=device)
    ang_tgt = torch.zeros((bsz, 2, grid_size, grid_size), dtype=torch.float32, device=device)
    flip_tgt = torch.zeros((bsz, grid_size, grid_size), dtype=torch.long, device=device)
    pos_mask = torch.zeros((bsz, grid_size, grid_size), dtype=torch.bool, device=device)

    for b_idx, anns in enumerate(annotations_list):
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

            cls_tgt[b_idx, cid, gy, gx] = 1.0
            wh_tgt[b_idx, 0, gy, gx] = float(ann["w_norm"])
            wh_tgt[b_idx, 1, gy, gx] = float(ann["h_norm"])
            off_tgt[b_idx, 0, gy, gx] = dx
            off_tgt[b_idx, 1, gy, gx] = dy
            rad = math.radians(float(ann.get("angle_deg", 0.0)))
            ang_tgt[b_idx, 0, gy, gx] = math.sin(rad)
            ang_tgt[b_idx, 1, gy, gx] = math.cos(rad)
            flip_cls = flip_flags_to_class(bool(ann.get("flip_h", False)), bool(ann.get("flip_v", False)))
            flip_tgt[b_idx, gy, gx] = flip_cls
            pos_mask[b_idx, gy, gx] = True

    return {
        "cls_tgt": cls_tgt,
        "wh_tgt": wh_tgt,
        "off_tgt": off_tgt,
        "ang_tgt": ang_tgt,
        "flip_tgt": flip_tgt,
        "pos_mask": pos_mask,
    }


def compute_theorem_detection_loss(preds: dict[str, Any], targets: dict[str, Any]) -> Any:
    """CenterNet 型 focal クラス分類損失＋正例セルの OBB 回帰（wh/offset/sincos/flip）損失を計算する。"""
    import torch
    import torch.nn.functional as F

    cls_logits = preds["cls_logits"].float()
    cls_tgt = targets["cls_tgt"]
    probs = torch.sigmoid(cls_logits).clamp(1e-6, 1.0 - 1e-6)
    pos = cls_tgt == 1.0
    neg = ~pos
    pos_loss = -((1.0 - probs) ** 2) * torch.log(probs) * pos.float()
    neg_loss = -(probs ** 2) * torch.log(1.0 - probs) * neg.float()
    n_pos = pos.float().sum().clamp(min=1.0)
    loss_cls = (pos_loss.sum() + neg_loss.sum()) / n_pos

    mask = targets["pos_mask"]
    if not bool(mask.any()):
        return loss_cls

    mask_2 = mask.unsqueeze(1).expand_as(targets["wh_tgt"])
    loss_wh = F.l1_loss(preds["wh_pred"].float()[mask_2], targets["wh_tgt"][mask_2])
    loss_off = F.l1_loss(preds["off_pred"].float()[mask_2], targets["off_tgt"][mask_2])
    loss_ang = F.l1_loss(preds["angle_pred"].float()[mask_2], targets["ang_tgt"][mask_2])
    flip_logits = preds["flip_logits"].float().permute(0, 2, 3, 1)[mask]
    loss_flip = F.cross_entropy(flip_logits, targets["flip_tgt"][mask])
    return loss_cls + 2.0 * loss_wh + loss_off + loss_ang + 0.5 * loss_flip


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


def load_theorem_template_catalog(template_dir: Path | None) -> tuple[list[dict[str, Any]], dict[int, tuple[Any, Any]], list[str]]:
    """theorem_templates/catalog.json と透過済み RGBA テンプレート画像を読み込む。"""
    if template_dir is None:
        return [], {}, []
    cat_path = template_dir / "catalog.json"
    if not cat_path.is_file():
        return [], {}, []
    from PIL import Image

    raw = json.loads(cat_path.read_text(encoding="utf-8"))
    if isinstance(raw, dict):
        templates = raw.get("theorems") or raw.get("templates") or []
    else:
        templates = raw
    loaded_rgba: dict[int, tuple[Any, Any]] = {}
    theorem_files: list[str] = []
    valid_templates: list[dict[str, Any]] = []
    for idx, item in enumerate(templates):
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
        loaded_rgba[item_copy["id"]] = (
            white_to_transparent_rgba(Image.open(hyp_p).convert("RGB")),
            white_to_transparent_rgba(Image.open(goal_p).convert("RGB")),
        )
        valid_templates.append(item_copy)
    return valid_templates, loaded_rgba, theorem_files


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
                entry = {
                    "curr_path": curr_p,
                    "goal_path": goal_p,
                    "theorem_id": file_to_id.get(tf, -1),
                    "theorem_file": tf,
                    "obb": obb,
                }
                dest.append(entry)
    return positives, hard_negs


# ---------------------------------------------------------------------------
# メインマルチタスク学習ループ
# ---------------------------------------------------------------------------


def train_alphazero(args: argparse.Namespace) -> dict[str, Any]:
    """UnifiedAlphaZeroNet を Policy + Value + Theorem OBB + 任意 GRPO で統合学習する。"""
    import torch
    import torch.nn.functional as F
    from PIL import Image

    rng = random.Random(int(args.seed))
    torch.manual_seed(int(args.seed))
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    # 1. データセット収集（Policy + Value）
    train_rows: list[dict[str, Any]] = []
    val_rows: list[dict[str, Any]] = []
    img_size = int(args.img_size)
    hm_size = int(args.hm_size)
    if args.dataset_dir:
        extra_dirs = [Path(p) for p in (args.extra_dataset_dir or [])]
        train_rows, val_rows, _meta = collect_and_split_datasets(
            Path(args.dataset_dir),
            extra_dirs,
            val_ratio=float(args.val_ratio),
            seed=int(args.seed),
            value_gamma=float(args.value_gamma),
            extra_repeat=int(args.extra_repeat),
        )

    # 2. 公理・定理テンプレート＆フィードバック収集（Theorem OBB Head）
    templates, loaded_rgba, theorem_files = load_theorem_template_catalog(
        Path(args.template_dir) if args.template_dir else None
    )
    if not theorem_files and args.drawings_root and Path(args.drawings_root).exists():
        theorem_files = sorted(
            normalize_rel_path(p.relative_to(args.drawings_root).as_posix())
            for p in Path(args.drawings_root).rglob("*.json")
        )
    file_to_id = {tf: i for i, tf in enumerate(theorem_files)}
    fb_pos, fb_hn = collect_theorem_feedback_samples(
        [Path(p) for p in (args.theorem_feedback_dir or [])],
        file_to_id,
    )

    # 3. GRPO ロールアウト収集（任意）
    grpo_samples: list[Any] = []
    if args.rollout_dir:
        grpo_samples, _ = load_rollout_samples(
            [Path(p) for p in args.rollout_dir],
            value_gamma=float(args.value_gamma),
        )

    print(
        f"[train_alphazero] device={device} | policy_train={len(train_rows)}, policy_val={len(val_rows)} "
        f"| theorem_classes={len(theorem_files)}, templates={len(templates)}, fb_pos={len(fb_pos)}, fb_hn={len(fb_hn)} "
        f"| grpo_steps={len(grpo_samples)} | hint_strength={float(args.hint_strength):.2f}",
        flush=True,
    )

    if args.dry_run:
        return {
            "dry_run": True,
            "policy_train": len(train_rows),
            "policy_val": len(val_rows),
            "theorem_classes": len(theorem_files),
            "templates": len(templates),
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
    scaler = torch.amp.GradScaler("cuda", enabled=(device.type == "cuda"))
    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    hint_strength = max(0.0, min(1.0, float(args.hint_strength)))
    bsz = max(1, int(args.batch_size))
    best_val_loss = float("inf")
    history: list[dict[str, Any]] = []

    def make_policy_batch(rows: list[dict[str, Any]], apply_hint: bool) -> tuple[Any, Any, Any, Any]:
        imgs, maps, mask_p, vals = [], [], [], []
        for r in rows:
            c_img = Image.open(r["curr_image"]).convert("RGB")
            g_img = Image.open(r["goal_image"]).convert("RGB")
            if apply_hint and hint_strength > 0.0 and r.get("targets") and rng.random() < hint_strength:
                c_img = render_uniform_hints_pil(
                    c_img,
                    r["targets"],
                    frame_size=int(r.get("frame_size", img_size)),
                    size_scale=1.8,
                    alpha=0.45 * hint_strength,
                )
            imgs.append(torch.cat([pil_to_tensor(c_img, img_size), pil_to_tensor(g_img, img_size)], dim=0))
            tp = bool(r.get("train_policy", True)) and bool(r.get("target_map"))
            mask_p.append(tp)
            if tp:
                t_vals = load_target_map_f16z(Path(r["target_map"]), int(r.get("grid_size", hm_size)))
                t_arr = torch.tensor(t_vals, dtype=torch.float32).view(int(r.get("grid_size", hm_size)), -1)
                if t_arr.shape != (hm_size, hm_size):
                    t_arr = F.interpolate(t_arr[None, None], size=(hm_size, hm_size), mode="bilinear", align_corners=False)[0, 0]
                maps.append(t_arr)
            else:
                maps.append(torch.zeros((hm_size, hm_size), dtype=torch.float32))
            vals.append(float(r.get("value_target", 0.0)))
        return (
            torch.stack(imgs, dim=0).to(device),
            torch.stack(maps, dim=0).to(device),
            torch.tensor(mask_p, dtype=torch.bool, device=device),
            torch.tensor(vals, dtype=torch.float32, device=device),
        )

    def make_theorem_batch(count: int) -> tuple[Any, list[list[dict[str, Any]]]]:
        imgs, anns_list = [], []
        for _ in range(count):
            roll = rng.random()
            if fb_pos and roll < 0.25:
                item = rng.choice(fb_pos)
                c_img = Image.open(item["curr_path"]).convert("RGB")
                g_img = Image.open(item["goal_path"]).convert("RGB")
                obb = item["obb"]
                anns = (
                    [
                        {
                            "theorem_id": item["theorem_id"],
                            "cx_norm": float(obb.get("cxNorm", 0.5)),
                            "cy_norm": float(obb.get("cyNorm", 0.5)),
                            "w_norm": float(obb.get("wNorm", 0.5)),
                            "h_norm": float(obb.get("hNorm", 0.5)),
                            "angle_deg": float(obb.get("angleDeg", 0.0)),
                            "flip_h": bool(obb.get("flipH", False)),
                            "flip_v": bool(obb.get("flipV", False)),
                        }
                    ]
                    if item["theorem_id"] >= 0
                    else []
                )
            elif fb_hn and roll < 0.40:
                item = rng.choice(fb_hn)
                c_img = Image.open(item["curr_path"]).convert("RGB")
                g_img = Image.open(item["goal_path"]).convert("RGB")
                anns = []
            else:
                c_img, g_img, anns = synthesize_detection_sample(templates, loaded_rgba, rng, frame_size=img_size)
            imgs.append(torch.cat([pil_to_tensor(c_img, img_size), pil_to_tensor(g_img, img_size)], dim=0))
            anns_list.append(anns)
        return torch.stack(imgs, dim=0).to(device), anns_list

    for epoch in range(1, int(args.epochs) + 1):
        t0 = time.perf_counter()
        model.train()
        shuffled = list(train_rows)
        rng.shuffle(shuffled)
        n_batches = max(1, math.ceil(len(shuffled) / bsz)) if shuffled else max(1, int(args.theorem_steps_per_epoch))

        ep_pol = 0.0
        ep_val = 0.0
        ep_th = 0.0
        ep_grpo = 0.0
        steps = 0

        for b_i in range(n_batches):
            optimizer.zero_grad(set_to_none=True)
            total_loss = torch.zeros((), device=device)

            with (torch.amp.autocast("cuda", dtype=torch.float16) if device.type == "cuda" else contextlib.nullcontext()):
                # (A) Policy + Value バッチ
                if shuffled:
                    chunk = shuffled[b_i * bsz : (b_i + 1) * bsz]
                    if chunk:
                        bx, bmap, bmask, bval = make_policy_batch(chunk, apply_hint=True)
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

                # (B) 定理/公理 OBB バッチ（希少定理の忘却防止のため一定比率で混在）
                if templates and model.cls_head is not None and rng.random() < float(args.theorem_mix_ratio):
                    th_x, th_anns = make_theorem_batch(max(2, bsz // 2))
                    th_out = model(th_x, compute_theorem=True)
                    th_tgts = build_theorem_targets_batch(th_anns, len(theorem_files), grid_size=64, device=device)
                    l_th = compute_theorem_detection_loss(th_out["theorem_preds"], th_tgts)
                    total_loss = total_loss + float(args.theorem_weight) * l_th
                    ep_th += float(l_th.item())

                # (C) KL 正則化 GRPO バッチ（任意）
                if grpo_samples and rng.random() < 0.5:
                    g_chunk = rng.sample(grpo_samples, k=min(len(grpo_samples), max(2, bsz // 2)))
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
                    ).to(device)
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

        # 検証損失（Policy + Value）
        val_loss = ep_pol / max(1, steps)
        val_brier = 0.0
        if val_rows:
            model.eval()
            v_tot = 0.0
            v_brier = 0.0
            v_n = 0
            with torch.inference_mode():
                for v_i in range(0, len(val_rows), bsz):
                    chunk = val_rows[v_i : v_i + bsz]
                    bx, bmap, bmask, bval = make_policy_batch(chunk, apply_hint=False)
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
                    v_tot += float(l_pv.item()) * len(chunk)
                    v_brier += float(((v_pred - bval) ** 2).sum().item())
                    v_n += len(chunk)
            val_loss = v_tot / max(1, v_n)
            val_brier = v_brier / max(1, v_n)

        row_log = {
            "epoch": epoch,
            "train_policy_loss": round(ep_pol / max(1, steps), 4),
            "train_value_loss": round(ep_val / max(1, steps), 4),
            "train_theorem_loss": round(ep_th / max(1, steps), 4),
            "train_grpo_loss": round(ep_grpo / max(1, steps), 4),
            "val_loss": round(val_loss, 4),
            "val_brier": round(val_brier, 4),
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
            "val_brier": val_brier,
            "model_state": model.state_dict(),
        }
        torch.save(ckpt_payload, out_dir / "last.pt")
        if val_loss <= best_val_loss:
            best_val_loss = val_loss
            torch.save(ckpt_payload, out_dir / "best.pt")

    summary = {
        "arch": "UnifiedAlphaZeroNet",
        "best_val_loss": round(best_val_loss, 4),
        "theorem_classes": len(theorem_files),
        "history": history,
    }
    (out_dir / "train_summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Unified 3-head AlphaZero trainer (Policy + Value + Theorem OBB + KL-GRPO)")
    parser.add_argument("--dataset-dir", default=None, help="基本ワークスペースデータセットディレクトリ")
    parser.add_argument("--extra-dataset-dir", action="append", default=[], help="追加蒸留データセット（複数可）")
    parser.add_argument("--template-dir", default=None, help="公理・定理テンプレートディレクトリ（catalog.json）")
    parser.add_argument("--theorem-feedback-dir", action="append", default=[], help="探索定理フィードバックディレクトリ")
    parser.add_argument("--rollout-dir", action="append", default=[], help="GRPO ロールアウトディレクトリ（任意）")
    parser.add_argument("--drawings-root", default="public/drawings", help="公理・定理クラス一覧の既定ルート")
    parser.add_argument("--init-from", default=None, help="転移初期化チェックポイント（Unified または旧 best.pt）")
    parser.add_argument("--ref-checkpoint", default=None, help="GRPO 参照モデル（省略時は --init-from）")
    parser.add_argument("--output-dir", default="checkpoints/unified_alphazero")
    parser.add_argument("--img-size", type=int, default=512)
    parser.add_argument("--hm-size", type=int, default=128)
    parser.add_argument("--base-ch", type=int, default=32)
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--batch-size", type=int, default=16)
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
    parser.add_argument("--dry-run", action="store_true")
    train_alphazero(parser.parse_args())


if __name__ == "__main__":
    main()
