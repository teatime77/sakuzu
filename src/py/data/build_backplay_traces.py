#!/usr/bin/env python3
"""AlphaZero 逆算カリキュラム（Backplay）用の trace.json 群と traces_index.json を生成する（Node Skia 版）。

Chromium / Playwright / HTTP サーバー不要で、SakuzuEnv.from_node_worker() を用いて
各問題の証明操作列を 1 クリック単位の click_steps と AiSessionReplayAction 配列へ展開・検証する。

使い方:
    python3 src/py/data/build_backplay_traces.py --workers 2
    # 途中再開・新規問題の差分追加時のみ:
    python3 src/py/data/build_backplay_traces.py --workers 2 --skip-existing

コマンドラインオプション:
    --input <path>           入力 JSON またはディレクトリ（複数指定可。既定: public/drawings, public/exercises）
    --drawings-root <dir>    定理参照（theoremFile）の解決ルート（既定: public/drawings）
    --output <dir>           trace.json 群と traces_index.json の出力先ディレクトリ（既定: work/backplay_traces）
    --theorem <keyword>      対象問題を絞り込む部分一致キーワード（任意）
    --grid-size <N>          ターゲットマップ計算用グリッド解像度（既定: 128）
    --sigma-px <px>          距離場標準偏差（512px 換算、既定: 10.0）
    --workers <N>            並列 Node Skia ワーカー数（既定: 1。8GB RAM 環境では 2〜3 推奨）
    --skip-existing          既存の trace.json を再利用する
    --skip-verify            往復リプレイ検証（最終手前未完了＋最終手完了）を省略して高速生成する
    --dry-run                対象ファイル一覧のみ確認して終了する

出力ファイルフォーマット:
    1. 個別トレース（<output>/<カテゴリ>/<問題名>/trace.json）:
       {
         "version": 1,
         "generated_at": "<UTC ISO 8601>",
         "theorem_name": "<問題stem>",
         "relative_path": "<相対パス>",
         "source_path": "<元JSON絶対パス>",
         "theorem_start_index": 18,
         "status": "ok" | "verify_failed" | "error",
         "valid": true,
         "total_clicks": 9,                        // 証明フェーズのクリック総数
         "total_replay_actions": 10,               // AiSessionReplayAction 総数
         "step_action_end_indices": [1, 2, ...],   // 各クリック完了時点の replay_actions 終端添字
         "verified_before_last": true,             // 最終 1 手前時点で未完了であることを確認済み
         "verified_full": true,                    // 全手再生後に目標達成であることを確認済み
         "elapsed_sec": 0.45,
         "goal_eval_start": { ... },
         "goal_eval_final": { ... },
         "warnings": [],
         "error": null,
         "click_steps": [ { "u": 0.5, "v": 0.5, "op_kind": "...", ... } ],
         "replay_actions": [
           { "kind": "click", "u": 0.5, "v": 0.5 },
           { "kind": "submit_candidates", "candidates": [ ... ] }
         ]
       }
    2. トレース索引（<output>/traces_index.json）:
       {
         "version": 1,
         "generated_at": "<UTC ISO 8601>",
         "inputs": ["public/drawings", "public/exercises"],
         "drawings_root": "public/drawings",
         "verify_replay": true,
         "total": 336,
         "valid_count": 336,
         "invalid_count": 0,
         "elapsed_sec": 42.1,
         "by_relative_path": { "<相対パス>": "<trace.json相対パス>" },
         "by_stem": { "<問題stem>": "<trace.json相対パス>" },
         "traces": [
           { "theorem_name", "relative_path", "trace_file", "status", "valid", "total_clicks", "total_replay_actions", "elapsed_sec" }
         ]
       }

サマリー出力の意味:
    例: [OK] build_backplay_traces summary: valid=336/336, invalid=0, elapsed=42.1s -> work/backplay_traces/traces_index.json
    - [OK] / [WARN] / [FAIL] : 全件 valid（invalid=0）なら [OK]、一部失敗があれば [WARN]、全滅なら [FAIL]
    - valid                  : 往復リプレイ検証を通過した有効トレース件数 / 全対象件数
    - invalid                : 検証失敗またはエラーとなった件数（0 であれば全件正常）
    - elapsed                : 総所要時間（秒）
"""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re
import sys
import time
import traceback
from typing import Any
import unicodedata

ROOT_DIR = Path(__file__).resolve().parents[3]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from src.py.env.sakuzu_env import SakuzuEnv


def _norm_path_nfc(path: Path) -> Path:
    """パス文字列をUnicode NFCへ正規化してPathで返す。"""
    return Path(unicodedata.normalize("NFC", str(path)))


def iso_now() -> str:
    """現在のUTC時刻をISO 8601文字列で返す。"""
    return datetime.now(timezone.utc).isoformat()


def collect_json_entries(
    input_paths: list[Path],
    theorem_filter: str | None,
) -> list[tuple[Path, Path]]:
    """入力パス群から (元 JSON パス, 出力用相対パス) 一覧を収集する。"""
    use_namespace = len(input_paths) >= 2
    used_ns: set[str] = set()
    entries: list[tuple[Path, Path]] = []
    kw = unicodedata.normalize("NFC", theorem_filter.replace("\\", "/")) if theorem_filter else None

    for idx, ip in enumerate(input_paths):
        if ip.is_file():
            root = ip.parent
            raw_files = [ip]
            base_ns = ip.parent.name or f"input_{idx}"
        else:
            root = ip
            raw_files = sorted(ip.rglob("*.json"))
            base_ns = ip.name or f"input_{idx}"

        ns = base_ns
        if use_namespace:
            while ns in used_ns:
                ns = f"{base_ns}_{idx}"
            used_ns.add(ns)

        for jf in raw_files:
            rel = jf.relative_to(root)
            out_rel = (Path(ns) / rel) if use_namespace else rel
            out_posix = unicodedata.normalize("NFC", out_rel.as_posix())
            rel_posix = unicodedata.normalize("NFC", rel.as_posix())
            if kw and kw not in out_posix and kw not in rel_posix:
                continue
            entries.append((jf, out_rel))
    return entries


