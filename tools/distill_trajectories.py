"""
Phase 5B-3: 探索で発見された証明軌跡の自動剪定・蒸留・DAgger的リカバリ学習データ生成スクリプト（Expert Iteration）。

特徴:
    - eval_visual_student.py（Greedy / Beam / MCTS）の出力ディレクトリ（eval_result.json 群）を走査し、
      以下の 3 種類の学習サンプルを train_visual_student.py 互換の workspace_samples.json 形式で出力する:
        1. clean（成功軌跡の自動剪定）:
           無効クリック（miss）・無変化クリック・空振り定理キャンセル・上書きされたツール選択・
           最終証明に寄与しない重複/不要作図を 2 段階剪定（構造剪定 + 逆順アブレーション剪定）し、
           sakuzu の厳密目標判定（goalEvaluation.completed === true）で再検証した最小クリーン軌跡を蒸留する。
        2. recovery（DAgger 的リカバリ学習）:
           剪定前の成功軌跡に寄り道（誤ツール・余分な図形・誤定理キャンセル等）が含まれていた場合、
           寄り道後の盤面から証明完了へ立て直した有効クリック群を教師データ（train_policy=True）として抽出し、
           「1手外した盤面から軌道修正する力」を通常モードAIへ内在化させる。
        3. failed_value（失敗エピソードの価値学習）:
           探索が失敗・停滞したエピソードの途中盤面（初期仮定状態 step=0 を除く）を
           train_policy=False, value_target=0.0 として抽出し、Policy を汚染せず Value Head のみを更新する。

使い方:
    1. 対象件数・内訳の事前確認（Playwright 不要）:
         python tools/distill_trajectories.py \
             --eval-dir eval_runs/5b2_beam4 \
             --output dataset_distilled --dry-run
    2. 剪定・蒸留の実行（npm run dev 起動中）:
         python tools/distill_trajectories.py \
             --eval-dir eval_runs/5b2_beam4 \
             --eval-dir eval_runs/5b2_mcts \
             --output dataset_distilled
    3. 蒸留データを統合して再学習（Expert Iteration）:
         python tools/train_visual_student.py \
             --dataset-dir dataset_workspace \
             --extra-dataset-dir dataset_distilled \
             --extra-dataset-repeat 2 \
             --init-from checkpoints/pure_click/best.pt \
             --no-hints --lr 1e-4 --epochs 20 \
             --output-dir checkpoints/pure_click_ei1
"""

from __future__ import annotations

import argparse
import base64
from concurrent.futures import ProcessPoolExecutor, as_completed
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
import re
import shutil
import struct
import time
from typing import Any
import unicodedata
import zlib


def _norm_path_nfc(path: Path) -> Path:
    """相対パスの各セグメントを Unicode NFC に正規化する。"""
    if not path.parts:
        return path
    return Path(*[unicodedata.normalize("NFC", part) for part in path.parts])


def decode_data_url_png(data_url: str) -> bytes:
    """DataURL形式のPNG画像をバイト列へデコードする。"""
    prefix = "data:image/png;base64,"
    if not data_url.startswith(prefix):
        raise ValueError(f"Unexpected image data URL: {data_url[:32]}")
    return base64.b64decode(data_url[len(prefix):])


def save_target_map_f16z(values: list[float], output_path: Path) -> None:
    """距離場ターゲットマップ配列を IEEE 754 float16 + zlib 圧縮形式で保存する。"""
    packed = struct.pack(f"<{len(values)}e", *(float(v) for v in values))
    output_path.write_bytes(zlib.compress(packed, level=6))


def sanitize_tag(text: str) -> str:
    """ディレクトリ名に安全に使える識別タグ文字列へ整形する。"""
    cleaned = re.sub(r"[^0-9A-Za-z_-]+", "_", text.strip())
    return cleaned.strip("_") or "run"


def point_in_rect(rect: dict[str, Any], px: float, py: float, margin: float = 0.0) -> bool:
    """点 (px, py) が矩形（任意マージン付き）の内側にあるか判定する。"""
    x = float(rect["x"]) - margin
    y = float(rect["y"]) - margin
    w = float(rect["width"]) + 2.0 * margin
    h = float(rect["height"]) + 2.0 * margin
    return x <= px <= x + w and y <= py <= y + h


def build_click_target_from_layout(
    u: float,
    v: float,
    cap: dict[str, Any],
) -> dict[str, Any]:
    """
    現在の 512x512 ワークスペースレイアウトとクリック正規化座標 (u, v) から、
    sakuzu の computeAiTargetHeatmap に渡す AiClickTarget 辞書を組み立てる。
    """
    render = cap.get("render") or {}
    layout = render.get("layout") or {}
    frame_size = float(layout.get("frameSize", 512))
    px = float(u) * frame_size
    py = float(v) * frame_size
    mode = str(cap.get("mode", "normal"))

    for btn in layout.get("toolButtons") or []:
        rect = btn.get("rect")
        if isinstance(rect, dict) and point_in_rect(rect, px, py):
            return {
                "kind": "button",
                "x": float(rect["x"]),
                "y": float(rect["y"]),
                "width": float(rect["width"]),
                "height": float(rect["height"]),
            }

    if mode == "enum_select":
        for item in layout.get("enumItems") or []:
            rect = item.get("rect")
            if isinstance(rect, dict) and point_in_rect(rect, px, py):
                return {
                    "kind": "button",
                    "x": float(rect["x"]),
                    "y": float(rect["y"]),
                    "width": float(rect["width"]),
                    "height": float(rect["height"]),
                }

    if mode == "theorem_matching":
        cancel_btn = layout.get("cancelButton")
        if isinstance(cancel_btn, dict) and point_in_rect(cancel_btn, px, py, margin=8.0):
            return {
                "kind": "button",
                "x": float(cancel_btn["x"]),
                "y": float(cancel_btn["y"]),
                "width": float(cancel_btn["width"]),
                "height": float(cancel_btn["height"]),
            }

    if mode == "normal":
        for card in layout.get("pseudoEqCards") or []:
            rect = card.get("rect")
            if isinstance(rect, dict) and point_in_rect(rect, px, py):
                return {
                    "kind": "button",
                    "x": float(rect["x"]),
                    "y": float(rect["y"]),
                    "width": float(rect["width"]),
                    "height": float(rect["height"]),
                }

    return {
        "kind": "point",
        "x": round(px, 2),
        "y": round(py, 2),
        "radiusPx": 16.0,
    }


def classify_op_kind(action_kind: str) -> str:
    """ai_session.ts の actionKind を workspace_samples.json の op_kind 表記へ正規化する。"""
    mapping = {
        "tool_select": "tool",
        "enter_enum_select": "tool",
        "enum_select": "enum",
        "canvas_click": "click",
        "enter_theorem_detect": "theorem_icon",
        "theorem_select_source": "theorem_click_source",
        "theorem_pair_added": "theorem_click_dest",
        "theorem_applied": "theorem_click_dest",
        "theorem_hypothesis_failed": "theorem_click_dest",
        "theorem_match_none": "theorem_click_dest",
        "theorem_cancelled": "cancel",
    }
    return mapping.get(action_kind, "click")


def canonical_actions_signature(actions: list[dict[str, Any]]) -> str:
    """剪定後行動列の重複排除用ハッシュ署名を計算する。"""
    parts: list[str] = []
    for act in actions:
        kind = str(act.get("kind", ""))
        if kind == "click":
            u_q = int(round(float(act.get("u", 0.0)) * 128))
            v_q = int(round(float(act.get("v", 0.0)) * 128))
            parts.append(f"c:{u_q},{v_q}")
        elif kind == "submit_candidates":
            cands = act.get("candidates") or []
            top_f = str(cands[0].get("theoremFile", "")) if cands else ""
            parts.append(f"s:{top_f}")
        else:
            parts.append(f"o:{kind}")
    return hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()[:16]


def resolve_source_drawing(
    payload: dict[str, Any],
    drawings_root: Path,
    extra_roots: list[Path],
    stem_index: dict[str, Path],
) -> tuple[Path | None, str, Path]:
    """
    eval_result.json から元定理JSONパス・正規化 theorem_group・出力用相対パス（拡張子なし）を解決する。
    """
    src_str = payload.get("source_drawing_path")
    rel_str = str(payload.get("relative_path") or "").replace("\\", "/")
    theorem_stem = str(payload.get("theorem") or "")

    resolved: Path | None = None
    if isinstance(src_str, str) and src_str:
        p = Path(src_str)
        if p.exists() and p.is_file():
            resolved = p

    if resolved is None and rel_str:
        for root in [drawings_root] + extra_roots:
            cand = root / rel_str
            if cand.exists() and cand.is_file():
                resolved = cand
                break

    if resolved is None and theorem_stem and theorem_stem in stem_index:
        resolved = stem_index[theorem_stem]

    # 元定理グループキー（train_visual_student.py の split_by_group と一致させてリークを防ぐ）
    if resolved is not None:
        res_abs = resolved.resolve()
        dr_abs = drawings_root.resolve()
        try:
            rel_from_dr = _norm_path_nfc(res_abs.relative_to(dr_abs).with_suffix(""))
            group_key = re.sub(r"__aug\d+$", "", rel_from_dr.as_posix())
            return resolved, group_key, rel_from_dr
        except ValueError:
            pass
        for ex_root in extra_roots:
            ex_abs = ex_root.resolve()
            try:
                rel_from_ex = _norm_path_nfc(res_abs.relative_to(ex_abs).with_suffix(""))
                ns = unicodedata.normalize("NFC", ex_root.name or "exercises")
                out_rel = _norm_path_nfc(Path(ns) / rel_from_ex)
                group_key = re.sub(r"__aug\d+$", "", out_rel.as_posix())
                return resolved, group_key, out_rel
            except ValueError:
                pass
        fallback_rel = _norm_path_nfc(Path(resolved.stem))
        return resolved, re.sub(r"__aug\d+$", "", fallback_rel.as_posix()), fallback_rel

    fallback_rel = _norm_path_nfc(Path(rel_str).with_suffix("") if rel_str else Path(theorem_stem or "unknown"))
    return None, re.sub(r"__aug\d+$", "", fallback_rel.as_posix()), fallback_rel


@dataclass
class TracedStep:
    """raw_actions の単一行動を sakuzu 上で実行した際の詳細結果を表す。"""

    orig_idx: int
    action: dict[str, Any]
    kind: str
    mode_before: str
    mode_after: str
    action_kind: str
    ok: bool
    theorem_applied: bool
    request_theorem_detect: bool
    accepted: bool
    curr_hash_before: str
    curr_hash_after: str
    shapes_before: int
    shapes_after: int
    relations_before: int
    relations_after: int
    goal_completed: bool


