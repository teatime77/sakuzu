#!/usr/bin/env python3
"""探索軌跡を依存グラフ逆探索剪定＋多峰性 MCTS ターゲット蒸留する蒸留スクリプト。

Phase R3-5:
    - `SakuzuEnv.prune_proof()`（TypeScript 側の `dependencies()` 有向グラフ逆探索 BFS）で
      成功軌跡から空振り・不要補助線・無関係な定理適用を除去した最短本質証明を生成する。
    - 多峰性 MCTS 訪問確率分布（`mcts_policy/`）、失敗 Value 負例（`failed_value/`）、
      定理検出フィードバック（`positives/`・`hard_negatives/`）を次ラウンド学習用に書き出す。

使い方:
    python3 src/py/train/distill_trajectories.py --use-mcts-policy --workers 2 --overwrite

コマンドラインオプション:
    --eval-dir <dir>                 eval_visual_student.py の出力ディレクトリ（複数指定可。既定: work/eval_runs/mcts_v1）
    --output <dir>                   蒸留データセットの出力先ディレクトリ（既定: work/dataset_distilled）
    --backend {node}                 互換フラグ（Node Skia 固定）
    --drawings-root <dir>            元問題 JSON および定理参照ルート（既定: public/drawings）
    --extra-drawings-root <dir>      元問題 JSON を追加検索するルート（既定: public/exercises、複数可）
    --grid-size <N>                  .f16z ターゲットマップ解像度（既定: 128）
    --sigma-px <px>                  ガウシアンターゲット標準偏差（既定: 10.0）
    --value-gamma <float>            成功軌跡の Value ターゲット割引率（既定: 0.96）
    --max-prune-replays <N>          剪定リプレイ上限（互換オプション）
    --no-semantic-prune              依存グラフ逆探索剪定を無効化する
    --no-recovery / --max-recovery-steps <N>  リカバリ蒸留設定（互換オプション）
    --no-failed-value                失敗エピソードからの Value 負例（value_target=0）生成を無効化
    --max-failed-steps <N>           1 失敗エピソードあたり抽出する最大ステップ数
    --use-mcts-policy                MCTS 訪問確率分布から多峰性ターゲットマップ（mcts_policy/）を蒸留
    --mcts-min-visit-prob <float>    多峰性ピークに含める最小訪問確率
    --export-theorem-feedback <dir>  定理探索の正例／誤発火ハードネガティブ出力先（既定: work/theorem_fb。空文字で無効）
    --hn-max-q-value <float>         ハードネガティブとして採用する最大 Q 値上限
    --backplay-tail-only             Backplay 実行時に AI が自力で解いた末尾区間のみを蒸留
    --workers <N>                    並列 Node Skia ワーカー数
    --theorem <keyword>              対象問題の部分一致フィルタ
    --overwrite                      既存出力ディレクトリを上書き再生成する
    --dry-run                        対象 eval_result.json 件数のみ確認して終了する

出力ファイルフォーマット:
    1. 蒸留データセット（<output>/{clean, mcts_policy, failed_value}/<tag>/）:
       - curr_XXXX.png, goal.png, map_XXXX.f16z（failed_value 時は map なし）
       - workspace_samples.json :
         {
           "status": "ok",
           "distill_kind": "clean" | "mcts_policy" | "failed_value",
           "theorem_group": "<元問題stem>",
           "relative_path": "<相対パス>",
           "frame_size": 512,
           "grid_size": 128,
           "episode_completed": true | false,
           "samples": [
             {
               "step": 0,
               "curr_image": "curr_0000.png",
               "goal_image": "goal.png",
               "target_map": "map_0000.f16z",   // failed_value 時は ""
               "targets": [ ... ],
               "op_kind": "click" | "mcts_policy" | "failed_value",
               "mode": "normal",
               "peak_x": 0.5,
               "peak_y": 0.5,
               "train_policy": true | false,
               "value_target": 0.96             // failed_value 時は 0.0
             }
           ]
         }
    2. 蒸留サマリー（<output>/distill_summary.json）:
       {
         "clean_samples": 120,
         "mcts_policy_samples": 80,
         "recovery_samples": 0,
         "failed_value_samples": 45,
         "theorem_feedback_positives": 14,
         "theorem_feedback_hard_negatives": 22,
         "pruned_units": 9
       }
    3. 定理検出フィードバック（--export-theorem-feedback 指定時 -> <dir>/{positives, hard_negatives}/<tag>_XXX/）:
       - curr.png, goal.png
       - meta.json :
         {
           "theorem_group": "<問題stem>",
           "relative_path": "<相対パス>",
           "theorem_file": "01_lines_and_angles/...",
           "obb": { "cxNorm": 0.5, "cyNorm": 0.5, "wNorm": 0.4, "hNorm": 0.3, "angleDeg": 15.0, "flipH": false, "flipV": false },
           "score": 0.72,
           "q_value": 0.85,
           "visits": 6,
           "led_to_proof": true | false
         }

サマリー出力の意味:
    例: [OK] distill_trajectories summary: episodes=46, clean=120, mcts_policy=80, failed_value=45, th_pos=14, th_hn=22, pruned_units=9 -> work/dataset_distilled/distill_summary.json
    - [OK] / [WARN] : 1 サンプル以上を蒸留して distill_summary.json を保存できたら [OK]、抽出 0 件なら [WARN]
    - episodes      : 処理対象として解決できた eval_result.json 件数
    - clean         : 依存グラフ剪定後の最短本質証明から生成したサンプル数
    - mcts_policy   : MCTS 訪問確率分布から生成した多峰性ポリシーサンプル数
    - failed_value  : 失敗エピソードから抽出した Value 負例サンプル数
    - th_pos / th_hn: 書き出した定理検出の正例数 / 誤発火ハードネガティブ数
    - pruned_units  : 依存グラフ逆探索で除去した不要操作ユニット総数
"""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
import json
import math
from pathlib import Path
import re
import shutil
import sys
from typing import Any

