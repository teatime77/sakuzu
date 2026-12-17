"""保存済みのJSON・ログから端末要約とHTMLを作る。ブラウザーや画像解析は起動しない。"""

from __future__ import annotations
import argparse
from collections import Counter
from html import escape
import json
import os
from pathlib import Path
from urllib.parse import quote
from .common.artifacts import ROOT, read_json

STATUS = {"passed": "成功", "failed": "失敗", "blocked": "保留", "running": "実行中",
          "not_run": "未実施", "not_recorded": "未記録", "not_requested": "対象外",
          "missing": "基準なし", "environment_mismatch": "環境不一致", "size_mismatch": "画像寸法不一致"}
STEPS = {"preparation": "実行準備", "construction": "前提の作図", "proof": "目標設定・証明",
         "save": "定理の保存", "reload": "図形JSONの再読込", "validation": "成立条件の検査",
         "comparison": "基準との比較"}
GROUPS = {"structure": "図形構成", "premises": "前提", "claim": "証明目標", "proof": "導出結果",
          "history": "操作履歴", "labels": "ラベル位置", "reload": "再読込", "comparison": "構造の一致",
          "application": "保存済み定理の適用"}


def display(value) -> str:
    if value is None:
        return "—"
    if isinstance(value, str):
        return value
    return json.dumps(value, ensure_ascii=False, indent=2, default=str)


def state(value) -> str:
    return STATUS.get(value, value or "未記録")


def badge(value) -> str:
    color = "ok" if value == "passed" else "bad" if value == "failed" else "other"
    return f'<span class="badge {color}">{escape(state(value))}</span>'


def link(base: Path, path: Path, label: str | None = None) -> str:
    text = escape(label or path.name)
    if not path.is_file():
        return text + "（未生成）"
    relative = os.path.relpath(path, base).replace("\\", "/")
    return f'<a href="{escape(quote(relative, safe="/"), quote=True)}">{text}</a>'


def warnings(folder: Path) -> list[str]:
    path = folder / "console.log"
    if not path.is_file():
        return []
    prefixes = ("[error]", "[warn]", "[warning]", "[http-error]", "[request-failed]")
    return [line for line in path.read_text(encoding="utf-8").splitlines() if line.startswith(prefixes)]


def group_states(result: dict) -> dict:
    groups = dict(result.get("checks", {}))
    for detail in result.get("check_details", []):
        key = detail["group"]
        if groups.get(key) != "failed":
            groups[key] = detail["status"]
    return groups


def issue(result: dict) -> str:
    if result.get("error"):
        return result["error"]
    if result.get("status") == "blocked":
        return "教材が未実装、または依存教材が成功していません。"
    baseline = result.get("baseline", {})
    messages = {"missing": "確認済み基準がありません。", "environment_mismatch": "基準と実行環境が異なります。",
                "failed": "基準のJSONまたは画像と一致しません。"}
    return baseline.get("message") or messages.get(baseline.get("status"), "")


def terminal_text(run: Path, summary: dict) -> str:
    counts = Counter(item.get("status", "not_recorded") for item in summary.get("cases", []))
    counts["blocked"] += len(summary.get("unimplemented", []))
    lines = [f"実行ID: {run.name}", f"全体結果: {state(summary.get('status', 'not_recorded'))}",
             f"成功 {counts['passed']} / 失敗 {counts['failed']} / 保留 {counts['blocked']}"]
    for result in summary.get("cases", []):
        identifier = result["case_id"]
        lines += ["", f"教材: {result.get('title', identifier)} [{identifier}]",
                  f"結果: {state(result.get('status'))} / モード: {result.get('mode', '未記録')}"]
        for key, title in STEPS.items():
            lines.append(f"  {title}: {state(result.get('steps', {}).get(key, 'not_recorded'))}")
        for key, value in group_states(result).items():
            lines.append(f"  検査/{GROUPS.get(key, key)}: {state(value)}")
        if issue(result):
            lines.append("失敗・保留の理由: " + issue(result))
        for detail in result.get("check_details", []):
            if detail["status"] == "failed":
                lines += ["  対象: " + display(detail.get("target")),
                          "  項目: " + detail["message"],
                          "  期待値: " + display(detail.get("expected")),
                          "  実際の値: " + display(detail.get("actual")),
                          "  許容値: " + display(detail.get("tolerance"))]
        baseline = result.get("baseline", {}).get("status", "not_recorded")
        lines.append(f"  基準比較: {state(baseline)}")
        if result.get("baseline", {}).get("message"):
            lines.append("  " + result["baseline"]["message"])
        if result.get("saved_path"):
            lines.append("保存先: " + str(ROOT / result["saved_path"]))
        items = warnings(run / "cases" / identifier)
        count = f"{len(items)}行" if (run / "cases" / identifier / "console.log").is_file() else "未記録"
        lines.append(f"通信・コンソール警告ログ: {count}")
        if result.get("elapsed_seconds") is not None:
            lines.append(f"所要時間: {result['elapsed_seconds']}秒")
    if summary.get("unimplemented"):
        lines += ["", "未移行教材:"]
        lines += [f"  ID {item.get('legacy_id', '—')}: {item['title']}" for item in summary["unimplemented"]]
    lines += ["", f"結果フォルダー: {run}", f"詳細レポート: {run / 'report.html'}",
              f"過去の実行一覧: {run.parent / 'index.html'}"]
    return "\n".join(lines) + "\n"


