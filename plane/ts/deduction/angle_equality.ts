/**
 * @file plane/ts/deduction/angle_equality.ts
 * @brief 角の等しさを扱う。登録済みの幾何関係と選択された対象を使う。
 */
import type { MathEntityJSON } from "../shape_json";
import type { Env } from "../env";
import type { TheoremEvidenceJSON } from "../theorem/theorem_application";
import type { Reading } from "@i18n";
import { MyError, TT, areSetsEqual, assert, msg, permutation, unique } from "@i18n";
import type { Angle } from "../dimension_symbol";
import { Angle__setEqualAngleMarks } from "../dimension_symbol";
import { AngleEqualityReason } from "../enums";
import type { AngleBisector } from "../geometry";
import { toClockwisePoints } from "../geometry_order";
import type { MathEntity } from "../json";
import { addEqualAngles, findTrianglePairByAngles, getAngleUnitVectors, getCommonPointOfLines, isParallel } from "../relations";
import type { Point, Quadrilateral } from "../shape";
import { Statement } from "../statement";
import { reasonMsg } from "./reasons";

/**
 * @brief 二角の等しさを、理由と補助図形とともに表す命題。
 */
export class AngleEquality extends Statement {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("AngleEquality"),
            className: "AngleEquality",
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
     * @brief AngleEqualityの初期状態を、定義に必要な引数と参照から設定する。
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

        const angles = this.selectedShapes as Angle[];
        Angle__setEqualAngleMarks(env, angles);
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        if (this.theorem) {
            return this.textReading(`定理「${this.theorem.name}」より、` + TT("the two angles are equal."));
        }
        return this.textReading(TT("the two angles are equal."));
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();

        const [angleA, angleB] = this.selectedShapes as Angle[];
        addEqualAngles(this.env, angleA, angleB);
    }

    /**
     * @brief 対象の整合条件を確認する。
     * @return 等角を示す導出結果。取得・生成できない場合はundefined。
     */
    verify() : AngleEquality | undefined {
        let angleEquality : AngleEquality | undefined;

        const [angleA, angleB] = this.selectedShapes as Angle[];

        const reason_str = reasonMsg(this.reason);
        switch(this.reason){
        case AngleEqualityReason.vertical_angles:
            angleEquality = makeAngleEqualityByVertical_angles(this.env, angleA, angleB);
            break;

        case AngleEqualityReason.parallel_line_angles:{
                angleEquality = makeAngleEqualityByParallelLines(this.env, angleA, angleB);
            }
            break;

        case AngleEqualityReason.angle_bisector:{

                const angle_bisector = this.auxiliaryShapes[2] as AngleBisector;
                angleEquality = makeAngleEqualityByAngleBisector(this.env, angleA, angleB, angle_bisector);
            }
            break;

        case AngleEqualityReason.congruent_triangles:
            angleEquality = makeAngleEqualityByCongruentTriangles(this.env, angleA, angleB);
            break;

        case AngleEqualityReason.parallelogram_opposite_angles:{
                const parallelogram = this.auxiliaryShapes[0] as Quadrilateral;
                angleEquality = makeAngleEqualityByParallelogramOppositeAngles(this.env, angleA, angleB, parallelogram);
            }
            break;

        case AngleEqualityReason.similar_triangles:
            angleEquality = makeAngleEqualityBySimilarTriangles(this.env, angleA, angleB);
            break;

        default:
            throw new MyError(`unknown Angle-Equality reason: ${this.reason} ${reason_str}`);
        }

        if(angleEquality == undefined){
            throw new MyError(`can not make Angle-Equality: ${reason_str}`)
        }
        else{

            msg(`make Angle-Equality OK: ${reason_str}`)
        }

        return angleEquality;
    }
}

console.log(`Loaded: angle-equality`);

