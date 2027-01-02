#!/usr/bin/env python3
"""教師 RL 問題生成器（PAIRED / Asymmetric Self-Play 方式・Phase R5-3）。

sakuzu の基本作図・逐次拘束（13 離散行動）を 2 層 MLP 教師ポリシー π_teacher(a|s) で
ステップ生成し、sakuzu カーネル（teacher_problem_worker.mjs）による矛盾検出＋
頂点摂動不変性検証（PredicateRegistry）を経て未知の version 4 幾何問題を出題する。

教師報酬（PAIRED 準拠）:
    R = -1.0                                      (縮退・矛盾・不変性質なし)
    R = +0.1                                      (非自明だが生徒成功率 p ∈ {0, 1})
    R = 4 * p * (1 - p) + λ_nov * Novelty(sig)    (0 < p < 1、理想は p = 0.5)

PyTorch 未導入環境でも動作するよう軽量 NumPy GRPO（グループ相対アドバンテージ＋
エントロピー正則化）で重みを JSON 永続化する。

使い方:
    # 未知問題生成＋ブートストラップ更新（既定: work/teacher_policy.json, work/teacher_samples）
    python3 src/py/train/teacher_rl.py --bootstrap-update

    # 生徒評価結果を用いた PAIRED GRPO 更新
    python3 src/py/train/teacher_rl.py \
        --update-batch-meta work/teacher_samples/teacher_batch.json \
        --eval-summary work/eval_runs/teacher_eval/summary.json

コマンドラインオプション:
    --policy-path <file>         教師 MLP 重み JSON の読込／保存先（既定: work/teacher_policy.json）
    --output-dir <dir>           生成した問題 JSON と teacher_batch.json の出力先（既定: work/teacher_samples）
    --count <N>                  目標とする有効問題の生成件数（既定: 8）
    --max-attempts <N>           生成試行の上限回数（既定: 32）
    --max-steps <N>              1 問題の最大作図ステップ数（既定: 14）
    --seed <int>                 乱数シード（既定: 42）
    --lr <float>                 GRPO 学習率（既定: 0.015）
    --update-batch-meta <file>   既存 teacher_batch.json から PAIRED GRPO 更新のみを実行する
    --eval-summary <file>        生徒の eval_visual_student.py 出力 summary.json（既定: work/eval_runs/teacher_eval/summary.json）
    --bootstrap-update           生成直後にブートストラップ報酬（0.4 + λ_nov * Novelty）で 1 回 GRPO 更新する
    --dry-run                    ファイルを書き出さずに生成・検証のみ試す

出力ファイルフォーマット:
    1. 教師方策重み（--policy-path の teacher_policy.json）:
       {
         "hidden_dim": 64,
         "updates": 5,
         "signature_counts": { "<構造シグネチャ>": 3, ... },
         "w1": [[...]],   // 16 x 64
         "b1": [...],     // 64
         "w2": [[...]],   // 64 x 13
         "b2": [...]      // 13
       }
    2. 生成問題 JSON（<output_dir>/<propertyKind>/teacher_XXXX_<propertyKind>.json）:
       sakuzu の標準 version 4 作図・証明問題 JSON（仮定・拘束・theoremStartIndex・主張図形を含む）。
    3. バッチメタ情報（<output_dir>/teacher_batch.json）:
       {
         "accepted": 10,
         "attempts": 34,
         "valid_rate": 0.2941,
         "episodes": [
           {
             "attempt": 0,
             "seed": 42,
             "valid": true,
             "problem_file": "equal_angle/teacher_0001_equal_angle.json",
             "signature": "equal_angle|p5|l4|c1|k2",
             "novelty": 0.70711,
             "reward": 0.57678,
             "steps": [ { "obs": [16 floats], "mask": [13 bools], "action": 0, "log_prob": -2.1 } ]
           }
         ]
       }

サマリー出力の意味:
    1. 問題生成時:
       例: [OK] teacher_rl summary: generated=10/10, attempts=34, valid_rate=29.41% -> work/teacher_samples/teacher_batch.json
       - [OK] / [WARN] / [FAIL] : 目標件数に到達なら [OK]、1件以上生成できたが目標未満なら [WARN]、0件なら [FAIL]
       - generated              : 不変性質発見・往復検証を通過した有効問題数 / 目標件数（--count）
       - attempts / valid_rate  : 試行回数と有効問題生成率（%）
    2. PAIRED GRPO 更新時（--update-batch-meta 指定時）:
       例: [OK] teacher_rl summary (PAIRED update): mean_reward=0.4500, std_reward=0.3100, steps=142 -> work/teacher_policy.json
       - [OK] / [WARN] : 1 ステップ以上使って重みを更新できたら [OK]、更新対象 0 ステップなら [WARN]
       - mean_reward / std_reward : バッチ内の PAIRED 教師報酬の平均・標準偏差
       - steps                    : 勾配更新に用いた総作図ステップ数
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import subprocess
import sys
from typing import Any

import numpy as np

ROOT_DIR = Path(__file__).resolve().parents[3]
OBS_DIM = 16
ACT_DIM = 13


# ---------------------------------------------------------------------------
# 教師ポリシーネットワーク（NumPy 2層 MLP + GRPO 更新・JSON 永続化）
# ---------------------------------------------------------------------------


class TeacherPolicyNet:
    """16次元構造特徴 -> 64隠れ層 (tanh) -> 13離散行動の軽量ポリシーネットワーク。"""

    def __init__(self, hidden_dim: int = 64, seed: int = 42) -> None:
        """隠れ層次元と乱数シードを指定して教師方策MLPを初期化する。"""
        rng = np.random.default_rng(seed)
        self.hidden_dim = int(hidden_dim)
        self.w1 = (rng.standard_normal((OBS_DIM, self.hidden_dim)) * math.sqrt(1.0 / OBS_DIM)).astype(np.float32)
        self.b1 = np.zeros((self.hidden_dim,), dtype=np.float32)
        self.w2 = (rng.standard_normal((self.hidden_dim, ACT_DIM)) * 0.1).astype(np.float32)
        self.b2 = np.zeros((ACT_DIM,), dtype=np.float32)
        self.signature_counts: dict[str, int] = {}
        self.updates: int = 0

    def forward_probs(self, obs: np.ndarray, mask: list[bool]) -> tuple[np.ndarray, np.ndarray]:
        """マスク付きカテゴリカル行動確率分布と隠れ表現 h を返す。"""
        h = np.tanh(obs @ self.w1 + self.b1)
        logits = h @ self.w2 + self.b2
        mask_arr = np.asarray(mask, dtype=bool)
        if not mask_arr.any():
            mask_arr = np.ones((ACT_DIM,), dtype=bool)
        masked = np.where(mask_arr, logits, -1e9)
        masked = masked - np.max(masked)
        exp_v = np.where(mask_arr, np.exp(masked), 0.0)
        probs = exp_v / max(1e-12, float(exp_v.sum()))
        return probs.astype(np.float32), h.astype(np.float32)

    def sample_action(self, obs: list[float], mask: list[bool], rng: np.random.Generator) -> tuple[int, float]:
        """観測と行動マスクから離散行動と対数確率をサンプリングする。"""
        obs_arr = np.asarray(obs, dtype=np.float32)
        probs, _ = self.forward_probs(obs_arr, mask)
        act = int(rng.choice(ACT_DIM, p=probs))
        return act, float(math.log(max(1e-12, float(probs[act]))))

    def novelty_score(self, signature: str) -> float:
        """構造シグネチャの出現回数 c に基づく新規性スコア 1 / sqrt(1 + c)。"""
        c = int(self.signature_counts.get(signature, 0))
        return 1.0 / math.sqrt(1.0 + c)

    def record_signature(self, signature: str) -> None:
        """生成された構造シグネチャの出現回数を1増やす。"""
        self.signature_counts[signature] = int(self.signature_counts.get(signature, 0)) + 1

    def grpo_update(
        self,
        episodes: list[dict[str, Any]],
        *,
        lr: float = 0.015,
        entropy_coef: float = 0.02,
    ) -> dict[str, float]:
        """グループ相対アドバンテージ A_i = (R_i - mean(R)) / (std(R) + eps) で方策勾配更新する。"""
        if not episodes:
            return {"mean_reward": 0.0, "std_reward": 0.0, "updated": 0.0}
        rewards = np.asarray([float(ep["reward"]) for ep in episodes], dtype=np.float32)
        mean_r = float(rewards.mean())
        std_r = float(rewards.std())
        denom = std_r + 1e-4

        gw1 = np.zeros_like(self.w1)
        gb1 = np.zeros_like(self.b1)
        gw2 = np.zeros_like(self.w2)
        gb2 = np.zeros_like(self.b2)
        step_total = 0

        for ep, r_val in zip(episodes, rewards):
            adv = float(np.clip((float(r_val) - mean_r) / denom, -3.0, 3.0))
            for st in ep.get("steps", []):
                obs_arr = np.asarray(st["obs"], dtype=np.float32)
                mask = list(st["mask"])
                act = int(st["action"])
                probs, h = self.forward_probs(obs_arr, mask)

                # d/d(logits) [ adv * log pi(a) + entropy_coef * H(pi) ]
                one_hot = np.zeros((ACT_DIM,), dtype=np.float32)
                one_hot[act] = 1.0
                d_logits = adv * (one_hot - probs)

                # エントロピー勾配 -sum p (log p + 1) -> 探索崩壊を防止
                log_p = np.log(np.clip(probs, 1e-12, 1.0))
                ent = -float(np.sum(probs * log_p))
                d_logits += entropy_coef * (-probs * (log_p + ent))

                gw2 += np.outer(h, d_logits)
                gb2 += d_logits
                dh = (d_logits @ self.w2.T) * (1.0 - h * h)
                gw1 += np.outer(obs_arr, dh)
                gb1 += dh
                step_total += 1

        if step_total > 0:
            scale = float(lr) / float(step_total)
            self.w1 += np.clip(gw1 * scale, -0.1, 0.1)
            self.b1 += np.clip(gb1 * scale, -0.1, 0.1)
            self.w2 += np.clip(gw2 * scale, -0.1, 0.1)
            self.b2 += np.clip(gb2 * scale, -0.1, 0.1)
            self.updates += 1

        return {"mean_reward": round(mean_r, 4), "std_reward": round(std_r, 4), "steps": float(step_total)}

    def save(self, path: Path) -> None:
        """方策パラメータとシグネチャ統計をJSONファイルへ保存する。"""
        path.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "hidden_dim": self.hidden_dim,
            "updates": self.updates,
            "signature_counts": self.signature_counts,
            "w1": self.w1.tolist(),
            "b1": self.b1.tolist(),
            "w2": self.w2.tolist(),
            "b2": self.b2.tolist(),
        }
        path.write_text(json.dumps(payload), encoding="utf-8")

    @classmethod
    def load(cls, path: Path, seed: int = 42) -> "TeacherPolicyNet":
        """保存済みJSONから教師方策を読み込む（未存在時は新規初期化する）。"""
        if not path.is_file():
            return cls(seed=seed)
        data = json.loads(path.read_text(encoding="utf-8"))
        net = cls(hidden_dim=int(data.get("hidden_dim", 64)), seed=seed)
        net.w1 = np.asarray(data["w1"], dtype=np.float32)
        net.b1 = np.asarray(data["b1"], dtype=np.float32)
        net.w2 = np.asarray(data["w2"], dtype=np.float32)
        net.b2 = np.asarray(data["b2"], dtype=np.float32)
        net.signature_counts = dict(data.get("signature_counts", {}))
        net.updates = int(data.get("updates", 0))
        return net


def compute_paired_reward(
    *,
    valid: bool,
    student_solve_rate: float | None,
    novelty: float,
    lambda_nov: float = 0.25,
) -> float:
    """PAIRED / Asymmetric Self-Play 教師報酬を計算する。"""
    if not valid:
        return -1.0
    if student_solve_rate is None:
        # 生徒評価前のブートストラップ報酬（非自明問題の発見＋新規性を促進）
        return round(0.4 + lambda_nov * novelty, 5)
    p = float(student_solve_rate)
    if p <= 1e-6 or p >= 1.0 - 1e-6:
        return 0.1
    return round(4.0 * p * (1.0 - p) + lambda_nov * novelty, 5)


# ---------------------------------------------------------------------------
# Node 常駐ワーカー接続 & バッチ生成 / 事後更新 CLI
# ---------------------------------------------------------------------------


class TeacherWorkerClient:
    """src/mjs/teacher_problem_worker.mjs と JSON-Lines RPC 通信するクライアント。"""

    def __init__(self, cwd: Path = ROOT_DIR) -> None:
        """Node.js教師問題生成ワーカープロセスを起動する。"""
        self._proc = subprocess.Popen(
            ["node", str(cwd / "src/mjs/teacher_problem_worker.mjs")],
            cwd=str(cwd),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        self._req_id = 0

    def _call(self, method: str, *params: Any) -> Any:
        """ワーカーへJSON-Lines RPCリクエストを送信し応答結果を返す。"""
        assert self._proc.stdin is not None and self._proc.stdout is not None
        self._req_id += 1
        self._proc.stdin.write(json.dumps({"id": self._req_id, "method": method, "params": list(params)}) + "\n")
        self._proc.stdin.flush()
        while True:
            line = self._proc.stdout.readline()
            if not line:
                err = self._proc.stderr.read() if self._proc.stderr else ""
                raise RuntimeError(f"teacher_problem_worker exited: {err[:300]}")
            s = line.strip()
            if not s.startswith("{"):
                continue
            resp = json.loads(s)
            if resp.get("id") != self._req_id:
                continue
            if not resp.get("ok", False):
                raise RuntimeError(f"teacher_problem_worker [{method}] failed: {resp.get('error')}")
            return resp["result"]

    def reset(self, seed: int, max_steps: int) -> dict[str, Any]:
        """新しいシードと最大手数で問題生成エピソードをリセットする。"""
        return self._call("reset", int(seed), int(max_steps))

    def step(self, action_id: int) -> dict[str, Any]:
        """指定した離散行動IDをワーカー上で1ステップ実行する。"""
        return self._call("step", int(action_id))

    def close(self) -> None:
        """ワーカーへ終了通知を送りプロセスを閉じる。"""
        if self._proc.poll() is None:
            try:
                self._call("shutdown")
            except Exception:
                pass
            try:
                self._proc.terminate()
                self._proc.wait(timeout=3)
            except Exception:
                self._proc.kill()

    def __enter__(self) -> "TeacherWorkerClient":
        """with文のコンテキスト開始時に自身を返す。"""
        return self

    def __exit__(self, *_exc: object) -> None:
        """with文のコンテキスト終了時にワーカープロセスを閉じる。"""
        self.close()


def generate_teacher_batch(
    policy: TeacherPolicyNet,
    *,
    count: int,
    max_attempts: int,
    max_steps: int,
    output_dir: Path,
    seed: int,
    dry_run: bool = False,
) -> dict[str, Any]:
    """教師ポリシーで作図・拘束エピソードをロールアウトし、有効問題を書き出す。"""
    rng = np.random.default_rng(seed)
    output_dir.mkdir(parents=True, exist_ok=True)
    episodes: list[dict[str, Any]] = []
    accepted = 0

    with TeacherWorkerClient() as worker:
        for att in range(max_attempts):
            if accepted >= count:
                break
            ep_seed = int((seed * 10007 + att * 7919 + 13) & 0xFFFFFFFF)
            st = worker.reset(ep_seed, max_steps)
            traj: list[dict[str, Any]] = []
            done = False
            final_res: dict[str, Any] = {}
            while not done:
                obs = st["obs"]
                mask = st["actionMask"]
                act, log_p = policy.sample_action(obs, mask, rng)
                traj.append({"obs": obs, "mask": mask, "action": act, "log_prob": log_p})
                try:
                    final_res = worker.step(act)
                except RuntimeError:
                    final_res = {"done": True, "valid": False, "degenerate": True, "problem": None}
                st = final_res
                done = bool(final_res.get("done", False))

            valid = bool(final_res.get("valid", False)) and final_res.get("problem") is not None
            rel_file: str | None = None
            sig = ""
            nov = 0.0
            if valid:
                prob = final_res["problem"]
                sig = str(prob["signature"])
                nov = policy.novelty_score(sig)
                policy.record_signature(sig)
                accepted += 1
                kind = str(prob["propertyKind"])
                rel_file = f"{kind}/teacher_{accepted:04d}_{kind}.json"
                if not dry_run:
                    dst = output_dir / rel_file
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    dst.write_text(json.dumps(prob["drawingJson"], ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

            episodes.append(
                {
                    "attempt": att,
                    "seed": ep_seed,
                    "valid": valid,
                    "problem_file": rel_file,
                    "signature": sig,
                    "novelty": round(nov, 5),
                    "reward": compute_paired_reward(valid=valid, student_solve_rate=None, novelty=nov),
                    "steps": traj,
                }
            )

    batch_meta = {
        "accepted": accepted,
        "attempts": len(episodes),
        "valid_rate": round(accepted / max(1, len(episodes)), 4),
        "episodes": episodes,
    }
    if not dry_run:
        (output_dir / "teacher_batch.json").write_text(
            json.dumps(batch_meta, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    return batch_meta


def update_teacher_from_student_eval(
    policy: TeacherPolicyNet,
    *,
    batch_meta_path: Path,
    eval_summary_path: Path | None,
    lr: float = 0.015,
    lambda_nov: float = 0.25,
) -> dict[str, float]:
    """生徒評価結果（summary.json）から PAIRED 報酬を再計算して教師ポリシーを GRPO 更新する。"""
    batch = json.loads(batch_meta_path.read_text(encoding="utf-8"))
    solve_by_file: dict[str, float] = {}
    if eval_summary_path is not None and eval_summary_path.is_file():
        s_obj = json.loads(eval_summary_path.read_text(encoding="utf-8"))
        for row in s_obj.get("results", []):
            rel = str(row.get("relative_path", "")).replace("\\", "/")
            rate = float(row.get("proved_rollouts", 1 if row.get("proved") else 0)) / float(
                max(1, int(row.get("group_size", 1)))
            )
            if rel:
                solve_by_file[rel] = rate

    episodes = batch.get("episodes", [])
    for ep in episodes:
        pf = ep.get("problem_file")
        p_student = solve_by_file.get(pf) if isinstance(pf, str) else None
        ep["reward"] = compute_paired_reward(
            valid=bool(ep.get("valid", False)),
            student_solve_rate=p_student,
            novelty=float(ep.get("novelty", 0.0)),
            lambda_nov=lambda_nov,
        )
    return policy.grpo_update(episodes, lr=lr)


def main() -> None:
    """コマンドライン引数を解析して問題バッチ生成またはPAIRED方策更新を実行する。"""
    parser = argparse.ArgumentParser(description="PAIRED Teacher RL geometry problem generator (Phase R5)")
    parser.add_argument("--policy-path", default="work/teacher_policy.json")
    parser.add_argument("--output-dir", default="work/teacher_samples")
    parser.add_argument("--count", type=int, default=8)
    parser.add_argument("--max-attempts", type=int, default=32)
    parser.add_argument("--max-steps", type=int, default=14)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--lr", type=float, default=0.015)
    parser.add_argument("--update-batch-meta", default=None, help="既存 teacher_batch.json から PAIRED GRPO 更新を実行")
    parser.add_argument("--eval-summary", default="work/eval_runs/teacher_eval/summary.json", help="生徒の eval summary.json（PAIRED 報酬計算用）")
    parser.add_argument("--bootstrap-update", action="store_true", help="生成直後にブートストラップ報酬で1回 GRPO 更新する")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    policy_path = Path(args.policy_path)
    policy = TeacherPolicyNet.load(policy_path, seed=int(args.seed))

    if args.update_batch_meta:
        stats = update_teacher_from_student_eval(
            policy,
            batch_meta_path=Path(args.update_batch_meta),
            eval_summary_path=Path(args.eval_summary) if args.eval_summary else None,
            lr=float(args.lr),
        )
        if not args.dry_run:
            policy.save(policy_path)
        upd_status = "OK" if float(stats.get("steps", 0.0)) > 0.0 else "WARN"
        print(
            f"[{upd_status}] teacher_rl summary (PAIRED update): "
            f"mean_reward={stats.get('mean_reward', 0.0):.4f}, std_reward={stats.get('std_reward', 0.0):.4f}, "
            f"steps={int(stats.get('steps', 0))} -> {policy_path}",
            flush=True,
        )
        return

    meta = generate_teacher_batch(
        policy,
        count=int(args.count),
        max_attempts=int(args.max_attempts),
        max_steps=int(args.max_steps),
        output_dir=Path(args.output_dir),
        seed=int(args.seed),
        dry_run=bool(args.dry_run),
    )
    if args.bootstrap_update and meta["episodes"]:
        upd = policy.grpo_update(meta["episodes"], lr=float(args.lr))
        print(f"[teacher_rl] Bootstrap GRPO update: {upd}", flush=True)
    if not args.dry_run:
        policy.save(policy_path)
    gen_status = "OK" if meta["accepted"] >= int(args.count) else ("WARN" if meta["accepted"] > 0 else "FAIL")
    print(
        f"[{gen_status}] teacher_rl summary: generated={meta['accepted']}/{args.count}, "
        f"attempts={meta['attempts']}, valid_rate={meta['valid_rate']:.2%} "
        f"-> {Path(args.output_dir) / 'teacher_batch.json'}",
        flush=True,
    )


if __name__ == "__main__":
    main()