def hydrate_replay_actions(
    replay_actions: list[dict[str, Any]],
    drawings_root: Path,
    theorem_cache: dict[str, Any],
) -> list[dict[str, Any]]:
    """submit_candidates 内の theoremFile から theoremJson を復元する。"""
    hydrated: list[dict[str, Any]] = []
    for act in replay_actions:
        if act.get("kind") != "submit_candidates":
            hydrated.append(act)
            continue
        new_cands: list[dict[str, Any]] = []
        for cand in act.get("candidates") or []:
            c_copy = dict(cand)
            tf = str(c_copy.get("theoremFile", ""))
            if tf and "theoremJson" not in c_copy:
                if tf not in theorem_cache:
                    tp = drawings_root / tf
                    theorem_cache[tf] = json.loads(tp.read_text(encoding="utf-8")) if tp.exists() else None
                c_copy["theoremJson"] = theorem_cache[tf]
            new_cands.append(c_copy)
        act_copy = dict(act)
        act_copy["candidates"] = new_cands
        hydrated.append(act_copy)
    return hydrated


# ---------------------------------------------------------------------------
# 安全クリック座標候補生成（図形重なり・端点吸い込み回避）
# ---------------------------------------------------------------------------


def _ccw_span(start_rad: float, end_rad: float) -> float:
    """start_radからend_radまでの反時計回りの角度幅（ラジアン）を返す。"""
    two_pi = 2.0 * math.pi
    span = ((end_rad - start_rad) % two_pi + two_pi) % two_pi
    return span if span > 1e-9 else two_pi


def _point_from_target(target: dict[str, Any]) -> tuple[float, float] | None:
    """クリックターゲット定義から代表ピクセル座標(px, py)を1点求める。"""
    kind = str(target.get("kind", ""))
    if kind == "button":
        return float(target["x"]) + float(target["width"]) * 0.5, float(target["y"]) + float(target["height"]) * 0.5
    if kind == "point":
        return float(target["x"]), float(target["y"])
    if kind == "segment":
        return (float(target["x1"]) + float(target["x2"])) * 0.5, (float(target["y1"]) + float(target["y2"])) * 0.5
    if kind == "ray":
        ox, oy, dx, dy = float(target["ox"]), float(target["oy"]), float(target["dx"]), float(target["dy"])
        d_len = math.hypot(dx, dy)
        if d_len <= 1e-12:
            return ox, oy
        ml = float(target.get("lengthPx") or 120.0)
        return ox + (dx / d_len) * (ml * 0.45), oy + (dy / d_len) * (ml * 0.45)
    if kind == "line":
        return float(target["ox"]), float(target["oy"])
    if kind == "circle":
        return float(target["cx"]) + float(target["radiusPx"]), float(target["cy"])
    if kind == "angle_arc":
        cx, cy, r = float(target["cx"]), float(target["cy"]), float(target["radiusPx"])
        start, end = float(target["startAngle"]), float(target["endAngle"])
        mid = start + _ccw_span(start, end) * 0.5
        return cx + math.cos(mid) * r, cy - math.sin(mid) * r
    return None


def _project_point_to_target(
    target: dict[str, Any],
    ref_px: float,
    ref_py: float,
) -> tuple[float, float, float] | None:
    """参照ピクセル座標(ref_px, ref_py)をターゲット図形上へ射影し、最近点と距離を返す。"""
    kind = str(target.get("kind", ""))
    if kind == "segment":
        x1, y1, x2, y2 = float(target["x1"]), float(target["y1"]), float(target["x2"]), float(target["y2"])
        vx, vy = x2 - x1, y2 - y1
        len2 = vx * vx + vy * vy
        if len2 <= 1e-12:
            return x1, y1, math.hypot(ref_px - x1, ref_py - y1)
        t = max(0.15, min(0.85, ((ref_px - x1) * vx + (ref_py - y1) * vy) / len2))
        px, py = x1 + vx * t, y1 + vy * t
        return px, py, math.hypot(ref_px - px, ref_py - py)
    if kind == "ray":
        ox, oy, dx, dy = float(target["ox"]), float(target["oy"]), float(target["dx"]), float(target["dy"])
        d_len = math.hypot(dx, dy)
        if d_len <= 1e-12:
            return ox, oy, math.hypot(ref_px - ox, ref_py - oy)
        ux, uy = dx / d_len, dy / d_len
        ml = float(target.get("lengthPx") or 120.0)
        t = max(ml * 0.15, min(ml * 0.85, (ref_px - ox) * ux + (ref_py - oy) * uy))
        px, py = ox + ux * t, oy + uy * t
        return px, py, math.hypot(ref_px - px, ref_py - py)
    if kind == "line":
        ox, oy, dx, dy = float(target["ox"]), float(target["oy"]), float(target["dx"]), float(target["dy"])
        d_len = math.hypot(dx, dy)
        if d_len <= 1e-12:
            return ox, oy, math.hypot(ref_px - ox, ref_py - oy)
        ux, uy = dx / d_len, dy / d_len
        t = (ref_px - ox) * ux + (ref_py - oy) * uy
        px, py = ox + ux * t, oy + uy * t
        return px, py, math.hypot(ref_px - px, ref_py - py)
    if kind == "circle":
        cx, cy, r = float(target["cx"]), float(target["cy"]), float(target["radiusPx"])
        vx, vy = ref_px - cx, ref_py - cy
        vl = math.hypot(vx, vy)
        px, py = (cx + r, cy) if vl <= 1e-12 else (cx + (vx / vl) * r, cy + (vy / vl) * r)
        return px, py, math.hypot(ref_px - px, ref_py - py)
    pt = _point_from_target(target)
    return (pt[0], pt[1], math.hypot(ref_px - pt[0], ref_py - pt[1])) if pt is not None else None


