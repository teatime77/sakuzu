"""教材の実行結果に共通する検査と、レポート用の数値記録。"""

import math


def check_point_labels(artifacts, snapshots: dict, names: list[str], tolerance: float):
    """点名の親と基準位置を確認し、位置の差はCSSピクセルの距離で判定する。"""
    for stage, data in snapshots.items():
        size, view = artifacts.canvas_sizes[stage], data["view"]
        pixels_per_unit = {
            "x": size["width"] / (view["max"]["x"] - view["min"]["x"]),
            "y": -size["height"] / (view["max"]["y"] - view["min"]["y"]),
        }
        entities = {entity["id"]: entity for entity in data["entities"]}
        named = {entity.get("name"): entity for entity in entities.values()
                 if entity["className"] in ("Point", "Midpoint")}
        for name in names:
            point = named[name]
            caption = entities[point["caption"]]
            artifacts.check(caption["parent"] == point["id"], "ラベルの親", group="labels", target=f"{stage}/{name}",
                            expected=point["id"], actual=caption["parent"])
            difference = {axis: (caption["position"][axis] - point["position"][axis]) * pixels_per_unit[axis]
                          for axis in ("x", "y")}
            distance = math.hypot(difference["x"], difference["y"])
            artifacts.check(distance <= tolerance, "ラベルの基準位置（CSSピクセル距離）",
                            group="labels", target=f"{stage}/点{name}",
                            expected={"position": point["position"], "distance_css_px": 0},
                            actual={"position": caption["position"], "difference_css_px": difference,
                                    "distance_css_px": distance},
                            tolerance={"maximum_distance": tolerance, "unit": "CSS px"})
