#!/usr/bin/env python3
"""
Step AZ-4: 1 クリック適応 Backplay × AlphaZero 反復オーケストレータ。

AZ-1（1 クリック展開トレース / Backplay 開始）、AZ-2（統合 MCTS・置換表・定理分岐・訪問分布 π_MCTS）、
AZ-3（多峰性 π_MCTS 蒸留・定理 AI 協調フィードバック）を 1 本の適応カリキュラム反復ループへ統合する。

1 ラウンドの処理フロー:
  1. backplay_state.json に基づき、問題ごとの現在フロンティア n_i の実行計画（backplay_plan.json）と
     累積混合復習枠（[1, n_i - 1]）の計画（backplay_review_plan.json）を生成
  2. eval_visual_student.py（mcts / beam / rollout / greedy）でフロンティア探索（＋復習探索）を並列実行
  3. distill_trajectories.py（--use-mcts-policy, --export-theorem-feedback）で
     通常 AI 向け多峰性蒸留データと定理 AI 向け正例／探索ハードネガティブを抽出し累積プールへ統合
  4. （--run-train 指定時）PureClickGeometryNet（蒸留 / KL-GRPO）および TheoremDetectorNet（協調微調整）を更新
  5. （--holdout-dir 指定時）固定ホールドアウト集合でのフル証明評価を実行し、大幅退行時は更新をロールバック
  6. 問題ごとの成功率に基づき current_n を自動昇格（>= 0.80）／降格（< 0.20 が 2 連続）し、
     backplay_state.json と round_summary.json を永続保存

使い方:
  # 1) 実行計画・コマンドのみ確認（Playwright・GPU 不要）
  python tools/run_alphazero_backplay.py \
      --trace-dir backplay_traces \
      --drawing public/drawings \
      --checkpoint checkpoints/pure_click/best.pt \
      --detector-checkpoint checkpoints/theorem_detector/best.pt \
      --work-dir az_runs/exp1 --dry-run

  # 2) ローカル／Colab で 1 ラウンド実行（探索＋蒸留＋n_i 更新のみ、学習は別バッチ）
  python tools/run_alphazero_backplay.py \
      --trace-dir backplay_traces \
      --drawing public/drawings \
      --checkpoint checkpoints/pure_click/best.pt \
      --detector-checkpoint checkpoints/theorem_detector/best.pt \
      --search-mode mcts --workers 6 \
      --work-dir az_runs/exp1 --rounds 1

  # 3) Colab Pro GPU 上で探索 → 蒸留 → 両モデル協調学習 → ホールドアウト監視まで完全反復
  python tools/run_alphazero_backplay.py \
      --trace-dir backplay_traces \
      --drawing public/drawings \
      --checkpoint checkpoints/pure_click/best.pt \
      --detector-checkpoint checkpoints/theorem_detector/best.pt \
      --base-dataset-dir dataset_workspace \
      --template-dir theorem_templates \
      --holdout-dir public/drawings \
      --search-mode mcts --workers 6 --run-train --rounds 3 \
      --work-dir /content/drive/MyDrive/sakuzu/az_runs/exp1
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import random
import shutil
import subprocess
import sys
import time
from typing import Any
import unicodedata


ROOT_DIR = Path(__file__).resolve().parent.parent


def _norm_nfc(text: str) -> str:
    """パスや定理名の比較用に Unicode NFC 正規化＋スラッシュ統一を行う。"""
    return unicodedata.normalize("NFC", text.replace("\\", "/").strip("/"))


def iso_now() -> str:
    """現在時刻を UTC ISO8601 文字列で返す。"""
    return datetime.now(timezone.utc).isoformat()


def run_cmd_stream(cmd: list[str], cwd: Path, dry_run: bool = False) -> None:
    """サブプロセスを実行し、標準出力をリアルタイムに流す。"""
    print("$ " + " ".join(cmd), flush=True)
    if dry_run:
        return
    proc = subprocess.Popen(
        cmd,
        cwd=str(cwd),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    assert proc.stdout is not None
    for line in proc.stdout:
        print(line, end="", flush=True)
    rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"Command failed (exit={rc}): {' '.join(cmd)}")


def load_initial_solved_keys(initial_eval_path: Path | None) -> set[str]:
    """初期フル評価 summary.json から既に完全証明できている問題のキー集合を読み込む。"""
    if initial_eval_path is None or not initial_eval_path.exists():
        return set()
    data = json.loads(initial_eval_path.read_text(encoding="utf-8"))
    solved: set[str] = set()
    for row in data.get("results") or []:
        if row.get("proved"):
            if row.get("relative_path"):
                solved.add(str(row["relative_path"]).replace("\\", "/"))
            if row.get("theorem"):
                solved.add(str(row["theorem"]))
    return solved


def load_or_init_state(
    state_path: Path,
    trace_dir: Path,
    *,
    checkpoint: str,
    detector_checkpoint: str | None,
    initial_n: int,
    allow_invalid_traces: bool,
    initial_solved_keys: set[str],
    theorem_filter: str | None,
) -> dict[str, Any]:
    """
    backplay_state.json を読み込むか新規初期化する。
    既存状態がある場合も traces_index.json と同期し、新しく追加された問題（exercises 等）の
    自動登録と、単一入力→複数入力移行時のネームスペース付きキー移行（drawings/...）を行う。
    """
    index_path = trace_dir / "traces_index.json"
    idx_rows: list[dict[str, Any]] = []
    if index_path.exists():
        idx_data = json.loads(index_path.read_text(encoding="utf-8"))
        idx_rows = list(idx_data.get("traces") or [])
    kw = theorem_filter.replace("\\", "/") if theorem_filter else None

    if state_path.exists():
        state = json.loads(state_path.read_text(encoding="utf-8"))
        if not state.get("current_checkpoint"):
            state["current_checkpoint"] = checkpoint
        if state.get("current_detector_checkpoint") is None and detector_checkpoint:
            state["current_detector_checkpoint"] = detector_checkpoint

        if idx_rows:
            problems: dict[str, dict[str, Any]] = state.setdefault("problems", {})
            existing_by_nfc = {_norm_nfc(k): k for k in list(problems.keys())}
            migrated = 0
            added = 0
            for row in idx_rows:
                rel = _norm_nfc(str(row.get("relative_path") or ""))
                stem = str(row.get("theorem_name") or Path(rel).stem)
                total_clicks = int(row.get("total_clicks", 0))
                is_valid = bool(row.get("valid", False))
                if not rel or total_clicks <= 0:
                    continue
                if (not allow_invalid_traces) and (not is_valid):
                    continue
                if kw and (kw not in rel and kw not in stem):
                    continue

                if rel in existing_by_nfc:
                    orig_key = existing_by_nfc[rel]
                    problems[orig_key]["trace_file"] = str(row.get("trace_file") or problems[orig_key].get("trace_file") or "")
                    problems[orig_key]["total_clicks"] = total_clicks
                    continue

                # 単一入力 (00_公理/...) から複数入力 (drawings/00_公理/...) へのキー移行を自動引き継ぎ
                legacy_key: str | None = None
                if rel.startswith("drawings/"):
                    stripped = _norm_nfc(rel[len("drawings/"):])
                    legacy_key = existing_by_nfc.get(stripped)
                if legacy_key is not None and legacy_key in problems:
                    rec = problems.pop(legacy_key)
                    rec["problem_id"] = rel
                    rec["trace_file"] = str(row.get("trace_file") or rec.get("trace_file") or "")
                    rec["total_clicks"] = total_clicks
                    rec["current_n"] = max(1, min(total_clicks, int(rec.get("current_n", 1))))
                    problems[rel] = rec
                    existing_by_nfc[rel] = rel
                    migrated += 1
                    continue

                already_solved = (rel in initial_solved_keys) or (stem in initial_solved_keys)
                start_n = total_clicks if already_solved else max(1, min(total_clicks, int(initial_n)))
                problems[rel] = {
                    "problem_id": rel,
                    "theorem_name": stem,
                    "trace_file": str(row.get("trace_file") or ""),
                    "trace_valid": is_valid,
                    "total_clicks": total_clicks,
                    "current_n": start_n,
                    "streak_fail": 0,
                    "streak_pass_100": 0,
                    "solved_full": already_solved,
                    "history": [],
                }
                existing_by_nfc[rel] = rel
                added += 1

            if migrated > 0 or added > 0:
                state["trace_dir"] = str(trace_dir)
                state["updated_at"] = iso_now()
                state_path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
                print(
                    f"[AZ-4] Synced traces_index into state: migrated={migrated}, added={added} new problems "
                    f"(total={len(problems)})",
                    flush=True,
                )
        return state

    if not index_path.exists():
        raise SystemExit(
            f"traces_index.json が見つかりません: {index_path}\n"
            "先に tools/build_backplay_traces.py を実行してください。"
        )

    problems = {}
    for row in idx_rows:
        rel = _norm_nfc(str(row.get("relative_path") or ""))
        stem = str(row.get("theorem_name") or Path(rel).stem)
        total_clicks = int(row.get("total_clicks", 0))
        is_valid = bool(row.get("valid", False))
        if not rel or total_clicks <= 0:
            continue
        if (not allow_invalid_traces) and (not is_valid):
            continue
        if kw and (kw not in rel and kw not in stem):
            continue

        already_solved = (rel in initial_solved_keys) or (stem in initial_solved_keys)
        start_n = total_clicks if already_solved else max(1, min(total_clicks, int(initial_n)))
        problems[rel] = {
            "problem_id": rel,
            "theorem_name": stem,
            "trace_file": str(row.get("trace_file") or ""),
            "trace_valid": is_valid,
            "total_clicks": total_clicks,
            "current_n": start_n,
            "streak_fail": 0,
            "streak_pass_100": 0,
            "solved_full": already_solved,
            "history": [],
        }

    if not problems:
        raise SystemExit(f"Backplay 対象問題が 0 件です（trace_dir={trace_dir}）。")

    state = {
        "version": 1,
        "created_at": iso_now(),
        "updated_at": iso_now(),
        "round": 0,
        "trace_dir": str(trace_dir),
        "initial_checkpoint": checkpoint,
        "current_checkpoint": checkpoint,
        "initial_detector_checkpoint": detector_checkpoint,
        "current_detector_checkpoint": detector_checkpoint,
        "best_holdout_rate": None,
        "problems": problems,
        "rounds_history": [],
    }
    state_path.parent.mkdir(parents=True, exist_ok=True)
    state_path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    return state


def compute_progress_stats(problems: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """全問題の平均進行率・平均 n・フル攻略件数を集計する。"""
    total = len(problems)
    if total == 0:
        return {"total_problems": 0, "avg_progress": 0.0, "avg_n": 0.0, "solved_full_count": 0}
    ratios = [
        min(1.0, float(p["current_n"]) / float(max(1, int(p["total_clicks"]))))
        for p in problems.values()
    ]
    avg_n = sum(int(p["current_n"]) for p in problems.values()) / total
    solved_full = sum(1 for p in problems.values() if bool(p.get("solved_full", False)))
    return {
        "total_problems": total,
        "avg_progress": round(sum(ratios) / total, 4),
        "avg_n": round(avg_n, 2),
        "solved_full_count": solved_full,
    }


def _norm_rel_nfc(rel: Path) -> Path:
    """相対パスの各要素を Unicode NFC に正規化して返す。"""
    if not rel.parts:
        return rel
    return Path(*[unicodedata.normalize("NFC", part) for part in rel.parts])


def merge_directory_tree(src_dir: Path, dst_dir: Path) -> int:
    """src_dir 配下のサブディレクトリ（エピソード単位）を dst_dir へ非破壊マージし、追加件数を返す。"""
    if not src_dir.exists():
        return 0
    dst_dir.mkdir(parents=True, exist_ok=True)
    copied = 0
    for marker_name in ("workspace_samples.json", "theorem_detections.json", "theorem_hard_negatives.json"):
        for mf in sorted(src_dir.rglob(marker_name)):
            ep_src = mf.parent
            rel = _norm_rel_nfc(ep_src.relative_to(src_dir))
            ep_dst = dst_dir / rel
            if ep_dst.exists():
                shutil.rmtree(ep_dst)
            ep_dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copytree(ep_src, ep_dst)
            copied += 1
    return copied


def build_eval_command(
    *,
    url: str,
    drawing_paths: list[str] | str,
    drawings_root: str,
    checkpoint: str,
    detector_checkpoint: str | None,
    output_dir: Path,
    search_mode: str,
    workers: int,
    max_steps: int,
    seed: int,
    args: argparse.Namespace,
    trace_dir: Path | None = None,
    plan_path: Path | None = None,
    theorem_filter: str | None = None,
    no_save_images: bool = True,
) -> list[str]:
    """eval_visual_student.py 実行コマンドを組み立てる。"""
    d_list = [drawing_paths] if isinstance(drawing_paths, str) else list(drawing_paths)
    cmd = [
        sys.executable, "-u", "tools/eval_visual_student.py",
        "--url", url,
    ]
    for dp in d_list:
        cmd += ["--drawing", str(dp)]
    cmd += [
        "--drawings-root", drawings_root,
        "--checkpoint", checkpoint,
        "--output", str(output_dir),
        "--max-steps", str(max_steps),
        "--search-mode", search_mode,
        "--workers", str(workers),
        "--seed", str(seed),
    ]
    if trace_dir is not None and plan_path is not None:
        cmd += [
            "--backplay-trace-dir", str(trace_dir),
            "--backplay-plan", str(plan_path),
            "--backplay-auto-max-steps",
        ]
    if detector_checkpoint:
        cmd += [
            "--detector-checkpoint", detector_checkpoint,
            "--detector-threshold", str(args.detector_threshold),
        ]
        if args.auto_theorem_detect:
            cmd += [
                "--auto-theorem-detect",
                "--auto-detect-threshold", str(args.auto_detect_threshold),
            ]
    else:
        cmd.append("--oracle-theorem-detect")

    if theorem_filter:
        cmd += ["--theorem", theorem_filter]

    if search_mode in ("beam", "mcts"):
        cmd += [
            "--beam-width", str(args.beam_width),
            "--branch-k", str(args.branch_k),
            "--max-expansions", str(args.max_expansions),
            "--value-weight", str(args.value_weight),
            "--mcts-c-puct", str(args.mcts_c_puct),
            "--mcts-theorem-top-m", str(args.mcts_theorem_top_m),
            "--mcts-policy-temperature", str(args.mcts_policy_temperature),
        ]
        if search_mode == "mcts" and float(getattr(args, "mcts_time_limit_sec", 0.0)) > 0.0:
            cmd += ["--mcts-time-limit-sec", str(args.mcts_time_limit_sec)]
    elif search_mode == "rollout":
        cmd += [
            "--rollout-group-size", str(args.rollout_group_size),
            "--rollout-temperature", str(args.rollout_temperature),
            "--rollout-top-k", str(args.rollout_top_k),
        ]

    if no_save_images and search_mode != "rollout":
        cmd.append("--no-save-images")
    return cmd


def extract_problem_success_rates(
    eval_out_dir: Path,
    search_mode: str,
) -> dict[str, dict[str, Any]]:
    """eval_visual_student.py の summary.json（および rollouts_index.json）から問題ごとの成功率を抽出する。"""
    results: dict[str, dict[str, Any]] = {}
    sum_path = eval_out_dir / "summary.json"
    if not sum_path.exists():
        return results

    summary = json.loads(sum_path.read_text(encoding="utf-8"))
    rollout_map: dict[str, tuple[int, int]] = {}
    if search_mode == "rollout":
        r_idx_path = eval_out_dir / "rollouts_index.json"
        if r_idx_path.exists():
            r_idx = json.loads(r_idx_path.read_text(encoding="utf-8"))
            for g in r_idx.get("groups") or []:
                g_key = str(g.get("relative_path") or g.get("theorem") or "").replace("\\", "/")
                rollout_map[g_key] = (int(g.get("proved_rollouts", 0)), int(g.get("group_size", 0)))

    for row in summary.get("results") or []:
        rel = str(row.get("relative_path") or "").replace("\\", "/")
        stem = str(row.get("theorem") or "")
        proved = bool(row.get("proved", False))
        if search_mode == "rollout" and (rel in rollout_map or stem in rollout_map):
            p_cnt, g_sz = rollout_map.get(rel) or rollout_map.get(stem, (0, 0))
            rate = float(p_cnt) / float(max(1, g_sz))
        else:
            rate = 1.0 if proved else 0.0
        entry = {
            "proved": proved,
            "success_rate": round(rate, 4),
            "steps": int(row.get("steps", 0)),
            "expansions": int(row.get("expansions", 0)),
            "stop_reason": str(row.get("stop_reason", "")),
            "error": row.get("error"),
        }
        if rel:
            results[_norm_nfc(rel)] = entry
        if stem and _norm_nfc(stem) not in results:
            results[_norm_nfc(stem)] = entry
    return results


def update_problem_frontiers(
    state: dict[str, Any],
    round_idx: int,
    eval_rates: dict[str, dict[str, Any]],
    *,
    promote_threshold: float,
    demote_threshold: float,
    fast_step_delta: int,
    easy_jump_max_n: int,
    easy_jump_delta: int,
    allow_promote: bool,
) -> dict[str, int]:
    """フロンティア評価結果に基づき、各問題の current_n を適応昇格・維持・降格する。"""
    counts = {"evaluated": 0, "promoted": 0, "demoted": 0, "maintained": 0, "newly_solved_full": 0}
    problems: dict[str, dict[str, Any]] = state["problems"]

    for pid, prec in problems.items():
        stem = str(prec["theorem_name"])
        res = eval_rates.get(_norm_nfc(pid)) or eval_rates.get(_norm_nfc(stem))
        if res is None or res.get("error"):
            continue
        counts["evaluated"] += 1
        cur_n = int(prec["current_n"])
        tot_l = int(prec["total_clicks"])
        rate = float(res["success_rate"])
        prev_solved_full = bool(prec.get("solved_full", False))

        action = "maintain"
        if rate >= promote_threshold:
            prec["streak_fail"] = 0
            prec["streak_pass_100"] = int(prec.get("streak_pass_100", 0)) + (1 if rate >= 0.999 else 0)
            if cur_n >= tot_l:
                prec["solved_full"] = True
                if not prev_solved_full:
                    counts["newly_solved_full"] += 1
            elif allow_promote:
                easy_one_shot = (
                    easy_jump_max_n > 0
                    and cur_n <= easy_jump_max_n
                    and rate >= 0.999
                    and int(res.get("expansions", 99)) <= 2
                    and int(res.get("steps", 99)) <= cur_n + 1
                )
                if int(prec["streak_pass_100"]) >= 2 and cur_n >= 4:
                    delta = fast_step_delta
                elif easy_one_shot:
                    delta = max(1, easy_jump_delta)
                else:
                    delta = 1
                new_n = min(tot_l, cur_n + max(1, delta))
                if new_n > cur_n:
                    prec["current_n"] = new_n
                    action = f"promote({cur_n}->{new_n})"
                    counts["promoted"] += 1
        elif rate < demote_threshold:
            prec["streak_pass_100"] = 0
            prec["streak_fail"] = int(prec.get("streak_fail", 0)) + 1
            if int(prec["streak_fail"]) >= 2 and cur_n > 1:
                new_n = max(1, cur_n - 1)
                prec["current_n"] = new_n
                prec["streak_fail"] = 0
                action = f"demote({cur_n}->{new_n})"
                counts["demoted"] += 1
        else:
            prec["streak_fail"] = 0
            prec["streak_pass_100"] = 0

        if action == "maintain":
            counts["maintained"] += 1

        prec.setdefault("history", []).append({
            "round": round_idx,
            "n": cur_n,
            "proved": bool(res["proved"]),
            "success_rate": rate,
            "steps": int(res["steps"]),
            "action": action,
        })

    return counts


def run_loop(args: argparse.Namespace) -> None:
    """Step AZ-4 の適応 Backplay × AlphaZero 反復ループを実行する。"""
    work_dir = Path(args.work_dir)
    work_dir.mkdir(parents=True, exist_ok=True)
    trace_dir = Path(args.trace_dir)
    state_path = work_dir / "backplay_state.json"

    initial_solved = load_initial_solved_keys(
        Path(args.initial_full_eval) if args.initial_full_eval else None
    )
    state = load_or_init_state(
        state_path,
        trace_dir,
        checkpoint=str(args.checkpoint),
        detector_checkpoint=str(args.detector_checkpoint) if args.detector_checkpoint else None,
        initial_n=int(args.initial_n),
        allow_invalid_traces=bool(args.allow_invalid_traces),
        initial_solved_keys=initial_solved,
        theorem_filter=args.theorem,
    )

    distilled_pool = work_dir / "distilled_pool"
    theorem_fb_pool = work_dir / "theorem_feedback_pool"
    rollouts_pool = work_dir / "rollouts_pool"

    init_prog = compute_progress_stats(state["problems"])
    print(
        f"[AZ-4] Loaded state: round={state['round']}, problems={init_prog['total_problems']}, "
        f"avg_progress={init_prog['avg_progress'] * 100:.1f}% (avg_n={init_prog['avg_n']}), "
        f"solved_full={init_prog['solved_full_count']}/{init_prog['total_problems']}",
        flush=True,
    )

    for _r_offset in range(max(1, int(args.rounds))):
        round_idx = int(state["round"]) + 1
        round_t0 = time.perf_counter()
        round_dir = work_dir / f"round_{round_idx:04d}"
        round_dir.mkdir(parents=True, exist_ok=True)

        cur_ckpt = str(state["current_checkpoint"])
        cur_det_ckpt = state.get("current_detector_checkpoint")
        rng = random.Random(int(args.seed) + round_idx * 9973)

        # 1. フロンティア計画 ＆ 累積混合復習計画の作成（大規模プール時は優先度付きミニバッチ抽出）
        all_items = sorted(state["problems"].items())
        batch_limit = int(getattr(args, "frontier_batch_size", 0))
        if batch_limit > 0 and len(all_items) > batch_limit:
            scored_items: list[tuple[int, int, float, str, dict[str, Any]]] = []
            for pid, prec in all_items:
                hist = prec.get("history") or []
                last_r = int(hist[-1]["round"]) if hist else -1
                is_full = 1 if bool(prec.get("solved_full", False)) else 0
                scored_items.append((is_full, last_r, rng.random(), pid, prec))
            scored_items.sort(key=lambda t: (t[0], t[1], t[2]))
            selected_items = [(pid, prec) for (_, _, _, pid, prec) in scored_items[:batch_limit]]
        else:
            selected_items = all_items

        frontier_entries: list[dict[str, Any]] = []
        for pid, prec in selected_items:
            frontier_entries.append({
                "relative_path": pid,
                "theorem": prec["theorem_name"],
                "remaining_clicks": int(prec["current_n"]),
            })

        review_entries: list[dict[str, Any]] = []
        if float(args.review_ratio) > 0.0:
            if batch_limit > 0 and len(all_items) > batch_limit:
                rev_candidates = [(pid, prec) for pid, prec in all_items if int(prec["current_n"]) >= 2]
                rev_k = min(len(rev_candidates), max(1, int(round(len(frontier_entries) * float(args.review_ratio))))) if rev_candidates else 0
                for pid, prec in (rng.sample(rev_candidates, rev_k) if rev_k > 0 else []):
                    cur_n = int(prec["current_n"])
                    review_entries.append({
                        "relative_path": pid,
                        "theorem": prec["theorem_name"],
                        "remaining_clicks": rng.randint(1, cur_n - 1),
                    })
            else:
                for pid, prec in selected_items:
                    cur_n = int(prec["current_n"])
                    if cur_n >= 2 and rng.random() < float(args.review_ratio):
                        review_entries.append({
                            "relative_path": pid,
                            "theorem": prec["theorem_name"],
                            "remaining_clicks": rng.randint(1, cur_n - 1),
                        })

        frontier_plan_path = round_dir / "backplay_plan.json"
        frontier_plan_path.write_text(
            json.dumps({"round": round_idx, "kind": "frontier", "entries": frontier_entries}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        review_plan_path: Path | None = None
        if review_entries:
            review_plan_path = round_dir / "backplay_review_plan.json"
            review_plan_path.write_text(
                json.dumps({"round": round_idx, "kind": "review", "entries": review_entries}, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )

        print(
            f"\n==================== AZ-4 Round {round_idx} "
            f"(mode={args.search_mode}, frontier={len(frontier_entries)}, review={len(review_entries)}) ====================",
            flush=True,
        )

        # 2. フロンティア（＋任意で復習）探索／ロールアウト実行
        drawing_list = list(args.drawing) if args.drawing else ["public/drawings"]
        frontier_eval_dir = round_dir / "eval_frontier"
        frontier_cmd = build_eval_command(
            url=args.url,
            drawing_paths=drawing_list,
            drawings_root=args.drawings_root,
            checkpoint=cur_ckpt,
            detector_checkpoint=cur_det_ckpt,
            output_dir=frontier_eval_dir,
            search_mode=args.search_mode,
            workers=int(args.workers),
            max_steps=int(args.max_steps),
            seed=int(args.seed) + round_idx * 101,
            args=args,
            trace_dir=trace_dir,
            plan_path=frontier_plan_path,
            theorem_filter=args.theorem,
            no_save_images=(args.search_mode != "rollout"),
        )
        run_cmd_stream(frontier_cmd, ROOT_DIR, dry_run=bool(args.dry_run))

        eval_dirs_for_distill: list[Path] = [frontier_eval_dir]

        if review_plan_path is not None and not args.skip_review:
            review_eval_dir = round_dir / "eval_review"
            review_cmd = build_eval_command(
                url=args.url,
                drawing_paths=drawing_list,
                drawings_root=args.drawings_root,
                checkpoint=cur_ckpt,
                detector_checkpoint=cur_det_ckpt,
                output_dir=review_eval_dir,
                search_mode=args.search_mode,
                workers=int(args.workers),
                max_steps=int(args.max_steps),
                seed=int(args.seed) + round_idx * 211,
                args=args,
                trace_dir=trace_dir,
                plan_path=review_plan_path,
                theorem_filter=args.theorem,
                no_save_images=(args.search_mode != "rollout"),
            )
            run_cmd_stream(review_cmd, ROOT_DIR, dry_run=bool(args.dry_run))
            eval_dirs_for_distill.append(review_eval_dir)

        # 3. 協調蒸留（多峰性 π_MCTS + clean/recovery/failed_value + 定理フィードバック）
        round_distill_dir = round_dir / "distilled"
        round_th_fb_dir = round_dir / "theorem_feedback"
        new_distill_samples = 0
        new_th_fb_samples = 0
        if args.search_mode == "rollout":
            if not args.dry_run:
                r_dst = rollouts_pool / f"round_{round_idx:04d}"
                if r_dst.exists():
                    shutil.rmtree(r_dst)
                shutil.copytree(frontier_eval_dir, r_dst)
        elif not args.skip_distill:
            distill_workers = (
                int(args.distill_workers)
                if getattr(args, "distill_workers", None) is not None
                else int(args.workers)
            )
            distill_cmd = [
                sys.executable, "-u", "tools/distill_trajectories.py",
                "--url", args.url,
                "--drawings-root", args.drawings_root,
                "--output", str(round_distill_dir),
                "--export-theorem-feedback", str(round_th_fb_dir),
                "--workers", str(max(1, distill_workers)),
                "--backplay-tail-only",
                "--overwrite",
            ]
            for dp in drawing_list:
                if Path(dp).resolve() != Path(args.drawings_root).resolve():
                    distill_cmd += ["--extra-drawings-root", str(dp)]
            if args.search_mode == "mcts":
                distill_cmd.append("--use-mcts-policy")
            for ed in eval_dirs_for_distill:
                distill_cmd += ["--eval-dir", str(ed)]
            run_cmd_stream(distill_cmd, ROOT_DIR, dry_run=bool(args.dry_run))
            if not args.dry_run:
                merged_d = merge_directory_tree(round_distill_dir, distilled_pool)
                merged_fb = merge_directory_tree(round_th_fb_dir, theorem_fb_pool)
                ds_path = round_distill_dir / "distill_summary.json"
                if ds_path.exists():
                    ds_obj = json.loads(ds_path.read_text(encoding="utf-8"))
                    new_distill_samples = (
                        int(ds_obj.get("clean_samples", 0))
                        + int(ds_obj.get("mcts_policy_samples", 0))
                        + int(ds_obj.get("recovery_samples", 0))
                        + int(ds_obj.get("failed_value_samples", 0))
                    )
                    new_th_fb_samples = (
                        int(ds_obj.get("theorem_feedback_positives", 0))
                        + int(ds_obj.get("theorem_feedback_hard_negatives", 0))
                    )
                state["pending_distill_samples"] = int(state.get("pending_distill_samples", 0)) + new_distill_samples
                state["pending_th_fb_samples"] = int(state.get("pending_th_fb_samples", 0)) + new_th_fb_samples
                print(
                    f"[AZ-4] Merged into pools: distilled=+{merged_d} episodes (+{new_distill_samples} samples, "
                    f"pending={state['pending_distill_samples']}), "
                    f"theorem_fb=+{merged_fb} dirs (+{new_th_fb_samples} samples, pending={state['pending_th_fb_samples']})",
                    flush=True,
                )

        # 4. （任意: --run-train）通常 AI & 定理 AI の協調学習（過学習防止のため蓄積件数ゲート付き）
        candidate_ckpt = cur_ckpt
        candidate_det_ckpt = cur_det_ckpt
        student_trained = False
        detector_trained = False

        if args.run_train:
            if args.search_mode == "rollout" or args.run_grpo:
                grpo_out_dir = round_dir / "ckpt_pure_click_grpo"
                grpo_cmd = [
                    sys.executable, "-u", "tools/train_grpo.py",
                    "--rollout-dir", str(frontier_eval_dir),
                    "--init-from", cur_ckpt,
                    "--ref-checkpoint", str(state["initial_checkpoint"]),
                    "--output-dir", str(grpo_out_dir),
                    "--kl-beta", str(args.grpo_kl_beta),
                    "--lr", str(args.grpo_lr),
                    "--epochs", str(args.grpo_epochs),
                    "--batch-size", str(args.train_batch_size),
                ]
                run_cmd_stream(grpo_cmd, ROOT_DIR, dry_run=bool(args.dry_run))
                if not args.dry_run and (grpo_out_dir / "best.pt").exists():
                    candidate_ckpt = str(grpo_out_dir / "best.pt")
                    student_trained = True
            else:
                if not args.base_dataset_dir:
                    raise SystemExit("--run-train（蒸留学習）には --base-dataset-dir が必要です。")
                has_distilled = distilled_pool.exists() and any(distilled_pool.rglob("workspace_samples.json"))
                pending_d = int(state.get("pending_distill_samples", 0))
                min_student_new = max(0, int(getattr(args, "student_train_min_new_samples", 0)))
                if args.dry_run or (has_distilled and pending_d >= min_student_new):
                    pc_out_dir = round_dir / "ckpt_pure_click"
                    pc_cmd = [
                        sys.executable, "-u", "tools/train_visual_student.py",
                        "--dataset-dir", str(args.base_dataset_dir),
                        "--extra-dataset-dir", str(distilled_pool),
                        "--extra-dataset-repeat", str(args.distill_repeat),
                        "--init-from", cur_ckpt,
                        "--no-hints",
                        "--lr", str(args.student_lr),
                        "--epochs", str(args.student_epochs),
                        "--batch-size", str(args.train_batch_size),
                        "--output-dir", str(pc_out_dir),
                    ]
                    run_cmd_stream(pc_cmd, ROOT_DIR, dry_run=bool(args.dry_run))
                    if not args.dry_run and (pc_out_dir / "best.pt").exists():
                        candidate_ckpt = str(pc_out_dir / "best.pt")
                        student_trained = True
                        state["pending_distill_samples"] = 0
                elif has_distilled:
                    print(
                        f"[AZ-4] Skipping PureClick train this round (pending_distill_samples={pending_d} "
                        f"< min={min_student_new}; accumulating before update).",
                        flush=True,
                    )

            # 定理適用 AI の協調微調整（新規フィードバックが閾値以上溜まったラウンドのみ実行して過学習を防止）
            if cur_det_ckpt and args.template_dir:
                pos_dir = theorem_fb_pool / "positives"
                hn_dir = theorem_fb_pool / "hard_negatives"
                has_pos = pos_dir.exists() and any(pos_dir.rglob("theorem_detections.json"))
                has_hn = hn_dir.exists() and any(hn_dir.rglob("theorem_hard_negatives.json"))
                pending_fb = int(state.get("pending_th_fb_samples", 0))
                min_det_new = max(0, int(getattr(args, "detector_train_min_new_samples", 1)))
                if args.dry_run or ((has_pos or has_hn) and pending_fb >= min_det_new):
                    det_out_dir = round_dir / "ckpt_theorem_detector"
                    det_cmd = [
                        sys.executable, "-u", "tools/train_theorem_detector.py",
                        "--template-dir", str(args.template_dir),
                        "--init-from", cur_det_ckpt,
                        "--min-synth-ratio", str(args.detector_min_synth_ratio),
                        "--lr", str(args.detector_lr),
                        "--epochs", str(args.detector_epochs),
                        "--samples-per-epoch", str(args.detector_samples_per_epoch),
                        "--batch-size", str(args.train_batch_size),
                        "--output-dir", str(det_out_dir),
                    ]
                    if args.base_dataset_dir:
                        det_cmd += ["--real-dataset-dir", str(args.base_dataset_dir)]
                    if args.dry_run or has_pos:
                        det_cmd += [
                            "--extra-real-dataset-dir", str(pos_dir),
                            "--extra-real-ratio", str(args.detector_extra_real_ratio),
                        ]
                    if args.dry_run or has_hn:
                        det_cmd += [
                            "--extra-hard-neg-dir", str(hn_dir),
                            "--extra-hard-neg-ratio", str(args.detector_extra_hn_ratio),
                        ]
                    run_cmd_stream(det_cmd, ROOT_DIR, dry_run=bool(args.dry_run))
                    if not args.dry_run and (det_out_dir / "best.pt").exists():
                        candidate_det_ckpt = str(det_out_dir / "best.pt")
                        detector_trained = True
                        state["pending_th_fb_samples"] = 0
                elif has_pos or has_hn:
                    print(
                        f"[AZ-4] Skipping TheoremDetector train this round (pending_th_fb_samples={pending_fb} "
                        f"< min={min_det_new}; avoiding overfit on unchanged feedback pool).",
                        flush=True,
                    )

        model_updated = student_trained or detector_trained

        # 5. 固定ホールドアウト監視 ＆ 退行チェック（モデル更新が走ったラウンドまたは初回のみ実行）
        holdout_rate: float | None = None
        holdout_regressed = False
        if args.holdout_dir and (args.dry_run or model_updated or state.get("best_holdout_rate") is None):
            holdout_out_dir = round_dir / "eval_holdout"
            holdout_cmd = build_eval_command(
                url=args.url,
                drawing_paths=[str(args.holdout_dir)],
                drawings_root=args.drawings_root,
                checkpoint=candidate_ckpt,
                detector_checkpoint=candidate_det_ckpt,
                output_dir=holdout_out_dir,
                search_mode=args.holdout_search_mode,
                workers=int(args.workers),
                max_steps=int(args.max_steps),
                seed=int(args.seed),
                args=args,
                no_save_images=True,
            )
            run_cmd_stream(holdout_cmd, ROOT_DIR, dry_run=bool(args.dry_run))
            if not args.dry_run and (holdout_out_dir / "summary.json").exists():
                h_sum = json.loads((holdout_out_dir / "summary.json").read_text(encoding="utf-8"))
                holdout_rate = float(h_sum.get("proved_rate", 0.0))
                prev_best = state.get("best_holdout_rate")
                if prev_best is not None and (float(prev_best) - holdout_rate) > float(args.max_holdout_drop):
                    holdout_regressed = True
                    print(
                        f"[AZ-4] WARNING: Holdout regression detected "
                        f"({holdout_rate * 100:.1f}% < best {float(prev_best) * 100:.1f}% - {args.max_holdout_drop * 100:.1f}%). "
                        "Rolling back checkpoint adoption for this round.",
                        flush=True,
                    )
                else:
                    if prev_best is None or holdout_rate >= float(prev_best):
                        state["best_holdout_rate"] = holdout_rate
                        state["best_checkpoint"] = candidate_ckpt
                        state["best_detector_checkpoint"] = candidate_det_ckpt
        elif args.holdout_dir and not args.dry_run:
            print("[AZ-4] Skipping holdout eval (no model weights updated this round).", flush=True)

        if not args.dry_run and not holdout_regressed:
            state["current_checkpoint"] = candidate_ckpt
            state["current_detector_checkpoint"] = candidate_det_ckpt

        # 6. 問題別 current_n の適応昇格・降格 ＆ 状態保存
        frontier_counts = {"evaluated": 0, "promoted": 0, "demoted": 0, "maintained": 0, "newly_solved_full": 0}
        if not args.dry_run:
            eval_rates = extract_problem_success_rates(frontier_eval_dir, args.search_mode)
            frontier_counts = update_problem_frontiers(
                state,
                round_idx,
                eval_rates,
                promote_threshold=float(args.promote_threshold),
                demote_threshold=float(args.demote_threshold),
                fast_step_delta=int(args.fast_step_delta),
                easy_jump_max_n=int(args.easy_jump_max_n),
                easy_jump_delta=int(args.easy_jump_delta),
                allow_promote=not holdout_regressed,
            )
            state["round"] = round_idx
            state["updated_at"] = iso_now()

        prog = compute_progress_stats(state["problems"])
        round_elapsed = round(time.perf_counter() - round_t0, 2)
        round_summary = {
            "round": round_idx,
            "timestamp": iso_now(),
            "dry_run": bool(args.dry_run),
            "search_mode": args.search_mode,
            "checkpoint_used": cur_ckpt,
            "checkpoint_after": state["current_checkpoint"],
            "detector_checkpoint_used": cur_det_ckpt,
            "detector_checkpoint_after": state.get("current_detector_checkpoint"),
            "frontier_problem_count": len(frontier_entries),
            "review_problem_count": len(review_entries),
            "frontier_updates": frontier_counts,
            "progress": prog,
            "holdout_rate": holdout_rate,
            "holdout_regressed": holdout_regressed,
            "elapsed_sec": round_elapsed,
        }
        (round_dir / "round_summary.json").write_text(
            json.dumps(round_summary, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        if not args.dry_run:
            state.setdefault("rounds_history", []).append(round_summary)
            state_path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")

        print(
            f"[AZ-4] Round {round_idx} complete ({round_elapsed:.1f}s) | "
            f"promoted={frontier_counts['promoted']} demoted={frontier_counts['demoted']} "
            f"solved_full={prog['solved_full_count']}/{prog['total_problems']} "
            f"avg_progress={prog['avg_progress'] * 100:.1f}% (avg_n={prog['avg_n']})"
            + (f" holdout={holdout_rate * 100:.1f}%" if holdout_rate is not None else ""),
            flush=True,
        )


def main() -> None:
    """CLI 引数を解析して AZ-4 適応 Backplay × AlphaZero ループを実行する。"""
    parser = argparse.ArgumentParser(
        description="Step AZ-4: Adaptive 1-click Backplay x AlphaZero iterative orchestrator"
    )
    parser.add_argument("--url", default="http://127.0.0.1:5173/plane/", help="作図アプリの URL")
    parser.add_argument("--trace-dir", required=True, help="AZ-1 build_backplay_traces.py の出力ディレクトリ")
    parser.add_argument(
        "--drawing",
        action="append",
        default=None,
        help="対象問題ディレクトリまたは JSON（複数指定可。未指定時は public/drawings）",
    )
    parser.add_argument("--drawings-root", default="public/drawings", help="定理ファイル参照ルート")
    parser.add_argument("--theorem", default=None, help="対象定理の絞り込みキーワード（任意）")
    parser.add_argument("--checkpoint", required=True, help="初期 PureClickGeometryNet チェックポイント")
    parser.add_argument("--detector-checkpoint", default=None, help="初期 TheoremDetectorNet チェックポイント")
    parser.add_argument("--work-dir", default="az_runs/backplay_v1", help="状態・各ラウンド出力・累積プールの保存先")
    parser.add_argument("--initial-full-eval", default=None, help="既解決問題の初期 n_i=L_i 設定に使うフル評価 summary.json（任意）")
    parser.add_argument("--initial-n", type=int, default=1, help="未解決問題の初期残りクリック数 n_i（既定: 1）")
    parser.add_argument("--allow-invalid-traces", action="store_true", help="valid=false でも total_clicks>0 のトレースを許容する")
    parser.add_argument("--rounds", type=int, default=1, help="連続実行するラウンド数（既定: 1）")
    parser.add_argument(
        "--frontier-batch-size",
        type=int,
        default=0,
        help="1ラウンドあたり探索するフロンティア問題数の上限（0 で全問、exercises 統合時は 30〜50 推奨）",
    )
    parser.add_argument("--review-ratio", type=float, default=0.30, help="累積混合復習枠（[1, n_i-1]）の抽出確率（既定: 0.30）")
    parser.add_argument("--skip-review", action="store_true", help="復習枠の別探索を省略する")
    parser.add_argument("--skip-distill", action="store_true", help="distill_trajectories.py の実行を省略する")
    parser.add_argument("--promote-threshold", type=float, default=0.80, help="n_i 昇格の成功率閾値（既定: 0.80）")
    parser.add_argument("--demote-threshold", type=float, default=0.20, help="n_i 降格の成功率閾値（既定: 0.20）")
    parser.add_argument("--fast-step-delta", type=int, default=2, help="100% 連続達成時の昇格歩幅 Δ（既定: 2）")
    parser.add_argument(
        "--easy-jump-max-n",
        type=int,
        default=3,
        help="浅い n（<= 本値）で 1 発正解（exp<=2）した問題を飛び級昇格させる上限 n（0 で無効、既定: 3）",
    )
    parser.add_argument(
        "--easy-jump-delta",
        type=int,
        default=2,
        help="浅い n の 1 発正解飛び級昇格の歩幅 Δ（既定: 2、例: n=1->3）",
    )

    # 探索パラメータ（AZ-2）
    parser.add_argument("--search-mode", choices=("mcts", "beam", "rollout", "greedy"), default="mcts")
    parser.add_argument("--workers", type=int, default=4, help="並列 Playwright ワーカー数（既定: 4）")
    parser.add_argument("--distill-workers", type=int, default=None, help="蒸留時の並列 Playwright ワーカー数（未指定時は --workers と同数）")
    parser.add_argument("--max-steps", type=int, default=60, help="最大クリックステップ数上限")
    parser.add_argument("--beam-width", type=int, default=3)
    parser.add_argument("--branch-k", type=int, default=4)
    parser.add_argument("--max-expansions", type=int, default=120)
    parser.add_argument("--value-weight", type=float, default=2.0)
    parser.add_argument("--mcts-c-puct", type=float, default=1.5)
    parser.add_argument("--mcts-theorem-top-m", type=int, default=3)
    parser.add_argument("--mcts-policy-temperature", type=float, default=1.0)
    parser.add_argument(
        "--mcts-time-limit-sec",
        type=float,
        default=90.0,
        help="MCTS 1問題あたりの探索時間上限（秒、0 で無制限、既定: 90.0）",
    )
    parser.add_argument("--auto-theorem-detect", action="store_true", default=True)
    parser.add_argument("--no-auto-theorem-detect", dest="auto_theorem_detect", action="store_false")
    parser.add_argument("--auto-detect-threshold", type=float, default=0.55)
    parser.add_argument("--detector-threshold", type=float, default=0.35)
    parser.add_argument("--rollout-group-size", type=int, default=8)
    parser.add_argument("--rollout-temperature", type=float, default=0.8)
    parser.add_argument("--rollout-top-k", type=int, default=6)
    parser.add_argument("--seed", type=int, default=42)

    # 協調学習パラメータ（AZ-3 / 任意）
    parser.add_argument("--run-train", action="store_true", help="各ラウンド内で PureClick / TheoremDetector の協調更新も実行する（GPU 環境向け）")
    parser.add_argument("--run-grpo", action="store_true", help="通常 AI 更新に蒸留ではなく train_grpo.py を使用する")
    parser.add_argument("--base-dataset-dir", default=None, help="基礎模倣データセットディレクトリ（dataset_workspace 等）")
    parser.add_argument("--template-dir", default=None, help="定理テンプレートディレクトリ（theorem_templates 等）")
    parser.add_argument("--distill-repeat", type=int, default=2, help="蒸留プールのエポック内繰り返し倍率（既定: 2）")
    parser.add_argument("--student-epochs", type=int, default=3)
    parser.add_argument("--student-lr", type=float, default=5e-5)
    parser.add_argument(
        "--student-train-min-new-samples",
        type=int,
        default=0,
        help="PureClick 再学習を発動する新規蒸留サンプル蓄積下限（0 で毎ラウンド学習、過学習防止時は 100〜150 推奨）",
    )
    parser.add_argument("--grpo-epochs", type=int, default=4)
    parser.add_argument("--grpo-lr", type=float, default=1e-5)
    parser.add_argument("--grpo-kl-beta", type=float, default=0.04)
    parser.add_argument("--detector-epochs", type=int, default=3)
    parser.add_argument("--detector-lr", type=float, default=5e-5)
    parser.add_argument(
        "--detector-train-min-new-samples",
        type=int,
        default=1,
        help="TheoremDetector 再学習を発動する新規定理フィードバック蓄積下限（既定: 1、0 で毎回学習）",
    )
    parser.add_argument("--detector-samples-per-epoch", type=int, default=800)
    parser.add_argument("--detector-min-synth-ratio", type=float, default=0.50)
    parser.add_argument("--detector-extra-real-ratio", type=float, default=0.15)
    parser.add_argument("--detector-extra-hn-ratio", type=float, default=0.15)
    parser.add_argument("--train-batch-size", type=int, default=8)

    # ホールドアウト監視
    parser.add_argument("--holdout-dir", default=None, help="固定ホールドアウト監視用の問題ディレクトリ（任意）")
    parser.add_argument("--holdout-search-mode", choices=("greedy", "beam", "mcts"), default="greedy")
    parser.add_argument("--max-holdout-drop", type=float, default=0.03, help="退行ロールバックを発動するホールドアウト低下幅上限（既定: 0.03）")

    parser.add_argument("--dry-run", action="store_true", help="計画・コマンドのみ表示して実処理は行わない")
    args = parser.parse_args()
    run_loop(args)


if __name__ == "__main__":
    main()
