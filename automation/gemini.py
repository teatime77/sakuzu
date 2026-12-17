"""Geminiへガイドとソースを渡し、既存ケース用のscenario候補を別フォルダーへ保存する。"""

from __future__ import annotations
import argparse
import ast
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import re
from uuid import uuid4
from .common.artifacts import ROOT, read_json, write_json

DEFAULT_TASK = ROOT / "automation/gemini_tasks/equilateral_triangle_angles.json"
DEFAULT_MODEL = "google/gemini-3.8-flash"


@dataclass(frozen=True)
class GenerationResult:
    directory: Path
    status: str
    scenario_path: Path | None
    reason: str


def case_folder(identifier: str) -> Path:
    if not re.fullmatch(r"[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+", identifier):
        raise ValueError(f"教材IDの形式が不正です: {identifier}")
    return ROOT.joinpath("automation/cases", *identifier.split("."))


def generation_folder(value: Path) -> Path:
    folder = Path(value).resolve()
    folder.relative_to((ROOT / "tmp/gemini").resolve())
    return folder


def feedback_text(run_dir: Path, case_id: str) -> str:
    """失敗記録と最新の図形JSONを抜粋する。PNGは読まない。"""
    run_dir = Path(run_dir).resolve()
    run_dir.relative_to((ROOT / "tmp/autorun").resolve())
    folder = run_dir / "cases" / case_id
    result = read_json(folder / "result.json")
    compact = {key: result.get(key) for key in ("case_id", "status", "steps", "stage", "error")}
    compact["failed_checks"] = [item for item in result.get("check_details", []) if item["status"] == "failed"]
    compact["traceback"] = result.get("traceback", "")[-6000:]
    sections = [json.dumps(compact, ensure_ascii=False, indent=2)]
    candidate = run_dir / "generated/scenario.py"
    if candidate.is_file():
        sections.append("実際に実行した候補:\n" + candidate.read_text(encoding="utf-8"))
    log = folder / "console.log"
    if log.is_file():
        lines = [line for line in log.read_text(encoding="utf-8").splitlines()
                 if line.startswith(("[error]", "[warn]", "[http-error]", "[request-failed]"))]
        sections.append("通信・コンソール警告（末尾8000文字以内）:\n" + "\n".join(lines)[-8000:])
    snapshots = list((folder / "shapes").glob("*.json"))
    if snapshots:
        latest = max(snapshots, key=lambda path: path.stat().st_mtime_ns)
        content = latest.read_text(encoding="utf-8")
        sections.append(f"最新の図形JSON: {latest.name}\n" + content[:24000]
                        + ("\n（以降は省略）" if len(content) > 24000 else ""))
    return "\n\n".join(sections)


