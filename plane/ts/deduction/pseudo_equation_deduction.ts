/**
 * @file plane/ts/deduction/pseudo_equation_deduction.ts
 * @brief 疑似数式の統一的な和等式推論と、角・長さ・面積・比例の各ドメインの生成および導出ロジックを提供する。
 */
import { lastItem, msg, MyError, permutation, range, TT, unique } from "@i18n";
import type { Angle, LengthSymbol } from "../dimension_symbol";
import { isAngle, isLengthSymbol } from "../dimension_symbol";
import { PseudoEquationKind } from "../enums";
import type { Env } from "../env";
import type { AngleSumRelation, LengthRatioRelation } from "../relations";
import { getCommonLineOfPoints, getParallelLines, getTrianglesByLengthSymbol, isEqualAngle, isEqualArea, isEqualLength, isPerpendicular } from "../relations";
import type { Point, Shape } from "../shape";
import { pairKey, Polygon } from "../shape";
import type { SumEquation } from "./pseudo_equation";
import { PseudoEquation } from "./pseudo_equation";

// ============================================================================
// 統一処理：量（角・長さ・面積）に共通する和の等式推論
// ============================================================================

/**
 * @brief 二つのリストから同値な組を1対1で消去し、残った組を返す。
 * @param listA 一方のリスト。
 * @param listB 他方のリスト。
 * @param isEqual 二要素が既知の関係で等しいか判定する関数。
 * @param stopAtSinglePair 残り1対1になった時点で消去を止める場合はtrue。
 * @return 消去後に残った二つのリストの組。
 */
function cancelEqualItems<T>(
    listA : T[],
    listB : T[],
    isEqual : (a : T, b : T) => boolean,
    stopAtSinglePair : boolean
) : [T[], T[]] {
    const remA = listA.slice();
    const remB = listB.slice();

    // まず同一オブジェクト同士を優先して消去する。
    for(let i = remA.length - 1; i >= 0; i--){
        if(stopAtSinglePair && remA.length == 1 && remB.length == 1){
            break;
        }
        const matchIdx = remB.indexOf(remA[i]);
        if(matchIdx != -1){
            remA.splice(i, 1);
            remB.splice(matchIdx, 1);
        }
    }

    // 次に既知の同値関係にある組を消去する。
    for(let i = remA.length - 1; i >= 0; i--){
        if(stopAtSinglePair && remA.length == 1 && remB.length == 1){
            break;
        }
        const a = remA[i];
        const matchIdx = remB.findIndex(
            /**
             * @brief 既知の同値関係で一致するか調べる。
             * @param b 比較対象の要素。
             * @return 等しければtrue。
             */
            b => isEqual(a, b));
        if(matchIdx != -1){
            remA.splice(i, 1);
            remB.splice(matchIdx, 1);
        }
    }

    return [remA, remB];
}

/**
 * @brief 二つの和の等式（定数和または分割和）から和の等式・差の消去・半分規則で等値ペアを統一的に導出する。
 * @param eq1 一方の和の等式。
 * @param eq2 他方の和の等式。
 * @param isEqual 二要素が既知の同値関係で等しいか判定する関数。
 * @param isSame 二要素が同一対象か判定する関数。
 * @return 導出できた等値ペア。導出できない場合はundefined。
 */
function deduceEqualityFromSumEquations<T>(
    eq1 : SumEquation<T>,
    eq2 : SumEquation<T>,
    isEqual : (a : T, b : T) => boolean,
    isSame : (a : T, b : T) => boolean
) : [T, T] | undefined {
    // 1. 両方が同じ定数和（直角・平角・周角など）の場合：
    if(eq1.constantKind != undefined && eq1.constantKind == eq2.constantKind){
        // 2*a = 定数, 2*b = 定数 => a = b（等しいものの半分は等しい）。
        if(eq1.terms.length == 2 && eq2.terms.length == 2
            && isEqual(eq1.terms[0], eq1.terms[1])
            && isEqual(eq2.terms[0], eq2.terms[1])
            && !isSame(eq1.terms[0], eq2.terms[0])){
            return [eq1.terms[0], eq2.terms[0]];
        }

        const [rem1, rem2] = cancelEqualItems(eq1.terms, eq2.terms, isEqual, true);
        if(rem1.length == 1 && rem2.length == 1 && !isSame(rem1[0], rem2[0])){
            return [rem1[0], rem2[0]];
        }
        return undefined;
    }

    // 2. 両方が分割和（a + ... = total）の場合：
    if(eq1.constantKind == undefined && eq2.constantKind == undefined
        && eq1.total != undefined && eq2.total != undefined){
        // 左辺がすべて等しければ右辺同士が等しい（和の等式）。
        const [allRem1, allRem2] = cancelEqualItems(eq1.terms, eq2.terms, isEqual, false);
        if(allRem1.length == 0 && allRem2.length == 0 && !isSame(eq1.total, eq2.total)){
            return [eq1.total, eq2.total];
        }

        // 右辺が等しい場合：
        if(isEqual(eq1.total, eq2.total)){
            // 2*a = c, 2*b = c => a = b（等しいものの半分は等しい）。
            if(eq1.terms.length == 2 && eq2.terms.length == 2
                && isEqual(eq1.terms[0], eq1.terms[1])
                && isEqual(eq2.terms[0], eq2.terms[1])
                && !isSame(eq1.terms[0], eq2.terms[0])){
                return [eq1.terms[0], eq2.terms[0]];
            }

            // 左辺の残りが1対1なら残り同士が等しい（差の消去）。
            const [rem1, rem2] = cancelEqualItems(eq1.terms, eq2.terms, isEqual, true);
            if(rem1.length == 1 && rem2.length == 1 && !isSame(rem1[0], rem2[0])){
                return [rem1[0], rem2[0]];
            }
        }
    }

    return undefined;
}

// ============================================================================
// 角ドメイン：生成・導出
// ============================================================================

/**
 * @brief 向きを保って連結し両端が一直線になる角列から平角の疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angles_arg 選択された角の配列。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeAngleSumPiPseudoEquation(env: Env, angles_arg : Angle[]) : PseudoEquation | undefined {
    if(angles_arg.length < 2){
        return undefined;
    }

    const intersections = unique(angles_arg.map(
        /**
         * @brief 角の頂点を取り出す。
         * @param x 対象の角。
         * @return 頂点。
         */
        x => x.intersection));
    if(intersections.length != 1){
        msg(TT("The vertices of the angles do not match."));
        return undefined;
    }

    for(const angles of permutation(angles_arg)){
        if(range(angles.length - 1).every(
            /**
             * @brief 隣接する角同士が同じ半直線で連結するか調べる。
             * @param i 対象の添字。
             * @return 連結する場合はtrue。
             */
            i => angles[i].commonLineBA(angles[i + 1]))){
            const first_angle = angles[0];
            const last_angle = lastItem(angles);
            if(first_angle.lineA == last_angle.lineB && first_angle.directionA == -last_angle.directionB){
                return new PseudoEquation(env, {
                    kind : PseudoEquationKind.angle_sum_pi,
                    terms : angles,
                    shapes : angles,
                    auxiliaryShapes : angles,
                });
            }
        }
    }

    return undefined;
}

