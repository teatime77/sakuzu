"""
作図集・定理集のJSONをPlaywright経由で作図アプリ上で1ステップずつ自動実行し、
木構造フォルダごとに定理JSON・各ステップのキャンバス画像（images/）・
実行結果レポート（result.json / result.md）・エラー解析用ファイル（error.json / error.md）
および全体サマリー（summary.json / summary.md）を保存するスクリプト。

使い方:
    1. 作図アプリのdevサーバーを起動する:
         npm run dev
    2. 本スクリプトを実行する:
         python tools/generate_dataset.py --input public/drawings --output dataset
    3. 特定の定理のみ実行する場合:
         python tools/generate_dataset.py --theorem 平行線の錯角は等しい
    4. ブラウザ画面を見ながら確認する場合（再生速度指定可）:
         python tools/generate_dataset.py --headed --speed 1.0
         python tools/generate_dataset.py --headed --speed 2.0 --theorem 平行線の錯角は等しい
"""

from __future__ import annotations

import argparse
import base64
from concurrent.futures import ProcessPoolExecutor, as_completed
from dataclasses import dataclass, field
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import time
import traceback
from typing import Any
import zlib

from playwright.sync_api import sync_playwright

BASE_STEP_DELAY_MS = 400.0
BASE_THEOREM_DELAY_MS = 1000.0

DEDUCTION_TOOLS = {
    "AngleEqualityBuilder",
    "LengthEqualityBuilder",
    "AreaEqualityBuilder",
    "TriangleCongruenceBuilder",
    "TriangleSimilarityBuilder",
    "ParallelDeductionBuilder",
    "PerpendicularDeductionBuilder",
    "TheoremApply",
}


