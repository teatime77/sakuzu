"""複数 eval_visual_student.py 評価ディレクトリ（Greedy / Beam / MCTS 等）を一括比較するスクリプト。

eval_visual_student.py が出力した評価ディレクトリ群（summary.json および各定理の eval_result.json）を
読み込み、先頭 Run を基準として以下をコンソール・Markdown・CSV で出力する:
    1. 全体サマリー比較表（成功率・基準 Run との差分・平均手数・展開数・定理適用/誤発火・所要時間）
    2. 基準 Run に対する Gain（新規成功） / Regression（退行）一覧
    3. カテゴリ別の証明成功率比較表
    4. 定理別のクロス比較表（--only-diff で結果が変わった問題のみ抽出可能）

使い方:
    python3 src/py/train/compare_eval_runs.py \
        greedy=work/eval_runs/greedy_v1 \
        mcts=work/eval_runs/mcts_v1 \
        --only-diff --markdown work/eval_runs/compare.md --csv work/eval_runs/compare.csv

コマンドラインオプション:
    runs (位置引数, 1個以上)  比較対象の評価ディレクトリ（'label=path' 形式も可。先頭を基準 Run とする）
    --only-diff               定理別比較一覧で証明成否に差分があった問題のみ表示する
    --markdown <file>         比較レポートを書き出す Markdown ファイルパス（任意）
    --csv <file>              問題別の詳細比較を書き出す CSV ファイルパス（任意）

出力ファイルフォーマット:
    1. Markdown レポート（--markdown 指定時）:
       全体サマリー表・Gain/Regression 一覧・カテゴリ別成功率表・問題別クロス比較表を含む Markdown 文書。
    2. CSV 詳細比較表（--csv 指定時）:
       ヘッダー列:
         relative_path, category, theorem,
         <label>__proved (0|1), <label>__steps, <label>__expansions, <label>__stop_reason,
         <label>__new_shapes, <label>__new_relations, <label>__theorem_applied,
         <label>__theorem_detects, <label>__theorem_detect_rejected,
         <label>__miss_count, <label>__elapsed_sec
       （※ 各 Run のラベル <label> ごとに上記 11 列が繰り返される）

サマリー出力の意味:
    例: [OK] compare_eval_runs summary: runs=2, baseline=greedy, markdown=work/eval_runs/compare.md, csv=work/eval_runs/compare.csv
    - [OK] / [FAIL] : 1 件以上の評価 Run を読み込んで比較レポート生成に成功したら [OK]、0 件なら [FAIL]
    - runs          : 比較対象として読み込んだ評価 Run 数
    - baseline      : 差分計算（Gain / Regression）の基準とした先頭 Run のラベル名
    - markdown / csv: 保存した出力ファイルパス（未指定時は none）
"""

from __future__ import annotations

import argparse
import csv
from dataclasses import dataclass, field
import json
from pathlib import Path
from typing import Any


@dataclass
class TheoremRunRecord:
    """1つの評価Runにおける1定理分の集計結果。"""

    key: str
    theorem: str
    category: str
    proved: bool = False
    stop_reason: str = ""
    steps: int = 0
    expansions: int = 0
    elapsed_sec: float = 0.0
    new_shapes: int = 0
    new_relations: int = 0
    goal_satisfied: int | None = None
    goal_total: int | None = None
    final_value_pred: float | None = None
    error: str | None = None
    miss_count: int = 0
    theorem_detects: int = 0
    theorem_detect_rejected: int = 0
    theorem_applied: int = 0
    cancel_count: int = 0

    @property
    def progressed(self) -> bool:
        """作図進行（新図形・新関係・証明成功のいずれか）があったか。"""
        return self.proved or self.new_shapes > 0 or self.new_relations > 0


