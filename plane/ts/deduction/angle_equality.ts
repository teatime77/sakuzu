/**
 * @file plane/ts/deduction/angle_equality.ts
 * @brief 合同・相似の対応関係から等角の記述を生成し、等角関係を登録する。
 */
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { MyError, TT, msg } from "@i18n";
import type { Angle } from "../dimension_symbol";
import { Angle__setEqualAngleMarks } from "../dimension_symbol";
import { provedColor } from "../display_settings";
import { AngleEqualityReason } from "../enums";
import type { MathEntity } from "../json";
import { addEqualAngles, findTrianglePairByAngles, isEqualAngle } from "../relations";
import { Statement } from "../statement";
import type { PseudoEquation } from "./pseudo_equation";
import { deduceAngleEqualityFromPseudoEquations } from "./pseudo_equation_deduction";
import { reasonMsg } from "./reasons";

/**
 * @brief 理由を伴う等角の記述を表す。
 */
export class AngleEquality extends Statement {
    /**
     * @brief 理由を伴う等角の記述を初期化する。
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
        shapes : MathEntity[] }){
        super(env, obj);

        const angles = this.selectedShapes as Angle[];
        Angle__setEqualAngleMarks(env, angles);
        for(const angle of angles){
            angle.color = provedColor;
        }
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        return this.textReading(TT("the two angles are equal."));
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();

        const [angleA, angleB] = this.selectedShapes as Angle[];
        addEqualAngles(this.env, angleA, angleB);
    }

    /**
     * @brief 記録された理由で推論の対象を再検査する。
     * @return 取得・生成した理由を伴う等角の記述。
     */
    verify() : AngleEquality | undefined {
        let angleEquality : AngleEquality | undefined;

        const [angleA, angleB] = this.selectedShapes as Angle[];

        const reason_str = reasonMsg(this.reason);
        switch(this.reason){
        case AngleEqualityReason.congruent_triangles:
            angleEquality = makeAngleEqualityByCongruentTriangles(this.env, angleA, angleB);
            break;

        case AngleEqualityReason.similar_triangles:
            angleEquality = makeAngleEqualityBySimilarTriangles(this.env, angleA, angleB);
            break;

        case AngleEqualityReason.pseudo_equation:{
                const [eq1, eq2] = this.auxiliaryShapes as PseudoEquation[];
                angleEquality = makeAngleEqualityByPseudoEquations(this.env, eq1, eq2);
            }
            break;

        case AngleEqualityReason.equivalence_class:
            angleEquality = makeAngleEqualityByEquivalenceClass(this.env, angleA, angleB);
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
 * @brief 合同として登録された三角形の対応角から等角の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angleA 一方の角。
 * @param angleB 他方の角。
 * @return 取得・生成した理由を伴う等角の記述。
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
 * @brief 相似として登録された三角形の対応角から等角の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angleA 一方の角。
 * @param angleB 他方の角。
 * @return 取得・生成した理由を伴う等角の記述。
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
 * @brief 二枚の疑似数式カードを比較して等角の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq1 一方の疑似数式。
 * @param eq2 他方の疑似数式。
 * @return 導出できた等角の記述。導出できない場合はundefined。
 */
export function makeAngleEqualityByPseudoEquations(env: Env, eq1 : PseudoEquation, eq2 : PseudoEquation) : AngleEquality | undefined {
    const pair = deduceAngleEqualityFromPseudoEquations(env, eq1, eq2);
    if(pair == undefined){
        msg(`can not deduce angle equality from pseudo-equations`);
        return undefined;
    }

    const [angleA, angleB] = pair;
    return new AngleEquality(env, {
        reason : AngleEqualityReason.pseudo_equation,
        auxiliaryShapes : [ eq1, eq2 ],
        shapes : [ angleA, angleB ]
    });
}

/**
 * @brief 同じ既知の等角グループ（推移律・直角一致）にある二角から等角の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angleA 一方の角。
 * @param angleB 他方の角。
 * @return 成立時は等角の記述、不成立時はundefined。
 */
export function makeAngleEqualityByEquivalenceClass(env: Env, angleA : Angle, angleB : Angle) : AngleEquality | undefined {
    if(angleA != angleB && isEqualAngle(env, angleA, angleB)){
        return new AngleEquality(env, {
            reason : AngleEqualityReason.equivalence_class,
            shapes : [ angleA, angleB ]
        });
    }

    msg(`can not make Angle-Equality by equivalence class`);
    return undefined;
}
