"""python -m tools.autorun_example --url http://127.0.0.1:5175/plane/index.html --headed"""

import argparse
import asyncio
from pathlib import Path

from playwright.async_api import async_playwright
from tools.auto_run_api import AutoRunAPI


async def main() -> None:
    parser = argparse.ArgumentParser(description="Chromeで点を作り、画面のPNGを保存する。")
    parser.add_argument("--url", default="http://127.0.0.1:5175/plane/index.html?text_lang=jpn&voice_lang=jpn")
    parser.add_argument("--headed", action="store_true")
    parser.add_argument("--browser", choices=("chrome", "chromium"), default="chrome")
    parser.add_argument("--image", type=Path, default=Path("tmp/autorun.png"))
    args = parser.parse_args()
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(
            channel="chrome" if args.browser == "chrome" else None,
            headless=not args.headed,
        )
        context = await browser.new_context(viewport={"width": 1600, "height": 1100}, device_scale_factor=1)
        page = await context.new_page()
        api = AutoRunAPI(page, args.url)
        try:
            await api.reset()
            await api.selectTool("PointBuilder")
            box = await page.locator('canvas[id$="-main-canvas"]').bounding_box()
            if box is None:
                raise RuntimeError("作図領域が見つかりません。")
            await api.click(box["x"] + 300, box["y"] + 200)
            args.image.parent.mkdir(parents=True, exist_ok=True)
            args.image.write_bytes(await api.getImage())
            print(await api.getState())
            print(f"PNG: {args.image}")
        finally:
            await api.dispose()
            await context.close()
            await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
