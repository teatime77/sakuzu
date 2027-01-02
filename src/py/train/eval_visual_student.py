#!/usr/bin/env python3
"""非言語・純粋視覚 AI（UnifiedAlphaZeroNet 等）の統一評価・探索スクリプト。

Phase R3-4:
    - 4 重の探索経路（greedy / beam / mcts / rollout）を単一の統一 PUCT MCTS
      エンジン `run_mcts_episode` へ一本化。
    - `SakuzuEnv`（src/py/env/sakuzu_env.py）と `TheoremDag`（src/py/env/theorem_dag.py）を使用。
    - 報酬は最小スパース報酬（完了時 1 - 0.1 * steps / max_steps、未完了 0）へ統一。

使い方:
    python3 src/py/train/eval_visual_student.py --workers 2 --no-save-images

コマンドラインオプション:
    --backend {node}              互換フラグ（Node Skia 固定）
    --drawing <path>              対象 JSON ファイルまたはディレクトリ（複数指定可。既定: public/drawings）
    --theorem <keyword>           問題名の部分一致フィルタ（任意）
    --checkpoint <ckpt>           UnifiedAlphaZeroNet チェックポイント（既定: work/checkpoints/unified/best.pt）
    --detector-checkpoint <ckpt>  別チェックポイントの定理検出器を併用する場合に指定（任意）
    --detector-threshold <float>  定理 OBB 検出スコア閾値（既定: 0.35）
    --detector-top-k <N>          1 盤面あたり採用する定理検出候補の上限数（既定: 10）
    --auto-theorem-detect         通常盤面でも自動で定理 OBB 検出を試行する
    --auto-detect-threshold <f>   自動定理検出を発火させるスコア閾値（既定: 0.55）
    --oracle-theorem-detect       デバッグ用の正解定理オラクル補助を有効化
    --output <dir>                評価結果ディレクトリ出力先（既定: work/eval_runs/mcts_v1）
    --drawings-root <dir>         定理参照解決ルート（既定: public/drawings）
    --dag-json <file>             循環証明防止用 theorem_dag.json（既定: work/theorem_dag.json）
    --max-steps <N>               1 エピソードの最大手数（既定: 60）
    --search-mode <mode>          探索モード: mcts / greedy / beam / rollout / auto（既定: mcts）
    --workers <N>                 並列ワーカー数
    --branch-k <N>                1 ノードあたり展開するクリック候補数
    --beam-width <N>              ビーム探索互換幅
    --max-expansions <N>          1 問題の最大ノード展開回数
    --value-weight <float>        Value Head の重み（0 で無効化）
    --mcts-c-puct <float>         PUCT 探索定数 c_puct（既定: 1.5）
    --mcts-theorem-top-m <N>      MCTS 展開に含める定理候補上限数
    --mcts-policy-temperature <f> MCTS 訪問分布の温度パラメーター
    --mcts-time-limit-sec <sec>   1 問題あたりの探索時間上限（秒）
    --rollout-group-size <N>      rollout モード時の 1 問題あたり試行本数（GRPO 用）
    --rollout-temperature <float> rollout サンプリング温度
    --rollout-top-k <N>           rollout サンプリング上位候補数
    --rollout-step-penalty <f>    rollout 報酬の手数ペナルティ係数
    --backplay-trace-dir <dir>    Backplay トレースディレクトリ（traces_index.json）
    --remaining-clicks <N>        Backplay でゴールから残り N クリック地点から開始
    --backplay-plan <file>        PLR が生成した plr_plan.json を読み込み問題別設定を適用
    --backplay-auto-max-steps     remaining-clicks に応じて max-steps を自動設定
    --no-save-images              ステップ画像（goal_0000.png / final.png）の保存を省略
    --headed / --speed <float>    互換オプション
    --seed <int>                  乱数シード

出力ファイルフォーマット:
    1. 問題別結果（<output>/<カテゴリ>/<問題名>/eval_result.json）:
       {
         "theorem": "<問題stem>",
         "relative_path": "<相対パス>",
         "source_drawing_path": "<元JSONパス>",
         "detector_mode": "unified" | "separate" | "none",
         "search_mode": "mcts" | "greedy" | "beam" | "rollout",
         "use_value_head": true,
         "proved": true,
         "steps": 8,
         "expansions": 24,
         "elapsed_sec": 3.12,
         "reward": 0.96,
         "stop_reason": "proved" | "max_steps" | "max_expansions" | ...,
         "goal_evaluation": { "completed": true, "satisfiedCount": 1, "totalCount": 1, ... },
         "replay_actions": [ { "kind": "click", "u": 0.5, "v": 0.5 }, ... ],
         "mcts_policy_trace": [ { "prefix_action_count": 0, "parent_q": 0.8, "candidates": [ ... ] } ],
         "theorem_search_events": [ { "prefix_action_count": 2, "theorem_file": "...", "obb": {...}, "q_value": 0.9, "led_to_proof": true } ],
         "backplay": null | { "prefix_action_count": 5, "remaining_clicks": 3, ... }
       }
       （※ --no-save-images 未指定時は同ディレクトリ配下に images/goal_0000.png, images/final.png を保存）
    2. 全体サマリー（<output>/summary.json）:
       {
         "total": 46,
         "proved_count": 28,
         "proved_rate": 0.6087,
         "elapsed_sec": 142.3,
         "workers": 2,
         "detector_mode": "unified",
         "use_value_head": true,
         "search_mode": "mcts",
         "checkpoint": "work/checkpoints/unified/best.pt",
         "detector_checkpoint": null,
         "results": [ <各 eval_result.json と同構造の配列> ]
       }
    3. ロールアウト索引（rollout モード時のみ <output>/rollouts_index.json）:
       {
         "generated_at": "<UTC ISO 8601>",
         "checkpoint": "...",
         "group_count": 10,
         "total_rollouts": 40,
         "proved_rollouts": 12,
         "elapsed_sec": 85.0,
         "groups": [ ... ]
       }

サマリー出力の意味:
    例: [OK] eval_visual_student summary: proved=28/46 (60.9%), mode=mcts, elapsed=142.3s -> work/eval_runs/mcts_v1/summary.json
    - [OK] / [FAIL] : 評価対象 1 件以上を例外なく完走し summary.json を保存できたら [OK]、対象 0 件なら [FAIL]
    - proved        : 証明に成功した問題数 / 評価した総問題数（括弧内は証明成功率 %）
    - mode          : 使用した探索モード（greedy / beam / mcts / rollout / auto）
    - elapsed       : 評価全体の所要時間（秒）
"""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
import contextlib
from dataclasses import dataclass, field
import hashlib
import io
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

