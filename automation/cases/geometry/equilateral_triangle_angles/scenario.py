"""保存済みの底角定理を二度適用し、正三角形の三つの角が等しいことを導く。"""

import math
from automation.common.artifacts import read_json
from automation.common.plane import PlaneActions, Point, between

A: Point = (360, 100)
B: Point = (180, 100 + 180 * math.sqrt(3))
C: Point = (540, B[1])


class Construction(PlaneActions):
    async def create(self, name: str) -> str:
        self.artifacts.begin_step("construction")
        await self.api.reset()
        source = read_json(self.artifacts.run / "theorems/二等辺三角形の底角は等しい.json")
        snap = self.page.get_by_role("checkbox", name="作図位置を格子点に合わせる", exact=True)
        if await snap.count() == 1 and await snap.is_checked():
            await self.element(snap)

        self.artifacts.checkpoint("1. 三角形ABCと前提AB=AC、AB=BCを作成します。")
        await self.tool("PolygonBuilder", A, B, C, A)
        for position, point_name in ((A, "A"), (B, "B"), (C, "C")):
            await self.name_point(position, point_name)
        await self.tool("LengthSymbolBuilder", A, B, A, C, B, C)
        await self.tool("AngleBuilder", between(A, B, 0.2), between(A, C, 0.2),
                        between(B, C, 0.2), between(B, A, 0.2),
                        between(C, A, 0.2), between(C, B, 0.2))
        await self.tool("EqualityConstraintBuilder", between(A, B), between(A, C))
        await self.tool("EqualityConstraintBuilder", between(A, B), between(B, C))
        premise = await self.snapshot("premise")
        for class_name, count in (("Polygon", 1), ("Point", 3), ("Angle", 3),
                                  ("LengthSymbol", 3), ("LengthEqualityConstraint", 2)):
            self.require_count(premise, class_name, count)
        await self.image("premise")
        self.artifacts.complete_step("construction")

        self.artifacts.begin_step("proof")
        self.artifacts.checkpoint("2. ∠ABC=∠BCA、∠BCA=∠CABを証明目標に設定します。")
        await self.element(self.page.get_by_role(
            "button", name="現在の作図から、証明する主張の入力を始める", exact=True))
        dialog = self.page.locator('dialog[open][id$="-theorem-start"]')
        await self.element(dialog.locator('button[aria-label^="等角："]'))
        await self.click_angle(B, C, A)
        await self.click_angle(C, A, B)
        await self.element(dialog.get_by_role(
            "button", name="主張を追加：入力中の主張を証明目標の一覧に追加する", exact=True))
        await self.click_angle(C, A, B)
        await self.click_angle(A, B, C)
        await self.element(dialog.locator('button[aria-label^="OK："]'))
        if not (await self.api.getState())["theoremStarted"]:
            raise RuntimeError("正三角形の証明目標を確定できませんでした。")

        self.artifacts.checkpoint("3. 頂点Aについて底角定理を適用し、∠ABC=∠BCAを導きます。")
        await self.apply_theorem(source, premise, {"A": "A", "B": "B", "C": "C"})
        if (await self.api.getState())["theoremSaveOpen"]:
            raise RuntimeError("一度目の適用だけで保存画面が開きました。証明目標を確認してください。")
        first = await self.snapshot("first-application")
        self.require_count(first, "AngleEquality", 1)
        await self.image("first-application")

        self.artifacts.checkpoint("4. 頂点Bについて底角定理を適用し、∠BCA=∠CABを導きます。")
        await self.apply_theorem(source, first, {"A": "B", "B": "C", "C": "A"})
        if not (await self.api.getState())["theoremSaveOpen"]:
            raise RuntimeError("三つの角の等しさが成立せず、定理の保存画面が開きませんでした。")
        await self.image("proved")
        self.artifacts.complete_step("proof")

        self.artifacts.begin_step("save")
        relative = await self.api.saveTheorem(name)
        self.artifacts.saved_path = relative
        self.artifacts.complete_step("save")
        (self.artifacts.root / "saved-path.txt").write_text(relative + "\n", encoding="utf-8")
        await self.image("completed")
        await self.snapshot("completed")
        return relative


async def run(session, case, artifacts):
    return await Construction(session.api, session.page, artifacts).create(case["export_name"])
