#!/usr/bin/env python3
"""PLR（Prioritized Level Replay）× 非定常バンディット（Discounted EXP3）による自動カリキュラム自己学習ループ。

Phase R4-4:
    - 統一タスク座標 τ = (problem_id, n, h) 上の PLR 優先度サンプリングと
      Discounted EXP3 メタ制御により、問題生成 → MCTS 探索 → 依存グラフ剪定・蒸留 →
      マルチタスク学習 → ホールドアウト評価の 5 工程を自動反復する。
    - 状態を self_learning_state.json へ永続化するため、途中中断後も同引数で再開できる。

使い方:
    python3 src/py/train/run_self_learning.py --rounds 10 --workers 2 --train-batch-size 12 --train-num-workers 4

コマンドラインオプション:
    --work-dir <dir>              ラウンド別ログ・蒸留プール・状態 JSON の保存先（既定: work/self_learning）
    --backend {node}              互換フラグ（Node Skia 固定）
    --problem-generator {teacher} 互換フラグ（PAIRED 教師 RL 固定）
    --drawings-root <dir>         公理・定理ルート（既定: public/drawings）
    --drawing <dir>               自己学習対象の問題ディレクトリ（複数指定可。既定: public/drawings, public/exercises）
    --holdout-drawing <dir>       EXP3 メタ報酬計測用の固定ホールドアウトディレクトリ（任意）
    --init-checkpoint <ckpt>      Round 1 開始時の初期チェックポイント（既定: work/checkpoints/unified/best.pt）
    --base-dataset-dir <dir>      忘却防止用の基本教師データセット（既定: work/dataset_workspace）
    --template-dir <dir>          公理・定理テンプレートディレクトリ（既定: work/theorem_templates）
    --trace-dir <dir>             Backplay トレースディレクトリ（既定: work/backplay_traces）
    --rounds <N>                  実行ラウンド数（既定: 5）
    --tasks-per-round <N>         1 ラウンドあたりの PLR 出題タスク数（既定: 24）
    --backplay-levels <csv>       残りクリック数候補（0=フル証明、既定: 2,4,8,0）
    --hint-levels <csv>           ヒント強度候補（既定: 0.0,0.25,0.5）
    --train-epochs <N>            各ラウンドの学習エポック数（既定: 4）
    --train-batch-size <N>        各ラウンドの学習バッチサイズ（既定: 16）
    --train-num-workers <N>       各ラウンド学習の DataLoader ワーカー数（既定: 4）
    --base-lr <float>             基準学習率（EXP3 アームの lr_scale が乗算される、既定: 1e-4）
    --detector-threshold <float>  定理検出スコア閾値（既定: 0.35）
    --auto-detect-threshold <f>   自動定理検出の発火閾値（既定: 0.45）
    --workers <N>                 探索・蒸留ワーカー数（既定: 4）
    --seed <int>                  乱数シード（既定: 42）
    --dry-run                     サブプロセスを実行せず実行コマンド計画と PLR バッチのみ確認

出力ファイルフォーマット:
    1. 永続化状態（<work_dir>/self_learning_state.json）:
       {
         "round": 3,
         "last_holdout_solve_rate": 0.42,
         "last_holdout_brier": 0.14,
         "bandit_log_weights": [0.12, -0.05, 0.21, 0.0],
         "tasks": {
           "<problem_id>|n=2|h=0.00": {
             "problem_id": "...", "remaining_clicks": 2, "hint_strength": 0.0,
             "ema_success": 0.65, "prev_ema_success": 0.50, "ema_value_error": 0.22,
             "visits": 3, "last_round": 3
           }
         },
         "history": [
           { "round": 1, "arm": "fast_explore_balanced", "mean_hint": 0.25,
             "holdout_solve_rate": 0.35, "holdout_brier": 0.18, "meta_reward": 0.05 }
         ]
       }
    2. ラウンド別出題計画（<work_dir>/round_XXXX/plr_plan.json）:
       {
         "round": 1,
         "meta_arm": { "name", "max_expansions", "theorem_mix_ratio", "lr_scale", "kl_beta", "auto_gen_count" },
         "problems": {
           "<problem_id>": { "remaining_clicks": 2 | null, "hint_strength": 0.25, "max_expansions": 60 }
         }
       }
    3. 蓄積プール・生成物:
       - <work_dir>/teacher_policy.json          : 教師 RL 方策重み
       - <work_dir>/distilled_pool/              : 蒸留データ蓄積プール
       - <work_dir>/theorem_fb_pool/             : 定理検出フィードバック蓄積プール
       - <work_dir>/auto_problems/round_XXXX/    : 教師 RL 生成問題群

サマリー出力の意味:
    例: [OK] run_self_learning summary: completed_rounds=10, last_round=10, holdout_solve_rate=0.4200, holdout_brier=0.1400 -> work/self_learning/self_learning_state.json
    - [OK]               : 指定ラウンド数を例外なく完走し self_learning_state.json を保存できたら [OK]
    - completed_rounds   : 今回の実行で完了したラウンド数
    - last_round         : 累計ラウンド番号（再開時は前回からの通算値）
    - holdout_solve_rate : 最新ラウンド時点の固定ホールドアウト証明成功率（0〜1）
    - holdout_brier      : 最新ラウンド時点の Value 校正指標 Brier スコア（0 に近いほど良好）
"""

