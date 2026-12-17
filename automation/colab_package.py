"""現在の作図アプリのソースと資材をColabへのアップロード用ZIPにまとめる。"""

import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile
from .common.artifacts import ROOT

DIRECTORIES = ("automation", "tools", "app", "plane", "i18n", "parser", "algebra", "layout", "public")
FILES = ("package.json", "package-lock.json", "vite.config.ts", "tsconfig.json", "index.html", "README.md", "LICENSE")


def main():
    parser = argparse.ArgumentParser(description="Colabへ持ち込む現在のソースのZIPを作成")
    parser.add_argument("--output", type=Path, default=ROOT / "tmp/sakuzu-colab.zip")
    args = parser.parse_args()
    output = args.output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    paths = [ROOT / name for name in FILES]
    paths += [path for name in DIRECTORIES for path in (ROOT / name).rglob("*") if path.is_file()]
    count = 0
    with ZipFile(output, "w", ZIP_DEFLATED) as archive:
        for path in sorted(paths):
            relative = path.relative_to(ROOT)
            if (not path.is_file() or not path.resolve().is_relative_to(ROOT) or path.resolve() == output
                or any(part.startswith(".") or part in ("__pycache__", "node_modules", "tmp", "dist")
                       for part in relative.parts)):
                continue
            archive.write(path, "sakuzu/" + relative.as_posix())
            count += 1
    print(f"Colab用ZIP: {output}\n{count}ファイル / {output.stat().st_size / 1024 / 1024:.1f} MiB")


if __name__ == "__main__":
    main()
