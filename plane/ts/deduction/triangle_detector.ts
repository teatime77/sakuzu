/**
 * @file plane/ts/deduction/triangle_detector.ts
 * @brief 二等辺三角形を扱う。登録済みの幾何関係と選択された対象を使う。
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
 * @brief 選択した三角形の種類を表す命題。
 */
export class TriangleDetector extends TriangleQuadrilateralDetector {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("TriangleDetector"),
            className: "TriangleDetector",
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
            ...(Number.isFinite(this.shapeClass) ? {shapeClass: this.shapeClass} : {}),
        };
    }

    /**
     * @brief TriangleDetectorの初期状態を、定義に必要な引数と参照から設定する。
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
        auxiliaryShapes? : MathEntity[],
        /**
         * @brief 関係を説明する数式文字列。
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
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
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
 * @brief 指定理由に応じて等辺・等角の登録を調べ、二等辺三角形の判定を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param points 対象の点を順に並べた配列。
 * @param reason 成立根拠を表す理由番号。
 * @return 二等辺三角形を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeIsoscelesTriangleDetector(env: Env, points : Point[], reason : IsoscelesTriangleReason ) : TriangleDetector | undefined {
    switch(reason){
    case IsoscelesTriangleReason.two_sides_are_equal:
        for(const length_symbol_set of env.relations.equalLengths){
            const length_symbols = Array.from(length_symbol_set).filter(
                /**
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param x 寸法記号の処理対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => points.includes(x.pointA) && points.includes(x.pointB));
            if(length_symbols.length == 3){
                const triangle = Triangle__fromPoints(env, points);

                return new TriangleDetector(env, {
                    reason : reason,
                    auxiliaryShapes : length_symbols,
                    shapes : [ triangle ]
                });
            }
            else if(length_symbols.length == 2){
                const points_list = length_symbols.map(
                    /**
                     * @brief 各要素を対応する値へ変換する。
                     * @param x 寸法記号の処理対象。
                     * @return 対象の点の配列。
                     */
                    x => [x.pointA, x.pointB]);

                const vertex_idx = range(3).find(
                    /**
                     * @brief 検索条件に一致する要素を判定する。
                     * @param i 処理対象の数値または添字。
                     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                     */
                    i => points_list.every(
                    /**
                     * @brief 各要素が共通条件を満たすかを判定する。
                     * @param pts コールバックに渡された対象の要素。
                     * @return 各要素が共通条件を満たすかを表す真偽値。
                     */
                    pts => pts.includes(points[i])))!;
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