@dataclass
class EvalRunData:
    """1つの評価ディレクトリ全体のメタ情報と定理別レコード。"""

    label: str
    path: Path
    search_mode: str = "unknown"
    beam_width: int = 1
    branch_k: int = 1
    use_value_head: bool = False
    value_weight: float = 0.0
    auto_theorem_detect: bool = False
    elapsed_sec: float = 0.0
    records: dict[str, TheoremRunRecord] = field(default_factory=dict)

    def mode_badge(self) -> str:
        """探索条件を短い表記文字列にまとめる。"""
        if self.search_mode == "beam":
            base = f"beam(B={self.beam_width},K={self.branch_k})"
        elif self.search_mode == "mcts":
            base = f"mcts(K={self.branch_k})"
        else:
            base = self.search_mode
        if self.use_value_head and self.value_weight > 0:
            base += f"+V({self.value_weight:g})"
        return base


def parse_run_spec(spec: str) -> tuple[str, Path]:
    """'label=path' または 'path' 形式の引数を (label, Path) へ分解する。"""
    if "=" in spec:
        label, raw_path = spec.split("=", 1)
        p = Path(raw_path)
        return (label.strip() or p.name, p)
    p = Path(spec)
    return (p.name, p)


def _category_from_key(rel_key: str) -> str:
    """相対パスから先頭のカテゴリフォルダ名を取り出す。"""
    parts = Path(rel_key).parts
    if len(parts) >= 2:
        return parts[0]
    return "(root)"


def _normalize_key(rel_path: str | None, theorem: str) -> str:
    """定理比較用の正規化キーを返す。"""
    if rel_path:
        return rel_path.replace("\\", "/")
    return theorem


def _extract_trace_metrics(trace: list[dict[str, Any]]) -> tuple[int, int, int, int, int]:
    """trace 配列から (miss, theorem_detects, detect_rejected, theorem_applied, cancels) を集計する。"""
    miss_cnt = 0
    detect_cnt = 0
    detect_rejected = 0
    applied_cnt = 0
    cancel_cnt = 0

    for entry in trace:
        if not isinstance(entry, dict):
            continue
        action_kind = str(entry.get("action_kind") or "")
        if action_kind == "miss" or entry.get("ok") is False:
            miss_cnt += 1
        if action_kind == "cancel":
            cancel_cnt += 1
        if entry.get("theorem_applied"):
            applied_cnt += 1

        td = entry.get("theorem_detect")
        if isinstance(td, dict):
            detect_cnt += 1
            if td.get("accepted") is False:
                detect_rejected += 1
        elif action_kind in ("theorem_icon", "auto_theorem_detect"):
            detect_cnt += 1

    return miss_cnt, detect_cnt, detect_rejected, applied_cnt, cancel_cnt


def _index_eval_results(run_dir: Path) -> dict[str, Path]:
    """ディレクトリ配下の全 eval_result.json を正規化キー・定理名で索引化する。"""
    by_key: dict[str, Path] = {}
    for fp in sorted(run_dir.rglob("eval_result.json")):
        try:
            data = json.loads(fp.read_text(encoding="utf-8"))
        except Exception:
            continue
        rel = data.get("relative_path")
        thm = str(data.get("theorem") or fp.parent.name)
        key = _normalize_key(rel, thm)
        by_key[key] = fp
    return by_key


