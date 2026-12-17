/**
 * @file plane/ts/deduction/length_equality.ts
 * @brief 長さの等しさを扱う。登録済みの幾何関係と選択された対象を使う。
 */
import type { MathEntityJSON } from "../shape_json";
import type { Env } from "../env";
import type { TheoremEvidenceJSON } from "../theorem/theorem_application";
import type { Reading } from "@i18n";
import { MyError, TT, areSetsEqual, msg } from "@i18n";
import type { LengthSymbol } from "../dimension_symbol";
import { LengthSymbol__setEqualLengthKinds } from "../dimension_symbol";
import { LengthEqualityReason } from "../enums";
import { toClockwisePoints } from "../geometry_order";
import type { MathEntity } from "../json";
import { addEqualLengths, areEqualCircleArcs, findTrianglePairByLengthSymbols, getCommonPoint, getParallelogramClassifier, getParallelogramsByDiagonalLengthSymbols, isParallel } from "../relations";
import type { AbstractLine, Circle, CircleArc } from "../shape";
import { Quadrilateral } from "../shape";
import { Statement } from "../statement";
import { reasonMsg } from "./reasons";

/**
 * @brief 二つの寸法記号の等長を、理由と補助図形とともに表す命題。
 */
export class LengthEquality extends Statement {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("LengthEquality"),
            className: "LengthEquality",
            reason: this.reason,
            ...(this.theorem ? {theorem: this.theorem} : {}),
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
     * @brief LengthEqualityの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 成立根拠を表す理由番号。
         */
        reason? : number,
        /**
         * @brief 理由や補助条件を示す図形の並び。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * @brief 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[],
        /**
         * @brief 関係を説明する数式文字列。
         */
        mathText? : string,
        /**
         * @brief 保存済み定理の適用根拠。
         */
        theorem?: TheoremEvidenceJSON }){
        super(env, obj);

        LengthSymbol__setEqualLengthKinds(env, this.selectedShapes as LengthSymbol[]);
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        if (this.theorem) {
            return this.textReading(`定理「${this.theorem.name}」より、` + TT("the two length symbols are of equal length."));
        }
        return this.textReading(TT("the two length symbols are of equal length."));
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();

        const [ lengthSymbolA, lengthSymbolB ] = this.selectedShapes as LengthSymbol[];
        addEqualLengths(this.env, lengthSymbolA, lengthSymbolB);
    }

    /**
     * @brief 対象の整合条件を確認する。
     * @return 等長を示す導出結果。取得・生成できない場合はundefined。
     */
    verify() : LengthEquality | undefined {
        let lengthEquality : LengthEquality | undefined;
        switch(this.reason){
        case LengthEqualityReason.radii_equal:{
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];

                lengthEquality = makeEqualLengthByRadiiEqual(this.env, lengthSymbolA, lengthSymbolB);
            }
            break;

        case LengthEqualityReason.common_circle:{
                const circle = this.auxiliaryShapes[0] as Circle;
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByCommonCircle(this.env, lengthSymbolA, lengthSymbolB, circle);
                if(lengthEquality == undefined){
                    lengthEquality = makeEqualLengthByCommonCircle(this.env, lengthSymbolA, lengthSymbolB, circle);
                }
            }
            break;

        case LengthEqualityReason.parallel_lines_distance:{
                const parallel_lines = this.auxiliaryShapes as AbstractLine[];
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByParallelLines(this.env, lengthSymbolA, lengthSymbolB, parallel_lines);
                this.env.ilinesSelector_2.clear();
            }
            break;

        case LengthEqualityReason.congruent_triangles:{
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByCongruentTriangles(this.env, lengthSymbolA, lengthSymbolB);
            }
            break;

        case LengthEqualityReason.parallelogram_opposite_sides:{
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByParallelogramOppositeSides(this.env, lengthSymbolA, lengthSymbolB);
            }
            break;

        case LengthEqualityReason.parallelogram_diagonal_bisection:{
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByParallelogramDiagonalBisection(this.env, lengthSymbolA, lengthSymbolB);
            }
            break;

        case LengthEqualityReason.equivalence_class:{
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByEquivalenceClass(this.env, lengthSymbolA, lengthSymbolB);
            }
            break;

        case LengthEqualityReason.midpoint:

        case LengthEqualityReason.not_used:
        default:
            throw new MyError();
        }

        const reason_str = reasonMsg(this.reason);
        if(lengthEquality == undefined){
            throw new MyError(`can not make Length-Equality: ${reason_str}`)
        }
        else{

            msg(`make Length-Equality OK: ${reason_str}`)
        }

        return lengthEquality;
    }
}