def _world_to_canvas_px(wx: float, wy: float, vp: dict[str, Any]) -> tuple[float, float]:
    """作図座標(wx, wy)をビューポート内のキャンバスピクセル座標へ変換する。"""
    px = float(vp["x"]) + float(vp["width"]) * 0.5 + (wx - float(vp["centerX"])) * float(vp["scale"])
    py = float(vp["y"]) + float(vp["height"]) * 0.5 - (wy - float(vp["centerY"])) * float(vp["scale"])
    return px, py


def _in_viewport(px: float, py: float, vp: dict[str, Any] | None, frame_size: float = 512.0) -> bool:
    """ピクセル座標(px, py)がビューポート境界の内側にあるか判定する。"""
    if isinstance(vp, dict):
        vx, vy, vw, vh = float(vp["x"]), float(vp["y"]), float(vp["width"]), float(vp["height"])
        return vx + 2.0 <= px <= vx + vw - 2.0 and vy + 2.0 <= py <= vy + vh - 2.0
    return 0.0 <= px <= frame_size and 0.0 <= py <= frame_size


def _sample_points_from_target(
    target: dict[str, Any],
    vp: dict[str, Any] | None,
    frame_size: float = 512.0,
) -> list[tuple[float, float]]:
    """ターゲット図形上からクリック試行用の候補ピクセル座標列をサンプリングする。"""
    kind = str(target.get("kind", ""))
    pts: list[tuple[float, float]] = []

    def add(px: float, py: float) -> None:
        """有効範囲内であれば候補ピクセル座標を追加する。"""
        if kind == "button":
            if 0.0 <= px <= frame_size and 0.0 <= py <= frame_size:
                pts.append((px, py))
        elif _in_viewport(px, py, vp, frame_size):
            pts.append((px, py))

    if kind == "button":
        add(float(target["x"]) + float(target["width"]) * 0.5, float(target["y"]) + float(target["height"]) * 0.5)
    elif kind == "point":
        add(float(target["x"]), float(target["y"]))
    elif kind == "segment":
        x1, y1, x2, y2 = float(target["x1"]), float(target["y1"]), float(target["x2"]), float(target["y2"])
        for t in (0.50, 0.30, 0.70, 0.20, 0.80, 0.12, 0.88):
            add(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)
    elif kind == "ray":
        ox, oy, dx, dy = float(target["ox"]), float(target["oy"]), float(target["dx"]), float(target["dy"])
        dl = math.hypot(dx, dy)
        if dl <= 1e-12:
            add(ox, oy)
        else:
            ux, uy = dx / dl, dy / dl
            ml = float(target.get("lengthPx") or 120.0)
            for frac in (0.45, 0.25, 0.70, 0.85, 0.15):
                add(ox + ux * (ml * frac), oy + uy * (ml * frac))
    elif kind == "line":
        ox, oy, dx, dy = float(target["ox"]), float(target["oy"]), float(target["dx"]), float(target["dy"])
        dl = math.hypot(dx, dy)
        if dl <= 1e-12:
            add(ox, oy)
        else:
            ux, uy = dx / dl, dy / dl
            for offset in (65.0, -65.0, 105.0, -105.0, 40.0, -40.0, 140.0, -140.0, 0.0):
                add(ox + ux * offset, oy + uy * offset)
    elif kind == "circle":
        cx, cy, r = float(target["cx"]), float(target["cy"]), float(target["radiusPx"])
        for deg in (0, 45, 90, 135, 180, 225, 270, 315):
            rad = math.radians(deg)
            add(cx + math.cos(rad) * r, cy - math.sin(rad) * r)
    elif kind == "angle_arc":
        cx, cy, r = float(target["cx"]), float(target["cy"]), float(target["radiusPx"])
        start, end = float(target["startAngle"]), float(target["endAngle"])
        span = _ccw_span(start, end)
        for rs in (0.85, 1.0, 0.70):
            rr = r * rs
            for frac in (0.50, 0.25, 0.75, 0.38, 0.62):
                ang = start + span * frac
                add(cx + math.cos(ang) * rr, cy - math.sin(ang) * rr)
    return pts