from __future__ import annotations

import argparse
from dataclasses import asdict, dataclass
import json
import math
from pathlib import Path
import random
import subprocess
import sys
from typing import Any

ROOT_DIR = Path(__file__).resolve().parents[3]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from src.py.env.sakuzu_env import collect_drawing_entries, norm_nfc


# ---------------------------------------------------------------------------
# PLR（Prioritized Level Replay）：統一タスク座標 τ = (problem_id, n, h)
# ---------------------------------------------------------------------------


@dataclass
class TaskStats:
    """単一タスク座標 τ = (problem_id, remaining_clicks, hint_strength) の学習進捗統計。"""

    problem_id: str
    remaining_clicks: int   # 0 はフル証明（Backplay なし）を表す
    hint_strength: float    # {0.0, 0.25, 0.5}
    ema_success: float = 0.0
    prev_ema_success: float = 0.0
    ema_value_error: float = 0.5
    visits: int = 0
    last_round: int = -1

    @property
    def key(self) -> str:
        """問題ID・残り手数・ヒント強度を一意に識別するタスクキーを返す。"""
        return f"{self.problem_id}|n={self.remaining_clicks}|h={self.hint_strength:.2f}"


class PrioritizedLevelReplay:
    """学習可能性スコア（Value 誤差＋学習進捗＋ベルヌーイ分散）に基づく自動カリキュラムサンプラ。

    S(τ) = w_val * E[|z - V(s)|] + w_lp * |p_t - p_{t-1}| + w_ent * p_t * (1 - p_t)
    固定の昇降格 if 文や固定ヒント減衰なしで、ヒント離脱 (h -> 0) と Backplay 後退 (n -> L) を
    自然創発させる。
    """

    def __init__(
        self,
        tasks: dict[str, TaskStats],
        *,
        w_val: float = 0.45,
        w_lp: float = 0.35,
        w_ent: float = 0.20,
        staleness_coef: float = 0.25,
        temperature: float = 0.5,
        ema_alpha: float = 0.35,
    ) -> None:
        """タスク統計辞書とスコア重み・温度パラメータでPLRサンプラを初期化する。"""
        self.tasks = tasks
        self.w_val = float(w_val)
        self.w_lp = float(w_lp)
        self.w_ent = float(w_ent)
        self.staleness_coef = float(staleness_coef)
        self.temperature = max(0.05, float(temperature))
        self.ema_alpha = float(ema_alpha)

    def score(self, t: TaskStats) -> float:
        """タスク τ の学習可能性スコア S(τ) を返す。"""
        lp = abs(t.ema_success - t.prev_ema_success)
        ent = t.ema_success * (1.0 - t.ema_success)
        raw = self.w_val * t.ema_value_error + self.w_lp * lp + self.w_ent * ent
        # 未訪問タスクにも正の探索確率を与える
        return max(1e-3, raw + (0.15 if t.visits == 0 else 0.0))

    def sample_batch(self, batch_size: int, round_idx: int, rng: random.Random) -> list[TaskStats]:
        """スコア分布と未訪問経過（staleness）分布の混合から次ラウンドの課題バッチを抽出する。"""
        all_tasks = list(self.tasks.values())
        if not all_tasks:
            return []

        inv_t = 1.0 / self.temperature
        score_ws = [self.score(t) ** inv_t for t in all_tasks]
        s_sum = sum(score_ws) or 1.0
        p_score = [w / s_sum for w in score_ws]

        stale_ws = [float(max(1, round_idx - t.last_round)) for t in all_tasks]
        st_sum = sum(stale_ws) or 1.0
        p_stale = [w / st_sum for w in stale_ws]

        rho = self.staleness_coef
        probs = [(1.0 - rho) * ps + rho * pt for ps, pt in zip(p_score, p_stale)]

        k = min(batch_size, len(all_tasks))
        chosen: list[TaskStats] = []
        pool = list(all_tasks)
        pool_p = list(probs)
        for _ in range(k):
            idx = rng.choices(range(len(pool)), weights=pool_p, k=1)[0]
            chosen.append(pool.pop(idx))
            pool_p.pop(idx)
        return chosen

    def update(self, task_key: str, *, success_rate: float, value_error: float, round_idx: int) -> None:
        """直近ラウンドの探索結果でタスク統計を EMA 更新する。"""
        t = self.tasks.get(task_key)
        if t is None:
            return
        t.prev_ema_success = t.ema_success
        if t.visits == 0:
            t.ema_success = float(success_rate)
            t.ema_value_error = float(value_error)
        else:
            a = self.ema_alpha
            t.ema_success = (1.0 - a) * t.ema_success + a * float(success_rate)
            t.ema_value_error = (1.0 - a) * t.ema_value_error + a * float(value_error)
        t.visits += 1
        t.last_round = int(round_idx)


