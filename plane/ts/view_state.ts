/** 現在の作図画面と表示座標の状態。 */
import type { Plane } from "./plane_ui";
import type { Point } from "./shape";
import type { View } from "./view";

export const ViewState = {
    Plane__one : undefined as undefined | Plane,
    View__nearThreshold : 8,
    View__current : undefined as undefined | View,
    Point__radius : undefined as undefined | number,
    Angle__radius1 : undefined as undefined | number,
    Point__tempPoints : [] as Point[],
};
