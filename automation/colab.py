"""Colabのセルからawaitで教材を実行し、取得した画像をその場で表示する。"""

from __future__ import annotations
import asyncio
from contextlib import asynccontextmanager
from dataclasses import dataclass
from html import escape
from pathlib import Path
import shutil
import socket
import subprocess
import time
from urllib.error import URLError
from urllib.request import urlopen
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZipFile
from .common.artifacts import ROOT
from .run import execute, parse_args


@dataclass(frozen=True)
class NotebookResult:
    exit_code: int
    run_dir: Path


def display_image(path: Path):
    """IPythonの表示機能でPNGを追加する。画像の解析は行わない。"""
    from IPython.display import Image, display
    print(f"\n{path.parent.parent.name} / {path.stem}", flush=True)
    display(Image(filename=str(path), width=960))


@asynccontextmanager
async def dev_server(port: int, log_path: Path, timeout: float = 60):
    """この呼出しで起動したViteだけを終了時に停止する。既存サーバーへは接続しない。"""
    node = shutil.which("node")
    entry = ROOT / "node_modules/vite/bin/vite.js"
    if not node or not entry.is_file():
        raise RuntimeError("準備セルでNode.jsとnpm依存パッケージを導入してください。")
    with socket.socket() as probe:
        if probe.connect_ex(("127.0.0.1", port)) == 0:
            raise RuntimeError(f"ポート{port}は使用中です。別のportを指定してください。")
    with log_path.open("w", encoding="utf-8") as log:
        process = subprocess.Popen([node, str(entry), "--host", "127.0.0.1", "--port", str(port), "--strictPort"],
                                   cwd=ROOT, stdout=log, stderr=subprocess.STDOUT)
        try:
            deadline = time.monotonic() + timeout
            url = f"http://127.0.0.1:{port}/plane/index.html"
            def ready():
                try:
                    with urlopen(url, timeout=1) as response:
                        return response.status == 200
                except (URLError, OSError):
                    return False
            while True:
                if process.poll() is not None:
                    raise RuntimeError("Viteを起動できませんでした:\n" + log_path.read_text(encoding="utf-8"))
                if await asyncio.to_thread(ready):
                    break
                if time.monotonic() >= deadline:
                    raise RuntimeError(f"Viteの起動待ちが終了しました。ログ: {log_path}")
                await asyncio.sleep(0.25)
            yield
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    await asyncio.to_thread(process.wait, timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    await asyncio.to_thread(process.wait)


async def run_case(case_id: str = "geometry.equilateral_triangle_angles", *, show_images: bool = True,
                   mode: str = "generate", port: int = 5175, timeout_ms: float = 30000,
                   scenario_path: Path | None = None) -> NotebookResult:
    """既存の教材手順・依存定理・検査・HTML出力をColab内のChromiumで実行する。"""
    if not 1 <= port <= 65535:
        raise ValueError("portは1〜65535の範囲で指定してください。")
    arguments = ["--case", case_id, "--mode", mode, "--browser", "chromium", "--headless",
                 "--timeout-ms", str(timeout_ms), "--url",
                 f"http://127.0.0.1:{port}/plane/index.html?text_lang=jpn&voice_lang=jpn"]
    if scenario_path is not None:
        arguments.extend(["--scenario", str(scenario_path)])
    args = parse_args(arguments)
    log_path = ROOT / "tmp" / f"colab-vite-{uuid4().hex[:8]}.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)
    created: list[Path] = []
    try:
        async with dev_server(port, log_path):
            code = await execute(args, image_callback=display_image if show_images else None,
                                 run_callback=created.append)
    finally:
        if created:
            shutil.copyfile(log_path, created[0] / "vite.log")
    return NotebookResult(code, created[0])


def archive_results(run_dir: Path) -> Path:
    """HTML・画像・JSON・定理・ログを、展開後にリンクが使えるZIPへまとめる。"""
    run_dir = Path(run_dir).resolve()
    run_dir.relative_to((ROOT / "tmp/autorun").resolve())
    if not (run_dir / "summary.json").is_file():
        raise ValueError("summary.jsonがある実行フォルダーを指定してください。")
    path = run_dir.parent / f"{run_dir.name}.zip"
    with ZipFile(path, "w", ZIP_DEFLATED) as archive:
        for file in sorted(run_dir.rglob("*")):
            if file.is_file() and file.resolve().is_relative_to(run_dir):
                archive.write(file, file.relative_to(run_dir.parent).as_posix())
        name = escape(run_dir.name)
        archive.writestr("index.html", '<!doctype html><html lang="ja"><meta charset="utf-8">'
                         f'<title>教材の実行結果</title><h1>教材の実行結果</h1><a href="{name}/report.html">{name}</a></html>')
    return path
