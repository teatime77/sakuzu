#!/usr/bin/env python3
"""sakuzu ワークスペース学習データ生成スクリプト（Node Skia 常駐ワーカー版）。

Chromium / Playwright / HTTP サーバー不要で、SakuzuEnv.from_node_worker() を用いて
512x512 統合画面（curr / goal）・128x128 距離場ターゲットマップ（.f16z）・
ヒントメタ情報（targets）を並列生成する。

使い方:
    python3 src/py/data/generate_dataset.py --workers 2
    # 途中再開・新規問題の差分追加時のみ:
    python3 src/py/data/generate_dataset.py --workers 2 --skip-existing

コマンドラインオプション:
    --input <path>           入力 JSON またはディレクトリ（複数指定可。既定: public/drawings, public/exercises）
    --drawings-root <dir>    定理参照（theoremFile）を解決する公理・定理ルート（既定: public/drawings）
    --output <dir>           データセット出力先ディレクトリ（既定: work/dataset_workspace）
    --theorem <keyword>      対象問題を絞り込む部分一致キーワード（任意）
    --ai-workspace           互換フラグ（常に 512x512 workspace 形式で出力）
    --grid-size <N>          .f16z ターゲットマップの解像度（既定: 128 -> 128x128）
    --sigma-px <px>          距離場ガウス分布の標準偏差（512px 換算、既定: 10.0）
    --workers <N>            並列 Node Skia ワーカー数（既定: 1。8GB RAM 環境では 2〜3 推奨）
    --skip-existing          生成済み workspace_samples.json がある問題をスキップして再開

出力ファイルフォーマット:
    1. 問題別ディレクトリ（<output>/<カテゴリ>/<問題名>/）:
       - drawing.json                   : 元問題のコピー
       - images/curr_XXXX.png           : 各ステップの 512x512 現在画面 PNG
       - images/goal_XXXX.png           : 512x512 目標画面 PNG（ハッシュ重複排除）
       - target_maps/step_XXXX.f16z     : zlib 圧縮 IEEE 754 float16 配列（<grid_size*grid_size> 要素・行優先）
       - workspace_samples.json         :
         {
           "theorem_name": "<問題stem>",
           "relative_path": "<相対パス>",
           "status": "ok" | "warning" | "error",
           "generated_at": "<UTC ISO 8601>",
           "duration_sec": 1.234,
           "frame_size": 512,
           "grid_size": 128,
           "sigma_px": 10.0,
           "sample_count": 12,
           "samples": [
             {
               "step": 0,
               "op_kind": "tool" | "click" | "select" | "theorem" | ...,
               "mode": "normal" | "enum_menu" | "theorem_match",
               "curr_image": "images/curr_0000.png",
               "goal_image": "images/goal_0000.png",
               "target_map": "target_maps/step_0000.f16z",
               "targets": [ { "kind": "button" | "point" | "segment" | "circle" | "angle_arc", ... } ],
               "peak_x": 0.5,
               "peak_y": 0.5
             }
           ],
           "theorem_detections": [ ... ],   // 定理適用ステップの OBB 情報
           "goal_check": {
             "completed": true,
             "total_count": 1,
             "start_satisfied": 0,
             "final_satisfied": 1,
             "goal_kinds": ["equal_angle"],
             "conclusion_shape_ids": ["..."]
           },
           "final_state": { ... },
           "warnings": [],
           "python_exception": null
         }
    2. 全体サマリー（<output>/summary.json）:
       {
         "generated_at": "<UTC ISO 8601>",
         "elapsed_sec": 120.5,
         "counts": { "total": 336, "reused": 0, "ok": 336, "warning": 0, "error": 0 },
         "items": [ { "theorem_name", "relative_path", "status", "sample_count", "duration_sec", "goal_completed" } ]
       }

サマリー出力の意味:
    例: [OK] generate_dataset summary: total=336, ok=336, warning=0, error=0, reused=0, elapsed=120.5s -> work/dataset_workspace/summary.json
    - [OK] / [WARN] / [FAIL] : error=0 かつ warning=0 なら [OK]、warning>0 なら [WARN]、error>0 なら [FAIL]
    - total                  : 対象とした問題 JSON の総数
    - ok / warning / error   : 正常生成 / 警告付き生成（主張未達等） / 例外終了した件数
    - reused                 : --skip-existing により既存の workspace_samples.json を再利用した件数
    - elapsed                : 総所要時間（秒）
"""

from __future__ import annotations

import argparse
import base64
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import shutil
import struct
import sys
import time
import traceback
from typing import Any
import zlib

ROOT_DIR = Path(__file__).resolve().parents[3]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from src.py.env.sakuzu_env import SakuzuEnv