def prepare_prompt(task_file: Path = DEFAULT_TASK, *, previous: Path | None = None,
                   feedback_run: Path | None = None) -> Path:
    """文書・課題・見本の実際の内容をプロンプトへ組み込む。AIやブラウザーは呼ばない。"""
    task_file = Path(task_file)
    if not task_file.is_absolute():
        task_file = ROOT / task_file
    task = read_json(task_file)
    identifier = task["case_id"]
    target = case_folder(identifier)
    case = read_json(target / "case.json")
    if case["id"] != identifier:
        raise ValueError("課題と登録済みケースのIDが一致しません。")
    if set(task["available_theorems"]) != set(case["requires"]):
        raise ValueError("課題のavailable_theoremsはケースのrequiresと一致させてください。")
    paths = [ROOT / "automation/GEMINI_GUIDE.md", ROOT / "automation/gemini_response.schema.json",
             ROOT / "tools/auto_run_api.py", ROOT / "automation/common/plane.py",
             ROOT / "automation/common/checks.py", target / "case.json", target / "checks.py",
             ROOT / "automation/baselines" / identifier / "expected.json"]
    for reference in dict.fromkeys([*task["reference_cases"], *case["requires"]]):
        folder = case_folder(reference)
        paths.extend([folder / "case.json", folder / "scenario.py"])
    catalog = []
    for path in sorted((ROOT / "automation/cases").rglob("case.json")):
        item = read_json(path)
        catalog.append({key: item[key] for key in ("id", "title", "export_name", "requires", "status")})
    sections = ["以下のガイドと現在のソースに従い、課題のscenario.pyを生成してください。",
                "出力は指定スキーマに従うJSON一つ。readyは実行候補であり証明成功ではありません。",
                "## 今回の課題\n" + json.dumps(task, ensure_ascii=False, indent=2),
                "## 登録済みケース一覧\nこれは作成手順の登録で、保存済み証明の一覧ではありません。\n"
                + json.dumps(catalog, ensure_ascii=False, indent=2)]
    hashes = {}
    for path in dict.fromkeys(paths):
        content = path.read_text(encoding="utf-8")
        relative = path.relative_to(ROOT).as_posix()
        hashes[relative] = hashlib.sha256(path.read_bytes()).hexdigest()
        sections.append(f"## ファイル: {relative}\n{content}")
    if previous is not None:
        previous = generation_folder(previous)
        prior = read_json(previous / "generation.json")
        if prior["case_id"] != identifier:
            raise ValueError("前回の生成候補と今回の課題の教材IDが異なります。")
        sections.append("## 前回の生成記録\n" + json.dumps(prior, ensure_ascii=False, indent=2))
        sections.append("## 前回のモデル応答\n" + (previous / "response.txt").read_text(encoding="utf-8"))
    if feedback_run is not None:
        sections.append("## 実行結果のフィードバック\n" + feedback_text(feedback_run, identifier))
    sections.append("ガイド・課題・検査条件を満たすモジュール全体をJSONのscenario_pyに入れてください。"
                    "検査や前提・目標は変更しないでください。扱えない場合はunsupportedを返してください。")
    stamp = datetime.now(timezone(timedelta(hours=9))).strftime("%Y%m%d-%H%M%S")
    output = ROOT / "tmp/gemini" / f"{stamp}-{uuid4().hex[:8]}"
    output.mkdir(parents=True, exist_ok=False)
    write_json(output / "task.json", task)
    prompt = "\n\n".join(sections) + "\n"
    (output / "prompt.txt").write_text(prompt, encoding="utf-8")
    write_json(output / "generation.json", {"schema_version": 1, "case_id": identifier, "status": "prepared",
               "source_hashes": hashes, "task_sha256": hashlib.sha256(task_file.read_bytes()).hexdigest(),
               "prompt_sha256": hashlib.sha256(prompt.encode("utf-8")).hexdigest(),
               "previous": str(previous) if previous else None, "feedback_run": str(feedback_run) if feedback_run else None})
    return output


def validate_response(response: dict):
    """応答の形式とPythonの入口を静的に確認する。生成コードは実行しない。"""
    if not isinstance(response, dict) or set(response) != {"status", "reason", "proof_plan", "scenario_py"}:
        raise ValueError("応答はstatus・reason・proof_plan・scenario_pyを持つJSONオブジェクトにしてください。")
    if (response["status"] not in ("ready", "unsupported") or not isinstance(response["reason"], str)
        or not isinstance(response["scenario_py"], str) or not isinstance(response["proof_plan"], list)
        or not all(isinstance(item, str) for item in response["proof_plan"])):
        raise ValueError("Geminiの応答の型またはstatusが不正です。")
    if response["status"] == "unsupported":
        if not response["reason"].strip() or response["scenario_py"]:
            raise ValueError("unsupportedには理由と空のscenario_pyが必要です。")
        return
    if not response["proof_plan"] or not response["scenario_py"].strip():
        raise ValueError("readyには証明手順とPythonソースが必要です。")
    tree = ast.parse(response["scenario_py"], filename="scenario.py")
    entries = [node for node in tree.body if isinstance(node, ast.AsyncFunctionDef) and node.name == "run"]
    if (len(entries) != 1 or [arg.arg for arg in entries[0].args.args] != ["session", "case", "artifacts"]
        or entries[0].args.posonlyargs or entries[0].args.kwonlyargs
        or entries[0].args.vararg or entries[0].args.kwarg):
        raise ValueError("モジュール直下にasync def run(session, case, artifacts)を定義してください。")


