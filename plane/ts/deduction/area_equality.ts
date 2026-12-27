/**
 * @file plane/ts/deduction/area_equality.ts
 * @brief 合同・底辺と高さの一致・疑似数式から等積の記述を生成し、等積関係を登録する。
 */
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { intersection, msg, MyError, TT } from "@i18n";
import { provedColor } from "../display_settings";
import { AreaEqualityReason } from "../enums";
import type { MathEntity } from "../json";
import { addEqualAreas, getCommonLineOfPoints, getParallelLines, isEqualArea } from "../relations";
import type { Point, Polygon } from "../shape";
import { Triangle } from "../shape";
import { Statement } from "../statement";
import type { PseudoEquation } from "./pseudo_equation";
import { deduceAreaEqualityFromPseudoEquations, deduceAreaEqualityFromRatio } from "./pseudo_equation_deduction";
import { reasonMsg } from "./reasons";

/**
 * @brief 等積の多角形ペアに共通のハッチングマーク番号を割り当てる。
 * @param env 状態と表示を所有する作図環境。
 * @param polygons 対象の多角形配列。
 */
export function Polygon__setEqualAreaMarks(env: Env, polygons : Polygon[]) : void {
    const existingMark = Math.max(...polygons.map(
        /**
         * @brief 多角形の現在の面積マーク番号を取得する。
         * @param p 対象の多角形。
         * @return 面積マーク番号。
         */
        p => p.areaMark));
    let mark = existingMark;
    if(mark == 0){
        const allPolys = env.view!.allRealShapes().filter(
            /**
             * @brief Polygonインスタンスのみを残す。
             * @param x 判定対象の図形。
             * @return areaMarkを持つ多角形ならtrue。
             */
            x => "areaMark" in x) as Polygon[];
        const maxMark = allPolys.reduce(
            /**
             * @brief 最大の面積マーク番号を求める。
             * @param acc 現在の最大値。
             * @param p 対象の多角形。
             * @return 更新後の最大値。
             */
            (acc, p) => Math.max(acc, p.areaMark), 0);
        mark = maxMark + 1;
    }

    for(const poly of polygons){
        poly.areaMark = mark;
    }
}

/**
 * @brief 理由を伴う等積の記述を表す。
 */
export class AreaEquality extends Statement {
    /**
     * @brief 理由を伴う等積の記述を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 成立理由・補助対象・対象多角形。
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

        const polygons = this.selectedShapes as Polygon[];
        Polygon__setEqualAreaMarks(env, polygons);
        for(const poly of polygons){
            poly.color = provedColor;
        }
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading() : Reading {
        return this.textReading(TT("the two figures have equal area."));
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations() : void {
        super.setRelations();

        const [polyA, polyB] = this.selectedShapes as Polygon[];
        addEqualAreas(this.env, polyA, polyB);
    }

    /**
     * @brief 記録された理由で推論の対象を再検査する。
     * @return 取得・生成した理由を伴う等積の記述。
     */
    verify() : AreaEquality | undefined {
        const [polyA, polyB] = this.selectedShapes as Polygon[];
        let result : AreaEquality | undefined;

        switch(this.reason){
        case AreaEqualityReason.congruent_triangles:
            result = makeAreaEqualityByCongruentTriangles(this.env, polyA, polyB);
            break;

        case AreaEqualityReason.same_base_parallel:
            result = makeAreaEqualityBySameBaseParallel(this.env, polyA, polyB);
            break;

        case AreaEqualityReason.pseudo_equation:{
                if(this.auxiliaryShapes.length == 1){
                    result = makeAreaEqualityByRatio(this.env, this.auxiliaryShapes[0] as PseudoEquation, polyA, polyB);
                }
                else{
                    const [eq1, eq2] = this.auxiliaryShapes as PseudoEquation[];
                    result = makeAreaEqualityByPseudoEquations(this.env, eq1, eq2);
                }
            }
            break;

        case AreaEqualityReason.equivalence_class:
            result = makeAreaEqualityByEquivalenceClass(this.env, polyA, polyB);
            break;

        default:
            throw new MyError(`unknown Area-Equality reason: ${this.reason}`);
        }

        const reason_str = reasonMsg(this.reason);
        if(result == undefined){
            throw new MyError(`can not make Area-Equality: ${reason_str}`);
        }
        return result;
    }
}