/**
 * @brief 向きを保って連結し両端が直交する角列から余角（和＝直角）の疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angles_arg 選択された角の配列。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeAngleSumRightPseudoEquation(env: Env, angles_arg : Angle[]) : PseudoEquation | undefined {
    if(angles_arg.length < 2){
        return undefined;
    }

    const intersections = unique(angles_arg.map(
        /**
         * @brief 角の頂点を取り出す。
         * @param x 対象の角。
         * @return 頂点。
         */
        x => x.intersection));
    if(intersections.length != 1){
        return undefined;
    }

    for(const angles of permutation(angles_arg)){
        if(range(angles.length - 1).every(
            /**
             * @brief 隣接する角同士が連結するか調べる。
             * @param i 対象の添字。
             * @return 連結する場合はtrue。
             */
            i => angles[i].commonLineBA(angles[i + 1]))){
            const first_angle = angles[0];
            const last_angle = lastItem(angles);
            const eFirst = first_angle.lineA.e.mul(first_angle.directionA);
            const eLast = last_angle.lineB.e.mul(last_angle.directionB);
            const perpByRel = isPerpendicular(env, first_angle.lineA, last_angle.lineB);
            let rightByRegisteredAngle = false;
            if(!perpByRel){
                for(const ra of env.relations.rightAngles){
                    if(ra.intersection == first_angle.intersection
                        && ((ra.lineA == first_angle.lineA && ra.lineB == last_angle.lineB)
                            || (ra.lineA == last_angle.lineB && ra.lineB == first_angle.lineA))){
                        rightByRegisteredAngle = true;
                        break;
                    }
                }
            }
            if((perpByRel || rightByRegisteredAngle) && eFirst.cross(eLast) > 0){
                return new PseudoEquation(env, {
                    kind : PseudoEquationKind.angle_sum_right,
                    terms : angles,
                    shapes : angles,
                    auxiliaryShapes : angles,
                });
            }
        }
    }

    return undefined;
}

/**
 * @brief 向きを保って連結し一周する角列から周角（和＝2π）の疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angles_arg 選択された角の配列。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeAngleSum2PiPseudoEquation(env: Env, angles_arg : Angle[]) : PseudoEquation | undefined {
    if(angles_arg.length < 2){
        return undefined;
    }

    const intersections = unique(angles_arg.map(
        /**
         * @brief 角の頂点を取り出す。
         * @param x 対象の角。
         * @return 頂点。
         */
        x => x.intersection));
    if(intersections.length == 1){
        for(const angles of permutation(angles_arg)){
            if(range(angles.length - 1).every(
                /**
                 * @brief 隣接する角同士が連結するか調べる。
                 * @param i 対象の添字。
                 * @return 連結する場合はtrue。
                 */
                i => angles[i].commonLineBA(angles[i + 1]))){
                const first_angle = angles[0];
                const last_angle = lastItem(angles);
                if(first_angle.lineA == last_angle.lineB && first_angle.directionA == last_angle.directionB){
                    return new PseudoEquation(env, {
                        kind : PseudoEquationKind.angle_sum_2pi,
                        terms : angles,
                        shapes : angles,
                        auxiliaryShapes : angles,
                    });
                }
            }
        }
    }

    // 2つの既知平角和（π）と分割和（angle_sum_equal）の組み合わせから和が2π（例：四角形の内角の和）になるか検証する。
    const piSums = env.relations.angleSums.toArray().filter(
        /**
         * @brief 平角和（π）の角関係のみを残す。
         * @param r 検査対象の角の和関係。
         * @return pi種別ならtrue。
         */
        r => r.kind == "pi" && r.terms.length >= 2);
    if(piSums.length >= 2){
        const equalSplits = env.relations.angleSums.toArray().filter(
            /**
             * @brief 分割和の角関係のみを残す。
             * @param r 検査対象の角の和関係。
             * @return equal種別かつtotalがあればtrue。
             */
            r => r.kind == "equal" && r.total != undefined && r.terms.length >= 2);

        const expanded : Angle[] = [];
        for(const ang of angles_arg){
            const exactSplit = equalSplits.find(
                /**
                 * @brief 対象角自身をtotalに持つ分割和を探す。
                 * @param r 分割和関係。
                 * @return 一致すればtrue。
                 */
                r => r.total == ang);
            const split = exactSplit ?? equalSplits.find(
                /**
                 * @brief 対象角と等角なtotalを持つ分割和を探す。
                 * @param r 分割和関係。
                 * @return 一致すればtrue。
                 */
                r => r.total != undefined && isEqualAngle(env, r.total, ang));
            if(split != undefined){
                expanded.push(...split.terms);
            }
            else{
                expanded.push(ang);
            }
        }

        /**
         * @brief 二角が既知の等角関係にあるか調べる。
         * @param a 一方の角。
         * @param b 他方の角。
         * @return 等角ならtrue。
         */
        const eqAngle = (a : Angle, b : Angle) : boolean => isEqualAngle(env, a, b);
        for(let i = 0; i < piSums.length; i++){
            for(let j = i + 1; j < piSums.length; j++){
                const combinedPi = [...piSums[i].terms, ...piSums[j].terms];
                if(combinedPi.length != expanded.length){
                    continue;
                }
                const [remA, remB] = cancelEqualItems(expanded, combinedPi, eqAngle, false);
                if(remA.length == 0 && remB.length == 0){
                    return new PseudoEquation(env, {
                        kind : PseudoEquationKind.angle_sum_2pi,
                        terms : angles_arg.slice(),
                        shapes : angles_arg.slice(),
                        auxiliaryShapes : angles_arg.slice(),
                    });
                }
            }
        }
    }

    return undefined;
}

/**
 * @brief 全体の角と連結する部分角列から角の分割和の疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angles_arg 選択された角の配列。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeAngleSumEqualPseudoEquation(env: Env, angles_arg : Angle[]) : PseudoEquation | undefined {
    if(angles_arg.length < 3){
        return undefined;
    }

    const intersections = unique(angles_arg.map(
        /**
         * @brief 角の頂点を取り出す。
         * @param x 対象の角。
         * @return 頂点。
         */
        x => x.intersection));
    if(intersections.length != 1){
        msg(TT("The vertices of the angles do not match."));
        return undefined;
    }

    for(const angles of permutation(angles_arg)){
        const outer_angle = angles[0];
        const inner_angles = angles.slice(1);
        if(outer_angle.commonLineAA(inner_angles[0]) && outer_angle.commonLineBB(lastItem(inner_angles))){
            if(range(inner_angles.length - 1).every(
                /**
                 * @brief 隣接する部分角同士が連結するか調べる。
                 * @param i 対象の添字。
                 * @return 連結する場合はtrue。
                 */
                i => inner_angles[i].commonLineBA(inner_angles[i + 1]))){
                return new PseudoEquation(env, {
                    kind : PseudoEquationKind.angle_sum_equal,
                    terms : inner_angles,
                    total : outer_angle,
                    shapes : angles,
                    auxiliaryShapes : angles,
                });
            }
        }
    }

    return undefined;
}

/**
 * @brief 平角和（π）と直角和（π/2）の疑似数式から、分割和展開と半分規則により等角を導出する。
 * @param env 状態と表示を所有する作図環境。
 * @param relRight 直角和の角関係。
 * @param relPi 平角和の角関係。
 * @return 導出できた等角ペア。導出できない場合はundefined。
 */