from src.py.env.sakuzu_env import (
    EnvSnapshot,
    SakuzuEnv,
    collect_drawing_entries,
    decode_data_url_png,
    encode_png_data_url,
    norm_nfc,
    strip_theorem_json,
)
from src.py.env.dataset_utils import decode_theorem_detections
from src.py.env.theorem_dag import normalize_rel_path
from src.py.env.unified_model import build_unified_model_class, load_unified_checkpoint


# ---------------------------------------------------------------------------
# 共通ヘルパー（NMS・Backplay・定理候補変換・スパース報酬）
# ---------------------------------------------------------------------------


def extract_nms_peaks(
    hm_probs: Any,
    kernel_size: int = 7,
    max_peaks: int = 16,
) -> list[tuple[float, float, float]]:
    """2D 確率ヒートマップ (H, W) から空間 NMS 極大ピークを確率降順で抽出する。"""
    import torch
    import torch.nn.functional as F

    gh, gw = hm_probs.shape
    pad = kernel_size // 2
    pooled = F.max_pool2d(
        hm_probs.unsqueeze(0).unsqueeze(0),
        kernel_size=kernel_size,
        stride=1,
        padding=pad,
    ).squeeze(0).squeeze(0)
    is_peak = (hm_probs == pooled) & (hm_probs > 0)
    coords = torch.nonzero(is_peak, as_tuple=False)
    if coords.numel() == 0:
        flat_idx = int(torch.argmax(hm_probs).item())
        gy, gx = divmod(flat_idx, gw)
        return [((gx + 0.5) / gw, (gy + 0.5) / gh, float(hm_probs[gy, gx].item()))]

    vals = hm_probs[coords[:, 0], coords[:, 1]]
    order = torch.argsort(vals, descending=True)[:max_peaks]
    return [
        (
            (int(coords[i, 1].item()) + 0.5) / gw,
            (int(coords[i, 0].item()) + 0.5) / gh,
            float(vals[i].item()),
        )
        for i in order.tolist()
    ]


