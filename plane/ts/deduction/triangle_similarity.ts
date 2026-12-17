/**
 * @file plane/ts/deduction/triangle_similarity.ts
 * @brief 三角形の相似を扱う。登録済みの幾何関係と選択された対象を使う。
 */
import type { MathEntityJSON } from "../shape_json";
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { TT, range } from "@i18n";
import type { Angle } from "../dimension_symbol";
import { TriangleSimilarityReason } from "../enums";
import type { MathEntity } from "../json";
import { addSimilarTriangles, findAngle, isEqualAngle } from "../relations";
import type { Triangle } from "../shape";
import { Statement } from "../statement";

/**
 * @brief 頂点順による対応を持つ二つの三角形の相似。
 */
export class TriangleSimilarity extends Statement {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("TriangleSimilarity"),
            className: "TriangleSimilarity",
            reason: this.reason,
            shapes: this.selectedShapes.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param x 図形要素の処理対象。
                 * @return 生成または取得した文字列。
                 */
                x => x.id),
            auxiliaryShapes: this.auxiliaryShapes.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param x 図形要素の処理対象。
                 * @return 生成または取得した文字列。
                 */
                x => x.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
        };
    }

    /**
     * @brief TriangleSimilarityの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 成立根拠を表す理由番号。
         */
        reason? : number,
        /**
         * @brief 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[],
        /**
         * @brief 理由や補助条件を示す図形の並び。
         */
        auxiliaryShapes? : MathEntity[] }){
        super(env, obj);
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        return this.textReading(TT("the two triangles are similar."));
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        const triangles = this.selectedShapes as Triangle[];
        addSimilarTriangles(this.env, triangles[0], triangles[1]);
    }
}

console.log(`Loaded: triangle-similarity`);

/**
 * @brief 頂点順に対応する角の等角関係を調べ、相似の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param A 一つ目の三角形。
 * @param B 二つ目の三角形。
 * @return 三角形の相似を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeTriangleSimilarity(env: Env, A : Triangle, B : Triangle) : TriangleSimilarity | undefined {

    const equal_angle_pairs : Angle[] = [];

    for(const idx of range(3)){

        const angle_pointsA = [ A.points[idx], A.points[(idx + 1) % 3], A.points[(idx + 2) % 3] ];
        const angle_pointsB = [ B.points[idx], B.points[(idx + 1) % 3], B.points[(idx + 2) % 3] ];

        const angleA = findAngle(env, angle_pointsA);
        if(angleA != undefined){
            const angleB = findAngle(env, angle_pointsB);
            if(angleB != undefined){

                if(isEqualAngle(env, angleA, angleB)){
                    equal_angle_pairs.push(angleA, angleB);
                }
            }
        }
    }

    if(equal_angle_pairs.length == 4){

        return new TriangleSimilarity(env, {
            reason : TriangleSimilarityReason.two_equal_angle_pairs,
            shapes : [A, B],
            auxiliaryShapes : equal_angle_pairs
        })
    }

    return undefined;
}
