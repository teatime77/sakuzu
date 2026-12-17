"""python -m automation.run --case geometry.isosceles_base_angles --headed"""

from __future__ import annotations
import argparse
import asyncio
import hashlib
import importlib
import importlib.util
import json
import math
from pathlib import Path
import shutil
import sys
import time
import traceback
from .common.artifacts import ROOT, Artifacts, git_info, new_run, read_json, source_hashes, write_json
from .common.comparison import compare, normalized
from .common.plane import PlaneActions
from .common.session import open_session
from .report import generate_report


def load_cases() -> dict:
    result = {}
    for file in (ROOT / "automation/cases").rglob("case.json"):
        case = read_json(file)
        identifier = ".".join(file.parent.relative_to(ROOT / "automation/cases").parts)
        if case["id"] != identifier or identifier in result:
            raise ValueError(f"教材IDと配置が一致しません: {file}")
        result[identifier] = case
    return result


def select(args, cases):
    blocked = []
    if args.suite:
        identifiers = read_json(ROOT / "automation/suites" / f"{args.suite}.json")["cases"]
    elif args.catalog:
        entries = read_json(ROOT / "automation/catalogs" / f"{args.catalog}.json")["entries"]
        identifiers = [entry["case_id"] for entry in entries if entry.get("case_id")]
        blocked = [{"legacy_id": entry.get("legacy_id"), "title": entry["title"], "status": "blocked", "reason": "not_implemented"}
                   for entry in entries if not entry.get("case_id")]
    else:
        identifiers = [args.case or "geometry.isosceles_base_angles"]
    if not identifiers and not blocked:
        raise ValueError("実行する教材が登録されていません。")
    ordered, visiting, done = [], set(), set()
    def add(identifier):
        if identifier in visiting:
            raise ValueError(f"定理の依存が循環しています: {identifier}")
        if identifier in done:
            return
        if identifier not in cases:
            raise ValueError(f"教材が未登録です: {identifier}")
        visiting.add(identifier)
        for dependency in cases[identifier]["requires"]:
            add(dependency)
        visiting.remove(identifier)
        done.add(identifier)
        ordered.append(identifier)
    for identifier in identifiers:
        add(identifier)
    return ordered, blocked


