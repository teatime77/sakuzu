/**
 * @file plane/ts/deduction/length_equality.ts
 * @brief 半径・合同・既知の等長関係を理由に等長の記述を生成する。
 */
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { MyError, TT, msg } from "@i18n";
import type { LengthSymbol } from "../dimension_symbol";
import { LengthSymbol__setEqualLengthKinds } from "../dimension_symbol";
import { provedColor } from "../display_settings";
import { LengthEqualityReason } from "../enums";
import type { MathEntity } from "../json";
import { addEqualLengths, areEqualCircleArcs, findTrianglePairByLengthSymbols, getCommonPoint } from "../relations";
import type { Circle, CircleArc } from "../shape";
import { Statement } from "../statement";
import type { PseudoEquation } from "./pseudo_equation";
import { deduceLengthEqualityFromPseudoEquations } from "./pseudo_equation_deduction";
import { reasonMsg } from "./reasons";

/**
 * @brief 理由を伴う等長の記述を表す。
 */
export class LengthEquality extends Statement {
    /**
     * @brief 理由を伴う等長の記述を初期化する。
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

        const symbols = this.selectedShapes as LengthSymbol[];
        LengthSymbol__setEqualLengthKinds(env, symbols);
        for(const symbol of symbols){
            symbol.color = provedColor;
        }
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        return this.textReading(TT("the two length symbols are of equal length."));
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();

        const [ lengthSymbolA, lengthSymbolB ] = this.selectedShapes as LengthSymbol[];
        addEqualLengths(this.env, lengthSymbolA, lengthSymbolB);
    }

    /**
     * @brief 記録された理由で推論の対象を再検査する。
     * @return 取得・生成した理由を伴う等長の記述。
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
            }
            break;

        case LengthEqualityReason.congruent_triangles:{
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByCongruentTriangles(this.env, lengthSymbolA, lengthSymbolB);
            }
            break;

        case LengthEqualityReason.equivalence_class:{
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByEquivalenceClass(this.env, lengthSymbolA, lengthSymbolB);
            }
            break;

        case LengthEqualityReason.pseudo_equation:{
                const [eq1, eq2] = this.auxiliaryShapes as PseudoEquation[];
                lengthEquality = makeEqualLengthByPseudoEquations(this.env, eq1, eq2);
            }
            break;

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
 * @brief 対象が理由を伴う等長の記述かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isLengthEquality(obj : any) : obj is LengthEquality {
    return obj instanceof LengthEquality;
}

/**
 * @brief 合同三角形の対応辺を表す二記号から等長の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param lengthSymbolA 一方の長さ記号。
 * @param lengthSymbolB 他方の長さ記号。
 * @return 取得・生成した理由を伴う等長の記述。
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
 * @brief 同じ円または等半径登録のある円の半径記号から等長の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param lengthSymbolA 一方の長さ記号。
 * @param lengthSymbolB 他方の長さ記号。
 * @return 取得・生成した理由を伴う等長の記述。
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
 * @brief 共有端を中心とする円に残る両端が所属するとき、等長の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param lengthSymbolA 一方の長さ記号。
 * @param lengthSymbolB 他方の長さ記号。
 * @param circle 参照する円または円弧。
 * @return 取得・生成した理由を伴う等長の記述。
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
 * @brief 同じ既知の等長グループにある二記号から等長の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param lengthSymbolA 一方の長さ記号。
 * @param lengthSymbolB 他方の長さ記号。
 * @return 取得・生成した理由を伴う等長の記述。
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

/**
 * @brief 二枚の疑似数式カードを比較して等長の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq1 一方の疑似数式。
 * @param eq2 他方の疑似数式。
 * @return 導出できた等長の記述。導出できない場合はundefined。
 */
export function makeEqualLengthByPseudoEquations(env: Env, eq1 : PseudoEquation, eq2 : PseudoEquation) : LengthEquality | undefined {
    const pair = deduceLengthEqualityFromPseudoEquations(env, eq1, eq2);
    if(pair == undefined){
        msg(`can not deduce length equality from pseudo-equations`);
        return undefined;
    }

    const [lengthSymbolA, lengthSymbolB] = pair;
    return new LengthEquality(env, {
        reason : LengthEqualityReason.pseudo_equation,
        auxiliaryShapes : [ eq1, eq2 ],
        shapes : [ lengthSymbolA, lengthSymbolB ]
    });
}
