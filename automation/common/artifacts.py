"""実行結果の保存先とメタデータ。過去の実行結果は上書きしない。"""

from __future__ import annotations

import hashlib
import json
import subprocess
from typing import Callable
from datetime import datetime
from pathlib import Path
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[2]


def write_json(path: Path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def git_info() -> dict:
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=ROOT, stderr=subprocess.DEVNULL)
    try:
        # 未追跡のautomationも初回の比較で識別できるよう、別途ファイルのハッシュを記録する。
        return {"commit": git("rev-parse", "HEAD").decode().strip(),
                "diff_sha256": hashlib.sha256(git("diff", "HEAD")).hexdigest()}
    except (OSError, subprocess.CalledProcessError):
        return {"commit": None, "diff_sha256": None}


def source_hashes() -> dict:
    files = [*ROOT.joinpath("automation").rglob("*.py"), *ROOT.joinpath("automation").rglob("*.json"),
             ROOT / "tools/auto_run_api.py"]
    return {path.relative_to(ROOT).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest()
            for path in sorted(files) if "baselines" not in path.parts or path.name == "expected.json"}


def new_run() -> Path:
    # Windowsでtzdataがなくても、日本時間の実行IDを作れるよう固定オフセットを使う。
    from datetime import timedelta, timezone
    stamp = datetime.now(timezone(timedelta(hours=9))).strftime("%Y%m%d-%H%M%S")
    path = ROOT / "tmp/autorun" / f"{stamp}-{uuid4().hex[:8]}"
    path.mkdir(parents=True, exist_ok=False)
    (path / "theorems").mkdir()
    return path


class Artifacts:
    def __init__(self, run: Path, case_id: str, *, image_callback: Callable[[Path], None] | None = None):
        self.run = run
        self.root = run / "cases" / case_id
        for folder in ("images", "shapes", "diff"):
            (self.root / folder).mkdir(parents=True, exist_ok=True)
        self.stage = "initializing"
        self.snapshots: dict[str, dict] = {}
        self.canvas_sizes: dict[str, dict[str, int]] = {}
        self.steps: dict[str, str] = {key: "not_run" for key in (
            "preparation", "construction", "proof", "save", "reload", "validation", "comparison")}
        self.current_step: str | None = None
        self.check_details: list[dict] = []
        self.saved_path: str | None = None
        self.image_callback = image_callback

    def save_image(self, label: str, data: bytes) -> Path:
        path = self.root / "images" / f"{label}.png"
        path.write_bytes(data)
        if self.image_callback:
            try:
                self.image_callback(path)
            except Exception as error:
                self.log(f"画像は保存済みですが、ノートブックへの表示に失敗しました: {error}")
        return path

    def log(self, message: str):
        print(message, flush=True)
        with (self.run / "runner.log").open("a", encoding="utf-8") as stream:
            stream.write(message + "\n")

    def checkpoint(self, stage: str):
        self.stage = stage
        self.log(stage)

    def begin_step(self, key: str):
        self.current_step = key
        self.steps[key] = "running"

    def complete_step(self, key: str):
        self.steps[key] = "passed"

    def fail_step(self):
        if self.current_step and self.steps.get(self.current_step) == "running":
            self.steps[self.current_step] = "failed"

    def check(self, condition: bool, message: str, *, group: str,
              target=None, expected=None, actual=None, tolerance=None):
        detail = {"group": group, "target": target, "message": message,
                  "status": "passed" if condition else "failed",
                  "expected": expected, "actual": actual, "tolerance": tolerance}
        self.check_details.append(detail)
        if not condition:
            raise AssertionError(message)