def load_eval_run(label: str, run_dir: Path) -> EvalRunData:
    """評価ディレクトリから summary.json と eval_result.json 群を読み込んで集計する。"""
    if not run_dir.exists():
        raise FileNotFoundError(f"Evaluation directory not found: {run_dir}")

    run = EvalRunData(label=label, path=run_dir)
    result_files = _index_eval_results(run_dir)
    summary_path = run_dir / "summary.json"

    if summary_path.is_file():
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
        run.search_mode = str(summary.get("search_mode") or "greedy")
        run.beam_width = int(summary.get("beam_width") or 1)
        run.branch_k = int(summary.get("branch_k") or 1)
        run.use_value_head = bool(summary.get("use_value_head", False))
        run.value_weight = float(summary.get("value_weight") or 0.0)
        run.auto_theorem_detect = bool(summary.get("auto_theorem_detect", False))
        run.elapsed_sec = float(summary.get("elapsed_sec") or 0.0)

        for row in summary.get("results") or []:
            thm = str(row.get("theorem") or "")
            key = _normalize_key(row.get("relative_path"), thm)
            rec = TheoremRunRecord(
                key=key,
                theorem=thm or Path(key).stem,
                category=_category_from_key(key),
                proved=bool(row.get("proved", False)),
                stop_reason=str(row.get("stop_reason") or ""),
                steps=int(row.get("steps") or 0),
                expansions=int(row.get("expansions") or row.get("steps") or 0),
                elapsed_sec=float(row.get("elapsed_sec") or 0.0),
                new_shapes=int(row.get("new_shapes") or 0),
                new_relations=int(row.get("new_relations") or 0),
                goal_satisfied=row.get("goal_satisfied"),
                goal_total=row.get("goal_total"),
                final_value_pred=row.get("final_value_pred"),
                error=row.get("error"),
            )
            detail_path = result_files.get(key)
            if detail_path is not None:
                try:
                    detail = json.loads(detail_path.read_text(encoding="utf-8"))
                    trace = detail.get("trace")
                    if isinstance(trace, list):
                        (
                            rec.miss_count,
                            rec.theorem_detects,
                            rec.theorem_detect_rejected,
                            rec.theorem_applied,
                            rec.cancel_count,
                        ) = _extract_trace_metrics(trace)
                except Exception:
                    pass
            run.records[key] = rec
    else:
        # summary.json が無い場合（単問実行や途中終了ディレクトリ）は eval_result.json から直接集計する。
        total_elapsed = 0.0
        for key, fp in result_files.items():
            detail = json.loads(fp.read_text(encoding="utf-8"))
            if run.search_mode == "unknown":
                run.search_mode = str(detail.get("search_mode") or "greedy")
                run.beam_width = int(detail.get("beam_width") or 1)
                run.branch_k = int(detail.get("branch_k") or 1)
                run.use_value_head = bool(detail.get("use_value_head", False))
                run.value_weight = float(detail.get("value_weight") or 0.0)
                run.auto_theorem_detect = bool(detail.get("auto_theorem_detect", False))

            ge = detail.get("goal_evaluation") or {}
            trace = detail.get("trace") if isinstance(detail.get("trace"), list) else []
            miss_cnt, det_cnt, det_rej, app_cnt, cancel_cnt = _extract_trace_metrics(trace)
            elapsed = float(detail.get("elapsed_sec") or 0.0)
            total_elapsed += elapsed
            thm = str(detail.get("theorem") or Path(key).stem)
            run.records[key] = TheoremRunRecord(
                key=key,
                theorem=thm,
                category=_category_from_key(key),
                proved=bool(detail.get("proved", False)),
                stop_reason=str(detail.get("stop_reason") or ""),
                steps=int(detail.get("steps") or 0),
                expansions=int(detail.get("expansions") or detail.get("steps") or 0),
                elapsed_sec=elapsed,
                new_shapes=int(detail.get("new_shapes") or 0),
                new_relations=int(detail.get("new_relations") or 0),
                goal_satisfied=ge.get("satisfiedCount") if isinstance(ge, dict) else None,
                goal_total=ge.get("totalCount") if isinstance(ge, dict) else None,
                final_value_pred=detail.get("final_value_pred"),
                error=detail.get("error"),
                miss_count=miss_cnt,
                theorem_detects=det_cnt,
                theorem_detect_rejected=det_rej,
                theorem_applied=app_cnt,
                cancel_count=cancel_cnt,
            )
        run.elapsed_sec = round(total_elapsed, 2)

    return run


def format_md_table(headers: list[str], rows: list[list[str]], align_right: set[int] | None = None) -> str:
    """Markdown テーブル文字列を整形して返す。"""
    align_right = align_right or set()
    sep = [("---:" if i in align_right else "---") for i in range(len(headers))]
    lines = [
        "| " + " | ".join(headers) + " |",
        "| " + " | ".join(sep) + " |",
    ]
    for row in rows:
        lines.append("| " + " | ".join(row) + " |")
    return "\n".join(lines)


