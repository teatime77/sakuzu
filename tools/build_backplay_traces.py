#!/usr/bin/env python3
"""
Step AZ-1: 教師 JSON（public/drawings・public/exercises 等）の証明フェーズを
1 クリック単位の再生可能行動列（AiSessionReplayAction[]）へ展開・厳密検証し、
AlphaZero 逆算カリキュラム（Backplay）用の trace.json 群と traces_index.json を生成する。

特徴:
    - 各問題について、initAiProofSession 以降の証明操作（tool / enum / click / theorem）を
      1 クリック単位の click_steps と AiSessionReplayAction 配列（replay_actions）へ展開する。
    - theorem 操作では「定理適用アイコンクリック」と直後の「submit_candidates」を
      1 クリックステップの原子遷移（step_action_end_indices）として結び付けるため、
      残り n クリック局面（start_click_idx = L - n）を切り出す際に境界ズレが起きない。
    - 展開完了後に replayAiSessionActions を用いて以下を自動検証する（--skip-verify 未指定時）:
        1. 末尾 1 クリック前（L - 1 クリック時点）では goalEvaluation.completed === false
        2. 全 L クリック実行後には goalEvaluation.completed === true

使い方:
    1. 対象ファイル確認のみ（Playwright 不要）:
         python tools/build_backplay_traces.py \
             --input public/drawings --input public/exercises \
             --output backplay_traces --dry-run
    2. 全問題の 1 クリック展開トレースを生成・検証（npm run dev 起動中）:
         python tools/build_backplay_traces.py \
             --input public/drawings --input public/exercises \
             --output backplay_traces --workers 4
    3. 特定の定理のみ実行:
         python tools/build_backplay_traces.py \
             --input public/drawings --output backplay_traces --theorem 外心の存在
"""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re
import time
import traceback
from typing import Any
import unicodedata


def _norm_path_nfc(path: Path) -> Path:
    """相対パスの各セグメントを Unicode NFC に正規化する。"""
    if not path.parts:
        return path
    return Path(*[unicodedata.normalize("NFC", part) for part in path.parts])


def iso_now() -> str:
    """現在時刻を UTC の ISO8601 文字列で返す。"""
    return datetime.now(timezone.utc).isoformat()


def collect_input_entries(
    input_paths: list[Path],
    theorem_filter: str | None,
) -> list[tuple[Path, Path, Path]]:
    """
    1 つ以上の入力パスから (元 JSON ファイル, 入力ルート, 出力用相対パス) の一覧を収集する。
    複数入力時は名前衝突を防ぐため各入力ルート名のサブディレクトリを先頭に付与する。
    """
    use_namespace = len(input_paths) >= 2
    used_namespaces: set[str] = set()
    entries: list[tuple[Path, Path, Path]] = []
    keyword = theorem_filter.replace("\\", "/") if theorem_filter else None

    for idx, input_path in enumerate(input_paths):
        if input_path.is_file():
            input_root = input_path.parent
            raw_files = [input_path]
            base_ns = input_path.parent.name or f"input_{idx}"
        else:
            input_root = input_path
            raw_files = sorted(input_path.rglob("*.json"))
            base_ns = input_path.name or f"input_{idx}"

        ns = base_ns
        if use_namespace:
            while ns in used_namespaces:
                ns = f"{base_ns}_{idx}"
            used_namespaces.add(ns)

        for jf in raw_files:
            rel = _norm_path_nfc(jf.relative_to(input_root))
            out_rel = _norm_path_nfc((Path(ns) / rel) if use_namespace else rel)
            if keyword:
                if (
                    keyword not in out_rel.as_posix()
                    and keyword not in rel.as_posix()
                    and keyword not in jf.stem
                ):
                    continue
            entries.append((jf, input_root, out_rel))

    return entries


def hydrate_replay_actions(
    replay_actions: list[dict[str, Any]],
    drawings_root: Path,
    theorem_json_cache: dict[str, Any],
) -> list[dict[str, Any]]:
    """
    保存用のスリム replay_actions（theoremJson 省略済み）に drawings_root から定理 JSON を補完し、
    ブラウザの replayAiSessionActions へ直接渡せる形式へ変換する。
    """
    hydrated: list[dict[str, Any]] = []
    for act in replay_actions:
        if act.get("kind") != "submit_candidates":
            hydrated.append(act)
            continue
        new_cands: list[dict[str, Any]] = []
        for cand in act.get("candidates") or []:
            c_copy = dict(cand)
            th_file = str(c_copy.get("theoremFile", ""))
            if c_copy.get("theoremJson") is None and th_file:
                if th_file not in theorem_json_cache:
                    th_path = drawings_root / th_file
                    theorem_json_cache[th_file] = (
                        json.loads(th_path.read_text(encoding="utf-8"))
                        if th_path.exists()
                        else None
                    )
                c_copy["theoremJson"] = theorem_json_cache[th_file]
            new_cands.append(c_copy)
        new_act = dict(act)
        new_act["candidates"] = new_cands
        hydrated.append(new_act)
    return hydrated


def _normalize_angle(rad: float) -> float:
    """角度（ラジアン）を [0, 2π) へ正規化する。"""
    two_pi = 2.0 * math.pi
    return rad % two_pi


def _ccw_span(start_rad: float, end_rad: float) -> float:
    """start_rad から end_rad までの反時計回り角度幅（ラジアン）を返す。"""
    span = _normalize_angle(end_rad - start_rad)
    return span if span > 1e-9 else 2.0 * math.pi


