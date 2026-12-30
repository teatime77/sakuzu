/**
 * @file plane/ts/deduction/algebra_deduction.ts
 * @brief 疑似数式カード同士の純粋な代数消去から等角・等長・等積・比例式を統一的に導出する。
 */
import type { Reading } from "@i18n";
import { TT } from "@i18n";
import type { Angle, LengthSymbol } from "../entities/dimension_symbol";
import { Angle__setEqualAngleMarks, LengthSymbol__setEqualLengthKinds } from "../entities/dimension_symbol";
import { provedColor } from "../core/display_settings";
import type { Env } from "../core/env";
import type { MathEntity } from "../core/json";
import { addEqualAngles, addEqualAreas, addEqualLengths } from "../relations/relations";
import type { Polygon } from "../entities/shape";
import { Polygon__setEqualAreaMarks } from "../entities/shape";
import { Statement } from "../entities/statement";
import type { PseudoEquation } from "./pseudo_equation";
import {
    deduceAngleEqualityFromPseudoEquations,
    deduceAreaEqualityFromPseudoEquations,
    deduceAreaEqualityFromRatio,
    deduceLengthEqualityFromPseudoEquations,
    deduceLengthEqualityFromSingleRatio,
    deduceLengthRatioFromPseudoEquations,
    hasEquivalentPseudoEquation,
} from "./pseudo_equation_deduction";

/**
 * @brief 代数消去で導出される等値関係の種別を表す。
 */
export type AlgebraDeductionKind = "equal_angle" | "equal_length" | "equal_area";

/**
 * @brief 疑似数式カードの比較・消去によって導出された等角・等長・等積の記述を表す。
 */
export class AlgebraDeduction extends Statement {
    /**
     * @brief 導出された等値関係の種別。
     */
    readonly deductionKind: AlgebraDeductionKind;

    /**
     * @brief 代数消去による等値記述を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 導出種別・根拠カード・導出対象図形。
     */
    constructor(env: Env, obj: {
        /**
         * @brief 導出種別。
         */
        deductionKind: AlgebraDeductionKind;
        /**
         * @brief 導出対象となる2図形。
         */
        shapes: MathEntity[];
        /**
         * @brief 根拠となった疑似数式カード一覧。
         */
        auxiliaryShapes?: MathEntity[];
    }) {
        super(env, {
            shapes: obj.shapes,
            auxiliaryShapes: obj.auxiliaryShapes,
        });
        this.deductionKind = obj.deductionKind;

        if (this.deductionKind === "equal_angle") {
            const angles = this.selectedShapes as Angle[];
            Angle__setEqualAngleMarks(env, angles);
            for (const angle of angles) {
                angle.color = provedColor;
            }
        }
        else if (this.deductionKind === "equal_length") {
            const symbols = this.selectedShapes as LengthSymbol[];
            LengthSymbol__setEqualLengthKinds(env, symbols);
            for (const sym of symbols) {
                sym.color = provedColor;
            }
        }
        else if (this.deductionKind === "equal_area") {
            const polygons = this.selectedShapes as Polygon[];
            Polygon__setEqualAreaMarks(env, polygons);
            for (const poly of polygons) {
                poly.color = provedColor;
            }
        }
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 読み上げ文。
     */
    reading(): Reading {
        if (this.deductionKind === "equal_angle") {
            return this.textReading(TT("the two angles are equal."));
        }
        if (this.deductionKind === "equal_length") {
            return this.textReading(TT("the two length symbols are of equal length."));
        }
        return this.textReading(TT("the two figures have equal area."));
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        if (this.deductionKind === "equal_angle") {
            const [a, b] = this.selectedShapes as Angle[];
            addEqualAngles(this.env, a, b);
        }
        else if (this.deductionKind === "equal_length") {
            const [a, b] = this.selectedShapes as LengthSymbol[];
            addEqualLengths(this.env, a, b);
        }
        else if (this.deductionKind === "equal_area") {
            const [a, b] = this.selectedShapes as Polygon[];
            addEqualAreas(this.env, a, b);
        }
    }
}

/**
 * @brief 対象が代数消去の記述かどうか調べる。
 * @param obj 判定対象の値。
 * @return AlgebraDeductionであればtrue。
 */
export function isAlgebraDeduction(obj: unknown): obj is AlgebraDeduction {
    return obj instanceof AlgebraDeduction;
}

/**
 * @brief 2枚の疑似数式カード（または同一比例式カードの自己簡約）から等角・等長・等積・新比例式を統一的に導出する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq1 1枚目の疑似数式カード。
 * @param eq2 2枚目の疑似数式カード。
 * @return 導出されたAlgebraDeductionまたは新しいPseudoEquation。導出できない場合はundefined。
 */
export function deduceFromPseudoEquations(
    env: Env,
    eq1: PseudoEquation,
    eq2: PseudoEquation
): AlgebraDeduction | PseudoEquation | undefined {
    if (eq1 === eq2) {
        const singlePair = deduceLengthEqualityFromSingleRatio(env, eq1);
        if (singlePair !== undefined) {
            return new AlgebraDeduction(env, {
                deductionKind: "equal_length",
                shapes: [singlePair[0], singlePair[1]],
                auxiliaryShapes: [eq1],
            });
        }
        return undefined;
    }

    const anglePair = deduceAngleEqualityFromPseudoEquations(env, eq1, eq2);
    if (anglePair !== undefined) {
        return new AlgebraDeduction(env, {
            deductionKind: "equal_angle",
            shapes: [anglePair[0], anglePair[1]],
            auxiliaryShapes: [eq1, eq2],
        });
    }

    const lengthPair = deduceLengthEqualityFromPseudoEquations(env, eq1, eq2);
    if (lengthPair !== undefined) {
        return new AlgebraDeduction(env, {
            deductionKind: "equal_length",
            shapes: [lengthPair[0], lengthPair[1]],
            auxiliaryShapes: [eq1, eq2],
        });
    }

    const areaPair = deduceAreaEqualityFromPseudoEquations(env, eq1, eq2);
    if (areaPair !== undefined) {
        return new AlgebraDeduction(env, {
            deductionKind: "equal_area",
            shapes: [areaPair[0], areaPair[1]],
            auxiliaryShapes: [eq1, eq2],
        });
    }

    const ratioEq = deduceLengthRatioFromPseudoEquations(env, eq1, eq2);
    if (ratioEq !== undefined && !hasEquivalentPseudoEquation(env, ratioEq)) {
        return ratioEq;
    }

    return undefined;
}

/**
 * @brief 比例式カード（a:b = c:d）と2つの論理長方形（ad, bc）から等積を導出する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq 比例式カード。
 * @param polyA 一方の多角形。
 * @param polyB 他方の多角形。
 * @return 導出できたAlgebraDeduction。導出できない場合はundefined。
 */
export function deduceRectangleAreaFromRatio(
    env: Env,
    eq: PseudoEquation,
    polyA: Polygon,
    polyB: Polygon
): AlgebraDeduction | undefined {
    const pair = deduceAreaEqualityFromRatio(env, eq, polyA, polyB);
    if (pair === undefined) {
        return undefined;
    }
    return new AlgebraDeduction(env, {
        deductionKind: "equal_area",
        shapes: [pair[0], pair[1]],
        auxiliaryShapes: [eq],
    });
}