def _cell_status(rec: TheoremRunRecord | None, show_exp: bool) -> str:
    """定理別クロス表の1セル文字列を生成する。"""
    if rec is None:
        return "N/A"
    if rec.error:
        return "ER"
    exp_part = f",e{rec.expansions}" if show_exp else ""
    if rec.proved:
        return f"OK({rec.steps}s{exp_part})"
    if rec.goal_satisfied is not None and rec.goal_total:
        return f"--({rec.goal_satisfied}/{rec.goal_total},{rec.steps}s)"
    return f"--({rec.steps}s)"


def build_report_markdown(runs: list[EvalRunData], only_diff: bool = False) -> str:
    """複数評価Runの比較レポート（Markdown）を生成する。"""
    all_keys = sorted({k for r in runs for k in r.records.keys()})
    base = runs[0]
    common_proved_keys = [
        k for k in all_keys if all(r.records.get(k) is not None and r.records[k].proved for r in runs)
    ]

    sections: list[str] = []
    sections.append("# Phase 5B 評価比較レポート")
    sections.append("")
    sections.append(f"- 対象Run数: **{len(runs)}**（基準: `{base.label}`）")
    sections.append(f"- 対象定理数（和集合）: **{len(all_keys)}**（全Run共通成功: **{len(common_proved_keys)}**）")
    sections.append("")

    # 1. 全体サマリー比較表
    sections.append("## 1. 全体サマリー比較")
    sections.append("")
    summary_headers = [
        "Run",
        "モード",
        "証明成功",
        "基準差",
        "作図進行",
        "平均手数(成功)",
        "平均手数(共通成功)",
        "平均展開数",
        "定理適用/検出/棄却",
        "miss計",
        "総時間",
    ]
    base_proved = sum(1 for k in all_keys if base.records.get(k) and base.records[k].proved)
    summary_rows: list[list[str]] = []
    for idx, r in enumerate(runs):
        recs = [r.records[k] for k in all_keys if k in r.records]
        n_total = len(recs)
        proved_recs = [x for x in recs if x.proved]
        prog_recs = [x for x in recs if x.progressed]
        n_proved = len(proved_recs)
        n_prog = len(prog_recs)
        diff = n_proved - base_proved
        diff_str = "-" if idx == 0 else (f"+{diff}" if diff > 0 else str(diff))
        avg_steps = f"{sum(x.steps for x in proved_recs) / n_proved:.1f}" if n_proved > 0 else "-"
        if common_proved_keys:
            avg_common = f"{sum(r.records[k].steps for k in common_proved_keys) / len(common_proved_keys):.1f}"
        else:
            avg_common = "-"
        avg_exp = f"{sum(x.expansions for x in recs) / max(1, n_total):.1f}"
        tot_app = sum(x.theorem_applied for x in recs)
        tot_det = sum(x.theorem_detects for x in recs)
        tot_rej = sum(x.theorem_detect_rejected for x in recs)
        tot_miss = sum(x.miss_count for x in recs)
        summary_rows.append([
            f"`{r.label}`",
            r.mode_badge(),
            f"{n_proved}/{n_total} ({n_proved / max(1, n_total) * 100:.1f}%)",
            diff_str,
            f"{n_prog}/{n_total} ({n_prog / max(1, n_total) * 100:.1f}%)",
            avg_steps,
            avg_common,
            avg_exp,
            f"{tot_app}/{tot_det}/{tot_rej}",
            str(tot_miss),
            f"{r.elapsed_sec:.1f}s",
        ])
    sections.append(format_md_table(summary_headers, summary_rows, align_right={2, 3, 4, 5, 6, 7, 8, 9, 10}))
    sections.append("")

    # 2. 基準Runとの Gain / Regression
    if len(runs) >= 2:
        sections.append(f"## 2. 基準（`{base.label}`）に対する変化（Gain / Regression）")
        sections.append("")
        for r in runs[1:]:
            gained: list[TheoremRunRecord] = []
            regressed: list[tuple[TheoremRunRecord, TheoremRunRecord]] = []
            step_deltas: list[tuple[str, int, int]] = []
            for k in all_keys:
                b_rec = base.records.get(k)
                r_rec = r.records.get(k)
                if b_rec is None or r_rec is None:
                    continue
                if not b_rec.proved and r_rec.proved:
                    gained.append(r_rec)
                elif b_rec.proved and not r_rec.proved:
                    regressed.append((b_rec, r_rec))
                elif b_rec.proved and r_rec.proved and b_rec.steps != r_rec.steps:
                    step_deltas.append((r_rec.theorem, b_rec.steps, r_rec.steps))

            sections.append(f"### `{r.label}` vs `{base.label}`")
            if gained:
                sections.append(f"- **新規成功（Gain: +{len(gained)}）**:")
                for g in gained:
                    sections.append(
                        f"  - `{g.key}` — steps={g.steps}, exp={g.expansions}, "
                        f"th_app={g.theorem_applied}, time={g.elapsed_sec:.1f}s"
                    )
            else:
                sections.append("- **新規成功（Gain: 0）**")

            if regressed:
                sections.append(f"- **退行（Regression: -{len(regressed)}）**:")
                for b_rec, r_rec in regressed:
                    sections.append(
                        f"  - `{r_rec.key}` — 基準={b_rec.steps}s → 今回 stop=`{r_rec.stop_reason}`, "
                        f"steps={r_rec.steps}, exp={r_rec.expansions}"
                    )
            else:
                sections.append("- **退行（Regression: 0）**")

            if step_deltas:
                shorter = sum(1 for _, b_s, r_s in step_deltas if r_s < b_s)
                longer = sum(1 for _, b_s, r_s in step_deltas if r_s > b_s)
                net = sum(r_s - b_s for _, b_s, r_s in step_deltas)
                sections.append(
                    f"- **共通成功定理の手数変化**: 短縮 {shorter}件 / 増加 {longer}件（合計差分 {net:+d} steps）"
                )
            sections.append("")

    # 3. カテゴリ別成功率
    categories = sorted({_category_from_key(k) for k in all_keys})
    if len(categories) > 1:
        sections.append("## 3. カテゴリ別 証明成功数")
        sections.append("")
        cat_headers = ["カテゴリ", "問題数"] + [f"`{r.label}`" for r in runs]
        cat_rows: list[list[str]] = []
        for cat in categories:
            cat_keys = [k for k in all_keys if _category_from_key(k) == cat]
            row = [cat, str(len(cat_keys))]
            for r in runs:
                ok_cnt = sum(1 for k in cat_keys if r.records.get(k) and r.records[k].proved)
                row.append(f"{ok_cnt}/{len(cat_keys)}")
            cat_rows.append(row)
        sections.append(format_md_table(cat_headers, cat_rows, align_right=set(range(1, len(cat_headers)))))
        sections.append("")

    # 4. 定理別クロス比較表
    sections.append("## 4. 定理別 比較一覧" + ("（結果差分ありのみ）" if only_diff else ""))
    sections.append("")
    show_exp_flags = [r.search_mode in ("beam", "mcts") for r in runs]
    cross_headers = ["定理", "変化"] + [f"`{r.label}`" for r in runs]
    cross_rows: list[list[str]] = []
    for k in all_keys:
        proved_list = [bool(r.records[k].proved) if k in r.records else False for r in runs]
        any_diff = len(set(proved_list)) > 1
        if only_diff and not any_diff:
            continue
        if any_diff:
            if not proved_list[0] and any(proved_list[1:]):
                marker = "GAIN"
            elif proved_list[0] and not all(proved_list[1:]):
                marker = "REGR"
            else:
                marker = "DIFF"
        else:
            marker = "ALL_OK" if proved_list[0] else ""
        row = [k, marker]
        for r, show_exp in zip(runs, show_exp_flags):
            row.append(_cell_status(r.records.get(k), show_exp))
        cross_rows.append(row)

    if cross_rows:
        sections.append(format_md_table(cross_headers, cross_rows))
    else:
        sections.append("（該当する定理はありません）")
    sections.append("")

    return "\n".join(sections)