def _point_from_target(target: dict[str, Any]) -> tuple[float, float] | None:
    """単一の AiClickTarget から端点・角を避けた安全な代表ピクセル座標 (px, py) を算出する。"""
    kind = str(target.get("kind", ""))
    if kind == "button":
        return (
            float(target["x"]) + float(target["width"]) * 0.5,
            float(target["y"]) + float(target["height"]) * 0.5,
        )
    if kind == "point":
        return float(target["x"]), float(target["y"])
    if kind == "segment":
        return (
            (float(target["x1"]) + float(target["x2"])) * 0.5,
            (float(target["y1"]) + float(target["y2"])) * 0.5,
        )
    if kind == "ray":
        ox = float(target["ox"])
        oy = float(target["oy"])
        dx = float(target["dx"])
        dy = float(target["dy"])
        d_len = math.hypot(dx, dy)
        if d_len <= 1e-12:
            return ox, oy
        max_len = float(target.get("lengthPx") or 120.0)
        return ox + (dx / d_len) * (max_len * 0.45), oy + (dy / d_len) * (max_len * 0.45)
    if kind == "line":
        return float(target["ox"]), float(target["oy"])
    if kind == "circle":
        return float(target["cx"]) + float(target["radiusPx"]), float(target["cy"])
    if kind == "angle_arc":
        cx = float(target["cx"])
        cy = float(target["cy"])
        r = float(target["radiusPx"])
        start = float(target["startAngle"])
        end = float(target["endAngle"])
        mid = start + _ccw_span(start, end) * 0.5
        return cx + math.cos(mid) * r, cy - math.sin(mid) * r
    return None


def _project_point_to_target(
    target: dict[str, Any],
    ref_px: float,
    ref_py: float,
) -> tuple[float, float, float] | None:
    """
    参照ピクセル座標 (ref_px, ref_py) に最も近いターゲット図形上の安全な点と距離 (px, py, dist) を返す。
    線分では端点への吸い込みを防ぐためパラメータ t を [0.15, 0.85] にクランプする。
    """
    kind = str(target.get("kind", ""))
    if kind == "segment":
        x1, y1 = float(target["x1"]), float(target["y1"])
        x2, y2 = float(target["x2"]), float(target["y2"])
        vx, vy = x2 - x1, y2 - y1
        len2 = vx * vx + vy * vy
        if len2 <= 1e-12:
            return x1, y1, math.hypot(ref_px - x1, ref_py - y1)
        t = ((ref_px - x1) * vx + (ref_py - y1) * vy) / len2
        t = max(0.15, min(0.85, t))
        px, py = x1 + vx * t, y1 + vy * t
        return px, py, math.hypot(ref_px - px, ref_py - py)
    if kind == "ray":
        ox, oy = float(target["ox"]), float(target["oy"])
        dx, dy = float(target["dx"]), float(target["dy"])
        d_len = math.hypot(dx, dy)
        if d_len <= 1e-12:
            return ox, oy, math.hypot(ref_px - ox, ref_py - oy)
        ux, uy = dx / d_len, dy / d_len
        max_len = float(target.get("lengthPx") or 120.0)
        t = (ref_px - ox) * ux + (ref_py - oy) * uy
        t = max(max_len * 0.15, min(max_len * 0.85, t))
        px, py = ox + ux * t, oy + uy * t
        return px, py, math.hypot(ref_px - px, ref_py - py)
    if kind == "line":
        ox, oy = float(target["ox"]), float(target["oy"])
        dx, dy = float(target["dx"]), float(target["dy"])
        d_len = math.hypot(dx, dy)
        if d_len <= 1e-12:
            return ox, oy, math.hypot(ref_px - ox, ref_py - oy)
        ux, uy = dx / d_len, dy / d_len
        t = (ref_px - ox) * ux + (ref_py - oy) * uy
        px, py = ox + ux * t, oy + uy * t
        return px, py, math.hypot(ref_px - px, ref_py - py)
    if kind == "circle":
        cx, cy = float(target["cx"]), float(target["cy"])
        r = float(target["radiusPx"])
        vx, vy = ref_px - cx, ref_py - cy
        v_len = math.hypot(vx, vy)
        if v_len <= 1e-12:
            px, py = cx + r, cy
        else:
            px, py = cx + (vx / v_len) * r, cy + (vy / v_len) * r
        return px, py, math.hypot(ref_px - px, ref_py - py)
    pt = _point_from_target(target)
    if pt is None:
        return None
    return pt[0], pt[1], math.hypot(ref_px - pt[0], ref_py - pt[1])


def _world_to_canvas_px(
    wx: float,
    wy: float,
    viewport: dict[str, Any],
) -> tuple[float, float]:
    """作図座標 (wx, wy) を AiRectViewport 上のピクセル座標 (px, py) へ変換する。"""
    px = float(viewport["x"]) + float(viewport["width"]) * 0.5 + (wx - float(viewport["centerX"])) * float(viewport["scale"])
    py = float(viewport["y"]) + float(viewport["height"]) * 0.5 - (wy - float(viewport["centerY"])) * float(viewport["scale"])
    return px, py


def _in_viewport(px: float, py: float, viewport: dict[str, Any] | None, frame_size: float = 512.0) -> bool:
    """ピクセル座標 (px, py) が有効領域内に収まるか判定する。"""
    if isinstance(viewport, dict):
        vx = float(viewport["x"])
        vy = float(viewport["y"])
        vw = float(viewport["width"])
        vh = float(viewport["height"])
        return vx + 2.0 <= px <= vx + vw - 2.0 and vy + 2.0 <= py <= vy + vh - 2.0
    return 0.0 <= px <= frame_size and 0.0 <= py <= frame_size