def build_safe_click_candidates(
    op_payload: dict[str, Any],
    targets: list[dict[str, Any]],
    tmap: dict[str, Any],
    vp: dict[str, Any] | None,
    frame_size: float = 512.0,
) -> list[tuple[float, float]]:
    """優先度順に試すべき安全な正規化クリック座標 (u, v) 候補列を返す。"""
    candidates: list[tuple[float, float]] = []

    def add_px(px: float, py: float) -> None:
        """ピクセル座標を正規化座標へ変換し、重複を除いて候補リストへ追加する。"""
        u = max(0.0, min(1.0, px / frame_size))
        v = max(0.0, min(1.0, py / frame_size))
        if not any(abs(eu - u) < 1e-4 and abs(ev - v) < 1e-4 for eu, ev in candidates):
            candidates.append((u, v))

    ref_px: tuple[float, float] | None = None
    if (
        op_payload.get("op") == "click"
        and isinstance(op_payload.get("x"), (int, float))
        and isinstance(op_payload.get("y"), (int, float))
        and isinstance(vp, dict)
    ):
        ref_px = _world_to_canvas_px(float(op_payload["x"]), float(op_payload["y"]), vp)

    for t in targets:
        if str(t.get("kind", "")) == "button":
            for px, py in _sample_points_from_target(t, vp, frame_size):
                add_px(px, py)

    is_poly = (
        len(targets) == 1
        and str(targets[0].get("kind", "")) == "point"
        and float(targets[0].get("radiusPx") or 0.0) >= 19.5
    )
    if is_poly:
        cx, cy = float(targets[0]["x"]), float(targets[0]["y"])
        if ref_px is not None and _in_viewport(ref_px[0], ref_px[1], vp, frame_size):
            add_px(ref_px[0], ref_px[1])
            add_px((ref_px[0] + cx) * 0.5, (ref_px[1] + cy) * 0.5)
        if _in_viewport(cx, cy, vp, frame_size):
            add_px(cx, cy)
        for dx, dy in ((18, 0), (-18, 0), (0, 18), (0, -18), (24, 24), (-24, 24), (24, -24), (-24, -24)):
            if _in_viewport(cx + dx, cy + dy, vp, frame_size):
                add_px(cx + dx, cy + dy)
    else:
        for t in targets:
            if str(t.get("kind", "")) in ("point", "angle_arc"):
                for px, py in _sample_points_from_target(t, vp, frame_size):
                    add_px(px, py)

    if ref_px is not None and targets:
        if any(str(t.get("kind", "")) == "ray" for t in targets) and _in_viewport(ref_px[0], ref_px[1], vp, frame_size):
            add_px(ref_px[0], ref_px[1])
        for t in targets:
            if str(t.get("kind", "")) == "segment":
                mx, my = (float(t["x1"]) + float(t["x2"])) * 0.5, (float(t["y1"]) + float(t["y2"])) * 0.5
                if _in_viewport(mx, my, vp, frame_size):
                    add_px(mx, my)
        projected: list[tuple[float, float, float]] = []
        for t in targets:
            if str(t.get("kind", "")) in ("segment", "ray", "line", "circle"):
                proj = _project_point_to_target(t, ref_px[0], ref_px[1])
                if proj is not None and _in_viewport(proj[0], proj[1], vp, frame_size):
                    projected.append(proj)
        projected.sort(key=lambda item: item[2])
        for px, py, _ in projected:
            add_px(px, py)

    for t in targets:
        for px, py in _sample_points_from_target(t, vp, frame_size):
            add_px(px, py)
    if ref_px is not None and _in_viewport(ref_px[0], ref_px[1], vp, frame_size):
        add_px(ref_px[0], ref_px[1])
    add_px(float(tmap["peakX"]) * frame_size, float(tmap["peakY"]) * frame_size)
    return candidates


# ---------------------------------------------------------------------------
# 単一問題の 1 クリック展開・往復検証
# ---------------------------------------------------------------------------