function deduceAngleEqualityFromPiAndRight(
    env : Env,
    relRight : AngleSumRelation,
    relPi : AngleSumRelation
) : [Angle, Angle] | undefined {
    /**
     * @brief 二角が既知の等角関係にあるか調べる。
     * @param a 一方の角。
     * @param b 他方の角。
     * @return 等角ならtrue。
     */
    const eqAngle = (a : Angle, b : Angle) : boolean => isEqualAngle(env, a, b);
    const equalSplits = env.relations.angleSums.toArray().filter(
        /**
         * @brief 分割和の角関係のみを残す。
         * @param r 検査対象の角の和関係。
         * @return equal種別かつtotalがあればtrue。
         */
        r => r.kind == "equal" && r.total != undefined);

    // 平角和の各項について、登録済み分割和があれば展開する。
    const expanded : Angle[] = [];
    for(const term of relPi.terms){
        const split = equalSplits.find(
            /**
             * @brief 対象角と等しいtotalを持つ分割和を探す。
             * @param r 分割和関係。
             * @return 一致すればtrue。
             */
            r => r.total != undefined && isEqualAngle(env, r.total, term));
        if(split != undefined){
            expanded.push(...split.terms);
        }
        else{
            expanded.push(term);
        }
    }

    // 展開後の多重集合を等角の2つ組へ完全に分割し、半分（和＝π/2）を得る。
    const pool = expanded.slice();
    const halfTerms : Angle[] = [];
    let pairedAll = pool.length >= 2 && pool.length % 2 == 0;
    while(pairedAll && pool.length > 0){
        const first = pool.pop()!;
        const idx = pool.findIndex(
            /**
             * @brief 先頭角と等角な要素を探す。
             * @param x 比較対象の角。
             * @return 等角ならtrue。
             */
            x => isEqualAngle(env, first, x));
        if(idx == -1){
            pairedAll = false;
            break;
        }
        pool.splice(idx, 1);
        halfTerms.push(first);
    }

    if(!pairedAll){
        return undefined;
    }

    // halfTermsから直接比較し、一致しなければ分割和で1回畳み込んで比較する。
    const candidateHalves : Angle[][] = [halfTerms];
    for(const split of equalSplits){
        if(split.total == undefined){
            continue;
        }
        const [remHalf, remSplit] = cancelEqualItems(halfTerms, split.terms, eqAngle, false);
        if(remSplit.length == 0){
            candidateHalves.push([...remHalf, split.total]);
        }
    }
    for(const cand of candidateHalves){
        const [remR, remH] = cancelEqualItems(relRight.terms, cand, eqAngle, true);
        if(remR.length == 1 && remH.length == 1 && remR[0] != remH[0]){
            return [remR[0], remH[0]];
        }
    }
    return undefined;
}

/**
 * @brief 二枚の疑似数式カードを比較し、共通項の消去または和の等式から等角を導出する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq1 一方の疑似数式。
 * @param eq2 他方の疑似数式。
 * @return 導出できた等角ペア。導出できない場合はundefined。
 */
export function deduceAngleEqualityFromPseudoEquations(env: Env, eq1 : PseudoEquation, eq2 : PseudoEquation) : [Angle, Angle] | undefined {
    if(eq1 == eq2){
        return undefined;
    }
    const sum1 = eq1.toAngleSumEquation();
    const sum2 = eq2.toAngleSumEquation();
    if(sum1 == undefined || sum2 == undefined){
        return undefined;
    }

    const unified = deduceEqualityFromSumEquations(
        sum1,
        sum2,
        /**
         * @brief 二角が既知の等角関係にあるか調べる。
         * @param a 一方の角。
         * @param b 他方の角。
         * @return 等角ならtrue。
         */
        (a, b) => isEqualAngle(env, a, b),
        /**
         * @brief 二角が同一オブジェクトか調べる。
         * @param a 一方の角。
         * @param b 他方の角。
         * @return 同一ならtrue。
         */
        (a, b) => a == b
    );
    if(unified != undefined){
        return unified;
    }

    // 一方が平角和（π）、他方が直角和（π/2）の場合の固有推論を行う。
    const rel1 = eq1.toAngleSumRelation();
    const rel2 = eq2.toAngleSumRelation();
    if((rel1.kind == "right" && rel2.kind == "pi") || (rel1.kind == "pi" && rel2.kind == "right")){
        const relRight = rel1.kind == "right" ? rel1 : rel2;
        const relPi = rel1.kind == "pi" ? rel1 : rel2;
        return deduceAngleEqualityFromPiAndRight(env, relRight, relPi);
    }

    return undefined;
}

// ============================================================================
// 長さドメイン：生成・導出
// ============================================================================

/**
 * @brief 同一直線上に連結する部分線分列と全体線分から長さの和の疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param symbols_arg 選択された長さ記号の配列。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeLengthSumEqualPseudoEquation(env: Env, symbols_arg : LengthSymbol[]) : PseudoEquation | undefined {
    if(symbols_arg.length < 3){
        return undefined;
    }

    for(const total of symbols_arg){
        const others = symbols_arg.filter(
            /**
             * @brief 全体線分以外の部分線分候補を残す。
             * @param s 判定対象の長さ記号。
             * @return 全体線分でなければtrue。
             */
            s => s != total);

        const pStart = total.pointA;
        const pEnd = total.pointB;
        const totalVec = pEnd.position.sub(pStart.position);
        const totalLen = totalVec.len();
        if(totalLen <= 1e-8){
            continue;
        }
        const dir = totalVec.unit();

        // すべての部分線分が全体線分と同一の直線上（同方向・非重複）で連結できるか調べる。
        const remaining = others.slice();
        const orderedTerms : LengthSymbol[] = [];
        let current = pStart;
        let valid = true;

        while(remaining.length > 0){
            const nextIdx = remaining.findIndex(
                /**
                 * @brief 現在の端点から全体線分と同方向へ伸びる部分線分を探す。
                 * @param s 候補の長さ記号。
                 * @return 連結可能であればtrue。
                 */
                s => {
                    let otherEnd : Point | undefined;
                    if(s.pointA == current){
                        otherEnd = s.pointB;
                    }
                    else if(s.pointB == current){
                        otherEnd = s.pointA;
                    }
                    else{
                        return false;
                    }
                    const segVec = otherEnd.position.sub(current.position);
                    const segLen = segVec.len();
                    if(segLen <= 1e-8){
                        return false;
                    }
                    return segVec.unit().dot(dir) > 0.999;
                });

            if(nextIdx == -1){
                valid = false;
                break;
            }

            const chosen = remaining.splice(nextIdx, 1)[0];
            orderedTerms.push(chosen);
            current = chosen.pointA == current ? chosen.pointB : chosen.pointA;
        }

        if(valid && current == pEnd){
            return new PseudoEquation(env, {
                kind : PseudoEquationKind.length_sum_equal,
                lengthTerms : orderedTerms,
                lengthTotal : total,
                shapes : symbols_arg,
                auxiliaryShapes : symbols_arg,
            });
        }
    }

    return undefined;
}