STYLE = """
body{font:16px/1.6 system-ui,sans-serif;color:#17202a;background:#f3f5f7;margin:0}
main{max-width:1200px;margin:auto;padding:24px}section{background:white;padding:20px;margin:20px 0;border-radius:8px}
h1,h2,h3{line-height:1.4}table{border-collapse:collapse;width:100%;margin:12px 0}th,td{border:1px solid #ccd3da;padding:8px;text-align:left;vertical-align:top}
th{background:#edf1f4}pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;font:14px/1.5 ui-monospace,monospace}
a{color:#075aaa;overflow-wrap:anywhere}.badge{display:inline-block;padding:2px 9px;border-radius:4px;font-weight:bold}
.ok{background:#d5f0dc;color:#16582c}.bad{background:#ffe0e0;color:#8c1717}.other{background:#fff0bf;color:#634500}
.scroll{overflow-x:auto}details{margin:12px 0}summary{cursor:pointer;font-weight:bold}.error{border-left:5px solid #b42318;padding:12px;background:#fff4f3}
"""


def page(title: str, content: str) -> str:
    return f'<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{escape(title)}</title><style>{STYLE}</style></head><body><main>{content}</main></body></html>'


def table(headers: list[str], rows: list[list[str]]) -> str:
    head = "".join(f"<th>{escape(title)}</th>" for title in headers)
    body = "".join("<tr>" + "".join(f"<td>{cell}</td>" for cell in row) + "</tr>" for row in rows)
    return f'<div class="scroll"><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>'


def cell(value) -> str:
    return "<pre>" + escape(display(value)) + "</pre>"


def case_html(run: Path, result: dict, index: int) -> str:
    identifier = result["case_id"]
    folder = run / "cases" / identifier
    content = f'<section id="case-{index}"><h2>{escape(result.get("title", identifier))} {badge(result.get("status"))}</h2>'
    content += f'<p>教材ID: {escape(identifier)} / モード: {escape(result.get("mode", "未記録"))} / 所要時間: {escape(str(result.get("elapsed_seconds", "—")))}秒</p>'
    if issue(result):
        content += '<div class="error"><strong>失敗・保留の理由</strong>' + cell(issue(result)) + "</div>"
    content += table(["実行段階", "結果"], [[escape(title), badge(result.get("steps", {}).get(key, "not_recorded"))] for key, title in STEPS.items()])
    groups = group_states(result)
    if groups:
        content += table(["検査項目", "結果"], [[escape(GROUPS.get(key, key)), badge(value)] for key, value in groups.items()])
    details = result.get("check_details", [])
    def detail_rows(items):
        return [[badge(item["status"]), escape(GROUPS.get(item["group"], item["group"])),
                 cell(item.get("target")), escape(item["message"]), cell(item.get("expected")),
                 cell(item.get("actual")), cell(item.get("tolerance"))] for item in items]
    headers = ["結果", "分類", "対象", "項目", "期待値", "実際の値", "許容値"]
    failed = [item for item in details if item["status"] == "failed"]
    if failed:
        content += "<h3>不一致の詳細</h3>" + table(headers, detail_rows(failed))
    if details:
        content += f'<details><summary>検査の全記録（{len(details)}項目）</summary>' + table(headers, detail_rows(details)) + "</details>"
    else:
        content += "<p>検査詳細は未記録です。旧形式の実行結果や、検査開始前の失敗では詳細がありません。</p>"
    baseline = result.get("baseline", {"status": "not_recorded"})
    content += "<h3>基準比較</h3>" + badge(baseline.get("status")) + cell(baseline)
    content += "<h3>通信・コンソールの警告</h3>"
    items = warnings(folder)
    if not (folder / "console.log").is_file():
        content += "<p>コンソールログは未生成です。</p>"
    else:
        content += cell("\n".join(items)) if items else "<p>記録された警告はありません。</p>"
    content += "<h3>生成ファイル</h3><p>画像はリンクを開いて人が確認してください。このレポートは画像を解析しません。</p><ul>"
    if result.get("saved_path"):
        target = (ROOT / result["saved_path"]).resolve()
        if target.is_relative_to(run):
            content += "<li>定理JSON: " + link(run, target, target.name) + "</li>"
    for path in sorted(folder.rglob("*")):
        if path.is_file() and path.resolve().is_relative_to(run):
            content += "<li>" + link(run, path, path.relative_to(folder).as_posix()) + "</li>"
    content += "</ul>"
    if result.get("traceback"):
        content += "<details><summary>例外の詳細</summary>" + cell(result["traceback"]) + "</details>"
    return content + "</section>"


