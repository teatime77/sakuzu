"""底角定理の前提・結論・ラベル位置と、保存・再読込の結果を確認する。"""

from __future__ import annotations
import re
from automation.common.artifacts import ROOT, read_json
from automation.common.checks import check_point_labels


def verify(artifacts, document, restored):
    check = artifacts.check
    expected = read_json(ROOT / "automation/baselines/geometry.isosceles_base_angles/expected.json")
    for stage, counts in expected["checkpoint_counts"].items():
        data = artifacts.snapshots[stage]
        for class_name, count in counts.items():
            actual = sum(entity["className"] == class_name for entity in data["entities"])
            check(actual == count, "図形の個数", group="structure", target=f"{stage}/{class_name}",
                  expected=count, actual=actual)
    start = document["start"]["drawing"]
    before = {entity["id"]: entity for entity in start["entities"]}
    constraint = next(entity for entity in before.values() if entity["className"] == "LengthEqualityConstraint")
    points = {entity["name"]: entity for entity in before.values() if entity["className"] == "Point"}
    wanted = {frozenset((points["A"]["id"], points[name]["id"])) for name in ("B", "C")}
    lengths = [before[constraint[key]] for key in ("lengthSymbolA", "lengthSymbolB")]
    actual_sides = {frozenset((item["pointA"], item["pointB"])) for item in lengths}
    sides_json = lambda sides: sorted(sorted(pair) for pair in sides)
    check(actual_sides == wanted, "前提がAB=ACであること", group="premises", target="等長制約の端点ID",
          expected=sides_json(wanted), actual=sides_json(actual_sides))
    goal = document["start"]["claim"]["formula"]
    references = re.findall(r"\[(\d+)\]", goal)
    check(len(references) == 2 and references[0] != references[1], "二つの異なる角の主張",
          group="claim", target="主張の参照ID", expected="異なる角のIDが2個", actual=references)
    kinds = [before[key]["className"] for key in references]
    check(all(kind == "Angle" for kind in kinds), "目標の参照先の種類", group="claim",
          expected=["Angle", "Angle"], actual=kinds)
    vertices = sorted({before[key]["intersection"] for key in references})
    wanted_vertices = sorted({points["B"]["id"], points["C"]["id"]})
    check(vertices == wanted_vertices, "目標がBとCの底角であること", group="claim",
          target="角の頂点ID", expected=wanted_vertices, actual=vertices)
    finished = artifacts.snapshots["completed"]
    by_id = {entity["id"]: entity for entity in finished["entities"]}
    proofs = [entity for entity in by_id.values() if entity["className"] == "AngleEquality"]
    check(set(proofs[0]["shapes"]) == set(references), "導出された等角が目標と一致すること", group="proof",
          expected=sorted(references), actual=sorted(proofs[0]["shapes"]))
    check(document["version"] == 3 and bool(document["operations"]), "操作履歴の形式と有無", group="history",
          expected={"version": 3, "operations": "1件以上"},
          actual={"version": document["version"], "operations": len(document["operations"])})
    has_names = any(operation["op"] == "property" and operation["name"] == "name" for operation in document["operations"])
    check(has_names, "点名の設定履歴", group="history", expected=True, actual=has_names)
    check_point_labels(artifacts, {"completed": finished, "restored": restored},
                       expected["named_points"], expected["label_position_tolerance_css_px"])
    restored_ids = sorted(entity["id"] for entity in restored["entities"])
    check(set(restored_ids) == set(by_id), "再読込後の図形ID", group="reload",
          expected=sorted(by_id), actual=restored_ids)
    return {"premises": "passed", "claim": "passed", "proof": "passed", "labels": "passed", "reload": "passed"}