def convert_detection_to_candidate(
    det: dict[str, Any],
    env: SakuzuEnv,
) -> dict[str, Any] | None:
    """定理検出 AI の OBB 出力を sakuzu submitTheoremCandidates 形式へ変換する。"""
    tf = normalize_rel_path(str(det.get("theorem_file", "")))
    if not tf or not env.is_allowed_theorem(tf):
        return None
    try:
        theorem_json = env.load_theorem_json(tf)
    except FileNotFoundError:
        return None
    return {
        "theoremFile": tf,
        "theoremJson": theorem_json,
        "score": float(det.get("score", 0.5)),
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


def build_oracle_candidates(drawing_data: dict[str, Any], env: SakuzuEnv) -> list[dict[str, Any]]:
    """--oracle-theorem-detect 時に正解 JSON 内の定理適用から候補を構築する。"""
    seen: set[str] = set()
    cands: list[dict[str, Any]] = []
    for op in drawing_data.get("operations", []):
        if not isinstance(op, dict) or op.get("op") != "theorem":
            continue
        tf = normalize_rel_path(str(op.get("theoremFile", "")))
        if not tf or tf in seen or not env.is_allowed_theorem(tf):
            continue
        try:
            th_json = env.load_theorem_json(tf)
        except FileNotFoundError:
            continue
        seen.add(tf)
        cands.append(
            {
                "theoremFile": tf,
                "theoremJson": th_json,
                "score": 1.0,
                "obb": {
                    "cxNorm": 0.5,
                    "cyNorm": 0.5,
                    "wNorm": 0.8,
                    "hNorm": 0.8,
                    "angleDeg": 0.0,
                    "flipH": False,
                    "flipV": False,
                },
            }
        )
    return cands


def slim_replay_actions(actions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """replay_actions 保存用に重い theoremJson を除いた軽量行動列を返す。"""
    slim: list[dict[str, Any]] = []
    for act in actions:
        if act.get("kind") in ("submit_candidates", "submit_theorem_candidates"):
            cands = [
                {k: v for k, v in c.items() if k != "theoremJson"}
                for c in (act.get("candidates") or [])
            ]
            opts = act.get("options") if isinstance(act.get("options"), dict) else {}
            disable_on_empty = bool(opts.get("disableOnEmpty", act.get("disableOnEmpty", False)))
            slim.append(
                {
                    "kind": "submit_candidates",
                    "candidates": cands,
                    "options": {"disableOnEmpty": disable_on_empty},
                }
            )
        else:
            slim.append({"kind": "click", "u": float(act.get("u", 0.0)), "v": float(act.get("v", 0.0))})
    return slim


def hydrate_replay_actions(actions: list[dict[str, Any]], env: SakuzuEnv) -> list[dict[str, Any]]:
    """軽量行動列に theoremJson を復元する。"""
    out: list[dict[str, Any]] = []
    for act in actions:
        if act.get("kind") in ("submit_candidates", "submit_theorem_candidates"):
            cands: list[dict[str, Any]] = []
            for c in act.get("candidates") or []:
                tf = str(c.get("theoremFile", ""))
                if not tf:
                    continue
                nc = dict(c)
                if "theoremJson" not in nc:
                    try:
                        nc["theoremJson"] = env.load_theorem_json(tf)
                    except FileNotFoundError:
                        continue
                cands.append(nc)
            opts = act.get("options") if isinstance(act.get("options"), dict) else {}
            disable_on_empty = bool(opts.get("disableOnEmpty", act.get("disableOnEmpty", False)))
            out.append(
                {
                    "kind": "submit_candidates",
                    "candidates": cands,
                    "options": {"disableOnEmpty": disable_on_empty},
                }
            )
        else:
            out.append({"kind": "click", "u": float(act.get("u", 0.0)), "v": float(act.get("v", 0.0))})
    return out


def compute_sparse_reward(proved: bool, steps: int, max_steps: int) -> float:
    """最小スパース報酬 z ∈ [0, 1]（完了時 1 - 0.1 * steps / max_steps、未完了 0）。"""
    if not proved:
        return 0.0
    ratio = min(1.0, max(0.0, float(steps) / float(max(1, max_steps))))
    return round(1.0 - 0.1 * ratio, 5)


def load_backplay_plan(plan_path: Path | None) -> dict[str, dict[str, Any]]:
    """問題別 Backplay 計画 JSON を正規化キー辞書として読み込む。"""
    if plan_path is None or not plan_path.is_file():
        return {}
    raw = json.loads(plan_path.read_text(encoding="utf-8"))
    items = raw.get("problems", raw) if isinstance(raw, dict) else raw
    out: dict[str, dict[str, Any]] = {}
    if isinstance(items, dict):
        for k, v in items.items():
            if isinstance(v, dict):
                out[norm_nfc(k)] = v
    elif isinstance(items, list):
        for entry in items:
            if not isinstance(entry, dict):
                continue
            for key_name in ("relative_path", "key", "problem", "theorem", "stem"):
                val = entry.get(key_name)
                if isinstance(val, str) and val.strip():
                    out[norm_nfc(val)] = entry
    return out


def load_backplay_index(trace_dir: Path | None) -> dict[str, Path]:
    """Backplay トレースディレクトリから問題キー -> trace.json パス索引を構築する。"""
    if trace_dir is None or not trace_dir.exists():
        return {}
    idx: dict[str, Path] = {}

    def register_key(raw_key: Any, tp: Path) -> None:
        """問題キーを正規化してトレースJSONパス索引へ登録する。"""
        if not isinstance(raw_key, str) or not raw_key.strip():
            return
        nk = norm_nfc(raw_key.strip())
        idx.setdefault(nk, tp)
        for prefix in ("drawings/", "exercises/", "public/drawings/", "public/exercises/"):
            if nk.startswith(prefix):
                idx.setdefault(nk[len(prefix) :], tp)

    index_json = trace_dir / "traces_index.json"
    if not index_json.is_file():
        index_json = trace_dir / "backplay_index.json"

    if index_json.is_file():
        raw = json.loads(index_json.read_text(encoding="utf-8"))
        for row in raw.get("traces", []) or []:
            if row.get("valid") is False:
                continue
            tp_rel = row.get("trace_file")
            if not isinstance(tp_rel, str):
                continue
            tp = (trace_dir / tp_rel).resolve()
            if not tp.is_file():
                continue
            register_key(row.get("relative_path"), tp)
            register_key(row.get("theorem_name"), tp)
            register_key(row.get("theorem"), tp)
            if tp.name == "trace.json":
                register_key(tp.parent.name, tp)
            else:
                register_key(tp.stem, tp)
    else:
        for tp in sorted(trace_dir.rglob("*.json")):
            if tp.name in ("traces_index.json", "backplay_index.json"):
                continue
            if tp.name == "trace.json":
                rel_dir = tp.parent.relative_to(trace_dir).as_posix()
                register_key(f"{rel_dir}.json", tp.resolve())
                register_key(tp.parent.name, tp.resolve())
            else:
                register_key(tp.stem, tp.resolve())
    return idx


def resolve_backplay_prefix(
    drawing_path: Path,
    rel_posix: str,
    *,
    trace_index: dict[str, Path],
    plan_map: dict[str, dict[str, Any]],
    default_remaining: int | None,
    default_max_steps: int,
    auto_max_steps: bool,
    default_max_expansions: int,
    env: SakuzuEnv,
) -> dict[str, Any] | None:
    """問題の Backplay 開始 prefix 行動列と有効 max_steps / max_expansions を解決する。"""
    if not trace_index:
        return None
    plan_entry = plan_map.get(norm_nfc(rel_posix)) or plan_map.get(norm_nfc(drawing_path.stem))
    rem = (
        int(plan_entry["remaining_clicks"])
        if isinstance(plan_entry, dict) and plan_entry.get("remaining_clicks") is not None
        else default_remaining
    )
    if rem is None:
        return None
    trace_file = trace_index.get(norm_nfc(rel_posix)) or trace_index.get(norm_nfc(drawing_path.stem))
    if trace_file is None or not trace_file.is_file():
        return None

    trace_data = json.loads(trace_file.read_text(encoding="utf-8"))
    if trace_data.get("valid") is False:
        return None
    all_actions = trace_data.get("replay_actions") or trace_data.get("actions") or []
    step_ends = trace_data.get("step_action_end_indices")
    if isinstance(step_ends, list) and len(step_ends) > 0:
        total_clicks = len(step_ends)
    else:
        total_clicks = int(trace_data.get("total_clicks", len(all_actions)))
    if total_clicks <= 0:
        return None

    if rem <= 0 or rem >= total_clicks:
        prefix_slim: list[dict[str, Any]] = []
        eff_rem = total_clicks
    else:
        start_click_idx = total_clicks - rem
        if isinstance(step_ends, list) and len(step_ends) == total_clicks:
            end_act_idx = int(step_ends[start_click_idx - 1])
            prefix_slim = list(all_actions[:end_act_idx])
        else:
            prefix_slim = list(all_actions[:start_click_idx])
        eff_rem = rem

    eff_max_steps = default_max_steps
    if isinstance(plan_entry, dict) and plan_entry.get("max_steps") is not None:
        eff_max_steps = int(plan_entry["max_steps"])
    elif auto_max_steps:
        eff_max_steps = min(default_max_steps, max(eff_rem + 4, int(math.ceil(eff_rem * 1.5))))

    eff_max_exp = (
        int(plan_entry["max_expansions"])
        if isinstance(plan_entry, dict) and plan_entry.get("max_expansions") is not None
        else default_max_expansions
    )
    return {
        "prefix_actions_slim": prefix_slim,
        "prefix_actions_ipc": hydrate_replay_actions(prefix_slim, env),
        "effective_max_steps": eff_max_steps,
        "effective_max_expansions": eff_max_exp,
        "meta": {
            "remaining_clicks": eff_rem,
            "total_clicks": total_clicks,
            "prefix_action_count": len(prefix_slim),
            "trace_file": str(trace_file),
        },
    }


# ---------------------------------------------------------------------------
# 統一 PUCT MCTS ノード & モデル推論アダプタ
# ---------------------------------------------------------------------------


@dataclass
class MctsNode:
    """統一 PUCT MCTS の探索ノード。"""

    actions: list[dict[str, Any]]
    snap: EnvSnapshot
    curr_hash: str
    depth: int
    parent: MctsNode | None = None
    prior: float = 1.0
    action_meta: dict[str, Any] = field(default_factory=dict)
    children: list[MctsNode] = field(default_factory=list)
    pending_candidates: list[dict[str, Any]] | None = None
    visits: int = 0
    value_sum: float = 0.0
    value_pred: float = 0.5
    terminal: bool = False
    proved: bool = False

    @property
    def q_value(self) -> float:
        """このMCTSノードの平均価値推定値Q(s)を返す。"""
        return self.value_sum / max(1, self.visits)


class VisualPolicyRunner:
    """UnifiedAlphaZeroNet（1回順伝播3ヘッド）または旧2モデル構成の推論を統一的に実行する。"""

    def __init__(
        self,
        checkpoint_path: str | Path,
        detector_checkpoint_path: str | Path | None = None,
        *,
        value_weight: float = 2.0,
    ) -> None:
        """チェックポイントを読み込み、方策・価値・定理検出推論ランナーを初期化する。"""
        import torch

        self.torch = torch
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

        ckpt = torch.load(str(checkpoint_path), map_location=self.device, weights_only=False)
        self.arch = str(ckpt.get("arch", "PureClickGeometryNet"))
        self.img_size = int(ckpt.get("img_size", 512))
        self.hm_size = int(ckpt.get("hm_size", 128))
        base_ch = int(ckpt.get("base_ch", 32))

        self.is_unified = True
        self.detector: Any = None
        self.det_theorem_files = [normalize_rel_path(str(f)) for f in ckpt.get("theorem_files", [])]
        self.det_img_size = self.img_size

        net_cls = build_unified_model_class()
        self.model = net_cls(
            num_theorem_classes=len(self.det_theorem_files),
            base_ch=base_ch,
        ).to(self.device)
        load_unified_checkpoint(self.model, ckpt, strict=False)
        self.has_value_head = bool(ckpt.get("has_value_head", True))
        self.use_value_head = bool(self.has_value_head and float(value_weight) > 0.0)
        self.model.eval()
        if self.det_theorem_files:
            self.detector = self.model

        self._policy_cache: dict[str, tuple[list[tuple[float, float, float]], float]] = {}
        self._unified_theorem_cache: dict[str, dict[str, Any]] = {}

    def _infer_ctx(self) -> Any:
        """CUDA利用時はFP16 autocast、CPU時は空コンテキストを返す。"""
        if self.device.type == "cuda":
            return self.torch.amp.autocast("cuda", dtype=self.torch.float16)
        return contextlib.nullcontext()

    def _img_to_tensor(self, img: Any, size: int) -> Any:
        """PIL画像をリサイズして[0, 1]正規化CHWテンソルへ変換する。"""
        from PIL import Image

        if img.size != (size, size):
            img = img.resize((size, size), Image.BILINEAR)
        raw = self.torch.frombuffer(bytearray(img.tobytes()), dtype=self.torch.uint8)
        return raw.view(size, size, 3).permute(2, 0, 1).float() / 255.0

    def predict_peaks_and_value(
        self,
        snap: EnvSnapshot,
        curr_hash: str,
        *,
        max_peaks: int = 12,
    ) -> tuple[list[tuple[float, float, float]], float]:
        """1局面の (NMS ピーク一覧, Value Head 予測値 V ∈ [0, 1]) をキャッシュ付きで推論する。"""
        cached = self._policy_cache.get(curr_hash)
        if cached is not None:
            return cached
        pair = self.torch.cat(
            [
                self._img_to_tensor(snap.curr_image(), self.img_size),
                self._img_to_tensor(snap.goal_image(), self.img_size),
            ],
            dim=0,
        ).unsqueeze(0).to(self.device)
        with self.torch.inference_mode(), self._infer_ctx():
            if self.is_unified:
                out = self.model(pair, compute_theorem=bool(self.det_theorem_files))
                logits = out["policy_logits"]
                v_pred = float(self.torch.sigmoid(out["value_logit"].float()).item()) if self.use_value_head else 0.5
                if out["theorem_preds"] is not None:
                    self._unified_theorem_cache[curr_hash] = {
                        k: v.detach().cpu() for k, v in out["theorem_preds"].items()
                    }
            elif self.use_value_head:
                logits, v_logit = self.model(pair, return_value=True)
                v_pred = float(self.torch.sigmoid(v_logit.float()).item())
            else:
                logits = self.model(pair)
                v_pred = 0.5
            probs = self.torch.softmax(logits.float().flatten(1), dim=1).view(self.hm_size, self.hm_size)
        peaks = extract_nms_peaks(probs, kernel_size=7, max_peaks=max_peaks)
        result = (peaks, v_pred)
        self._policy_cache[curr_hash] = result
        return result

    def detect_theorems(
        self,
        snap: EnvSnapshot,
        env: SakuzuEnv,
        *,
        threshold: float = 0.35,
        top_k: int = 10,
    ) -> list[dict[str, Any]]:
        """統合モデルの定理ヘッド（または別チェックポイント）で公理・定理 OBB 候補を検出し DAG でフィルタする。"""
        if self.detector is None or not self.det_theorem_files:
            return []
        curr_hash = _hash_data_url(snap.curr_data_url)
        preds = self._unified_theorem_cache.get(curr_hash) if self.is_unified else None
        if preds is None:
            pair = self.torch.cat(
                [
                    self._img_to_tensor(snap.curr_image(), self.det_img_size),
                    self._img_to_tensor(snap.goal_image(), self.det_img_size),
                ],
                dim=0,
            ).unsqueeze(0).to(self.device)
            with self.torch.inference_mode(), self._infer_ctx():
                if self.is_unified:
                    preds = self.model(pair, compute_theorem=True)["theorem_preds"]
                else:
                    preds = self.detector(pair)
        if preds is None:
            return []
        raw_dets = decode_theorem_detections(
            preds,
            self.det_theorem_files,
            score_threshold=threshold,
            top_k=top_k * 2,
        )
        out: list[dict[str, Any]] = []
        for d in raw_dets:
            cand = convert_detection_to_candidate(d, env)
            if cand is not None:
                out.append(cand)
                if len(out) >= top_k:
                    break
        return out


# ---------------------------------------------------------------------------
# 統一 PUCT MCTS エンジン（greedy / rollout / mcts を 1 本へ統合）
# ---------------------------------------------------------------------------


def _hash_data_url(data_url: str) -> str:
    """画像データURLのSHA-256ハッシュを計算し、状態変化検知に用いる。"""
    return hashlib.sha256(data_url.encode("ascii", errors="ignore")).hexdigest()


def run_mcts_episode(
    env: SakuzuEnv,
    policy: VisualPolicyRunner,
    drawing_data: dict[str, Any],
    *,
    problem_rel: str,
    prefix_actions: list[dict[str, Any]] | None,
    max_steps: int,
    max_expansions: int,
    branch_k: int,
    c_puct: float,
    temperature: float,
    mcts_theorem_top_m: int,
    mcts_policy_temp: float,
    detector_threshold: float,
    detector_top_k: int,
    auto_theorem_detect: bool,
    auto_detect_threshold: float,
    oracle_theorem_detect: bool,
    time_limit_sec: float,
    rng: random.Random,
    linear_mode: bool = False,
) -> dict[str, Any]:
    """統一 PUCT MCTS（linear_mode=True で greedy/rollout、False で完全木探索）を実行する。"""
    t0 = time.perf_counter()
    init_snap = env.reset(drawing_data, problem_rel=problem_rel, prefix_actions=prefix_actions)
    init_hash = _hash_data_url(init_snap.curr_data_url)
    oracle_cands = build_oracle_candidates(drawing_data, env) if oracle_theorem_detect else []

    root = MctsNode(
        actions=env.clone_state(),
        snap=init_snap,
        curr_hash=init_hash,
        depth=0,
        proved=init_snap.completed,
        terminal=init_snap.completed,
    )
    _, root.value_pred = policy.predict_peaks_and_value(init_snap, init_hash, max_peaks=max(branch_k, 8))

    theorem_search_events: list[dict[str, Any]] = []
    event_nodes: list[tuple[int, MctsNode]] = []
    expansions = 0
    stop_reason = "proved" if root.proved else "max_steps"
    proved_node: MctsNode | None = root if root.proved else None
    best_node: MctsNode = root

    def build_candidates_for_node(node: MctsNode) -> list[dict[str, Any]]:
        """指定MCTSノードで方策ピークと定理検出候補から行動候補列を構築する。"""
        if node.pending_candidates is not None:
            return node.pending_candidates

        cands: list[dict[str, Any]] = []
        # 1. 定理適用候補（通常モードかつ自動定理検出 / oracle 時）
        if node.snap.mode == "normal" and (auto_theorem_detect or oracle_theorem_detect):
            th_cands = (
                oracle_cands
                if oracle_theorem_detect
                else (
                    policy.detect_theorems(
                        node.snap,
                        env,
                        threshold=auto_detect_threshold if auto_theorem_detect else detector_threshold,
                        top_k=detector_top_k,
                    )
                    if policy.detector is not None
                    else []
                )
            )
            for rank_i, tc in enumerate(th_cands[: max(1, mcts_theorem_top_m)]):
                cands.append(
                    {
                        "kind": "theorem",
                        "prior": max(0.05, float(tc.get("score", 0.5))),
                        "candidate": tc,
                        "theorem_file": tc["theoremFile"],
                        "theorem_rank": rank_i,
                    }
                )

        # 2. 通常クリック候補（PureClickGeometryNet の NMS ピーク上位 K）
        peaks, _ = policy.predict_peaks_and_value(
            node.snap,
            node.curr_hash,
            max_peaks=max(branch_k * 2, 12),
        )
        p_sum = sum(p for _, _, p in peaks[:branch_k]) or 1.0
        for rank_i, (u, v, prob) in enumerate(peaks[:branch_k]):
            cands.append(
                {
                    "kind": "click",
                    "u": float(u),
                    "v": float(v),
                    "rank": rank_i,
                    "prior": float(prob) / p_sum,
                    "raw_prob": float(prob),
                }
            )
        node.pending_candidates = cands
        return cands

    def expand_one_candidate(node: MctsNode, cand: dict[str, Any]) -> MctsNode | None:
        """指定ノードから1候補行動を環境で実行し、子ノードを生成して返す。"""
        nonlocal expansions
        env.restore_state(node.actions)
        expansions += 1

        if cand["kind"] == "theorem":
            tc = cand["candidate"]
            snap, res = env.step_theorem_candidates([tc], disable_on_empty=False)
            if not res.get("accepted", False):
                return None
            child_hash = _hash_data_url(snap.curr_data_url)
            _, v_pred = policy.predict_peaks_and_value(snap, child_hash, max_peaks=max(branch_k, 8))
            child = MctsNode(
                actions=env.clone_state(),
                snap=snap,
                curr_hash=child_hash,
                depth=node.depth + 1,
                parent=node,
                prior=float(cand["prior"]),
                action_meta={
                    "kind": "theorem",
                    "action_kind": "theorem_submit",
                    "theorem_file": cand["theorem_file"],
                    "theorem_rank": cand["theorem_rank"],
                },
                value_pred=1.0 if snap.completed else v_pred,
                proved=snap.completed,
                terminal=snap.completed or (node.depth + 1 >= max_steps),
            )
            ev_idx = len(theorem_search_events)
            theorem_search_events.append(
                {
                    "theorem_file": cand["theorem_file"],
                    "score": float(tc.get("score", 0.5)),
                    "obb": tc.get("obb"),
                    "depth": child.depth,
                    "prefix_action_count": len(node.actions),
                    "visits": 0,
                    "q_value": 0.0,
                    "led_to_proof": False,
                }
            )
            event_nodes.append((ev_idx, child))
            return child

        u, v = float(cand["u"]), float(cand["v"])
        snap, res = env.step_click(u, v)
        # 定理適用アイコンをクリックして定理検出要求が返った場合は自動接続する
        if res.get("requestTheoremDetect", False):
            th_cands = (
                oracle_cands
                if oracle_theorem_detect
                else (
                    policy.detect_theorems(snap, env, threshold=detector_threshold, top_k=detector_top_k)
                    if policy.detector is not None
                    else []
                )
            )
            snap, _ = env.step_theorem_candidates(th_cands, disable_on_empty=True)

        child_hash = _hash_data_url(snap.curr_data_url)
        if child_hash == node.curr_hash and snap.mode == node.snap.mode:
            return None
        _, v_pred = policy.predict_peaks_and_value(snap, child_hash, max_peaks=max(branch_k, 8))
        return MctsNode(
            actions=env.clone_state(),
            snap=snap,
            curr_hash=child_hash,
            depth=node.depth + 1,
            parent=node,
            prior=float(cand["prior"]),
            action_meta={
                "kind": "click",
                "u": u,
                "v": v,
                "rank": int(cand["rank"]),
                "action_kind": str(res.get("actionKind", "click")),
            },
            value_pred=1.0 if snap.completed else v_pred,
            proved=snap.completed,
            terminal=snap.completed or (node.depth + 1 >= max_steps),
        )

    def backpropagate(path: list[MctsNode], leaf_value: float) -> None:
        """葉ノードの評価値を探索経路上の全祖先ノードへ逆伝播する。"""
        for n in path:
            n.visits += 1
            n.value_sum += leaf_value

    def select_puct_child(node: MctsNode) -> MctsNode | None:
        """PUCTスコアが最大となる未終了の子ノードを選択する。"""
        active = [ch for ch in node.children if not ch.terminal]
        if not active:
            return None
        sqrt_n = math.sqrt(max(1, node.visits))
        return max(
            active,
            key=lambda ch: ch.q_value + c_puct * ch.prior * sqrt_n / (1.0 + ch.visits),
        )

    if proved_node is None and linear_mode:
        # Greedy (temperature == 0) / GRPO Rollout (temperature > 0) — 同一の単一パス
        cur = root
        visited_hashes = {root.curr_hash}
        for _ in range(max_steps):
            cands = build_candidates_for_node(cur)
            if not cands:
                stop_reason = "no_candidates"
                break
            ordered = list(cands)
            if temperature > 1e-3 and len(ordered) > 1:
                weights = [max(1e-6, float(c["prior"])) ** (1.0 / temperature) for c in ordered]
                chosen_idx = rng.choices(range(len(ordered)), weights=weights, k=1)[0]
                ordered = [ordered[chosen_idx]] + [c for i, c in enumerate(ordered) if i != chosen_idx]

            next_node: MctsNode | None = None
            for cand in ordered:
                child = expand_one_candidate(cur, cand)
                if child is not None and child.curr_hash not in visited_hashes:
                    cur.children.append(child)
                    next_node = child
                    break
            if next_node is None:
                stop_reason = "stuck_no_change"
                break
            visited_hashes.add(next_node.curr_hash)
            backpropagate([cur, next_node], next_node.value_pred)
            cur = next_node
            best_node = cur
            if cur.proved:
                proved_node = cur
                stop_reason = "proved"
                break
    elif proved_node is None:
        # 完全 PUCT MCTS 木探索
        while expansions < max_expansions:
            if time_limit_sec > 0.0 and (time.perf_counter() - t0) >= time_limit_sec:
                stop_reason = "time_limit"
                break

            node = root
            path = [root]
            ancestor_hashes = {root.curr_hash}

            while True:
                cands = build_candidates_for_node(node)
                if cands:
                    cand = cands.pop(0)
                    child = expand_one_candidate(node, cand)
                    if child is None or child.curr_hash in ancestor_hashes:
                        backpropagate(path, 0.0)
                        break
                    node.children.append(child)
                    backpropagate(path + [child], child.value_pred)
                    if child.value_pred > best_node.value_pred or child.proved:
                        best_node = child
                    if child.proved:
                        proved_node = child
                        stop_reason = "proved"
                    break

                nxt = select_puct_child(node)
                if nxt is None:
                    node.terminal = True
                    backpropagate(path, node.value_pred)
                    break
                node = nxt
                path.append(node)
                ancestor_hashes.add(node.curr_hash)

            if proved_node is not None:
                break
            if root.terminal:
                stop_reason = "tree_exhausted"
                break
        if proved_node is None and expansions >= max_expansions:
            stop_reason = "max_expansions"

    chosen = proved_node if proved_node is not None else best_node
    chosen_path: list[MctsNode] = []
    p_cur: MctsNode | None = chosen
    while p_cur is not None:
        chosen_path.append(p_cur)
        p_cur = p_cur.parent
    chosen_path.reverse()
    chosen_ids = {id(n) for n in chosen_path}

    for ev_idx, ev_node in event_nodes:
        ev = theorem_search_events[ev_idx]
        ev["visits"] = int(ev_node.visits)
        ev["q_value"] = round(ev_node.q_value, 5)
        if proved_node is not None and id(ev_node) in chosen_ids:
            ev["led_to_proof"] = True

    mcts_policy_trace: list[dict[str, Any]] = []
    for step_i in range(max(0, len(chosen_path) - 1)):
        p_node = chosen_path[step_i]
        c_node = chosen_path[step_i + 1]
        if not p_node.children:
            continue
        if mcts_policy_temp <= 1e-3:
            max_v = max(ch.visits for ch in p_node.children)
            raw_ws = [1.0 if ch.visits == max_v else 0.0 for ch in p_node.children]
        else:
            inv_tau = 1.0 / mcts_policy_temp
            raw_ws = [float(max(1, ch.visits)) ** inv_tau for ch in p_node.children]
        w_tot = sum(raw_ws) or 1.0
        cand_entries: list[dict[str, Any]] = []
        chosen_child_idx = -1
        for ch_i, (ch, w_val) in enumerate(zip(p_node.children, raw_ws)):
            is_ch = ch is c_node
            if is_ch:
                chosen_child_idx = ch_i
            am = ch.action_meta
            cand_entries.append(
                {
                    "kind": str(am.get("kind", "click")),
                    "u": am.get("u"),
                    "v": am.get("v"),
                    "rank": am.get("rank"),
                    "visits": int(ch.visits),
                    "visit_prob": round(w_val / w_tot, 6),
                    "q_value": round(ch.q_value, 5),
                    "prior": round(float(ch.prior), 6),
                    "action_kind": str(am.get("action_kind", "")),
                    "theorem_file": am.get("theorem_file"),
                    "theorem_rank": am.get("theorem_rank"),
                    "is_chosen": is_ch,
                }
            )
        mcts_policy_trace.append(
            {
                "step": step_i,
                "depth": int(p_node.depth),
                "mode": p_node.snap.mode,
                "curr_hash": p_node.curr_hash,
                "prefix_action_count": len(p_node.actions),
                "parent_visits": int(p_node.visits),
                "parent_q": round(p_node.q_value, 5),
                "temperature": mcts_policy_temp,
                "chosen_child_index": chosen_child_idx,
                "candidates": cand_entries,
            }
        )

    steps = len(chosen_path) - 1
    proved = proved_node is not None
    return {
        "proved": proved,
        "stop_reason": stop_reason,
        "steps": steps,
        "expansions": expansions,
        "elapsed_sec": round(time.perf_counter() - t0, 3),
        "reward": compute_sparse_reward(proved, steps, max_steps),
        "goal_evaluation": chosen.snap.goal_eval,
        "replay_actions": slim_replay_actions(chosen.actions),
        "mcts_policy_trace": mcts_policy_trace,
        "theorem_search_events": theorem_search_events,
        "final_curr_data_url": chosen.snap.curr_data_url,
        "goal_data_url": chosen.snap.goal_data_url,
    }


# ---------------------------------------------------------------------------
# バッチ / 並列実行エントリポイント
# ---------------------------------------------------------------------------


def _run_eval_worker(payload: dict[str, Any]) -> dict[str, Any]:
    """並列評価ワーカーのエントリポイントとして担当問題群を評価する。"""
    args = argparse.Namespace(**payload["args"])
    entries = [(int(i), Path(p), str(rel)) for i, p, rel in payload["entries"]]
    return _eval_entries_on_worker(args, entries)


def _eval_entries_on_worker(
    args: argparse.Namespace,
    entries: list[tuple[int, Path, str]],
) -> dict[str, Any]:
    """単一ワーカー内でモデルと環境を初期化し、割り当て問題列を順次評価する。"""
    raw_mode = str(getattr(args, "search_mode", "auto"))
    if raw_mode == "auto":
        mode = "mcts" if int(args.beam_width) > 1 else "greedy"
    elif raw_mode == "beam":
        mode = "mcts"
    else:
        mode = raw_mode

    policy = VisualPolicyRunner(
        args.checkpoint,
        args.detector_checkpoint,
        value_weight=float(args.value_weight),
    )
    detector_mode = (
        "detector" if policy.detector is not None
        else ("oracle" if args.oracle_theorem_detect else "none")
    )
    out_root = Path(args.output)
    out_root.mkdir(parents=True, exist_ok=True)
    trace_index = load_backplay_index(Path(args.backplay_trace_dir) if args.backplay_trace_dir else None)
    plan_map = load_backplay_plan(Path(args.backplay_plan) if args.backplay_plan else None)

    rows: list[tuple[int, dict[str, Any]]] = []
    rollout_groups: list[tuple[int, dict[str, Any]]] = []

    with SakuzuEnv.from_node_worker(
        drawings_root=args.drawings_root,
        dag_json_path=args.dag_json,
    ) as env:
        for orig_idx, drawing_path, rel_posix in entries:
            drawing_data = json.loads(drawing_path.read_text(encoding="utf-8"))
            bp = resolve_backplay_prefix(
                drawing_path,
                rel_posix,
                trace_index=trace_index,
                plan_map=plan_map,
                default_remaining=args.remaining_clicks,
                default_max_steps=int(args.max_steps),
                auto_max_steps=bool(args.backplay_auto_max_steps),
                default_max_expansions=int(args.max_expansions),
                env=env,
            )
            eff_max_steps = bp["effective_max_steps"] if bp else int(args.max_steps)
            eff_max_exp = bp["effective_max_expansions"] if bp else int(args.max_expansions)
            prefix_ipc = bp["prefix_actions_ipc"] if bp else None
            prob_out_dir = out_root / Path(rel_posix).with_suffix("")
            prob_out_dir.mkdir(parents=True, exist_ok=True)

            if mode == "rollout":
                group_size = max(1, int(args.rollout_group_size))
                group_rollouts: list[dict[str, Any]] = []
                proved_cnt = 0
                for g_i in range(group_size):
                    rng = random.Random(int(args.seed) + orig_idx * 997 + g_i * 31)
                    ep = run_mcts_episode(
                        env,
                        policy,
                        drawing_data,
                        problem_rel=rel_posix,
                        prefix_actions=prefix_ipc,
                        max_steps=eff_max_steps,
                        max_expansions=eff_max_steps * int(args.rollout_top_k),
                        branch_k=int(args.rollout_top_k),
                        c_puct=float(args.mcts_c_puct),
                        temperature=float(args.rollout_temperature),
                        mcts_theorem_top_m=int(args.mcts_theorem_top_m),
                        mcts_policy_temp=float(args.mcts_policy_temperature),
                        detector_threshold=float(args.detector_threshold),
                        detector_top_k=int(args.detector_top_k),
                        auto_theorem_detect=bool(args.auto_theorem_detect),
                        auto_detect_threshold=float(args.auto_detect_threshold),
                        oracle_theorem_detect=bool(args.oracle_theorem_detect),
                        time_limit_sec=float(args.mcts_time_limit_sec),
                        rng=rng,
                        linear_mode=True,
                    )
                    if ep["proved"]:
                        proved_cnt += 1
                    group_rollouts.append(
                        {
                            "rollout_index": g_i,
                            "proved": ep["proved"],
                            "reward": ep["reward"],
                            "steps": ep["steps"],
                            "stop_reason": ep["stop_reason"],
                            "replay_actions": ep["replay_actions"],
                        }
                    )
                best_ep = max(group_rollouts, key=lambda r: (int(r["proved"]), float(r["reward"])))
                result_obj = {
                    "theorem": drawing_path.stem,
                    "relative_path": rel_posix,
                    "source_drawing_path": str(drawing_path),
                    "search_mode": "rollout",
                    "proved": proved_cnt > 0,
                    "proved_rollouts": proved_cnt,
                    "group_size": group_size,
                    "steps": best_ep["steps"],
                    "expansions": sum(int(r["steps"]) for r in group_rollouts),
                    "stop_reason": best_ep["stop_reason"],
                    "replay_actions": best_ep["replay_actions"],
                    "backplay": bp["meta"] if bp else None,
                    "rollouts": group_rollouts,
                }
                (prob_out_dir / "eval_result.json").write_text(
                    json.dumps(result_obj, ensure_ascii=False, indent=2),
                    encoding="utf-8",
                )
                rollout_groups.append(
                    (
                        orig_idx,
                        {
                            "theorem": drawing_path.stem,
                            "relative_path": rel_posix,
                            "group_size": group_size,
                            "proved_rollouts": proved_cnt,
                            "eval_result_path": str(prob_out_dir / "eval_result.json"),
                        },
                    )
                )
                rows.append((orig_idx, result_obj))
            else:
                rng = random.Random(int(args.seed) + orig_idx * 997)
                ep = run_mcts_episode(
                    env,
                    policy,
                    drawing_data,
                    problem_rel=rel_posix,
                    prefix_actions=prefix_ipc,
                    max_steps=eff_max_steps,
                    max_expansions=eff_max_exp if mode == "mcts" else eff_max_steps * int(args.branch_k),
                    branch_k=int(args.branch_k),
                    c_puct=float(args.mcts_c_puct),
                    temperature=0.0,
                    mcts_theorem_top_m=int(args.mcts_theorem_top_m),
                    mcts_policy_temp=float(args.mcts_policy_temperature),
                    detector_threshold=float(args.detector_threshold),
                    detector_top_k=int(args.detector_top_k),
                    auto_theorem_detect=bool(args.auto_theorem_detect),
                    auto_detect_threshold=float(args.auto_detect_threshold),
                    oracle_theorem_detect=bool(args.oracle_theorem_detect),
                    time_limit_sec=float(args.mcts_time_limit_sec),
                    rng=rng,
                    linear_mode=(mode == "greedy"),
                )
                if not args.no_save_images:
                    img_dir = prob_out_dir / "images"
                    img_dir.mkdir(parents=True, exist_ok=True)
                    decode_data_url_png(ep["goal_data_url"]).save(img_dir / "goal_0000.png")
                    decode_data_url_png(ep["final_curr_data_url"]).save(img_dir / "final.png")

                result_obj = {
                    "theorem": drawing_path.stem,
                    "relative_path": rel_posix,
                    "source_drawing_path": str(drawing_path),
                    "detector_mode": detector_mode,
                    "search_mode": mode,
                    "use_value_head": policy.use_value_head,
                    "proved": ep["proved"],
                    "steps": ep["steps"],
                    "expansions": ep["expansions"],
                    "elapsed_sec": ep["elapsed_sec"],
                    "reward": ep["reward"],
                    "stop_reason": ep["stop_reason"],
                    "goal_evaluation": ep["goal_evaluation"],
                    "replay_actions": ep["replay_actions"],
                    "mcts_policy_trace": ep["mcts_policy_trace"],
                    "theorem_search_events": ep["theorem_search_events"],
                    "backplay": bp["meta"] if bp else None,
                }
                (prob_out_dir / "eval_result.json").write_text(
                    json.dumps(result_obj, ensure_ascii=False, indent=2),
                    encoding="utf-8",
                )
                rows.append((orig_idx, result_obj))
                status = "PROVED" if ep["proved"] else ep["stop_reason"]
                print(
                    f"[{orig_idx + 1}] {rel_posix} -> {status} "
                    f"(steps={ep['steps']}, exp={ep['expansions']}, {ep['elapsed_sec']:.1f}s)",
                    flush=True,
                )

    return {
        "rows": rows,
        "rollout_groups": rollout_groups,
        "meta": {"detector_mode": detector_mode, "use_value_head": policy.use_value_head},
    }


def run_eval(args: argparse.Namespace) -> None:
    """単一または並列ワーカーで評価・探索を実行し summary.json 等を書き出す。"""
    t0 = time.perf_counter()
    raw_entries = collect_drawing_entries(args.drawing or ["public/drawings"], args.theorem)
    plan_map = load_backplay_plan(Path(args.backplay_plan) if args.backplay_plan else None)
    if plan_map:
        filtered = [
            (p, rel)
            for p, rel in raw_entries
            if norm_nfc(rel) in plan_map or norm_nfc(p.stem) in plan_map
        ]
        if filtered:
            raw_entries = filtered

    indexed = [(i, p, rel) for i, (p, rel) in enumerate(raw_entries)]
    workers = 1 if args.headed else min(max(1, int(args.workers)), max(1, len(indexed)))
    out_root = Path(args.output)
    out_root.mkdir(parents=True, exist_ok=True)

    all_rows: list[tuple[int, dict[str, Any]]] = []
    all_groups: list[tuple[int, dict[str, Any]]] = []
    meta: dict[str, Any] = {}

    if workers > 1:
        chunks: list[list[tuple[int, str, str]]] = [[] for _ in range(workers)]
        for idx, p, rel in indexed:
            chunks[idx % workers].append((idx, str(p), rel))
        payloads = [{"args": dict(vars(args)), "entries": ch} for ch in chunks if ch]
        with ProcessPoolExecutor(max_workers=len(payloads)) as pool:
            for fut in as_completed([pool.submit(_run_eval_worker, pl) for pl in payloads]):
                res = fut.result()
                if not meta and res.get("meta"):
                    meta = dict(res["meta"])
                all_rows.extend(res.get("rows", []))
                all_groups.extend(res.get("rollout_groups", []))
    else:
        res = _eval_entries_on_worker(args, indexed)
        meta = dict(res.get("meta", {}))
        all_rows.extend(res.get("rows", []))
        all_groups.extend(res.get("rollout_groups", []))

    all_rows.sort(key=lambda pair: pair[0])
    results = [r for _, r in all_rows]
    proved_cnt = sum(1 for r in results if r.get("proved"))
    elapsed = round(time.perf_counter() - t0, 2)

    summary = {
        "total": len(results),
        "proved_count": proved_cnt,
        "proved_rate": round(proved_cnt / max(1, len(results)), 4),
        "elapsed_sec": elapsed,
        "workers": workers,
        "detector_mode": meta.get("detector_mode", "none"),
        "use_value_head": bool(meta.get("use_value_head", False)),
        "search_mode": args.search_mode,
        "checkpoint": str(args.checkpoint),
        "detector_checkpoint": str(args.detector_checkpoint) if args.detector_checkpoint else None,
        "results": results,
    }
    summary_path = out_root / "summary.json"
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    if all_groups:
        all_groups.sort(key=lambda pair: pair[0])
        groups = [g for _, g in all_groups]
        rollout_idx = {
            "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "checkpoint": str(args.checkpoint),
            "group_count": len(groups),
            "total_rollouts": sum(int(g.get("group_size", 0)) for g in groups),
            "proved_rollouts": sum(int(g.get("proved_rollouts", 0)) for g in groups),
            "elapsed_sec": elapsed,
            "groups": groups,
        }
        (out_root / "rollouts_index.json").write_text(
            json.dumps(rollout_idx, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    status = "OK" if len(results) > 0 else "FAIL"
    print(
        f"\n[{status}] eval_visual_student summary: proved={proved_cnt}/{len(results)} "
        f"({summary['proved_rate'] * 100:.1f}%), mode={args.search_mode}, elapsed={elapsed:.1f}s -> {summary_path}",
        flush=True,
    )


def main() -> None:
    """コマンドライン引数を解析して視覚生徒モデルの評価を実行する。"""
    parser = argparse.ArgumentParser(description="Unified PUCT MCTS evaluator for PureClickGeometryNet + TheoremDetectorNet")
    parser.add_argument("--backend", choices=("node",), default="node", help="互換フラグ（Node Skia 固定）")
    parser.add_argument("--drawing", action="append", default=None, help="対象JSONファイルまたはディレクトリ（複数可。既定: public/drawings）")
    parser.add_argument("--theorem", default=None, help="問題名の部分一致フィルタ")
    parser.add_argument("--checkpoint", default="work/checkpoints/unified/best.pt", help="通常モード AI チェックポイント（既定: work/checkpoints/unified/best.pt）")
    parser.add_argument("--detector-checkpoint", default=None, help="定理検出 AI チェックポイント（任意）")
    parser.add_argument("--detector-threshold", type=float, default=0.35)
    parser.add_argument("--detector-top-k", type=int, default=10)
    parser.add_argument("--auto-theorem-detect", action="store_true")
    parser.add_argument("--auto-detect-threshold", type=float, default=0.55)
    parser.add_argument("--output", default="work/eval_runs/mcts_v1")
    parser.add_argument("--drawings-root", default="public/drawings")
    parser.add_argument("--dag-json", default="work/theorem_dag.json", help="定理依存DAG JSON（既定: work/theorem_dag.json。無ければ drawings-root から構築）")
    parser.add_argument("--max-steps", type=int, default=60)
    parser.add_argument("--search-mode", choices=("auto", "greedy", "beam", "mcts", "rollout"), default="mcts")
    parser.add_argument("--workers", type=int, default=1)
    parser.add_argument("--rollout-group-size", type=int, default=8)
    parser.add_argument("--rollout-temperature", type=float, default=0.8)
    parser.add_argument("--rollout-top-k", type=int, default=6)
    parser.add_argument("--rollout-step-penalty", type=float, default=0.08)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--beam-width", type=int, default=1)
    parser.add_argument("--branch-k", type=int, default=4)
    parser.add_argument("--max-expansions", type=int, default=120)
    parser.add_argument("--value-weight", type=float, default=2.0)
    parser.add_argument("--mcts-c-puct", type=float, default=1.5)
    parser.add_argument("--mcts-theorem-top-m", type=int, default=3)
    parser.add_argument("--mcts-policy-temperature", type=float, default=1.0)
    parser.add_argument("--mcts-time-limit-sec", type=float, default=0.0)
    parser.add_argument("--oracle-theorem-detect", action="store_true")
    parser.add_argument("--backplay-trace-dir", default=None)
    parser.add_argument("--remaining-clicks", type=int, default=None)
    parser.add_argument("--backplay-plan", default=None)
    parser.add_argument("--backplay-auto-max-steps", action="store_true")
    parser.add_argument("--no-save-images", action="store_true")
    parser.add_argument("--headed", action="store_true")
    parser.add_argument("--speed", type=float, default=1.0)
    run_eval(parser.parse_args())


if __name__ == "__main__":
    main()
