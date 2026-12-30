/**
 * @file plane/ts/deduction/pseudo_equation.ts
 * @brief 数式を使わずに幾何関係を局所図カード（疑似数式）として保持し、幾何関係へ登録する本体クラスを提供する。
 */
import type { Reading, Vec2 } from "@i18n";
import { TT } from "@i18n";
import type { Angle, LengthSymbol } from "../entities/dimension_symbol";
import { PseudoEquationKind } from "../core/enums";
import type { Env } from "../core/env";
import type { MathEntity } from "../core/entity_base";
import type { AngleSumRelation, AreaSumRelation, LengthRatioRelation, LengthSumRelation } from "../relations/relations";
import { addAngleSum, addAreaSum, addLengthRatio, addLengthSum } from "../relations/relations";
import type { Polygon } from "../entities/polygon";
import { Statement } from "../entities/statement";
import type { PseudoEquationCardRect } from "./pseudo_equation_render";
import { drawPseudoEquationCard, getPseudoEquationCardRect, isNearPseudoEquationCard } from "./pseudo_equation_render";

export type { PseudoEquationCardRect };

/**
 * @brief 角の定数和（直角・平角・周角）を表す種別。
 */
export type SumEquationConstantKind = "right" | "pi" | "two_pi";

/**
 * @brief 角・長さ・面積などの量に共通する和の等式（termsの和＝totalまたは定数和）を表す。
 */
export interface SumEquation<T> {
    /**
     * @brief 左辺を構成する量の配列。
     */
    readonly terms : T[];
    /**
     * @brief 右辺となる全体の量。定数和の場合はundefined。
     */
    readonly total? : T;
    /**
     * @brief 定数和の種別。通常の分割和ではundefined。
     */
    readonly constantKind? : SumEquationConstantKind;
}

/**
 * @brief キャンバス左側に局所図として表示する疑似数式を表す。
 */
export class PseudoEquation extends Statement {
    /**
     * @brief 疑似数式の種類。
     */
    kind : PseudoEquationKind;
    /**
     * @brief 和の左辺を構成する角の配列。
     */
    terms : Angle[];
    /**
     * @brief 和の右辺となる全体の角。平角または長さの和の場合はundefined。
     */
    total : Angle | undefined;
    /**
     * @brief 長さの和の左辺を構成する長さ記号の配列。
     */
    lengthTerms : LengthSymbol[];
    /**
     * @brief 長さの和の右辺となる全体の長さ記号。
     */
    lengthTotal : LengthSymbol | undefined;
    /**
     * @brief 面積の和の左辺を構成する多角形の配列。
     */
    areaTerms : Polygon[];
    /**
     * @brief 面積の和の右辺となる全体の多角形。
     */
    areaTotal : Polygon | undefined;
    /**
     * @brief 比例式の左辺分子を構成する長さ記号の配列。
     */
    ratioLeftNum : LengthSymbol[];
    /**
     * @brief 比例式の左辺分母を構成する長さ記号の配列。
     */
    ratioLeftDen : LengthSymbol[];
    /**
     * @brief 比例式の右辺分子を構成する長さ記号の配列。
     */
    ratioRightNum : LengthSymbol[];
    /**
     * @brief 比例式の右辺分母を構成する長さ記号の配列。
     */
    ratioRightDen : LengthSymbol[];

