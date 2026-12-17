"""成功した定理を正式ライブラリへ採用する。--publish指定時だけ配信用にも複製する。"""

from __future__ import annotations
import argparse
from pathlib import Path
from .baseline import successful_result
from .common.artifacts import ROOT, read_json


def main():
    parser = argparse.ArgumentParser(description="確認した定理JSONの正式採用")
    parser.add_argument("--run", type=Path, required=True)
    parser.add_argument("--case", required=True)
    parser.add_argument("--publish", action="store_true")
    parser.add_argument("--replace", action="store_true")
    args = parser.parse_args()
    run, result, _ = successful_result(args.run, args.case)
    source = (ROOT / result["saved_path"]).resolve()
    if source.parent != run / "theorems":
        parser.error("実行専用フォルダー以外の定理は採用できません。")
    document = read_json(source)
    name = document["name"]
    if any(character in name for character in '/\\:<>"|?*') or not name.strip():
        parser.error("定理名がファイル名として使用できません。")
    targets = [ROOT / "library/theorems" / f"{args.case}.json"]
    if args.publish:
        targets.append(ROOT / "public/theorems" / f"{name}.json")
    if not args.replace and any(path.exists() for path in targets):
        parser.error("同名の採用済みファイルがあります。置き換える場合は--replaceを指定してください。")
    content = source.read_bytes()
    for path in targets:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("wb" if args.replace else "xb") as stream:
            stream.write(content)
        print(f"保存しました: {path}")


if __name__ == "__main__":
    main()