/**
 * @brief 二枚の長さの疑似数式カードを比較し、比例式比較または統一的な和の等式・差の消去から等長を導出する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq1 一方の疑似数式。
 * @param eq2 他方の疑似数式。
 * @return 導出できた等長ペア。導出できない場合はundefined。
 */
export function deduceLengthEqualityFromPseudoEquations(env: Env, eq1 : PseudoEquation, eq2 : PseudoEquation) : [LengthSymbol, LengthSymbol] | undefined {
    // 同じ比例式カードが指定された場合は単一カード内の等長導出（a:b = c:b => a = c 等）を試す。
    if(eq1 == eq2){
        return deduceLengthEqualityFromSingleRatio(env, eq1);
    }

    // 比例式カード同士の比較：推移後の比例式から等長を導出する（a:b = c:d, e:b = c:d => a = e）。
    const r1 = eq1.toLengthRatioRelation();
    const r2 = eq2.toLengthRatioRelation();
    if(r1 != undefined && r2 != undefined){
        return deduceLengthEqualityFromRatioPair(env, r1, r2);
    }

    const sum1 = eq1.toLengthSumEquation();
    const sum2 = eq2.toLengthSumEquation();
    if(sum1 == undefined || sum2 == undefined){
        return undefined;
    }

    return deduceEqualityFromSumEquations(
        sum1,
        sum2,
        /**
         * @brief 二線分が既知の等長関係にあるか調べる。
         * @param a 一方の長さ記号。
         * @param b 他方の長さ記号。
         * @return 等長ならtrue。
         */
        (a, b) => isEqualLength(env, a, b),
        /**
         * @brief 二線分が同一オブジェクトか調べる。
         * @param a 一方の長さ記号。
         * @param b 他方の長さ記号。
         * @return 同一ならtrue。
         */
        (a, b) => a == b
    );
}

// ============================================================================
// 面積ドメイン：生成・導出
// ============================================================================

/**
 * @brief 多角形の分割和（S1 + S2 + ... = S）から面積の疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param polygons_arg 選択された多角形の配列。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeAreaSumEqualPseudoEquation(env: Env, polygons_arg : Polygon[]) : PseudoEquation | undefined {
    if(polygons_arg.length < 3){
        return undefined;
    }

    // 面積最大の多角形を全体候補とする。
    const sorted = polygons_arg.slice().sort(
        /**
         * @brief 面積降順に並べる。
         * @param a 比較対象A。
         * @param b 比較対象B。
         * @return 面積差。
         */
        (a, b) => b.area() - a.area());
    const total = sorted[0];
    const terms = sorted.slice(1);
    const totalArea = total.area();
    if(totalArea <= 1e-8){
        return undefined;
    }

    let sumArea = 0;
    for(const term of terms){
        if(!total.containsPoint(term.centroid())){
            return undefined;
        }
        sumArea += term.area();
    }

    if(Math.abs(sumArea - totalArea) / totalArea > 1e-2){
        return undefined;
    }

    return new PseudoEquation(env, {
        kind : PseudoEquationKind.area_sum_equal,
        areaTerms : terms,
        areaTotal : total,
        shapes : polygons_arg,
        auxiliaryShapes : polygons_arg,
    });
}

/**
 * @brief 平行四辺形と面積がその半分となる三角形（T + T = P）から面積の疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param polygons_arg 選択された2つの多角形（三角形1つと四角形1つ）。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeAreaHalfEqualPseudoEquation(env: Env, polygons_arg : Polygon[]) : PseudoEquation | undefined {
    if(polygons_arg.length != 2){
        return undefined;
    }

    const tri = polygons_arg.find(
        /**
         * @brief 三角形を探す。
         * @param p 対象の多角形。
         * @return 3頂点ならtrue。
         */
        p => p.points.length == 3);
    const quad = polygons_arg.find(
        /**
         * @brief 四角形を探す。
         * @param p 対象の多角形。
         * @return 4頂点ならtrue。
         */
        p => p.points.length == 4);
    if(tri == undefined || quad == undefined){
        return undefined;
    }

    // 四角形が平行四辺形（対辺ベクトルが平行かつ等長）であることを確認する。
    const q = quad.points;
    const v01 = q[1].position.sub(q[0].position);
    const v32 = q[2].position.sub(q[3].position);
    if(v01.len() <= 1e-8 || v01.sub(v32).len() / v01.len() > 1e-2){
        return undefined;
    }

    const quadArea = quad.area();
    const triArea = tri.area();
    if(quadArea <= 1e-8 || Math.abs(triArea * 2 - quadArea) / quadArea > 1e-2){
        return undefined;
    }

    // 三角形が平行四辺形の1辺（2頂点）を共有していることを確認する。
    const shared = tri.points.filter(
        /**
         * @brief 平行四辺形の頂点に含まれるか調べる。
         * @param pt 判定対象の点。
         * @return 含まれればtrue。
         */
        pt => quad.points.includes(pt));
    if(shared.length < 2){
        return undefined;
    }

    return new PseudoEquation(env, {
        kind : PseudoEquationKind.area_half_equal,
        areaTerms : [tri, tri],
        areaTotal : quad,
        shapes : polygons_arg,
        auxiliaryShapes : polygons_arg,
    });
}

/**
 * @brief 二枚の面積疑似数式カードを比較し、和の等式・差の消去・半分から等積を導出する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq1 一方の疑似数式。
 * @param eq2 他方の疑似数式。
 * @return 導出できた等積ペア。導出できない場合はundefined。
 */
export function deduceAreaEqualityFromPseudoEquations(env: Env, eq1 : PseudoEquation, eq2 : PseudoEquation) : [Polygon, Polygon] | undefined {
    if(eq1 == eq2){
        return undefined;
    }

    const sum1 = eq1.toAreaSumEquation();
    const sum2 = eq2.toAreaSumEquation();
    if(sum1 == undefined || sum2 == undefined){
        return undefined;
    }

    return deduceEqualityFromSumEquations(
        sum1,
        sum2,
        /**
         * @brief 二多角形が既知の等積関係にあるか調べる。
         * @param a 一方の多角形。
         * @param b 他方の多角形。
         * @return 等積ならtrue。
         */
        (a, b) => isEqualArea(env, a, b),
        /**
         * @brief 二多角形が同一頂点集合か調べる。
         * @param a 一方の多角形。
         * @param b 他方の多角形。
         * @return 同一ならtrue。
         */
        (a, b) => a.isEqual(b)
    );
}

/**
 * @brief 多角形が論理的な長方形（隣接辺が垂直・対辺が平行）であるとき、隣接2辺の寸法記号ペアを取得する。
 * @param env 状態と表示を所有する作図環境。
 * @param poly 判定対象の多角形。
 * @return 論理長方形であれば隣接2辺の寸法記号ペア、それ以外はundefined。
 */