@dataclass
class RunDiagnostics:
    """1つの定理実行中にブラウザから収集したログ・例外・通信エラーを保持する。"""

    current_step: int = -1
    console_logs: list[dict[str, Any]] = field(default_factory=list)
    page_errors: list[dict[str, Any]] = field(default_factory=list)
    failed_requests: list[dict[str, Any]] = field(default_factory=list)
    http_errors: list[dict[str, Any]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def reset(self) -> None:
        """次の定理実行に向けて収集バッファを初期化する。"""
        self.current_step = -1
        self.console_logs.clear()
        self.page_errors.clear()
        self.failed_requests.clear()
        self.http_errors.clear()
        self.warnings.clear()

    def has_browser_errors(self) -> bool:
        """ブラウザ側の致命的エラー（pageerror・console.error・通信失敗）があるか返す。"""
        has_console_error = any(item["type"] == "error" for item in self.console_logs)
        return bool(
            self.page_errors
            or has_console_error
            or self.failed_requests
            or self.http_errors
        )


def iso_now() -> str:
    """現在時刻をUTCのISO8601文字列で返す。"""
    return datetime.now(timezone.utc).isoformat()


def decode_data_url_png(data_url: str) -> bytes:
    """DataURL形式のPNG画像をバイト列へデコードする。"""
    prefix = "data:image/png;base64,"
    if not data_url.startswith(prefix):
        raise ValueError(f"Unexpected image data URL format: {data_url[:32]}")
    return base64.b64decode(data_url[len(prefix):])


def save_png_with_hash(data_url: str, output_path: Path) -> str:
    """DataURL形式のPNG画像をファイルへ保存し、SHA-256ハッシュを返す。"""
    raw = decode_data_url_png(data_url)
    output_path.write_bytes(raw)
    return hashlib.sha256(raw).hexdigest()


def save_target_map_f16z(values: list[float], output_path: Path) -> None:
    """距離場ターゲットマップ配列を IEEE 754 float16 + zlib 圧縮形式で保存する。"""
    packed = struct.pack(f"<{len(values)}e", *(float(v) for v in values))
    output_path.write_bytes(zlib.compress(packed, level=6))


def format_coord(value: float | None) -> str:
    """座標値をMarkdown表示用に整形する。"""
    if value is None:
        return "-"
    return f"{value:.1f}"


def build_result_markdown(meta: dict[str, Any]) -> str:
    """単一定理の実行結果レポート（result.md）を生成する。"""
    lines: list[str] = [
        f"# {meta['theorem_name']}",
        "",
        f"- **パス**: `{meta['relative_path']}`",
        f"- **ステータス**: `{meta['status']}`",
        f"- **総操作数（JSON）**: {meta['total_operations']}",
        f"- **実行ステップ数**: {len(meta['steps'])}",
        f"- **実行時間**: {meta['duration_sec']:.3f} 秒",
    ]
    state = meta.get("final_state")
    if isinstance(state, dict):
        lines.append(
            f"- **最終状態**: 図形 {state.get('shapeCount', 0)} 件 / "
            f"関係 {state.get('relationCount', 0)} 件 / "
            f"推論・証明要素 {state.get('statementCount', 0)} 件"
        )
    goal_check = meta.get("goal_check")
    if isinstance(goal_check, dict):
        kinds_str = ", ".join(goal_check.get("goal_kinds", [])) or "-"
        status_str = "成立" if goal_check.get("completed") else "未成立"
        start_sat = goal_check.get("start_satisfied")
        total_cnt = goal_check.get("total_count", 0)
        final_sat = goal_check.get("final_satisfied", 0)
        start_suffix = f" [仮定時点: {start_sat}/{total_cnt}]" if start_sat is not None else ""
        lines.append(
            f"- **主張成立チェック**: {status_str} ({final_sat}/{total_cnt}: {kinds_str}){start_suffix}"
        )
    if meta.get("error_file"):
        lines.append(f"- **エラー解析ファイル**: [{meta['error_file']}]({meta['error_file']})")
    lines.append("")

    warnings = meta.get("warnings", [])
    if warnings:
        lines.append("## 警告")
        lines.append("")
        for warn in warnings:
            lines.append(f"- {warn}")
        lines.append("")

    if meta.get("error_message"):
        lines.append("## エラー概要")
        lines.append("")
        lines.append("```text")
        lines.append(str(meta["error_message"]))
        lines.append("```")
        lines.append("")

    lines.append("## ステップ一覧")
    lines.append("")
    lines.append(
        "| Step | 画像 | 操作 | ツール | 座標 (px) | 対象ID / 理由 / 定理 | 図形数 | 関係数 | 画像変化 |"
    )
    lines.append("|---:|---|---|---|---:|---|---:|---:|---|")
    for step in meta["steps"]:
        img_rel = step["image"]
        coord = "-"
        if step["pixel_x"] is not None and step["pixel_y"] is not None:
            coord = f"({format_coord(step['pixel_x'])}, {format_coord(step['pixel_y'])})"
        detail_parts: list[str] = []
        if step.get("shape_id"):
            detail_parts.append(f"id={step['shape_id']}")
        if step.get("enum_value") is not None:
            detail_parts.append(f"enum={step['enum_value']}")
        if step.get("theorem_file"):
            detail_parts.append(f"theorem={step['theorem_file']}")
        detail = ", ".join(detail_parts) if detail_parts else "-"
        changed = "yes" if step.get("image_changed") else "no"
        lines.append(
            f"| {step['step']} | [{Path(img_rel).name}]({img_rel}) | `{step['op']}` | "
            f"`{step['tool_name']}` ({step['tool_index']}) | {coord} | {detail} | "
            f"{step['shapes_before']}→{step['shapes_after']} | "
            f"{step['relations_before']}→{step['relations_after']} | {changed} |"
        )

    if meta.get("final_image"):
        final_img = meta["final_image"]
        lines.append("")
        lines.append("## 最終状態")
        lines.append("")
        lines.append(f"![最終状態]({final_img})")
        lines.append("")

    return "\n".join(lines)


def build_error_markdown(error_report: dict[str, Any]) -> str:
    """エラー解析用レポート（error.md）を生成する。"""
    lines: list[str] = [
        f"# エラー解析レポート: {error_report['theorem_name']}",
        "",
        f"- **パス**: `{error_report['relative_path']}`",
        f"- **発生時刻**: `{error_report['timestamp']}`",
        f"- **失敗時のステップ番号**: {error_report['failed_step']}",
    ]
    if error_report.get("error_image"):
        lines.append(f"- **エラー時スナップショット**: [{error_report['error_image']}]({error_report['error_image']})")
    lines.append("")

    if error_report.get("python_exception"):
        lines.append("## Python / Playwright 例外")
        lines.append("")
        lines.append("```text")
        lines.append(error_report["python_exception"])
        lines.append("```")
        lines.append("")

    page_errors = error_report.get("page_errors", [])
    if page_errors:
        lines.append("## ブラウザ未処理例外（pageerror / スタックトレース）")
        lines.append("")
        for idx, err in enumerate(page_errors, start=1):
            lines.append(f"### PageError {idx} (step={err['step']}, time={err['timestamp']})")
            lines.append("```text")
            lines.append(err["message"])
            if err.get("stack"):
                lines.append(err["stack"])
            lines.append("```")
            lines.append("")

    failed_requests = error_report.get("failed_requests", [])
    http_errors = error_report.get("http_errors", [])
    if failed_requests or http_errors:
        lines.append("## 通信エラー")
        lines.append("")
        for req in failed_requests:
            lines.append(f"- [step={req['step']}] `{req['method']} {req['url']}` -> `{req['failure']}`")
        for res in http_errors:
            lines.append(f"- [step={res['step']}] HTTP {res['status']} `{res['url']}`")
        lines.append("")

    console_logs = error_report.get("console_logs", [])
    lines.append(f"## ブラウザコンソールログ（{len(console_logs)} 件）")
    lines.append("")
    if console_logs:
        lines.append("```text")
        for log in console_logs:
            loc = log.get("location", "")
            loc_suffix = f" ({loc})" if loc else ""
            lines.append(
                f"[{log['timestamp']}] [step={log['step']}] [{log['type'].upper()}] {log['text']}{loc_suffix}"
            )
        lines.append("```")
    else:
        lines.append("（コンソールログなし）")
    lines.append("")

    if error_report.get("state_summary"):
        lines.append("## エラー発生時のキャンバス状態")
        lines.append("")
        lines.append("```json")
        lines.append(json.dumps(error_report["state_summary"], ensure_ascii=False, indent=2))
        lines.append("```")
        lines.append("")

    return "\n".join(lines)


def build_summary_markdown(summary: dict[str, Any]) -> str:
    """全定理の実行サマリー（summary.md）を生成する。"""
    counts = summary["counts"]
    lines: list[str] = [
        "# 定理自動実行サマリー",
        "",
        f"- **実行日時**: `{summary['generated_at']}`",
        f"- **対象件数**: {counts['total']} 件（成功: {counts['ok']} / 警告: {counts['warning']} / エラー: {counts['error']}）",
        f"- **総所要時間**: {summary['total_duration_sec']:.3f} 秒",
        "",
        "| 定理 | ステータス | 主張成立 | ステップ数 | 警告 | エラー | レポート |",
        "|---|---|---|---:|---:|---:|---|",
    ]
    for item in summary["theorems"]:
        report_link = f"[result.md]({item['result_md']})"
        if item.get("error_md"):
            report_link += f" / [error.md]({item['error_md']})"
        gc = item.get("goal_check")
        if isinstance(gc, dict):
            gc_str = f"{'OK' if gc.get('completed') else 'NG'} ({gc.get('final_satisfied', 0)}/{gc.get('total_count', 0)})"
        else:
            gc_str = "-"
        lines.append(
            f"| `{item['relative_path']}` | `{item['status']}` | {gc_str} | {item['step_count']} | "
            f"{item['warning_count']} | {item['error_count']} | {report_link} |"
        )
    lines.append("")
    return "\n".join(lines)


def attach_listeners(page: Any, diag: RunDiagnostics) -> None:
    """PlaywrightのPageへコンソールログ・例外・通信失敗リスナーを登録する。"""

    def on_console(msg: Any) -> None:
        loc = msg.location or {}
        loc_str = ""
        if loc.get("url"):
            loc_str = f"{loc['url']}:{loc.get('lineNumber', '')}"
        text = msg.text
        entry = {
            "timestamp": iso_now(),
            "step": diag.current_step,
            "type": msg.type,
            "text": text,
            "location": loc_str,
        }
        diag.console_logs.append(entry)
        if msg.type == "warning":
            diag.warnings.append(f"console.warn (step={diag.current_step}): {text}")
        if "can not deduce" in text.lower() or "cannot deduce" in text.lower():
            diag.warnings.append(f"推論失敗ログ (step={diag.current_step}): {text}")

    def on_pageerror(exc: Any) -> None:
        stack = getattr(exc, "stack", None) or ""
        diag.page_errors.append({
            "timestamp": iso_now(),
            "step": diag.current_step,
            "message": str(exc),
            "stack": str(stack),
        })

    def on_requestfailed(req: Any) -> None:
        diag.failed_requests.append({
            "timestamp": iso_now(),
            "step": diag.current_step,
            "method": req.method,
            "url": req.url,
            "failure": req.failure,
        })

    def on_response(res: Any) -> None:
        if res.status >= 400:
            diag.http_errors.append({
                "timestamp": iso_now(),
                "step": diag.current_step,
                "status": res.status,
                "url": res.url,
            })

    page.on("console", on_console)
    page.on("pageerror", on_pageerror)
    page.on("requestfailed", on_requestfailed)
    page.on("response", on_response)


def capture_canvas_with_viewport(
    page: Any,
    ai_view: bool,
    ai_size: int,
    show_labels: bool,
) -> tuple[str, dict[str, Any] | None]:
    """通常キャンバスまたはAI向け正方形キャンバスのPNG DataURLとビューポート情報を取得する。"""
    if ai_view:
        res = page.evaluate(
            "(opts) => window.__sakuzuAutomation.captureAiCanvasWithViewport(opts)",
            {"size": ai_size, "showLabels": show_labels},
        )
        return str(res["dataUrl"]), res.get("viewport")
    return page.evaluate("() => window.__sakuzuAutomation.captureCanvasPngBase64()"), None


def process_drawing(
    page: Any,
    json_path: Path,
    input_root: Path,
    out_dir: Path,
    diag: RunDiagnostics,
    step_delay_ms: float = 0.0,
    ai_view: bool = False,
    ai_size: int = 672,
    ai_labels: bool = False,
    rel_path_override: Path | None = None,
) -> dict[str, Any]:
    """1つの定理JSONをステップ実行し、画像群・実行結果・エラー解析ファイルを保存する。"""
    diag.reset()
    start_time = time.perf_counter()

    rel_path = rel_path_override if rel_path_override is not None else json_path.relative_to(input_root)
    rel_posix = rel_path.as_posix()
    theorem_dir = out_dir / rel_path.parent / json_path.stem
    images_dir = theorem_dir / "images"
    images_dir.mkdir(parents=True, exist_ok=True)

    # 元の定理JSONを定理フォルダ直下へ配置する。
    shutil.copy2(json_path, theorem_dir / "drawing.json")

    drawing_data = json.loads(json_path.read_text(encoding="utf-8"))
    theorem_start_index: int | None = (
        int(drawing_data["theoremStartIndex"])
        if isinstance(drawing_data.get("theoremStartIndex"), int)
        else None
    )
    steps: list[dict[str, Any]] = []
    total_operations = 0
    canvas_info: dict[str, Any] = {}
    final_image_rel: str | None = None
    final_state: dict[str, Any] | None = None
    goal_check: dict[str, Any] | None = None
    python_exception: str | None = None
    error_image_rel: str | None = None

    try:
        goal_set = page.evaluate(
            "async (data) => await window.__sakuzuAutomation.extractTheoremGoalsFromJson(data)",
            drawing_data,
        )
        load_info = page.evaluate(
            "async (data) => await window.__sakuzuAutomation.loadDrawing(data)",
            drawing_data,
        )
        total_operations = int(load_info["totalSteps"])
        canvas_info = page.evaluate("() => window.__sakuzuAutomation.getCanvasInfo()")

        step_idx = 0
        prev_hash: str | None = None
        goal_eval_start: dict[str, Any] | None = None

        while True:
            diag.current_step = step_idx
            if theorem_start_index is not None and step_idx == theorem_start_index and goal_eval_start is None:
                goal_eval_start = page.evaluate(
                    "(gs) => window.__sakuzuAutomation.evaluateTheoremGoals(gs)",
                    goal_set,
                )
            image_rel = f"images/step_{step_idx:04d}.png"
            data_url, ai_viewport = capture_canvas_with_viewport(page, ai_view, ai_size, ai_labels)
            img_hash = save_png_with_hash(data_url, theorem_dir / image_rel)
            image_changed = prev_hash is None or img_hash != prev_hash
            prev_hash = img_hash

            result = page.evaluate("async () => await window.__sakuzuAutomation.stepNext()")
            if result["op"] == "done":
                final_image_rel = image_rel
                break

            # 推論系ツール完了時や定理適用時に図形も関係も増えなかった場合は警告を記録する。
            if (
                (result["op"] == "finish" and result["toolName"] in DEDUCTION_TOOLS)
                or result["op"] == "theorem"
            ):
                if (
                    result["shapesAfter"] == result["shapesBefore"]
                    and result["relationsAfter"] == result["relationsBefore"]
                ):
                    diag.warnings.append(
                        f"step {step_idx} ({result['op']} / {result['toolName']}): "
                        "実行後に図形数・関係数のいずれも増加しませんでした。"
                    )

            ai_norm_x: float | None = None
            ai_norm_y: float | None = None
            raw_ops = drawing_data.get("operations", [])
            if (
                ai_viewport is not None
                and result["op"] == "click"
                and step_idx < len(raw_ops)
                and "x" in raw_ops[step_idx]
                and "y" in raw_ops[step_idx]
            ):
                span = float(ai_viewport["span"])
                if span > 0:
                    ai_norm_x = (float(raw_ops[step_idx]["x"]) - float(ai_viewport["minX"])) / span
                    ai_norm_y = 1.0 - (float(raw_ops[step_idx]["y"]) - float(ai_viewport["minY"])) / span

            steps.append({
                "step": step_idx,
                "image": image_rel,
                "image_sha256": img_hash,
                "image_changed": image_changed,
                "op": result["op"],
                "tool_index": result["toolIndex"],
                "tool_name": result["toolName"],
                "pixel_x": result["pixelX"],
                "pixel_y": result["pixelY"],
                "norm_x": result["normX"],
                "norm_y": result["normY"],
                "ai_viewport": ai_viewport,
                "ai_norm_x": ai_norm_x,
                "ai_norm_y": ai_norm_y,
                "shape_id": result["shapeId"],
                "enum_value": result["enumValue"],
                "theorem_file": result.get("theoremFile"),
                "theorem_bbox": result.get("theoremBbox"),
                "shapes_before": result["shapesBefore"],
                "shapes_after": result["shapesAfter"],
                "relations_before": result["relationsBefore"],
                "relations_after": result["relationsAfter"],
            })
            step_idx += 1

            if result["done"]:
                final_image_rel = f"images/step_{step_idx:04d}.png"
                final_url, _ = capture_canvas_with_viewport(page, ai_view, ai_size, ai_labels)
                save_png_with_hash(final_url, theorem_dir / final_image_rel)
                break

            if step_delay_ms > 0:
                page.wait_for_timeout(step_delay_ms)

        final_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        goal_eval_final = page.evaluate(
            "(gs) => window.__sakuzuAutomation.evaluateTheoremGoals(gs)",
            goal_set,
        )
        goal_kinds = sorted({str(g.get("kind", "")) for g in goal_set.get("goals", []) if g.get("kind")})
        goal_check = {
            "completed": bool(goal_eval_final.get("completed", False)),
            "total_count": int(goal_eval_final.get("totalCount", 0)),
            "start_satisfied": (
                int(goal_eval_start.get("satisfiedCount", 0))
                if isinstance(goal_eval_start, dict)
                else None
            ),
            "final_satisfied": int(goal_eval_final.get("satisfiedCount", 0)),
            "goal_kinds": goal_kinds,
            "conclusion_shape_ids": list(goal_set.get("conclusionShapeIds", [])),
        }
        if goal_check["total_count"] == 0:
            diag.warnings.append("主張成立チェック: 証明目標（theoremConclusionShapeIdsに対応する関係）が抽出できませんでした。")
        elif isinstance(goal_eval_start, dict) and bool(goal_eval_start.get("completed", False)):
            diag.warnings.append("主張成立チェック: 仮定時点（theoremStartIndex）で既にすべての主張が成立しています。")
        elif not goal_check["completed"]:
            diag.warnings.append(
                f"主張成立チェック: 最終状態で主張が未成立です "
                f"({goal_check['final_satisfied']}/{goal_check['total_count']})。"
            )
    except Exception:
        python_exception = traceback.format_exc()
        try:
            err_img_name = f"images/error_step_{max(0, diag.current_step):04d}.png"
            err_url = page.evaluate("() => window.__sakuzuAutomation.captureCanvasPngBase64()")
            save_png_with_hash(err_url, theorem_dir / err_img_name)
            error_image_rel = err_img_name
        except Exception:
            error_image_rel = None
        try:
            final_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        except Exception:
            final_state = None

    duration_sec = time.perf_counter() - start_time
    has_error = python_exception is not None or diag.has_browser_errors()
    if has_error:
        status = "error"
    elif diag.warnings:
        status = "warning"
    else:
        status = "ok"

    error_md_name: str | None = None
    if has_error:
        if error_image_rel is None:
            try:
                err_img_name = f"images/error_step_{max(0, diag.current_step):04d}.png"
                err_url = page.evaluate("() => window.__sakuzuAutomation.captureCanvasPngBase64()")
                save_png_with_hash(err_url, theorem_dir / err_img_name)
                error_image_rel = err_img_name
            except Exception:
                error_image_rel = None

        error_report = {
            "theorem_name": json_path.stem,
            "relative_path": rel_posix,
            "timestamp": iso_now(),
            "failed_step": diag.current_step,
            "error_image": error_image_rel,
            "python_exception": python_exception,
            "page_errors": diag.page_errors,
            "failed_requests": diag.failed_requests,
            "http_errors": diag.http_errors,
            "console_logs": diag.console_logs,
            "state_summary": final_state,
        }
        (theorem_dir / "error.json").write_text(
            json.dumps(error_report, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        (theorem_dir / "error.md").write_text(
            build_error_markdown(error_report),
            encoding="utf-8",
        )
        error_md_name = "error.md"
    else:
        # 以前の実行で残ったエラーファイルがあれば削除する。
        for stale in ("error.json", "error.md"):
            stale_path = theorem_dir / stale
            if stale_path.exists():
                stale_path.unlink()

    error_message: str | None = None
    if python_exception:
        error_message = python_exception.strip().splitlines()[-1]
    elif diag.page_errors:
        error_message = diag.page_errors[0]["message"]
    elif diag.http_errors:
        first_http = diag.http_errors[0]
        error_message = f"HTTP {first_http['status']} {first_http['url']}"
    elif diag.failed_requests:
        first_req = diag.failed_requests[0]
        error_message = f"Request failed: {first_req['url']} ({first_req['failure']})"
    else:
        console_errs = [c for c in diag.console_logs if c["type"] == "error"]
        if console_errs:
            error_message = console_errs[0]["text"]

    meta = {
        "theorem_name": json_path.stem,
        "relative_path": rel_posix,
        "source": str(json_path),
        "status": status,
        "duration_sec": duration_sec,
        "total_operations": total_operations,
        "canvas": canvas_info,
        "final_image": final_image_rel,
        "final_state": final_state,
        "goal_check": goal_check,
        "warnings": list(diag.warnings),
        "error_message": error_message,
        "error_file": error_md_name,
        "console_log_count": len(diag.console_logs),
        "page_error_count": len(diag.page_errors),
        "steps": steps,
    }
    (theorem_dir / "result.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (theorem_dir / "result.md").write_text(
        build_result_markdown(meta),
        encoding="utf-8",
    )
    return {
        "meta": meta,
        "theorem_dir": theorem_dir,
    }


def process_drawing_ai_workspace(
    page: Any,
    json_path: Path,
    input_root: Path,
    out_dir: Path,
    diag: RunDiagnostics,
    grid_size: int = 128,
    sigma_px: float = 10.0,
    drawings_root: Path = Path("public/drawings"),
    rel_path_override: Path | None = None,
) -> dict[str, Any]:
    """
    Phase 3 Pure Click 学習用に、512x512統合画面（curr/goal）・128x128距離場ターゲットマップ・
    ヒントメタ情報（targets）を証明フェーズ（prove）の全クリックステップについて生成する。
    """
    diag.reset()
    start_time = time.perf_counter()

    rel_path = rel_path_override if rel_path_override is not None else json_path.relative_to(input_root)
    rel_posix = rel_path.as_posix()
    theorem_dir = out_dir / rel_path.parent / json_path.stem
    images_dir = theorem_dir / "images"
    maps_dir = theorem_dir / "target_maps"
    images_dir.mkdir(parents=True, exist_ok=True)
    maps_dir.mkdir(parents=True, exist_ok=True)

    shutil.copy2(json_path, theorem_dir / "drawing.json")
    drawing_data = json.loads(json_path.read_text(encoding="utf-8"))
    all_ops: list[dict[str, Any]] = drawing_data.get("operations", [])
    samples: list[dict[str, Any]] = []
    theorem_detections: list[dict[str, Any]] = []
    goal_cache: dict[str, str] = {}
    goal_check: dict[str, Any] | None = None
    final_state: dict[str, Any] | None = None
    python_exception: str | None = None
    error_image_rel: str | None = None

    sample_idx = 0

    def record_sample(op_payload: dict[str, Any], op_kind: str) -> dict[str, Any]:
        nonlocal sample_idx
        res = page.evaluate(
            "(args) => window.__sakuzuAutomation.computeAiTargetMapForOp(args.op, args.opts)",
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
        curr_rel = f"images/curr_{sample_idx:04d}.png"
        save_png_with_hash(res["currDataUrl"], theorem_dir / curr_rel)

        goal_raw = decode_data_url_png(res["goalDataUrl"])
        goal_hash = hashlib.sha256(goal_raw).hexdigest()
        if goal_hash in goal_cache:
            goal_rel = goal_cache[goal_hash]
        else:
            goal_rel = f"images/goal_{len(goal_cache):04d}.png"
            (theorem_dir / goal_rel).write_bytes(goal_raw)
            goal_cache[goal_hash] = goal_rel

        tmap = res["targetMap"]
        map_rel = f"target_maps/step_{sample_idx:04d}.f16z"
        save_target_map_f16z(tmap["values"], theorem_dir / map_rel)

        entry = {
            "step": sample_idx,
            "op_kind": op_kind,
            "mode": res["mode"],
            "curr_image": curr_rel,
            "goal_image": goal_rel,
            "target_map": map_rel,
            "targets": res["targets"],
            "peak_x": float(tmap["peakX"]),
            "peak_y": float(tmap["peakY"]),
        }
        samples.append(entry)
        sample_idx += 1
        return entry

    try:
        init_res = page.evaluate(
            "async (data) => await window.__sakuzuAutomation.initAiProofSession(data)",
            drawing_data,
        )
        start_idx = int(init_res["theoremStartIndex"])
        goal_set = init_res["goalSet"]
        goal_eval_start = init_res["goalEvaluation"]
        prove_ops = all_ops[start_idx:]

        # 拡張バリアント（__aug01, __aug03, ...）では対応付け順序を逆順にして、上→下・下→上の両順を学習させる
        aug_match = re.search(r"__aug(\d+)$", json_path.stem)
        reverse_pairs = bool(aug_match and (int(aug_match.group(1)) % 2 == 1))
        # augment_drawings.py の数学座標系反時計回り回転角を、画面座標系時計回り正の angleDeg へ変換する
        aug_math_angle = float(drawing_data.get("augmentAngleDeg", 0.0))
        screen_angle_deg = round((((-aug_math_angle) + 180.0) % 360.0) - 180.0, 2) if abs(aug_math_angle) > 1e-6 else 0.0

        for op_i, op in enumerate(prove_ops):
            diag.current_step = start_idx + op_i
            op_type = op.get("op")

            if op_type == "tool":
                entry = record_sample(op, "tool")
                click_res = page.evaluate(
                    "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                    {"u": entry["peak_x"], "v": entry["peak_y"]},
                )
                if not click_res.get("ok"):
                    diag.warnings.append(f"tool click failed at op {start_idx + op_i}: {click_res.get('message')}")
            elif op_type == "enum":
                entry = record_sample(op, "enum")
                click_res = page.evaluate(
                    "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                    {"u": entry["peak_x"], "v": entry["peak_y"]},
                )
                if not click_res.get("ok"):
                    diag.warnings.append(f"enum click failed at op {start_idx + op_i}: {click_res.get('message')}")
            elif op_type == "click":
                record_sample(op, "click")
                exec_res = page.evaluate(
                    "async (o) => await window.__sakuzuAutomation.executeOperation(o)",
                    op,
                )
                if not exec_res.get("ok"):
                    diag.warnings.append(f"canvas op failed at op {start_idx + op_i}: {exec_res.get('error')}")
            elif op_type == "theorem":
                # 1. 定理適用アイコンのクリックサンプルを記録
                th_icon_entry = record_sample({"op": "theorem"}, "theorem_icon")
                th_file = str(op.get("theoremFile", ""))
                # 物体検出用の実データOBBサンプルも記録する
                target_shape_ids: list[str] = []
                for v_id in (op.get("pointMap") or {}).values():
                    target_shape_ids.append(str(v_id))
                for _a_id, b_id in op.get("anglePairs", []):
                    target_shape_ids.append(str(b_id))
                for _a_id, b_id in op.get("lengthSymbolPairs", []):
                    target_shape_ids.append(str(b_id))
                bbox = page.evaluate(
                    "(ids) => window.__sakuzuAutomation.computeWorkspaceBboxForShapeIds(ids)",
                    target_shape_ids,
                )
                if isinstance(bbox, dict) and th_file:
                    theorem_detections.append({
                        "step": th_icon_entry["step"],
                        "curr_image": th_icon_entry["curr_image"],
                        "goal_image": th_icon_entry["goal_image"],
                        "theorem_file": th_file,
                        "cx_norm": float(bbox["cxNorm"]),
                        "cy_norm": float(bbox["cyNorm"]),
                        "w_norm": float(bbox["wNorm"]),
                        "h_norm": float(bbox["hNorm"]),
                        "angle_deg": screen_angle_deg,
                        "flip_h": False,
                        "flip_v": False,
                    })
                th_path = drawings_root / th_file
                th_json = json.loads(th_path.read_text(encoding="utf-8")) if th_path.exists() else None
                sub_res = page.evaluate(
                    "async (cands) => await window.__sakuzuAutomation.submitTheoremCandidates(cands)",
                    [{
                        "theoremFile": th_file,
                        "theoremJson": th_json,
                        "score": 1.0,
                        "angleDeg": screen_angle_deg,
                        "flipH": False,
                        "flipV": False,
                    }],
                )
                applied_ok = False
                if sub_res.get("accepted"):
                    angle_pairs = [(str(a_id), str(b_id)) for a_id, b_id in op.get("anglePairs", [])]
                    length_pairs = [(str(a_id), str(b_id)) for a_id, b_id in op.get("lengthSymbolPairs", [])]
                    point_pairs = [(str(a_id), str(b_id)) for a_id, b_id in (op.get("pointMap") or {}).items()]
                    if reverse_pairs:
                        angle_pairs.reverse()
                        length_pairs.reverse()
                        point_pairs.reverse()
                    pair_sequence: list[tuple[str, str]] = angle_pairs + length_pairs + point_pairs

                    for id_a, id_b in pair_sequence:
                        src_entry = record_sample({"op": "theorem_click_source", "shapeId": id_a}, "theorem_click_source")
                        if not src_entry["targets"]:
                            samples.pop()
                            sample_idx -= 1
                            continue
                        src_click = page.evaluate(
                            "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                            {"u": src_entry["peak_x"], "v": src_entry["peak_y"]},
                        )
                        if not src_click.get("ok"):
                            continue

                        dst_entry = record_sample({"op": "theorem_click_dest", "shapeId": id_b}, "theorem_click_dest")
                        if not dst_entry["targets"]:
                            samples.pop()
                            sample_idx -= 1
                            continue
                        dst_click = page.evaluate(
                            "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                            {"u": dst_entry["peak_x"], "v": dst_entry["peak_y"]},
                        )
                        if dst_click.get("theoremApplied"):
                            applied_ok = True
                            break

                if not applied_ok:
                    # クリック展開で自動適用に届かなかった場合はキャンセルして元操作でフォールバック継続
                    cancel_entry = record_sample({"op": "cancel"}, "cancel")
                    if cancel_entry["targets"]:
                        page.evaluate(
                            "async (pt) => await window.__sakuzuAutomation.executeAiClick(pt.u, pt.v)",
                            {"u": cancel_entry["peak_x"], "v": cancel_entry["peak_y"]},
                        )
                    diag.warnings.append(f"theorem click expansion fallback at op {start_idx + op_i} ({th_file})")
                    page.evaluate("async (o) => await window.__sakuzuAutomation.executeOperation(o)", op)
            else:
                page.evaluate("async (o) => await window.__sakuzuAutomation.executeOperation(o)", op)

        final_state = page.evaluate("() => window.__sakuzuAutomation.getStateSummary()")
        goal_eval_final = page.evaluate(
            "(gs) => window.__sakuzuAutomation.evaluateTheoremGoals(gs)",
            goal_set,
        )
        goal_kinds = sorted({str(g.get("kind", "")) for g in goal_set.get("goals", []) if g.get("kind")})
        goal_check = {
            "completed": bool(goal_eval_final.get("completed", False)),
            "total_count": int(goal_eval_final.get("totalCount", 0)),
            "start_satisfied": int(goal_eval_start.get("satisfiedCount", 0)),
            "final_satisfied": int(goal_eval_final.get("satisfiedCount", 0)),
            "goal_kinds": goal_kinds,
            "conclusion_shape_ids": list(goal_set.get("conclusionShapeIds", [])),
        }
        if not goal_check["completed"]:
            diag.warnings.append(
                f"主張成立チェック: 最終状態で主張が未成立です "
                f"({goal_check['final_satisfied']}/{goal_check['total_count']})。"
            )
    except Exception:
        python_exception = traceback.format_exc()
        try:
            err_img_name = f"images/error_step_{max(0, diag.current_step):04d}.png"
            err_url = page.evaluate("() => window.__sakuzuAutomation.captureCanvasPngBase64()")
            save_png_with_hash(err_url, theorem_dir / err_img_name)
            error_image_rel = err_img_name
        except Exception:
            error_image_rel = None

    duration_sec = time.perf_counter() - start_time
    has_error = python_exception is not None or diag.has_browser_errors()
    status = "error" if has_error else ("warning" if diag.warnings else "ok")

    workspace_payload = {
        "theorem_name": json_path.stem,
        "relative_path": rel_posix,
        "status": status,
        "frame_size": 512,
        "grid_size": grid_size,
        "sigma_px": sigma_px,
        "goal_check": goal_check,
        "samples": samples,
    }
    (theorem_dir / "workspace_samples.json").write_text(
        json.dumps(workspace_payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    if theorem_detections:
        (theorem_dir / "theorem_detections.json").write_text(
            json.dumps(
                {
                    "theorem_name": json_path.stem,
                    "relative_path": rel_posix,
                    "frame_size": 512,
                    "detections": theorem_detections,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )

    meta = {
        "theorem_name": json_path.stem,
        "relative_path": rel_posix,
        "source": str(json_path),
        "status": status,
        "duration_sec": duration_sec,
        "total_operations": len(all_ops),
        "canvas": {"width": 512, "height": 512},
        "final_image": samples[-1]["curr_image"] if samples else None,
        "final_state": final_state,
        "goal_check": goal_check,
        "warnings": list(diag.warnings),
        "error_message": python_exception.strip().splitlines()[-1] if python_exception else None,
        "error_file": "error.md" if has_error else None,
        "console_log_count": len(diag.console_logs),
        "page_error_count": len(diag.page_errors),
        "workspace_sample_count": len(samples),
        "steps": [],
    }
    (theorem_dir / "result.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    if has_error:
        error_report = {
            "theorem_name": json_path.stem,
            "relative_path": rel_posix,
            "timestamp": iso_now(),
            "failed_step": diag.current_step,
            "error_image": error_image_rel,
            "python_exception": python_exception,
            "page_errors": diag.page_errors,
            "failed_requests": diag.failed_requests,
            "http_errors": diag.http_errors,
            "console_logs": diag.console_logs,
            "state_summary": final_state,
        }
        (theorem_dir / "error.json").write_text(
            json.dumps(error_report, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        (theorem_dir / "error.md").write_text(
            build_error_markdown(error_report),
            encoding="utf-8",
        )
    return {
        "meta": meta,
        "theorem_dir": theorem_dir,
    }


def collect_json_entries(
    input_paths: list[Path],
    theorem_filter: str | None,
) -> list[tuple[Path, Path, Path]]:
    """
    1つ以上の入力パスから (元JSONファイル, 入力ルート, 出力用相対パス) の一覧を収集する。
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
            rel = jf.relative_to(input_root)
            out_rel = (Path(ns) / rel) if use_namespace else rel
            if keyword:
                if (
                    keyword not in out_rel.as_posix()
                    and keyword not in rel.as_posix()
                    and keyword not in jf.stem
                ):
                    continue
            entries.append((jf, input_root, out_rel))

    return entries


def main() -> None:
    """CLI引数を解析し、指定ディレクトリまたは単一JSONからデータセットとレポートを生成する。"""
    parser = argparse.ArgumentParser(description="Playwright dataset generator and theorem runner for sakuzu")
    parser.add_argument(
        "--url",
        default="http://127.0.0.1:5173/plane/",
        help="作図アプリのURL（既定: http://127.0.0.1:5173/plane/）",
    )
    parser.add_argument(
        "--input",
        action="append",
        default=None,
        help="入力JSONファイルまたはディレクトリ（複数指定可。既定: public/drawings）",
    )
    parser.add_argument(
        "--drawings-root",
        default="public/drawings",
        help="TheoremApply 内の theoremFile を解決する定理ルートディレクトリ（既定: public/drawings）",
    )
    parser.add_argument(
        "--output",
        default="dataset",
        help="画像と実行結果の出力ディレクトリ（既定: dataset）",
    )
    parser.add_argument(
        "--theorem",
        default=None,
        help="実行する定理を絞り込む部分一致キーワード（例: 平行線の錯角は等しい）",
    )
    parser.add_argument(
        "--headed",
        "--show",
        dest="headed",
        action="store_true",
        help="ブラウザウィンドウを表示して実行する",
    )
    parser.add_argument(
        "--speed",
        type=float,
        default=None,
        help=(
            "再生速度の倍率（例: 1.0=標準[0.4秒/step], 2.0=2倍速, 0.5=0.5倍速, 0=待機なし最速）。"
            "省略時は --headed 指定時 1.0、ヘッドレス時 0"
        ),
    )
    parser.add_argument(
        "--theorem-delay",
        type=float,
        default=None,
        help="定理と定理の間の待機秒数（省略時は --headed かつ speed>0 のとき 1.0/speed 秒、それ以外は 0）",
    )
    parser.add_argument(
        "--ai-view",
        action="store_true",
        help="生徒AI向けに中央拡大・白背景・等角等長色分けの正方形PNG（既定でラベル・テキストなし）で出力する",
    )
    parser.add_argument(
        "--ai-size",
        type=int,
        default=672,
        help="--ai-view 時の出力正方形PNGの1辺ピクセル数（既定: 672）",
    )
    parser.add_argument(
        "--ai-labels",
        action="store_true",
        help="--ai-view 時にデバッグ用のshapeIdラベルを重ねて描画する（既定: 非表示）",
    )
    parser.add_argument(
        "--ai-workspace",
        action="store_true",
        help="Phase 3 Pure Click 学習用に512x512統合画面(curr/goal)・128x128距離場ターゲットマップ・ヒントメタ情報を生成する",
    )
    parser.add_argument(
        "--grid-size",
        type=int,
        default=128,
        help="--ai-workspace 時のターゲットマップ解像度（既定: 128）",
    )
    parser.add_argument(
        "--sigma-px",
        type=float,
        default=10.0,
        help="--ai-workspace 時の距離場ガウス標準偏差px（既定: 10.0）",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=1,
        help="並列実行する Playwright ワーカープロセス数（ヘッドレス時のみ有効、8論理CPU推奨: 4〜6、既定: 1）",
    )
    args = parser.parse_args()

    speed = args.speed if args.speed is not None else (1.0 if args.headed else 0.0)
    if speed < 0:
        raise SystemExit("--speed は 0 以上の数値で指定してください。")
    step_delay_ms = (BASE_STEP_DELAY_MS / speed) if speed > 0 else 0.0
    if args.theorem_delay is not None:
        if args.theorem_delay < 0:
            raise SystemExit("--theorem-delay は 0 以上の数値で指定してください。")
        theorem_delay_ms = args.theorem_delay * 1000.0
    else:
        theorem_delay_ms = (BASE_THEOREM_DELAY_MS / speed) if (args.headed and speed > 0) else 0.0

    input_paths = [Path(p) for p in (args.input or ["public/drawings"])]
    entries = collect_json_entries(input_paths, args.theorem)
    if not entries:
        joined = ", ".join(str(p) for p in input_paths)
        raise SystemExit(f"対象のJSONファイルが見つかりません: {joined}")

    drawings_root = Path(args.drawings_root)
    out_dir = Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)

    run_start = time.perf_counter()
    summary_items: list[dict[str, Any]] = []
    counts = {"total": len(entries), "ok": 0, "warning": 0, "error": 0}

    effective_workers = 1 if args.headed else max(1, min(int(args.workers), len(entries)))
    if effective_workers > 1:
        print(
            f"[generate_dataset] Running {len(entries)} drawings across {effective_workers} parallel workers...",
            flush=True,
        )
        chunks: list[list[tuple[int, str, str, str]]] = [[] for _ in range(effective_workers)]
        for idx, (json_file, input_root, out_rel) in enumerate(entries):
            chunks[idx % effective_workers].append(
                (idx, str(json_file), str(input_root), out_rel.as_posix())
            )

        worker_payloads = [
            {
                "worker_id": w_id,
                "url": args.url,
                "out_dir": str(out_dir),
                "drawings_root": str(drawings_root),
                "ai_workspace": bool(args.ai_workspace),
                "grid_size": int(args.grid_size),
                "sigma_px": float(args.sigma_px),
                "step_delay_ms": float(step_delay_ms),
                "ai_view": bool(args.ai_view),
                "ai_size": int(args.ai_size),
                "ai_labels": bool(args.ai_labels),
                "entries": chunk,
            }
            for w_id, chunk in enumerate(chunks)
            if chunk
        ]

        catalog: Any = None
        indexed_items: list[tuple[int, dict[str, Any]]] = []
        with ProcessPoolExecutor(max_workers=len(worker_payloads)) as pool:
            futures = [pool.submit(_run_dataset_worker, payload) for payload in worker_payloads]
            for fut in as_completed(futures):
                res = fut.result()
                if catalog is None and res.get("catalog") is not None:
                    catalog = res["catalog"]
                for orig_idx, item, status in res["results"]:
                    counts[status] += 1
                    indexed_items.append((orig_idx, item))

        if catalog is not None:
            (out_dir / "tool_catalog.json").write_text(
                json.dumps(catalog, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
        indexed_items.sort(key=lambda pair: pair[0])
        summary_items = [item for _, item in indexed_items]
    else:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=not args.headed)
            context = browser.new_context(
                viewport={"width": 1440, "height": 960},
                device_scale_factor=1,
            )
            page = context.new_page()
            diag = RunDiagnostics()
            attach_listeners(page, diag)

            page.goto(args.url, wait_until="networkidle")
            page.wait_for_function("() => document.documentElement.dataset.sakuzuReady === 'true'")

            catalog = page.evaluate("() => window.__sakuzuAutomation.getToolCatalog()")
            (out_dir / "tool_catalog.json").write_text(
                json.dumps(catalog, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )

            for idx, (json_file, input_root, out_rel) in enumerate(entries):
                rel_posix = out_rel.as_posix()
                print(f"Processing: {rel_posix}", flush=True)
                if args.ai_workspace:
                    outcome = process_drawing_ai_workspace(
                        page,
                        json_file,
                        input_root,
                        out_dir,
                        diag,
                        grid_size=args.grid_size,
                        sigma_px=args.sigma_px,
                        drawings_root=drawings_root,
                        rel_path_override=out_rel,
                    )
                else:
                    outcome = process_drawing(
                        page,
                        json_file,
                        input_root,
                        out_dir,
                        diag,
                        step_delay_ms=step_delay_ms,
                        ai_view=args.ai_view,
                        ai_size=args.ai_size,
                        ai_labels=args.ai_labels,
                        rel_path_override=out_rel,
                    )
                meta = outcome["meta"]
                theorem_dir: Path = outcome["theorem_dir"]
                status = meta["status"]
                counts[status] += 1

                rel_theorem_dir = theorem_dir.relative_to(out_dir).as_posix()
                step_cnt = meta.get("workspace_sample_count", len(meta["steps"]))
                summary_items.append({
                    "theorem_name": meta["theorem_name"],
                    "relative_path": rel_posix,
                    "status": status,
                    "goal_check": meta.get("goal_check"),
                    "step_count": step_cnt,
                    "warning_count": len(meta["warnings"]),
                    "error_count": meta["page_error_count"] + (1 if meta["error_message"] else 0),
                    "duration_sec": meta["duration_sec"],
                    "result_md": f"{rel_theorem_dir}/result.md",
                    "error_md": f"{rel_theorem_dir}/error.md" if meta["error_file"] else None,
                })
                gc = meta.get("goal_check")
                gc_log = (
                    f" goals={'OK' if gc['completed'] else 'NG'}({gc['final_satisfied']}/{gc['total_count']})"
                    if isinstance(gc, dict)
                    else ""
                )
                print(
                    f"  -> [{status}] {step_cnt} steps{gc_log} "
                    f"({meta['duration_sec']:.2f}s) -> {theorem_dir}",
                    flush=True,
                )

                # エラー発生時はページを再読み込みしてクリーンな状態で次の定理へ進む。
                if status == "error":
                    page.goto(args.url, wait_until="networkidle")
                    page.wait_for_function("() => document.documentElement.dataset.sakuzuReady === 'true'")
                elif theorem_delay_ms > 0 and idx + 1 < len(entries):
                    page.wait_for_timeout(theorem_delay_ms)

            browser.close()

    summary = {
        "generated_at": iso_now(),
        "input": str(input_paths[0]) if len(input_paths) == 1 else [str(p) for p in input_paths],
        "drawings_root": str(drawings_root),
        "output": str(out_dir),
        "total_duration_sec": time.perf_counter() - run_start,
        "counts": counts,
        "theorems": summary_items,
    }
    (out_dir / "summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (out_dir / "summary.md").write_text(
        build_summary_markdown(summary),
        encoding="utf-8",
    )
    print(
        f"Done: total={counts['total']} ok={counts['ok']} "
        f"warning={counts['warning']} error={counts['error']} "
        f"({summary['total_duration_sec']:.1f}s)"
    )


def _run_dataset_worker(payload: dict[str, Any]) -> dict[str, Any]:
    """並列データ生成用ワーカープロセス。専用ヘッドレスブラウザで担当JSON群を処理する。"""
    worker_id = int(payload["worker_id"])
    url = str(payload["url"])
    out_dir = Path(payload["out_dir"])
    drawings_root = Path(payload["drawings_root"])
    ai_workspace = bool(payload["ai_workspace"])
    grid_size = int(payload["grid_size"])
    sigma_px = float(payload["sigma_px"])
    step_delay_ms = float(payload["step_delay_ms"])
    ai_view = bool(payload["ai_view"])
    ai_size = int(payload["ai_size"])
    ai_labels = bool(payload["ai_labels"])
    chunk: list[tuple[int, str, str, str]] = payload["entries"]

    results: list[tuple[int, dict[str, Any], str]] = []
    catalog: Any = None

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            viewport={"width": 1440, "height": 960},
            device_scale_factor=1,
        )
        page = context.new_page()
        diag = RunDiagnostics()
        attach_listeners(page, diag)

        page.goto(url, wait_until="networkidle")
        page.wait_for_function("() => document.documentElement.dataset.sakuzuReady === 'true'")

        if worker_id == 0:
            catalog = page.evaluate("() => window.__sakuzuAutomation.getToolCatalog()")

        for orig_idx, json_file_str, input_root_str, out_rel_str in chunk:
            json_file = Path(json_file_str)
            input_root = Path(input_root_str)
            out_rel = Path(out_rel_str)
            if ai_workspace:
                outcome = process_drawing_ai_workspace(
                    page,
                    json_file,
                    input_root,
                    out_dir,
                    diag,
                    grid_size=grid_size,
                    sigma_px=sigma_px,
                    drawings_root=drawings_root,
                    rel_path_override=out_rel,
                )
            else:
                outcome = process_drawing(
                    page,
                    json_file,
                    input_root,
                    out_dir,
                    diag,
                    step_delay_ms=step_delay_ms,
                    ai_view=ai_view,
                    ai_size=ai_size,
                    ai_labels=ai_labels,
                    rel_path_override=out_rel,
                )
            meta = outcome["meta"]
            theorem_dir: Path = outcome["theorem_dir"]
            status = meta["status"]

            rel_theorem_dir = theorem_dir.relative_to(out_dir).as_posix()
            step_cnt = meta.get("workspace_sample_count", len(meta["steps"]))
            item = {
                "theorem_name": meta["theorem_name"],
                "relative_path": out_rel_str,
                "status": status,
                "goal_check": meta.get("goal_check"),
                "step_count": step_cnt,
                "warning_count": len(meta["warnings"]),
                "error_count": meta["page_error_count"] + (1 if meta["error_message"] else 0),
                "duration_sec": meta["duration_sec"],
                "result_md": f"{rel_theorem_dir}/result.md",
                "error_md": f"{rel_theorem_dir}/error.md" if meta["error_file"] else None,
            }
            results.append((orig_idx, item, status))
            gc = meta.get("goal_check")
            gc_log = (
                f" goals={'OK' if gc['completed'] else 'NG'}({gc['final_satisfied']}/{gc['total_count']})"
                if isinstance(gc, dict)
                else ""
            )
            print(
                f"[W{worker_id}] [{status}] {out_rel_str} | {step_cnt} steps{gc_log} "
                f"({meta['duration_sec']:.2f}s)",
                flush=True,
            )

            if status == "error":
                page.goto(url, wait_until="networkidle")
                page.wait_for_function("() => document.documentElement.dataset.sakuzuReady === 'true'")

        browser.close()

    return {"catalog": catalog, "results": results}


if __name__ == "__main__":
    main()
