#!/usr/bin/env python3
"""
Phase 5D-2: 自律問題生成 × 探索／ロールアウト × 蒸留 × ホールドアウト監視の自己成長カリキュラムループ。

ローカル環境（Node 問題生成 + Playwright 探索／蒸留）と Colab Pro GPU（Expert Iteration / GRPO 学習）を
安全につなぐオーケストレータ。1 ラウンド実行するごとに以下を自動実行・記録する:

  1. 現在のカリキュラム段階（L1_easy -> L2_medium -> L3_hard -> L4_mixed）に応じた未知証明問題を
     `tools/generate_self_problems.mjs` で自律生成
  2. `tools/eval_visual_student.py` で探索（beam / mcts / greedy）または Phase 5C ロールアウト収集を実行
  3. 学習に一切混ぜない固定ホールドアウト集合での汎化性能を計測し、退行がないかを監視
  4. 成功・失敗軌跡を `tools/distill_trajectories.py` で剪定・蒸留し、累積プール（`distilled_pool/`）へ統合
  5. 正解率とホールドアウト非退行条件に基づき、次ラウンドのカリキュラム段階を自動昇格判定
  6. 任意で `./tools/colab_prepare.sh --skip-generate` を実行し、Colab 再学習用バンドルを作成

使い方:
  # 1) 実行計画のみ確認（Playwright・Node 実行なし）
  python tools/run_curriculum_loop.py \
      --checkpoint checkpoints/pure_click/best.pt \
      --detector-checkpoint checkpoints/theorem_detector/best.pt \
      --dry-run

  # 2) Phase 5B-3 Expert Iteration 用ラウンドを実行（Beam 探索 + 蒸留 + バンドル作成）
  python tools/run_curriculum_loop.py \
      --checkpoint checkpoints/pure_click/best.pt \
      --detector-checkpoint checkpoints/theorem_detector/best.pt \
      --search-mode beam --beam-width 4 --workers 4 \
      --holdout-dir public/drawings \
      --prepare-colab-bundle

  # 3) Phase 5C GRPO ロールアウト用ラウンドを実行
  python tools/run_curriculum_loop.py \
      --checkpoint checkpoints/pure_click_ei1/best.pt \
      --detector-checkpoint checkpoints/theorem_detector/best.pt \
      --search-mode rollout --rollout-group-size 8 --workers 4 \
      --prepare-colab-bundle
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from typing import Any
import urllib.request


ROOT_DIR = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class CurriculumStage:
    """自己成長カリキュラムの1段階を表す設定。"""

    name: str
    difficulty: str
    default_problems: int
    default_max_steps: int
    max_per_construction: int


CURRICULUM_STAGES: tuple[CurriculumStage, ...] = (
    CurriculumStage(
        name="L1_easy",
        difficulty="easy",
        default_problems=24,
        default_max_steps=40,
        max_per_construction=2,
    ),
    CurriculumStage(
        name="L2_medium",
        difficulty="medium",
        default_problems=32,
        default_max_steps=50,
        max_per_construction=2,
    ),
    CurriculumStage(
        name="L3_hard",
        difficulty="hard",
        default_problems=36,
        default_max_steps=60,
        max_per_construction=2,
    ),
    CurriculumStage(
        name="L4_mixed",
        difficulty="mixed",
        default_problems=48,
        default_max_steps=60,
        max_per_construction=2,
    ),
)

STAGE_INDEX_BY_NAME: dict[str, int] = {
    stage.name: idx for idx, stage in enumerate(CURRICULUM_STAGES)
}


def load_state(state_path: Path) -> dict[str, Any]:
    """既存のカリキュラム状態 JSON を読み込む（未作成時は初期状態を返す）。"""
    if state_path.exists():
        return json.loads(state_path.read_text(encoding="utf-8"))
    return {
        "version": 1,
        "current_stage_index": 0,
        "best_holdout_rate": None,
        "rounds": [],
    }


def save_state(state_path: Path, state: dict[str, Any]) -> None:
    """カリキュラム状態 JSON を保存する。"""
    state_path.parent.mkdir(parents=True, exist_ok=True)
    state_path.write_text(
        json.dumps(state, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def write_report(report_path: Path, state: dict[str, Any]) -> None:
    """全ラウンドの成長推移を Markdown レポートへ出力する。"""
    rounds = state.get("rounds", [])
    cur_idx = int(state.get("current_stage_index", 0))
    cur_stage = CURRICULUM_STAGES[min(max(cur_idx, 0), len(CURRICULUM_STAGES) - 1)]

    lines = [
        "# Phase 5D-2 自律カリキュラム自己成長レポート",
        "",
        f"- 現在の次ラウンド予定段階: **{cur_stage.name}** (`difficulty={cur_stage.difficulty}`)",
        f"- 累計ラウンド数: **{len(rounds)}**",
        f"- 最高ホールドアウト正解率: **{state.get('best_holdout_rate')}**",
        "",
        "| Round | Stage | Mode | Auto Solve | Auto Steps | Holdout Solve | Distilled (clean/rec/fail) | Next Stage | Note |",
        "|---:|---|---|---:|---:|---:|---|---|---|",
    ]
    for r in rounds:
        auto_str = f"{r.get('auto_proved', 0)}/{r.get('auto_total', 0)} ({r.get('auto_solve_rate', 0.0) * 100:.1f}%)"
        steps_val = r.get("auto_mean_steps")
        steps_str = f"{steps_val:.1f}" if isinstance(steps_val, (int, float)) else "-"
        if r.get("holdout_total", 0) > 0:
            hold_str = f"{r.get('holdout_proved', 0)}/{r.get('holdout_total', 0)} ({r.get('holdout_solve_rate', 0.0) * 100:.1f}%)"
        else:
            hold_str = "-"
        dist_str = (
            f"{r.get('distilled_clean_samples', 0)}/"
            f"{r.get('distilled_recovery_samples', 0)}/"
            f"{r.get('distilled_failed_value_samples', 0)}"
        )
        lines.append(
            f"| {r.get('round')} | {r.get('stage_before')} | {r.get('search_mode')} | "
            f"{auto_str} | {steps_str} | {hold_str} | {dist_str} | "
            f"{r.get('stage_after')} | {r.get('decision_reason', '')} |"
        )

    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def run_cmd(cmd: list[str], *, dry_run: bool, cwd: Path = ROOT_DIR) -> None:
    """外部コマンドを表示して実行する（dry_run 時はコマンド表示のみ）。"""
    quoted = " ".join(cmd)
    if dry_run:
        print(f"[dry-run] $ {quoted}")
        return
    print(f"$ {quoted}", flush=True)
    subprocess.run(cmd, cwd=str(cwd), check=True)


def is_url_ready(url: str, timeout: float = 1.5) -> bool:
    """指定 URL の開発サーバーが応答するか確認する。"""
    try:
        with urllib.request.urlopen(url, timeout=timeout):
            return True
    except Exception:
        return False


def summarize_eval_dir(eval_dir: Path) -> dict[str, Any]:
    """eval_visual_student.py が出力した summary.json / rollouts_index.json を集計する。"""
    summary_path = eval_dir / "summary.json"
    out: dict[str, Any] = {
        "total": 0,
        "proved": 0,
        "solve_rate": 0.0,
        "mean_steps": None,
        "rollout_groups": 0,
    }
    if summary_path.exists():
        data = json.loads(summary_path.read_text(encoding="utf-8"))
        rows = data.get("results") or []
        total = int(data.get("total", len(rows)))
        proved = int(data.get("proved_count", sum(1 for r in rows if r.get("proved"))))
        proved_steps = [float(r["steps"]) for r in rows if r.get("proved") and isinstance(r.get("steps"), (int, float))]
        out["total"] = total
        out["proved"] = proved
        out["solve_rate"] = round(proved / max(1, total), 4) if total > 0 else 0.0
        out["mean_steps"] = round(sum(proved_steps) / len(proved_steps), 2) if proved_steps else None

    rollout_index_path = eval_dir / "rollouts_index.json"
    if rollout_index_path.exists():
        r_data = json.loads(rollout_index_path.read_text(encoding="utf-8"))
        groups = r_data.get("groups") or []
        out["rollout_groups"] = len(groups)
    return out


def summarize_distill_dir(distill_dir: Path) -> dict[str, int]:
    """distill_trajectories.py が出力した distill_summary.json を集計する。"""
    summary_path = distill_dir / "distill_summary.json"
    if not summary_path.exists():
        return {
            "clean_episodes": 0,
            "clean_samples": 0,
            "recovery_samples": 0,
            "failed_value_samples": 0,
        }
    data = json.loads(summary_path.read_text(encoding="utf-8"))
    return {
        "clean_episodes": int(data.get("clean_episodes", 0)),
        "clean_samples": int(data.get("clean_samples", 0)),
        "recovery_samples": int(data.get("recovery_samples", 0)),
        "failed_value_samples": int(data.get("failed_value_samples", 0)),
    }


def merge_round_distilled_into_pool(
    round_num: int,
    round_distill_dir: Path,
    pool_dir: Path,
    *,
    dry_run: bool,
) -> int:
    """
    1 ラウンド分の蒸留済みエピソードディレクトリ（workspace_samples.json を含む各サブディレクトリ）を
    累積プール pool_dir へラウンド接頭辞付きで統合する。
    """
    if dry_run:
        print(f"[dry-run] Merge distilled episodes: {round_distill_dir} -> {pool_dir}")
        return 0
    if not round_distill_dir.exists():
        return 0
    pool_dir.mkdir(parents=True, exist_ok=True)
    copied = 0
    prefix = f"r{round_num:03d}_"
    for sample_file in sorted(round_distill_dir.rglob("workspace_samples.json")):
        ep_dir = sample_file.parent
        rel_ep = ep_dir.relative_to(round_distill_dir)
        dest_dir = pool_dir / f"{prefix}{rel_ep.as_posix().replace('/', '__')}"
        if dest_dir.exists():
            shutil.rmtree(dest_dir)
        shutil.copytree(ep_dir, dest_dir)
        copied += 1
    return copied


def decide_next_stage(
    current_stage_index: int,
    auto_solve_rate: float,
    auto_total: int,
    promote_threshold: float,
    holdout_solve_rate: float | None,
    best_holdout_rate: float | None,
    max_holdout_drop: float,
) -> tuple[int, bool, bool, str]:
    """
    自動生成問題の正解率とホールドアウト非退行条件から次ラウンドのカリキュラム段階を決定する。

    戻り値: (next_stage_index, promoted, holdout_regressed, reason)
    """
    holdout_regressed = False
    if holdout_solve_rate is not None and best_holdout_rate is not None:
        if holdout_solve_rate < best_holdout_rate - max_holdout_drop:
            holdout_regressed = True

    if auto_total <= 0:
        return current_stage_index, False, holdout_regressed, "no evaluated auto problems"

    if holdout_regressed:
        drop = (best_holdout_rate or 0.0) - (holdout_solve_rate or 0.0)
        return (
            current_stage_index,
            False,
            True,
            f"holdout regressed by {drop * 100:.1f}pt (> {max_holdout_drop * 100:.1f}pt); staying at stage",
        )

    if auto_solve_rate >= promote_threshold:
        if current_stage_index < len(CURRICULUM_STAGES) - 1:
            next_idx = current_stage_index + 1
            return (
                next_idx,
                True,
                False,
                f"solve_rate {auto_solve_rate * 100:.1f}% >= {promote_threshold * 100:.1f}% -> promote to {CURRICULUM_STAGES[next_idx].name}",
            )
        return (
            current_stage_index,
            False,
            False,
            f"solve_rate {auto_solve_rate * 100:.1f}% at max stage {CURRICULUM_STAGES[current_stage_index].name}",
        )

    return (
        current_stage_index,
        False,
        False,
        f"solve_rate {auto_solve_rate * 100:.1f}% < {promote_threshold * 100:.1f}%; continuing stage",
    )


def print_next_colab_instructions(
    round_num: int,
    search_mode: str,
    pool_dir: Path,
    eval_auto_dir: Path,
    checkpoint: str,
) -> None:
    """Colab Pro GPU で次フェーズの学習を回すための設定ガイドを表示する。"""
    print("\n=== Next Step on Colab Pro (tools/colab_train.ipynb) ===")
    if search_mode == "rollout":
        rel_roll = os.path.relpath(eval_auto_dir, ROOT_DIR)
        print("  RUN_DETECTOR = False")
        print("  RUN_PURE_CLICK = False")
        print("  RUN_GRPO = True")
        print(f"  GRPO_ROLLOUTS_DIR = {rel_roll!r}")
        print(f"  GRPO_OUT_SUBDIR = 'pure_click_grpo_r{round_num:03d}'")
    else:
        rel_pool = os.path.relpath(pool_dir, ROOT_DIR)
        print("  RUN_DETECTOR = False")
        print("  RUN_PURE_CLICK = True")
        print("  RUN_GRPO = False")
        print("  PURE_CLICK_NO_HINTS = True")
        print(f"  PURE_CLICK_EXTRA_DATASET_DIR = {rel_pool!r}")
        print(f"  PURE_CLICK_OUT_SUBDIR = 'pure_click_ei_r{round_num:03d}'")
        print(f"  PURE_CLICK_INIT_FROM = '/content/drive/MyDrive/sakuzu/{checkpoint}'")


def run_curriculum_round(args: argparse.Namespace) -> None:
    """Phase 5D-2 自己成長カリキュラムの1ラウンドを実行する。"""
    work_dir = Path(args.work_dir).resolve()
    state_path = work_dir / "curriculum_state.json"
    report_path = work_dir / "curriculum_report.md"
    pool_dir = work_dir / "distilled_pool"

    state = load_state(state_path)
    prev_rounds = state.get("rounds", [])
    round_num = int(args.round) if args.round is not None else (len(prev_rounds) + 1)

    if args.stage is not None:
        stage_idx = STAGE_INDEX_BY_NAME[args.stage]
    else:
        stage_idx = int(state.get("current_stage_index", 0))
        stage_idx = min(max(stage_idx, 0), len(CURRICULUM_STAGES) - 1)

    stage = CURRICULUM_STAGES[stage_idx]
    problems_count = int(args.problems_per_round) if args.problems_per_round is not None else stage.default_problems
    max_steps = int(args.max_steps) if args.max_steps is not None else stage.default_max_steps
    round_seed = int(args.seed) + round_num * 1000

    round_dir = work_dir / f"round_{round_num:03d}"
    problems_dir = round_dir / "problems"
    eval_auto_dir = round_dir / "eval_auto"
    eval_holdout_dir = round_dir / "eval_holdout"
    distilled_round_dir = round_dir / "distilled"

    print(
        f"=== Phase 5D-2 Curriculum Round {round_num:03d} | stage={stage.name} "
        f"(difficulty={stage.difficulty}, problems={problems_count}, search={args.search_mode}) ==="
    )

    # 開発サーバーの存在確認（--dry-run 時は不要）
    vite_proc: subprocess.Popen[Any] | None = None
    if not args.dry_run and not is_url_ready(args.url):
        if args.auto_vite:
            print(f"[curriculum] Starting temporary Vite server for {args.url} ...")
            vite_log = work_dir / "vite.log"
            work_dir.mkdir(parents=True, exist_ok=True)
            log_fp = vite_log.open("wb")
            vite_proc = subprocess.Popen(
                ["npm", "run", "dev", "--", "--host", "127.0.0.1", "--port", "5173"],
                cwd=str(ROOT_DIR),
                stdout=log_fp,
                stderr=subprocess.STDOUT,
            )
            ready = False
            for _ in range(40):
                if is_url_ready(args.url, timeout=1.0):
                    ready = True
                    break
                time.sleep(0.5)
            if not ready:
                vite_proc.terminate()
                raise RuntimeError(f"Vite server did not become ready at {args.url}. See {vite_log}")
        else:
            raise RuntimeError(
                f"Dev server is not reachable at {args.url}. "
                "Start `npm run dev` first or pass --auto-vite."
            )

    try:
        # 任意: 自動生成ホールドアウト集合を初回だけ固定生成
        holdout_dir: Path | None = Path(args.holdout_dir).resolve() if args.holdout_dir else None
        if not args.skip_holdout and holdout_dir is None and args.init_holdout_count > 0:
            holdout_dir = work_dir / "holdout_auto"
            if not holdout_dir.exists() or not any(holdout_dir.rglob("*.json")):
                holdout_cmd = [
                    "node", "tools/generate_self_problems.mjs",
                    "--mode", args.gen_mode,
                    "--count", str(args.init_holdout_count),
                    "--difficulty", "mixed",
                    "--seed", str(int(args.seed) + 900000),
                    "--jobs", str(args.gen_jobs),
                    "--output-dir", str(holdout_dir),
                ]
                run_cmd(holdout_cmd, dry_run=args.dry_run)

        # 1. 自律問題生成（Phase 5D-1）
        if not args.skip_generate:
            gen_cmd = [
                "node", "tools/generate_self_problems.mjs",
                "--mode", args.gen_mode,
                "--count", str(problems_count),
                "--difficulty", stage.difficulty,
                "--seed", str(round_seed),
                "--max-per-construction", str(stage.max_per_construction),
                "--jobs", str(args.gen_jobs),
                "--output-dir", str(problems_dir),
            ]
            run_cmd(gen_cmd, dry_run=args.dry_run)

        problems_generated = len(list(problems_dir.rglob("*.json"))) if problems_dir.exists() else (
            problems_count if args.dry_run else 0
        )

        # 2. 探索 / ロールアウト実行（Phase 5B / 5C）
        eval_cmd = [
            sys.executable, "tools/eval_visual_student.py",
            "--url", args.url,
            "--drawing", str(problems_dir),
            "--drawings-root", args.drawings_root,
            "--checkpoint", str(args.checkpoint),
            "--output", str(eval_auto_dir),
            "--max-steps", str(max_steps),
            "--search-mode", args.search_mode,
            "--workers", str(args.workers),
            "--seed", str(round_seed),
        ]
        if args.detector_checkpoint:
            eval_cmd += [
                "--detector-checkpoint", str(args.detector_checkpoint),
                "--auto-theorem-detect",
                "--auto-detect-threshold", str(args.auto_detect_threshold),
            ]
        else:
            eval_cmd += ["--oracle-theorem-detect"]

        if args.search_mode in ("beam", "mcts"):
            eval_cmd += [
                "--beam-width", str(args.beam_width),
                "--branch-k", str(args.branch_k),
                "--max-expansions", str(args.max_expansions),
                "--value-weight", str(args.value_weight),
                "--no-save-images",
            ]
        elif args.search_mode == "greedy":
            eval_cmd += ["--no-save-images"]
        elif args.search_mode == "rollout":
            eval_cmd += [
                "--rollout-group-size", str(args.rollout_group_size),
                "--rollout-temperature", str(args.rollout_temperature),
                "--rollout-top-k", str(args.rollout_top_k),
            ]

        run_cmd(eval_cmd, dry_run=args.dry_run)
        auto_stats = summarize_eval_dir(eval_auto_dir) if not args.dry_run else {
            "total": problems_count,
            "proved": 0,
            "solve_rate": 0.0,
            "mean_steps": None,
            "rollout_groups": 0,
        }

        # 3. 固定ホールドアウト監視（真の幾何汎化チェック）
        holdout_stats: dict[str, Any] = {
            "total": 0,
            "proved": 0,
            "solve_rate": None,
            "mean_steps": None,
        }
        if not args.skip_holdout and holdout_dir is not None:
            hold_cmd = [
                sys.executable, "tools/eval_visual_student.py",
                "--url", args.url,
                "--drawing", str(holdout_dir),
                "--drawings-root", args.drawings_root,
                "--checkpoint", str(args.checkpoint),
                "--output", str(eval_holdout_dir),
                "--max-steps", str(args.holdout_max_steps),
                "--search-mode", args.holdout_search_mode,
                "--workers", str(args.workers),
                "--no-save-images",
            ]
            if args.detector_checkpoint:
                hold_cmd += [
                    "--detector-checkpoint", str(args.detector_checkpoint),
                    "--auto-theorem-detect",
                    "--auto-detect-threshold", str(args.auto_detect_threshold),
                ]
            else:
                hold_cmd += ["--oracle-theorem-detect"]
            if args.holdout_search_mode in ("beam", "mcts"):
                hold_cmd += [
                    "--beam-width", str(args.beam_width),
                    "--branch-k", str(args.branch_k),
                    "--max-expansions", str(args.max_expansions),
                    "--value-weight", str(args.value_weight),
                ]
            run_cmd(hold_cmd, dry_run=args.dry_run)
            if not args.dry_run:
                holdout_stats = summarize_eval_dir(eval_holdout_dir)

        # 4. 成功・失敗軌跡の自動剪定＆蒸留（Expert Iteration プール還流）
        distill_stats = {
            "clean_episodes": 0,
            "clean_samples": 0,
            "recovery_samples": 0,
            "failed_value_samples": 0,
        }
        should_distill = (not args.skip_distill) and (args.search_mode != "rollout" or args.force_distill)
        if should_distill:
            distill_cmd = [
                sys.executable, "tools/distill_trajectories.py",
                "--eval-dir", str(eval_auto_dir),
                "--output", str(distilled_round_dir),
                "--url", args.url,
                "--drawings-root", args.drawings_root,
                "--extra-drawings-root", str(problems_dir),
                "--overwrite",
            ]
            run_cmd(distill_cmd, dry_run=args.dry_run)
            if not args.dry_run:
                distill_stats = summarize_distill_dir(distilled_round_dir)
                merged = merge_round_distilled_into_pool(
                    round_num,
                    distilled_round_dir,
                    pool_dir,
                    dry_run=False,
                )
                print(f"[curriculum] Merged {merged} distilled episodes into {pool_dir}")
            else:
                merge_round_distilled_into_pool(round_num, distilled_round_dir, pool_dir, dry_run=True)

        # 5. 次ラウンド段階の自動昇格判定と状態保存
        prev_best_holdout = state.get("best_holdout_rate")
        cur_holdout_rate = holdout_stats["solve_rate"] if holdout_stats["total"] > 0 else None
        next_stage_idx, promoted, holdout_regressed, reason = decide_next_stage(
            current_stage_index=stage_idx,
            auto_solve_rate=float(auto_stats["solve_rate"]),
            auto_total=int(auto_stats["total"]),
            promote_threshold=float(args.promote_threshold),
            holdout_solve_rate=cur_holdout_rate,
            best_holdout_rate=prev_best_holdout,
            max_holdout_drop=float(args.max_holdout_drop),
        )

        if not args.dry_run:
            if cur_holdout_rate is not None:
                if prev_best_holdout is None or cur_holdout_rate > prev_best_holdout:
                    state["best_holdout_rate"] = cur_holdout_rate
            state["current_stage_index"] = next_stage_idx
            round_record = {
                "round": round_num,
                "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "stage_before": stage.name,
                "stage_after": CURRICULUM_STAGES[next_stage_idx].name,
                "difficulty": stage.difficulty,
                "gen_mode": args.gen_mode,
                "seed": round_seed,
                "checkpoint": str(args.checkpoint),
                "detector_checkpoint": str(args.detector_checkpoint) if args.detector_checkpoint else None,
                "search_mode": args.search_mode,
                "problems_dir": str(problems_dir),
                "problems_generated": problems_generated,
                "eval_auto_dir": str(eval_auto_dir),
                "auto_total": auto_stats["total"],
                "auto_proved": auto_stats["proved"],
                "auto_solve_rate": auto_stats["solve_rate"],
                "auto_mean_steps": auto_stats["mean_steps"],
                "rollout_groups": auto_stats["rollout_groups"],
                "holdout_dir": str(holdout_dir) if holdout_dir else None,
                "holdout_eval_dir": str(eval_holdout_dir) if holdout_dir else None,
                "holdout_total": holdout_stats["total"],
                "holdout_proved": holdout_stats["proved"],
                "holdout_solve_rate": cur_holdout_rate,
                "holdout_mean_steps": holdout_stats["mean_steps"],
                "holdout_regressed": holdout_regressed,
                "distilled_dir": str(distilled_round_dir) if should_distill else None,
                "distilled_clean_episodes": distill_stats["clean_episodes"],
                "distilled_clean_samples": distill_stats["clean_samples"],
                "distilled_recovery_samples": distill_stats["recovery_samples"],
                "distilled_failed_value_samples": distill_stats["failed_value_samples"],
                "promoted": promoted,
                "decision_reason": reason,
            }
            state.setdefault("rounds", []).append(round_record)
            save_state(state_path, state)
            write_report(report_path, state)
            print(
                f"\n[curriculum] Round {round_num:03d} complete: "
                f"auto={auto_stats['proved']}/{auto_stats['total']} ({auto_stats['solve_rate'] * 100:.1f}%) | "
                f"next_stage={CURRICULUM_STAGES[next_stage_idx].name} ({reason})"
            )
            print(f"[curriculum] State saved : {state_path}")
            print(f"[curriculum] Report saved: {report_path}")
        else:
            print(
                f"\n[dry-run] Round {round_num:03d} plan complete "
                f"(stage={stage.name}, next_check_threshold={args.promote_threshold:.2f}, "
                f"state={state_path})"
            )

        # 6. 任意: Colab 再学習バンドル作成
        if args.prepare_colab_bundle:
            bundle_cmd = [
                "./tools/colab_prepare.sh",
                "--skip-generate",
            ]
            if should_distill:
                bundle_cmd += ["--distilled-dir", os.path.relpath(pool_dir, ROOT_DIR)]
            if args.search_mode == "rollout":
                bundle_cmd += ["--rollouts-dir", os.path.relpath(eval_auto_dir, ROOT_DIR)]
            run_cmd(bundle_cmd, dry_run=args.dry_run)

        print_next_colab_instructions(
            round_num=round_num,
            search_mode=args.search_mode,
            pool_dir=pool_dir,
            eval_auto_dir=eval_auto_dir,
            checkpoint=str(args.checkpoint),
        )
    finally:
        if vite_proc is not None and vite_proc.poll() is None:
            print("[curriculum] Stopping temporary Vite server...")
            vite_proc.terminate()
            try:
                vite_proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                vite_proc.kill()


def build_parser() -> argparse.ArgumentParser:
    """CLI 引数パーサーを構築する。"""
    parser = argparse.ArgumentParser(
        description="Phase 5D-2: Autonomous curriculum self-growth loop orchestrator"
    )
    parser.add_argument("--work-dir", default="curriculum_runs/default", help="カリキュラム状態・各ラウンド出力先（既定: curriculum_runs/default）")
    parser.add_argument("--checkpoint", required=True, help="通常モードAIチェックポイント（best.pt）")
    parser.add_argument("--detector-checkpoint", default=None, help="定理適用モードAIチェックポイント（best.pt）")
    parser.add_argument("--url", default="http://127.0.0.1:5173/plane/", help="作図アプリの URL")
    parser.add_argument("--drawings-root", default="public/drawings", help="定理 JSON ルートディレクトリ")
    parser.add_argument("--auto-vite", action="store_true", help="開発サーバー未起動時に Vite を一時自動起動する")

    parser.add_argument("--round", type=int, default=None, help="ラウンド番号を明示指定（省略時は状態JSONから自動採番）")
    parser.add_argument(
        "--stage",
        choices=tuple(STAGE_INDEX_BY_NAME.keys()),
        default=None,
        help="カリキュラム段階を明示指定（省略時は curriculum_state.json に従う）",
    )
    parser.add_argument("--problems-per-round", type=int, default=None, help="1ラウンドあたり生成する未知問題数（省略時は段階既定値）")
    parser.add_argument("--max-steps", type=int, default=None, help="自動生成問題の最大ステップ数（省略時は段階既定値）")
    parser.add_argument("--seed", type=int, default=42, help="乱数基準シード（既定: 42）")
    parser.add_argument(
        "--gen-mode",
        choices=("template", "random-graph", "hybrid"),
        default="template",
        help="自律問題生成モード（template / random-graph / hybrid、既定: template）",
    )
    parser.add_argument("--gen-jobs", type=int, default=4, help="問題生成 Node ワーカー数（既定: 4）")
    parser.add_argument("--workers", type=int, default=4, help="Playwright 評価／ロールアウト並列ワーカー数（既定: 4）")

    parser.add_argument(
        "--search-mode",
        choices=("beam", "mcts", "greedy", "rollout"),
        default="beam",
        help="自動生成問題に対する探索／収集モード（既定: beam）",
    )
    parser.add_argument("--beam-width", type=int, default=4, help="Beam 探索幅（既定: 4）")
    parser.add_argument("--branch-k", type=int, default=4, help="分岐候補数 Top-K（既定: 4）")
    parser.add_argument("--max-expansions", type=int, default=120, help="最大ノード展開数（既定: 120）")
    parser.add_argument("--value-weight", type=float, default=2.0, help="Value Head 重み（既定: 2.0）")
    parser.add_argument("--auto-detect-threshold", type=float, default=0.55, help="定理自動検出閾値（既定: 0.55）")
    parser.add_argument("--rollout-group-size", type=int, default=8, help="rollout モードの1問あたり本数 G（既定: 8）")
    parser.add_argument("--rollout-temperature", type=float, default=0.8, help="rollout モードの温度（既定: 0.8）")
    parser.add_argument("--rollout-top-k", type=int, default=6, help="rollout モードの Top-K（既定: 6）")

    parser.add_argument("--holdout-dir", default=None, help="汎化監視用ホールドアウト問題ディレクトリ（例: public/drawings）")
    parser.add_argument("--init-holdout-count", type=int, default=16, help="--holdout-dir 未指定時に初回だけ固定生成する自動ホールドアウト問題数（既定: 16、0で無効）")
    parser.add_argument("--holdout-search-mode", choices=("greedy", "beam", "mcts"), default="greedy", help="ホールドアウト評価モード（既定: greedy）")
    parser.add_argument("--holdout-max-steps", type=int, default=60, help="ホールドアウト評価の最大ステップ数（既定: 60）")
    parser.add_argument("--promote-threshold", type=float, default=0.65, help="次段階へ昇格する自動問題正解率閾値（既定: 0.65）")
    parser.add_argument("--max-holdout-drop", type=float, default=0.05, help="退行とみなすホールドアウト正解率低下幅（既定: 0.05）")

    parser.add_argument("--skip-generate", action="store_true", help="問題生成をスキップして既存 problems/ を使う")
    parser.add_argument("--skip-holdout", action="store_true", help="ホールドアウト監視をスキップする")
    parser.add_argument("--skip-distill", action="store_true", help="蒸留とプール統合をスキップする")
    parser.add_argument("--force-distill", action="store_true", help="rollout モード時でも蒸留を強制実行する")
    parser.add_argument("--prepare-colab-bundle", action="store_true", help="ラウンド終了後に ./tools/colab_prepare.sh --skip-generate を実行する")
    parser.add_argument("--dry-run", action="store_true", help="外部ツールを実行せず全コマンド計画のみ確認する")
    return parser


def main() -> None:
    """エントリポイント。"""
    parser = build_parser()
    args = parser.parse_args()
    run_curriculum_round(args)


if __name__ == "__main__":
    main()
