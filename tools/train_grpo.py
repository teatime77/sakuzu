"""
Phase 5C-1 / 5C-2: KL 正則化付き GRPO（Group Relative Policy Optimization）方策最適化スクリプト。

eval_visual_student.py --search-mode rollout で収集したロールアウトグループ群（rollout_group.json）から
グループ内相対アドバンテージ A_i = (R_i - mean(R)) / (std(R) + eps) を算出し、
PureClickGeometryNet（Policy + Value 2ヘッド）を以下の目的関数で更新する:

    L = L_clip(policy) + beta * KL(pi_theta || pi_ref) + w_v * L_value

特徴:
    - 128x128 = 16,384 ピクセルの全空間確率分布上で厳密 KL 発散 D_KL(pi_theta || pi_ref) を計算し、
      模倣学習・Expert Iteration で獲得した精密クリック分布の崩壊（破滅的忘却）を防ぐ。
    - 参照方策 pi_ref（--ref-checkpoint、省略時は --init-from）を完全凍結して保持する。
    - 報酬分散が 0 のグループ（全失敗同点など）を自動除外して勾配ノイズを抑える。
    - 保存する best.pt / last.pt は train_visual_student.py / eval_visual_student.py と 100% 互換。

使い方:
    # 1. ロールアウト統計・有効グループ数の事前確認（GPU不要）
    python tools/train_grpo.py \
        --rollout-dir eval_runs/5c_rollouts \
        --init-from checkpoints/pure_click/best.pt \
        --output-dir checkpoints/pure_click_grpo1 --dry-run

    # 2. KL 正則化付き GRPO 更新（Colab Pro GPU またはローカル GPU）
    python tools/train_grpo.py \
        --rollout-dir eval_runs/5c_rollouts \
        --init-from checkpoints/pure_click/best.pt \
        --output-dir checkpoints/pure_click_grpo1 \
        --kl-beta 0.04 --clip-eps 0.2 --lr 1e-5 --epochs 4 --batch-size 16
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
import math
from pathlib import Path
import random
import time
from typing import Any

from train_visual_student import build_model_class, load_pure_click_checkpoint


@dataclass
class GrpoStepSample:
    """GRPO 更新に用いる1ステップ分の学習サンプル。"""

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
    """
    指定ディレクトリ群の rollout_group.json を走査し、グループ内正規化アドバンテージ付きの
    GrpoStepSample リストと集計メタ情報を返す。
    """
    group_files: list[Path] = []
    for rd in rollout_dirs:
        if not rd.exists():
            raise FileNotFoundError(f"Rollout directory not found: {rd}")
        if rd.is_file() and rd.name == "rollout_group.json":
            group_files.append(rd)
        else:
            group_files.extend(sorted(rd.rglob("rollout_group.json")))

    if not group_files:
        raise SystemExit("rollout_group.json が見つかりません。先に eval_visual_student.py --search-mode rollout を実行してください。")

    samples: list[GrpoStepSample] = []
    total_groups = 0
    active_groups = 0
    skipped_zero_std = 0
    total_rollouts = 0
    proved_rollouts = 0
    all_rewards: list[float] = []
    missing_images = 0

    for gf in group_files:
        data = json.loads(gf.read_text(encoding="utf-8"))
        rollouts = data.get("rollouts") or []
        if not rollouts:
            continue
        total_groups += 1
        base_dir = gf.parent
        group_key = str(data.get("relative_path") or data.get("theorem") or gf.parent.name)

        rewards = [float(r.get("reward", 0.0)) for r in rollouts]
        total_rollouts += len(rollouts)
        proved_rollouts += sum(1 for r in rollouts if r.get("proved"))
        all_rewards.extend(rewards)

        mean_r = sum(rewards) / len(rewards)
        var_r = sum((x - mean_r) ** 2 for x in rewards) / len(rewards)
        std_r = math.sqrt(var_r)

        if std_r < min_reward_std and not keep_zero_std_groups:
            skipped_zero_std += 1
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
                    missing_images += 1
                    continue
                rem_steps = max(0, traj_len - 1 - s_idx)
                val_target = (value_gamma ** rem_steps) if is_proved else 0.0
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

    mean_all = sum(all_rewards) / max(1, len(all_rewards))
    meta = {
        "rollout_dirs": [str(p) for p in rollout_dirs],
        "total_groups": total_groups,
        "active_groups": active_groups,
        "skipped_zero_std_groups": skipped_zero_std,
        "total_rollouts": total_rollouts,
        "proved_rollouts": proved_rollouts,
        "proved_rollout_rate": round(proved_rollouts / max(1, total_rollouts), 4),
        "mean_reward": round(mean_all, 4),
        "min_reward": round(min(all_rewards), 4) if all_rewards else 0.0,
        "max_reward": round(max(all_rewards), 4) if all_rewards else 0.0,
        "total_step_samples": len(samples),
        "positive_adv_samples": sum(1 for s in samples if s.advantage > 0.0),
        "negative_adv_samples": sum(1 for s in samples if s.advantage < 0.0),
        "missing_images": missing_images,
    }
    return samples, meta


def train_grpo(args: argparse.Namespace) -> None:
    """KL 正則化付き GRPO で PureClickGeometryNet を更新し、互換チェックポイントを保存する。"""
    rollout_dirs = [Path(p) for p in args.rollout_dir]
    samples, meta = load_rollout_samples(
        rollout_dirs,
        adv_clip=float(args.adv_clip),
        min_reward_std=float(args.min_reward_std),
        keep_zero_std_groups=bool(args.keep_zero_std_groups),
        value_gamma=float(args.value_gamma),
    )

    print(
        f"GRPO Dataset ready: groups={meta['active_groups']}/{meta['total_groups']} "
        f"(skipped_zero_std={meta['skipped_zero_std_groups']}), "
        f"rollouts={meta['proved_rollouts']}/{meta['total_rollouts']} proved "
        f"({meta['proved_rollout_rate'] * 100:.1f}%), "
        f"reward mean={meta['mean_reward']:.3f} [{meta['min_reward']:.2f}, {meta['max_reward']:.2f}], "
        f"step_samples={meta['total_step_samples']} "
        f"(+adv={meta['positive_adv_samples']}, -adv={meta['negative_adv_samples']})",
        flush=True,
    )
    if meta["missing_images"] > 0:
        print(f"Warning: skipped {meta['missing_images']} steps due to missing PNG files.", flush=True)

    if args.dry_run:
        return

    if not samples:
        raise SystemExit(
            "有効な GRPO ステップサンプルが 0 件です（全グループで報酬分散が 0 の可能性があります）。"
            "温度を上げてロールアウトを再収集するか --keep-zero-std-groups を検討してください。"
        )

    import torch
    import torch.nn.functional as F
    from PIL import Image
    from torch.utils.data import DataLoader, Dataset

    random.seed(args.seed)
    torch.manual_seed(args.seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(args.seed)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    init_ckpt = torch.load(args.init_from, map_location=device, weights_only=False)
    ref_ckpt_path = args.ref_checkpoint or args.init_from
    ref_ckpt = init_ckpt if ref_ckpt_path == args.init_from else torch.load(ref_ckpt_path, map_location=device, weights_only=False)

    img_size = int(init_ckpt["img_size"])
    hm_size = int(init_ckpt["hm_size"])
    base_ch = int(init_ckpt.get("base_ch", 32))

    PureClickGeometryNet = build_model_class()
    model = PureClickGeometryNet(base_ch=base_ch).to(device)
    load_info = load_pure_click_checkpoint(model, init_ckpt, strict_policy=True)

    ref_model = PureClickGeometryNet(base_ch=base_ch).to(device)
    load_pure_click_checkpoint(ref_model, ref_ckpt, strict_policy=True)
    ref_model.eval()
    for param in ref_model.parameters():
        param.requires_grad_(False)

    amp_mode = str(args.amp)
    use_amp = False
    amp_dtype = torch.float32
    if device.type == "cuda" and amp_mode != "off":
        if amp_mode == "bf16" or (amp_mode == "auto" and torch.cuda.is_bf16_supported()):
            use_amp = True
            amp_dtype = torch.bfloat16
        elif amp_mode in ("fp16", "auto"):
            use_amp = True
            amp_dtype = torch.float16
    use_scaler = use_amp and amp_dtype == torch.float16
    scaler = torch.amp.GradScaler("cuda", enabled=use_scaler)

    class GrpoStepDataset(Dataset):
        """ロールアウトの (curr, goal) PNG と GRPO ターゲットを返す Dataset。"""

        def __init__(self, items: list[GrpoStepSample], target_img_size: int) -> None:
            self.items = items
            self.target_img_size = target_img_size

        def __len__(self) -> int:
            return len(self.items)

        def _load_rgb(self, path: Path) -> torch.Tensor:
            img = Image.open(path).convert("RGB")
            if img.size != (self.target_img_size, self.target_img_size):
                img = img.resize((self.target_img_size, self.target_img_size), Image.BILINEAR)
            buf = torch.frombuffer(bytearray(img.tobytes()), dtype=torch.uint8)
            return buf.view(self.target_img_size, self.target_img_size, 3).permute(2, 0, 1).float() / 255.0

        def __getitem__(self, idx: int) -> tuple[torch.Tensor, int, float, float, float]:
            item = self.items[idx]
            pair = torch.cat([self._load_rgb(item.curr_path), self._load_rgb(item.goal_path)], dim=0)
            return pair, item.action_cell, item.old_log_prob, item.advantage, item.value_target

    ds = GrpoStepDataset(samples, img_size)
    loader = DataLoader(
        ds,
        batch_size=int(args.batch_size),
        shuffle=True,
        num_workers=int(args.num_workers),
        pin_memory=(device.type == "cuda"),
        drop_last=False,
    )

    optimizer = torch.optim.AdamW(
        model.parameters(),
        lr=float(args.lr),
        weight_decay=float(args.weight_decay),
    )

    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    kl_beta = float(args.kl_beta)
    clip_eps = float(args.clip_eps)
    value_w = float(args.value_loss_weight)
    grad_accum = max(1, int(args.grad_accum))
    grad_clip = float(args.grad_clip)
    max_kl_stop = float(args.max_kl)

    print(
        f"Device: {device} (amp={amp_dtype if use_amp else 'off'}) | "
        f"init={args.init_from} | ref={ref_ckpt_path} | "
        f"kl_beta={kl_beta}, clip_eps={clip_eps}, value_w={value_w}, lr={args.lr}",
        flush=True,
    )

    history: list[dict[str, Any]] = []
    best_obj = float("inf")
    t_start = time.perf_counter()

    for epoch in range(1, int(args.epochs) + 1):
        model.train()
        optimizer.zero_grad(set_to_none=True)

        sum_total = 0.0
        sum_policy = 0.0
        sum_kl = 0.0
        sum_val = 0.0
        sum_clip_frac = 0.0
        sum_ratio = 0.0
        n_samples_ep = 0

        for step_idx, (pair_b, cell_b, old_lp_b, adv_b, val_t_b) in enumerate(loader):
            bs = pair_b.size(0)
            pair_b = pair_b.to(device, non_blocking=True)
            cell_b = cell_b.to(device, dtype=torch.long, non_blocking=True)
            old_lp_b = old_lp_b.to(device, dtype=torch.float32, non_blocking=True)
            adv_b = adv_b.to(device, dtype=torch.float32, non_blocking=True)
            val_t_b = val_t_b.to(device, dtype=torch.float32, non_blocking=True)

            with torch.no_grad():
                with torch.amp.autocast("cuda", enabled=use_amp, dtype=amp_dtype):
                    ref_logits = ref_model(pair_b)
                ref_log_probs = F.log_softmax(ref_logits.float().flatten(1), dim=1)

            with torch.amp.autocast("cuda", enabled=use_amp, dtype=amp_dtype):
                if value_w > 0.0:
                    logits, val_logits = model(pair_b, return_value=True)
                else:
                    logits = model(pair_b)
                    val_logits = None

            log_probs = F.log_softmax(logits.float().flatten(1), dim=1)
            probs = torch.exp(log_probs)

            # 1. GRPO Clipped Surrogate Policy Loss
            new_lp = log_probs.gather(1, cell_b.unsqueeze(1)).squeeze(1)
            log_ratio = torch.clamp(new_lp - old_lp_b, min=-10.0, max=10.0)
            ratio = torch.exp(log_ratio)
            surr1 = ratio * adv_b
            surr2 = torch.clamp(ratio, 1.0 - clip_eps, 1.0 + clip_eps) * adv_b
            policy_loss = -torch.min(surr1, surr2).mean()

            # 2. 全 16,384 空間セル上の厳密 KL 発散 D_KL(pi_theta || pi_ref)
            kl_per_sample = (probs * (log_probs - ref_log_probs)).sum(dim=1)
            kl_loss = kl_per_sample.mean()

            # 3. 任意で Value Head も同時に更新
            if value_w > 0.0 and val_logits is not None:
                value_loss = F.binary_cross_entropy_with_logits(val_logits.float().view(-1), val_t_b)
            else:
                value_loss = torch.zeros((), device=device)

            loss = (policy_loss + kl_beta * kl_loss + value_w * value_loss) / float(grad_accum)
            if use_scaler:
                scaler.scale(loss).backward()
            else:
                loss.backward()

            should_step = ((step_idx + 1) % grad_accum == 0) or ((step_idx + 1) == len(loader))
            if should_step:
                if use_scaler:
                    scaler.unscale_(optimizer)
                    if grad_clip > 0.0:
                        torch.nn.utils.clip_grad_norm_(model.parameters(), grad_clip)
                    scaler.step(optimizer)
                    scaler.update()
                else:
                    if grad_clip > 0.0:
                        torch.nn.utils.clip_grad_norm_(model.parameters(), grad_clip)
                    optimizer.step()
                optimizer.zero_grad(set_to_none=True)

            clipped = ((ratio < (1.0 - clip_eps)) | (ratio > (1.0 + clip_eps))).float().mean().item()
            sum_total += float((policy_loss + kl_beta * kl_loss + value_w * value_loss).item()) * bs
            sum_policy += float(policy_loss.item()) * bs
            sum_kl += float(kl_loss.item()) * bs
            sum_val += float(value_loss.item()) * bs
            sum_clip_frac += clipped * bs
            sum_ratio += float(ratio.mean().item()) * bs
            n_samples_ep += bs

        ep_total = sum_total / max(1, n_samples_ep)
        ep_policy = sum_policy / max(1, n_samples_ep)
        ep_kl = sum_kl / max(1, n_samples_ep)
        ep_val = sum_val / max(1, n_samples_ep)
        ep_clip = sum_clip_frac / max(1, n_samples_ep)
        ep_ratio = sum_ratio / max(1, n_samples_ep)

        is_best = ep_total < best_obj
        if is_best:
            best_obj = ep_total

        row = {
            "epoch": epoch,
            "total_loss": round(ep_total, 6),
            "policy_loss": round(ep_policy, 6),
            "kl_div": round(ep_kl, 6),
            "value_loss": round(ep_val, 6),
            "clip_frac": round(ep_clip, 4),
            "mean_ratio": round(ep_ratio, 4),
            "elapsed_sec": round(time.perf_counter() - t_start, 2),
        }
        history.append(row)
        print(
            f"Epoch {epoch:03d}/{args.epochs:03d} | total={ep_total:.4f} "
            f"policy={ep_policy:.4f} kl={ep_kl:.5f} val={ep_val:.4f} "
            f"clip={ep_clip:.3f} ratio={ep_ratio:.3f}"
            + (" [BEST]" if is_best else ""),
            flush=True,
        )

        ckpt = {
            "arch": "PureClickGeometryNet",
            "has_value_head": bool(value_w > 0.0 or load_info["has_value_head"]),
            "value_gamma": float(args.value_gamma),
            "model_state": model.state_dict(),
            "optimizer_state": optimizer.state_dict(),
            "scaler_state": scaler.state_dict() if use_scaler else None,
            "img_size": img_size,
            "hm_size": hm_size,
            "base_ch": base_ch,
            "epoch": epoch,
            "grpo_meta": {
                "init_from": str(args.init_from),
                "ref_checkpoint": str(ref_ckpt_path),
                "kl_beta": kl_beta,
                "clip_eps": clip_eps,
                "value_loss_weight": value_w,
                "dataset": meta,
            },
        }
        torch.save(ckpt, out_dir / "last.pt")
        if is_best:
            torch.save(ckpt, out_dir / "best.pt")
        (out_dir / "history.json").write_text(
            json.dumps(history, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

        if max_kl_stop > 0.0 and ep_kl > max_kl_stop:
            print(
                f"Early stopping GRPO at epoch {epoch}: KL divergence {ep_kl:.5f} exceeded --max-kl {max_kl_stop:.5f}",
                flush=True,
            )
            break

    print(f"GRPO training complete. Checkpoint saved to: {out_dir / 'best.pt'}", flush=True)


def main() -> None:
    """CLI引数を解析して Phase 5C GRPO 学習を実行する。"""
    parser = argparse.ArgumentParser(
        description="Phase 5C: KL-regularized GRPO trainer for PureClickGeometryNet"
    )
    parser.add_argument(
        "--rollout-dir",
        action="append",
        required=True,
        help="eval_visual_student.py --search-mode rollout の出力ディレクトリ（複数指定可）",
    )
    parser.add_argument(
        "--init-from",
        required=True,
        help="更新元となる PureClickGeometryNet チェックポイント（best.pt）",
    )
    parser.add_argument(
        "--ref-checkpoint",
        default=None,
        help="KL 正則化の参照方策チェックポイント（省略時は --init-from を参照方策として凍結使用）",
    )
    parser.add_argument(
        "--output-dir",
        default="checkpoints/pure_click_grpo",
        help="更新後チェックポイントの出力先ディレクトリ",
    )
    parser.add_argument("--epochs", type=int, default=4, help="GRPO エポック数（既定: 4）")
    parser.add_argument("--batch-size", type=int, default=16, help="ミニバッチサイズ（既定: 16）")
    parser.add_argument("--grad-accum", type=int, default=2, help="勾配蓄積ステップ数（既定: 2）")
    parser.add_argument("--lr", type=float, default=1e-5, help="学習率（破滅的忘却防止のため小さめ推奨、既定: 1e-5）")
    parser.add_argument("--weight-decay", type=float, default=1e-4, help="AdamW weight decay（既定: 1e-4）")
    parser.add_argument("--kl-beta", type=float, default=0.04, help="参照方策に対する KL ペナルティ係数 beta（既定: 0.04）")
    parser.add_argument("--clip-eps", type=float, default=0.2, help="PPO/GRPO 重要度比のクリップ幅 epsilon（既定: 0.2）")
    parser.add_argument("--adv-clip", type=float, default=3.0, help="グループ正規化アドバンテージの絶対値上限（既定: 3.0）")
    parser.add_argument("--min-reward-std", type=float, default=1e-4, help="有効グループとみなす最小報酬標準偏差（既定: 1e-4）")
    parser.add_argument("--keep-zero-std-groups", action="store_true", help="報酬分散が 0 のグループも Value Head 学習用に保持する")
    parser.add_argument("--value-loss-weight", type=float, default=0.25, help="Value Head 補助損失の重み（0で無効化、既定: 0.25）")
    parser.add_argument("--value-gamma", type=float, default=0.96, help="成功ロールアウトの割引価値ターゲット係数（既定: 0.96）")
    parser.add_argument("--grad-clip", type=float, default=1.0, help="勾配ノルム上限（既定: 1.0）")
    parser.add_argument("--max-kl", type=float, default=0.25, help="この値を超えたら早期終了する KL 上限（0で無効化、既定: 0.25）")
    parser.add_argument("--amp", choices=("auto", "bf16", "fp16", "off"), default="auto", help="混合精度モード（既定: auto）")
    parser.add_argument("--num-workers", type=int, default=4, help="DataLoader ワーカー数（既定: 4）")
    parser.add_argument("--seed", type=int, default=42, help="乱数シード（既定: 42）")
    parser.add_argument("--dry-run", action="store_true", help="学習を実行せずロールアウト統計・有効サンプル数のみ確認する")
    args = parser.parse_args()
    train_grpo(args)


if __name__ == "__main__":
    main()
