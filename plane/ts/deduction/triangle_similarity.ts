/**
 * @file plane/ts/deduction/triangle_similarity.ts
 * @brief 登録済みの対応角を照合して、三角形の相似を記録する。
 */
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
 * @brief 対応頂点を持つ三角形の相似を表す。
 * @details 登録された等角の対応がちょうど二組であることを条件にする。三組一致する場合を二組へ減らして受け付ける処理はない。
 */
export class TriangleSimilarity extends Statement {
    /**
     * @brief 対応頂点を持つ三角形の相似を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 成立の理由を表す列挙値。
         */
        reason? : number,
        /**
         * @brief 操作・制約・履歴の対象とする作図要素。
         */
        shapes : MathEntity[],
        /**
         * @brief 理由の説明で参照する補助対象。
         */
        auxiliaryShapes? : MathEntity[] }){
        super(env, obj);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        return this.textReading(TT("the two triangles are similar."));
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        const triangles = this.selectedShapes as Triangle[];
        addSimilarTriangles(this.env, triangles[0], triangles[1]);
    }
}

console.log(`Loaded: triangle-similarity`);

/**
 * @brief 対応角のうち二組の等角を確認して三角形の相似を判定する。
 * @param env 状態と表示を所有する作図環境。
 * @param A 一方の配列または集合。
 * @param B 他方の配列または集合。
 * @return 取得・生成した対応頂点を持つ三角形の相似。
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