def build_trace_for_drawing(
    env: SakuzuEnv,
    json_path: Path,
    out_rel: Path,
    out_dir: Path,
    drawings_root: Path,
    theorem_cache: dict[str, Any],
    *,
    grid_size: int = 128,
    sigma_px: float = 10.0,
    verify_replay: bool = True,
) -> dict[str, Any]:
    """1 問題を 1 クリック展開トレースへ変換し、trace.json を保存する。"""
    t0 = time.perf_counter()
    rel_posix = unicodedata.normalize("NFC", out_rel.as_posix())
    trace_dir = _norm_path_nfc(out_dir / out_rel.parent / json_path.stem)
    trace_dir.mkdir(parents=True, exist_ok=True)
    trace_path = trace_dir / "trace.json"

    drawing_data = json.loads(json_path.read_text(encoding="utf-8"))
    all_ops: list[dict[str, Any]] = drawing_data.get("operations", [])
    click_steps: list[dict[str, Any]] = []
    replay_actions: list[dict[str, Any]] = []
    step_action_end_indices: list[int] = []
    warnings: list[str] = []
    error_message: str | None = None
    verified_before_last: bool | None = None
    verified_full: bool | None = None
    status = "ok"
    valid = False
    theorem_start_index = 0
    goal_eval_start: dict[str, Any] | None = None
    goal_eval_final: dict[str, Any] | None = None

    def compute_peak(op_payload: dict[str, Any]) -> dict[str, Any]:
        """現在局面で指定操作のターゲットヒートマップを計算して返す。"""
        cap = env.backend.capture_workspace()
        res = env.backend.compute_target_map_for_op(
            op_payload,
            {
                "hintOptions": {"enabled": False},
                "targetMapOptions": {
                    "frameSize": 512,
                    "gridSize": grid_size,
                    "sigmaPx": sigma_px,
                    "includePng": False,
                },
            },
        )
        render = cap.get("render") or {}
        layout = render.get("layout") or {}
        return {
            "targets": res.get("targets") or [],
            "targetMap": res.get("targetMap") or {},
            "mode": res.get("mode", "normal"),
            "mainViewport": layout.get("mainViewport"),
            "theoremViewport": layout.get("theoremViewport"),
            "stateSummary": env.backend.get_state_summary(),
        }

    def read_selected_and_state() -> tuple[list[str], dict[str, Any]]:
        """現在選択中の図形ID一覧と盤面サマリーを取得する。"""
        cap = env.backend.capture_workspace()
        prog = (cap.get("render") or {}).get("progress") or {}
        sel_ids = [
            str(e["shape"]["id"])
            for e in (prog.get("selectedShapes") or [])
            if isinstance(e, dict) and isinstance(e.get("shape"), dict) and e["shape"].get("id")
        ]
        return sel_ids, env.backend.get_state_summary()

    def append_click_step(
        *,
        op_index: int,
        op_kind: str,
        u: float,
        v: float,
        mode_before: str,
        click_res: dict[str, Any],
        extra_actions: list[dict[str, Any]] | None = None,
        mode_after_override: str | None = None,
    ) -> dict[str, Any]:
        """成功した1クリックの記録をclick_stepsとreplay_actionsへ追記する。"""
        step_idx = len(click_steps)
        replay_actions.append({"kind": "click", "u": round(float(u), 6), "v": round(float(v), 6)})
        if extra_actions:
            replay_actions.extend(extra_actions)
        step_action_end_indices.append(len(replay_actions))

        ge = click_res.get("goalEvaluation") or {}
        entry = {
            "click_index": step_idx,
            "op_index": op_index,
            "op_kind": op_kind,
            "u": round(float(u), 6),
            "v": round(float(v), 6),
            "ok": bool(click_res.get("ok", False)),
            "action_kind": str(click_res.get("actionKind", "")),
            "mode_before": mode_before,
            "mode_after": mode_after_override if mode_after_override is not None else str(click_res.get("mode", "")),
            "theorem_applied": bool(click_res.get("theoremApplied", False)),
            "goal_satisfied_after": int(ge.get("satisfiedCount", 0)) if isinstance(ge, dict) else 0,
            "goal_total": int(ge.get("totalCount", 0)) if isinstance(ge, dict) else 0,
            "completed_after": bool(ge.get("completed", False)) if isinstance(ge, dict) else False,
        }
        click_steps.append(entry)
        return entry

    try:
        env.backend.reset()
        init_res = env.backend.init_proof_session(drawing_data)
        theorem_start_index = int(init_res["theoremStartIndex"])
        goal_set = init_res["goalSet"]
        goal_eval_start = init_res.get("goalEvaluation") or {}
        prove_ops = all_ops[theorem_start_index:]

        if isinstance(goal_eval_start, dict) and goal_eval_start.get("completed"):
            status = "already_completed"
            warnings.append("仮定終了時点で既に主張が成立しているため Backplay 対象外です。")
        else:
            aug_match = re.search(r"__aug(\d+)$", json_path.stem)
            reverse_pairs = bool(aug_match and (int(aug_match.group(1)) % 2 == 1))
            aug_math_angle = float(drawing_data.get("augmentAngleDeg", 0.0))
            screen_angle_deg = round((((-aug_math_angle) + 180.0) % 360.0) - 180.0, 2) if abs(aug_math_angle) > 1e-6 else 0.0
            submitted_obbs_by_file: dict[str, list[tuple[float, float]]] = {}

            for op_i, op in enumerate(prove_ops):
                abs_op_idx = theorem_start_index + op_i
                op_type = op.get("op")

                if op_type in ("tool", "enum", "click"):
                    res = compute_peak(op)
                    targets = res["targets"]
                    if not targets:
                        warnings.append(f"no click targets at op {abs_op_idx} ({op_type})")
                        status = "incomplete"
                        break
                    cands = build_safe_click_candidates(op, targets, res["targetMap"], res.get("mainViewport"))
                    expected_id = str(op["shapeId"]) if (op_type == "click" and op.get("shapeId") is not None) else None
                    before_st = res.get("stateSummary") or {}

                    def is_accepted(cr: dict[str, Any]) -> bool:
                        """クリック結果が期待する図形選択・状態変化を満たすか判定する。"""
                        if not cr.get("ok"):
                            return False
                        if expected_id is None:
                            return True
                        after_sel, after_st = read_selected_and_state()
                        if (
                            int(after_st.get("shapeCount", 0)) != int(before_st.get("shapeCount", 0))
                            or int(after_st.get("relationCount", 0)) != int(before_st.get("relationCount", 0))
                            or int(after_st.get("statementCount", 0)) != int(before_st.get("statementCount", 0))
                        ):
                            return True
                        return expected_id in after_sel

                    u, v = cands[0]
                    click_res = env.backend.execute_click(u, v)
                    if not is_accepted(click_res) and len(cands) > 1:
                        hydrated_prefix = hydrate_replay_actions(replay_actions, drawings_root, theorem_cache)
                        for au, av in cands[1:]:
                            env.backend.replay_actions(hydrated_prefix)
                            alt_res = env.backend.execute_click(au, av)
                            if is_accepted(alt_res):
                                u, v, click_res = au, av, alt_res
                                break
                        else:
                            env.backend.replay_actions(hydrated_prefix)
                            click_res = env.backend.execute_click(u, v)

                    step_entry = append_click_step(
                        op_index=abs_op_idx,
                        op_kind=str(op_type),
                        u=u,
                        v=v,
                        mode_before=str(res.get("mode", "")),
                        click_res=click_res,
                    )
                    if not click_res.get("ok"):
                        warnings.append(f"click failed at op {abs_op_idx} ({op_type}): {click_res.get('message')}")
                    if step_entry["completed_after"]:
                        break

                elif op_type == "theorem":
                    th_op = {"op": "theorem"}
                    th_res = compute_peak(th_op)
                    th_targets = th_res["targets"]
                    if not th_targets:
                        warnings.append(f"no theorem icon target at op {abs_op_idx}")
                        status = "incomplete"
                        break
                    th_vp = th_res.get("mainViewport")
                    th_u, th_v = build_safe_click_candidates(th_op, th_targets, th_res["targetMap"], th_vp)[0]

                    target_ids: list[str] = [str(v) for v in (op.get("pointMap") or {}).values()]
                    target_ids += [str(v) for v in (op.get("lineMap") or {}).values()]
                    target_ids += [str(b) for _, b in op.get("anglePairs", [])]
                    target_ids += [str(b) for _, b in op.get("lengthSymbolPairs", [])]
                    bbox = env.backend.compute_bbox_for_shape_ids(target_ids)
                    th_click_res = env.backend.execute_click(th_u, th_v)

                    th_file = str(op.get("theoremFile", ""))
                    if th_file not in theorem_cache:
                        tp = drawings_root / th_file
                        theorem_cache[th_file] = json.loads(tp.read_text(encoding="utf-8")) if tp.exists() else None
                    th_json = theorem_cache[th_file]

                    obb_cx, obb_cy, obb_w, obb_h = 0.0, 0.0, 1.0, 1.0
                    if isinstance(bbox, dict) and isinstance(th_vp, dict) and float(th_vp.get("scale", 0.0)) > 1e-6:
                        sc = float(th_vp["scale"])
                        px_c, py_c = float(bbox["cxNorm"]) * 512.0, float(bbox["cyNorm"]) * 512.0
                        obb_cx = float(th_vp["centerX"]) + (px_c - (float(th_vp["x"]) + float(th_vp["width"]) * 0.5)) / sc
                        obb_cy = float(th_vp["centerY"]) - (py_c - (float(th_vp["y"]) + float(th_vp["height"]) * 0.5)) / sc
                        obb_w = (float(bbox["wNorm"]) * 512.0) / sc
                        obb_h = (float(bbox["hNorm"]) * 512.0) / sc
                    prev_obbs = submitted_obbs_by_file.setdefault(th_file, [])
                    while any(math.hypot(obb_cx - pcx, obb_cy - pcy) < 0.85 for pcx, pcy in prev_obbs):
                        obb_cx += 1.0
                    prev_obbs.append((obb_cx, obb_cy))

                    slim_cand = {
                        "theoremFile": th_file,
                        "score": 1.0,
                        "angleDeg": screen_angle_deg,
                        "flipH": False,
                        "flipV": False,
                        "obb": {
                            "cx": round(obb_cx, 4),
                            "cy": round(obb_cy, 4),
                            "w": round(max(0.2, obb_w), 4),
                            "h": round(max(0.2, obb_h), 4),
                            "angleDeg": screen_angle_deg,
                        },
                    }
                    ipc_cand = dict(slim_cand)
                    ipc_cand["theoremJson"] = th_json
                    sub_res = env.backend.submit_theorem_candidates([ipc_cand])
                    submit_action = {"kind": "submit_candidates", "candidates": [slim_cand]}
                    append_click_step(
                        op_index=abs_op_idx,
                        op_kind="theorem_icon",
                        u=th_u,
                        v=th_v,
                        mode_before=str(th_res.get("mode", "")),
                        click_res=th_click_res,
                        extra_actions=[submit_action],
                        mode_after_override=str(sub_res.get("mode", th_click_res.get("mode", ""))),
                    )
                    if not sub_res.get("accepted"):
                        warnings.append(f"theorem candidate rejected at op {abs_op_idx} ({th_file})")
                        status = "incomplete"
                        break

                    angle_pairs = [(str(a), str(b)) for a, b in op.get("anglePairs", [])]
                    length_pairs = [(str(a), str(b)) for a, b in op.get("lengthSymbolPairs", [])]
                    point_pairs = [(str(a), str(b)) for a, b in (op.get("pointMap") or {}).items()]
                    line_pairs = [(str(a), str(b)) for a, b in (op.get("lineMap") or {}).items()]
                    if reverse_pairs:
                        angle_pairs.reverse()
                        length_pairs.reverse()
                        point_pairs.reverse()
                        line_pairs.reverse()

                    applied_ok = False
                    completed_early = False
                    for id_a, id_b in angle_pairs + length_pairs + point_pairs + line_pairs:
                        src_op = {"op": "theorem_click_source", "shapeId": id_a}
                        src_res = compute_peak(src_op)
                        if not src_res["targets"]:
                            continue
                        src_cands = build_safe_click_candidates(src_op, src_res["targets"], src_res["targetMap"], src_res.get("theoremViewport"))

                        dst_op = {"op": "theorem_click_dest", "shapeId": id_b}
                        dst_res = compute_peak(dst_op)
                        if not dst_res["targets"]:
                            continue
                        dst_cands = build_safe_click_candidates(dst_op, dst_res["targets"], dst_res["targetMap"], dst_res.get("mainViewport"))

                        matched_pair = False
                        chosen_src: tuple[float, float, dict[str, Any]] | None = None
                        chosen_dst: tuple[float, float, dict[str, Any]] | None = None
                        for su, sv in src_cands[:12]:
                            sc = env.backend.execute_click(su, sv)
                            if not sc.get("ok") or sc.get("actionKind") != "theorem_select_source":
                                continue
                            for du, dv in dst_cands[:12]:
                                dc = env.backend.execute_click(du, dv)
                                ak = str(dc.get("actionKind", ""))
                                if dc.get("ok") and ak in ("theorem_applied", "theorem_pair_added"):
                                    chosen_src = (su, sv, sc)
                                    chosen_dst = (du, dv, dc)
                                    matched_pair = True
                                    break
                                if ak in ("theorem_match_none", "theorem_hypothesis_failed"):
                                    env.backend.execute_click(su, sv)
                            if matched_pair:
                                break

                        if not matched_pair or chosen_src is None or chosen_dst is None:
                            warnings.append(f"theorem pair click failed at op {abs_op_idx}: {id_a}->{id_b}")
                            continue

                        su, sv, src_click = chosen_src
                        du, dv, dst_click = chosen_dst
                        src_step = append_click_step(
                            op_index=abs_op_idx,
                            op_kind="theorem_click_source",
                            u=su,
                            v=sv,
                            mode_before=str(src_res.get("mode", "")),
                            click_res=src_click,
                        )
                        if src_step["completed_after"]:
                            applied_ok = completed_early = True
                            break
                        dst_step = append_click_step(
                            op_index=abs_op_idx,
                            op_kind="theorem_click_dest",
                            u=du,
                            v=dv,
                            mode_before=str(dst_res.get("mode", "")),
                            click_res=dst_click,
                        )
                        if dst_step["completed_after"]:
                            applied_ok = completed_early = True
                            break
                        if dst_click.get("theoremApplied"):
                            applied_ok = True
                            break

                    if not applied_ok:
                        warnings.append(f"theorem click expansion did not auto-apply at op {abs_op_idx} ({th_file})")
                        status = "incomplete"
                        break
                    if completed_early:
                        break
                elif op_type == "property":
                    continue
                else:
                    warnings.append(f"unsupported prove op at op {abs_op_idx}: {op_type}")
                    status = "incomplete"
                    break

            goal_eval_final = env.backend.evaluate_theorem_goals(goal_set)
            final_completed = bool(isinstance(goal_eval_final, dict) and goal_eval_final.get("completed"))

            if not final_completed:
                status = "incomplete"
                warnings.append("展開トレース実行後に主張が成立しませんでした。")
            elif len(click_steps) == 0:
                status = "empty"
                warnings.append("展開クリック数が 0 です。")
            elif verify_replay:
                hydrated_full = hydrate_replay_actions(replay_actions, drawings_root, theorem_cache)
                if len(click_steps) == 1:
                    rep_before = env.backend.replay_actions([])
                else:
                    rep_before = env.backend.replay_actions(hydrated_full[: step_action_end_indices[-2]])
                before_ge = rep_before.get("goalEvaluation") or {}
                verified_before_last = not bool(before_ge.get("completed", False))

                rep_full = env.backend.replay_actions(hydrated_full)
                full_ge = rep_full.get("goalEvaluation") or {}
                verified_full = bool(full_ge.get("completed", False))
                if verified_before_last and verified_full:
                    valid = True
                    status = "ok"
                else:
                    status = "verify_failed"
                    warnings.append(f"往復リプレイ検証失敗: before_last={verified_before_last}, full={verified_full}")
            else:
                valid = True
                status = "ok"
    except Exception:
        status = "error"
        error_message = traceback.format_exc()

    elapsed_sec = round(time.perf_counter() - t0, 3)
    trace_rel = unicodedata.normalize("NFC", trace_path.relative_to(_norm_path_nfc(out_dir)).as_posix())
    payload = {
        "version": 1,
        "generated_at": iso_now(),
        "theorem_name": unicodedata.normalize("NFC", json_path.stem),
        "relative_path": rel_posix,
        "source_path": str(json_path.resolve()),
        "theorem_start_index": theorem_start_index,
        "status": status,
        "valid": valid,
        "total_clicks": len(click_steps),
        "total_replay_actions": len(replay_actions),
        "step_action_end_indices": step_action_end_indices,
        "verified_before_last": verified_before_last,
        "verified_full": verified_full,
        "elapsed_sec": elapsed_sec,
        "goal_eval_start": goal_eval_start,
        "goal_eval_final": goal_eval_final,
        "warnings": warnings,
        "error": error_message,
        "click_steps": click_steps,
        "replay_actions": replay_actions,
    }
    trace_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return {
        "theorem_name": payload["theorem_name"],
        "relative_path": rel_posix,
        "trace_file": trace_rel,
        "status": status,
        "valid": valid,
        "total_clicks": len(click_steps),
        "total_replay_actions": len(replay_actions),
        "elapsed_sec": elapsed_sec,
    }


