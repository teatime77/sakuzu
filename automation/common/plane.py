"""作図の共通UI操作。アプリ内の図形や証明状態を直接書き換えない。"""

from __future__ import annotations
import json
import math
from playwright.async_api import Locator, Page
from tools.auto_run_api import AutoRunAPI
from .artifacts import Artifacts, write_json

Point = tuple[float, float]

def between(a: Point, b: Point, ratio: float = 0.5) -> Point:
    return tuple(a[i] + (b[i] - a[i]) * ratio for i in (0, 1))


def angle_target(vertex: Point, p: Point, q: Point, radius: float = 16) -> Point:
    """二辺の内側の二等分方向で、頂点から指定CSSピクセル離れた角の選択位置。"""
    directions = []
    for endpoint in (p, q):
        dx, dy = endpoint[0] - vertex[0], endpoint[1] - vertex[1]
        length = math.hypot(dx, dy)
        directions.append((dx / length, dy / length))
    dx, dy = (sum(direction[i] for direction in directions) for i in (0, 1))
    scale = radius / math.hypot(dx, dy)
    return vertex[0] + dx * scale, vertex[1] + dy * scale


class PlaneActions:
    """入力はAutoRunAPIを経由し、構成の観測には図形JSONのダウンロードを使う。"""

    def __init__(self, api: AutoRunAPI, page: Page, artifacts: Artifacts):
        self.api, self.page, self.artifacts = api, page, artifacts
        self.snapshot_index = 0

    async def element(self, locator: Locator):
        await locator.wait_for(state="visible")
        await locator.scroll_into_view_if_needed()
        if not await locator.is_enabled():
            raise RuntimeError("操作するボタンまたは入力欄が無効になっています。")
        box = await locator.bounding_box()
        if box is None:
            raise RuntimeError("操作する要素の位置を取得できません。")
        await self.api.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)

    async def points(self, *positions: Point):
        for x, y in positions:
            canvas = self.page.locator('canvas[id$="-main-canvas"]')
            await canvas.scroll_into_view_if_needed()
            box = await canvas.bounding_box()
            if box is None:
                raise RuntimeError("作図領域を取得できません。")
            await self.api.click(box["x"] + x, box["y"] + y)

    async def tool(self, tool_id: str, *positions: Point):
        await self.api.selectTool(tool_id)
        await self.points(*positions)

    async def click_angle(self, vertex: Point, p: Point, q: Point):
        """角の内側から、点名などのDOM要素に覆われていないクリック位置を選ぶ。"""
        canvas = self.page.locator('canvas[id$="-main-canvas"]')
        await canvas.scroll_into_view_if_needed()
        # 現行の点の選択閾値8pxを超え、角の選択範囲24px以内に収める。
        for radius in (20, 16, 12, 10, 9):
            x, y = angle_target(vertex, p, q, radius)
            uncovered = await canvas.evaluate("""(canvas, point) => {
                const rect = canvas.getBoundingClientRect();
                return document.elementFromPoint(rect.left + point.x, rect.top + point.y) === canvas;
            }""", {"x": x, "y": y})
            if uncovered:
                await self.points((x, y))
                return
        raise RuntimeError("点名などが角を覆っており、安全なクリック位置を取得できません。")

    async def snapshot(self, label: str) -> dict:
        self.snapshot_index += 1
        async with self.page.expect_download() as pending:
            await self.element(self.page.get_by_role(
                "button", name="現在の図形の状態をJSONファイルとして保存する", exact=True,
            ))
        download = await pending.value
        path = self.artifacts.root / "shapes" / f"{self.snapshot_index:02d}-{label}.json"
        await download.save_as(path)
        document = json.loads(path.read_text(encoding="utf-8"))
        if document.get("type") != "sakuzu-shapes":
            raise RuntimeError("図形JSONを取得できませんでした。")
        # 作図座標の差をCSSピクセルへ換算するため、各取得時の表示寸法も残す。
        canvas = self.page.locator('canvas[id$="-main-canvas"]')
        size = await canvas.evaluate("canvas => ({width: canvas.clientWidth, height: canvas.clientHeight})")
        if size["width"] <= 0 or size["height"] <= 0:
            raise RuntimeError("作図領域のCSSピクセル寸法を取得できませんでした。")
        self.artifacts.canvas_sizes[label] = size
        write_json(self.artifacts.root / "canvas-sizes.json", self.artifacts.canvas_sizes)
        self.artifacts.snapshots[label] = document
        return document

    async def name_point(self, position: Point, name: str):
        await self.tool("SelectionTool", position)
        properties = self.page.locator('[id$="-property-div"]')
        label = properties.get_by_text("name", exact=True)
        field = label.locator("xpath=following-sibling::*[1][self::input[@type='text']]")
        # 属性部品が重なった場合、座標クリックでは数値欄を選ぶことがある。
        # name行の文字入力欄へ明示的にフォーカスし、値の更新はAPIに任せる。
        await field.focus(timeout=self.api.timeout_ms)
        await self.api.inputText(name)
        if await field.input_value() != name:
            raise RuntimeError(f"点名を設定できませんでした: {name}")
        await self.api.pressKey("Tab")

    def require_count(self, document: dict, class_name: str, count: int):
        actual = sum(entity["className"] == class_name for entity in document["entities"])
        stage = next((name for name, snapshot in self.artifacts.snapshots.items() if snapshot is document), "作図中")
        self.artifacts.check(actual == count, "図形の個数", group="structure",
                             target=f"{stage}/{class_name}", expected=count, actual=actual)


    async def image(self, label: str):
        (self.artifacts.root / "images" / f"{label}.png").write_bytes(await self.api.getImage())