def _sample_points_from_target(
    target: dict[str, Any],
    viewport: dict[str, Any] | None,
    frame_size: float = 512.0,
) -> list[tuple[float, float]]:
    """単一の AiClickTarget から、他図形との重なりを避けるための複数サンプルピクセル座標を返す。"""
    kind = str(target.get("kind", ""))
    pts: list[tuple[float, float]] = []

    def add(px: float, py: float) -> None:
        if kind == "button":
            if 0.0 <= px <= frame_size and 0.0 <= py <= frame_size:
                pts.append((px, py))
        elif _in_viewport(px, py, viewport, frame_size):
            pts.append((px, py))

    if kind == "button":
        add(
            float(target["x"]) + float(target["width"]) * 0.5,
            float(target["y"]) + float(target["height"]) * 0.5,
        )
    elif kind == "point":
        add(float(target["x"]), float(target["y"]))
    elif kind == "segment":
        x1, y1 = float(target["x1"]), float(target["y1"])
        x2, y2 = float(target["x2"]), float(target["y2"])
        for t in (0.50, 0.30, 0.70, 0.20, 0.80, 0.12, 0.88):
            add(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)
    elif kind == "ray":
        ox, oy = float(target["ox"]), float(target["oy"])
        dx, dy = float(target["dx"]), float(target["dy"])
        d_len = math.hypot(dx, dy)
        if d_len <= 1e-12:
            add(ox, oy)
        else:
            ux, uy = dx / d_len, dy / d_len
            max_len = float(target.get("lengthPx") or 120.0)
            for frac in (0.45, 0.25, 0.70, 0.85, 0.15):
                add(ox + ux * (max_len * frac), oy + uy * (max_len * frac))
    elif kind == "line":
        ox, oy = float(target["ox"]), float(target["oy"])
        dx, dy = float(target["dx"]), float(target["dy"])
        d_len = math.hypot(dx, dy)
        if d_len <= 1e-12:
            add(ox, oy)
        else:
            ux, uy = dx / d_len, dy / d_len
            # 交点（ox, oy 付近）や近傍角記号に吸われないよう、離れた位置を優先しつつ複数点を試す
            for offset in (65.0, -65.0, 105.0, -105.0, 40.0, -40.0, 140.0, -140.0, 0.0):
                add(ox + ux * offset, oy + uy * offset)
    elif kind == "circle":
        cx, cy = float(target["cx"]), float(target["cy"])
        r = float(target["radiusPx"])
        for deg in (0, 45, 90, 135, 180, 225, 270, 315):
            rad = math.radians(deg)
            add(cx + math.cos(rad) * r, cy - math.sin(rad) * r)
    elif kind == "angle_arc":
        cx, cy = float(target["cx"]), float(target["cy"])
        r = float(target["radiusPx"])
        start = float(target["startAngle"])
        end = float(target["endAngle"])
        span = _ccw_span(start, end)
        # findHitMatchableShape は r * 0.85 上の 0.25 / 0.50 / 0.75 で判定するため、それを最優先にする
        for r_scale in (0.85, 1.0, 0.70):
            rr = r * r_scale
            for frac in (0.50, 0.25, 0.75, 0.38, 0.62):
                ang = start + span * frac
                add(cx + math.cos(ang) * rr, cy - math.sin(ang) * rr)
    return pts


def build_safe_click_candidates(
    op_payload: dict[str, Any],
    targets: list[dict[str, Any]],
    tmap: dict[str, Any],
    viewport: dict[str, Any] | None,
    frame_size: float = 512.0,
) -> list[tuple[float, float]]:
    """
    computeAiTargetMapForOp の結果から、優先度順に試すべき安全な正規化クリック座標 (u, v) の候補列を返す。

    優先順位:
      1. button → 矩形中央
      2. Polygon ターゲット（kind=="point" かつ radiusPx>=19）＋元座標あり → 元座標（非重複領域）→ 重心 → 内分点
      3. point / angle_arc ターゲット → 厳密点座標 / 弧の r*0.85 中点・25%・75% 点
      4. segment / ray / line / circle ターゲット ＋ 元 JSON 座標あり → 射影点 → 図形上の複数サンプル点
      5. その他ターゲットの複数サンプル点 → フォールバック peakX, peakY
    """
    candidates: list[tuple[float, float]] = []

    def add_px(px: float, py: float) -> None:
        u = max(0.0, min(1.0, px / frame_size))
        v = max(0.0, min(1.0, py / frame_size))
        for eu, ev in candidates:
            if abs(eu - u) < 1e-4 and abs(ev - v) < 1e-4:
                return
        candidates.append((u, v))

    ref_px: tuple[float, float] | None = None
    if (
        op_payload.get("op") == "click"
        and isinstance(op_payload.get("x"), (int, float))
        and isinstance(op_payload.get("y"), (int, float))
        and isinstance(viewport, dict)
    ):
        ref_px = _world_to_canvas_px(float(op_payload["x"]), float(op_payload["y"]), viewport)

    # 1. button ターゲット（ツール・理由・疑似数式カード等）
    for target in targets:
        if str(target.get("kind", "")) == "button":
            for px, py in _sample_points_from_target(target, viewport, frame_size):
                add_px(px, py)

    # 2. Polygon（buildClickTargetsForShape では radiusPx=20 の point として返される）
    # 重なり合う多角形では重心より元 JSON のクリック位置が非重複領域にあるため最優先する
    is_polygon_target = (
        len(targets) == 1
        and str(targets[0].get("kind", "")) == "point"
        and float(targets[0].get("radiusPx") or 0.0) >= 19.5
    )
    if is_polygon_target:
        cx, cy = float(targets[0]["x"]), float(targets[0]["y"])
        if ref_px is not None and _in_viewport(ref_px[0], ref_px[1], viewport, frame_size):
            add_px(ref_px[0], ref_px[1])
            add_px((ref_px[0] + cx) * 0.5, (ref_px[1] + cy) * 0.5)
        if _in_viewport(cx, cy, viewport, frame_size):
            add_px(cx, cy)
        for dx, dy in ((18, 0), (-18, 0), (0, 18), (0, -18), (24, 24), (-24, 24), (24, -24), (-24, -24)):
            if _in_viewport(cx + dx, cy + dy, viewport, frame_size):
                add_px(cx + dx, cy + dy)

    # 3. point / angle_arc ターゲット
    if not is_polygon_target:
        for target in targets:
            kind = str(target.get("kind", ""))
            if kind in ("point", "angle_arc"):
                for px, py in _sample_points_from_target(target, viewport, frame_size):
                    add_px(px, py)

    # 4. 線・円系ターゲット
    #    - ray（AngleBuilder等）は元 JSON のクリック位置が交点からの正確な方向を持つため最優先する
    #    - segment（LengthSymbol等）は共線重なりを中点距離でタイブレークするため中点を優先しつつ射影点も試す
    if ref_px is not None and targets:
        if any(str(t.get("kind", "")) == "ray" for t in targets) and _in_viewport(ref_px[0], ref_px[1], viewport, frame_size):
            add_px(ref_px[0], ref_px[1])
        for target in targets:
            if str(target.get("kind", "")) == "segment":
                mid_x = (float(target["x1"]) + float(target["x2"])) * 0.5
                mid_y = (float(target["y1"]) + float(target["y2"])) * 0.5
                if _in_viewport(mid_x, mid_y, viewport, frame_size):
                    add_px(mid_x, mid_y)
        projected: list[tuple[float, float, float]] = []
        for target in targets:
            kind = str(target.get("kind", ""))
            if kind in ("segment", "ray", "line", "circle"):
                proj = _project_point_to_target(target, ref_px[0], ref_px[1])
                if proj is not None and _in_viewport(proj[0], proj[1], viewport, frame_size):
                    projected.append(proj)
        projected.sort(key=lambda item: item[2])
        for px, py, _dist in projected:
            add_px(px, py)

    # 5. 全ターゲットの複数サンプル点（線分上の別位置・角から離れた位置・直線の交点回避点）
    for target in targets:
        for px, py in _sample_points_from_target(target, viewport, frame_size):
            add_px(px, py)

    if ref_px is not None and _in_viewport(ref_px[0], ref_px[1], viewport, frame_size):
        add_px(ref_px[0], ref_px[1])

    add_px(float(tmap["peakX"]) * frame_size, float(tmap["peakY"]) * frame_size)
    return candidates


