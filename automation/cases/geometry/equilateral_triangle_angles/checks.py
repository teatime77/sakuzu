"""正三角形の前提・三つの角の等しさと、底角定理の適用履歴を記録する。"""

import re
from automation.common.artifacts import ROOT, read_json
from automation.common.checks import check_point_labels


def verify(artifacts, document, restored):
    check = artifacts.check
    expected = read_json(ROOT / "automation/baselines/geometry.equilateral_triangle_angles/expected.json")
    for stage, counts in expected["checkpoint_counts"].items():
        data = artifacts.snapshots[stage]
        for class_name, count in counts.items():
            actual = sum(item["className"] == class_name for item in data["entities"])
            check(actual == count, "図形の個数", group="structure", target=f"{stage}/{class_name}",
                  expected=count, actual=actual)

    before = {item["id"]: item for item in document["start"]["drawing"]["entities"]}
    points = {item["name"]: item for item in before.values() if item["className"] == "Point"}
    sides = []
    for constraint in before.values():
        if constraint["className"] != "LengthEqualityConstraint":
            continue
        lengths = [before[constraint[key]] for key in ("lengthSymbolA", "lengthSymbolB")]
        sides.append(sorted("".join(sorted(before[length[key]]["name"] for key in ("pointA", "pointB")))
                            for length in lengths))
    wanted_sides = [["AB", "AC"], ["AB", "BC"]]
    check(sorted(sides) == wanted_sides, "正三角形の前提AB=AC、AB=BC", group="premises",
          expected=wanted_sides, actual=sorted(sides))

    angles = {item["intersection"]: item["id"] for item in before.values() if item["className"] == "Angle"}
    a, b, c = (angles[points[name]["id"]] for name in ("A", "B", "C"))
    pairs = ((b, c), (c, a))
    wanted_formula = " && ".join(f"([{left}] = [{right}])" for left, right in pairs)
    formula = document["start"]["claim"]["formula"]
    check(re.sub(r"\s+", "", formula) == re.sub(r"\s+", "", wanted_formula),
          "三つの角を結ぶ二つの等式が証明目標であること", group="claim",
          expected=wanted_formula, actual=formula)

    operations = document["operations"]
    check(document["version"] == 3 and bool(operations), "操作履歴の形式と有無", group="history",
          expected={"version": 3, "operations": "1件以上"},
          actual={"version": document["version"], "operations": len(operations)})
    applications = [operation for operation in operations if operation["op"] == "apply-theorem"]
    check(len(applications) == 2, "保存済み底角定理の適用回数", group="application",
          expected=2, actual=len(applications))
    source = read_json(artifacts.run / "theorems/二等辺三角形の底角は等しい.json")
    source_points = {item["name"]: item["id"] for item in source["start"]["drawing"]["entities"]
                     if item["className"] == "Point"}
    finished = artifacts.snapshots["completed"]
    proofs = [item for item in finished["entities"] if item["className"] == "AngleEquality"]
    mappings = ({"A": "A", "B": "B", "C": "C"}, {"A": "B", "B": "C", "C": "A"})
    for index, (operation, mapping, proof, pair) in enumerate(zip(applications, mappings, proofs, pairs), 1):
        embedded = operation["theorem"]
        same_source = (embedded["start"] == source["start"] and embedded["operations"] == source["operations"])
        actual_source = {"name": embedded["name"], "same_start_and_operations": same_source}
        wanted_source = {"name": source["name"], "same_start_and_operations": True}
        check(actual_source == wanted_source, "同じ実行で保存した底角定理の証明全文を保持すること",
              group="application", target=f"適用{index}", expected=wanted_source, actual=actual_source)
        bindings = {source_points[name]: points[target]["id"] for name, target in mapping.items()}
        actual_bindings = {identifier: operation["bindings"].get(identifier) for identifier in bindings}
        check(actual_bindings == bindings, "底角定理の点の対応", group="application", target=f"適用{index}",
              expected=bindings, actual=actual_bindings)
        check(set(proof["shapes"]) == set(pair), "導出した等角が証明目標と一致すること", group="proof",
              target=f"適用{index}", expected=sorted(pair), actual=sorted(proof["shapes"]))
        evidence = {"name": source["name"], "formula": source["start"]["claim"]["formula"],
                    "bindings": operation["bindings"]}
        check(proof.get("theorem") == evidence, "導出結果に適用元と図形の対応が保存されること",
              group="application", target=f"等角{index}", expected=evidence, actual=proof.get("theorem"))

    check_point_labels(artifacts, {"completed": finished, "restored": restored},
                       expected["named_points"], expected["label_position_tolerance_css_px"])
    wanted_ids = sorted(item["id"] for item in finished["entities"])
    actual_ids = sorted(item["id"] for item in restored["entities"])
    check(actual_ids == wanted_ids, "再読込後の図形ID", group="reload", expected=wanted_ids, actual=actual_ids)
    return {key: "passed" for key in ("premises", "claim", "proof", "application", "history", "labels", "reload")}
