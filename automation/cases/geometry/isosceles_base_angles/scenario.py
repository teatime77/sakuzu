"""底辺の中点を使い、三辺相等から底角の等角を導出する。"""

from automation.common.plane import PlaneActions, Point, between

A: Point = (480, 100)
B: Point = (280, 380)
C: Point = (680, 380)
M: Point = (480, 380)


class Construction(PlaneActions):
    async def bottom_angles(self):
        await self.click_angle(B, A, C)
        await self.click_angle(C, A, B)

    async def create(self, name: str) -> str:
        self.artifacts.begin_step("construction")
        await self.api.reset()
        snap = self.page.get_by_role("checkbox", name="作図位置を格子点に合わせる", exact=True)
        if await snap.count() == 1 and await snap.is_checked():
            await self.element(snap)

        self.artifacts.checkpoint("1. 三角形ABCと前提AB=ACを作成します。")
        await self.tool("PolygonBuilder", A, B, C, A)
        for position, point_name in ((A, "A"), (B, "B"), (C, "C")):
            await self.name_point(position, point_name)
        await self.tool("LengthSymbolBuilder", A, B, A, C)
        # 端点や寸法記号を避け、各辺の頂点寄りを指定して内角を作る。
        await self.tool("AngleBuilder", between(B, C, 0.2), between(B, A, 0.2),
                        between(C, A, 0.2), between(C, B, 0.2))
        await self.tool("EqualityConstraintBuilder", between(A, B), between(A, C))
        premise = await self.snapshot("premise")
        for class_name, count in (("Polygon", 1), ("Point", 3), ("Angle", 2),
                                  ("LengthSymbol", 2), ("LengthEqualityConstraint", 1)):
            self.require_count(premise, class_name, count)
        await self.image("premise")
        self.artifacts.complete_step("construction")

        self.artifacts.begin_step("proof")
        self.artifacts.checkpoint("2. 底角∠ABC=∠BCAを証明目標に設定します。")
        await self.element(self.page.get_by_role(
            "button", name="現在の作図から、証明する主張の入力を始める", exact=True,
        ))
        # プレビュー用Envにも同じ種類のダイアログがあるため、開いている画面だけを対象にする。
        dialog = self.page.locator('dialog[open][id$="-theorem-start"]')
        await self.element(dialog.locator('button[aria-label^="等角："]'))
        await self.bottom_angles()
        await self.element(dialog.locator('button[aria-label^="OK："]'))
        if not (await self.api.getState())["theoremStarted"]:
            raise RuntimeError("証明目標を確定できませんでした。")

        self.artifacts.checkpoint("3. 底辺BCの中点Mと共通辺AMを作成します。")
        await self.tool("MidpointBuilder", B, C)
        await self.name_point(M, "M")
        await self.tool("LineSegmentBuilder", A, M)
        await self.tool("LengthSymbolBuilder", A, M)
        auxiliary = await self.snapshot("auxiliary")
        self.require_count(auxiliary, "Midpoint", 1)
        self.require_count(auxiliary, "LengthEquality", 1)  # BM=CM

        self.artifacts.checkpoint("4. AB=AC、BM=CM、AM共通から△BAM≡△CAMを導きます。")
        # 頂点の対応は B↔C、A↔A、M↔M。三角形を六つの頂点で順に指定する。
        await self.tool("TriangleCongruenceBuilder", B, A, M, C, A, M)
        congruence = await self.snapshot("congruence")
        self.require_count(congruence, "TriangleCongruence", 1)

        self.artifacts.checkpoint("5. 合同な三角形の対応する角として底角の等角を導きます。")
        await self.api.selectTool("AngleEqualityBuilder")
        await self.element(self.page.locator('[id$="-angle-equality-reason-congruent_triangles"]'))
        await self.bottom_angles()
        state = await self.api.getState()
        if not state["theoremSaveOpen"]:
            raise RuntimeError("底角の等角が成立せず、定理の保存画面が開きませんでした。")
        await self.image("proved")
        self.artifacts.complete_step("proof")

        # 既存の判定・完全な操作履歴・保存候補の検査と、同名拒否はAPIに任せる。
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