console.log(`Loaded: area-equality`);

/**
 * @brief 二点が成す方向と底辺の方向が平行か調べる。
 * @param env 状態と表示を所有する作図環境。
 * @param baseA 底辺の一方の端点。
 * @param baseB 底辺の他方の端点。
 * @param topA 対頂点または対辺の一方の端点。
 * @param topB 対頂点または対辺の他方の端点。
 * @return 平行であればtrue、それ以外はfalse。
 */
function areSegmentsParallel(env: Env, baseA : Point, baseB : Point, topA : Point, topB : Point) : boolean {
    const baseLine = getCommonLineOfPoints(env, baseA, baseB);
    const topLine = getCommonLineOfPoints(env, topA, topB);
    if(baseLine != undefined && topLine != undefined){
        const parallelSet = getParallelLines(env, baseLine);
        if(parallelSet != undefined && parallelSet.has(topLine)){
            return true;
        }
    }

    const vBase = baseB.position.sub(baseA.position);
    const vTop = topB.position.sub(topA.position);
    if(vBase.len() <= 1e-8 || vTop.len() <= 1e-8){
        return false;
    }

    const cross = Math.abs(vBase.unit().cross(vTop.unit()));
    return cross < 1e-3;
}

/**
 * @brief 合同として登録された三角形ペアから等積の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param polyA 一方の多角形。
 * @param polyB 他方の多角形。
 * @return 成立時は等積の記述、不成立時はundefined。
 */
export function makeAreaEqualityByCongruentTriangles(env: Env, polyA : Polygon, polyB : Polygon) : AreaEquality | undefined {
    if(polyA == polyB || polyA.points.length != 3 || polyB.points.length != 3){
        return undefined;
    }

    for(const group of env.relations.congruentTriangles){
        let foundA : Triangle | undefined;
        let foundB : Triangle | undefined;
        for(const tri of group){
            if(tri.isEqual(polyA)){
                foundA = tri;
            }
            if(tri.isEqual(polyB)){
                foundB = tri;
            }
        }
        if(foundA != undefined && foundB != undefined){
            return new AreaEquality(env, {
                reason : AreaEqualityReason.congruent_triangles,
                auxiliaryShapes : [ foundA, foundB ],
                shapes : [ polyA, polyB ]
            });
        }
    }

    msg(`can not find congruent triangles for area equality`);
    return undefined;
}

/**
 * @brief 底辺を共有し対頂点または対辺が底辺と平行な二図形から等積の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param polyA 一方の多角形。
 * @param polyB 他方の多角形。
 * @return 成立時は等積の記述、不成立時はundefined。
 */