    /**
     * @brief 疑似数式を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 疑似数式の種別・構成要素・補助図形。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 疑似数式の種類。
         */
        kind : PseudoEquationKind,
        /**
         * @brief 角の和の左辺を構成する角の配列。
         */
        terms? : Angle[],
        /**
         * @brief 角の和の右辺となる全体の角。
         */
        total? : Angle,
        /**
         * @brief 長さの和の左辺を構成する長さ記号の配列。
         */
        lengthTerms? : LengthSymbol[],
        /**
         * @brief 長さの和の右辺となる全体の長さ記号。
         */
        lengthTotal? : LengthSymbol,
        /**
         * @brief 面積の和の左辺を構成する多角形の配列。
         */
        areaTerms? : Polygon[],
        /**
         * @brief 面積の和の右辺となる全体の多角形。
         */
        areaTotal? : Polygon,
        /**
         * @brief 比例式の左辺分子。
         */
        ratioLeftNum? : LengthSymbol[],
        /**
         * @brief 比例式の左辺分母。
         */
        ratioLeftDen? : LengthSymbol[],
        /**
         * @brief 比例式の右辺分子。
         */
        ratioRightNum? : LengthSymbol[],
        /**
         * @brief 比例式の右辺分母。
         */
        ratioRightDen? : LengthSymbol[],
        /**
         * @brief 補助対象となる図形配列。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * @brief 選択対象となる図形配列。
         */
        shapes : MathEntity[] }){
        super(env, {
            reason : obj.kind,
            shapes : obj.shapes,
            auxiliaryShapes : obj.auxiliaryShapes,
        });
        this.kind = obj.kind;
        this.terms = obj.terms ?? [];
        this.total = obj.total;
        this.lengthTerms = obj.lengthTerms ?? [];
        this.lengthTotal = obj.lengthTotal;
        this.areaTerms = obj.areaTerms ?? [];
        this.areaTotal = obj.areaTotal;
        this.ratioLeftNum = obj.ratioLeftNum ?? [];
        this.ratioLeftDen = obj.ratioLeftDen ?? [];
        this.ratioRightNum = obj.ratioRightNum ?? [];
        this.ratioRightDen = obj.ratioRightDen ?? [];
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading() : Reading {
        return this.textReading(TT(""));
    }

    /**
     * @brief この疑似数式に対応する角の和の関係を取得する。
     * @return 角の和の関係データ。
     */
    toAngleSumRelation() : AngleSumRelation {
        if(this.kind == PseudoEquationKind.angle_sum_pi){
            return {
                kind : "pi",
                terms : this.terms.slice(),
            };
        }
        else if(this.kind == PseudoEquationKind.angle_sum_right){
            return {
                kind : "right",
                terms : this.terms.slice(),
            };
        }
        else if(this.kind == PseudoEquationKind.angle_sum_2pi){
            return {
                kind : "two_pi",
                terms : this.terms.slice(),
            };
        }
        else{
            return {
                kind : "equal",
                terms : this.terms.slice(),
                total : this.total,
            };
        }
    }

    /**
     * @brief この疑似数式を統一的な角の和等式として取得する。
     * @return 角の和等式。角の和でない場合はundefined。
     */
    toAngleSumEquation() : SumEquation<Angle> | undefined {
        if(this.kind == PseudoEquationKind.angle_sum_pi){
            return {
                terms : this.terms.slice(),
                constantKind : "pi",
            };
        }
        else if(this.kind == PseudoEquationKind.angle_sum_right){
            return {
                terms : this.terms.slice(),
                constantKind : "right",
            };
        }
        else if(this.kind == PseudoEquationKind.angle_sum_2pi){
            return {
                terms : this.terms.slice(),
                constantKind : "two_pi",
            };
        }
        else if(this.kind == PseudoEquationKind.angle_sum_equal && this.total != undefined){
            return {
                terms : this.terms.slice(),
                total : this.total,
            };
        }
        return undefined;
    }

    /**
     * @brief この疑似数式に対応する長さの和の関係を取得する。
     * @return 長さの和の関係データ。長さの和でない場合はundefined。
     */
    toLengthSumRelation() : LengthSumRelation | undefined {
        if(this.kind != PseudoEquationKind.length_sum_equal || this.lengthTotal == undefined){
            return undefined;
        }
        return {
            terms : this.lengthTerms.slice(),
            total : this.lengthTotal,
        };
    }

    /**
     * @brief この疑似数式を統一的な長さの和等式として取得する。
     * @return 長さの和等式。長さの和でない場合はundefined。
     */
    toLengthSumEquation() : SumEquation<LengthSymbol> | undefined {
        const rel = this.toLengthSumRelation();
        if(rel == undefined){
            return undefined;
        }
        return {
            terms : rel.terms,
            total : rel.total,
        };
    }

    /**
     * @brief この疑似数式に対応する面積の和の関係を取得する。
     * @return 面積の和の関係データ。面積の和でない場合はundefined。
     */
    toAreaSumRelation() : AreaSumRelation | undefined {
        if((this.kind != PseudoEquationKind.area_sum_equal && this.kind != PseudoEquationKind.area_half_equal)
            || this.areaTotal == undefined){
            return undefined;
        }
        return {
            terms : this.areaTerms.slice(),
            total : this.areaTotal,
        };
    }

    /**
     * @brief この疑似数式を統一的な面積の和等式として取得する。
     * @return 面積の和等式。面積の和でない場合はundefined。
     */
    toAreaSumEquation() : SumEquation<Polygon> | undefined {
        const rel = this.toAreaSumRelation();
        if(rel == undefined){
            return undefined;
        }
        return {
            terms : rel.terms,
            total : rel.total,
        };
    }

    /**
     * @brief この疑似数式に対応する比例関係を取得する。
     * @return 比例関係データ。比例式でない場合はundefined。
     */
    toLengthRatioRelation() : LengthRatioRelation | undefined {
        if(this.kind != PseudoEquationKind.length_ratio){
            return undefined;
        }
        if(this.ratioLeftNum.length == 0 && this.ratioLeftDen.length == 0
            && this.ratioRightNum.length == 0 && this.ratioRightDen.length == 0){
            return undefined;
        }
        return {
            leftNum : this.ratioLeftNum.slice(),
            leftDen : this.ratioLeftDen.slice(),
            rightNum : this.ratioRightNum.slice(),
            rightDen : this.ratioRightDen.slice(),
        };
    }

    /**
     * @brief この疑似数式の幾何関係を所属Envへ登録する。
     */
    setRelations() : void {
        super.setRelations();

        if(this.kind == PseudoEquationKind.length_sum_equal){
            const rel = this.toLengthSumRelation();
            if(rel != undefined){
                addLengthSum(this.env, rel);
            }
        }
        else if(this.kind == PseudoEquationKind.length_ratio){
            const rel = this.toLengthRatioRelation();
            if(rel != undefined){
                addLengthRatio(this.env, rel);
            }
        }
        else if(this.kind == PseudoEquationKind.area_sum_equal || this.kind == PseudoEquationKind.area_half_equal){
            const rel = this.toAreaSumRelation();
            if(rel != undefined){
                addAreaSum(this.env, rel);
            }
        }
        else{
            addAngleSum(this.env, this.toAngleSumRelation());
        }
    }

    /**
     * @brief キャンバス左側におけるこのカードの描画矩形を計算する。
     * @return カードのピクセル矩形。非表示または未登録時はundefined。
     */
    getCardRect() : PseudoEquationCardRect | undefined {
        return getPseudoEquationCardRect(this, isPseudoEquation);
    }

    /**
     * @brief 指定座標がこの疑似数式カードの枠内にあるか調べる。
     * @param position 位置を表す二次元座標。
     * @return 枠内にある場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        return isNearPseudoEquationCard(this, position, this.getCardRect());
    }

    /**
     * @brief キャンバス左側に灰色の枠と局所図を描画する。
     */
    draw() : void {
        drawPseudoEquationCard(this, this.getCardRect());
    }
}

console.log(`Loaded: pseudo-equation`);

/**
 * @brief 対象が疑似数式かどうか調べる。
 * @param obj 判定対象の値。
 * @return PseudoEquationであればtrue、それ以外はfalse。
 */
export function isPseudoEquation(obj : any) : obj is PseudoEquation {
    return obj instanceof PseudoEquation;
}