def _run_trace_worker(payload: dict[str, Any]) -> list[tuple[int, dict[str, Any]]]:
    """並列ワーカープロセス内で割り当て問題群のBackplayトレースを構築する。"""
    w_id = int(payload["worker_id"])
    out_dir = Path(payload["out_dir"])
    drawings_root = Path(payload["drawings_root"])
    grid_size = int(payload["grid_size"])
    sigma_px = float(payload["sigma_px"])
    verify_replay = bool(payload["verify_replay"])
    entries: list[tuple[int, str, str]] = payload["entries"]
    theorem_cache: dict[str, Any] = {}
    results: list[tuple[int, dict[str, Any]]] = []

    with SakuzuEnv.from_node_worker(drawings_root=drawings_root) as env:
        total = len(entries)
        for idx, (orig_idx, jf_str, out_rel_str) in enumerate(entries, start=1):
            row = build_trace_for_drawing(
                env,
                Path(jf_str),
                Path(out_rel_str),
                out_dir,
                drawings_root,
                theorem_cache,
                grid_size=grid_size,
                sigma_px=sigma_px,
                verify_replay=verify_replay,
            )
            mark = "OK" if row["valid"] else "NG"
            print(
                f"[W{w_id}] [{idx:02d}/{total:02d}] [{mark}] {row['relative_path']} "
                f"| clicks={row['total_clicks']:2d} status={row['status']} ({row['elapsed_sec']:.1f}s)",
                flush=True,
            )
            results.append((orig_idx, row))
    return results


