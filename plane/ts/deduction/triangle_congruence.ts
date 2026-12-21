/**
 * @file plane/ts/deduction/triangle_congruence.ts
 * @brief 登録済みの等長・等角を照合して、対応頂点を持つ三角形の合同を記録する。
 */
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
 * @brief 対応頂点を持つ三角形の合同を表す。
 * @details 数値の辺長・角度の近似比較ではなく、relations.tsに登録された等長・等角を使う。三辺、二辺とその間の角、一辺とその両端角の条件を扱う。
 */
export class TriangleCongruence extends Statement {
    /**
     * @brief 対応頂点を持つ三角形の合同を初期化する。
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
        return this.textReading(TT("the two triangles are congruent."));
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        const triangles = this.selectedShapes as Triangle[];
        addCongruentTriangles(this.env, triangles[0], triangles[1]);
    }

    /**
     * @brief 結論の対象を順に強調する。
     */
    async showSelectedShapes(){
        assert( this.selectedShapes.every(
            /**
             * @brief すべての要素に要求する条件を判定する。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
 * @brief 対象が対応頂点を持つ三角形の合同かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isTriangleCongruence(obj : any) : obj is TriangleCongruence {
    return obj instanceof TriangleCongruence;
}

/**
 * @brief 対応する辺・角の既知の関係から三角形の合同を判定する。
 * @param env 状態と表示を所有する作図環境。
 * @param A 一方の配列または集合。
 * @param B 他方の配列または集合。
 * @return 取得・生成した対応頂点を持つ三角形の合同。
 */
export function makeTriangleCongruence(env: Env, A : Triangle, B : Triangle) : TriangleCongruence | undefined {
    const sidesA = range(3).map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param i 対象の添字。
         * @return 取得・生成した座標と所属先を持つ点の配列。
         */
        i => [ A.points[i], A.points[(i+1) % 3]]);
    const sidesB = range(3).map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param i 対象の添字。
         * @return 取得・生成した座標と所属先を持つ点の配列。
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
         * @brief 条件を満たす要素を残す。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