# ---------------------------------------------------------------------------
# メタ制御バンディット（Discounted EXP3）
# ---------------------------------------------------------------------------


@dataclass
class MetaArm:
    """ラウンド単位のメタハイパー行動（探索予算・定理混在比・学習率倍率・KL係数・自己問題生成数）。"""

    name: str
    max_expansions: int
    theorem_mix_ratio: float
    lr_scale: float
    kl_beta: float
    auto_gen_count: int


DEFAULT_META_ARMS: list[MetaArm] = [
    MetaArm("fast_explore_balanced", max_expansions=60, theorem_mix_ratio=0.35, lr_scale=1.0, kl_beta=0.04, auto_gen_count=8),
    MetaArm("deep_mcts_theorem_focus", max_expansions=140, theorem_mix_ratio=0.50, lr_scale=0.8, kl_beta=0.05, auto_gen_count=4),
    MetaArm("high_gen_low_kl", max_expansions=80, theorem_mix_ratio=0.30, lr_scale=1.2, kl_beta=0.02, auto_gen_count=16),
    MetaArm("conservative_consolidate", max_expansions=100, theorem_mix_ratio=0.45, lr_scale=0.5, kl_beta=0.08, auto_gen_count=0),
]


class DiscountedExp3Bandit:
    """非定常な学習局面変化に適応する割引 EXP3 メタコントローラ。"""

    def __init__(
        self,
        arms: list[MetaArm],
        *,
        gamma: float = 0.15,
        discount: float = 0.85,
        log_weights: list[float] | None = None,
    ) -> None:
        """アーム一覧と探索率・割引率でDiscounted EXP3コントローラを初期化する。"""
        self.arms = arms
        self.gamma = float(gamma)
        self.discount = float(discount)
        self.log_weights = list(log_weights) if log_weights is not None else [0.0 for _ in arms]

    def probabilities(self) -> list[float]:
        """現在の対数重みから各アームの選択確率分布を計算する。"""
        n = len(self.arms)
        max_lw = max(self.log_weights)
        ws = [math.exp(lw - max_lw) for lw in self.log_weights]
        w_sum = sum(ws) or 1.0
        return [(1.0 - self.gamma) * (w / w_sum) + self.gamma / n for w in ws]

    def select(self, rng: random.Random) -> tuple[int, MetaArm, float]:
        """現在の選択確率分布に従って1アームをサンプリングする。"""
        probs = self.probabilities()
        idx = rng.choices(range(len(self.arms)), weights=probs, k=1)[0]
        return idx, self.arms[idx], probs[idx]

    def update(self, arm_idx: int, prob: float, reward: float) -> None:
        """ホールドアウト改善量 reward ∈ [-1, 1] を [0, 1] へ写像して割引 EXP3 更新する。"""
        r_norm = min(1.0, max(0.0, 0.5 + 0.5 * float(reward)))
        est = r_norm / max(1e-6, float(prob))
        eta = self.gamma / max(1, len(self.arms))
        self.log_weights = [self.discount * lw for lw in self.log_weights]
        self.log_weights[arm_idx] += eta * est


