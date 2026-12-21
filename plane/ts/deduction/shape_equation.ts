/**
 * @file plane/ts/deduction/shape_equation.ts
 * @brief 名前付きの角と既存の頂点から、角の和を表す等式を生成する。
 */
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { areSetsEqual, assert, check, intersection, msg, MyError, permutation, range, TT, unique } from "@i18n";
import type { App } from "@parser";
import { parseMath } from "@parser";
import { lastItem } from "../collections";
import { Angle, isAngle } from "../dimension_symbol";
import { ShapeEquationReason } from "../enums";
import type { EquationTextBlock } from "../equation_text";
import { makeEquationTextBlock } from "../equation_text";
import type { MathEntity, TextBlock } from "../json";
import { showAuxiliaryShapes, speakReason } from "../narration";
import { addSupplementaryAngles, findAnglesInPolygon, getCommonPointOfLines } from "../relations";
import type { Point, Shape } from "../shape";
import { isPoint } from "../shape";
import { Statement } from "../statement";

/**
 * @brief 図形から得られた等式を表す。
 */
export class ShapeEquation extends Statement implements EquationTextBlock {
    /**
     * @brief 図形に対応する等式の数式木。
     */
    equation : App;
    /**
     * @brief 数式または文章を表示する文字要素。
     */
    textBlock : TextBlock;