def select_safe_click_uv(
    op_payload: dict[str, Any],
    targets: list[dict[str, Any]],
    tmap: dict[str, Any],
    viewport: dict[str, Any] | None,
    frame_size: float = 512.0,
) -> tuple[float, float]:
    """最優先の安全な正規化クリック座標 (u, v) を 1 点返す。"""
    cands = build_safe_click_candidates(op_payload, targets, tmap, viewport, frame_size)
    return cands[0]


def build_trace_for_drawing(
    page: Any,
    json_path: Path,
    out_rel: Path,
    out_dir: Path,
    drawings_root: Path,
    theorem_json_cache: dict[str, Any],
    *,
    grid_size: int = 128,
    sigma_px: float = 10.0,
    verify_replay: bool = True,
) -> dict[str, Any]:
    """1 つの定理・演習 JSON を 1 クリック展開トレースへ変換し、trace.json を保存する。"""
    t0 = time.perf_counter()
    rel_posix = out_rel.as_posix()
    trace_dir = out_dir / out_rel.parent / json_path.stem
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

    def compute_peak_for_op(op_payload: dict[str, Any]) -> dict[str, Any]:
        return page.evaluate(
            """(args) => {
                const cap = window.__sakuzuAutomation.captureAiWorkspace();
                const res = window.__sakuzuAutomation.computeAiTargetMapForOp(args.op, args.opts);
                const layout = cap && cap.render && cap.render.layout ? cap.render.layout : null;
                const progress = cap && cap.render && cap.render.progress ? cap.render.progress : null;
                const selIds = progress && Array.isArray(progress.selectedShapes)
                    ? progress.selectedShapes.map(e => (e && e.shape ? String(e.shape.id) : "")).filter(Boolean)
                    : [];
                const st = window.__sakuzuAutomation.getStateSummary();
                return {
                    targets: res.targets,
                    targetMap: res.targetMap,
                    mode: res.mode,
                    mainViewport: layout ? layout.mainViewport : null,
                    theoremViewport: layout ? layout.theoremViewport : null,
                    selectedIds: selIds,
                    stateSummary: st,
                };
            }""",
            {
                "op": op_payload,
                "opts": {
                    "hintOptions": {"enabled": False},
                    "targetMapOptions": {
                        "frameSize": 512,
                        "gridSize": grid_size,
                        "sigmaPx": sigma_px,
                        "includePng": False,
                    },
                },
            },
        )

    def read_selected_and_state() -> tuple[list[str], dict[str, Any]]:
        info = page.evaluate(
            """() => {
                const cap = window.__sakuzuAutomation.captureAiWorkspace();
                const progress = cap && cap.render && cap.render.progress ? cap.render.progress : null;
                const selIds = progress && Array.isArray(progress.selectedShapes)
                    ? progress.selectedShapes.map(e => (e && e.shape ? String(e.shape.id) : "")).filter(Boolean)
                    : [];
                return {
                    selectedIds: selIds,
                    stateSummary: window.__sakuzuAutomation.getStateSummary(),
                };
            }"""
        )
        return list(info.get("selectedIds") or []), dict(info.get("stateSummary") or {})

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
        goal_eval_override: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        action_start = len(replay_actions)
        replay_actions.append({"kind": "click", "u": round(u, 5), "v": round(v, 5)})
        if extra_actions:
            replay_actions.extend(extra_actions)
        action_end = len(replay_actions)
        step_action_end_indices.append(action_end)

        g_eval = goal_eval_override if goal_eval_override is not None else (click_res.get("goalEvaluation") or {})
        entry = {
            "click_index": len(click_steps),
            "op_index": op_index,
            "op_kind": op_kind,
            "action_start": action_start,
            "action_end": action_end,
            "u": round(u, 5),
            "v": round(v, 5),
            "ok": bool(click_res.get("ok", False)),
            "action_kind": str(click_res.get("actionKind", "")),
            "mode_before": mode_before,
            "mode_after": mode_after_override if mode_after_override is not None else str(click_res.get("mode", "")),
            "theorem_applied": bool(click_res.get("theoremApplied", False)),
            "goal_satisfied_after": int(g_eval.get("satisfiedCount", 0)) if isinstance(g_eval, dict) else 0,
            "goal_total": int(g_eval.get("totalCount", 0)) if isinstance(g_eval, dict) else 0,
            "completed_after": bool(g_eval.get("completed", False)) if isinstance(g_eval, dict) else False,
        }
        click_steps.append(entry)
        return entry

    try:
        page.evaluate("() => window.__sakuzuAutomation.reset()")
        init_res = page.evaluate(
            "async (data) => await window.__sakuzuAutomation.initAiProofSession(data)",
            drawing_data,
        )
        theorem_start_index = int(init_res["theoremStartIndex"])
        goal_set = init_res["goalSet"]
        goal_eval_start = init_res["goalEvaluation"]
        prove_ops = all_ops[theorem_start_index:]

        if isinstance(goal_eval_start, dict) and goal_eval_start.get("completed"):
            status = "already_completed"
            warnings.append("仮定終了時点で既に主張が成立しているため Backplay 対象外です。")
        else:
            aug_match = re.search(r"__aug(\d+)$", json_path.stem)
            reverse_pairs = bool(aug_match and (int(aug_match.group(1)) % 2 == 1))
            aug_math_angle = float(drawing_data.get("augmentAngleDeg", 0.0))
            screen_angle_deg = (
                round((((-aug_math_angle) + 180.0) % 360.0) - 180.0, 2)
                if abs(aug_math_angle) > 1e-6
                else 0.0
            )

            submitted_obbs_by_file: dict[str, list[tuple[float, float]]] = {}

            for op_i, op in enumerate(prove_ops):
                abs_op_idx = theorem_start_index + op_i
                op_type = op.get("op")

                if op_type in ("tool", "enum", "click"):
                    res = compute_peak_for_op(op)
                    targets = res.get("targets") or []
                    if not targets:
                        warnings.append(f"no click targets at op {abs_op_idx} ({op_type})")
                        status = "incomplete"
                        break
                    tmap = res["targetMap"]
                    click_cands = build_safe_click_candidates(op, targets, tmap, res.get("mainViewport"))
                    expected_shape_id = str(op["shapeId"]) if (op_type == "click" and op.get("shapeId") is not None) else None
                    before_st = res.get("stateSummary") or {}

                    def is_click_accepted(c_res: dict[str, Any]) -> bool:
                        if not c_res.get("ok"):
                            return False
                        if expected_shape_id is None:
                            return True
                        after_sel, after_st = read_selected_and_state()
                        board_changed = (
                            int(after_st.get("shapeCount", 0)) != int(before_st.get("shapeCount", 0))
                            or int(after_st.get("relationCount", 0)) != int(before_st.get("relationCount", 0))
                            or int(after_st.get("statementCount", 0)) != int(before_st.get("statementCount", 0))
                        )
                        if board_changed:
                            return True
                        if expected_shape_id in after_sel:
                            return True
                        # 選択状態が増えずボードも変化なし（誤図形ヒットによる無効・リセット）は不一致とみなす
                        return False

                    u, v = click_cands[0]
                    click_res = page.evaluate(
                        "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                        {"u": u, "v": v},
                    )
                    if not is_click_accepted(click_res) and len(click_cands) > 1:
                        hydrated_prefix = hydrate_replay_actions(replay_actions, drawings_root, theorem_json_cache)
                        for alt_u, alt_v in click_cands[1:]:
                            page.evaluate(
                                "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                                hydrated_prefix,
                            )
                            alt_res = page.evaluate(
                                "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                                {"u": alt_u, "v": alt_v},
                            )
                            if is_click_accepted(alt_res):
                                u, v, click_res = alt_u, alt_v, alt_res
                                break
                        else:
                            # 全候補不一致時は最初の候補を復元して続行する
                            page.evaluate(
                                "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                                hydrated_prefix,
                            )
                            click_res = page.evaluate(
                                "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                                {"u": u, "v": v},
                            )
                    step_entry = append_click_step(
                        op_index=abs_op_idx,
                        op_kind=str(op_type),
                        u=u,
                        v=v,
                        mode_before=str(res.get("mode", "")),
                        click_res=click_res,
                    )
                    if not click_res.get("ok"):
                        warnings.append(
                            f"click failed at op {abs_op_idx} ({op_type}): {click_res.get('message')}"
                        )
                    if step_entry["completed_after"]:
                        break
                elif op_type == "theorem":
                    th_op = {"op": "theorem"}
                    th_res = compute_peak_for_op(th_op)
                    th_targets = th_res.get("targets") or []
                    if not th_targets:
                        warnings.append(f"no theorem icon target at op {abs_op_idx}")
                        status = "incomplete"
                        break
                    th_tmap = th_res["targetMap"]
                    th_vp = th_res.get("mainViewport")
                    th_u, th_v = select_safe_click_uv(th_op, th_targets, th_tmap, th_vp)

                    # 同一盤面での同定理複数適用が signaturesMatch で重複除外されないよう作図座標系 OBB を算出する
                    target_shape_ids: list[str] = []
                    for v_id in (op.get("pointMap") or {}).values():
                        target_shape_ids.append(str(v_id))
                    for v_id in (op.get("lineMap") or {}).values():
                        target_shape_ids.append(str(v_id))
                    for _a_id, b_id in op.get("anglePairs", []):
                        target_shape_ids.append(str(b_id))
                    for _a_id, b_id in op.get("lengthSymbolPairs", []):
                        target_shape_ids.append(str(b_id))
                    bbox = page.evaluate(
                        "(ids) => window.__sakuzuAutomation.computeWorkspaceBboxForShapeIds(ids)",
                        target_shape_ids,
                    )

                    th_click_res = page.evaluate(
                        "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                        {"u": th_u, "v": th_v},
                    )

                    th_file = str(op.get("theoremFile", ""))
                    if th_file not in theorem_json_cache:
                        th_path = drawings_root / th_file
                        theorem_json_cache[th_file] = (
                            json.loads(th_path.read_text(encoding="utf-8"))
                            if th_path.exists()
                            else None
                        )
                    th_json = theorem_json_cache[th_file]
                    slim_cand: dict[str, Any] = {
                        "theoremFile": th_file,
                        "score": 1.0,
                        "angleDeg": screen_angle_deg,
                        "flipH": False,
                        "flipV": False,
                    }
                    obb_cx = 0.0
                    obb_cy = 0.0
                    obb_w = 1.0
                    obb_h = 1.0
                    if isinstance(bbox, dict) and isinstance(th_vp, dict) and float(th_vp.get("scale", 0.0)) > 1e-6:
                        sc = float(th_vp["scale"])
                        px_c = float(bbox["cxNorm"]) * 512.0
                        py_c = float(bbox["cyNorm"]) * 512.0
                        obb_cx = float(th_vp["centerX"]) + (px_c - (float(th_vp["x"]) + float(th_vp["width"]) * 0.5)) / sc
                        obb_cy = float(th_vp["centerY"]) - (py_c - (float(th_vp["y"]) + float(th_vp["height"]) * 0.5)) / sc
                        obb_w = (float(bbox["wNorm"]) * 512.0) / sc
                        obb_h = (float(bbox["hNorm"]) * 512.0) / sc
                    prev_obbs = submitted_obbs_by_file.setdefault(th_file, [])
                    while any(math.hypot(obb_cx - pcx, obb_cy - pcy) < 0.85 for pcx, pcy in prev_obbs):
                        obb_cx += 1.0
                    prev_obbs.append((obb_cx, obb_cy))
                    slim_cand["obb"] = {
                        "cx": round(obb_cx, 4),
                        "cy": round(obb_cy, 4),
                        "w": round(max(0.2, obb_w), 4),
                        "h": round(max(0.2, obb_h), 4),
                        "angleDeg": screen_angle_deg,
                    }

                    ipc_cand = dict(slim_cand)
                    ipc_cand["theoremJson"] = th_json
                    sub_res = page.evaluate(
                        "async (cands) => await window.__sakuzuAutomation.submitTheoremCandidates(cands)",
                        [ipc_cand],
                    )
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

                    angle_pairs = [(str(a_id), str(b_id)) for a_id, b_id in op.get("anglePairs", [])]
                    length_pairs = [(str(a_id), str(b_id)) for a_id, b_id in op.get("lengthSymbolPairs", [])]
                    point_pairs = [(str(a_id), str(b_id)) for a_id, b_id in (op.get("pointMap") or {}).items()]
                    line_pairs = [(str(a_id), str(b_id)) for a_id, b_id in (op.get("lineMap") or {}).items()]
                    if reverse_pairs:
                        angle_pairs.reverse()
                        length_pairs.reverse()
                        point_pairs.reverse()
                        line_pairs.reverse()
                    pair_sequence: list[tuple[str, str]] = angle_pairs + length_pairs + point_pairs + line_pairs

                    applied_ok = False
                    completed_early = False
                    for id_a, id_b in pair_sequence:
                        src_op = {"op": "theorem_click_source", "shapeId": id_a}
                        src_res = compute_peak_for_op(src_op)
                        src_targets = src_res.get("targets") or []
                        if not src_targets:
                            continue
                        src_cands = build_safe_click_candidates(
                            src_op,
                            src_targets,
                            src_res["targetMap"],
                            src_res.get("theoremViewport"),
                        )

                        dst_op = {"op": "theorem_click_dest", "shapeId": id_b}
                        dst_res = compute_peak_for_op(dst_op)
                        dst_targets = dst_res.get("targets") or []
                        if not dst_targets:
                            continue
                        dst_cands = build_safe_click_candidates(
                            dst_op,
                            dst_targets,
                            dst_res["targetMap"],
                            dst_res.get("mainViewport"),
                        )

                        # theorem_select_source は上書き、theorem_match_none は自動ロールバックされるため
                        # 矛盾や miss を避けて受理される (src, dst) の組を副作用なく探索できる
                        matched_pair = False
                        chosen_src: tuple[float, float, dict[str, Any]] | None = None
                        chosen_dst: tuple[float, float, dict[str, Any]] | None = None
                        for su, sv in src_cands[:12]:
                            sc = page.evaluate(
                                "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                                {"u": su, "v": sv},
                            )
                            if not sc.get("ok") or sc.get("actionKind") != "theorem_select_source":
                                continue
                            for du, dv in dst_cands[:12]:
                                dc = page.evaluate(
                                    "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                                    {"u": du, "v": dv},
                                )
                                ak = str(dc.get("actionKind", ""))
                                if dc.get("ok") and ak in ("theorem_applied", "theorem_pair_added"):
                                    chosen_src = (su, sv, sc)
                                    chosen_dst = (du, dv, dc)
                                    matched_pair = True
                                    break
                                # dst が miss / match_none だった場合、次候補前に src を再選択しておく
                                if ak in ("theorem_match_none", "theorem_hypothesis_failed"):
                                    page.evaluate(
                                        "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                                        {"u": su, "v": sv},
                                    )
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
                            applied_ok = True
                            completed_early = True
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
                            applied_ok = True
                            completed_early = True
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
                    # 表示属性（線種変更など）は証明の論理・純粋クリック手順に影響しないためスキップする
                    continue
                else:
                    warnings.append(f"unsupported prove op for pure-click replay at op {abs_op_idx}: {op_type}")
                    status = "incomplete"
                    break

            goal_eval_final = page.evaluate(
                "(gs) => window.__sakuzuAutomation.evaluateTheoremGoals(gs)",
                goal_set,
            )
            final_completed = bool(isinstance(goal_eval_final, dict) and goal_eval_final.get("completed"))

            if not final_completed:
                status = "incomplete"
                warnings.append("展開トレース実行後に主張が成立しませんでした。")
            elif len(click_steps) == 0:
                status = "empty"
                warnings.append("展開クリック数が 0 です。")
            elif verify_replay:
                # 末尾 1 クリック前（L - 1）で未成立、かつ全 L クリック後に成立することを厳密検証する
                hydrated_full = hydrate_replay_actions(replay_actions, drawings_root, theorem_json_cache)
                if len(click_steps) == 1:
                    rep_before = page.evaluate(
                        "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                        [],
                    )
                else:
                    end_before_last = step_action_end_indices[-2]
                    rep_before = page.evaluate(
                        "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                        hydrated_full[:end_before_last],
                    )
                before_ge = rep_before.get("goalEvaluation") or {}
                verified_before_last = not bool(before_ge.get("completed", False))

                rep_full = page.evaluate(
                    "async (acts) => await window.__sakuzuAutomation.replayAiSessionActions(acts)",
                    hydrated_full,
                )
                full_ge = rep_full.get("goalEvaluation") or {}
                verified_full = bool(full_ge.get("completed", False))

                if verified_before_last and verified_full:
                    status = "ok"
                    valid = True
                else:
                    status = "verify_failed"
                    warnings.append(
                        f"リプレイ検証不一致: before_last_unsolved={verified_before_last}, full_solved={verified_full}"
                    )
            else:
                status = "ok"
                valid = True
    except Exception:
        status = "error"
        error_message = traceback.format_exc()

    elapsed = round(time.perf_counter() - t0, 3)
    payload = {
        "version": 1,
        "generated_at": iso_now(),
        "theorem_name": json_path.stem,
        "relative_path": rel_posix,
        "source_drawing_path": str(json_path),
        "status": status,
        "valid": valid,
        "theorem_start_index": theorem_start_index,
        "total_clicks": len(click_steps),
        "total_replay_actions": len(replay_actions),
        "verified_before_last": verified_before_last,
        "verified_full": verified_full,
        "elapsed_sec": elapsed,
        "goal_evaluation_start": goal_eval_start,
        "goal_evaluation_final": goal_eval_final,
        "warnings": warnings,
        "error": error_message,
        "step_action_end_indices": step_action_end_indices,
        "click_steps": click_steps,
        "replay_actions": replay_actions,
    }
    trace_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    return {
        "theorem_name": json_path.stem,
        "relative_path": rel_posix,
        "source_drawing_path": str(json_path),
        "trace_file": trace_path.relative_to(out_dir).as_posix(),
        "status": status,
        "valid": valid,
        "total_clicks": len(click_steps),
        "total_replay_actions": len(replay_actions),
        "verified_before_last": verified_before_last,
        "verified_full": verified_full,
        "warning_count": len(warnings),
        "first_warning": warnings[0] if warnings else None,
        "elapsed_sec": elapsed,
    }


