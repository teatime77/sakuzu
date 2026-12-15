/**
 * 図形から得られる等式を扱う。登録済みの幾何関係と選択された対象を使う。
 */
import type { Env } from "../env";
import type { MathEntityJSON } from "../shape_json";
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
 * 選択した図形と理由から導いた等式と、その文字表示。
 */
export class ShapeEquation extends Statement implements EquationTextBlock {
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("ShapeEquation"),
            className: "ShapeEquation",
            reason: this.reason,
            shapes: this.selectedShapes.map(x => x.id),
            auxiliaryShapes: this.auxiliaryShapes.map(x => x.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
            equation: this.equation.str(),
            textBlock: this.textBlock.id,
        };
    }

    /**
     * 対象の関係を表す数式。
     */
    equation : App;
    /**
     * 説明や数式を表示する文字ブロック。
     */
    textBlock : TextBlock;

    /**
     * ShapeEquationの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 成立根拠を表す理由番号。
         */
        reason? : number,
        /**
         * 理由や補助条件を示す図形の並び。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * 処理・関係の対象となる図形の並び。
         */
        shapes : MathEntity[],
        /**
         * 対象の関係を表す数式。
         */
        equation : App }){
        super(env, obj);
        this.equation = obj.equation;

        this.textBlock = makeEquationTextBlock(env, this, this.equation);

        if(this.reason == ShapeEquationReason.sum_of_angles_is_pi && this.auxiliaryShapes.length == 2){
            assert(this.auxiliaryShapes.every(x => x instanceof Angle));

            const [angle1, angle2] = this.auxiliaryShapes as Angle[];
            addSupplementaryAngles(env, angle1, angle2);
            // msg(`add-Supplementary-Angles ${angle1.name} ${angle2.name}`);
        }
    }


    /**
     * 読み上げに用いる構造を返す。
     */
    reading(): Reading {
        // msg(`empty reading:${this.constructor.name}`);
        return this.textReading(TT(""));
    }

    /**
     * 対象を画面に表示する。
     */
    show(){
        this.textBlock.show();
    }

    /**
     * 対象を画面から非表示にする。
     */
    hide(){
        this.textBlock.hide();
    }
}

console.log(`Loaded: shape-equation`);

/**
 * 対象がShapeEquationのインスタンスかを判定する。
 */
export function isShapeEquation(obj : any) : obj is ShapeEquation {
    return obj instanceof ShapeEquation;
}

/**
 * 角を並べ替えて隣接方向を確認し、和が平角となる等式を生成する。
 */
export async function makeSumOfAnglesIsPi(env: Env, angles_arg: Angle[]) : Promise<ShapeEquation | undefined>  {
    const angles_list = permutation(angles_arg);
    for(const angles of angles_list){
        if( range(angles.length - 1).every( i => angles[i].commonLineBA(angles[i + 1]) ) ){
            const [first_angle, last_angle] = [ angles[0], lastItem(angles) ];
            if(first_angle.lineA == last_angle.lineB && first_angle.directionA == - last_angle.directionB){

                const text = angles.map(x => x.name).join(" + ") + " = pi";
                return await makeShapeEquationByEquationText(env, ShapeEquationReason.sum_of_angles_is_pi, angles, text);
            }
        }
    }

    return undefined;
}

/**
 * 外側の角とそれを分ける隣接角を照合し、角の和の等式を生成する。
 */
export async function makeSumOfAnglesIsEqual(env: Env, angles_arg: Angle[]) : Promise<ShapeEquation | undefined>  {
    check(3 <= angles_arg.length);
    const angles_list = permutation(angles_arg);
    for(const angles of angles_list){
        const outer_angle = angles[0];
        const inner_angles = angles.slice(1);
        if(outer_angle.commonLineAA(inner_angles[0]) && outer_angle.commonLineBB(lastItem(inner_angles))){
            if(range(inner_angles.length - 1).every(i => inner_angles[i].commonLineBA(inner_angles[i + 1]))){
                const text = `${outer_angle.name} = ` + inner_angles.map(x => x.name).join(" + ");
                return await makeShapeEquationByEquationText(env, ShapeEquationReason.sum_of_angles_is_equal, angles, text);
            }
        }
    }

    return undefined;
}

/**
 * 選択した三角の向きと交点を照合し、外角の定理の等式を生成する。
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
 * 三角形・四角形の頂点に対応する角を確認し、内角和の等式を生成する。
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
    check(angles.every(x => x.name != ""));

    const text = angles.map(x => x.name).join(" + ") + " = " + sum_angles;
    return await makeShapeEquationByEquationText(env, reason, angles, text);
}

/**
 * 理由に応じて角・寸法などの入力条件を確認し、図形の関係式を生成する。
 */
export async function makeShapeEquation(env: Env, reason : ShapeEquationReason, shapes: Shape[]) : Promise<ShapeEquation | undefined>  {
    switch(reason){
    case ShapeEquationReason.sum_of_angles_is_pi:
    case ShapeEquationReason.sum_of_angles_is_equal:
    case ShapeEquationReason.exterior_angle_theorem:{
        check(shapes.every(x => isAngle(x) && x.name != ""), TT("The selected shapes are not named angles."));
        const angles = shapes as Angle[];

        if(reason == ShapeEquationReason.exterior_angle_theorem){
            return await makeShapeEquationByExteriorAngleTheorem(env, angles);
        }

        const intersections = unique(angles.map(x => intersection));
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

        assert(shapes.every(x => isPoint(x)));
        const angles = findAnglesInPolygon(env, shapes as Point[]);

        return await makeSumOfTriangleQuadrilateralAngles(env, angles, reason);
    }

    default:
        throw new MyError();
    }
}

/**
 * 文字列を等式として解析し、再生時の説明を経て関係式を生成する。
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
        await showAuxiliaryShapes(reason, auxiliaryShapes);
        await speech.waitEnd();
    }

    return new ShapeEquation(env, {
        reason,
        auxiliaryShapes,
        shapes : [],
        equation
    });

}
