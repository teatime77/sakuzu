/**
 * @file plane/ts/deduction/triangle_congruence.ts
 * @brief 三角形の合同を扱う。登録済みの幾何関係と選択された対象を使う。
 */
import type { MathEntityJSON } from "../shape_json";
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { TT, assert, range, sleep } from "@i18n";
import { ShapeMode, TriangleCongruenceReason } from "../enums";
import type { MathEntity } from "../json";
import { addCongruentTriangles, findAngle, isEqualAngle, isEqualLength } from "../relations";
import type { Shape } from "../shape";
import { Triangle, pairKey } from "../shape";
import { Statement } from "../statement";

/**
 * @brief 頂点順による対応を持つ二つの三角形の合同。
 */
export class TriangleCongruence extends Statement {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("TriangleCongruence"),
            className: "TriangleCongruence",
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
     * @brief TriangleCongruenceの初期状態を、定義に必要な引数と参照から設定する。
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
        return this.textReading(TT("the two triangles are congruent."));
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        const triangles = this.selectedShapes as Triangle[];
        addCongruentTriangles(this.env, triangles[0], triangles[1]);
    }

    /**
     * @brief 二つの三角形を別々の対象モードで順に強調する。
     */
    async showSelectedShapes(){
        assert( this.selectedShapes.every(
            /**
             * @brief 各要素が共通条件を満たすかを判定する。
             * @param x 図形要素の処理対象。
             * @return 各要素が共通条件を満たすかを表す真偽値。
             */
            x => x instanceof Triangle) );

        for(const [i, shape] of this.selectedShapes.entries()){
            shape.setMode(i == 0 ? ShapeMode.target1 : ShapeMode.target2);
            await sleep(500);
        }
    }
}

console.log(`Loaded: triangle-congruence`);

/**
 * @brief 対象がTriangleCongruenceのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がTriangleCongruenceのインスタンスかを表す真偽値。
 */
export function isTriangleCongruence(obj : any) : obj is TriangleCongruence {
    return obj instanceof TriangleCongruence;
}

/**
 * @brief 頂点順に対応する辺と角の登録を調べ、適合する合同条件の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param A 一つ目の三角形。
 * @param B 二つ目の三角形。
 * @return 三角形の合同を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeTriangleCongruence(env: Env, A : Triangle, B : Triangle) : TriangleCongruence | undefined {
    const sidesA = range(3).map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param i 処理対象の数値または添字。
         * @return 対象の点の配列。
         */
        i => [ A.points[i], A.points[(i+1) % 3]]);
    const sidesB = range(3).map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param i 処理対象の数値または添字。
         * @return 対象の点の配列。
         */
        i => [ B.points[i], B.points[(i+1) % 3]]);

    const auxiliaryShapes : Shape[] = [];
    const equal_side = [ false, false, false ];
    for(const idx of range(3)){
        const sideA = sidesA[idx];
        const sideB = sidesB[idx];

        const keyA = pairKey(sideA[0], sideA[1]);
        const keyB = pairKey(sideB[0], sideB[1]);

        const lengthSymbolA = env.relations.pointsToLengthSymbol.get(keyA);
        const lengthSymbolB = env.relations.pointsToLengthSymbol.get(keyB);

        if(lengthSymbolA != undefined && lengthSymbolB != undefined){
            if(isEqualLength(env, lengthSymbolA, lengthSymbolB)){

                auxiliaryShapes.push(lengthSymbolA, lengthSymbolB);
                equal_side[idx] = true;
            }
        }
    }

    const equal_side_count = equal_side.filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x).length;
    // msg(`equal side count:${equal_side_count}`);

    if(equal_side_count == 3){
        return new TriangleCongruence(env, { shapes:[A, B], reason : TriangleCongruenceReason.side_side_side, auxiliaryShapes : auxiliaryShapes })
    }
    else if(equal_side_count == 2){
        const idx = equal_side.indexOf(false);
        const angle_pointsA = [A.points[(idx + 1) % 3], A.points[(idx + 2) % 3], A.points[idx] ];
        const angle_pointsB = [B.points[(idx + 1) % 3], B.points[(idx + 2) % 3], B.points[idx] ];

        const angleA = findAngle(env, angle_pointsA);
        const angleB = findAngle(env, angle_pointsB);

        if(angleA != undefined && angleB != undefined && isEqualAngle(env, angleA, angleB)){
            auxiliaryShapes.push(angleA, angleB);
            return new TriangleCongruence(env, { shapes : [A, B], reason : TriangleCongruenceReason.side_angle_side, auxiliaryShapes : auxiliaryShapes });
        }
    }
    else if(equal_side_count == 1){
        const eq_idx = equal_side.indexOf(true);
        for(const idx of [eq_idx, (eq_idx + 2) % 3]){

            const angle_pointsA = [ A.points[idx], A.points[(idx + 1) % 3], A.points[(idx + 2) % 3] ];
            const angle_pointsB = [ B.points[idx], B.points[(idx + 1) % 3], B.points[(idx + 2) % 3] ];

            const angleA = findAngle(env, angle_pointsA);
            if(angleA == undefined){
                return undefined;
            }

            const angleB = findAngle(env, angle_pointsB);
            if(angleB == undefined){
                return undefined;
            }

            if(isEqualAngle(env, angleA, angleB)){
                auxiliaryShapes.push(angleA, angleB);
            }
            else{
                return undefined;
            }
        }

        return new TriangleCongruence(env, { shapes : [A, B], reason : TriangleCongruenceReason.angle_side_angle, auxiliaryShapes : auxiliaryShapes });
    }

    return undefined;
}