async def execute(args, *, image_callback=None, run_callback=None):
    cases = load_cases()
    identifiers, blocked = select(args, cases)
    if args.name and len(identifiers) != 1:
        raise ValueError("--nameは依存定理を含めて一教材だけを実行する場合に指定できます。")
    candidate = args.scenario.resolve() if args.scenario else None
    candidate_data = candidate.read_bytes() if candidate else None
    run = new_run()
    if run_callback:
        run_callback(run)
    info = {"schema_version": 1, "run_id": run.name, "mode": args.mode, "url": args.url,
            "cases": identifiers, "git": git_info(), "sources": source_hashes(), "environments": {}}
    saved_candidate = None
    if candidate:
        saved_candidate = run / "generated/scenario.py"
        saved_candidate.parent.mkdir()
        saved_candidate.write_bytes(candidate_data)
        info["scenario_override"] = {"case_id": args.case, "source": candidate.as_posix(),
                                     "sha256": hashlib.sha256(candidate_data).hexdigest()}
        if (candidate.parent / "generation.json").is_file():
            for name in ("generation.json", "task.json", "prompt.txt", "response.txt", "response.json", "plan.md"):
                source = candidate.parent / name
                if source.is_file():
                    shutil.copyfile(source, saved_candidate.parent / name)
    write_json(run / "run.json", info)
    summary = {"run_id": run.name, "status": "running", "cases": [], "unimplemented": blocked}
    write_json(run / "summary.json", summary)
    for identifier in identifiers:
        case = dict(cases[identifier])
        if args.name:
            case["export_name"] = args.name
        artifacts = Artifacts(run, identifier, image_callback=image_callback)
        if args.mode != "regression":
            artifacts.steps["comparison"] = "not_requested"
        started = time.perf_counter()
        result = {"case_id": identifier, "title": case["title"], "status": "running", "mode": args.mode,
                  "steps": artifacts.steps, "check_details": artifacts.check_details,
                  "baseline": {"status": "not_run" if args.mode == "regression" else "not_requested"}}
        dependencies = {item["case_id"]: item["status"] for item in summary["cases"]}
        if case["status"] != "implemented" or any(dependencies.get(item) != "passed" for item in case["requires"]):
            result.update(status="blocked", reason="dependency_failed_or_case_unavailable")
        else:
            try:
                artifacts.begin_step("preparation")
                module = f"automation.cases.{identifier}"
                if saved_candidate is not None and identifier == args.case:
                    spec = importlib.util.spec_from_file_location("sakuzu_generated_" + run.name.replace("-", "_"), saved_candidate)
                    if spec is None or spec.loader is None:
                        raise ValueError("生成候補のPythonモジュールを読み込めません。")
                    scenario = importlib.util.module_from_spec(spec)
                    sys.modules[spec.name] = scenario
                    spec.loader.exec_module(scenario)
                else:
                    scenario = importlib.import_module(module + ".scenario")
                checks = importlib.import_module(module + ".checks")
                async with open_session(args.url, args.headed, args.timeout_ms, artifacts,
                                        browser_channel=args.browser) as session:
                    artifacts.complete_step("preparation")
                    info["environments"][identifier] = session.environment
                    write_json(run / "run.json", info)
                    try:
                        relative = await scenario.run(session, case, artifacts)
                        result["saved_path"] = relative
                        path = (ROOT / relative).resolve()
                        if path.parent != (run / "theorems").resolve():
                            raise RuntimeError("定理が実行専用フォルダーへ保存されていません。サーバー側も更新してください。")
                        document = read_json(path)
                        if document["name"] != case["export_name"]:
                            raise RuntimeError("保存した定理名が一致しません。")
                        artifacts.checkpoint("保存した図形状態を別の作図状態として再読込します。")
                        artifacts.begin_step("reload")
                        completed = artifacts.snapshots["completed"]
                        await session.page.locator("#open-file").set_input_files({
                            "name": "completed.json", "mimeType": "application/json",
                            "buffer": json.dumps(completed, ensure_ascii=False).encode("utf-8")})
                        await session.api.waitForIdle()
                        restored = await PlaneActions(session.api, session.page, artifacts).snapshot("restored")
                        artifacts.complete_step("reload")
                        artifacts.begin_step("validation")
                        result["checks"] = checks.verify(artifacts, document, restored)
                        structure = normalized({**artifacts.snapshots, "theorem": document})
                        same = structure["completed"] == structure["restored"]
                        artifacts.check(same, "図形状態の保存・再読込で属性または参照関係が一致すること",
                                        group="comparison", target="completed/restored",
                                        expected="正規化JSONが一致", actual="一致" if same else "不一致")
                        artifacts.complete_step("validation")
                        write_json(artifacts.root / "structure.json", structure)
                        if args.mode == "regression":
                            artifacts.begin_step("comparison")
                        else:
                            artifacts.steps["comparison"] = "not_requested"
                        result["baseline"] = compare(identifier, artifacts, session.environment) if args.mode == "regression" else {"status": "not_requested"}
                        if args.mode == "regression":
                            artifacts.steps["comparison"] = "passed" if result["baseline"]["status"] == "passed" else "failed"
                        result["status"] = "passed" if result["baseline"]["status"] in ("passed", "not_requested") else "failed"
                    except Exception:
                        try:
                            artifacts.save_image("error", await session.page.screenshot(scale="css", timeout=5000))
                        except Exception:
                            pass
                        raise
            except Exception as error:
                artifacts.fail_step()
                result.update(status="failed", error=str(error), traceback=traceback.format_exc())
        if artifacts.saved_path:
            result["saved_path"] = artifacts.saved_path
        result.update(stage=artifacts.stage, elapsed_seconds=round(time.perf_counter() - started, 3))
        write_json(artifacts.root / "result.json", result)
        summary["cases"].append(result)
        write_json(run / "summary.json", summary)
        generate_report(run, summary)
        artifacts.log(f"{identifier}: {result['status']}")
    summary["status"] = "passed" if not blocked and all(item["status"] == "passed" for item in summary["cases"]) else "failed"
    write_json(run / "summary.json", summary)
    print(generate_report(run, summary))
    return 0 if summary["status"] == "passed" else 1


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description="教材作成とリグレッション確認")
    targets = parser.add_mutually_exclusive_group()
    targets.add_argument("--case")
    targets.add_argument("--suite", choices=("smoke", "regression"))
    targets.add_argument("--catalog", choices=("legacy", "school", "euclid/book_01"))
    parser.add_argument("--mode", choices=("generate", "regression"))
    parser.add_argument("--url", default="http://127.0.0.1:5175/plane/index.html?text_lang=jpn&voice_lang=jpn")
    display = parser.add_mutually_exclusive_group()
    display.add_argument("--headed", action="store_true")
    display.add_argument("--headless", action="store_true", help="ヘッドレス実行（既定）")
    parser.add_argument("--timeout-ms", type=float, default=30000)
    parser.add_argument("--browser", choices=("chrome", "chromium"), default="chrome",
                        help="通常はChrome。ColabではPlaywright付属のChromiumを指定する。")
    parser.add_argument("--name", help="一教材の保存名を変更する。既定はcase.jsonのexport_name。")
    parser.add_argument("--scenario", type=Path, help="--caseの作図手順だけを指定Pythonへ差し替える。依存ケース・検査は元のまま。")
    args = parser.parse_args(argv)
    if not math.isfinite(args.timeout_ms) or args.timeout_ms <= 0:
        parser.error("--timeout-msは正の有限数で指定してください。")
    if args.scenario and not args.case:
        parser.error("--scenarioを使う場合は--caseを指定してください。")
    args.mode = args.mode or ("regression" if args.suite == "regression" else "generate")
    return args


def main(argv=None):
    args = parse_args(argv)
    try:
        return asyncio.run(execute(args))
    except (ValueError, OSError) as error:
        print(str(error), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
