/**
 * @file plane/ts/deduction/reasons.ts
 * @brief 理由コードから説明文・画像・参照教材への対応を提供する。
 */
import { SakuzuError, TT } from "@i18n";
import { PseudoEquationKind } from "../core/enums";

/**
 * @brief 理由コードと現在の字幕言語の説明文を対応付ける。
 * @return 取得・生成したキーと値の対応。
 */
function makeReasonMsgMap(){
    return new Map<number, string>([
        [ PseudoEquationKind.angle_sum_pi, TT("Since the sum of the angles is π,")],
        [ PseudoEquationKind.angle_sum_right, TT("Since the sum of the angles is a right angle,")],
        [ PseudoEquationKind.angle_sum_2pi, TT("Since the sum of the angles is 2π,")],
        [ PseudoEquationKind.angle_sum_equal, TT("Since the sum of the angles is equal,")],
        [ PseudoEquationKind.length_sum_equal, TT("Since the sum of the lengths is equal,")],
        [ PseudoEquationKind.area_sum_equal, TT("Since the sum of the areas is equal,")],
        [ PseudoEquationKind.area_half_equal, TT("Since the area of the triangle is half the parallelogram,")],
        [ PseudoEquationKind.length_ratio, TT("Since the line segments are proportional,")],

        [0 , TT("no reason")],
    ]);
}

/**
 * @brief 理由の列挙値と説明文との対応。
 */
let reasonMsgMap : Map<number, string> | undefined;

/**
 * @brief 理由コードに対応する説明文を取得する。
 * @param reason 選択した成立理由。
 * @return 取得・生成した文字列。
 */
export function reasonMsg(reason : number) : string {
    if(reasonMsgMap == undefined){
        reasonMsgMap = makeReasonMsgMap();
    }

    const text = reasonMsgMap.get(reason);
    if(text != undefined){
        return text;
    }

    throw new SakuzuError();
}

/**
 * @brief 理由・線種・角印の列挙値と選択画像との対応。
 */
export const enumToImgName = new Map<number, string>([
    [ PseudoEquationKind.angle_sum_pi, "sum_of_angles_is_pi" ],
    [ PseudoEquationKind.angle_sum_right, "perpendicular_line" ],
    [ PseudoEquationKind.angle_sum_2pi, "sum_of_interior_angles_of_quadrilateral_is_2pi" ],
    [ PseudoEquationKind.angle_sum_equal, "sum_of_angles_is_equal" ],
    [ PseudoEquationKind.length_sum_equal, "sum_of_lengths_is_equal" ],
    [ PseudoEquationKind.area_sum_equal, "polygon" ],
    [ PseudoEquationKind.area_half_equal, "triangle_congruence" ],
    [ PseudoEquationKind.length_ratio, "triangle_similarity" ],
]);