# ---------------------------------------------------------------------------
# 状態永続化 & ラウンド実行オーケストレータ
# ---------------------------------------------------------------------------


def build_initial_tasks(
    problem_ids: list[str],
    n_levels: list[int],
    hint_levels: list[float],
) -> dict[str, TaskStats]:
    """問題ID・残り手数レベル・ヒント強度の直積から初期PLRタスク辞書を構築する。"""
    tasks: dict[str, TaskStats] = {}
    for pid in problem_ids:
        for n in n_levels:
            for h in hint_levels:
                ts = TaskStats(problem_id=pid, remaining_clicks=int(n), hint_strength=float(h))
                tasks[ts.key] = ts
    return tasks


def load_or_init_state(
    state_path: Path,
    problem_ids: list[str],
    n_levels: list[int],
    hint_levels: list[float],
) -> dict[str, Any]:
    """既存の自己学習状態JSONを読み込むか、未存在時は初期状態を生成する。"""
    if state_path.is_file():
        loaded = json.loads(state_path.read_text(encoding="utf-8"))
        valid_pids = set(problem_ids)
        raw_tasks = loaded.get("tasks")
        if isinstance(raw_tasks, dict):
            loaded["tasks"] = {
                k: v
                for k, v in raw_tasks.items()
                if isinstance(v, dict) and norm_nfc(str(v.get("problem_id", ""))) in valid_pids
            }
        return loaded
    tasks = build_initial_tasks(problem_ids, n_levels, hint_levels)
    return {
        "round": 0,
        "last_holdout_solve_rate": 0.0,
        "last_holdout_brier": 0.25,
        "bandit_log_weights": [0.0 for _ in DEFAULT_META_ARMS],
        "tasks": {k: asdict(v) for k, v in tasks.items()},
        "history": [],
    }


def run_cmd(cmd: list[str], *, dry_run: bool) -> None:
    """サブプロセスコマンドをログ出力して実行する（dry_run時は表示のみ）。"""
    print("[run_self_learning] CMD:", " ".join(cmd), flush=True)
    if dry_run:
        return
    subprocess.run(cmd, cwd=str(ROOT_DIR), check=True)


