/**
 * 二等辺三角形を扱う。登録済みの幾何関係と選択された対象を使う。
 */
import type { MathEntityJSON } from "../shape_json";
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { assert, MyError, range, TT } from "@i18n";
import { IsoscelesTriangleReason } from "../enums";
import type { MathEntity } from "../json";
import type { Point } from "../shape";
import { Triangle, Triangle__fromPoints } from "../shape";
import { TriangleQuadrilateralDetector } from "./quadrilateral";

/**
 * 選択した三角形の種類を表す命題。
 */
export class TriangleDetector extends TriangleQuadrilateralDetector {
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("TriangleDetector"),
            className: "TriangleDetector",
            reason: this.reason,
            shapes: this.selectedShapes.map(x => x.id),
            auxiliaryShapes: this.auxiliaryShapes.map(x => x.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
            ...(Number.isFinite(this.shapeClass) ? {shapeClass: this.shapeClass} : {}),
        };
    }

    /**
     * TriangleDetectorの初期状態を、定義に必要な引数と参照から設定する。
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
        auxiliaryShapes? : MathEntity[],
        /**
         * 関係を説明する数式文字列。
         */
        mathText? : string }){
        super(env, obj);
        const triangle = this.selectedShapes[0] as Triangle;
        assert(triangle instanceof Triangle);
        if(this.reason == IsoscelesTriangleReason.two_sides_are_equal){
            env.relations.isoscelesTriangle.push(triangle);
        }
    }

    /**
     * 読み上げに用いる構造を返す。
     */
    reading(): Reading {
        switch(this.reason){
        case IsoscelesTriangleReason.two_sides_are_equal:
            return this.textReading(TT("The triangle is an isosceles triangle."));
        }

        throw new MyError();
    }

}

console.log(`Loaded: triangle-detector`);

/**
 * 指定理由に応じて等辺・等角の登録を調べ、二等辺三角形の判定を生成する。
 */
export function makeIsoscelesTriangleDetector(env: Env, points : Point[], reason : IsoscelesTriangleReason ) : TriangleDetector | undefined {
    switch(reason){
    case IsoscelesTriangleReason.two_sides_are_equal:
        for(const length_symbol_set of env.relations.equalLengths){
            const length_symbols = Array.from(length_symbol_set).filter(x => points.includes(x.pointA) && points.includes(x.pointB));
            if(length_symbols.length == 3){
                const triangle = Triangle__fromPoints(env, points);

                return new TriangleDetector(env, {
                    reason : reason,
                    auxiliaryShapes : length_symbols,
                    shapes : [ triangle ]
                });
            }
            else if(length_symbols.length == 2){
                const points_list = length_symbols.map(x => [x.pointA, x.pointB]);

                const vertex_idx = range(3).find(i => points_list.every(pts => pts.includes(points[i])))!;
                assert(vertex_idx != undefined);
                const points2 = [points[vertex_idx], points[(vertex_idx + 1) % 3], points[(vertex_idx + 2) % 3]]
                const triangle = Triangle__fromPoints(env, points2);

                return new TriangleDetector(env, {
                    reason : reason,
                    auxiliaryShapes : length_symbols,
                    shapes : [ triangle ]
                });
            }
        }
        break;

    default:
        throw new MyError();
    }


    return undefined;
}
