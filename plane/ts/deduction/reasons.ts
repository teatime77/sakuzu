/**
 * @file plane/ts/deduction/reasons.ts
 * @brief 理由コードから説明文・画像・参照教材への対応を提供する。
 */
import { MyError, TT } from "@i18n";
import { AngleEqualityReason, LengthEqualityReason, TriangleCongruenceReason, TriangleSimilarityReason } from "../enums";

/**
 * @brief 理由コードと現在の字幕言語の説明文を対応付ける。
 * @return 取得・生成したキーと値の対応。
 */
function makeReasonMsgMap(){
    return new Map<number, string>([
        [ TriangleCongruenceReason.side_side_side, TT("Since three pairs of sides of two triangles are equal,")],
        [ TriangleCongruenceReason.side_angle_side, TT("Since two pairs of sides of two triangles are equal, and the included angles are equal,")],
        [ TriangleCongruenceReason.angle_side_angle, TT("Since two pairs of angles of two triangles are equal, and the included sides are equal,")],

        [ LengthEqualityReason.radii_equal, TT("Since the two circles have the same radius,")],
        [ LengthEqualityReason.common_circle, TT("Since two length symbols are the radii of the same circle,")],
        [ LengthEqualityReason.congruent_triangles, TT("Since the two triangles are congruent,")],
        [ LengthEqualityReason.equivalence_class, TT("Since these two length symbols are equal to another length symbol,")],

        [ AngleEqualityReason.congruent_triangles, TT("Since the two triangles are congruent,")],
        [ AngleEqualityReason.similar_triangles, TT("Since the two triangles are similar,") ],

        [ TriangleSimilarityReason.two_equal_angle_pairs, TT("Since both pairs of angles in two triangles are equal,")],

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

    throw new MyError();
}

/**
 * @brief 理由・線種・角印の列挙値と選択画像との対応。
 */
export const enumToImgName = new Map<number, string>([
    [ TriangleCongruenceReason.side_side_side, "side_side_side" ],
    [ TriangleCongruenceReason.side_angle_side, "side_angle_side" ],
    [ TriangleCongruenceReason.angle_side_angle, "angle_side_angle" ],

    [ LengthEqualityReason.radii_equal, "radii_equal" ],
    [ LengthEqualityReason.common_circle, "common_circle" ],
    [ LengthEqualityReason.congruent_triangles, "triangle_congruence" ],
    [ LengthEqualityReason.equivalence_class, "equivalence_class" ],

    [ AngleEqualityReason.congruent_triangles, "triangle_congruence" ],
    [ AngleEqualityReason.similar_triangles, "triangle_similarity" ],

    [ TriangleSimilarityReason.two_equal_angle_pairs, "two_equal_angle_pairs" ],

]);