def run_self_learning(args: argparse.Namespace) -> None:
    """PLR × Discounted EXP3 自己学習ループを指定ラウンド数実行する。"""
    work_dir = Path(args.work_dir)
    work_dir.mkdir(parents=True, exist_ok=True)
    state_path = work_dir / "self_learning_state.json"

    drawings = args.drawing or ["public/drawings", "public/exercises"]
    entries = collect_drawing_entries(drawings, None)
    all_pids = [norm_nfc(rel) for _, rel in entries]
    rng = random.Random(int(args.seed))
    n_levels = [int(x) for x in str(args.backplay_levels).split(",") if x.strip()]
    hint_levels = [float(x) for x in str(args.hint_levels).split(",") if x.strip()]

    state = load_or_init_state(state_path, all_pids, n_levels, hint_levels)
    tasks = {k: TaskStats(**v) for k, v in state["tasks"].items()}
    plr = PrioritizedLevelReplay(tasks)
    bandit = DiscountedExp3Bandit(DEFAULT_META_ARMS, log_weights=state.get("bandit_log_weights"))

    cur_ckpt = str(args.init_checkpoint)
    distilled_pool = work_dir / "distilled_pool"
    th_fb_pool = work_dir / "theorem_fb_pool"
    auto_dir = work_dir / "auto_problems"

    for _ in range(int(args.rounds)):
        r_idx = int(state["round"]) + 1
        arm_idx, arm, arm_prob = bandit.select(rng)
        batch_tasks = plr.sample_batch(int(args.tasks_per_round), r_idx, rng)
        mean_hint = sum(t.hint_strength for t in batch_tasks) / max(1, len(batch_tasks))

        round_dir = work_dir / f"round_{r_idx:04d}"
        round_dir.mkdir(parents=True, exist_ok=True)
        plan_path = round_dir / "plr_plan.json"
        plan_payload = {
            "round": r_idx,
            "meta_arm": asdict(arm),
            "problems": {
                t.problem_id: {
                    "remaining_clicks": t.remaining_clicks if t.remaining_clicks > 0 else None,
                    "hint_strength": t.hint_strength,
                    "max_expansions": arm.max_expansions,
                }
                for t in batch_tasks
            },
        }
        plan_path.write_text(json.dumps(plan_payload, ensure_ascii=False, indent=2), encoding="utf-8")
        print(
            f"\n=== Round {r_idx} | arm={arm.name} (p={arm_prob:.2f}) "
            f"| tasks={len(batch_tasks)} | mean_hint={mean_hint:.2f} ===",
            flush=True,
        )

        # 1. 自己問題生成（メタ腕が要求した場合：PAIRED 教師 RL）
        round_auto_dir = auto_dir / f"round_{r_idx:04d}"
        teacher_policy_path = work_dir / "teacher_policy.json"
        if arm.auto_gen_count > 0:
            run_cmd(
                [
                    sys.executable,
                    "-u",
                    "src/py/train/teacher_rl.py",
                    "--policy-path",
                    str(teacher_policy_path),
                    "--output-dir",
                    str(round_auto_dir),
                    "--count",
                    str(arm.auto_gen_count),
                    "--max-attempts",
                    str(max(arm.auto_gen_count * 4, 16)),
                    "--seed",
                    str(int(args.seed) + r_idx * 101),
                    "--bootstrap-update",
                ],
                dry_run=bool(args.dry_run),
            )

        # 2. 統一 PUCT MCTS 探索（Node Skia 常駐ワーカー）
        eval_dir = round_dir / "eval"
        eval_cmd = [
            sys.executable,
            "-u",
            "src/py/train/eval_visual_student.py",
            "--drawings-root",
            args.drawings_root,
            "--checkpoint",
            cur_ckpt,
            "--output",
            str(eval_dir),
            "--search-mode",
            "mcts",
            "--max-expansions",
            str(arm.max_expansions),
            "--workers",
            str(max(1, int(args.workers))),
            "--backplay-plan",
            str(plan_path),
            "--backplay-auto-max-steps",
            "--auto-theorem-detect",
            "--detector-threshold",
            str(float(args.detector_threshold)),
            "--auto-detect-threshold",
            str(float(args.auto_detect_threshold)),
            "--no-save-images",
        ]
        for d in drawings:
            eval_cmd += ["--drawing", str(d)]
        if round_auto_dir.exists():
            eval_cmd += ["--drawing", str(round_auto_dir)]
        if args.trace_dir and Path(args.trace_dir).exists():
            eval_cmd += ["--backplay-trace-dir", str(args.trace_dir)]
        run_cmd(eval_cmd, dry_run=bool(args.dry_run))

        # 2b. 教師 RL（PAIRED 共進化）：生徒の評価結果で教師ポリシーを更新
        teacher_batch_meta = round_auto_dir / "teacher_batch.json"
        if teacher_batch_meta.is_file() or args.dry_run:
            run_cmd(
                [
                    sys.executable,
                    "-u",
                    "src/py/train/teacher_rl.py",
                    "--policy-path",
                    str(teacher_policy_path),
                    "--update-batch-meta",
                    str(teacher_batch_meta),
                    "--eval-summary",
                    str(eval_dir / "summary.json"),
                ],
                dry_run=bool(args.dry_run),
            )

        # 3. 依存グラフ逆探索剪定＋蒸留（Node Skia 常駐ワーカー）
        round_distill = round_dir / "distilled"
        round_fb = round_dir / "theorem_fb"
        distill_cmd = [
            sys.executable,
            "-u",
            "src/py/train/distill_trajectories.py",
            "--drawings-root",
            args.drawings_root,
            "--eval-dir",
            str(eval_dir),
            "--output",
            str(round_distill),
            "--export-theorem-feedback",
            str(round_fb),
            "--use-mcts-policy",
            "--workers",
            str(max(1, int(args.workers))),
            "--overwrite",
        ]
        run_cmd(distill_cmd, dry_run=bool(args.dry_run))

        # 4. UnifiedAlphaZeroNet マルチタスク更新
        ckpt_out = round_dir / "ckpt"
        train_cmd = [
            sys.executable,
            "-u",
            "src/py/train/train_alphazero.py",
            "--init-from",
            cur_ckpt,
            "--output-dir",
            str(ckpt_out),
            "--epochs",
            str(int(args.train_epochs)),
            "--batch-size",
            str(int(args.train_batch_size)),
            "--num-workers",
            str(int(args.train_num_workers)),
            "--lr",
            f"{float(args.base_lr) * arm.lr_scale:.6g}",
            "--kl-beta",
            str(arm.kl_beta),
            "--theorem-mix-ratio",
            str(arm.theorem_mix_ratio),
            "--hint-strength",
            f"{mean_hint:.3f}",
            "--extra-dataset-dir",
            str(round_distill),
            "--theorem-feedback-dir",
            str(round_fb),
        ]
        if args.base_dataset_dir and Path(args.base_dataset_dir).exists():
            train_cmd += ["--dataset-dir", str(args.base_dataset_dir)]
        if args.template_dir and Path(args.template_dir).exists():
            train_cmd += ["--template-dir", str(args.template_dir)]
        if distilled_pool.exists():
            train_cmd += ["--extra-dataset-dir", str(distilled_pool)]
        if th_fb_pool.exists():
            train_cmd += ["--theorem-feedback-dir", str(th_fb_pool)]
        run_cmd(train_cmd, dry_run=bool(args.dry_run))

        next_ckpt = ckpt_out / "best.pt"
        if next_ckpt.is_file():
            cur_ckpt = str(next_ckpt)

        # 5. PLR 統計更新 & ホールドアウト改善量で Discounted EXP3 更新
        eval_summary_path = eval_dir / "summary.json"
        if eval_summary_path.is_file():
            s_obj = json.loads(eval_summary_path.read_text(encoding="utf-8"))
            by_rel = {norm_nfc(str(r.get("relative_path", ""))): r for r in s_obj.get("results", [])}
            for t in batch_tasks:
                row = by_rel.get(t.problem_id)
                if row is None:
                    continue
                succ = 1.0 if row.get("proved") else 0.0
                v_err = abs(succ - float(row.get("reward", 0.5)))
                plr.update(t.key, success_rate=succ, value_error=v_err, round_idx=r_idx)

        holdout_rate = float(state["last_holdout_solve_rate"])
        holdout_brier = float(state["last_holdout_brier"])
        if args.holdout_drawing and not args.dry_run:
            h_dir = round_dir / "holdout_eval"
            run_cmd(
                [
                    sys.executable,
                    "-u",
                    "src/py/train/eval_visual_student.py",
                    "--drawings-root",
                    args.drawings_root,
                    "--drawing",
                    str(args.holdout_drawing),
                    "--checkpoint",
                    cur_ckpt,
                    "--output",
                    str(h_dir),
                    "--search-mode",
                    "greedy",
                    "--auto-theorem-detect",
                    "--detector-threshold",
                    str(float(args.detector_threshold)),
                    "--auto-detect-threshold",
                    str(float(args.auto_detect_threshold)),
                    "--workers",
                    str(max(1, int(args.workers))),
                    "--no-save-images",
                ],
                dry_run=False,
            )
            h_sum = h_dir / "summary.json"
            if h_sum.is_file():
                holdout_rate = float(json.loads(h_sum.read_text(encoding="utf-8")).get("proved_rate", holdout_rate))
        t_sum = ckpt_out / "train_summary.json"
        if t_sum.is_file():
            hist = json.loads(t_sum.read_text(encoding="utf-8")).get("history") or []
            if hist:
                holdout_brier = float(hist[-1].get("val_brier", holdout_brier))

        meta_reward = (holdout_rate - float(state["last_holdout_solve_rate"])) + 0.25 * (
            float(state["last_holdout_brier"]) - holdout_brier
        )
        bandit.update(arm_idx, arm_prob, meta_reward)

        state["round"] = r_idx
        state["last_holdout_solve_rate"] = holdout_rate
        state["last_holdout_brier"] = holdout_brier
        state["bandit_log_weights"] = bandit.log_weights
        state["tasks"] = {k: asdict(v) for k, v in plr.tasks.items()}
        state["history"].append(
            {
                "round": r_idx,
                "arm": arm.name,
                "mean_hint": round(mean_hint, 3),
                "holdout_solve_rate": round(holdout_rate, 4),
                "holdout_brier": round(holdout_brier, 4),
                "meta_reward": round(meta_reward, 4),
            }
        )
        state_path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")

    dry_note = " (dry-run)" if args.dry_run else ""
    print(
        f"[OK] run_self_learning summary{dry_note}: completed_rounds={int(args.rounds)}, "
        f"last_round={state['round']}, holdout_solve_rate={float(state['last_holdout_solve_rate']):.4f}, "
        f"holdout_brier={float(state['last_holdout_brier']):.4f} -> {state_path}",
        flush=True,
    )