function getLogicalRectangleSideSymbols(env: Env, poly : Polygon) : [LengthSymbol, LengthSymbol] | undefined {
    if(poly.points.length != 4){
        return undefined;
    }
    const p = poly.points;
    const sideLines = [
        getCommonLineOfPoints(env, p[0], p[1]),
        getCommonLineOfPoints(env, p[1], p[2]),
        getCommonLineOfPoints(env, p[2], p[3]),
        getCommonLineOfPoints(env, p[3], p[0]),
    ];
    if(sideLines.some(l => l == undefined)){
        return undefined;
    }
    const [l0, l1, l2, l3] = sideLines as [NonNullable<typeof sideLines[0]>, NonNullable<typeof sideLines[1]>, NonNullable<typeof sideLines[2]>, NonNullable<typeof sideLines[3]>];
    if(!isPerpendicular(env, l0, l1) || !isPerpendicular(env, l1, l2) || !isPerpendicular(env, l2, l3)){
        return undefined;
    }
    const s0 = env.relations.pointsToLengthSymbol.get(pairKey(p[0], p[1]))
        ?? env.relations.pointsToLengthSymbol.get(pairKey(p[2], p[3]));
    const s1 = env.relations.pointsToLengthSymbol.get(pairKey(p[1], p[2]))
        ?? env.relations.pointsToLengthSymbol.get(pairKey(p[3], p[0]));
    if(s0 == undefined || s1 == undefined){
        return undefined;
    }
    return [s0, s1];
}

/**
 * @brief 比例式カード（a:b = c:d）から積の等式（ad = bc）に対応する二長方形の等積を論理的に判定する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq 比例式カード。
 * @param polyA 一方の長方形（または正方形）。
 * @param polyB 他方の長方形（または正方形）。
 * @return 成立すれば等積ペア、不成立ならundefined。
 */
export function deduceAreaEqualityFromRatio(env: Env, eq : PseudoEquation, polyA : Polygon, polyB : Polygon) : [Polygon, Polygon] | undefined {
    if(polyA == polyB || polyA.isEqual(polyB)){
        return undefined;
    }
    const r = eq.toLengthRatioRelation();
    if(r == undefined || r.leftNum.length != 1 || r.leftDen.length != 1 || r.rightNum.length != 1 || r.rightDen.length != 1){
        return undefined;
    }

    const sidesA = getLogicalRectangleSideSymbols(env, polyA);
    const sidesB = getLogicalRectangleSideSymbols(env, polyB);
    if(sidesA == undefined || sidesB == undefined){
        return undefined;
    }

    const a = r.leftNum[0];
    const b = r.leftDen[0];
    const c = r.rightNum[0];
    const d = r.rightDen[0];
    /**
     * @brief 長方形の隣接2辺の寸法記号が指定の2記号と順不同で等長一致するか調べる。
     * @param sides 長方形の隣接2辺記号。
     * @param s1 一方の長さ記号。
     * @param s2 他方の長さ記号。
     * @return 一致すればtrue。
     */
    const matchPair = (sides : [LengthSymbol, LengthSymbol], s1 : LengthSymbol, s2 : LengthSymbol) : boolean => {
        const direct = isEqualLength(env, sides[0], s1) && isEqualLength(env, sides[1], s2);
        const swapped = isEqualLength(env, sides[0], s2) && isEqualLength(env, sides[1], s1);
        return direct || swapped;
    };

    const ad_bc = (matchPair(sidesA, a, d) && matchPair(sidesB, b, c))
        || (matchPair(sidesA, b, c) && matchPair(sidesB, a, d));
    if(ad_bc){
        return [polyA, polyB];
    }

    return undefined;
}

// ============================================================================
// 比例ドメイン：生成・導出
// ============================================================================

/**
 * @brief 二つの長さ記号ペアが平行線によって比例関係にあるか調べる。
 * @param env 状態と表示を所有する作図環境。
 * @param a1 左辺の第1線分。
 * @param b1 左辺の第2線分。
 * @param a2 右辺の第1線分。
 * @param b2 右辺の第2線分。
 * @return 平行線による比例が成立すればtrue。
 */
function isParallelRatioPair(env: Env, a1 : LengthSymbol, b1 : LengthSymbol, a2 : LengthSymbol, b2 : LengthSymbol) : boolean {
    const lenA1 = a1.length();
    const lenB1 = b1.length();
    const lenA2 = a2.length();
    const lenB2 = b2.length();
    if(lenA1 <= 1e-8 || lenB1 <= 1e-8 || lenA2 <= 1e-8 || lenB2 <= 1e-8){
        return false;
    }

    // 数値的な比例関係 a1 / b1 == a2 / b2 を確認する。
    const r1 = lenA1 / lenB1;
    const r2 = lenA2 / lenB2;
    if(Math.abs(r1 - r2) / Math.max(r1, r2) > 1e-2){
        return false;
    }

    // 平行線と線分の比（タレス型）：左辺2線分が同一直線上、右辺2線分が同一直線上にあり、
    // 対応する端点を結ぶ線分同士が平行であることを確認する。
    const line1 = a1.line ?? getCommonLineOfPoints(env, a1.pointA, a1.pointB);
    const line1B = b1.line ?? getCommonLineOfPoints(env, b1.pointA, b1.pointB);
    const line2 = a2.line ?? getCommonLineOfPoints(env, a2.pointA, a2.pointB);
    const line2B = b2.line ?? getCommonLineOfPoints(env, b2.pointA, b2.pointB);

    const sameLine1 = line1 != undefined && line1 == line1B;
    const sameLine2 = line2 != undefined && line2 == line2B;
    if(sameLine1 && sameLine2 && line1 != line2){
        // 平行登録された線が4端点の組を結んでいるか、または対応する2線分が平行か確認する。
        const pts1 = unique([a1.pointA, a1.pointB, b1.pointA, b1.pointB]);
        const pts2 = unique([a2.pointA, a2.pointB, b2.pointA, b2.pointB]);
        for(const p1 of pts1){
            for(const p2 of pts2){
                if(p1 == p2){
                    continue;
                }
                const bridgeA = getCommonLineOfPoints(env, p1, p2);
                if(bridgeA == undefined){
                    continue;
                }
                const parallelSet = getParallelLines(env, bridgeA);
                if(parallelSet == undefined){
                    continue;
                }
                for(const q1 of pts1){
                    if(q1 == p1){
                        continue;
                    }
                    for(const q2 of pts2){
                        if(q2 == p2 || q1 == q2){
                            continue;
                        }
                        const bridgeB = getCommonLineOfPoints(env, q1, q2);
                        if(bridgeB != undefined && bridgeB != bridgeA && parallelSet.has(bridgeB)){
                            return true;
                        }
                    }
                }
            }
        }
    }

    return false;
}

/**
 * @brief 相似な三角形または平行線から4線分の比例式（a : b = c : d）を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param symbols_arg 選択された4つの長さ記号。
 * @return 成立時は比例式の疑似数式、不成立時はundefined。
 */