/**
 * @brief 登録済みの合同三角形に対応する角なら、等角の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param angleA 一つ目の角。
 * @param angleB 二つ目の角。
 * @return 等角を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeAngleEqualityByCongruentTriangles(env: Env, angleA : Angle, angleB : Angle) : AngleEquality | undefined {
    const triangleAB = findTrianglePairByAngles(angleA, angleB, env.relations.congruentTriangles);
    if(triangleAB != undefined){
        const [triangleA, triangleB] = triangleAB;

        // msg(`equal angle:congruent triangles`);
        return new AngleEquality(env, {
            reason : AngleEqualityReason.congruent_triangles,
            auxiliaryShapes : [
                triangleA, triangleB
            ],
            shapes : [
                angleA, angleB
            ]
        });
    }
    else{

        msg(`can not find congruent triangles`);

        return undefined;
    }
}

/**
 * @brief 登録済みの相似三角形に対応する角なら、等角の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param angleA 一つ目の角。
 * @param angleB 二つ目の角。
 * @return 等角を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeAngleEqualityBySimilarTriangles(env: Env, angleA : Angle, angleB : Angle) : AngleEquality | undefined {
    const triangleAB = findTrianglePairByAngles(angleA, angleB, env.relations.similarTriangles);
    if(triangleAB != undefined){
        const [triangleA, triangleB] = triangleAB;
        return new AngleEquality(env, {
            reason : AngleEqualityReason.similar_triangles,
            auxiliaryShapes : [ triangleA, triangleB ],
            shapes : [ angleA, angleB ]
        });
    }
    else{

        msg(`can not find similar triangles`);

        return undefined;
    }
}

/**
 * @brief 登録済みの二等辺三角形の底角に対応すれば等角の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param angleA 一つ目の角。
 * @param angleB 二つ目の角。
 * @return 等角を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeAngleEqualityByIsoscelesTriangleBaseAngles(env: Env, angleA : Angle, angleB : Angle) : AngleEquality | undefined {
    for(const [angle1, angle2] of permutation([angleA, angleB])){
        if(angle1.lineA == angle2.lineB && angle1.directionA == - angle2.directionB){
            const triangle = env.relations.isoscelesTriangle.find(
                /**
                 * @brief 検索条件に一致する要素を判定する。
                 * @param x 1番目の比較・演算対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x.points[1] == angle1.intersection && x.points[2] == angle2.intersection);
            if(triangle == undefined){
                return undefined;
            }

            const vertex = getCommonPointOfLines(env, angle1.lineB, angle2.lineA);
            if(vertex != triangle.points[0]){
                return undefined;
            }

            return new AngleEquality(env, {
                reason : AngleEqualityReason.isosceles_triangle_base_angles,
                auxiliaryShapes : [ triangle ],
                shapes : [ angleA, angleB ]
            });
        }
    }

    return undefined;
}

/**
 * @brief 交点・直線・向きが対頂角の条件に合えば等角の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param angleA 一つ目の角。
 * @param angleB 二つ目の角。
 * @return 等角を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeAngleEqualityByVertical_angles(env: Env, angleA : Angle, angleB : Angle) : AngleEquality | undefined {
    if(angleA.intersection == angleB.intersection){
        // msg("intersectionA == intersectionB");
        if(angleA.lineA == angleB.lineA && angleA.lineB == angleB.lineB){
            // msg("lineAA == lineBB & lineAB == lineBB");

            const [ e_AA, e_AB, e_BA, e_BB ] = getAngleUnitVectors(angleA, angleB);
            if(Math.sign(e_AA.dot(e_BA)) == -1 && Math.sign(e_AB.dot(e_BB)) == -1){
                // msg(`equal angle:vertical angle`);
                return new AngleEquality(env, {
                    reason : AngleEqualityReason.vertical_angles,
                    auxiliaryShapes : [
                        angleA.lineA, angleA.lineB
                    ],
                    shapes : [
                        angleA, angleB
                    ]
                });
            }
            else{
                msg(`AA.BA = ${(e_AA.dot(e_BA)).toFixed(1)} : AB.BB = ${(e_AB.dot(e_BB)).toFixed(1)}`)
            }
        }
        return undefined;
    }

    return undefined;
}

/**
 * @brief 共通の横断線と登録済みの平行関係から等角の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param angleA 一つ目の角。
 * @param angleB 二つ目の角。
 * @return 等角を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeAngleEqualityByParallelLines(env: Env, angleA : Angle, angleB : Angle) : AngleEquality | undefined {

    let angle_lines = unique([ angleA.lineA, angleA.lineB, angleB.lineA, angleB.lineB  ]);
    if(angle_lines.length != 3){
        msg("no cross line.");
        return undefined;
    }

    const cross_line = angle_lines.find(
        /**
         * @brief 検索条件に一致する要素を判定する。
         * @param x 直線の処理対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => [ angleA.lineA, angleA.lineB ].includes(x) && [angleB.lineA, angleB.lineB].includes(x));
    assert(cross_line != undefined);

    const parallel_lines = angle_lines.filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param x 直線の処理対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x != cross_line);
    assert(parallel_lines.length == 2);

    if(! isParallel(env, parallel_lines[0], parallel_lines[1])){
        msg("not parallel");
        return undefined;
    }

    let cross_sign : number;
    let parallel_sign : number;

    const [ e_AA, e_AB, e_BA, e_BB ] = getAngleUnitVectors(angleA, angleB);

    if(angleA.lineA == angleB.lineA && angleA.lineA == cross_line && areSetsEqual(parallel_lines, [angleA.lineB, angleB.lineB])){
        // msg("lineA == lineA");

        cross_sign    = Math.sign(e_AA.dot(e_BA));
        parallel_sign = Math.sign(e_AB.dot(e_BB));
    }
    else if(angleA.lineB == angleB.lineB && angleA.lineB == cross_line && areSetsEqual(parallel_lines, [angleA.lineA, angleB.lineA])){
        // msg("lineB == lineB");

        cross_sign    = Math.sign(e_AB.dot(e_BB));
        parallel_sign = Math.sign(e_AA.dot(e_BA));
    }
    else{
        msg("illegal angle");
        return undefined;
    }

    if(cross_sign * parallel_sign == 1){
        // msg(`equal angle:parallel lines`);
        return new AngleEquality(env, {
            reason : AngleEqualityReason.parallel_line_angles,
            auxiliaryShapes : parallel_lines.concat(cross_line),
            shapes : [
                angleA, angleB
            ]
        });
    }
    else{
        msg("make-Equal-Angle:cross_sign * parallel_sign != 1");
        return undefined;
    }
}

/**
 * @brief 指定した二等分線を理由に、二角の等角の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param angleA 一つ目の角。
 * @param angleB 二つ目の角。
 * @param angle_bisector 対象の角の二等分線。
 * @return 等角を示す導出結果。
 */
