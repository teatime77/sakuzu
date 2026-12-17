"""教材ごとに独立したChromeと作図環境を用意する。"""

from __future__ import annotations
from contextlib import asynccontextmanager
from dataclasses import dataclass
from importlib.metadata import version
import json
import platform

from playwright.async_api import Page, async_playwright
from tools.auto_run_api import AutoRunAPI
from .artifacts import ROOT, Artifacts

SETTINGS = {"viewport": {"width": 1600, "height": 1100}, "device_scale_factor": 1,
            "locale": "ja-JP", "timezone_id": "Asia/Tokyo"}


@dataclass
class Session:
    page: Page
    api: AutoRunAPI
    environment: dict


@asynccontextmanager
async def open_session(url: str, headed: bool, timeout_ms: float, artifacts: Artifacts,
                       browser_channel: str = "chrome"):
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(
            channel=None if browser_channel == "chromium" else browser_channel, headless=not headed)
        try:
            context = await browser.new_context(**SETTINGS)
            try:
                page = await context.new_page()
                page.set_default_timeout(timeout_ms)
                def log(message):
                    with (artifacts.root / "console.log").open("a", encoding="utf-8") as stream:
                        stream.write(message + "\n")
                def console(message):
                    log(f"[{message.type}] {message.text} {json.dumps(message.location, ensure_ascii=False)}")
                page.on("console", console)
                def response(response):
                    if response.status >= 400:
                        log(f"[http-error] {response.status} {response.request.method} {response.url}")
                page.on("response", response)
                page.on("requestfailed", lambda request:
                        log(f"[request-failed] {request.method} {request.url} {request.failure}"))
                api = AutoRunAPI(page, url, timeout_ms,
                                 theorem_folder=(artifacts.run / "theorems").relative_to(ROOT).as_posix())
                try:
                    yield Session(page, api, {"python": platform.python_version(), "platform": platform.platform(),
                        "playwright": version("playwright"), "chrome": browser.version,
                        "browser": browser_channel, "headed": headed, **SETTINGS})
                finally:
                    await api.dispose()
            finally:
                await context.close()
        finally:
            await browser.close()