import numpy as np

ROOT_DIR = Path(__file__).resolve().parents[3]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from src.py.train.eval_visual_student import hydrate_replay_actions
from src.py.env.sakuzu_env import (
    SakuzuEnv,
    decode_data_url_png,
    norm_nfc,
    save_target_map_f16z,
)


# ---------------------------------------------------------------------------
# 共通ヘルパー（ガウシアンターゲットマップ合成・問題ファイル解決）
# ---------------------------------------------------------------------------


def sanitize_tag(text: str) -> str:
    """ファイル名に安全に使える文字だけを残したタグ文字列へ整形する。"""
    return re.sub(r"[^0-9A-Za-z_\u3040-\u30ff\u4e00-\u9fff-]+", "_", text).strip("_") or "ep"


def build_gaussian_target_map(
    peaks: list[tuple[float, float, float]],
    *,
    grid_size: int = 128,
    frame_size: int = 512,
    sigma_px: float = 10.0,
) -> np.ndarray:
    """複数の正規化ピーク (u, v, weight) から 128x128 距離場ターゲットマップを合成する。"""
    grid = np.zeros((grid_size, grid_size), dtype=np.float32)
    if not peaks:
        return grid
    ys = (np.arange(grid_size, dtype=np.float32) + 0.5) * (frame_size / grid_size)
    xs = (np.arange(grid_size, dtype=np.float32) + 0.5) * (frame_size / grid_size)
    xx, yy = np.meshgrid(xs, ys)
    denom = 2.0 * float(sigma_px) * float(sigma_px)

    max_w = max(w for _, _, w in peaks) or 1.0
    for u, v, w in peaks:
        cx = float(u) * frame_size
        cy = float(v) * frame_size
        g = np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / denom) * (float(w) / max_w)
        grid = np.maximum(grid, g.astype(np.float32))
    return grid


def collect_eval_results(eval_dirs: list[str], theorem_filter: str | None) -> list[Path]:
    """指定された評価ディレクトリ群から eval_result.json パス一覧を収集する。"""
    out: list[Path] = []
    seen: set[Path] = set()
    kw = norm_nfc(theorem_filter) if theorem_filter else None
    for raw in eval_dirs:
        p = Path(raw).resolve()
        if p.is_file() and p.name == "eval_result.json":
            cands = [p]
        elif p.is_dir():
            cands = sorted(p.rglob("eval_result.json"))
        else:
            continue
        for jf in cands:
            if jf in seen:
                continue
            if kw is not None and kw not in norm_nfc(str(jf)):
                continue
            seen.add(jf)
            out.append(jf)
    return out