export function makeLengthRatioPseudoEquation(env: Env, symbols_arg : LengthSymbol[]) : PseudoEquation | undefined {
    if(symbols_arg.length != 4){
        return undefined;
    }

    // 1. 登録済みの相似三角形（similarTriangles）の対応辺から比例式を生成する。
    for(const simGroup of env.relations.similarTriangles){
        for(const [a1, b1, a2, b2] of permutation(symbols_arg)){
            const trisA1 = getTrianglesByLengthSymbol(a1, simGroup);
            const trisB1 = getTrianglesByLengthSymbol(b1, simGroup);
            const trisA2 = getTrianglesByLengthSymbol(a2, simGroup);
            const trisB2 = getTrianglesByLengthSymbol(b2, simGroup);

            for(const tri1 of trisA1){
                if(!trisB1.includes(tri1)){
                    continue;
                }
                const lineA1 = a1.line ?? getCommonLineOfPoints(env, a1.pointA, a1.pointB);
                const lineB1 = b1.line ?? getCommonLineOfPoints(env, b1.pointA, b1.pointB);
                const idxA1 = lineA1 != undefined ? tri1.lines.indexOf(lineA1) : -1;
                const idxB1 = lineB1 != undefined ? tri1.lines.indexOf(lineB1) : -1;
                if(idxA1 == -1 || idxB1 == -1 || idxA1 == idxB1){
                    continue;
                }

                for(const tri2 of trisA2){
                    if(tri2 == tri1 || !trisB2.includes(tri2)){
                        continue;
                    }
                    const lineA2 = a2.line ?? getCommonLineOfPoints(env, a2.pointA, a2.pointB);
                    const lineB2 = b2.line ?? getCommonLineOfPoints(env, b2.pointA, b2.pointB);
                    const idxA2 = lineA2 != undefined ? tri2.lines.indexOf(lineA2) : -1;
                    const idxB2 = lineB2 != undefined ? tri2.lines.indexOf(lineB2) : -1;
                    if(idxA2 == idxA1 && idxB2 == idxB1){
                        return new PseudoEquation(env, {
                            kind : PseudoEquationKind.length_ratio,
                            ratioLeftNum : [a1],
                            ratioLeftDen : [b1],
                            ratioRightNum : [a2],
                            ratioRightDen : [b2],
                            shapes : [a1, b1, a2, b2],
                            auxiliaryShapes : [tri1, tri2],
                        });
                    }
                }
            }
        }
    }

    // 2. 平行線と線分の比（タレス型）から比例式を生成する。
    for(const [a1, b1, a2, b2] of permutation(symbols_arg)){
        if(isParallelRatioPair(env, a1, b1, a2, b2)){
            return new PseudoEquation(env, {
                kind : PseudoEquationKind.length_ratio,
                ratioLeftNum : [a1],
                ratioLeftDen : [b1],
                ratioRightNum : [a2],
                ratioRightDen : [b2],
                shapes : [a1, b1, a2, b2],
                auxiliaryShapes : [a1, b1, a2, b2],
            });
        }
    }

    msg(`can not make length ratio pseudo-equation`);
    return undefined;
}

/**
 * @brief 二つの比ペア（a : b）と（c : d）が同値な順（または逆順）で一致するか調べる。
 * @param env 状態と表示を所有する作図環境。
 * @param p1 一方の比ペア。
 * @param p2 他方の比ペア。
 * @return 同順で一致なら1、逆順で一致なら-1、不一致なら0。
 */
function matchRatioPair(env: Env, p1 : [LengthSymbol, LengthSymbol], p2 : [LengthSymbol, LengthSymbol]) : 1 | -1 | 0 {
    if(isEqualLength(env, p1[0], p2[0]) && isEqualLength(env, p1[1], p2[1])){
        return 1;
    }
    if(isEqualLength(env, p1[0], p2[1]) && isEqualLength(env, p1[1], p2[0])){
        return -1;
    }
    return 0;
}

/**
 * @brief 4項の比例関係（a:b = c:d）から、通常形と合比入替形（a:c = b:d）の比ペア表現を列挙する。
 * @param r 検査対象の比例関係。
 * @return 4項比例であれば2通りの比ペア表現、それ以外は空配列。
 */
function ratioPairForms(r : LengthRatioRelation) : [[LengthSymbol, LengthSymbol], [LengthSymbol, LengthSymbol]][] {
    if(r.leftNum.length != 1 || r.leftDen.length != 1 || r.rightNum.length != 1 || r.rightDen.length != 1){
        return [];
    }
    const a = r.leftNum[0];
    const b = r.leftDen[0];
    const c = r.rightNum[0];
    const d = r.rightDen[0];
    return [
        [[a, b], [c, d]],
        [[a, c], [b, d]],
    ];
}

/**
 * @brief 二枚の比例式カードから推移律または合成（掛け算・約分）で新しい比例カードを生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq1 一方の比例式カード。
 * @param eq2 他方の比例式カード。
 * @return 導出できた比例式カード。導出できない場合はundefined。
 */
export function deduceLengthRatioFromPseudoEquations(env: Env, eq1 : PseudoEquation, eq2 : PseudoEquation) : PseudoEquation | undefined {
    if(eq1 == eq2){
        return undefined;
    }
    const r1 = eq1.toLengthRatioRelation();
    const r2 = eq2.toLengthRatioRelation();
    if(r1 == undefined || r2 == undefined){
        return undefined;
    }

    // 1. 通常の2線分比同士なら、まず推移律（a:b = c:d, c:d = e:f => a:b = e:f、入れ替え形含む）を試す。
    const forms1 = ratioPairForms(r1);
    const forms2 = ratioPairForms(r2);
    if(forms1.length > 0 && forms2.length > 0){
        for(const pairs1 of forms1){
            for(const pairs2 of forms2){
                for(let i = 0; i < 2; i++){
                    for(let j = 0; j < 2; j++){
                        const m = matchRatioPair(env, pairs1[i], pairs2[j]);
                        if(m != 0){
                            const outLeft = pairs1[1 - i];
                            const rawRight = pairs2[1 - j];
                            const outRight : [LengthSymbol, LengthSymbol] = m == 1 ? rawRight : [rawRight[1], rawRight[0]];
                            if(matchRatioPair(env, outLeft, outRight) != 0){
                                continue;
                            }
                            return new PseudoEquation(env, {
                                kind : PseudoEquationKind.length_ratio,
                                ratioLeftNum : [outLeft[0]],
                                ratioLeftDen : [outLeft[1]],
                                ratioRightNum : [outRight[0]],
                                ratioRightDen : [outRight[1]],
                                shapes : [outLeft[0], outLeft[1], outRight[0], outRight[1]],
                                auxiliaryShapes : [eq1, eq2],
                            });
                        }
                    }
                }
            }
        }
    }

    // 2. 比例式の合成（掛け算＋約分）：チェバの定理・メネラウスの定理向け。
    // 左右の入れ替えや逆比の向き（4通り）のうち、等長線分の約分が発生するものを採用する。
    /**
     * @brief 二線分が既知の等長関係にあるか調べる。
     * @param a 一方の長さ記号。
     * @param b 他方の長さ記号。
     * @return 等長ならtrue。
     */
    const eqLen = (a : LengthSymbol, b : LengthSymbol) : boolean => isEqualLength(env, a, b);
    const variants2 : LengthRatioRelation[] = [
        r2,
        { leftNum : r2.rightNum, leftDen : r2.rightDen, rightNum : r2.leftNum, rightDen : r2.leftDen },
        { leftNum : r2.leftDen, leftDen : r2.leftNum, rightNum : r2.rightDen, rightDen : r2.rightNum },
        { leftNum : r2.rightDen, leftDen : r2.rightNum, rightNum : r2.leftDen, rightDen : r2.leftNum },
    ];

    for(const v2 of variants2){
        let lNum = r1.leftNum.concat(v2.leftNum);
        let lDen = r1.leftDen.concat(v2.leftDen);
        let rNum = r1.rightNum.concat(v2.rightNum);
        let rDen = r1.rightDen.concat(v2.rightDen);
        const beforeCount = lNum.length + lDen.length + rNum.length + rDen.length;

        // 各辺の分子と分母を約分する。
        [lNum, lDen] = cancelEqualItems(lNum, lDen, eqLen, false);
        [rNum, rDen] = cancelEqualItems(rNum, rDen, eqLen, false);
        // 両辺の分子同士・分母同士を約分する。
        [lNum, rNum] = cancelEqualItems(lNum, rNum, eqLen, false);
        [lDen, rDen] = cancelEqualItems(lDen, rDen, eqLen, false);

        const afterCount = lNum.length + lDen.length + rNum.length + rDen.length;
        if(afterCount < beforeCount && afterCount >= 2){
            const allShapes = unique([...lNum, ...lDen, ...rNum, ...rDen]);
            return new PseudoEquation(env, {
                kind : PseudoEquationKind.length_ratio,
                ratioLeftNum : lNum,
                ratioLeftDen : lDen,
                ratioRightNum : rNum,
                ratioRightDen : rDen,
                shapes : allShapes,
                auxiliaryShapes : [eq1, eq2],
            });
        }
    }

    return undefined;
}