export function makeAngleEqualityByAngleBisector(env: Env, angleA : Angle, angleB : Angle, angle_bisector : AngleBisector) : AngleEquality {
    const [ lineA, lineB ] = [ angleA.lineA, angleB.lineB ];

    return new AngleEquality(env, {
        reason          : AngleEqualityReason.angle_bisector,
        auxiliaryShapes : [ lineA, lineB, angle_bisector ],
        shapes          : [ angleA, angleB ]
    });
}

/**
 * @brief 登録済みの平行四辺形の対角に当たれば等角の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param angleA 一つ目の角。
 * @param angleB 二つ目の角。
 * @param parallelogram 判定対象の四角形。
 * @return 等角を示す導出結果。取得・生成できない場合はundefined。
 */
export function makeAngleEqualityByParallelogramOppositeAngles(env: Env, angleA : Angle, angleB : Angle, parallelogram : Quadrilateral) : AngleEquality | undefined {
    if(! parallelogram.isParallelogram()){
        return undefined;
    }

    const intersections = [angleA.intersection, angleB.intersection];
    const [pt0, pt1, pt2, pt3] = parallelogram.points;

    if( areSetsEqual([pt0, pt2], intersections) || areSetsEqual([pt1, pt3], intersections ) ){

        const points = toClockwisePoints(parallelogram.points);
        let triad_pair : Point[][];
        if(intersections.includes(points[0])){
            triad_pair = [[points[3], points[0], points[1]], [points[1], points[2], points[3]]]
        }
        else{
            triad_pair = [[points[0], points[1], points[2]], [points[2], points[3], points[0]]]
        }

        const angles = [angleA, angleB];
        if(triad_pair[0][1] == angleB.intersection){
            triad_pair.reverse();
        }
        for(const [idx, triad] of triad_pair.entries()){
            const angle = angles[idx];
            assert(triad[1] == angle.intersection);
            if(angle.lineA.includesPoint(triad[2]) && angle.lineB.includesPoint(triad[0])){
                // msg(`equal angle:parallelogram`);
                return new AngleEquality(env, {
                    reason : AngleEqualityReason.parallelogram_opposite_angles,
                    auxiliaryShapes : [parallelogram],
                    shapes : [
                        angleA, angleB
                    ]
                });
            }
        }
    }

    return undefined;
}