def _run_trace_worker(payload: dict[str, Any]) -> list[tuple[int, dict[str, Any]]]:
    """並列トレース生成用ワーカープロセス。"""
    from playwright.sync_api import sync_playwright

    url = str(payload["url"])
    out_dir = Path(payload["out_dir"])
    drawings_root = Path(payload["drawings_root"])
    grid_size = int(payload["grid_size"])
    sigma_px = float(payload["sigma_px"])
    verify_replay = bool(payload["verify_replay"])
    worker_id = int(payload["worker_id"])
    entries: list[tuple[int, str, str]] = payload["entries"]

    theorem_json_cache: dict[str, Any] = {}
    results: list[tuple[int, dict[str, Any]]] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1280, "height": 840}, device_scale_factor=1)
        page = context.new_page()
        page.goto(url, wait_until="networkidle")
        page.wait_for_function("() => document.documentElement.dataset.sakuzuReady === 'true'")

        total_n = len(entries)
        for local_i, (orig_idx, jf_str, out_rel_str) in enumerate(entries, start=1):
            row = build_trace_for_drawing(
                page=page,
                json_path=Path(jf_str),
                out_rel=Path(out_rel_str),
                out_dir=out_dir,
                drawings_root=drawings_root,
                theorem_json_cache=theorem_json_cache,
                grid_size=grid_size,
                sigma_px=sigma_px,
                verify_replay=verify_replay,
            )
            mark = "OK" if row["valid"] else "NG"
            print(
                f"[W{worker_id}] [{local_i:02d}/{total_n:02d}] [{mark}] {row['relative_path']} "
                f"| clicks={row['total_clicks']:2d} status={row['status']} ({row['elapsed_sec']:.1f}s)",
                flush=True,
            )
            results.append((orig_idx, row))

        browser.close()

    return results