export function makeAreaEqualityBySameBaseParallel(env: Env, polyA : Polygon, polyB : Polygon) : AreaEquality | undefined {
    if(polyA == polyB || polyA.points.length != polyB.points.length){
        return undefined;
    }

    const commonPoints = intersection<Point>(new Set(polyA.points), new Set(polyB.points));
    if(commonPoints.length != 2){
        return undefined;
    }

    const [baseA, baseB] = commonPoints;

    // 三角形同士：底辺を共有し、残りの2頂点を結ぶ線分が底辺と平行。
    if(polyA.points.length == 3){
        const topA = polyA.points.find(
            /**
             * @brief 底辺以外の頂点を探す。
             * @param p 候補の点。
             * @return 底辺の端点でなければtrue。
             */
            p => p != baseA && p != baseB);
        const topB = polyB.points.find(
            /**
             * @brief 底辺以外の頂点を探す。
             * @param p 候補の点。
             * @return 底辺の端点でなければtrue。
             */
            p => p != baseA && p != baseB);
        if(topA != undefined && topB != undefined && areSegmentsParallel(env, baseA, baseB, topA, topB)){
            return new AreaEquality(env, {
                reason : AreaEqualityReason.same_base_parallel,
                auxiliaryShapes : [ baseA, baseB, topA, topB ],
                shapes : [ polyA, polyB ]
            });
        }
    }

    // 四角形（平行四辺形）同士：底辺を共有し、対辺が同一直線上にあり底辺と平行。
    if(polyA.points.length == 4){
        const remA = polyA.points.filter(
            /**
             * @brief 底辺以外の頂点を残す。
             * @param p 候補の点。
             * @return 底辺の端点でなければtrue。
             */
            p => p != baseA && p != baseB);
        const remB = polyB.points.filter(
            /**
             * @brief 底辺以外の頂点を残す。
             * @param p 候補の点。
             * @return 底辺の端点でなければtrue。
             */
            p => p != baseA && p != baseB);
        if(remA.length == 2 && remB.length == 2){
            const allTops = [remA[0], remA[1], remB[0], remB[1]];
            const vBase = baseB.position.sub(baseA.position);
            if(vBase.len() > 1e-8){
                const dir = vBase.unit();
                const ref = allTops[0].position;
                const sameParallelLine = allTops.every(
                    /**
                     * @brief 対辺の全頂点が底辺に平行な同一直線上にあるか調べる。
                     * @param p 判定対象の点。
                     * @return 同一直線上にあればtrue。
                     */
                    p => Math.abs(p.position.sub(ref).cross(dir)) < 1e-3);
                const areaRatio = Math.abs(polyA.area() - polyB.area()) / Math.max(polyA.area(), 1e-6);
                if(sameParallelLine && areaRatio < 1e-2){
                    return new AreaEquality(env, {
                        reason : AreaEqualityReason.same_base_parallel,
                        auxiliaryShapes : [ baseA, baseB ],
                        shapes : [ polyA, polyB ]
                    });
                }
            }
        }
    }

    msg(`can not verify same-base parallel area equality`);
    return undefined;
}

/**
 * @brief 二枚の面積疑似数式カードを比較して等積の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq1 一方の疑似数式。
 * @param eq2 他方の疑似数式。
 * @return 導出できた等積の記述。導出できない場合はundefined。
 */
export function makeAreaEqualityByPseudoEquations(env: Env, eq1 : PseudoEquation, eq2 : PseudoEquation) : AreaEquality | undefined {
    const pair = deduceAreaEqualityFromPseudoEquations(env, eq1, eq2);
    if(pair == undefined){
        msg(`can not deduce area equality from pseudo-equations`);
        return undefined;
    }

    const [polyA, polyB] = pair;
    return new AreaEquality(env, {
        reason : AreaEqualityReason.pseudo_equation,
        auxiliaryShapes : [ eq1, eq2 ],
        shapes : [ polyA, polyB ]
    });
}

/**
 * @brief 比例式カード（a:b = c:d）と二長方形（ad, bc）から等積の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq 比例式カード。
 * @param polyA 一方の長方形。
 * @param polyB 他方の長方形。
 * @return 導出できた等積の記述。導出できない場合はundefined。
 */
export function makeAreaEqualityByRatio(env: Env, eq : PseudoEquation, polyA : Polygon, polyB : Polygon) : AreaEquality | undefined {
    const pair = deduceAreaEqualityFromRatio(env, eq, polyA, polyB);
    if(pair == undefined){
        msg(`can not deduce area equality from ratio pseudo-equation`);
        return undefined;
    }

    return new AreaEquality(env, {
        reason : AreaEqualityReason.pseudo_equation,
        auxiliaryShapes : [ eq ],
        shapes : pair
    });
}

/**
 * @brief 同じ既知の等積グループ（推移律）にある二多角形から等積の記述を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param polyA 一方の多角形。
 * @param polyB 他方の多角形。
 * @return 成立時は等積の記述、不成立時はundefined。
 */
export function makeAreaEqualityByEquivalenceClass(env: Env, polyA : Polygon, polyB : Polygon) : AreaEquality | undefined {
    if(polyA != polyB && !polyA.isEqual(polyB) && isEqualArea(env, polyA, polyB)){
        return new AreaEquality(env, {
            reason : AreaEqualityReason.equivalence_class,
            shapes : [ polyA, polyB ]
        });
    }

    msg(`can not make Area-Equality by equivalence class`);
    return undefined;
}