def build_stem_index(roots: list[Path]) -> dict[str, Path]:
    """問題 JSON の stem / 相対パス -> 絶対パス索引を構築する。"""
    idx: dict[str, Path] = {}
    for root in roots:
        if not root.exists():
            continue
        for jf in sorted(root.rglob("*.json")):
            rel = norm_nfc(jf.relative_to(root).as_posix())
            idx.setdefault(rel, jf.resolve())
            idx.setdefault(norm_nfc(jf.stem), jf.resolve())
    return idx


def resolve_source_drawing(ev: dict[str, Any], stem_index: dict[str, Path]) -> Path | None:
    """eval_result.json から元の問題 JSON パスを解決する。"""
    src = ev.get("source_drawing_path")
    if isinstance(src, str) and src.strip():
        p = Path(src)
        if p.is_file():
            return p.resolve()
    rel = ev.get("relative_path")
    if isinstance(rel, str) and norm_nfc(rel) in stem_index:
        return stem_index[norm_nfc(rel)]
    th = ev.get("theorem")
    if isinstance(th, str) and norm_nfc(th) in stem_index:
        return stem_index[norm_nfc(th)]
    return None


# ---------------------------------------------------------------------------
# 単一エピソード蒸留（依存グラフ剪定＋MCTS多峰性＋定理フィードバック）
# ---------------------------------------------------------------------------