def iso_now() -> str:
    """UTC の ISO 8601 時刻文字列を返す。"""
    return datetime.now(timezone.utc).isoformat()


def decode_b64_png(data_url: str) -> bytes:
    """data:image/png;base64,... から PNG バイト列を取り出す。"""
    prefix = "base64,"
    idx = data_url.find(prefix)
    return base64.b64decode(data_url[idx + len(prefix) :] if idx >= 0 else data_url)


def save_target_map_f16z(values: list[float], output_path: Path) -> None:
    """float 配列を IEEE 754 float16 + zlib 圧縮 (.f16z) で保存する。"""
    raw = struct.pack(f"<{len(values)}e", *values)
    output_path.write_bytes(zlib.compress(raw, level=6))


def collect_json_entries(
    input_paths: list[Path],
    theorem_filter: str | None,
) -> list[tuple[Path, Path, Path]]:
    """入力パス群から (元 JSON, 入力ルート, 出力用相対パス) 一覧を収集する。"""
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
            if keyword and keyword not in out_rel.as_posix() and keyword not in rel.as_posix():
                continue
            entries.append((jf, input_root, out_rel))
    return entries


def process_drawing_ai_workspace(
    env: SakuzuEnv,
    json_path: Path,
    out_dir: Path,
    rel_path: Path,
    *,
    grid_size: int = 128,
    sigma_px: float = 10.0,
    drawings_root: Path = Path("public/drawings"),
) -> dict[str, Any]:
    """1 問題の証明フェーズ全ステップを 512x512 画像＋.f16z ターゲットマップとして保存する。"""
    t0 = time.perf_counter()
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
    warnings: list[str] = []
    goal_cache: dict[str, str] = {}
    goal_check: dict[str, Any] | None = None
    final_state: dict[str, Any] | None = None
    python_exception: str | None = None
    sample_idx = 0

    def record_sample(op_payload: dict[str, Any], op_kind: str) -> dict[str, Any]:
        """現在盤面のターゲットヒートマップを計算し、1ステップ分の学習サンプルPNGとJSONL行を書き出す。"""
        nonlocal sample_idx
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
        curr_rel = f"images/curr_{sample_idx:04d}.png"
        (theorem_dir / curr_rel).write_bytes(decode_b64_png(res["currDataUrl"]))

        goal_raw = decode_b64_png(res["goalDataUrl"])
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
        env.backend.reset()
        init_res = env.backend.init_proof_session(drawing_data)
        start_idx = int(init_res["theoremStartIndex"])
        goal_set = init_res["goalSet"]
        goal_eval_start = init_res.get("goalEvaluation") or {}
        prove_ops = all_ops[start_idx:]

        aug_match = re.search(r"__aug(\d+)$", json_path.stem)
        reverse_pairs = bool(aug_match and (int(aug_match.group(1)) % 2 == 1))
        aug_math_angle = float(drawing_data.get("augmentAngleDeg", 0.0))
        screen_angle_deg = round((((-aug_math_angle) + 180.0) % 360.0) - 180.0, 2) if abs(aug_math_angle) > 1e-6 else 0.0

        for op_i, op in enumerate(prove_ops):
            op_type = op.get("op")
            if op_type in ("tool", "enum"):
                entry = record_sample(op, str(op_type))
                click_res = env.backend.execute_click(entry["peak_x"], entry["peak_y"])
                if not click_res.get("ok"):
                    warnings.append(f"{op_type} click failed at op {start_idx + op_i}: {click_res.get('message')}")
            elif op_type == "click":
                record_sample(op, "click")
                exec_res = env.backend.execute_operation(op)
                if not exec_res.get("ok"):
                    warnings.append(f"canvas op failed at op {start_idx + op_i}: {exec_res.get('error')}")
            elif op_type == "theorem":
                th_icon_entry = record_sample({"op": "theorem"}, "theorem_icon")
                th_file = str(op.get("theoremFile", ""))
                target_shape_ids: list[str] = [str(v) for v in (op.get("pointMap") or {}).values()]
                target_shape_ids += [str(b) for _, b in op.get("anglePairs", [])]
                target_shape_ids += [str(b) for _, b in op.get("lengthSymbolPairs", [])]
                bbox = env.backend.compute_bbox_for_shape_ids(target_shape_ids)
                if isinstance(bbox, dict) and th_file:
                    theorem_detections.append(
                        {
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
                        }
                    )
                th_path = drawings_root / th_file
                th_json = json.loads(th_path.read_text(encoding="utf-8")) if th_path.exists() else None
                sub_res = env.backend.submit_theorem_candidates(
                    [
                        {
                            "theoremFile": th_file,
                            "theoremJson": th_json,
                            "score": 1.0,
                            "angleDeg": screen_angle_deg,
                            "flipH": False,
                            "flipV": False,
                        }
                    ]
                )
                applied_ok = False
                if sub_res.get("accepted"):
                    angle_pairs = [(str(a), str(b)) for a, b in op.get("anglePairs", [])]
                    length_pairs = [(str(a), str(b)) for a, b in op.get("lengthSymbolPairs", [])]
                    point_pairs = [(str(a), str(b)) for a, b in (op.get("pointMap") or {}).items()]
                    if reverse_pairs:
                        angle_pairs.reverse()
                        length_pairs.reverse()
                        point_pairs.reverse()
                    for id_a, id_b in angle_pairs + length_pairs + point_pairs:
                        src_entry = record_sample({"op": "theorem_click_source", "shapeId": id_a}, "theorem_click_source")
                        if not src_entry["targets"]:
                            samples.pop()
                            sample_idx -= 1
                            continue
                        src_click = env.backend.execute_click(src_entry["peak_x"], src_entry["peak_y"])
                        if not src_click.get("ok"):
                            continue

                        dst_entry = record_sample({"op": "theorem_click_dest", "shapeId": id_b}, "theorem_click_dest")
                        if not dst_entry["targets"]:
                            samples.pop()
                            sample_idx -= 1
                            continue
                        dst_click = env.backend.execute_click(dst_entry["peak_x"], dst_entry["peak_y"])
                        if dst_click.get("theoremApplied"):
                            applied_ok = True
                            break

                if not applied_ok:
                    cancel_entry = record_sample({"op": "cancel"}, "cancel")
                    if cancel_entry["targets"]:
                        env.backend.execute_click(cancel_entry["peak_x"], cancel_entry["peak_y"])
                    warnings.append(f"theorem click expansion fallback at op {start_idx + op_i} ({th_file})")
                    env.backend.execute_operation(op)
            else:
                env.backend.execute_operation(op)

        final_state = env.backend.get_state_summary()
        goal_eval_final = env.backend.evaluate_theorem_goals(goal_set)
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
            warnings.append(
                f"主張成立チェック: 未成立 ({goal_check['final_satisfied']}/{goal_check['total_count']})"
            )
    except Exception:
        python_exception = traceback.format_exc()

    duration_sec = round(time.perf_counter() - t0, 3)
    status = "error" if python_exception is not None else ("warning" if warnings else "ok")
    payload = {
        "theorem_name": json_path.stem,
        "relative_path": rel_posix,
        "status": status,
        "generated_at": iso_now(),
        "duration_sec": duration_sec,
        "frame_size": 512,
        "grid_size": grid_size,
        "sigma_px": sigma_px,
        "sample_count": len(samples),
        "samples": samples,
        "theorem_detections": theorem_detections,
        "goal_check": goal_check,
        "final_state": final_state,
        "warnings": warnings,
        "python_exception": python_exception,
    }
    (theorem_dir / "workspace_samples.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return {
        "theorem_name": json_path.stem,
        "relative_path": rel_posix,
        "status": status,
        "sample_count": len(samples),
        "duration_sec": duration_sec,
        "goal_completed": bool(goal_check and goal_check.get("completed")),
    }