def main() -> None:
    """コマンドライン引数を解析してBackplayトレース群を一括生成する。"""
    parser = argparse.ArgumentParser(description="Node Skia 1-click Backplay trace builder for sakuzu")
    parser.add_argument("--input", action="append", default=None, help="入力 JSON またはディレクトリ（複数可。既定: public/drawings, public/exercises）")
    parser.add_argument("--drawings-root", default="public/drawings", help="定理・公理ルートディレクトリ")
    parser.add_argument("--output", default="work/backplay_traces", help="出力ディレクトリ（既定: work/backplay_traces）")
    parser.add_argument("--theorem", default=None, help="対象絞り込みキーワード")
    parser.add_argument("--grid-size", type=int, default=128)
    parser.add_argument("--sigma-px", type=float, default=10.0)
    parser.add_argument("--workers", type=int, default=1, help="並列 Node Skia ワーカー数")
    parser.add_argument("--skip-existing", action="store_true", help="既存の trace.json を再利用する")
    parser.add_argument("--skip-verify", action="store_true", help="往復リプレイ検証をスキップする")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    input_paths = [Path(p) for p in (args.input or ["public/drawings", "public/exercises"])]
    entries = collect_json_entries(input_paths, args.theorem)
    if not entries:
        raise SystemExit(f"対象の JSON ファイルが見つかりません: {', '.join(str(p) for p in input_paths)}")
    if args.dry_run:
        print(f"[build_backplay_traces] dry-run: {len(entries)} entries")
        return

    out_dir = _norm_path_nfc(Path(args.output))
    out_dir.mkdir(parents=True, exist_ok=True)
    drawings_root = Path(args.drawings_root)
    verify_replay = not bool(args.skip_verify)
    t0 = time.perf_counter()

    indexed_rows: list[tuple[int, dict[str, Any]]] = []
    pending_entries: list[tuple[int, Path, Path]] = []
    reused_cnt = 0

    for orig_idx, (jf, out_rel) in enumerate(entries):
        existing_trace = _norm_path_nfc(out_dir / out_rel.parent / jf.stem / "trace.json")
        if args.skip_existing and existing_trace.is_file():
            try:
                old = json.loads(existing_trace.read_text(encoding="utf-8"))
                indexed_rows.append(
                    (
                        orig_idx,
                        {
                            "theorem_name": str(old.get("theorem_name") or unicodedata.normalize("NFC", jf.stem)),
                            "relative_path": str(old.get("relative_path") or unicodedata.normalize("NFC", out_rel.as_posix())),
                            "trace_file": unicodedata.normalize("NFC", existing_trace.relative_to(out_dir).as_posix()),
                            "status": str(old.get("status", "ok")),
                            "valid": bool(old.get("valid", False)),
                            "total_clicks": int(old.get("total_clicks", 0)),
                            "total_replay_actions": int(old.get("total_replay_actions", 0)),
                            "elapsed_sec": float(old.get("elapsed_sec", 0.0)),
                        },
                    )
                )
                reused_cnt += 1
                continue
            except Exception:
                pass
        pending_entries.append((orig_idx, jf, out_rel))

    if reused_cnt:
        print(
            f"[build_backplay_traces] --skip-existing: reused {reused_cnt} / {len(entries)}, "
            f"building {len(pending_entries)} new traces...",
            flush=True,
        )

    eff_workers = max(1, min(int(args.workers), len(pending_entries))) if pending_entries else 0
    if eff_workers > 1:
        print(f"[build_backplay_traces] Building {len(pending_entries)} traces across {eff_workers} Node Skia workers...", flush=True)
        chunks: list[list[tuple[int, str, str]]] = [[] for _ in range(eff_workers)]
        for ci, (orig_idx, jf, out_rel) in enumerate(pending_entries):
            chunks[ci % eff_workers].append((orig_idx, str(jf), out_rel.as_posix()))
        payloads = [
            {
                "worker_id": wid,
                "out_dir": str(out_dir),
                "drawings_root": str(drawings_root),
                "grid_size": int(args.grid_size),
                "sigma_px": float(args.sigma_px),
                "verify_replay": verify_replay,
                "entries": chunk,
            }
            for wid, chunk in enumerate(chunks)
            if chunk
        ]
        with ProcessPoolExecutor(max_workers=len(payloads)) as pool:
            futs = [pool.submit(_run_trace_worker, pl) for pl in payloads]
            for fut in as_completed(futs):
                indexed_rows.extend(fut.result())
    elif pending_entries:
        theorem_cache: dict[str, Any] = {}
        with SakuzuEnv.from_node_worker(drawings_root=drawings_root) as env:
            for li, (orig_idx, jf, out_rel) in enumerate(pending_entries, start=1):
                row = build_trace_for_drawing(
                    env,
                    jf,
                    out_rel,
                    out_dir,
                    drawings_root,
                    theorem_cache,
                    grid_size=int(args.grid_size),
                    sigma_px=float(args.sigma_px),
                    verify_replay=verify_replay,
                )
                mark = "OK" if row["valid"] else "NG"
                print(
                    f"[{li:02d}/{len(pending_entries):02d}] [{mark}] {row['relative_path']} "
                    f"| clicks={row['total_clicks']:2d} status={row['status']} ({row['elapsed_sec']:.1f}s)",
                    flush=True,
                )
                indexed_rows.append((orig_idx, row))

    indexed_rows.sort(key=lambda pair: pair[0])
    rows = [r for _, r in indexed_rows]
    valid_cnt = sum(1 for r in rows if r["valid"])
    elapsed_total = round(time.perf_counter() - t0, 2)

    by_relative_path: dict[str, str] = {}
    by_stem: dict[str, str] = {}
    for r in rows:
        by_relative_path[r["relative_path"]] = r["trace_file"]
        if r["theorem_name"] not in by_stem:
            by_stem[r["theorem_name"]] = r["trace_file"]

    index_payload = {
        "version": 1,
        "generated_at": iso_now(),
        "inputs": [str(p) for p in input_paths],
        "drawings_root": str(drawings_root),
        "verify_replay": verify_replay,
        "total": len(rows),
        "valid_count": valid_cnt,
        "invalid_count": len(rows) - valid_cnt,
        "elapsed_sec": elapsed_total,
        "by_relative_path": by_relative_path,
        "by_stem": by_stem,
        "traces": rows,
    }
    index_path = out_dir / "traces_index.json"
    index_path.write_text(json.dumps(index_payload, ensure_ascii=False, indent=2), encoding="utf-8")
    status = "OK" if (len(rows) > 0 and valid_cnt == len(rows)) else ("WARN" if valid_cnt > 0 else "FAIL")
    print(
        f"\n[{status}] build_backplay_traces summary: valid={valid_cnt}/{len(rows)}, "
        f"invalid={len(rows) - valid_cnt}, elapsed={elapsed_total:.1f}s -> {index_path}",
        flush=True,
    )


if __name__ == "__main__":
    main()