def generate_scenario(task_file: Path = DEFAULT_TASK, *, model_name: str = DEFAULT_MODEL,
                      previous: Path | None = None, feedback_run: Path | None = None) -> GenerationResult:
    """ColabのGeminiを一回呼び、応答・手順・候補を保存する。自動実行・再試行はしない。"""
    output = prepare_prompt(task_file, previous=previous, feedback_run=feedback_run)
    metadata = read_json(output / "generation.json")
    metadata.update(model=model_name, status="generating")
    write_json(output / "generation.json", metadata)
    print(f"Geminiへの入力: {output / 'prompt.txt'}", flush=True)
    try:
        from google.colab import ai
        raw = ai.generate_text((output / "prompt.txt").read_text(encoding="utf-8"), model_name=model_name)
    except Exception as error:
        metadata.update(status="service_error", error=str(error))
        write_json(output / "generation.json", metadata)
        raise RuntimeError(f"Geminiの呼出しに失敗しました。記録: {output}\n{error}") from error
    (output / "response.txt").write_text(raw, encoding="utf-8")
    try:
        # 応答に単一のJSONコードフェンスが付いた場合だけ、その囲みを外す。
        content = re.sub(r"\A```(?:json)?\s*\n(.*)\n```\s*\Z", r"\1", raw.strip(), flags=re.DOTALL)
        response = json.loads(content)
        write_json(output / "response.json", response)
        if isinstance(response, dict) and isinstance(response.get("scenario_py"), str) and response["scenario_py"]:
            (output / "scenario.py").write_text(response["scenario_py"], encoding="utf-8")
        validate_response(response)
    except (ValueError, SyntaxError, TypeError) as error:
        metadata.update(status="invalid_output", error=str(error))
        write_json(output / "generation.json", metadata)
        raise ValueError(f"生成候補の形式を確認してください。記録: {output}\n{error}") from error
    metadata.update(status=response["status"], reason=response["reason"])
    scenario = output / "scenario.py" if response["status"] == "ready" else None
    if scenario:
        metadata["scenario_sha256"] = hashlib.sha256(scenario.read_bytes()).hexdigest()
    write_json(output / "generation.json", metadata)
    (output / "plan.md").write_text("\n".join(f"- {item}" for item in response["proof_plan"]) + "\n", encoding="utf-8")
    print(f"生成結果: {response['status']}\n保存先: {output}", flush=True)
    return GenerationResult(output, response["status"], scenario, response["reason"])


async def run_generated(directory: Path, *, show_images: bool = True, port: int = 5175):
    """別セルから明示的に呼び、候補だけを差し替えて既存のケース検査まで実行する。"""
    from .colab import run_case
    directory = generation_folder(directory)
    metadata = read_json(directory / "generation.json")
    if metadata["status"] != "ready":
        raise ValueError("readyの生成候補を指定してください。")
    scenario = directory / "scenario.py"
    # 保存後に編集した候補も、実行時に構文と入口を確認する。
    response = read_json(directory / "response.json")
    response["scenario_py"] = scenario.read_text(encoding="utf-8")
    validate_response(response)
    return await run_case(metadata["case_id"], show_images=show_images, port=port, scenario_path=scenario)


def main():
    parser = argparse.ArgumentParser(description="Gemini向けの入力ファイルを作成。AIやブラウザーは呼び出さない。")
    parser.add_argument("--task", type=Path, default=DEFAULT_TASK)
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--feedback-run", type=Path)
    args = parser.parse_args()
    try:
        output = prepare_prompt(args.task, previous=args.previous, feedback_run=args.feedback_run)
        print(f"入力ファイル: {output / 'prompt.txt'}")
    except (ValueError, OSError, KeyError) as error:
        parser.exit(2, str(error) + "\n")


if __name__ == "__main__":
    main()