def main() -> None:
    """コマンドライン引数を解析してPLR×EXP3自己学習ループを実行する。"""
    parser = argparse.ArgumentParser(description="PLR x Discounted EXP3 self-learning orchestrator (Phase R4)")
    parser.add_argument("--work-dir", default="work/self_learning")
    parser.add_argument("--backend", choices=("node",), default="node", help="互換フラグ（Node Skia 固定）")
    parser.add_argument("--problem-generator", choices=("teacher",), default="teacher", help="互換フラグ（PAIRED 教師 RL 固定）")
    parser.add_argument("--drawings-root", default="public/drawings")
    parser.add_argument("--drawing", action="append", default=None, help="学習対象問題ディレクトリ（複数可。既定: public/drawings, public/exercises）")
    parser.add_argument("--holdout-drawing", default=None, help="メタ報酬評価用の固定ホールドアウトディレクトリ")
    parser.add_argument("--init-checkpoint", default="work/checkpoints/unified/best.pt", help="初期チェックポイント（既定: work/checkpoints/unified/best.pt）")
    parser.add_argument("--base-dataset-dir", default="work/dataset_workspace", help="基本教師データセット（既定: work/dataset_workspace）")
    parser.add_argument("--template-dir", default="work/theorem_templates", help="公理・定理テンプレートディレクトリ（既定: work/theorem_templates）")
    parser.add_argument("--trace-dir", default="work/backplay_traces", help="Backplay トレースディレクトリ（既定: work/backplay_traces）")
    parser.add_argument("--rounds", type=int, default=5)
    parser.add_argument("--tasks-per-round", type=int, default=24)
    parser.add_argument("--backplay-levels", default="2,4,8,0", help="残りクリック数候補（0=フル証明）")
    parser.add_argument("--hint-levels", default="0.0,0.25,0.5", help="ヒント強度候補")
    parser.add_argument("--train-epochs", type=int, default=4)
    parser.add_argument("--train-batch-size", type=int, default=16)
    parser.add_argument("--train-num-workers", type=int, default=4)
    parser.add_argument("--base-lr", type=float, default=1e-4)
    parser.add_argument("--detector-threshold", type=float, default=0.35)
    parser.add_argument("--auto-detect-threshold", type=float, default=0.45)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--dry-run", action="store_true")
    run_self_learning(parser.parse_args())


if __name__ == "__main__":
    main()