console.log(`Loaded: length-equality`);

/**
 * @brief 対象がLengthEqualityのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がLengthEqualityのインスタンスかを表す真偽値。
 */
export function isLengthEquality(obj : any) : obj is LengthEquality {
    return obj instanceof LengthEquality;
}

/**
 * @brief 登録済みの合同三角形の対応辺なら等長の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lengthSymbolA 一つ目の長さを表す寸法記号。
 * @param lengthSymbolB 二つ目の長さを表す寸法記号。
 * @return 等長を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeEqualLengthByCongruentTriangles(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : LengthEquality | undefined {
    const triangleAB = findTrianglePairByLengthSymbols(lengthSymbolA, lengthSymbolB, env.relations.congruentTriangles);
    if(triangleAB != undefined){
        const [triangleA, triangleB] = triangleAB;

        // msg(`equal length:congruent triangles`);
        return new LengthEquality(env, {
            reason          : LengthEqualityReason.congruent_triangles,
            auxiliaryShapes : [ triangleA, triangleB ],
            shapes          : [ lengthSymbolA, lengthSymbolB ]
        });
    }
    else{

        msg(`can not find congruent triangles`);

        return undefined;
    }
}

/**
 * @brief 同じ半径として登録された円弧の寸法記号なら等長の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lengthSymbolA 一つ目の長さを表す寸法記号。
 * @param lengthSymbolB 二つ目の長さを表す寸法記号。
 * @return 等長を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeEqualLengthByRadiiEqual(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : LengthEquality | undefined {
    if(lengthSymbolA.circle != undefined && lengthSymbolB.circle != undefined && areEqualCircleArcs(env, lengthSymbolA.circle, lengthSymbolB.circle)){
        // msg(`radii-equal`);
        return new LengthEquality(env, {
            reason : LengthEqualityReason.radii_equal,
            auxiliaryShapes : [ lengthSymbolA.circle, lengthSymbolB.circle ],
            shapes : [ lengthSymbolA, lengthSymbolB ]
        });
    }

    return undefined;
}

/**
 * @brief 二つの寸法が同じ円の半径になるなら等長の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lengthSymbolA 一つ目の長さを表す寸法記号。
 * @param lengthSymbolB 二つ目の長さを表す寸法記号。
 * @param circle 処理対象の円または円弧。
 * @return 等長を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeEqualLengthByCommonCircle(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol, circle : CircleArc) : LengthEquality | undefined {
    const ABC = getCommonPoint(lengthSymbolA, lengthSymbolB);
    if(ABC != undefined){
        const [A, B, C] = ABC;

        if(circle.center == A && circle.includesPoint(B) && circle.includesPoint(C)){

            // msg(`common-circle`);
            return new LengthEquality(env, {
                reason : LengthEqualityReason.common_circle,
                auxiliaryShapes : [ circle ],
                shapes : [ lengthSymbolA, lengthSymbolB ]
            });
        }
    }

    return undefined;
}

/**
 * @brief 平行関係と寸法の端点を照合し、平行線間の等長の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lengthSymbolA 一つ目の長さを表す寸法記号。
 * @param lengthSymbolB 二つ目の長さを表す寸法記号。
 * @param parallel_lines 平行関係の対象となる直線の並び。
 * @return 等長を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeEqualLengthByParallelLines(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol, parallel_lines : AbstractLine[]) : LengthEquality | undefined {
    if(!isParallel(env, parallel_lines[0], parallel_lines[1])){
        return undefined;
    }

    if(lengthSymbolA.line != undefined && lengthSymbolB.line != undefined && isParallel(env, lengthSymbolA.line, lengthSymbolB.line)){
    }
    else{
        return undefined;
    }

    const [line1, line2] = parallel_lines;
    for(const lengthSymbol of [lengthSymbolA, lengthSymbolB] ){
        const [A, B] = [ lengthSymbol.pointA, lengthSymbol.pointB ];
        if(line1.includesPoint(A) && line2.includesPoint(B) || line1.includesPoint(B) && line2.includesPoint(A)){
            continue;
        }

        return undefined;
    }

    msg(`parallel-lines`);
    return new LengthEquality(env, {
        reason : LengthEqualityReason.parallel_lines_distance,
        auxiliaryShapes : parallel_lines,
        shapes : [ lengthSymbolA, lengthSymbolB ]
    });
}

/**
 * @brief 登録済みの平行四辺形の対辺なら等長の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lengthSymbolA 一つ目の長さを表す寸法記号。
 * @param lengthSymbolB 二つ目の長さを表す寸法記号。
 * @return 等長を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeEqualLengthByParallelogramOppositeSides(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : LengthEquality | undefined {
    let points = [ lengthSymbolA.pointA, lengthSymbolA.pointB, lengthSymbolB.pointA, lengthSymbolB.pointB];
    points = toClockwisePoints(points);

    const parallelogramClassifier =  getParallelogramClassifier(env, points);
    if(parallelogramClassifier == undefined){
        msg(`no parallelogram`);
        return undefined;
    }

    const parallelogram = new Quadrilateral(env, {
        points,
        lines : []
    });

    // msg(`parallelogram-sides`);
    return new LengthEquality(env, {
        reason : LengthEqualityReason.parallelogram_opposite_sides,
        auxiliaryShapes : [parallelogram],
        shapes : [ lengthSymbolA, lengthSymbolB ]
    });
}

/**
 * @brief 平行四辺形の対角線とその交点から、二等分された等長の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lengthSymbolA 一つ目の長さを表す寸法記号。
 * @param lengthSymbolB 二つ目の長さを表す寸法記号。
 * @return 等長を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeEqualLengthByParallelogramDiagonalBisection(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : LengthEquality | undefined {
    const parallelograms = getParallelogramsByDiagonalLengthSymbols(env, lengthSymbolA, lengthSymbolB);
    for(const parallelogram of parallelograms){
        const diagonal_intersection = parallelogram.diagonalIntersection();
        if(diagonal_intersection != undefined){
            let lengthSymbol_points_pair = [lengthSymbolA.points(), lengthSymbolB.points()];
            if(lengthSymbol_points_pair.every(
                /**
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param x 1番目の比較・演算対象。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                x => x.includes(diagonal_intersection))){

                let lengthSymbol_vertices = lengthSymbol_points_pair.map(
                    /**
                     * @brief 各要素を対応する値へ変換する。
                     * @param x 1番目の比較・演算対象。
                     * @return 対象の点。
                     */
                    x=> x[0] == diagonal_intersection ? x[1] : x[0]);

                if(areSetsEqual(lengthSymbol_vertices, [parallelogram.points[0], parallelogram.points[2]]) ||
                   areSetsEqual(lengthSymbol_vertices, [parallelogram.points[1], parallelogram.points[3]]) ){

                    // msg(`parallelogram-diagonal-bisection`);
                    return new LengthEquality(env, {
                        reason : LengthEqualityReason.parallelogram_diagonal_bisection,
                        auxiliaryShapes : [parallelogram],
                        shapes : [ lengthSymbolA, lengthSymbolB ]
                    });
                }
            }
        }
    }

    return undefined;
}

/**
 * @brief 二つの寸法が同じ等長集合に登録済みなら、その関係を示す命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lengthSymbolA 一つ目の長さを表す寸法記号。
 * @param lengthSymbolB 二つ目の長さを表す寸法記号。
 * @return 等長を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeEqualLengthByEquivalenceClass(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : LengthEquality | undefined {
    if(lengthSymbolA.isEqual(lengthSymbolB)){
        return new LengthEquality(env, {
            reason : LengthEqualityReason.equivalence_class,
            shapes : [ lengthSymbolA, lengthSymbolB ]
        });
    }

    return undefined;
}