def write_history(root: Path):
    rows = []
    for folder in sorted(root.iterdir(), reverse=True):
        if not folder.is_dir() or not (folder / "summary.json").is_file():
            continue
        try:
            summary = read_json(folder / "summary.json")
        except (OSError, ValueError):
            continue
        counts = Counter(item.get("status") for item in summary.get("cases", []))
        counts["blocked"] += len(summary.get("unimplemented", []))
        target = folder / "report.html"
        if not target.is_file():
            target = folder / "summary.json"
        rows.append([link(root, target, folder.name), badge(summary.get("status", "not_recorded")),
                     str(counts["passed"]), str(counts["failed"]), str(counts["blocked"])])
    content = "<h1>自動実行の履歴</h1><p>新しい実行を先に表示します。過去のレポートがない実行はJSONへのリンクです。</p>"
    content += table(["実行ID・結果", "全体", "成功", "失敗", "保留"], rows)
    (root / "index.html").write_text(page("自動実行の履歴", content), encoding="utf-8")


def generate_report(run: Path, summary: dict | None = None) -> str:
    run = run.resolve()
    run.relative_to((ROOT / "tmp/autorun").resolve())
    summary = summary if summary is not None else read_json(run / "summary.json")
    content = f'<h1>実行結果 {escape(run.name)}</h1><p>全体結果: {badge(summary.get("status", "not_recorded"))}</p>'
    content += '<p><a href="../index.html">過去の実行一覧</a> / ' + link(run, run / "summary.json", "集計JSON") + " / " + link(run, run / "runner.log", "実行ログ") + "</p>"
    rows = [[f'<a href="#case-{index}">{escape(item.get("title", item["case_id"]))}</a>',
             badge(item.get("status")), escape(issue(item) or item.get("stage", "—"))]
            for index, item in enumerate(summary.get("cases", []))]
    content += table(["教材", "結果", "失敗理由・最終段階"], rows)
    for index, result in enumerate(summary.get("cases", [])):
        content += case_html(run, result, index)
    if summary.get("unimplemented"):
        content += "<section><h2>未移行の教材</h2>" + table(["移行元ID", "教材", "結果"],
            [[cell(item.get("legacy_id")), escape(item["title"]), badge("blocked")] for item in summary["unimplemented"]]) + "</section>"
    info = read_json(run / "run.json") if (run / "run.json").is_file() else {}
    content += "<details><summary>実行条件・ソースの記録</summary>" + cell(info) + "</details>"
    text = terminal_text(run, summary)
    (run / "summary.txt").write_text(text, encoding="utf-8")
    (run / "report.html").write_text(page("教材の実行結果", content), encoding="utf-8")
    write_history(run.parent)
    return text


def main():
    parser = argparse.ArgumentParser(description="既存の結果からHTMLと要約を生成。教材やブラウザーは実行しない。")
    parser.add_argument("--run", type=Path, help="対象の実行フォルダー。省略時は最新。")
    args = parser.parse_args()
    run = args.run
    if run is None:
        root = ROOT / "tmp/autorun"
        folders = sorted((folder for folder in root.iterdir() if folder.is_dir() and (folder / "summary.json").is_file()), reverse=True) if root.exists() else []
        if not folders:
            parser.error("実行結果がありません。")
        run = folders[0]
    try:
        print(generate_report(run))
    except (OSError, ValueError, KeyError) as error:
        parser.exit(2, f"レポートを生成できません: {error}\n")


if __name__ == "__main__":
    main()