def _run_dataset_worker(payload: dict[str, Any]) -> list[tuple[int, dict[str, Any]]]:
    """独立ワーカーで Node Skia 環境を起動し、担当問題群を連続処理する。"""
    w_id = int(payload["worker_id"])
    out_dir = Path(payload["out_dir"])
    drawings_root = Path(payload["drawings_root"])
    grid_size = int(payload["grid_size"])
    sigma_px = float(payload["sigma_px"])
    entries: list[tuple[int, str, str]] = payload["entries"]
    results: list[tuple[int, dict[str, Any]]] = []

    with SakuzuEnv.from_node_worker(drawings_root=drawings_root) as env:
        total = len(entries)
        for idx, (orig_idx, jf_str, out_rel_str) in enumerate(entries, start=1):
            item = process_drawing_ai_workspace(
                env,
                Path(jf_str),
                out_dir,
                Path(out_rel_str),
                grid_size=grid_size,
                sigma_px=sigma_px,
                drawings_root=drawings_root,
            )
            tag = "OK" if item["status"] == "ok" else item["status"].upper()
            print(
                f"[W{w_id}] [{idx:02d}/{total:02d}] [{tag}] {item['relative_path']} "
                f"| samples={item['sample_count']} ({item['duration_sec']:.1f}s)",
                flush=True,
            )
            results.append((orig_idx, item))
    return results