    /**
     * @brief 図形から得られた等式を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 成立の理由を表す列挙値。
         */
        reason? : number,
        /**
         * @brief 理由の説明で参照する補助対象。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * @brief 操作・制約・履歴の対象とする作図要素。
         */
        shapes : MathEntity[],
        /**
         * @brief 図形に対応する等式の数式木。
         */
        equation : App }){
        super(env, obj);
        this.equation = obj.equation;

        this.textBlock = makeEquationTextBlock(env, this, this.equation);

        if(this.reason == ShapeEquationReason.sum_of_angles_is_pi && this.auxiliaryShapes.length == 2){
            assert(this.auxiliaryShapes.every(
                /**
                 * @brief すべての要素に要求する条件を判定する。
                 * @param x X成分または演算の入力値。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x instanceof Angle));

            const [angle1, angle2] = this.auxiliaryShapes as Angle[];
            addSupplementaryAngles(env, angle1, angle2);
            // msg(`add-Supplementary-Angles ${angle1.name} ${angle2.name}`);
        }
    }


    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        // msg(`empty reading:${this.constructor.name}`);
        return this.textReading(TT(""));
    }

    /**
     * @brief この要素に対応する表示を見える状態にする。
     */
    show(){
        this.textBlock.show();
    }

    /**
     * @brief この要素に対応する表示を隠す。
     */
    hide(){
        this.textBlock.hide();
    }
}

console.log(`Loaded: shape-equation`);

/**
 * @brief 対象が図形から得られた等式かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isShapeEquation(obj : any) : obj is ShapeEquation {
    return obj instanceof ShapeEquation;
}

/**
 * @brief 向きを保って連結できる角列から和が平角の等式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angles_arg 等式に使う角の入力列。
 * @return 成立時の等式と補助対象。成立しない場合はundefined。
 */
export async function makeSumOfAnglesIsPi(env: Env, angles_arg: Angle[]) : Promise<ShapeEquation | undefined>  {
    const angles_list = permutation(angles_arg);
    for(const angles of angles_list){
        if( range(angles.length - 1).every(
            /**
             * @brief すべての要素に要求する条件を判定する。
             * @param i 対象の添字。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            i => angles[i].commonLineBA(angles[i + 1]) ) ){
            const [first_angle, last_angle] = [ angles[0], lastItem(angles) ];
            if(first_angle.lineA == last_angle.lineB && first_angle.directionA == - last_angle.directionB){

                const text = angles.map(
                    /**
                     * @brief 各要素を出力用の値へ変換する。
                     * @param x X成分または演算の入力値。
                     * @return 取得・生成した文字列。
                     */
                    x => x.name).join(" + ") + " = pi";
                return await makeShapeEquationByEquationText(env, ShapeEquationReason.sum_of_angles_is_pi, angles, text);
            }
        }
    }

    return undefined;
}

/**
 * @brief 全体の角と連結する部分角から角の和の等式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angles_arg 等式に使う角の入力列。
 * @return 取得・生成した図形から得られた等式。非同期の完了時に返す。
 */
export async function makeSumOfAnglesIsEqual(env: Env, angles_arg: Angle[]) : Promise<ShapeEquation | undefined>  {
    check(3 <= angles_arg.length);
    const angles_list = permutation(angles_arg);
    for(const angles of angles_list){
        const outer_angle = angles[0];
        const inner_angles = angles.slice(1);
        if(outer_angle.commonLineAA(inner_angles[0]) && outer_angle.commonLineBB(lastItem(inner_angles))){
            if(range(inner_angles.length - 1).every(
                /**
                 * @brief すべての要素に要求する条件を判定する。
                 * @param i 対象の添字。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                i => inner_angles[i].commonLineBA(inner_angles[i + 1]))){
                const text = `${outer_angle.name} = ` + inner_angles.map(
                    /**
                     * @brief 各要素を出力用の値へ変換する。
                     * @param x X成分または演算の入力値。
                     * @return 取得・生成した文字列。
                     */
                    x => x.name).join(" + ");
                return await makeShapeEquationByEquationText(env, ShapeEquationReason.sum_of_angles_is_equal, angles, text);
            }
        }
    }

    return undefined;
}

/**
 * @brief 外角と対する二角の線構成を照合して等式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angles 対象の角の配列。
 * @return 取得・生成した図形から得られた等式。非同期の完了時に返す。
 */
export async function makeShapeEquationByExteriorAngleTheorem(env: Env, angles: Angle[]) : Promise<ShapeEquation | undefined>  {
    for(const [angle1, angle2, angle3] of permutation(angles)){
        if(angle1.lineA == angle2.lineB && angle1.directionA == - angle2.directionB){
            const intersection = getCommonPointOfLines(env, angle1.lineB, angle2.lineA);
            if(angle3.intersection == intersection){
                if(areSetsEqual([angle1.lineB, angle2.lineA], [angle3.lineA, angle3.lineB])){

                    const text = `${angle1.name} + ${angle2.name} = ${angle3.name}`;
                    return await makeShapeEquationByEquationText(env, ShapeEquationReason.exterior_angle_theorem, angles, text);
                }
            }
        }
    }

    return undefined;
}

/**
 * @brief 名前付きの内角から三角形または四角形の内角和を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angles 対象の角の配列。
 * @param reason 選択した成立理由。
 * @return 取得・生成した図形から得られた等式。非同期の完了時に返す。
 */
export async function makeSumOfTriangleQuadrilateralAngles(env: Env, angles: Angle[], reason : ShapeEquationReason) : Promise<ShapeEquation | undefined>  {
    let num_vertices : number;
    let sum_angles : string;
    if(reason == ShapeEquationReason.sum_of_interior_angles_of_triangle_is_pi){
        num_vertices = 3;
        sum_angles   = "pi";
    }
    else{
        num_vertices = 4;
        sum_angles   = "2 * pi";
    }

    check(angles.length == num_vertices);
    check(angles.every(
        /**
         * @brief すべての要素に要求する条件を判定する。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.name != ""));

    const text = angles.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した文字列。
         */
        x => x.name).join(" + ") + " = " + sum_angles;
    return await makeShapeEquationByEquationText(env, reason, angles, text);
}

/**
 * @brief 選択理由と対象の構成に応じて図形由来の等式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param reason 選択した成立理由。
 * @param shapes 対象となる作図要素の配列。
 * @return 取得・生成した図形から得られた等式。非同期の完了時に返す。
 */
export async function makeShapeEquation(env: Env, reason : ShapeEquationReason, shapes: Shape[]) : Promise<ShapeEquation | undefined>  {
    switch(reason){
    case ShapeEquationReason.sum_of_angles_is_pi:
    case ShapeEquationReason.sum_of_angles_is_equal:
    case ShapeEquationReason.exterior_angle_theorem:{
        check(shapes.every(
            /**
             * @brief すべての要素に要求する条件を判定する。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => isAngle(x) && x.name != ""), TT("The selected shapes are not named angles."));
        const angles = shapes as Angle[];

        if(reason == ShapeEquationReason.exterior_angle_theorem){
            return await makeShapeEquationByExteriorAngleTheorem(env, angles);
        }

        const intersections = unique(angles.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成したの配列。
             */
            x => intersection));
        if(intersections.length != 1){
            msg(TT("The vertices of the angles do not match."));
            return undefined;
        }

        if(reason == ShapeEquationReason.sum_of_angles_is_pi){

            return await makeSumOfAnglesIsPi(env, angles);
        }
        else{

            return await makeSumOfAnglesIsEqual(env, angles);
        }
    }

    case ShapeEquationReason.sum_of_interior_angles_of_triangle_is_pi:
    case ShapeEquationReason.sum_of_interior_angles_of_quadrilateral_is_2pi:{

        assert(shapes.every(
            /**
             * @brief すべての要素に要求する条件を判定する。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => isPoint(x)));
        const angles = findAnglesInPolygon(env, shapes as Point[]);

        return await makeSumOfTriangleQuadrilateralAngles(env, angles, reason);
    }

    default:
        throw new MyError();
    }
}

/**
 * @brief 文字列を等式として解析し、図形由来の式と文字表示を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param reason 選択した成立理由。
 * @param auxiliaryShapes 理由で参照する補助対象。
 * @param text 表示・解析・読み上げに使う文字列。
 * @return 取得・生成した図形から得られた等式。非同期の完了時に返す。
 */
export async function makeShapeEquationByEquationText(env: Env, reason : ShapeEquationReason, auxiliaryShapes : MathEntity[], text : string) : Promise<ShapeEquation | undefined> {
    // msg(`angles eq: ${text}`);

    const equation = parseMath(text) as App;
    if(! equation.isEq()){
        msg(`can not make an equation: ${text}`);
        return undefined;
    }

    if(env.playback.View__isPlayBack){
        const speech = env.speech!;
        await speakReason(speech, reason);
        await showAuxiliaryShapes(auxiliaryShapes);
        await speech.waitEnd();
    }

    return new ShapeEquation(env, {
        reason,
        auxiliaryShapes,
        shapes : [],
        equation
    });

}
