/**
 * 三角形の合同を扱う。登録済みの幾何関係と選択された対象を使う。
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
 * 頂点順による対応を持つ二つの三角形の合同。
 */
export class TriangleCongruence extends Statement {
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("TriangleCongruence"),
            className: "TriangleCongruence",
            reason: this.reason,
            shapes: this.selectedShapes.map(x => x.id),
            auxiliaryShapes: this.auxiliaryShapes.map(x => x.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
        };
    }

    /**
     * TriangleCongruenceの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 成立根拠を表す理由番号。
         */
        reason? : number,
        /**
         * 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[],
        /**
         * 理由や補助条件を示す図形の並び。
         */
        auxiliaryShapes? : MathEntity[] }){
        super(env, obj);
    }

    /**
     * 読み上げに用いる構造を返す。
     */
    reading(): Reading {
        return this.textReading(TT("the two triangles are congruent."));
    }

    /**
     * この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        const triangles = this.selectedShapes as Triangle[];
        addCongruentTriangles(this.env, triangles[0], triangles[1]);
    }

    /**
     * 二つの三角形を別々の対象モードで順に強調する。
     */
    async showSelectedShapes(){
        assert( this.selectedShapes.every(x => x instanceof Triangle) );

        for(const [i, shape] of this.selectedShapes.entries()){
            shape.setMode(i == 0 ? ShapeMode.target1 : ShapeMode.target2);
            await sleep(500);
        }
    }
}

console.log(`Loaded: triangle-congruence`);

/**
 * 対象がTriangleCongruenceのインスタンスかを判定する。
 */
export function isTriangleCongruence(obj : any) : obj is TriangleCongruence {
    return obj instanceof TriangleCongruence;
}

/**
 * 頂点順に対応する辺と角の登録を調べ、適合する合同条件の命題を生成する。
 */
export function makeTriangleCongruence(env: Env, A : Triangle, B : Triangle) : TriangleCongruence | undefined {
    const sidesA = range(3).map(i => [ A.points[i], A.points[(i+1) % 3]]);
    const sidesB = range(3).map(i => [ B.points[i], B.points[(i+1) % 3]]);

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

    const equal_side_count = equal_side.filter(x => x).length;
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