def main() -> None:
    """CLI 引数を解析して 1 クリック展開 Backplay トレースを一括生成・検証する。"""
    parser = argparse.ArgumentParser(
        description="Build and verify 1-click Backplay traces (AiSessionReplayAction[]) for sakuzu AlphaZero"
    )
    parser.add_argument(
        "--url",
        default="http://127.0.0.1:5173/plane/",
        help="作図アプリの URL（既定: http://127.0.0.1:5173/plane/）",
    )
    parser.add_argument(
        "--input",
        action="append",
        default=None,
        help="入力 JSON ファイルまたはディレクトリ（複数指定可。既定: public/drawings）",
    )
    parser.add_argument(
        "--drawings-root",
        default="public/drawings",
        help="theoremFile を解決する定理ルートディレクトリ（既定: public/drawings）",
    )
    parser.add_argument(
        "--output",
        default="backplay_traces",
        help="trace.json 群と traces_index.json の出力ディレクトリ（既定: backplay_traces）",
    )
    parser.add_argument(
        "--theorem",
        default=None,
        help="対象定理を絞り込む部分一致キーワード（任意）",
    )
    parser.add_argument(
        "--grid-size",
        type=int,
        default=128,
        help="ターゲットマップ計算用グリッド解像度（既定: 128）",
    )
    parser.add_argument(
        "--sigma-px",
        type=float,
        default=10.0,
        help="ターゲットマップ計算用ガウス標準偏差 px（既定: 10.0）",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=1,
        help="並列実行する Playwright ワーカープロセス数（既定: 1）",
    )
    parser.add_argument(
        "--skip-existing",
        action="store_true",
        help="既存の trace.json がある問題は再生成せず再利用し、未生成分のみ増分ビルドする",
    )
    parser.add_argument(
        "--skip-verify",
        action="store_true",
        help="展開後の L-1 未成立 / L 成立リプレイ再検証を省略する",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Playwright を起動せず対象ファイル一覧のみ確認する",
    )
    args = parser.parse_args()

    input_paths = [Path(p) for p in (args.input or ["public/drawings"])]
    entries = collect_input_entries(input_paths, args.theorem)
    if not entries:
        joined = ", ".join(str(p) for p in input_paths)
        raise SystemExit(f"対象の JSON ファイルが見つかりません: {joined}")

    if args.dry_run:
        print(f"[dry-run] Target drawings: {len(entries)} files -> {args.output}")
        for idx, (jf, _root, out_rel) in enumerate(entries[:25], start=1):
            print(f"  {idx:3d}. {out_rel.as_posix()} ({jf})")
        if len(entries) > 25:
            print(f"  ... (+{len(entries) - 25} more)")
        return

    out_dir = Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)
    drawings_root = Path(args.drawings_root)
    verify_replay = not bool(args.skip_verify)

    t0 = time.perf_counter()
    indexed_rows: list[tuple[int, dict[str, Any]]] = []
    pending_entries: list[tuple[int, Path, Path]] = []

    if args.skip_existing:
        existing_by_rel_nfc: dict[str, Path] = {}
        for tf in sorted(out_dir.rglob("trace.json")):
            rel_dir_nfc = unicodedata.normalize("NFC", tf.parent.relative_to(out_dir).as_posix())
            existing_by_rel_nfc[rel_dir_nfc] = tf

        reused_cnt = 0
        for idx, (jf, _root, out_rel) in enumerate(entries):
            rel_posix = out_rel.as_posix()
            trace_dir_path = out_dir / out_rel.parent / unicodedata.normalize("NFC", jf.stem)
            trace_path = trace_dir_path / "trace.json"
            existing_src: Path | None = trace_path if trace_path.exists() else None
            if existing_src is None:
                cand_key = unicodedata.normalize("NFC", (out_rel.parent / jf.stem).as_posix())
                existing_src = existing_by_rel_nfc.get(cand_key)
            if existing_src is None and len(out_rel.parts) >= 2 and out_rel.parts[0] == "drawings":
                legacy_key = unicodedata.normalize("NFC", (Path(*out_rel.parts[1:]).parent / jf.stem).as_posix())
                existing_src = existing_by_rel_nfc.get(legacy_key)

            if existing_src is not None and existing_src.exists():
                try:
                    t_data = json.loads(existing_src.read_text(encoding="utf-8"))
                    if existing_src.resolve() != trace_path.resolve():
                        trace_dir_path.mkdir(parents=True, exist_ok=True)
                        t_data["relative_path"] = rel_posix
                        t_data["source_drawing_path"] = str(jf)
                        trace_path.write_text(json.dumps(t_data, ensure_ascii=False, indent=2), encoding="utf-8")
                    warnings_list = t_data.get("warnings") or []
                    indexed_rows.append((
                        idx,
                        {
                            "theorem_name": jf.stem,
                            "relative_path": rel_posix,
                            "source_drawing_path": str(jf),
                            "trace_file": trace_path.relative_to(out_dir).as_posix(),
                            "status": str(t_data.get("status", "unknown")),
                            "valid": bool(t_data.get("valid", False)),
                            "total_clicks": int(t_data.get("total_clicks", 0)),
                            "total_replay_actions": int(t_data.get("total_replay_actions", 0)),
                            "verified_before_last": bool(t_data.get("verified_before_last", False)),
                            "verified_full": bool(t_data.get("verified_full", False)),
                            "warning_count": len(warnings_list),
                            "first_warning": warnings_list[0] if warnings_list else None,
                            "elapsed_sec": 0.0,
                        },
                    ))
                    reused_cnt += 1
                    continue
                except Exception:
                    pass
            pending_entries.append((idx, jf, out_rel))
        print(
            f"[build_backplay_traces] --skip-existing: reused {reused_cnt} / {len(entries)}, "
            f"building {len(pending_entries)} new traces...",
            flush=True,
        )
    else:
        pending_entries = [(idx, jf, out_rel) for idx, (jf, _root, out_rel) in enumerate(entries)]

    effective_workers = max(1, min(int(args.workers), max(1, len(pending_entries))))

    if pending_entries and effective_workers > 1:
        print(
            f"[build_backplay_traces] Building {len(pending_entries)} traces across {effective_workers} workers...",
            flush=True,
        )
        chunks: list[list[tuple[int, str, str]]] = [[] for _ in range(effective_workers)]
        for c_i, (orig_idx, jf, out_rel) in enumerate(pending_entries):
            chunks[c_i % effective_workers].append((orig_idx, str(jf), out_rel.as_posix()))

        payloads = [
            {
                "worker_id": w_id,
                "url": args.url,
                "out_dir": str(out_dir),
                "drawings_root": str(drawings_root),
                "grid_size": int(args.grid_size),
                "sigma_px": float(args.sigma_px),
                "verify_replay": verify_replay,
                "entries": chunk,
            }
            for w_id, chunk in enumerate(chunks)
            if chunk
        ]
        with ProcessPoolExecutor(max_workers=len(payloads)) as pool:
            futures = [pool.submit(_run_trace_worker, pl) for pl in payloads]
            for fut in as_completed(futures):
                indexed_rows.extend(fut.result())
    elif pending_entries:
        from playwright.sync_api import sync_playwright

        theorem_json_cache: dict[str, Any] = {}
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1280, "height": 840}, device_scale_factor=1)
            page = context.new_page()
            page.goto(args.url, wait_until="networkidle")
            page.wait_for_function("() => document.documentElement.dataset.sakuzuReady === 'true'")

            total_n = len(pending_entries)
            for local_idx, (orig_idx, jf, out_rel) in enumerate(pending_entries):
                row = build_trace_for_drawing(
                    page=page,
                    json_path=jf,
                    out_rel=out_rel,
                    out_dir=out_dir,
                    drawings_root=drawings_root,
                    theorem_json_cache=theorem_json_cache,
                    grid_size=int(args.grid_size),
                    sigma_px=float(args.sigma_px),
                    verify_replay=verify_replay,
                )
                mark = "OK" if row["valid"] else "NG"
                print(
                    f"[{local_idx + 1:02d}/{total_n:02d}] [{mark}] {row['relative_path']} "
                    f"| clicks={row['total_clicks']:2d} status={row['status']} ({row['elapsed_sec']:.1f}s)",
                    flush=True,
                )
                indexed_rows.append((orig_idx, row))

            browser.close()

    indexed_rows.sort(key=lambda pair: pair[0])
    rows = [r for _, r in indexed_rows]
    valid_cnt = sum(1 for r in rows if r["valid"])
    elapsed_total = round(time.perf_counter() - t0, 2)

    by_relative_path: dict[str, str] = {}
    by_stem: dict[str, str] = {}
    for r in rows:
        by_relative_path[r["relative_path"]] = r["trace_file"]
        stem = r["theorem_name"]
        if stem not in by_stem:
            by_stem[stem] = r["trace_file"]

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
    print(
        f"\nBackplay traces complete: valid {valid_cnt} / {len(rows)} "
        f"in {elapsed_total:.1f}s -> {index_path}",
        flush=True,
    )


if __name__ == "__main__":
    main()