/**
 * @brief 単一の比例式カードから既知の等長を用いて新たな等長を導出する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq 比例式カード。
 * @return 導出できた等長ペア。導出できない場合はundefined。
 */
export function deduceLengthEqualityFromSingleRatio(env: Env, eq : PseudoEquation) : [LengthSymbol, LengthSymbol] | undefined {
    const r = eq.toLengthRatioRelation();
    if(r == undefined){
        return undefined;
    }

    // 約分後に a / b = 1 または 1 = c / d となった場合は a = b または c = d。
    if(r.leftNum.length == 1 && r.leftDen.length == 1 && r.rightNum.length == 0 && r.rightDen.length == 0){
        if(r.leftNum[0] != r.leftDen[0]){
            return [r.leftNum[0], r.leftDen[0]];
        }
    }
    if(r.rightNum.length == 1 && r.rightDen.length == 1 && r.leftNum.length == 0 && r.leftDen.length == 0){
        if(r.rightNum[0] != r.rightDen[0]){
            return [r.rightNum[0], r.rightDen[0]];
        }
    }

    if(r.leftNum.length != 1 || r.leftDen.length != 1 || r.rightNum.length != 1 || r.rightDen.length != 1){
        return undefined;
    }

    const a = r.leftNum[0];
    const b = r.leftDen[0];
    const c = r.rightNum[0];
    const d = r.rightDen[0];

    const candidates : [LengthSymbol, LengthSymbol][] = [];
    if(isEqualLength(env, b, d) && a != c){
        candidates.push([a, c]);
    }
    if(isEqualLength(env, a, c) && b != d){
        candidates.push([b, d]);
    }
    if(isEqualLength(env, a, b) && c != d){
        candidates.push([c, d]);
    }
    if(isEqualLength(env, c, d) && a != b){
        candidates.push([a, b]);
    }
    const novel = candidates.find(
        /**
         * @brief 未証明の等長ペアか調べる。
         * @param pair 候補ペア。
         * @return まだ等長でない場合はtrue。
         */
        pair => !isEqualLength(env, pair[0], pair[1]));
    return novel ?? candidates[0];
}

/**
 * @brief 二つの比例関係（a:b = c:d, e:b = c:d 等、入替形含む）から共通比の推移により等長を導出する。
 * @param env 状態と表示を所有する作図環境。
 * @param r1 一方の比例関係。
 * @param r2 他方の比例関係。
 * @return 導出できた等長ペア。導出できない場合はundefined。
 */
function deduceLengthEqualityFromRatioPair(
    env : Env,
    r1 : LengthRatioRelation,
    r2 : LengthRatioRelation
) : [LengthSymbol, LengthSymbol] | undefined {
    const forms1 = ratioPairForms(r1);
    const forms2 = ratioPairForms(r2);
    if(forms1.length == 0 || forms2.length == 0){
        return undefined;
    }

    let fallback : [LengthSymbol, LengthSymbol] | undefined = undefined;
    for(const pairs1 of forms1){
        for(const pairs2 of forms2){
            for(let i = 0; i < 2; i++){
                for(let j = 0; j < 2; j++){
                    const m = matchRatioPair(env, pairs1[i], pairs2[j]);
                    if(m != 0){
                        const [a, b] = pairs1[1 - i];
                        const raw = pairs2[1 - j];
                        const [c, d] : [LengthSymbol, LengthSymbol] = m == 1 ? raw : [raw[1], raw[0]];
                        if(isEqualLength(env, b, d) && a != c){
                            if(!isEqualLength(env, a, c)){
                                return [a, c];
                            }
                            if(fallback == undefined){
                                fallback = [a, c];
                            }
                        }
                        if(isEqualLength(env, a, c) && b != d){
                            if(!isEqualLength(env, b, d)){
                                return [b, d];
                            }
                            if(fallback == undefined){
                                fallback = [b, d];
                            }
                        }
                    }
                }
            }
        }
    }
    return fallback;
}

// ============================================================================
// 種別ディスパッチャ
// ============================================================================

/**
 * @brief 二つの図形ID配列が順不同マルチセットとして一致するか調べる。
 * @param a 一方の配列。
 * @param b 他方の配列。
 * @return 一致すればtrue、それ以外はfalse。
 */
function sameIdMultiset(a : string[], b : string[]) : boolean {
    if(a.length != b.length){
        return false;
    }
    const sa = a.slice().sort();
    const sb = b.slice().sort();
    for(let i = 0; i < sa.length; i++){
        if(sa[i] != sb[i]){
            return false;
        }
    }
    return true;
}

/**
 * @brief 指定の疑似数式カードと同一内容の可視カードが既に作図環境へ存在するか調べる。
 * @param env 状態と表示を所有する作図環境。
 * @param candidate 検査対象の疑似数式カード。
 * @return 同一内容の可視カードが既に存在する場合はtrue、それ以外はfalse。
 */
