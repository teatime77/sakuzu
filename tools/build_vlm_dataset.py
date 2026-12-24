"""
tools/generate_dataset.py（特に --ai-view 付き）で生成したデータセットから、
生徒AI（VLM: Qwen2.5-VL 等）の教師あり学習（SFT）用 JSONL を作成するスクリプト。

出力形式:
    1行1サンプルのJSONL（train.jsonl / val.jsonl）と統計情報（stats.json）。
    各サンプルは以下の構造を持つ:
      - image: 画像への相対パス（--dataset-dir 基準。Colab へ持ち運びやすい形式）
      - mode: "CONSTRUCT"（仮定作図）または "PROVE"（証明）
      - theorem_name / relative_path / step
      - messages: HuggingFace / Qwen2.5-VL 互換のマルチモーダル会話形式

使い方:
    python tools/build_vlm_dataset.py --dataset-dir dataset_ai --output-dir dataset_vlm
    python tools/build_vlm_dataset.py --dataset-dir tmp/ai_preview --output-dir tmp/vlm_preview --mode prove
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import random
from typing import Any


SYSTEM_PROMPT = (
    "あなたは平面幾何の作図・証明を行う生徒AIです。"
    "現在のキャンバス画像（Set-of-MarkのshapeId付き）と直前の操作履歴を見て、"
    "次に実行すべき1操作だけを1行のJSONオブジェクトで出力してください。"
    "証明が完了している場合は {\"op\":\"done\"} を出力してください。"
)


def compact_json(obj: Any) -> str:
    """JSONを余分な空白なしの1行文字列へ変換する。"""
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def normalize_operation(
    drawing_op: dict[str, Any] | None,
    step_record: dict[str, Any],
) -> dict[str, Any]:
    """drawing.json の操作と step 記録から教師ラベル用の操作JSONを組み立てる。"""
    if drawing_op is not None:
        return drawing_op

    op = step_record.get("op")
    if op == "tool":
        return {"op": "tool", "name": step_record.get("tool_name")}
    if op == "click":
        out: dict[str, Any] = {
            "op": "click",
            "x": step_record.get("norm_x"),
            "y": step_record.get("norm_y"),
        }
        if step_record.get("shape_id") is not None:
            out["shapeId"] = step_record["shape_id"]
        return out
    if op == "enum":
        return {"op": "enum", "value": step_record.get("enum_value")}
    if op == "theorem":
        return {"op": "theorem", "theoremFile": step_record.get("theorem_file")}
    return {"op": op}


def build_user_text(
    mode: str,
    theorem_name: str,
    current_tool: str | None,
    conclusion_ids: list[str],
    history_ops: list[dict[str, Any]],
) -> str:
    """VLMへ渡すユーザープロンプト文字列を組み立てる。"""
    lines = [
        f"[MODE:{mode}]",
        f"定理: {theorem_name}",
    ]
    if mode == "PROVE" and conclusion_ids:
        lines.append(f"目標の主張図形ID: {compact_json(conclusion_ids)}")
    if current_tool:
        lines.append(f"選択中ツール: {current_tool}")

    if history_ops:
        lines.append("直近の操作履歴:")
        for hist in history_ops:
            lines.append(f"  {compact_json(hist)}")
    else:
        lines.append("直近の操作履歴: なし")

    lines.append("次の1操作をJSONで出力してください。")
    return "\n".join(lines)


def make_sample(
    image_rel_posix: str,
    mode: str,
    theorem_name: str,
    relative_path: str,
    step_idx: int,
    user_text: str,
    target_action: dict[str, Any],
) -> dict[str, Any]:
    """1ステップ分のVLM学習サンプル辞書を作成する。"""
    return {
        "image": image_rel_posix,
        "mode": mode,
        "theorem_name": theorem_name,
        "relative_path": relative_path,
        "step": step_idx,
        "messages": [
            {
                "role": "system",
                "content": [{"type": "text", "text": SYSTEM_PROMPT}],
            },
            {
                "role": "user",
                "content": [
                    {"type": "image", "image": image_rel_posix},
                    {"type": "text", "text": user_text},
                ],
            },
            {
                "role": "assistant",
                "content": [{"type": "text", "text": compact_json(target_action)}],
            },
        ],
    }


def extract_theorem_samples(
    theorem_dir: Path,
    dataset_root: Path,
    mode_filter: str,
    max_history: int,
    include_done: bool,
) -> list[dict[str, Any]]:
    """単一定理フォルダ（result.json + drawing.json + images/）からサンプル列を抽出する。"""
    result_path = theorem_dir / "result.json"
    drawing_path = theorem_dir / "drawing.json"
    if not result_path.exists() or not drawing_path.exists():
        return []

    result_data = json.loads(result_path.read_text(encoding="utf-8"))
    if result_data.get("status") != "ok":
        return []

    drawing_data = json.loads(drawing_path.read_text(encoding="utf-8"))
    raw_ops: list[dict[str, Any]] = drawing_data.get("operations", [])
    start_idx = drawing_data.get("theoremStartIndex")
    conclusion_ids = [str(x) for x in drawing_data.get("theoremConclusionShapeIds", [])]

    theorem_name = str(result_data.get("theorem_name", theorem_dir.name))
    relative_path = str(result_data.get("relative_path", theorem_dir.name))
    steps: list[dict[str, Any]] = result_data.get("steps", [])

    samples: list[dict[str, Any]] = []
    executed_history: list[dict[str, Any]] = []
    current_tool: str | None = None

    for idx, step_rec in enumerate(steps):
        drawing_op = raw_ops[idx] if idx < len(raw_ops) else None
        action = normalize_operation(drawing_op, step_rec)

        step_mode = "PROVE" if (start_idx is not None and idx >= int(start_idx)) else "CONSTRUCT"

        img_rel = step_rec.get("image")
        if img_rel and (mode_filter == "all" or mode_filter == step_mode.lower()):
            img_full = theorem_dir / img_rel
            if img_full.exists():
                rel_from_root = img_full.relative_to(dataset_root).as_posix()
                user_text = build_user_text(
                    mode=step_mode,
                    theorem_name=theorem_name,
                    current_tool=current_tool,
                    conclusion_ids=conclusion_ids,
                    history_ops=executed_history[-max_history:] if max_history > 0 else [],
                )
                samples.append(
                    make_sample(
                        image_rel_posix=rel_from_root,
                        mode=step_mode,
                        theorem_name=theorem_name,
                        relative_path=relative_path,
                        step_idx=idx,
                        user_text=user_text,
                        target_action=action,
                    )
                )

        executed_history.append(action)
        if action.get("op") == "tool" and isinstance(action.get("name"), str):
            current_tool = action["name"]

    if include_done:
        final_img = result_data.get("final_image")
        done_mode = "PROVE" if start_idx is not None else "CONSTRUCT"
        if final_img and (mode_filter == "all" or mode_filter == done_mode.lower()):
            img_full = theorem_dir / final_img
            if img_full.exists():
                rel_from_root = img_full.relative_to(dataset_root).as_posix()
                user_text = build_user_text(
                    mode=done_mode,
                    theorem_name=theorem_name,
                    current_tool=current_tool,
                    conclusion_ids=conclusion_ids,
                    history_ops=executed_history[-max_history:] if max_history > 0 else [],
                )
                samples.append(
                    make_sample(
                        image_rel_posix=rel_from_root,
                        mode=done_mode,
                        theorem_name=theorem_name,
                        relative_path=relative_path,
                        step_idx=len(steps),
                        user_text=user_text,
                        target_action={"op": "done"},
                    )
                )

    return samples


def write_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    """サンプル一覧をUTF-8のJSONLファイルへ書き出す。"""
    with path.open("w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


def main() -> None:
    """CLI引数を解析し、VLM学習用JSONL（train.jsonl / val.jsonl）を生成する。"""
    parser = argparse.ArgumentParser(description="Build VLM training JSONL from sakuzu dataset")
    parser.add_argument(
        "--dataset-dir",
        default="dataset_ai",
        help="generate_dataset.py の出力ディレクトリ（既定: dataset_ai）",
    )
    parser.add_argument(
        "--output-dir",
        default="dataset_vlm",
        help="JSONL と stats.json の出力先ディレクトリ（既定: dataset_vlm）",
    )
    parser.add_argument(
        "--mode",
        choices=["all", "construct", "prove"],
        default="all",
        help="抽出するモード（all / construct / prove、既定: all）",
    )
    parser.add_argument(
        "--max-history",
        type=int,
        default=10,
        help="プロンプトに含める直近操作の最大件数（既定: 10）",
    )
    parser.add_argument(
        "--val-ratio",
        type=float,
        default=0.15,
        help="検証用（val.jsonl）へ割り当てる定理の割合（既定: 0.15）",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="定理分割に使う乱数シード（既定: 42）",
    )
    parser.add_argument(
        "--no-done",
        action="store_true",
        help="最終ステップの {\"op\":\"done\"} サンプルを含めない",
    )
    args = parser.parse_args()

    dataset_root = Path(args.dataset_dir)
    if not dataset_root.exists():
        raise SystemExit(f"データセットディレクトリが見つかりません: {dataset_root}")

    theorem_dirs = sorted(p.parent for p in dataset_root.rglob("result.json"))
    if not theorem_dirs:
        raise SystemExit(f"result.json が見つかりません: {dataset_root}")

    rng = random.Random(args.seed)
    shuffled_dirs = list(theorem_dirs)
    rng.shuffle(shuffled_dirs)

    val_count = 0
    if len(shuffled_dirs) >= 2 and args.val_ratio > 0:
        val_count = max(1, int(round(len(shuffled_dirs) * args.val_ratio)))
        val_count = min(val_count, len(shuffled_dirs) - 1)

    val_dir_set = set(shuffled_dirs[:val_count])

    train_samples: list[dict[str, Any]] = []
    val_samples: list[dict[str, Any]] = []
    mode_counts = {"CONSTRUCT": 0, "PROVE": 0}

    for tdir in theorem_dirs:
        samples = extract_theorem_samples(
            theorem_dir=tdir,
            dataset_root=dataset_root,
            mode_filter=args.mode,
            max_history=args.max_history,
            include_done=not args.no_done,
        )
        for s in samples:
            mode_counts[s["mode"]] = mode_counts.get(s["mode"], 0) + 1
        if tdir in val_dir_set:
            val_samples.extend(samples)
        else:
            train_samples.extend(samples)

    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    write_jsonl(out_dir / "train.jsonl", train_samples)
    write_jsonl(out_dir / "val.jsonl", val_samples)

    stats = {
        "dataset_dir": str(dataset_root),
        "mode_filter": args.mode,
        "max_history": args.max_history,
        "total_theorems": len(theorem_dirs),
        "train_theorems": len(theorem_dirs) - len(val_dir_set),
        "val_theorems": len(val_dir_set),
        "total_samples": len(train_samples) + len(val_samples),
        "train_samples": len(train_samples),
        "val_samples": len(val_samples),
        "mode_counts": mode_counts,
        "val_theorem_dirs": sorted(p.relative_to(dataset_root).as_posix() for p in val_dir_set),
    }
    (out_dir / "stats.json").write_text(
        json.dumps(stats, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    print(
        f"Built VLM dataset: theorems={stats['total_theorems']} "
        f"(train={stats['train_theorems']}, val={stats['val_theorems']}), "
        f"samples={stats['total_samples']} "
        f"(train={stats['train_samples']}, val={stats['val_samples']}), "
        f"modes={mode_counts}"
    )


if __name__ == "__main__":
    main()
