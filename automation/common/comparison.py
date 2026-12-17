"""図形参照を保ったJSONの正規化と、確認済みの画像・構造との比較。"""

from __future__ import annotations
import difflib
import json
import re
from pathlib import Path
from .artifacts import ROOT, read_json, write_json


def normalized(documents: dict) -> dict:
    completed = documents["completed"]
    ids = {entity["id"]: f"entity-{index}" for index, entity in enumerate(completed["entities"])}
    def visit(value, key=""):
        if isinstance(value, dict):
            return {name: visit(item, name) for name, item in sorted(value.items())}
        if isinstance(value, list):
            return [visit(item, key) for item in value]
        if isinstance(value, float):
            return round(value, 7) + 0.0
        if isinstance(value, str):
            if key == "formula":
                return re.sub(r"\[(\d+)\]", lambda match: "[" + ids.get(match[1], match[1]) + "]", value)
            if key not in ("name", "text", "className", "type"):
                return ids.get(value, value)
        return value
    return visit(documents)


def environment_key(environment: dict) -> dict:
    keys = ("chrome", "playwright", "platform", "headed", "viewport", "device_scale_factor", "locale", "timezone_id")
    return {"browser": environment.get("browser", "chrome"), **{key: environment[key] for key in keys}}


def compare(case_id: str, artifacts, environment: dict) -> dict:
    folder = ROOT / "automation/baselines" / case_id
    index = folder / "baseline.json"
    if not index.exists():
        return {"status": "missing", "message": "確認済み基準がありません。generateの結果を確認し、automation.baselineで採用してください。"}
    baseline = read_json(index)
    if {"browser": "chrome", **baseline["environment"]} != environment_key(environment):
        write_json(artifacts.root / "diff/environment.json",
                   {"expected": baseline["environment"], "actual": environment_key(environment)})
        return {"status": "environment_mismatch"}
    expected = read_json(folder / "structure.json")
    actual = read_json(artifacts.root / "structure.json")
    equal = expected == actual
    if not equal:
        text = lambda data: json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True).splitlines(True)
        (artifacts.root / "diff/structure.diff").write_text(
            "".join(difflib.unified_diff(text(expected), text(actual), fromfile="expected", tofile="actual")), encoding="utf-8")
    settings = read_json(folder / "expected.json")
    from PIL import Image, ImageChops
    images = {}
    for name in settings["images"]:
        with Image.open(folder / f"{name}.png") as expected_image, Image.open(artifacts.root / "images" / f"{name}.png") as actual_image:
            a, b = expected_image.convert("RGB"), actual_image.convert("RGB")
            if a.size != b.size:
                images[name] = {"status": "size_mismatch", "expected": a.size, "actual": b.size}
                continue
            diff = ImageChops.difference(a, b)
            threshold = settings["image_channel_tolerance"]
            changed = sum(max(pixel) > threshold for pixel in diff.getdata())
            ratio = changed / (a.width * a.height)
            images[name] = {"status": "passed" if ratio <= settings["image_max_changed_ratio"] else "failed", "changed_ratio": ratio}
            if images[name]["status"] != "passed":
                diff.save(artifacts.root / "diff" / f"{name}.png")
    result = {"status": "passed" if equal and all(item["status"] == "passed" for item in images.values()) else "failed",
              "structure": "passed" if equal else "failed", "images": images}
    write_json(artifacts.root / "diff/result.json", result)
    return result