export function hasEquivalentPseudoEquation(env : Env, candidate : PseudoEquation) : boolean {
    const view = env.view;
    if(view == undefined){
        return false;
    }

    for(const sh of view.allRealShapes()){
        if(!(sh instanceof PseudoEquation) || !sh.visible || sh == candidate){
            continue;
        }
        if(sh.kind != candidate.kind){
            continue;
        }

        if(candidate.kind == PseudoEquationKind.angle_sum_pi
            || candidate.kind == PseudoEquationKind.angle_sum_right
            || candidate.kind == PseudoEquationKind.angle_sum_2pi
            || candidate.kind == PseudoEquationKind.angle_sum_equal){
            if(sh.total?.id == candidate.total?.id
                && sameIdMultiset(
                    sh.terms.map(
                        /**
                         * @brief 角IDを取り出す。
                         * @param a 対象の角。
                         * @return 角ID。
                         */
                        a => a.id),
                    candidate.terms.map(
                        /**
                         * @brief 角IDを取り出す。
                         * @param a 対象の角。
                         * @return 角ID。
                         */
                        a => a.id)
                )){
                return true;
            }
        }
        else if(candidate.kind == PseudoEquationKind.length_sum_equal){
            if(sh.lengthTotal?.id == candidate.lengthTotal?.id
                && sameIdMultiset(
                    sh.lengthTerms.map(
                        /**
                         * @brief 長さ記号IDを取り出す。
                         * @param s 対象の長さ記号。
                         * @return 長さ記号ID。
                         */
                        s => s.id),
                    candidate.lengthTerms.map(
                        /**
                         * @brief 長さ記号IDを取り出す。
                         * @param s 対象の長さ記号。
                         * @return 長さ記号ID。
                         */
                        s => s.id)
                )){
                return true;
            }
        }
        else if(candidate.kind == PseudoEquationKind.area_sum_equal
            || candidate.kind == PseudoEquationKind.area_half_equal){
            const sameTotal = sh.areaTotal != undefined && candidate.areaTotal != undefined
                && (sh.areaTotal.id == candidate.areaTotal.id || sh.areaTotal.isEqual(candidate.areaTotal));
            if(sameTotal
                && sameIdMultiset(
                    sh.areaTerms.map(
                        /**
                         * @brief 多角形IDを取り出す。
                         * @param p 対象の多角形。
                         * @return 多角形ID。
                         */
                        p => p.id),
                    candidate.areaTerms.map(
                        /**
                         * @brief 多角形IDを取り出す。
                         * @param p 対象の多角形。
                         * @return 多角形ID。
                         */
                        p => p.id)
                )){
                return true;
            }
        }
        else if(candidate.kind == PseudoEquationKind.length_ratio){
            const crossA1 = [...sh.ratioLeftNum, ...sh.ratioRightDen].map(
                /**
                 * @brief 長さ記号IDを取り出す。
                 * @param s 対象の長さ記号。
                 * @return 長さ記号ID。
                 */
                s => s.id);
            const crossB1 = [...sh.ratioRightNum, ...sh.ratioLeftDen].map(
                /**
                 * @brief 長さ記号IDを取り出す。
                 * @param s 対象の長さ記号。
                 * @return 長さ記号ID。
                 */
                s => s.id);
            const crossA2 = [...candidate.ratioLeftNum, ...candidate.ratioRightDen].map(
                /**
                 * @brief 長さ記号IDを取り出す。
                 * @param s 対象の長さ記号。
                 * @return 長さ記号ID。
                 */
                s => s.id);
            const crossB2 = [...candidate.ratioRightNum, ...candidate.ratioLeftDen].map(
                /**
                 * @brief 長さ記号IDを取り出す。
                 * @param s 対象の長さ記号。
                 * @return 長さ記号ID。
                 */
                s => s.id);
            const sameCross = (sameIdMultiset(crossA1, crossA2) && sameIdMultiset(crossB1, crossB2))
                || (sameIdMultiset(crossA1, crossB2) && sameIdMultiset(crossB1, crossA2));
            if(sameCross){
                return true;
            }
        }
    }

    return false;
}

/**
 * @brief 種別と選択図形から疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param kind 疑似数式の種類。
 * @param shapes 選択された作図要素。
 * @return 成立時は疑似数式、不成立または既存カードと重複時はundefined。
 */
export function makePseudoEquation(env: Env, kind : PseudoEquationKind, shapes : Shape[]) : PseudoEquation | undefined {
    let candidate : PseudoEquation | undefined;
    switch(kind){
        case PseudoEquationKind.angle_sum_pi:
            if(!shapes.every(
                /**
                 * @brief すべて角かどうか調べる。
                 * @param x 判定対象の図形。
                 * @return 角であればtrue。
                 */
                x => isAngle(x))){
                return undefined;
            }
            candidate = makeAngleSumPiPseudoEquation(env, shapes as Angle[]);
            break;

        case PseudoEquationKind.angle_sum_right:
            if(!shapes.every(
                /**
                 * @brief すべて角かどうか調べる。
                 * @param x 判定対象の図形。
                 * @return 角であればtrue。
                 */
                x => isAngle(x))){
                return undefined;
            }
            candidate = makeAngleSumRightPseudoEquation(env, shapes as Angle[]);
            break;

        case PseudoEquationKind.angle_sum_2pi:
            if(!shapes.every(
                /**
                 * @brief すべて角かどうか調べる。
                 * @param x 判定対象の図形。
                 * @return 角であればtrue。
                 */
                x => isAngle(x))){
                return undefined;
            }
            candidate = makeAngleSum2PiPseudoEquation(env, shapes as Angle[]);
            break;

        case PseudoEquationKind.angle_sum_equal:
            if(!shapes.every(
                /**
                 * @brief すべて角かどうか調べる。
                 * @param x 判定対象の図形。
                 * @return 角であればtrue。
                 */
                x => isAngle(x))){
                return undefined;
            }
            candidate = makeAngleSumEqualPseudoEquation(env, shapes as Angle[]);
            break;

        case PseudoEquationKind.length_sum_equal:
            if(!shapes.every(
                /**
                 * @brief すべて長さ記号かどうか調べる。
                 * @param x 判定対象の図形。
                 * @return 長さ記号であればtrue。
                 */
                x => isLengthSymbol(x))){
                return undefined;
            }
            candidate = makeLengthSumEqualPseudoEquation(env, shapes as LengthSymbol[]);
            break;

        case PseudoEquationKind.area_sum_equal:
            if(!shapes.every(
                /**
                 * @brief すべて多角形かどうか調べる。
                 * @param x 判定対象の図形。
                 * @return 多角形であればtrue。
                 */
                x => x instanceof Polygon)){
                return undefined;
            }
            candidate = makeAreaSumEqualPseudoEquation(env, shapes as Polygon[]);
            break;

        case PseudoEquationKind.area_half_equal:
            if(!shapes.every(
                /**
                 * @brief すべて多角形かどうか調べる。
                 * @param x 判定対象の図形。
                 * @return 多角形であればtrue。
                 */
                x => x instanceof Polygon)){
                return undefined;
            }
            candidate = makeAreaHalfEqualPseudoEquation(env, shapes as Polygon[]);
            break;

        case PseudoEquationKind.length_ratio:
            if(shapes.length == 2 && shapes.every(
                /**
                 * @brief すべて疑似数式カードかどうか調べる。
                 * @param x 判定対象の図形。
                 * @return PseudoEquationであればtrue。
                 */
                x => x instanceof PseudoEquation)){
                candidate = deduceLengthRatioFromPseudoEquations(env, shapes[0] as PseudoEquation, shapes[1] as PseudoEquation);
                break;
            }
            if(shapes.length == 4 && shapes.every(
                /**
                 * @brief すべて長さ記号かどうか調べる。
                 * @param x 判定対象の図形。
                 * @return 長さ記号であればtrue。
                 */
                x => isLengthSymbol(x))){
                candidate = makeLengthRatioPseudoEquation(env, shapes as LengthSymbol[]);
                break;
            }
            return undefined;

        default:
            throw new MyError();
    }

    if(candidate != undefined && hasEquivalentPseudoEquation(env, candidate)){
        return undefined;
    }
    return candidate;
}