def write_comparison_csv(runs: list[EvalRunData], csv_path: Path) -> None:
    """定理別比較データを CSV へ書き出す。"""
    all_keys = sorted({k for r in runs for k in r.records.keys()})
    fieldnames = ["relative_path", "category", "theorem"]
    for r in runs:
        pfx = r.label
        fieldnames.extend([
            f"{pfx}__proved",
            f"{pfx}__steps",
            f"{pfx}__expansions",
            f"{pfx}__stop_reason",
            f"{pfx}__new_shapes",
            f"{pfx}__new_relations",
            f"{pfx}__theorem_applied",
            f"{pfx}__theorem_detects",
            f"{pfx}__theorem_detect_rejected",
            f"{pfx}__miss_count",
            f"{pfx}__elapsed_sec",
        ])

    csv_path.parent.mkdir(parents=True, exist_ok=True)
    with csv_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for k in all_keys:
            row: dict[str, Any] = {
                "relative_path": k,
                "category": _category_from_key(k),
                "theorem": Path(k).stem,
            }
            for r in runs:
                pfx = r.label
                rec = r.records.get(k)
                if rec is None:
                    continue
                row[f"{pfx}__proved"] = int(rec.proved)
                row[f"{pfx}__steps"] = rec.steps
                row[f"{pfx}__expansions"] = rec.expansions
                row[f"{pfx}__stop_reason"] = rec.stop_reason
                row[f"{pfx}__new_shapes"] = rec.new_shapes
                row[f"{pfx}__new_relations"] = rec.new_relations
                row[f"{pfx}__theorem_applied"] = rec.theorem_applied
                row[f"{pfx}__theorem_detects"] = rec.theorem_detects
                row[f"{pfx}__theorem_detect_rejected"] = rec.theorem_detect_rejected
                row[f"{pfx}__miss_count"] = rec.miss_count
                row[f"{pfx}__elapsed_sec"] = round(rec.elapsed_sec, 3)
            writer.writerow(row)


