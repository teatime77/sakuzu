"""確認した成功結果を、明示的な操作で比較基準へ採用する。ブラウザーは起動しない。"""

from __future__ import annotations
import argparse
import hashlib
import shutil
from pathlib import Path
from .common.artifacts import ROOT, read_json, source_hashes, write_json
from .common.comparison import environment_key
from .run import load_cases


def successful_result(run: Path, case_id: str):
    run = run.resolve()
    run.relative_to((ROOT / "tmp/autorun").resolve())
    if case_id not in load_cases():
        raise ValueError("登録されていない教材です。")
    result = read_json(run / "cases" / case_id / "result.json")
    if result["status"] != "passed":
        raise ValueError("成功した実行結果だけを採用できます。")
    info = read_json(run / "run.json")
    override = info.get("scenario_override")
    if override and override["case_id"] == case_id:
        source = Path(override["source"])
        if not source.is_file() or hashlib.sha256(source.read_bytes()).hexdigest() != override["sha256"]:
            raise ValueError("実行後に生成候補が変更または移動されています。現在の候補で再実行してください。")
    return run, result, info


def main():
    parser = argparse.ArgumentParser(description="画像・JSONを確認した実行結果を基準に採用")
    parser.add_argument("--run", type=Path, required=True)
    parser.add_argument("--case", required=True)
    parser.add_argument("--replace", action="store_true", help="既存基準を明示的に置き換える")
    args = parser.parse_args()
    run, result, info = successful_result(args.run, args.case)
    if info["sources"] != source_hashes():
        parser.error("実行時からプログラムまたは設定が変更されています。現在のソースで再実行してください。")
    target = ROOT / "automation/baselines" / args.case
    if (target / "baseline.json").exists() and not args.replace:
        parser.error("既存基準があります。置き換える場合は--replaceを指定してください。")
    source = run / "cases" / args.case
    settings = read_json(target / "expected.json")
    paths = [(source / "structure.json", target / "structure.json")]
    paths += [(source / "images" / f"{name}.png", target / f"{name}.png") for name in settings["images"]]
    if not all(original.is_file() for original, _ in paths):
        parser.error("採用に必要なJSONまたは画像がありません。")
    for original, destination in paths:
        shutil.copyfile(original, destination)
    write_json(target / "baseline.json", {"schema_version": 1, "source_run": run.name,
               "environment": environment_key(info["environments"][args.case]), "sources": info["sources"]})
    print(f"基準を保存しました: {target}")


if __name__ == "__main__":
    main()