def main() -> None:
    """コマンドライン引数を解析して学習用データセット生成を実行する。"""
    parser = argparse.ArgumentParser(description="Node Skia workspace dataset generator for sakuzu")
    parser.add_argument("--input", action="append", default=None, help="入力 JSON またはディレクトリ（複数可。既定: public/drawings, public/exercises）")
    parser.add_argument("--drawings-root", default="public/drawings", help="定理・公理ルートディレクトリ")
    parser.add_argument("--output", default="work/dataset_workspace", help="出力ディレクトリ（既定: work/dataset_workspace）")
    parser.add_argument("--theorem", default=None, help="対象絞り込みキーワード")
    parser.add_argument("--ai-workspace", action="store_true", help="互換フラグ（常に workspace 形式で出力）")
    parser.add_argument("--grid-size", type=int, default=128)
    parser.add_argument("--sigma-px", type=float, default=10.0)
    parser.add_argument("--workers", type=int, default=1, help="並列 Node Skia ワーカー数")
    parser.add_argument("--skip-existing", action="store_true", help="生成済み workspace_samples.json をスキップする")
    args = parser.parse_args()

    input_paths = [Path(p) for p in (args.input or ["public/drawings", "public/exercises"])]
    entries = collect_json_entries(input_paths, args.theorem)
    if not entries:
        raise SystemExit(f"対象の JSON ファイルが見つかりません: {', '.join(str(p) for p in input_paths)}")

    out_dir = Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)
    drawings_root = Path(args.drawings_root)

    pending: list[tuple[int, Path, Path]] = []
    reused = 0
    for idx, (jf, _root, out_rel) in enumerate(entries):
        sample_file = out_dir / out_rel.parent / jf.stem / "workspace_samples.json"
        if args.skip_existing and sample_file.is_file():
            reused += 1
            continue
        pending.append((idx, jf, out_rel))

    t0 = time.perf_counter()
    if reused:
        print(f"[generate_dataset] --skip-existing: reused {reused}/{len(entries)}, building {len(pending)}", flush=True)

    indexed: list[tuple[int, dict[str, Any]]] = []
    eff_workers = max(1, min(int(args.workers), len(pending))) if pending else 0

    if eff_workers > 1:
        print(f"[generate_dataset] Building {len(pending)} drawings across {eff_workers} Node Skia workers...", flush=True)
        chunks: list[list[tuple[int, str, str]]] = [[] for _ in range(eff_workers)]
        for ci, (orig_idx, jf, out_rel) in enumerate(pending):
            chunks[ci % eff_workers].append((orig_idx, str(jf), out_rel.as_posix()))
        payloads = [
            {
                "worker_id": wid,
                "out_dir": str(out_dir),
                "drawings_root": str(drawings_root),
                "grid_size": int(args.grid_size),
                "sigma_px": float(args.sigma_px),
                "entries": chunk,
            }
            for wid, chunk in enumerate(chunks)
            if chunk
        ]
        with ProcessPoolExecutor(max_workers=len(payloads)) as pool:
            futs = [pool.submit(_run_dataset_worker, pl) for pl in payloads]
            for fut in as_completed(futs):
                indexed.extend(fut.result())
    elif pending:
        with SakuzuEnv.from_node_worker(drawings_root=drawings_root) as env:
            for i, (orig_idx, jf, out_rel) in enumerate(pending, start=1):
                item = process_drawing_ai_workspace(
                    env,
                    jf,
                    out_dir,
                    out_rel,
                    grid_size=int(args.grid_size),
                    sigma_px=float(args.sigma_px),
                    drawings_root=drawings_root,
                )
                print(
                    f"[{i:02d}/{len(pending):02d}] [{item['status'].upper()}] {item['relative_path']} "
                    f"| samples={item['sample_count']} ({item['duration_sec']:.1f}s)",
                    flush=True,
                )
                indexed.append((orig_idx, item))

    indexed.sort(key=lambda x: x[0])
    items = [r for _, r in indexed]
    counts = {
        "total": len(entries),
        "reused": reused,
        "ok": sum(1 for r in items if r["status"] == "ok"),
        "warning": sum(1 for r in items if r["status"] == "warning"),
        "error": sum(1 for r in items if r["status"] == "error"),
    }
    summary = {
        "generated_at": iso_now(),
        "elapsed_sec": round(time.perf_counter() - t0, 2),
        "counts": counts,
        "items": items,
    }
    (out_dir / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    status = "FAIL" if counts["error"] > 0 else ("WARN" if counts["warning"] > 0 else "OK")
    print(
        f"[{status}] generate_dataset summary: total={counts['total']}, ok={counts['ok']}, "
        f"warning={counts['warning']}, error={counts['error']}, reused={counts['reused']}, "
        f"elapsed={summary['elapsed_sec']:.1f}s -> {out_dir / 'summary.json'}",
        flush=True,
    )


if __name__ == "__main__":
    main()