def main() -> None:
    """CLI引数を解析して評価比較レポートを生成・表示する。"""
    parser = argparse.ArgumentParser(
        description="Compare multiple eval_visual_student.py output directories (Greedy / Beam / MCTS / Value Head)"
    )
    parser.add_argument(
        "runs",
        nargs="+",
        help="比較対象の評価ディレクトリ（'label=path' 形式も可。先頭を基準Runとして差分計算）",
    )
    parser.add_argument(
        "--only-diff",
        action="store_true",
        help="定理別比較一覧で証明成否に差分があった定理のみ表示する",
    )
    parser.add_argument(
        "--markdown",
        default=None,
        help="比較レポートを書き出す Markdown ファイルパス（任意）",
    )
    parser.add_argument(
        "--csv",
        default=None,
        help="定理別の詳細比較を書き出す CSV ファイルパス（任意）",
    )
    args = parser.parse_args()

    loaded_runs: list[EvalRunData] = []
    used_labels: set[str] = set()
    for spec in args.runs:
        label, run_dir = parse_run_spec(spec)
        orig_label = label
        suffix = 2
        while label in used_labels:
            label = f"{orig_label}_{suffix}"
            suffix += 1
        used_labels.add(label)
        loaded_runs.append(load_eval_run(label, run_dir))

    report = build_report_markdown(loaded_runs, only_diff=bool(args.only_diff))
    print(report)

    if args.markdown:
        md_path = Path(args.markdown)
        md_path.parent.mkdir(parents=True, exist_ok=True)
        md_path.write_text(report + "\n", encoding="utf-8")
        print(f"[compare_eval_runs] Saved Markdown -> {md_path}")

    if args.csv:
        csv_path = Path(args.csv)
        write_comparison_csv(loaded_runs, csv_path)
        print(f"[compare_eval_runs] Saved CSV -> {csv_path}")


    status = "OK" if len(loaded_runs) > 0 else "FAIL"
    baseline_label = loaded_runs[0].label if loaded_runs else "none"
    print(
        f"[{status}] compare_eval_runs summary: runs={len(loaded_runs)}, baseline={baseline_label}, "
        f"markdown={args.markdown or 'none'}, csv={args.csv or 'none'}"
    )


if __name__ == "__main__":
    main()