def distill_one_episode(
    env: SakuzuEnv,
    eval_path: Path,
    ev: dict[str, Any],
    source_path: Path,
    *,
    out_root: Path,
    th_fb_root: Path | None,
    grid_size: int,
    sigma_px: float,
    value_gamma: float,
    no_semantic_prune: bool,
    no_failed_value: bool,
    max_failed_steps: int,
    use_mcts_policy: bool,
    mcts_min_visit_prob: float,
    hn_max_q_value: float,
    backplay_tail_only: bool,
) -> dict[str, int]:
    """1件の eval_result.json を蒸留し、生成サンプル件数カウンタを返す。"""
    counts = {
        "clean_samples": 0,
        "mcts_policy_samples": 0,
        "recovery_samples": 0,
        "failed_value_samples": 0,
        "theorem_feedback_positives": 0,
        "theorem_feedback_hard_negatives": 0,
        "pruned_units": 0,
    }

    drawing_data = json.loads(source_path.read_text(encoding="utf-8"))
    rel_posix = str(ev.get("relative_path") or source_path.name)
    theorem_group = str(ev.get("theorem") or source_path.stem)
    tag = sanitize_tag(f"{theorem_group}_{eval_path.parent.name}")
    proved = bool(ev.get("proved", False))
    replay_slim = list(ev.get("replay_actions") or [])
    replay_ipc = hydrate_replay_actions(replay_slim, env)
    bp_meta = ev.get("backplay") if isinstance(ev.get("backplay"), dict) else None
    prefix_cnt = int(bp_meta.get("prefix_action_count", 0)) if (backplay_tail_only and bp_meta) else 0

    # 1. 成功エピソード：依存グラフ逆探索剪定（prune_proof）＋ clean/ 蒸留
    if proved and replay_ipc:
        final_snap = env.reset(drawing_data, problem_rel=rel_posix, prefix_actions=replay_ipc)
        kept_ops_json: list[dict[str, Any]] | None = None
        if final_snap.completed and not no_semantic_prune:
            prune_res = env.prune_proof()
            counts["pruned_units"] += int(prune_res.get("droppedUnitCount", 0))
            cand_ops = prune_res.get("keptOperationsJson")
            if isinstance(cand_ops, list) and len(cand_ops) > 0:
                kept_ops_json = cand_ops

        # 剪定後の操作列がある場合は、それを正解操作列として compute_target_map_for_op 経由で蒸留する
        # （操作列レベルの依存グラフ剪定で空振り・不要補助線・無関係定理が完全除去される）。
        ep_dir = out_root / "clean" / tag
        ep_dir.mkdir(parents=True, exist_ok=True)
        samples: list[dict[str, Any]] = []
        goal_img_rel = "goal.png"
        goal_saved = False

        if kept_ops_json is not None and not backplay_tail_only:
            pruned_drawing = dict(drawing_data)
            pruned_drawing["operations"] = kept_ops_json
            start_idx = int(pruned_drawing.get("theoremStartIndex", 0))
            env.reset(pruned_drawing, problem_rel=rel_posix)
            prove_ops = kept_ops_json[start_idx:]
            total_ops = len(prove_ops)
            for idx_op, op_json in enumerate(prove_ops):
                tm = env.backend.compute_target_map_for_op(
                    op_json,
                    {"targetMapOptions": {"gridSize": grid_size, "sigmaPx": sigma_px}},
                )
                targets = tm.get("targets") or []
                tmap_obj = tm.get("targetMap") or {}
                vals = tmap_obj.get("values") or []
                if targets and len(vals) == grid_size * grid_size:
                    curr_rel = f"curr_{idx_op:04d}.png"
                    map_rel = f"map_{idx_op:04d}.f16z"
                    decode_data_url_png(tm["currDataUrl"]).save(ep_dir / curr_rel)
                    if not goal_saved:
                        decode_data_url_png(tm["goalDataUrl"]).save(ep_dir / goal_img_rel)
                        goal_saved = True
                    arr = np.asarray(vals, dtype=np.float32).reshape(grid_size, grid_size)
                    save_target_map_f16z(ep_dir / map_rel, arr)
                    rem = max(0, (total_ops - 1) - idx_op)
                    samples.append(
                        {
                            "step": idx_op,
                            "curr_image": curr_rel,
                            "goal_image": goal_img_rel,
                            "target_map": map_rel,
                            "targets": targets,
                            "op_kind": str(op_json.get("op", "click")),
                            "mode": str(tm.get("mode", "normal")),
                            "peak_x": float(tmap_obj.get("peakX", 0.5)),
                            "peak_y": float(tmap_obj.get("peakY", 0.5)),
                            "train_policy": True,
                            "value_target": round(float(value_gamma ** rem), 5),
                        }
                    )
                # 次の操作へ進める
                env.backend.execute_operation(op_json)
        else:
            # Backplay 末尾のみ、または剪定無効時はクリック行動列を順にリプレイして蒸留する
            snap = env.reset(
                drawing_data,
                problem_rel=rel_posix,
                prefix_actions=replay_ipc[:prefix_cnt] if prefix_cnt > 0 else None,
            )
            tail_actions = replay_ipc[prefix_cnt:]
            click_indices = [i for i, a in enumerate(tail_actions) if a.get("kind") == "click"]
            total_clicks = len(click_indices)
            click_pos = 0
            for act in tail_actions:
                if act.get("kind") == "click":
                    u, v = float(act["u"]), float(act["v"])
                    curr_rel = f"curr_{click_pos:04d}.png"
                    map_rel = f"map_{click_pos:04d}.f16z"
                    snap.curr_image().save(ep_dir / curr_rel)
                    if not goal_saved:
                        snap.goal_image().save(ep_dir / goal_img_rel)
                        goal_saved = True
                    arr = build_gaussian_target_map([(u, v, 1.0)], grid_size=grid_size, sigma_px=sigma_px)
                    save_target_map_f16z(ep_dir / map_rel, arr)
                    rem = max(0, (total_clicks - 1) - click_pos)
                    samples.append(
                        {
                            "step": click_pos,
                            "curr_image": curr_rel,
                            "goal_image": goal_img_rel,
                            "target_map": map_rel,
                            "targets": [{"kind": "point", "x": u * 512.0, "y": v * 512.0, "radiusPx": sigma_px}],
                            "op_kind": "click",
                            "mode": snap.mode,
                            "peak_x": u,
                            "peak_y": v,
                            "train_policy": True,
                            "value_target": round(float(value_gamma ** rem), 5),
                        }
                    )
                    snap, _ = env.step_click(u, v)
                    click_pos += 1
                elif act.get("kind") in ("submit_candidates", "submit_theorem_candidates"):
                    opts = act.get("options") if isinstance(act.get("options"), dict) else {}
                    snap, _ = env.step_theorem_candidates(
                        act.get("candidates") or [],
                        disable_on_empty=bool(opts.get("disableOnEmpty", act.get("disableOnEmpty", False))),
                    )

        if samples:
            manifest = {
                "status": "ok",
                "distill_kind": "clean",
                "theorem_group": theorem_group,
                "relative_path": rel_posix,
                "frame_size": 512,
                "grid_size": grid_size,
                "episode_completed": True,
                "samples": samples,
            }
            (ep_dir / "workspace_samples.json").write_text(
                json.dumps(manifest, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            counts["clean_samples"] += len(samples)

    # 2. MCTS 多峰性ポリシー分布 π_MCTS 蒸留（--use-mcts-policy）
    policy_trace = ev.get("mcts_policy_trace") or []
    if use_mcts_policy and policy_trace:
        mp_dir = out_root / "mcts_policy" / tag
        mp_dir.mkdir(parents=True, exist_ok=True)
        mp_samples: list[dict[str, Any]] = []
        goal_saved = False
        env.reset(drawing_data, problem_rel=rel_posix)

        for idx_tr, entry in enumerate(policy_trace):
            pref_n = int(entry.get("prefix_action_count", 0))
            if pref_n < prefix_cnt:
                continue
            peaks: list[tuple[float, float, float]] = []
            for c in entry.get("candidates") or []:
                if c.get("kind") != "click":
                    continue
                vp = float(c.get("visit_prob", 0.0))
                if vp < mcts_min_visit_prob or c.get("u") is None or c.get("v") is None:
                    continue
                peaks.append((float(c["u"]), float(c["v"]), vp))
            if not peaks:
                continue

            snap = env.restore_state(replay_ipc[:pref_n])
            curr_rel = f"curr_{idx_tr:04d}.png"
            map_rel = f"map_{idx_tr:04d}.f16z"
            snap.curr_image().save(mp_dir / curr_rel)
            if not goal_saved:
                snap.goal_image().save(mp_dir / "goal.png")
                goal_saved = True
            arr = build_gaussian_target_map(peaks, grid_size=grid_size, sigma_px=sigma_px)
            save_target_map_f16z(mp_dir / map_rel, arr)
            top_u, top_v, _ = max(peaks, key=lambda x: x[2])
            val_target = 1.0 if proved else float(entry.get("parent_q", 0.0))
            mp_samples.append(
                {
                    "step": idx_tr,
                    "curr_image": curr_rel,
                    "goal_image": "goal.png",
                    "target_map": map_rel,
                    "targets": [
                        {"kind": "point", "x": u * 512.0, "y": v * 512.0, "radiusPx": sigma_px}
                        for u, v, _ in peaks
                    ],
                    "op_kind": "mcts_policy",
                    "mode": snap.mode,
                    "peak_x": top_u,
                    "peak_y": top_v,
                    "train_policy": True,
                    "value_target": round(min(1.0, max(0.0, val_target)), 5),
                }
            )

        if mp_samples:
            manifest = {
                "status": "ok",
                "distill_kind": "mcts_policy",
                "theorem_group": theorem_group,
                "relative_path": rel_posix,
                "frame_size": 512,
                "grid_size": grid_size,
                "episode_completed": proved,
                "samples": mp_samples,
            }
            (mp_dir / "workspace_samples.json").write_text(
                json.dumps(manifest, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            counts["mcts_policy_samples"] += len(mp_samples)

    # 3. 定理検出 AI 向けフィードバック（正例＋探索ハードネガティブ）
    th_events = ev.get("theorem_search_events") or []
    if th_fb_root is not None and th_events:
        env.reset(drawing_data, problem_rel=rel_posix)
        for ev_i, tev in enumerate(th_events):
            led = bool(tev.get("led_to_proof", False))
            q_val = float(tev.get("q_value", 0.0))
            if not led and q_val > hn_max_q_value:
                continue
            bucket = "positives" if led else "hard_negatives"
            fb_dir = th_fb_root / bucket / f"{tag}_{ev_i:03d}"
            fb_dir.mkdir(parents=True, exist_ok=True)
            pref_n = int(tev.get("prefix_action_count", 0))
            snap = env.restore_state(replay_ipc[:pref_n])
            snap.curr_image().save(fb_dir / "curr.png")
            snap.goal_image().save(fb_dir / "goal.png")
            (fb_dir / "meta.json").write_text(
                json.dumps(
                    {
                        "theorem_group": theorem_group,
                        "relative_path": rel_posix,
                        "theorem_file": tev.get("theorem_file"),
                        "obb": tev.get("obb"),
                        "score": tev.get("score"),
                        "q_value": q_val,
                        "visits": tev.get("visits", 0),
                        "led_to_proof": led,
                    },
                    ensure_ascii=False,
                    indent=2,
                ),
                encoding="utf-8",
            )
            if led:
                counts["theorem_feedback_positives"] += 1
            else:
                counts["theorem_feedback_hard_negatives"] += 1

    # 4. 失敗エピソードからの Value Head 負例（value_target = 0.0）
    if not proved and not no_failed_value and replay_ipc:
        fv_dir = out_root / "failed_value" / tag
        fv_dir.mkdir(parents=True, exist_ok=True)
        fv_samples: list[dict[str, Any]] = []
        goal_saved = False
        tail = replay_ipc[prefix_cnt:]
        step_stride = max(1, math.ceil(len(tail) / max(1, max_failed_steps)))
        env.reset(drawing_data, problem_rel=rel_posix)
        for s_idx in range(0, len(tail), step_stride):
            if len(fv_samples) >= max_failed_steps:
                break
            snap = env.restore_state(replay_ipc[: prefix_cnt + s_idx])
            curr_rel = f"curr_{len(fv_samples):04d}.png"
            snap.curr_image().save(fv_dir / curr_rel)
            if not goal_saved:
                snap.goal_image().save(fv_dir / "goal.png")
                goal_saved = True
            fv_samples.append(
                {
                    "step": len(fv_samples),
                    "curr_image": curr_rel,
                    "goal_image": "goal.png",
                    "target_map": "",
                    "targets": [],
                    "op_kind": "failed_value",
                    "mode": snap.mode,
                    "train_policy": False,
                    "value_target": 0.0,
                }
            )
        if fv_samples:
            manifest = {
                "status": "ok",
                "distill_kind": "failed_value",
                "theorem_group": theorem_group,
                "relative_path": rel_posix,
                "frame_size": 512,
                "grid_size": grid_size,
                "episode_completed": False,
                "samples": fv_samples,
            }
            (fv_dir / "workspace_samples.json").write_text(
                json.dumps(manifest, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            counts["failed_value_samples"] += len(fv_samples)

    return counts


# ---------------------------------------------------------------------------
# ワーカー・並列コーディネータ
# ---------------------------------------------------------------------------


def _run_distill_worker(payload: dict[str, Any]) -> dict[str, int]:
    """並列ワーカープロセス内で担当エピソード群の剪定とデータ蒸留を実行する。"""
    args = argparse.Namespace(**payload["args"])
    items = [(Path(ep), Path(sp)) for ep, sp in payload["items"]]
    out_root = Path(args.output)
    th_fb_root = Path(args.export_theorem_feedback) if args.export_theorem_feedback else None
    totals = {
        "episodes": 0,
        "clean_samples": 0,
        "mcts_policy_samples": 0,
        "recovery_samples": 0,
        "failed_value_samples": 0,
        "theorem_feedback_positives": 0,
        "theorem_feedback_hard_negatives": 0,
        "pruned_units": 0,
    }
    with SakuzuEnv.from_node_worker(
        drawings_root=args.drawings_root,
    ) as env:
        for eval_path, source_path in items:
            ev = json.loads(eval_path.read_text(encoding="utf-8"))
            c = distill_one_episode(
                env,
                eval_path,
                ev,
                source_path,
                out_root=out_root,
                th_fb_root=th_fb_root,
                grid_size=int(args.grid_size),
                sigma_px=float(args.sigma_px),
                value_gamma=float(args.value_gamma),
                no_semantic_prune=bool(args.no_semantic_prune),
                no_failed_value=bool(args.no_failed_value),
                max_failed_steps=int(args.max_failed_steps),
                use_mcts_policy=bool(args.use_mcts_policy),
                mcts_min_visit_prob=float(args.mcts_min_visit_prob),
                hn_max_q_value=float(args.hn_max_q_value),
                backplay_tail_only=bool(args.backplay_tail_only),
            )
            totals["episodes"] += 1
            for k, v in c.items():
                totals[k] = totals.get(k, 0) + int(v)
    return totals


def distill_all(args: argparse.Namespace) -> None:
    """評価ディレクトリ群から軌跡を収集し、依存グラフ剪定＋蒸留を実行する。"""
    roots = [Path(args.drawings_root)] + [Path(p) for p in (args.extra_drawings_root or [])]
    stem_index = build_stem_index(roots)
    eval_paths = collect_eval_results(args.eval_dir or ["work/eval_runs/mcts_v1"], args.theorem)

    resolved: list[tuple[Path, Path]] = []
    for ep in eval_paths:
        ev = json.loads(ep.read_text(encoding="utf-8"))
        sp = resolve_source_drawing(ev, stem_index)
        if sp is not None:
            resolved.append((ep, sp))

    if args.dry_run:
        print(f"[distill_trajectories] dry-run: found {len(resolved)}/{len(eval_paths)} resolvable episodes.")
        return

    out_root = Path(args.output)
    if args.overwrite and out_root.exists():
        shutil.rmtree(out_root)
    out_root.mkdir(parents=True, exist_ok=True)
    if args.export_theorem_feedback:
        fb_root = Path(args.export_theorem_feedback)
        if args.overwrite and fb_root.exists():
            shutil.rmtree(fb_root)
        fb_root.mkdir(parents=True, exist_ok=True)

    workers = min(max(1, int(args.workers)), max(1, len(resolved)))
    totals = {
        "episodes": 0,
        "clean_samples": 0,
        "mcts_policy_samples": 0,
        "recovery_samples": 0,
        "failed_value_samples": 0,
        "theorem_feedback_positives": 0,
        "theorem_feedback_hard_negatives": 0,
        "pruned_units": 0,
    }

    if workers > 1:
        chunks: list[list[tuple[str, str]]] = [[] for _ in range(workers)]
        for i, (ep, sp) in enumerate(resolved):
            chunks[i % workers].append((str(ep), str(sp)))
        payloads = [{"args": dict(vars(args)), "items": ch} for ch in chunks if ch]
        with ProcessPoolExecutor(max_workers=len(payloads)) as pool:
            for fut in as_completed([pool.submit(_run_distill_worker, pl) for pl in payloads]):
                res = fut.result()
                for k, v in res.items():
                    totals[k] = totals.get(k, 0) + int(v)
    elif resolved:
        res = _run_distill_worker(
            {"args": dict(vars(args)), "items": [(str(ep), str(sp)) for ep, sp in resolved]}
        )
        for k, v in res.items():
            totals[k] = totals.get(k, 0) + int(v)

    summary_path = out_root / "distill_summary.json"
    summary_path.write_text(json.dumps(totals, ensure_ascii=False, indent=2), encoding="utf-8")
    total_samples = (
        totals.get("clean_samples", 0)
        + totals.get("mcts_policy_samples", 0)
        + totals.get("failed_value_samples", 0)
    )
    status = "OK" if total_samples > 0 else "WARN"
    print(
        f"[{status}] distill_trajectories summary: episodes={len(resolved)}, "
        f"clean={totals.get('clean_samples', 0)}, mcts_policy={totals.get('mcts_policy_samples', 0)}, "
        f"failed_value={totals.get('failed_value_samples', 0)}, "
        f"th_pos={totals.get('theorem_feedback_positives', 0)}, "
        f"th_hn={totals.get('theorem_feedback_hard_negatives', 0)}, "
        f"pruned_units={totals.get('pruned_units', 0)} -> {summary_path}",
        flush=True,
    )


def main() -> None:
    """コマンドライン引数を解析して探索軌跡の剪定・蒸留を実行する。"""
    parser = argparse.ArgumentParser(description="Dependency-graph proof pruner & trajectory distiller (Phase R3)")
    parser.add_argument("--eval-dir", action="append", default=None, help="評価ディレクトリ（複数可。既定: work/eval_runs/mcts_v1）")
    parser.add_argument("--output", default="work/dataset_distilled")
    parser.add_argument("--backend", choices=("node",), default="node", help="互換フラグ（Node Skia 固定）")
    parser.add_argument("--drawings-root", default="public/drawings")
    parser.add_argument("--extra-drawings-root", action="append", default=["public/exercises"])
    parser.add_argument("--grid-size", type=int, default=128)
    parser.add_argument("--sigma-px", type=float, default=10.0)
    parser.add_argument("--value-gamma", type=float, default=0.96)
    parser.add_argument("--max-prune-replays", type=int, default=60)
    parser.add_argument("--no-semantic-prune", action="store_true")
    parser.add_argument("--no-recovery", action="store_true")
    parser.add_argument("--max-recovery-steps", type=int, default=40)
    parser.add_argument("--no-failed-value", action="store_true")
    parser.add_argument("--max-failed-steps", type=int, default=20)
    parser.add_argument("--use-mcts-policy", action="store_true")
    parser.add_argument("--mcts-min-visit-prob", type=float, default=0.05)
    parser.add_argument("--export-theorem-feedback", default="work/theorem_fb", help="定理フィードバック出力先（既定: work/theorem_fb、空文字で無効）")
    parser.add_argument("--hn-max-q-value", type=float, default=0.35)
    parser.add_argument("--backplay-tail-only", action="store_true")
    parser.add_argument("--workers", type=int, default=1)
    parser.add_argument("--theorem", default=None)
    parser.add_argument("--overwrite", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    distill_all(parser.parse_args())


if __name__ == "__main__":
    main()