@dataclass
class ActionUnit:
    """剪定時に分割してはならない最小行動単位（例: 定理ボタンクリック + 候補投入）。"""

    orig_indices: list[int]
    actions: list[dict[str, Any]]
    steps: list[TracedStep]

    @property
    def primary_step(self) -> TracedStep:
        return self.steps[0]

    @property
    def mode_before(self) -> str:
        return self.steps[0].mode_before

    @property
    def mode_after(self) -> str:
        return self.steps[-1].mode_after

    @property
    def action_kind(self) -> str:
        if len(self.steps) == 1:
            return self.steps[0].action_kind
        return self.steps[0].action_kind

    @property
    def entered_theorem_matching(self) -> bool:
        return self.mode_before != "theorem_matching" and self.mode_after == "theorem_matching"

    @property
    def theorem_applied(self) -> bool:
        return any(s.theorem_applied for s in self.steps)

    @property
    def theorem_cancelled(self) -> bool:
        return any(s.action_kind == "theorem_cancelled" for s in self.steps)


def group_traced_steps_into_units(steps: list[TracedStep]) -> list[ActionUnit]:
    """click(requestTheoremDetect=True) と直後の submit_candidates を 1 単位に束ねる。"""
    units: list[ActionUnit] = []
    i = 0
    n = len(steps)
    while i < n:
        cur = steps[i]
        if (
            cur.kind == "click"
            and cur.request_theorem_detect
            and i + 1 < n
            and steps[i + 1].kind == "submit_candidates"
        ):
            nxt = steps[i + 1]
            units.append(ActionUnit(
                orig_indices=[cur.orig_idx, nxt.orig_idx],
                actions=[cur.action, nxt.action],
                steps=[cur, nxt],
            ))
            i += 2
        else:
            units.append(ActionUnit(
                orig_indices=[cur.orig_idx],
                actions=[cur.action],
                steps=[cur],
            ))
            i += 1
    return units


def structural_prune_units(units: list[ActionUnit]) -> list[ActionUnit]:
    """
    Stage 1 構造剪定:
      - miss / 無効クリック / 状態不変の空クリック
      - 候補 0 件で不採択の auto_theorem_detect
      - 定理適用に至らずキャンセルされた theorem_matching ブロック全体
      - theorem_match_none でロールバックされた直前ソース選択 + 失敗クリック対
      - 次のツール選択や定理検出に上書きされた未使用ツール選択
    を除去した単位列を返す。
    """
    n = len(units)
    drop = [False] * n

    # 1. 空振り定理マッチングブロック（entered -> cancelled, applied なし）を除去
    i = 0
    while i < n:
        u = units[i]
        if u.entered_theorem_matching:
            j = i + 1
            applied = u.theorem_applied
            cancelled = u.theorem_cancelled
            while j < n and not applied and not cancelled:
                if units[j].theorem_applied:
                    applied = True
                    break
                if units[j].theorem_cancelled:
                    cancelled = True
                    break
                if units[j].mode_after != "theorem_matching":
                    break
                j += 1
            if cancelled and not applied:
                end_idx = min(n - 1, j)
                for k in range(i, end_idx + 1):
                    drop[k] = True
                i = end_idx + 1
                continue
        i += 1

    # 2. 個別の無効クリック・無変化クリック・不採択 submit・矛盾ペアロールバックを除去
    for idx, u in enumerate(units):
        if drop[idx]:
            continue
        st = u.primary_step
        if st.kind == "submit_candidates" and not st.accepted:
            drop[idx] = True
            continue
        if st.kind == "click":
            if (not st.ok) or st.action_kind in ("miss", "theorem_detect_disabled"):
                drop[idx] = True
                continue
            # 定理適用アイコン押下後に候補不採択だった場合
            if len(u.steps) == 2 and u.steps[1].kind == "submit_candidates" and not u.steps[1].accepted:
                drop[idx] = True
                continue
            # 通常モード等で盤面・モード・図形数・関係数のいずれも変化しないクリック
            no_change = (
                st.mode_before != "theorem_matching"
                and u.mode_before == u.mode_after
                and u.steps[0].curr_hash_before == u.steps[-1].curr_hash_after
                and u.steps[0].shapes_before == u.steps[-1].shapes_after
                and u.steps[0].relations_before == u.steps[-1].relations_after
            )
            if no_change:
                drop[idx] = True
                continue
            # theorem_match_none は直前のペアを自動ロールバックしているため、直前の select_source と対で除去
            if st.action_kind == "theorem_match_none":
                drop[idx] = True
                for prev in range(idx - 1, -1, -1):
                    if drop[prev]:
                        continue
                    if units[prev].action_kind == "theorem_select_source":
                        drop[prev] = True
                    break

    # 3. 直後に別ツール選択・定理検出で上書きされた未使用 tool_select を反復除去
    changed = True
    while changed:
        changed = False
        kept_indices = [idx for idx in range(n) if not drop[idx]]
        for pos in range(len(kept_indices) - 1):
            cur_i = kept_indices[pos]
            nxt_i = kept_indices[pos + 1]
            cur_k = units[cur_i].action_kind
            nxt_k = units[nxt_i].action_kind
            if cur_k == "tool_select" and nxt_k in (
                "tool_select",
                "enter_enum_select",
                "enter_theorem_detect",
                "auto_theorem_detect",
            ):
                drop[cur_i] = True
                changed = True

    return [u for idx, u in enumerate(units) if not drop[idx]]


def segment_units_into_blocks(units: list[ActionUnit]) -> list[tuple[list[int], bool]]:
    """
    Stage 2A ブロック単位アブレーション用に、ActionUnit 列を
    (unitインデックス一覧, is_theorem_block) の論理ブロック列へ分割する。
    """
    blocks: list[tuple[list[int], bool]] = []
    i = 0
    n = len(units)
    while i < n:
        u = units[i]
        if u.entered_theorem_matching:
            blk = [i]
            j = i + 1
            while j < n:
                blk.append(j)
                if units[j].theorem_applied or units[j].theorem_cancelled or units[j].mode_after != "theorem_matching":
                    j += 1
                    break
                j += 1
            blocks.append((blk, True))
            i = j
        elif u.action_kind in ("tool_select", "enter_enum_select"):
            blk = [i]
            j = i + 1
            while j < n:
                if units[j].entered_theorem_matching or units[j].action_kind in ("tool_select", "enter_enum_select"):
                    break
                blk.append(j)
                j += 1
            blocks.append((blk, False))
            i = j
        else:
            blocks.append(([i], False))
            i += 1
    return blocks


def flatten_units(units: list[ActionUnit]) -> list[dict[str, Any]]:
    """ActionUnit 列をフラットな replay_actions リストへ展開する。"""
    out: list[dict[str, Any]] = []
    for u in units:
        out.extend(u.actions)
    return out


def collect_eval_results(
    eval_dirs: list[Path],
    theorem_filter: str | None = None,
) -> list[tuple[Path, str, dict[str, Any]]]:
    """指定ディレクトリ群配下の eval_result.json を収集する。"""
    found: list[tuple[Path, str, dict[str, Any]]] = []
    kw = theorem_filter.replace("\\", "/") if theorem_filter else None
    for ed in eval_dirs:
        if not ed.exists():
            print(f"Warning: --eval-dir not found, skipping: {ed}")
            continue
        run_tag = sanitize_tag(ed.name)
        files = [ed] if ed.is_file() else sorted(ed.rglob("eval_result.json"))
        for jf in files:
            try:
                payload = json.loads(jf.read_text(encoding="utf-8"))
            except Exception as exc:
                print(f"Warning: failed to read {jf}: {exc}")
                continue
            if kw:
                th = str(payload.get("theorem", ""))
                rel = str(payload.get("relative_path", ""))
                if kw not in th and kw not in rel:
                    continue
            found.append((jf, run_tag, payload))
    return found


def build_stem_index(roots: list[Path]) -> dict[str, Path]:
    """定理ファイル名（stem）から JSON パスを逆引きするための辞書を作成する。"""
    index: dict[str, Path] = {}
    for root in roots:
        if not root.exists():
            continue
        for jf in sorted(root.rglob("*.json")):
            if jf.stem not in index:
                index[jf.stem] = jf
    return index


def _run_distill_worker(payload: dict[str, Any]) -> dict[str, Any]:
    """並列蒸留用ワーカープロセス。"""
    args_dict: dict[str, Any] = payload["args"]
    worker_id = int(payload["worker_id"])
    raw_items: list[tuple[str, str]] = payload["entries"]
    worker_args = argparse.Namespace(**args_dict)
    worker_args.workers = 1
    worker_args.overwrite = False
    worker_entries: list[tuple[Path, str, dict[str, Any]]] = []
    for jf_str, run_tag in raw_items:
        jf = Path(jf_str)
        worker_entries.append((jf, run_tag, json.loads(jf.read_text(encoding="utf-8"))))
    res = distill_all(worker_args, _worker_entries=worker_entries, _worker_id=worker_id)
    return res or {}


def distill_all(
    args: argparse.Namespace,
    *,
    _worker_entries: list[tuple[Path, str, dict[str, Any]]] | None = None,
    _worker_id: int | None = None,
) -> dict[str, Any] | None:
    """探索評価ログ（eval_result.json 群）から自動剪定クリーン軌跡・リカバリ軌跡・失敗価値データを生成する。"""
    is_worker = _worker_entries is not None
    eval_dirs = [Path(p) for p in args.eval_dir]
    drawings_root = Path(args.drawings_root)
    extra_roots = [Path(p) for p in (args.extra_drawings_root or [])]
    stem_index = build_stem_index([drawings_root] + extra_roots)

    if is_worker:
        assert _worker_entries is not None
        entries = _worker_entries
    else:
        entries = collect_eval_results(eval_dirs, args.theorem)
        if not entries:
            raise SystemExit(f"対象の eval_result.json が見つかりません: {args.eval_dir}")

    proved_entries = [e for e in entries if bool(e[2].get("proved"))]
    failed_entries = [e for e in entries if not bool(e[2].get("proved"))]
    with_actions_proved = [e for e in proved_entries if e[2].get("replay_actions")]
    with_actions_failed = [e for e in failed_entries if e[2].get("replay_actions")]

    if not is_worker:
        resolved_ok = 0
        missing_sources: list[str] = []
        for _jf, _tag, pl in entries:
            src, _grp, _rel = resolve_source_drawing(pl, drawings_root, extra_roots, stem_index)
            if src is not None:
                resolved_ok += 1
            else:
                missing_sources.append(str(pl.get("relative_path") or pl.get("theorem")))

        print(
            f"Eval results scanned: total={len(entries)} "
            f"(proved={len(proved_entries)} [with_replay={len(with_actions_proved)}], "
            f"failed={len(failed_entries)} [with_replay={len(with_actions_failed)}], "
            f"source_resolved={resolved_ok}/{len(entries)})"
        )
        if missing_sources:
            print(f"Warning: {len(missing_sources)} entries could not resolve source JSON (first 5): {missing_sources[:5]}")

        mcts_trace_entries = sum(1 for _p, _t, pl in entries if isinstance(pl.get("mcts_policy_trace"), list) and pl["mcts_policy_trace"])
        th_event_entries = sum(1 for _p, _t, pl in entries if isinstance(pl.get("theorem_search_events"), list) and pl["theorem_search_events"])
        th_event_total = sum(len(pl.get("theorem_search_events") or []) for _p, _t, pl in entries)

        if args.dry_run:
            print(
                f"[dry-run] output={args.output}, workers={getattr(args, 'workers', 1)}, "
                f"grid_size={args.grid_size}, sigma_px={args.sigma_px}, "
                f"value_gamma={args.value_gamma}, semantic_prune={not args.no_semantic_prune}, "
                f"include_recovery={not args.no_recovery}, include_failed_value={not args.no_failed_value}, "
                f"use_mcts_policy={bool(args.use_mcts_policy)} (entries_with_mcts_trace={mcts_trace_entries}), "
                f"export_theorem_feedback={args.export_theorem_feedback} "
                f"(entries_with_events={th_event_entries}, total_events={th_event_total})"
            )
            return None

    out_root = Path(args.output)
    if (not is_worker) and args.overwrite and out_root.exists():
        shutil.rmtree(out_root)
    out_root.mkdir(parents=True, exist_ok=True)

    feedback_root = Path(args.export_theorem_feedback) if args.export_theorem_feedback else None
    if feedback_root is not None:
        if (not is_worker) and args.overwrite and feedback_root.exists():
            shutil.rmtree(feedback_root)
        feedback_root.mkdir(parents=True, exist_ok=True)

    req_workers = max(1, int(getattr(args, "workers", 1)))
    if (not is_worker) and req_workers > 1 and len(entries) > 1:
        t0 = time.perf_counter()
        # 同一 theorem_group を同一ワーカーへ割り当てて重複排除・出力ディレクトリの競合を完全防止する
        grouped: dict[str, list[tuple[str, str]]] = {}
        for jf, run_tag, pl in entries:
            _src, grp, _rel = resolve_source_drawing(pl, drawings_root, extra_roots, stem_index)
            grouped.setdefault(grp, []).append((str(jf), run_tag))
        sorted_groups = sorted(grouped.values(), key=len, reverse=True)
        effective_workers = min(req_workers, len(sorted_groups))
        if effective_workers > 1:
            chunks: list[list[tuple[str, str]]] = [[] for _ in range(effective_workers)]
            for grp_items in sorted_groups:
                min_idx = min(range(effective_workers), key=lambda i: len(chunks[i]))
                chunks[min_idx].extend(grp_items)
            print(
                f"[distill_trajectories] Parallel distillation: {len(entries)} entries "
                f"across {effective_workers} workers...",
                flush=True,
            )
            args_dict = dict(vars(args))
            payloads = [
                {"worker_id": w_id, "args": args_dict, "entries": chunk}
                for w_id, chunk in enumerate(chunks)
                if chunk
            ]
            merged_stats: dict[str, Any] = {
                "eval_dirs": [str(p) for p in eval_dirs],
                "workers": effective_workers,
                "scanned_total": len(entries),
                "proved_scanned": len(proved_entries),
                "failed_scanned": len(failed_entries),
                "clean_episodes": 0,
                "clean_samples": 0,
                "clean_raw_actions_total": 0,
                "clean_pruned_actions_total": 0,
                "mcts_policy_episodes": 0,
                "mcts_policy_samples": 0,
                "mcts_policy_multimodal_samples": 0,
                "recovery_episodes": 0,
                "recovery_samples": 0,
                "failed_value_episodes": 0,
                "failed_value_samples": 0,
                "theorem_feedback_positives": 0,
                "theorem_feedback_hard_negatives": 0,
                "skipped_no_replay": 0,
                "skipped_no_source": 0,
                "skipped_duplicate": 0,
                "skipped_unverified": 0,
                "items": [],
            }
            sum_keys = (
                "clean_episodes",
                "clean_samples",
                "clean_raw_actions_total",
                "clean_pruned_actions_total",
                "mcts_policy_episodes",
                "mcts_policy_samples",
                "mcts_policy_multimodal_samples",
                "recovery_episodes",
                "recovery_samples",
                "failed_value_episodes",
                "failed_value_samples",
                "theorem_feedback_positives",
                "theorem_feedback_hard_negatives",
                "skipped_no_replay",
                "skipped_no_source",
                "skipped_duplicate",
                "skipped_unverified",
            )
            with ProcessPoolExecutor(max_workers=len(payloads)) as pool:
                futures = [pool.submit(_run_distill_worker, pl) for pl in payloads]
                for fut in as_completed(futures):
                    w_st = fut.result()
                    for k in sum_keys:
                        merged_stats[k] += int(w_st.get(k, 0))
                    merged_stats["items"].extend(w_st.get("items") or [])
            elapsed = time.perf_counter() - t0
            merged_stats["elapsed_sec"] = round(elapsed, 2)
            raw_tot = max(1, int(merged_stats["clean_raw_actions_total"]))
            pruned_tot = int(merged_stats["clean_pruned_actions_total"])
            merged_stats["prune_reduction_rate"] = (
                round(1.0 - (pruned_tot / raw_tot), 4) if merged_stats["clean_episodes"] > 0 else 0.0
            )
            summary_path = out_root / "distill_summary.json"
            summary_path.write_text(json.dumps(merged_stats, ensure_ascii=False, indent=2), encoding="utf-8")
            print(
                f"\nDistillation complete ({effective_workers} workers) in {elapsed:.1f}s -> {summary_path}\n"
                f"  clean        : {merged_stats['clean_episodes']} episodes / {merged_stats['clean_samples']} samples "
                f"(actions {merged_stats['clean_raw_actions_total']} -> {merged_stats['clean_pruned_actions_total']}, "
                f"reduced {merged_stats['prune_reduction_rate'] * 100:.1f}%)\n"
                f"  mcts_policy  : {merged_stats['mcts_policy_episodes']} episodes / {merged_stats['mcts_policy_samples']} samples "
                f"(multimodal={merged_stats['mcts_policy_multimodal_samples']})\n"
                f"  recovery     : {merged_stats['recovery_episodes']} episodes / {merged_stats['recovery_samples']} samples\n"
                f"  failed_value : {merged_stats['failed_value_episodes']} episodes / {merged_stats['failed_value_samples']} samples\n"
                f"  theorem_fb   : +{merged_stats['theorem_feedback_positives']} positives / "
                f"-{merged_stats['theorem_feedback_hard_negatives']} hard_negatives"
            )
            return merged_stats

    from playwright.sync_api import sync_playwright
    w_prefix = f"[W{_worker_id}] " if _worker_id is not None else ""

    theorem_json_cache: dict[str, Any] = {}
    seen_clean_sigs: set[tuple[str, str]] = set()
    seen_failed_sigs: set[tuple[str, str]] = set()
    seen_mcts_sigs: set[tuple[str, str]] = set()
    seen_th_pos_keys: set[tuple[str, str, str]] = set()
    seen_th_hn_keys: set[tuple[str, str]] = set()

    stats: dict[str, Any] = {
        "eval_dirs": [str(p) for p in eval_dirs],
        "scanned_total": len(entries),
        "proved_scanned": len(proved_entries),
        "failed_scanned": len(failed_entries),
        "clean_episodes": 0,
        "clean_samples": 0,
        "clean_raw_actions_total": 0,
        "clean_pruned_actions_total": 0,
        "mcts_policy_episodes": 0,
        "mcts_policy_samples": 0,
        "mcts_policy_multimodal_samples": 0,
        "recovery_episodes": 0,
        "recovery_samples": 0,
        "failed_value_episodes": 0,
        "failed_value_samples": 0,
        "theorem_feedback_positives": 0,
        "theorem_feedback_hard_negatives": 0,
        "skipped_no_replay": 0,
        "skipped_no_source": 0,
        "skipped_duplicate": 0,
        "skipped_unverified": 0,
        "items": [],
    }

    def load_theorem_json(th_file: str) -> Any:
        if th_file in theorem_json_cache:
            return theorem_json_cache[th_file]
        th_path = drawings_root / th_file
        th_json = json.loads(th_path.read_text(encoding="utf-8")) if th_path.exists() else None
        theorem_json_cache[th_file] = th_json
        return th_json

    def make_ipc_preparer() -> Any:
        browser_cached: set[str] = set()

        def prepare_candidates(raw_cands: list[dict[str, Any]]) -> list[dict[str, Any]]:
            out_cands: list[dict[str, Any]] = []
            for c in raw_cands:
                th_file = str(c.get("theoremFile", ""))
                if th_file in browser_cached:
                    out_cands.append({k: v for k, v in c.items() if k != "theoremJson"})
                else:
                    item = dict(c)
                    if item.get("theoremJson") is None and th_file:
                        item["theoremJson"] = load_theorem_json(th_file)
                    if item.get("theoremJson") is not None and th_file:
                        browser_cached.add(th_file)
                    out_cands.append(item)
            return out_cands

        return prepare_candidates

    def prepare_actions_for_ipc(actions: list[dict[str, Any]], prepare_cands: Any) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for act in actions:
            if act.get("kind") == "submit_candidates":
                new_act = dict(act)
                new_act["candidates"] = prepare_cands(list(act.get("candidates") or []))
                out.append(new_act)
            else:
                out.append(act)
        return out

    def trace_actions_step_by_step(
        page: Any,
        drawing_data: dict[str, Any],
        actions: list[dict[str, Any]],
        prepare_cands: Any,
    ) -> tuple[list[TracedStep], bool]:
        """行動列を先頭から 1 手ずつ実行し、各行動の厳密な状態変化と最終証明成否を返す。"""
        page.evaluate("() => window.__sakuzuAutomation.reset()")
        init_res = page.evaluate(
            "async (data) => await window.__sakuzuAutomation.initAiProofSession(data)",
            drawing_data,
        )
        goal_eval = init_res.get("goalEvaluation")
        traced: list[TracedStep] = []

        cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
        st = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        curr_hash = hashlib.sha256(decode_data_url_png(cap["currDataUrl"])).hexdigest()
        mode_cur = str(cap["mode"])
        sh_cur = int(st["shapeCount"])
        rel_cur = int(st["relationCount"])

        for idx, act in enumerate(actions):
            kind = str(act.get("kind", ""))
            action_kind = kind
            ok = False
            th_applied = False
            req_detect = False
            accepted = False

            if kind == "click":
                res = page.evaluate(
                    "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                    {"u": float(act["u"]), "v": float(act["v"])},
                )
                ok = bool(res.get("ok", False))
                action_kind = str(res.get("actionKind", "miss"))
                th_applied = bool(res.get("theoremApplied", False))
                req_detect = bool(res.get("requestTheoremDetect", False))
                goal_eval = res.get("goalEvaluation") or goal_eval
            elif kind == "submit_candidates":
                cands = prepare_cands(list(act.get("candidates") or []))
                opts = act.get("options")
                if opts is not None:
                    res = page.evaluate(
                        "async (a) => await window.__sakuzuAutomation.submitTheoremCandidates(a.cands, a.opts)",
                        {"cands": cands, "opts": opts},
                    )
                else:
                    res = page.evaluate(
                        "async (cands) => await window.__sakuzuAutomation.submitTheoremCandidates(cands)",
                        cands,
                    )
                accepted = bool(res.get("accepted", False))
                ok = accepted
                action_kind = "auto_theorem_detect" if (isinstance(opts, dict) and opts.get("disableOnEmpty") is False) else "submit_candidates"

            cap_after = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
            st_after = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
            hash_after = hashlib.sha256(decode_data_url_png(cap_after["currDataUrl"])).hexdigest()
            mode_after = str(cap_after["mode"])
            sh_after = int(st_after["shapeCount"])
            rel_after = int(st_after["relationCount"])
            goal_eval = cap_after.get("goalEvaluation") or goal_eval
            completed = bool(isinstance(goal_eval, dict) and goal_eval.get("completed"))

            traced.append(TracedStep(
                orig_idx=idx,
                action=act,
                kind=kind,
                mode_before=mode_cur,
                mode_after=mode_after,
                action_kind=action_kind,
                ok=ok,
                theorem_applied=th_applied,
                request_theorem_detect=req_detect,
                accepted=accepted,
                curr_hash_before=curr_hash,
                curr_hash_after=hash_after,
                shapes_before=sh_cur,
                shapes_after=sh_after,
                relations_before=rel_cur,
                relations_after=rel_after,
                goal_completed=completed,
            ))

            curr_hash = hash_after
            mode_cur = mode_after
            sh_cur = sh_after
            rel_cur = rel_after
            if completed:
                break

        final_completed = bool(traced and traced[-1].goal_completed)
        return traced, final_completed

    def verify_actions_prove(
        page: Any,
        actions: list[dict[str, Any]],
        prepare_cands: Any,
    ) -> bool:
        """現在の初期化済みセッションに対して行動列をリプレイし、証明完了に達するか検証する。"""
        if not actions:
            return False
        ipc_actions = prepare_actions_for_ipc(actions, prepare_cands)
        rep = page.evaluate(
            "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
            ipc_actions,
        )
        g_eval = rep.get("goalEvaluation") or {}
        return bool(isinstance(g_eval, dict) and g_eval.get("completed"))

    def prune_proved_trajectory(
        page: Any,
        drawing_data: dict[str, Any],
        raw_actions: list[dict[str, Any]],
        prepare_cands: Any,
    ) -> tuple[list[dict[str, Any]], set[int], list[TracedStep], int, bool]:
        """
        成功軌跡を 2 段階（構造剪定 + 逆順アブレーション剪定）で最小化し、
        (剪定後行動列, 元行動列の残存インデックス集合, 元トレース, 検証リプレイ回数, 検証成功フラグ) を返す。
        """
        traced_raw, verified = trace_actions_step_by_step(page, drawing_data, raw_actions, prepare_cands)
        if not verified:
            return [], set(), traced_raw, 0, False

        # 証明完了より後に残っていた余剰行動は即切り落とす
        effective_raw = traced_raw
        units = group_traced_steps_into_units(effective_raw)
        replays_used = 0

        # Stage 1: 構造剪定
        stage1_units = structural_prune_units(units)
        if len(stage1_units) < len(units):
            replays_used += 1
            if verify_actions_prove(page, flatten_units(stage1_units), prepare_cands):
                units = stage1_units

        # Stage 2: 逆順アブレーション剪定（不要な作図ブロック・重複図形生成・余剰クリックを厳密除去）
        if not args.no_semantic_prune and len(units) > 1:
            # Pass 2A: ツール作図ブロック単位での逆順除去
            blocks = segment_units_into_blocks(units)
            if len(blocks) > 1:
                active_unit_mask = [True] * len(units)
                for blk_indices, is_th_blk in reversed(blocks):
                    if replays_used >= args.max_prune_replays:
                        break
                    trial_mask = list(active_unit_mask)
                    for ui in blk_indices:
                        trial_mask[ui] = False
                    trial_units = [u for ui, u in enumerate(units) if trial_mask[ui]]
                    if not trial_units:
                        continue
                    replays_used += 1
                    if verify_actions_prove(page, flatten_units(trial_units), prepare_cands):
                        active_unit_mask = trial_mask
                units = [u for ui, u in enumerate(units) if active_unit_mask[ui]]

            # Pass 2B: 非定理ブロック内の単一アクション単位での逆順除去
            in_theorem_unit = [False] * len(units)
            for blk_indices, is_th_blk in segment_units_into_blocks(units):
                if is_th_blk:
                    for ui in blk_indices:
                        in_theorem_unit[ui] = True

            cur_units = list(units)
            cur_in_th = list(in_theorem_unit)
            idx = len(cur_units) - 1
            while idx >= 0 and replays_used < args.max_prune_replays and len(cur_units) > 1:
                if not cur_in_th[idx]:
                    trial_units = cur_units[:idx] + cur_units[idx + 1:]
                    replays_used += 1
                    if verify_actions_prove(page, flatten_units(trial_units), prepare_cands):
                        cur_units = trial_units
                        cur_in_th = cur_in_th[:idx] + cur_in_th[idx + 1:]
                idx -= 1
            units = cur_units

        pruned_actions = flatten_units(units)
        kept_orig_indices: set[int] = set()
        for u in units:
            kept_orig_indices.update(u.orig_indices)
        return pruned_actions, kept_orig_indices, effective_raw, replays_used, True

    def write_distilled_episode(
        page: Any,
        drawing_data: dict[str, Any],
        actions: list[dict[str, Any]],
        prepare_cands: Any,
        out_dir: Path,
        theorem_name: str,
        rel_posix: str,
        theorem_group: str,
        distill_kind: str,
        record_click_predicate: Any,
        extra_meta: dict[str, Any],
        skip_prefix_actions: int = 0,
        require_completed: bool = False,
    ) -> int:
        """
        行動列を sakuzu 上でステップ実行しながら、条件を満たすクリックステップの
        curr/goal PNG・128x128距離場ターゲットマップ・価値割引ラベルを workspace_samples.json へ書き出す。
        skip_prefix_actions > 0 のときは先頭 prefix を 1 回の replayAiSessionActions で高速スキップし、
        AI 探索区間（skip_prefix_actions 以降）のみを記録する。
        """
        images_dir = out_dir / "images"
        maps_dir = out_dir / "target_maps"
        images_dir.mkdir(parents=True, exist_ok=True)
        maps_dir.mkdir(parents=True, exist_ok=True)

        page.evaluate("() => window.__sakuzuAutomation.reset()")
        init_res = page.evaluate(
            "async (data) => await window.__sakuzuAutomation.initAiProofSession(data)",
            drawing_data,
        )
        goal_eval = init_res.get("goalEvaluation")
        start_idx = max(0, min(len(actions), int(skip_prefix_actions)))
        if start_idx > 0:
            prefix_ipc = prepare_actions_for_ipc(actions[:start_idx], prepare_cands)
            rep_pref = page.evaluate(
                "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                prefix_ipc,
            )
            goal_eval = rep_pref.get("goalEvaluation") or goal_eval

        goal_cache: dict[str, str] = {}
        samples: list[dict[str, Any]] = []
        sample_idx = 0

        for act_i in range(start_idx, len(actions)):
            act = actions[act_i]
            kind = str(act.get("kind", ""))
            if kind == "click":
                u = float(act["u"])
                v = float(act["v"])
                should_record = bool(record_click_predicate(act_i, act))
                target_dict: dict[str, Any] | None = None
                cap_with_map: dict[str, Any] | None = None

                if should_record:
                    base_cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
                    target_dict = build_click_target_from_layout(u, v, base_cap)
                    cap_with_map = page.evaluate(
                        "(opts) => window.__sakuzuAutomation.captureAiWorkspace(opts)",
                        {
                            "hintTargets": [target_dict],
                            "hintOptions": {"enabled": False},
                            "targetMapOptions": {
                                "frameSize": 512,
                                "gridSize": int(args.grid_size),
                                "sigmaPx": float(args.sigma_px),
                                "includePng": False,
                            },
                        },
                    )

                click_res = page.evaluate(
                    "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                    {"u": u, "v": v},
                )
                goal_eval = click_res.get("goalEvaluation") or goal_eval

                if should_record and cap_with_map is not None and target_dict is not None:
                    tmap = cap_with_map.get("targetMap")
                    if isinstance(tmap, dict) and tmap.get("values"):
                        curr_rel = f"images/curr_{sample_idx:04d}.png"
                        (out_dir / curr_rel).write_bytes(decode_data_url_png(cap_with_map["currDataUrl"]))

                        goal_raw = decode_data_url_png(cap_with_map["goalDataUrl"])
                        goal_hash = hashlib.sha256(goal_raw).hexdigest()
                        if goal_hash in goal_cache:
                            goal_rel = goal_cache[goal_hash]
                        else:
                            goal_rel = f"images/goal_{len(goal_cache):04d}.png"
                            (out_dir / goal_rel).write_bytes(goal_raw)
                            goal_cache[goal_hash] = goal_rel

                        map_rel = f"target_maps/step_{sample_idx:04d}.f16z"
                        save_target_map_f16z(tmap["values"], out_dir / map_rel)

                        samples.append({
                            "step": sample_idx,
                            "orig_action_index": act_i,
                            "op_kind": classify_op_kind(str(click_res.get("actionKind", "canvas_click"))),
                            "mode": str(cap_with_map.get("mode", "normal")),
                            "curr_image": curr_rel,
                            "goal_image": goal_rel,
                            "target_map": map_rel,
                            "targets": [target_dict],
                            "peak_x": float(tmap["peakX"]),
                            "peak_y": float(tmap["peakY"]),
                            "train_policy": True,
                            "distill_kind": distill_kind,
                        })
                        sample_idx += 1
            elif kind == "submit_candidates":
                cands = prepare_cands(list(act.get("candidates") or []))
                opts = act.get("options")
                if opts is not None:
                    page.evaluate(
                        "async (a) => await window.__sakuzuAutomation.submitTheoremCandidates(a.cands, a.opts)",
                        {"cands": cands, "opts": opts},
                    )
                else:
                    page.evaluate(
                        "async (cands) => await window.__sakuzuAutomation.submitTheoremCandidates(cands)",
                        cands,
                    )

            if isinstance(goal_eval, dict) and goal_eval.get("completed"):
                break

        if require_completed and not (isinstance(goal_eval, dict) and goal_eval.get("completed")):
            shutil.rmtree(out_dir, ignore_errors=True)
            return 0

        if not samples:
            shutil.rmtree(out_dir, ignore_errors=True)
            return 0

        # DAgger リカバリの最大サンプル数上限（終盤の証明完了寄りステップを優先保持）
        if distill_kind == "recovery" and len(samples) > int(args.max_recovery_steps):
            samples = samples[-int(args.max_recovery_steps):]

        total_steps = len(samples)
        gamma = float(args.value_gamma)
        for i, item in enumerate(samples):
            remaining = max(0, (total_steps - 1) - i)
            item["value_target"] = round(float(gamma ** remaining), 6)

        payload = {
            "theorem_name": theorem_name,
            "relative_path": rel_posix,
            "theorem_group": theorem_group,
            "distill_kind": distill_kind,
            "status": "ok",
            "episode_completed": True,
            "frame_size": 512,
            "grid_size": int(args.grid_size),
            "sigma_px": float(args.sigma_px),
            "goal_check": {
                "completed": bool(isinstance(goal_eval, dict) and goal_eval.get("completed", True)),
                "total_count": int(goal_eval.get("totalCount", 0)) if isinstance(goal_eval, dict) else 0,
                "final_satisfied": int(goal_eval.get("satisfiedCount", 0)) if isinstance(goal_eval, dict) else 0,
            },
            "meta": extra_meta,
            "samples": samples,
        }
        (out_dir / "workspace_samples.json").write_text(
            json.dumps(payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        return len(samples)

    def write_mcts_policy_episode(
        page: Any,
        drawing_data: dict[str, Any],
        raw_actions: list[dict[str, Any]],
        mcts_policy_trace: list[dict[str, Any]],
        prepare_cands: Any,
        out_dir: Path,
        theorem_name: str,
        rel_posix: str,
        theorem_group: str,
        extra_meta: dict[str, Any],
        multimodal_only: bool = False,
    ) -> tuple[int, int]:
        """
        Step AZ-3: MCTS 訪問分布 π_MCTS（mcts_policy_trace）に基づき、各親盤面の複数候補クリックを
        訪問確率で重み付き線形合成した多峰性 128x128 ターゲットマップを workspace_samples.json へ書き出す。
        multimodal_only=True のときは 2 候補以上の多峰性ステップのみを対象とし、
        単峰性のみのエピソードではブラウザリプレイ自体を省略して高速化する。
        戻り値: (保存サンプル数, 複数ピーク合成サンプル数)
        """
        if not mcts_policy_trace:
            return 0, 0

        grid_size = int(args.grid_size)
        sigma_px = float(args.sigma_px)
        min_prob = float(args.mcts_min_visit_prob)

        # リプレイ前に有効候補を事前フィルタし、対象ステップが無ければ即リターンする
        filtered_steps: list[tuple[int, dict[str, Any], list[dict[str, Any]]]] = []
        for step_rec in mcts_policy_trace:
            prefix_cnt = int(step_rec.get("prefix_action_count", 0))
            cands_raw = list(step_rec.get("candidates") or [])
            click_cands = [
                c for c in cands_raw
                if c.get("u") is not None
                and c.get("v") is not None
                and str(c.get("action_kind", "")) != "miss"
                and (bool(c.get("is_chosen")) or float(c.get("visit_prob", 0.0)) >= min_prob)
            ]
            if not click_cands:
                continue
            if multimodal_only and len(click_cands) < 2:
                continue
            filtered_steps.append((prefix_cnt, step_rec, click_cands))

        if not filtered_steps:
            return 0, 0

        filtered_steps.sort(key=lambda item: item[0])

        images_dir = out_dir / "images"
        maps_dir = out_dir / "target_maps"
        images_dir.mkdir(parents=True, exist_ok=True)
        maps_dir.mkdir(parents=True, exist_ok=True)

        page.evaluate("() => window.__sakuzuAutomation.reset()")
        page.evaluate(
            "async (data) => await window.__sakuzuAutomation.initAiProofSession(data)",
            drawing_data,
        )

        goal_cache: dict[str, str] = {}
        samples: list[dict[str, Any]] = []
        multimodal_count = 0
        sample_idx = 0
        cur_prefix_cnt = -1
        base_cap: dict[str, Any] | None = None

        for prefix_cnt, step_rec, click_cands in filtered_steps:
            if cur_prefix_cnt < 0:
                if prefix_cnt > 0:
                    prefix_ipc = prepare_actions_for_ipc(raw_actions[:prefix_cnt], prepare_cands)
                    rep = page.evaluate(
                        "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                        prefix_ipc,
                    )
                    base_cap = rep.get("capture") or page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
                else:
                    base_cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
                cur_prefix_cnt = prefix_cnt
            elif prefix_cnt > cur_prefix_cnt:
                # 既に到達した盤面から差分行動だけを前進実行し、長い prefix の再リプレイを避ける
                for act in raw_actions[cur_prefix_cnt:prefix_cnt]:
                    a_kind = str(act.get("kind", ""))
                    if a_kind == "click":
                        page.evaluate(
                            "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                            {"u": float(act["u"]), "v": float(act["v"])},
                        )
                    elif a_kind == "submit_candidates":
                        cands = prepare_cands(list(act.get("candidates") or []))
                        opts = act.get("options")
                        if opts is not None:
                            page.evaluate(
                                "async (a) => await window.__sakuzuAutomation.submitTheoremCandidates(a.cands, a.opts)",
                                {"cands": cands, "opts": opts},
                            )
                        else:
                            page.evaluate(
                                "async (cands) => await window.__sakuzuAutomation.submitTheoremCandidates(cands)",
                                cands,
                            )
                base_cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
                cur_prefix_cnt = prefix_cnt
            assert base_cap is not None

            merged_vals: list[float] | None = None
            collected_targets: list[dict[str, Any]] = []
            used_cands: list[dict[str, Any]] = []
            weight_sum = 0.0

            for cand in click_cands:
                u = float(cand["u"])
                v = float(cand["v"])
                w = max(1e-6, float(cand.get("visit_prob", 0.0)))
                t_dict = build_click_target_from_layout(u, v, base_cap)
                cap_single = page.evaluate(
                    "(opts) => window.__sakuzuAutomation.captureAiWorkspace(opts)",
                    {
                        "hintTargets": [t_dict],
                        "hintOptions": {"enabled": False},
                        "targetMapOptions": {
                            "frameSize": 512,
                            "gridSize": grid_size,
                            "sigmaPx": sigma_px,
                            "includePng": False,
                        },
                    },
                )
                tmap = cap_single.get("targetMap")
                vals = tmap.get("values") if isinstance(tmap, dict) else None
                if not vals:
                    continue
                if merged_vals is None:
                    merged_vals = [float(val) * w for val in vals]
                else:
                    for i, val in enumerate(vals):
                        merged_vals[i] += float(val) * w
                weight_sum += w
                collected_targets.append(t_dict)
                used_cands.append({
                    "u": round(u, 5),
                    "v": round(v, 5),
                    "visits": int(cand.get("visits", 0)),
                    "visit_prob": round(w, 6),
                    "q_value": float(cand.get("q_value", 0.0)),
                    "action_kind": str(cand.get("action_kind", "")),
                    "is_chosen": bool(cand.get("is_chosen", False)),
                })

            if merged_vals is None or weight_sum <= 0.0:
                continue
            tot_mass = sum(merged_vals)
            if tot_mass <= 0.0:
                continue
            norm_vals = [val / tot_mass for val in merged_vals]

            best_idx = max(range(len(norm_vals)), key=lambda i: norm_vals[i])
            peak_gx = best_idx % grid_size
            peak_gy = best_idx // grid_size
            peak_x = (peak_gx + 0.5) / grid_size
            peak_y = (peak_gy + 0.5) / grid_size

            curr_rel = f"images/curr_{sample_idx:04d}.png"
            (out_dir / curr_rel).write_bytes(decode_data_url_png(base_cap["currDataUrl"]))

            goal_raw = decode_data_url_png(base_cap["goalDataUrl"])
            goal_hash = hashlib.sha256(goal_raw).hexdigest()
            if goal_hash in goal_cache:
                goal_rel = goal_cache[goal_hash]
            else:
                goal_rel = f"images/goal_{len(goal_cache):04d}.png"
                (out_dir / goal_rel).write_bytes(goal_raw)
                goal_cache[goal_hash] = goal_rel

            map_rel = f"target_maps/step_{sample_idx:04d}.f16z"
            save_target_map_f16z(norm_vals, out_dir / map_rel)

            chosen_c = next((c for c in used_cands if c["is_chosen"]), used_cands[0])
            if len(used_cands) >= 2:
                multimodal_count += 1

            samples.append({
                "step": sample_idx,
                "mcts_step": int(step_rec.get("step", sample_idx)),
                "op_kind": classify_op_kind(str(chosen_c.get("action_kind", "canvas_click"))),
                "mode": str(base_cap.get("mode", step_rec.get("mode", "normal"))),
                "curr_image": curr_rel,
                "goal_image": goal_rel,
                "target_map": map_rel,
                "targets": collected_targets,
                "peak_x": float(peak_x),
                "peak_y": float(peak_y),
                "train_policy": True,
                "distill_kind": "mcts_policy",
                "mcts_candidates": used_cands,
            })
            sample_idx += 1

        if not samples:
            shutil.rmtree(out_dir, ignore_errors=True)
            return 0, 0

        total_steps = len(samples)
        gamma = float(args.value_gamma)
        for i, item in enumerate(samples):
            remaining = max(0, (total_steps - 1) - i)
            item["value_target"] = round(float(gamma ** remaining), 6)

        payload_out = {
            "theorem_name": theorem_name,
            "relative_path": rel_posix,
            "theorem_group": theorem_group,
            "distill_kind": "mcts_policy",
            "status": "ok",
            "episode_completed": True,
            "frame_size": 512,
            "grid_size": grid_size,
            "sigma_px": sigma_px,
            "goal_check": {
                "completed": True,
                "total_count": 1,
                "final_satisfied": 1,
            },
            "meta": extra_meta,
            "samples": samples,
        }
        (out_dir / "workspace_samples.json").write_text(
            json.dumps(payload_out, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        return len(samples), multimodal_count

    def export_theorem_feedback_for_episode(
        page: Any,
        drawing_data: dict[str, Any],
        theorem_events: list[dict[str, Any]],
        prepare_cands: Any,
        fb_root: Path,
        out_rel_no_ext: Path,
        ep_suffix: str,
        theorem_name: str,
        rel_posix: str,
        theorem_group: str,
        episode_proved: bool,
    ) -> tuple[int, int]:
        """
        Step AZ-3: MCTS の theorem_search_events から定理適用 AI 向け協調データを抽出する。
          - positives/      : 最終証明に寄与した定理検出（theorem_detections.json 互換）
          - hard_negatives/ : 却下・未適用・低 Q 値の不要発火盤面（theorem_hard_negatives.json）
        戻り値: (正例件数, 探索ハードネガティブ件数)
        """
        if not theorem_events:
            return 0, 0

        pos_events: list[dict[str, Any]] = []
        pos_hashes: set[str] = set()
        for ev in theorem_events:
            det = ev.get("detection")
            th_file = str(ev.get("theorem_file") or "")
            is_pos = (
                bool(ev.get("accepted"))
                and (bool(ev.get("led_to_proof")) or (episode_proved and bool(ev.get("theorem_applied"))))
                and isinstance(det, dict)
                and th_file != ""
                and all(k in det for k in ("cx_norm", "cy_norm", "w_norm", "h_norm", "angle_deg"))
            )
            if is_pos:
                c_hash = str(ev.get("curr_hash", ""))
                pos_hashes.add(c_hash)
                dedup_key = (theorem_group, c_hash, th_file)
                if dedup_key not in seen_th_pos_keys:
                    seen_th_pos_keys.add(dedup_key)
                    pos_events.append(ev)

        hn_max_q = float(args.hn_max_q_value)
        hn_events: list[dict[str, Any]] = []
        for ev in theorem_events:
            c_hash = str(ev.get("curr_hash", ""))
            if c_hash in pos_hashes:
                continue
            is_neg = (
                (not bool(ev.get("accepted")))
                or (not bool(ev.get("theorem_applied")))
                or ((not bool(ev.get("led_to_proof"))) and float(ev.get("q_value", 0.0)) <= hn_max_q)
            )
            if is_neg:
                dedup_key = (theorem_group, c_hash)
                if dedup_key not in seen_th_hn_keys:
                    seen_th_hn_keys.add(dedup_key)
                    hn_events.append(ev)

        if not pos_events and not hn_events:
            return 0, 0

        page.evaluate("() => window.__sakuzuAutomation.reset()")
        page.evaluate(
            "async (data) => await window.__sakuzuAutomation.initAiProofSession(data)",
            drawing_data,
        )

        pos_written = 0
        if pos_events:
            pos_dir = fb_root / "positives" / out_rel_no_ext.parent / f"{out_rel_no_ext.name}__thpos_{ep_suffix}"
            pos_img_dir = pos_dir / "images"
            pos_img_dir.mkdir(parents=True, exist_ok=True)
            goal_cache: dict[str, str] = {}
            detections_out: list[dict[str, Any]] = []

            for i, ev in enumerate(pos_events):
                prefix_ipc = prepare_actions_for_ipc(list(ev.get("prefix_actions") or []), prepare_cands)
                rep = page.evaluate(
                    "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                    prefix_ipc,
                )
                cap = rep.get("capture") or page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
                curr_rel = f"images/curr_{i:04d}.png"
                (pos_dir / curr_rel).write_bytes(decode_data_url_png(cap["currDataUrl"]))

                goal_raw = decode_data_url_png(cap["goalDataUrl"])
                g_hash = hashlib.sha256(goal_raw).hexdigest()
                if g_hash in goal_cache:
                    goal_rel = goal_cache[g_hash]
                else:
                    goal_rel = f"images/goal_{len(goal_cache):04d}.png"
                    (pos_dir / goal_rel).write_bytes(goal_raw)
                    goal_cache[g_hash] = goal_rel

                det = ev["detection"]
                detections_out.append({
                    "step": i,
                    "curr_image": curr_rel,
                    "goal_image": goal_rel,
                    "theorem_file": str(ev["theorem_file"]),
                    "cx_norm": float(det["cx_norm"]),
                    "cy_norm": float(det["cy_norm"]),
                    "w_norm": float(det["w_norm"]),
                    "h_norm": float(det["h_norm"]),
                    "angle_deg": float(det["angle_deg"]),
                    "flip_h": bool(det.get("flip_h", False)),
                    "flip_v": bool(det.get("flip_v", False)),
                    "search_visits": int(ev.get("visits", 0)),
                    "search_q_value": float(ev.get("q_value", 0.0)),
                    "trigger": str(ev.get("trigger", "")),
                })

            if detections_out:
                (pos_dir / "theorem_detections.json").write_text(
                    json.dumps(
                        {
                            "theorem_name": theorem_name,
                            "relative_path": rel_posix,
                            "theorem_group": theorem_group,
                            "source_kind": "mcts_positive_feedback",
                            "frame_size": 512,
                            "detections": detections_out,
                        },
                        ensure_ascii=False,
                        indent=2,
                    ),
                    encoding="utf-8",
                )
                pos_written = len(detections_out)
            else:
                shutil.rmtree(pos_dir, ignore_errors=True)

        hn_written = 0
        if hn_events:
            hn_dir = fb_root / "hard_negatives" / out_rel_no_ext.parent / f"{out_rel_no_ext.name}__thhn_{ep_suffix}"
            hn_img_dir = hn_dir / "images"
            hn_img_dir.mkdir(parents=True, exist_ok=True)
            goal_cache_hn: dict[str, str] = {}
            hn_out: list[dict[str, Any]] = []

            for i, ev in enumerate(hn_events):
                prefix_ipc = prepare_actions_for_ipc(list(ev.get("prefix_actions") or []), prepare_cands)
                rep = page.evaluate(
                    "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                    prefix_ipc,
                )
                cap = rep.get("capture") or page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
                if str(cap.get("mode", "normal")) != "normal":
                    continue
                curr_rel = f"images/curr_{i:04d}.png"
                (hn_dir / curr_rel).write_bytes(decode_data_url_png(cap["currDataUrl"]))

                goal_raw = decode_data_url_png(cap["goalDataUrl"])
                g_hash = hashlib.sha256(goal_raw).hexdigest()
                if g_hash in goal_cache_hn:
                    goal_rel = goal_cache_hn[g_hash]
                else:
                    goal_rel = f"images/goal_{len(goal_cache_hn):04d}.png"
                    (hn_dir / goal_rel).write_bytes(goal_raw)
                    goal_cache_hn[g_hash] = goal_rel

                hn_out.append({
                    "step": i,
                    "curr_image": curr_rel,
                    "goal_image": goal_rel,
                    "mode": "normal",
                    "op_kind": "search_fp",
                    "false_theorem_file": str(ev.get("theorem_file", "")),
                    "false_score": float(ev.get("score", 0.0)),
                    "accepted": bool(ev.get("accepted", False)),
                    "theorem_applied": bool(ev.get("theorem_applied", False)),
                    "q_value": float(ev.get("q_value", 0.0)),
                    "trigger": str(ev.get("trigger", "")),
                })

            if hn_out:
                (hn_dir / "theorem_hard_negatives.json").write_text(
                    json.dumps(
                        {
                            "theorem_name": theorem_name,
                            "relative_path": rel_posix,
                            "theorem_group": theorem_group,
                            "source_kind": "mcts_hard_negative_feedback",
                            "frame_size": 512,
                            "samples": hn_out,
                        },
                        ensure_ascii=False,
                        indent=2,
                    ),
                    encoding="utf-8",
                )
                hn_written = len(hn_out)
            else:
                shutil.rmtree(hn_dir, ignore_errors=True)

        return pos_written, hn_written

    def write_failed_value_episode(
        page: Any,
        drawing_data: dict[str, Any],
        actions: list[dict[str, Any]],
        prepare_cands: Any,
        out_dir: Path,
        theorem_name: str,
        rel_posix: str,
        theorem_group: str,
        extra_meta: dict[str, Any],
        skip_prefix_actions: int = 0,
    ) -> int:
        """
        失敗エピソードの途中盤面（初期仮定および Backplay 教師 prefix 盤面を除外・重複除外）を
        train_policy=False, value_target=0.0 の価値学習専用サンプルとして書き出す。
        """
        page.evaluate("() => window.__sakuzuAutomation.reset()")
        page.evaluate(
            "async (data) => await window.__sakuzuAutomation.initAiProofSession(data)",
            drawing_data,
        )
        start_idx = max(0, min(len(actions), int(skip_prefix_actions)))
        if start_idx > 0:
            prefix_ipc = prepare_actions_for_ipc(actions[:start_idx], prepare_cands)
            rep_pref = page.evaluate(
                "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                prefix_ipc,
            )
            init_cap = rep_pref.get("capture") or page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
        else:
            init_cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
        init_hash = hashlib.sha256(decode_data_url_png(init_cap["currDataUrl"])).hexdigest()
        seen_hashes: set[str] = {init_hash}
        captured_states: list[tuple[bytes, bytes, str, str]] = []

        for act in actions[start_idx:]:
            kind = str(act.get("kind", ""))
            action_kind = kind
            if kind == "click":
                res = page.evaluate(
                    "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                    {"u": float(act["u"]), "v": float(act["v"])},
                )
                action_kind = str(res.get("actionKind", "miss"))
                g_ev = res.get("goalEvaluation")
                if isinstance(g_ev, dict) and g_ev.get("completed"):
                    # 万一リプレイで証明完了した場合は失敗負例にしない
                    return 0
            elif kind == "submit_candidates":
                cands = prepare_cands(list(act.get("candidates") or []))
                opts = act.get("options")
                if opts is not None:
                    page.evaluate(
                        "async (a) => await window.__sakuzuAutomation.submitTheoremCandidates(a.cands, a.opts)",
                        {"cands": cands, "opts": opts},
                    )
                else:
                    page.evaluate(
                        "async (cands) => await window.__sakuzuAutomation.submitTheoremCandidates(cands)",
                        cands,
                    )

            cap = page.evaluate("() => window.__sakuzuAutomation.captureAiWorkspace()")
            curr_raw = decode_data_url_png(cap["currDataUrl"])
            c_hash = hashlib.sha256(curr_raw).hexdigest()
            if c_hash in seen_hashes:
                continue
            seen_hashes.add(c_hash)
            goal_raw = decode_data_url_png(cap["goalDataUrl"])
            captured_states.append((curr_raw, goal_raw, str(cap.get("mode", "normal")), action_kind))

        if not captured_states:
            return 0

        max_n = max(1, int(args.max_failed_steps))
        if len(captured_states) > max_n:
            # 序盤〜終盤の失敗状態を均等サンプリングする
            idxs = [int(round(i * (len(captured_states) - 1) / (max_n - 1))) for i in range(max_n)]
            captured_states = [captured_states[i] for i in sorted(set(idxs))]

        images_dir = out_dir / "images"
        images_dir.mkdir(parents=True, exist_ok=True)
        goal_cache: dict[str, str] = {}
        samples: list[dict[str, Any]] = []

        for idx, (curr_raw, goal_raw, mode_str, act_k) in enumerate(captured_states):
            curr_rel = f"images/curr_{idx:04d}.png"
            (out_dir / curr_rel).write_bytes(curr_raw)
            g_hash = hashlib.sha256(goal_raw).hexdigest()
            if g_hash in goal_cache:
                goal_rel = goal_cache[g_hash]
            else:
                goal_rel = f"images/goal_{len(goal_cache):04d}.png"
                (out_dir / goal_rel).write_bytes(goal_raw)
                goal_cache[g_hash] = goal_rel

            samples.append({
                "step": idx,
                "op_kind": classify_op_kind(act_k),
                "mode": mode_str,
                "curr_image": curr_rel,
                "goal_image": goal_rel,
                "target_map": "",
                "targets": [],
                "peak_x": 0.5,
                "peak_y": 0.5,
                "train_policy": False,
                "value_target": 0.0,
                "distill_kind": "failed_value",
            })

        payload = {
            "theorem_name": theorem_name,
            "relative_path": rel_posix,
            "theorem_group": theorem_group,
            "distill_kind": "failed_value",
            "status": "ok",
            "episode_completed": False,
            "frame_size": 512,
            "grid_size": int(args.grid_size),
            "sigma_px": float(args.sigma_px),
            "goal_check": {
                "completed": False,
                "total_count": 1,
                "final_satisfied": 0,
            },
            "meta": extra_meta,
            "samples": samples,
        }
        (out_dir / "workspace_samples.json").write_text(
            json.dumps(payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        return len(samples)

    t0 = time.perf_counter()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1280, "height": 840}, device_scale_factor=1)
        page = context.new_page()
        page.goto(args.url, wait_until="networkidle")
        page.wait_for_function("() => document.documentElement.dataset.sakuzuReady === 'true'")

        for idx, (eval_json_path, run_tag, payload) in enumerate(entries):
            theorem_name = str(payload.get("theorem") or eval_json_path.parent.name)
            rel_posix = str(payload.get("relative_path") or f"{theorem_name}.json")
            proved = bool(payload.get("proved", False))
            raw_actions = payload.get("replay_actions")

            if not isinstance(raw_actions, list) or not raw_actions:
                stats["skipped_no_replay"] += 1
                continue

            src_path, theorem_group, out_rel_no_ext = resolve_source_drawing(
                payload,
                drawings_root,
                extra_roots,
                stem_index,
            )
            if src_path is None:
                stats["skipped_no_source"] += 1
                continue

            drawing_data = json.loads(src_path.read_text(encoding="utf-8"))
            prepare_cands = make_ipc_preparer()
            raw_sig = canonical_actions_signature(raw_actions)
            raw_ep_suffix = f"{run_tag}_{raw_sig[:6]}"

            # Step AZ-3: 定理探索イベントからの協調フィードバック抽出（成功・失敗両方）
            th_pos_cnt = 0
            th_hn_cnt = 0
            if feedback_root is not None:
                th_events = payload.get("theorem_search_events")
                if isinstance(th_events, list) and th_events:
                    th_pos_cnt, th_hn_cnt = export_theorem_feedback_for_episode(
                        page=page,
                        drawing_data=drawing_data,
                        theorem_events=th_events,
                        prepare_cands=make_ipc_preparer(),
                        fb_root=feedback_root,
                        out_rel_no_ext=out_rel_no_ext,
                        ep_suffix=raw_ep_suffix,
                        theorem_name=theorem_name,
                        rel_posix=rel_posix,
                        theorem_group=theorem_group,
                        episode_proved=proved,
                    )
                    stats["theorem_feedback_positives"] += th_pos_cnt
                    stats["theorem_feedback_hard_negatives"] += th_hn_cnt

            bp_meta = payload.get("backplay") if isinstance(payload.get("backplay"), dict) else None
            bp_prefix_cnt = int(bp_meta.get("prefix_action_count", 0)) if bp_meta is not None else 0
            tail_only_active = bool(args.backplay_tail_only) and bp_prefix_cnt > 0 and bp_prefix_cnt < len(raw_actions)

            if proved:
                if tail_only_active:
                    # Backplay 後半のみ高速モード: 事前検証リプレイを省略し、write_distilled_episode の
                    # 1 回リプレイ内で証明完了チェック（require_completed=True）とサンプル書き出しを同時実行する
                    pruned_actions = list(raw_actions)
                    kept_orig_indices = set(range(len(raw_actions)))
                    effective_raw = []
                    replays_used = 1
                    verified = True
                else:
                    pruned_actions, kept_orig_indices, effective_raw, replays_used, verified = prune_proved_trajectory(
                        page,
                        drawing_data,
                        raw_actions,
                        prepare_cands,
                    )
                if not verified or not pruned_actions:
                    stats["skipped_unverified"] += 1
                    print(f"{w_prefix}[{idx + 1:02d}/{len(entries):02d}] [SKIP] {theorem_name} (replay did not re-prove)", flush=True)
                    continue

                sig = canonical_actions_signature(pruned_actions[bp_prefix_cnt:] if tail_only_active else pruned_actions)
                ep_suffix = f"{run_tag}_{sig[:6]}"
                clean_cnt = 0
                mcts_cnt = 0
                mcts_mm_cnt = 0
                rec_cnt = 0

                if (theorem_group, sig) in seen_clean_sigs:
                    stats["skipped_duplicate"] += 1
                else:
                    seen_clean_sigs.add((theorem_group, sig))
                    clean_dir = out_root / "clean" / out_rel_no_ext.parent / f"{out_rel_no_ext.name}__distill_{ep_suffix}"
                    raw_cnt_for_stats = (len(raw_actions) - bp_prefix_cnt) if tail_only_active else len(effective_raw)
                    pruned_cnt_for_stats = (len(pruned_actions) - bp_prefix_cnt) if tail_only_active else len(pruned_actions)
                    clean_cnt = write_distilled_episode(
                        page=page,
                        drawing_data=drawing_data,
                        actions=pruned_actions,
                        prepare_cands=make_ipc_preparer(),
                        out_dir=clean_dir,
                        theorem_name=theorem_name,
                        rel_posix=rel_posix,
                        theorem_group=theorem_group,
                        distill_kind="clean",
                        record_click_predicate=lambda _i, _a: True,
                        extra_meta={
                            "source_eval_json": str(eval_json_path),
                            "raw_action_count": raw_cnt_for_stats,
                            "pruned_action_count": pruned_cnt_for_stats,
                            "prune_replays_used": replays_used,
                            "backplay": bp_meta,
                            "backplay_tail_only": tail_only_active,
                        },
                        skip_prefix_actions=(bp_prefix_cnt if tail_only_active else 0),
                        require_completed=tail_only_active,
                    )
                    if tail_only_active and clean_cnt == 0:
                        stats["skipped_unverified"] += 1
                        print(f"{w_prefix}[{idx + 1:02d}/{len(entries):02d}] [SKIP] {theorem_name} (tail replay did not re-prove)", flush=True)
                        continue
                    if clean_cnt > 0:
                        stats["clean_episodes"] += 1
                        stats["clean_samples"] += clean_cnt
                        stats["clean_raw_actions_total"] += raw_cnt_for_stats
                        stats["clean_pruned_actions_total"] += pruned_cnt_for_stats

                # Step AZ-3: MCTS 訪問分布 π_MCTS による多峰性ターゲットマップ蒸留
                # clean と重複する単峰性ステップのみのエピソードはブラウザリプレイを省略して高速化する
                if args.use_mcts_policy:
                    mcts_trace = payload.get("mcts_policy_trace")
                    if isinstance(mcts_trace, list) and mcts_trace and (theorem_group, raw_sig) not in seen_mcts_sigs:
                        seen_mcts_sigs.add((theorem_group, raw_sig))
                        mcts_dir = (
                            out_root
                            / "mcts_policy"
                            / out_rel_no_ext.parent
                            / f"{out_rel_no_ext.name}__mcts_{raw_ep_suffix}"
                        )
                        mcts_cnt, mcts_mm_cnt = write_mcts_policy_episode(
                            page=page,
                            drawing_data=drawing_data,
                            raw_actions=raw_actions,
                            mcts_policy_trace=mcts_trace,
                            prepare_cands=make_ipc_preparer(),
                            out_dir=mcts_dir,
                            theorem_name=theorem_name,
                            rel_posix=rel_posix,
                            theorem_group=theorem_group,
                            extra_meta={
                                "source_eval_json": str(eval_json_path),
                                "mcts_policy_temperature": payload.get("mcts_policy_temperature"),
                                "mcts_min_visit_prob": float(args.mcts_min_visit_prob),
                                "backplay": payload.get("backplay"),
                            },
                            multimodal_only=(clean_cnt > 0),
                        )
                        if mcts_cnt > 0:
                            stats["mcts_policy_episodes"] += 1
                            stats["mcts_policy_samples"] += mcts_cnt
                            stats["mcts_policy_multimodal_samples"] += mcts_mm_cnt

                # DAgger リカバリ蒸留: 剪定前の軌跡に寄り道（除去された行動）があり、そこから証明復帰できたステップを抽出
                effective_raw_actions = [s.action for s in effective_raw]
                if not args.no_recovery and len(pruned_actions) < len(effective_raw_actions):
                    detour_indices = [i for i in range(len(effective_raw_actions)) if i not in kept_orig_indices]
                    if detour_indices:
                        first_detour = min(detour_indices)
                        raw_kinds = {i: effective_raw[i].action_kind for i in range(len(effective_raw))}

                        def is_recovery_click(act_i: int, _act: dict[str, Any]) -> bool:
                            if act_i < first_detour:
                                return False
                            return (act_i in kept_orig_indices) or (raw_kinds.get(act_i) == "theorem_cancelled")

                        rec_dir = out_root / "recovery" / out_rel_no_ext.parent / f"{out_rel_no_ext.name}__recovery_{ep_suffix}"
                        rec_cnt = write_distilled_episode(
                            page=page,
                            drawing_data=drawing_data,
                            actions=effective_raw_actions,
                            prepare_cands=make_ipc_preparer(),
                            out_dir=rec_dir,
                            theorem_name=theorem_name,
                            rel_posix=rel_posix,
                            theorem_group=theorem_group,
                            distill_kind="recovery",
                            record_click_predicate=is_recovery_click,
                            extra_meta={
                                "source_eval_json": str(eval_json_path),
                                "first_detour_index": first_detour,
                                "raw_action_count": len(effective_raw_actions),
                                "pruned_action_count": len(pruned_actions),
                            },
                        )
                        if rec_cnt > 0:
                            stats["recovery_episodes"] += 1
                            stats["recovery_samples"] += rec_cnt

                mcts_suffix = f" mcts={mcts_cnt}(mm={mcts_mm_cnt})" if args.use_mcts_policy else ""
                th_suffix = f" th_fb=+{th_pos_cnt}/-{th_hn_cnt}" if feedback_root is not None else ""
                print(
                    f"{w_prefix}[{idx + 1:02d}/{len(entries):02d}] [PROVED] {theorem_name} | "
                    f"prune {len(effective_raw)}->{len(pruned_actions)} (replays={replays_used}) | "
                    f"clean={clean_cnt}{mcts_suffix} recovery={rec_cnt}{th_suffix}",
                    flush=True,
                )
                stats["items"].append({
                    "theorem": theorem_name,
                    "theorem_group": theorem_group,
                    "proved": True,
                    "raw_actions": len(effective_raw),
                    "pruned_actions": len(pruned_actions),
                    "clean_samples": clean_cnt,
                    "mcts_policy_samples": mcts_cnt,
                    "mcts_multimodal_samples": mcts_mm_cnt,
                    "recovery_samples": rec_cnt,
                    "failed_value_samples": 0,
                    "theorem_feedback_positives": th_pos_cnt,
                    "theorem_feedback_hard_negatives": th_hn_cnt,
                })
            elif not args.no_failed_value:
                sig = canonical_actions_signature(raw_actions)
                if (theorem_group, sig) in seen_failed_sigs:
                    stats["skipped_duplicate"] += 1
                    continue
                seen_failed_sigs.add((theorem_group, sig))
                fail_dir = (
                    out_root
                    / "failed_value"
                    / out_rel_no_ext.parent
                    / f"{out_rel_no_ext.name}__fail_{run_tag}_{sig[:6]}"
                )
                fail_cnt = write_failed_value_episode(
                    page=page,
                    drawing_data=drawing_data,
                    actions=raw_actions,
                    prepare_cands=make_ipc_preparer(),
                    out_dir=fail_dir,
                    theorem_name=theorem_name,
                    rel_posix=rel_posix,
                    theorem_group=theorem_group,
                    extra_meta={
                        "source_eval_json": str(eval_json_path),
                        "stop_reason": payload.get("stop_reason"),
                        "raw_action_count": len(raw_actions),
                        "backplay": bp_meta,
                    },
                    skip_prefix_actions=bp_prefix_cnt,
                )
                if fail_cnt > 0:
                    stats["failed_value_episodes"] += 1
                    stats["failed_value_samples"] += fail_cnt
                    print(
                        f"{w_prefix}[{idx + 1:02d}/{len(entries):02d}] [FAILED] {theorem_name} | "
                        f"failed_value_samples={fail_cnt} (stop={payload.get('stop_reason')})",
                        flush=True,
                    )
                    stats["items"].append({
                        "theorem": theorem_name,
                        "theorem_group": theorem_group,
                        "proved": False,
                        "raw_actions": len(raw_actions),
                        "pruned_actions": 0,
                        "clean_samples": 0,
                        "recovery_samples": 0,
                        "failed_value_samples": fail_cnt,
                    })

        browser.close()

    if is_worker:
        return stats

    elapsed = time.perf_counter() - t0
    stats["elapsed_sec"] = round(elapsed, 2)
    raw_tot = max(1, int(stats["clean_raw_actions_total"]))
    pruned_tot = int(stats["clean_pruned_actions_total"])
    stats["prune_reduction_rate"] = round(1.0 - (pruned_tot / raw_tot), 4) if stats["clean_episodes"] > 0 else 0.0

    summary_path = out_root / "distill_summary.json"
    summary_path.write_text(json.dumps(stats, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        f"\nDistillation complete in {elapsed:.1f}s -> {summary_path}\n"
        f"  clean        : {stats['clean_episodes']} episodes / {stats['clean_samples']} samples "
        f"(actions {stats['clean_raw_actions_total']} -> {stats['clean_pruned_actions_total']}, "
        f"reduced {stats['prune_reduction_rate'] * 100:.1f}%)\n"
        f"  mcts_policy  : {stats['mcts_policy_episodes']} episodes / {stats['mcts_policy_samples']} samples "
        f"(multimodal={stats['mcts_policy_multimodal_samples']})\n"
        f"  recovery     : {stats['recovery_episodes']} episodes / {stats['recovery_samples']} samples\n"
        f"  failed_value : {stats['failed_value_episodes']} episodes / {stats['failed_value_samples']} samples\n"
        f"  theorem_fb   : +{stats['theorem_feedback_positives']} positives / "
        f"-{stats['theorem_feedback_hard_negatives']} hard_negatives"
    )
    return stats


def main() -> None:
    """CLI引数を解析して探索軌跡の自動剪定・蒸留を実行する。"""
    parser = argparse.ArgumentParser(
        description="Prune and distill search trajectories for Expert Iteration (Phase 5B-3)"
    )
    parser.add_argument(
        "--eval-dir",
        action="append",
        required=True,
        help="eval_visual_student.py の出力ディレクトリまたは eval_result.json（複数指定可）",
    )
    parser.add_argument("--output", default="dataset_distilled", help="蒸留データセット出力先（既定: dataset_distilled）")
    parser.add_argument("--url", default="http://127.0.0.1:5173/plane/", help="作図アプリのURL")
    parser.add_argument("--drawings-root", default="public/drawings", help="定理JSONルートディレクトリ")
    parser.add_argument(
        "--extra-drawings-root",
        action="append",
        default=["public/exercises"],
        help="演習問題など追加の問題JSONルート（複数指定可、既定: public/exercises）",
    )
    parser.add_argument("--grid-size", type=int, default=128, help="ターゲットマップ解像度（既定: 128）")
    parser.add_argument("--sigma-px", type=float, default=10.0, help="距離場ガウス幅 sigmaPx（既定: 10.0）")
    parser.add_argument("--value-gamma", type=float, default=0.96, help="成功軌跡の残り手数割引率 γ（既定: 0.96）")
    parser.add_argument(
        "--max-prune-replays",
        type=int,
        default=60,
        help="1軌跡あたりの最大剪定検証リプレイ回数上限（既定: 60）",
    )
    parser.add_argument("--no-semantic-prune", action="store_true", help="Stage 2 の逆順アブレーション剪定を無効化する")
    parser.add_argument("--no-recovery", action="store_true", help="DAgger 的リカバリステップの抽出を無効化する")
    parser.add_argument(
        "--max-recovery-steps",
        type=int,
        default=40,
        help="1エピソードあたり抽出する最大リカバリステップ数（既定: 40）",
    )
    parser.add_argument("--no-failed-value", action="store_true", help="失敗エピソードからの Value Head 負例抽出を無効化する")
    parser.add_argument(
        "--max-failed-steps",
        type=int,
        default=20,
        help="1失敗エピソードあたり抽出する最大価値学習ステップ数（既定: 20）",
    )
    parser.add_argument(
        "--use-mcts-policy",
        action="store_true",
        help="Step AZ-3: MCTS 訪問分布 π_MCTS から多峰性 128x128 ターゲットマップ（mcts_policy/）を蒸留出力する",
    )
    parser.add_argument(
        "--mcts-min-visit-prob",
        type=float,
        default=0.05,
        help="Step AZ-3: 多峰性ターゲットマップ合成に含める候補の最小訪問確率（既定: 0.05）",
    )
    parser.add_argument(
        "--export-theorem-feedback",
        default=None,
        help="Step AZ-3: theorem_search_events から定理 AI 向け正例（positives/）＋探索ハードネガティブ（hard_negatives/）を出力する先ディレクトリ",
    )
    parser.add_argument(
        "--hn-max-q-value",
        type=float,
        default=0.35,
        help="Step AZ-3: 証明に寄与しなかった定理発火イベントを探索ハードネガティブ扱いとする最大 Q 値上限（既定: 0.35）",
    )
    parser.add_argument(
        "--backplay-tail-only",
        action="store_true",
        help="Backplay 成功軌跡で教師 prefix の再剪定・画像再保存を省き、AI 探索区間（prefix_action_count 以降）のみ高速蒸留する",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=1,
        help="並列 Playwright ワーカー数（theorem_group 単位で分割、既定: 1）",
    )
    parser.add_argument("--theorem", default=None, help="対象を定理名で絞り込む部分一致キーワード（任意）")
    parser.add_argument("--overwrite", action="store_true", help="出力先ディレクトリを初期化してから書き出す")
    parser.add_argument("--dry-run", action="store_true", help="Playwright を起動せず対象件数・内訳のみ確認する")
    args = parser.parse_args()
    distill_all(args)


if __name__ == "__main__":
    main()
