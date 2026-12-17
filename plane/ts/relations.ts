/**
 * @file plane/ts/relations.ts
 * @brief 作図ごとの幾何関係を登録・検索する。関係の変更はrelation_history.tsの履歴対応コレクションへ記録する。
 */
import type { Env } from "./env";
import type { Vec2 } from "@i18n";
import { MyError, TT, areSetsEqual, assert, intersection, msg, range } from "@i18n";
import type { RefVar } from "@parser";
import type { Proposition } from "./deduction/proposition";
import type { ParallelogramClassifier } from "./deduction/quadrilateral";
import type { Angle, LengthSymbol } from "./dimension_symbol";
import { isClockwise, toClockwisePoints } from "./geometry_order";
import type { MathEntity } from "./json";
import { MyArray, MyMap, MySet } from "./relation_history";
import type { AbstractLine, CircleArc, Point, Quadrilateral, Shape, Triangle } from "./shape";
import type { View } from "./view";
/**
 * @brief 関係の検索に必要な型判定。派生クラスへの実行時依存を起動側で接続する。
 */
interface RelationTypes {
    /**
     * @brief 対象が三角形かを判定する、起動時に接続する型判定。
     * @param obj 生成するオブジェクトの属性と参照。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    isTriangle(obj: unknown): obj is Triangle;
    /**
     * @brief 対象が角記号かを判定する、起動時に接続する型判定。
     * @param obj 生成するオブジェクトの属性と参照。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    isAngle(obj: unknown): obj is Angle;
}
/**
 * @brief 循環参照を避けるため起動時に接続する図形の型判定。
 */
let relationTypes: RelationTypes;
/**
 * @brief 三角形・角の型判定関数を接続する。
 * @param types 登録する幾何関係の種類。
 */
export function setRelationTypes(types: RelationTypes): void {
    relationTypes = types;
}

/**
 * @brief 二角を補角の組として登録し、既存の等角集合と統合する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param angle1 一つ目の角。
 * @param angle2 二つ目の角。
 */
export function addSupplementaryAngles(env: Env, angle1 : Angle, angle2 : Angle) : void {
    if(env.relations.supplementaryAngles.some(
        /**
         * @brief 条件に一致する要素があるかを判定する。
         * @param x 1番目の比較・演算対象。
         * @return 条件に一致する要素があるかを表す真偽値。
         */
        x => x[0].has(angle1) && x[1].has(angle2) || x[0].has(angle2) && x[1].has(angle1)) ){
        return;
    }
    const pair = env.relations.supplementaryAngles.find(
        /**
         * @brief 検索条件に一致する要素を判定する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x[0].has(angle1) || x[0].has(angle2) || x[1].has(angle1) || x[1].has(angle2));
    if(pair != undefined){
        const angles = [angle1, angle2];
        for(const [i, angle_set] of pair.entries()){
            for(const [j, angle] of angles.entries()){
                if(angle_set.has(angle)){
                    pair[1 - i].add( angles[1 - j] );
                    return;
                }
            }
        }
    }

    env.relations.supplementaryAngles.push([ new MySet<Angle>(env, [angle1]), new MySet<Angle>(env, [angle2])  ])
}

// Registration, initialization and queries for points, lines, circles and triangles.
/**
 * @brief 対応表へキーの集合を必要時に作り、値の追加を関係履歴へ記録する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param a 2番目の比較・演算対象。
 * @param b 3番目の比較・演算対象。
 * @param map キーと値の対応表。
 */
function addMySetMap<T, V>(env: Env, a : T, b : V, map:MyMap<T, MySet<V>>){
    let set = map.get(a);
    if(set == undefined){
        set = new MySet<V>(env);
        map.set(a, set);
    }
    set.add(b);
}

/**
 * @brief 現在の作図の幾何関係と、その変更履歴を初期化する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 */
export function initRelations(env: Env){
    env.relations.perpendicularPairs.clear();
    env.relations.supplementaryAngles.clear();
    env.relations.rightAngles.clear();

    env.relations.pointsToLengthSymbol.clear();
    env.relations.centerOfCircleArcs.clear();
    env.relations.pointOnCircleArcs.clear();
    env.relations.pointOnLines.clear();
    env.relations.angleMap.clear();

    env.relations.parallelogramClassifiers.clear();

    env.relations.equalLengths.clear();
    env.relations.equalCircleArcs.clear();
    env.relations.congruentTriangles.clear();
    env.relations.similarTriangles.clear();
    env.relations.isoscelesTriangle.clear();

    env.relations.propositions.clear();

    env.view!.relationLogs = [];
}

/**
 * @brief 点を円弧の中心として履歴付き対応表へ登録する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param point 対象の点。
 * @param circle 処理対象の円または円弧。
 */
export function addCenterOfCircleArcs(env: Env, point : Point, circle : CircleArc){
    addMySetMap<Point,CircleArc>(env, point, circle, env.relations.centerOfCircleArcs);
    assert(env.relations.centerOfCircleArcs.get(point) != undefined);
}

/**
 * @brief 点が円弧上にあることを履歴付き対応表へ登録する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param point 対象の点。
 * @param circle 処理対象の円または円弧。
 */
export function addPointOnCircleArcs(env: Env, point : Point, circle : CircleArc){
    addMySetMap<Point,CircleArc>(env, point, circle, env.relations.pointOnCircleArcs);
    assert(env.relations.pointOnCircleArcs.get(point) != undefined);
}

/**
 * @brief 点が直線上にあることを履歴付き対応表へ登録する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param point 対象の点。
 * @param line 処理対象の直線。
 */
export function addPointOnLines(env: Env, point : Point, line : AbstractLine){
    addMySetMap<Point,AbstractLine>(env, point, line, env.relations.pointOnLines);
    // msg(`add-Point-On-Lines point${point.id} line:${line.id}`);
    assert(env.relations.pointOnLines.get(point) != undefined);
}

/**
 * @brief 指定点が所属する登録済み直線を返す。未登録なら空配列。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param point 対象の点。
 * @return 処理対象の直線の配列。
 */
export function getLinesByPoint(env: Env, point : Point) : AbstractLine[] {
    const lines = env.relations.pointOnLines.get(point);
    if(lines == undefined){
        return [];
    }
    else{
        return lines.toArray();
    }
}

/**
 * @brief 指定点が所属する登録済み円弧を返す。未登録なら空配列。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param point 対象の点。
 * @return 処理対象の円または円弧の配列。
 */
export function getCircleArcsByPoint(env: Env, point : Point) : CircleArc[] {
    const circles = env.relations.pointOnCircleArcs.get(point);
    if(circles == undefined){
        return [];
    }
    else{
        return circles.toArray();
    }
}

// Parallel and perpendicular groups share the same relation store.
/**
 * @brief 平行なら同じ側、垂直なら反対側として二直線を登録する。
 * 別の組にある場合は両側を対応させて統合し、垂直関係の連鎖も維持する。
 * 同じ組で既知の関係と矛盾する入力は、集合を変更する前に拒否する。
 * MySet.addとMyArray.removeだけで変更し、元の集合を残すことでUndo・Redoの参照を保つ。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param line1 一つ目の直線。
 * @param line2 二つ目の直線。
 * @param perpendicular 垂直関係として扱うかどうか。
 */
function registerLineRelation(env: Env, line1: AbstractLine, line2: AbstractLine, perpendicular: boolean): void {
    const pairs = env.relations.perpendicularPairs;
    const first = pairs.find(
        /**
         * @brief 検索条件に一致する要素を判定する。
         * @param pair 定理側と作図側の図形の対応。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        pair => pair[0].has(line1) || pair[1].has(line1));
    const second = pairs.find(
        /**
         * @brief 検索条件に一致する要素を判定する。
         * @param pair 定理側と作図側の図形の対応。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        pair => pair[0].has(line2) || pair[1].has(line2));
    if (!first && !second) {
        const parallel = new MySet<AbstractLine>(env, [line1]);
        const normal = new MySet<AbstractLine>(env);
        if (perpendicular && line1 === line2) {
            throw new MyError("同じ直線を垂直な関係にはできません。");
        }
        pairs.push([parallel, normal]);
        (perpendicular ? normal : parallel).add(line2);
        return;
    }
    if (!first || !second) {
        const pair = first ?? second!;
        const known = first ? line1 : line2;
        const other = first ? line2 : line1;
        const side = pair[0].has(known) ? 0 : 1;
        pair[perpendicular ? 1 - side : side].add(other);
        return;
    }
    const firstSide = first[0].has(line1) ? 0 : 1;
    const secondSide = second[0].has(line2) ? 0 : 1;
    if (first === second) {
        if ((firstSide !== secondSide) !== perpendicular) {
            throw new MyError("登録済みの平行・垂直関係と矛盾しています。");
        }
        return;
    }
    const targetSide = perpendicular ? 1 - firstSide : firstSide;
    for (const side of [0, 1]) {
        const target = first[side === secondSide ? targetSide : 1 - targetSide];
        for (const line of second[side].toArray()) {
            target.add(line);
        }
    }
    pairs.remove(second);
}

/**
 * @brief 二直線を垂直として登録し、別の組に属していれば両側の平行集合を統合する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param line1 一つ目の直線。
 * @param line2 二つ目の直線。
 */
export function addPerpendicularPairs(env: Env, line1: AbstractLine, line2: AbstractLine): void {
    registerLineRelation(env, line1, line2, true);
}

/**
 * @brief 二直線を平行として登録し、別の平行集合とその垂直側の集合を統合する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param line1 一つ目の直線。
 * @param line2 二つ目の直線。
 */
export function addParallelLines(env: Env, line1: AbstractLine, line2: AbstractLine): void {
    registerLineRelation(env, line1, line2, false);
}

/**
 * @brief 指定直線の平行集合と対になる垂直な直線集合を返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param line 処理対象の直線。
 * @return 指定直線の平行集合と対になる垂直な直線集合。
 */
export function getPerpendicularLines(env: Env, line : AbstractLine) : MySet<AbstractLine> | undefined {
    for(const [lines1, lines2] of env.relations.perpendicularPairs){
        if(lines1.has(line)){
            return lines2;
        }
        else if(lines2.has(line)){
            return lines1;
        }
    }

    return undefined;
}

/**
 * @brief 指定直線を含む平行集合を返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param line 処理対象の直線。
 * @return 指定直線を含む平行集合。
 */
export function getParallelLines(env: Env, line : AbstractLine) : MySet<AbstractLine> | undefined {
    return env.relations.perpendicularPairs.flat().find(
        /**
         * @brief 内部の集合が指定値を含むかを返す。
         * @param x 1番目の比較・演算対象。
         * @return 内部の集合が指定値を含むかを表す真偽値。
         */
        x => x.has(line));
}

/**
 * @brief 二直線が同じ平行集合へ登録されているかを返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lineA 一つ目の直線。
 * @param lineB 二つ目の直線。
 * @return 二直線が同じ平行集合へ登録されているかを表す真偽値。
 */
export function isParallel(env: Env, lineA : AbstractLine, lineB : AbstractLine) : boolean {
    const line_set = getParallelLines(env, lineA);
    return line_set != undefined && line_set.has(lineB);
}

/**
 * @brief 二直線が垂直な集合の組へ登録されているかを返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lineA 一つ目の直線。
 * @param lineB 二つ目の直線。
 * @return 二直線が垂直な集合の組へ登録されているかを表す真偽値。
 */
export function isPerpendicular(env: Env, lineA : AbstractLine, lineB : AbstractLine) : boolean {
    const perpendicular_lines = getPerpendicularLines(env, lineA);

    if(perpendicular_lines == undefined){
        return false;
    }
    else{
        return perpendicular_lines.has(lineB);
    }
}

/**
 * @brief 同じ円弧、または同じ半径の集合に登録された円弧かを判定する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param circle1 一つ目の円または円弧。
 * @param circle2 二つ目の円または円弧。
 * @return 同じ円弧、または同じ半径の集合に登録された円弧かを表す真偽値。
 */
export function areEqualCircleArcs(env: Env, circle1 : CircleArc, circle2 : CircleArc) : boolean {
    if(circle1 == circle2){
        return true;
    }

    const circle_set1 = env.relations.equalCircleArcs.find(
        /**
         * @brief 内部の集合が指定値を含むかを返す。
         * @param x 1番目の比較・演算対象。
         * @return 内部の集合が指定値を含むかを表す真偽値。
         */
        x => x.has(circle1));
    const circle_set2 = env.relations.equalCircleArcs.find(
        /**
         * @brief 内部の集合が指定値を含むかを返す。
         * @param x 1番目の比較・演算対象。
         * @return 内部の集合が指定値を含むかを表す真偽値。
         */
        x => x.has(circle2));

    return circle_set1 != undefined && circle_set1 == circle_set2;
}

/**
 * @brief 二つの円弧を同じ半径の集合へ登録し、既存集合を統合する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param circle1 一つ目の円または円弧。
 * @param circle2 二つ目の円または円弧。
 */
export function addEqualCircleArcs(env: Env, circle1 : CircleArc, circle2 : CircleArc){
    const circle_set1 = env.relations.equalCircleArcs.find(
        /**
         * @brief 内部の集合が指定値を含むかを返す。
         * @param x 1番目の比較・演算対象。
         * @return 内部の集合が指定値を含むかを表す真偽値。
         */
        x => x.has(circle1));
    const circle_set2 = env.relations.equalCircleArcs.find(
        /**
         * @brief 内部の集合が指定値を含むかを返す。
         * @param x 1番目の比較・演算対象。
         * @return 内部の集合が指定値を含むかを表す真偽値。
         */
        x => x.has(circle2));

    if(circle_set1 != undefined){
        if(circle_set2 != undefined){
            if(circle_set1 != circle_set2){

                Mylist(circle_set2).forEach(
                    /**
                     * @brief 未登録の値を追加し、その追加を関係履歴へ記録する。
                     * @param x 1番目の比較・演算対象。
                     */
                    x => circle_set1.add(x));
                env.relations.equalCircleArcs.remove(circle_set2);
            }
        }
        else{
            circle_set1.add(circle2);
        }
    }
    else{
        if(circle_set2 != undefined){
            circle_set2.add(circle1);
        }
        else{
            const new_set = new MySet<CircleArc>(env, [ circle1, circle2 ]);
            env.relations.equalCircleArcs.push(new_set);
        }
    }
}

/**
 * @brief 二点が共通に所属する登録済み直線を探す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param pointA 一つ目の点。
 * @param pointB 二つ目の点。
 * @return 処理対象の直線。取得・生成できない場合はundefined。
 */
export function getCommonLineOfPoints(env: Env, pointA : Point, pointB : Point) : AbstractLine | undefined {
    const linesA = env.relations.pointOnLines.get(pointA);
    const linesB = env.relations.pointOnLines.get(pointB);
    if(linesA == undefined || linesB == undefined){
        return undefined;
    }

    const common_lines = MyIntersection<AbstractLine>(linesA, linesB);
    switch(common_lines.length){
    case 0: return undefined;
    case 1: return common_lines[0];
    default : throw new MyError();
    }
}

/**
 * @brief 指定直線への所属が登録された点の集合を返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param line 処理対象の直線。
 * @return 指定直線への所属が登録された点の集合。
 */
export function getPointsFromLine(env: Env, line : AbstractLine) : Set<Point>{
    const points = Array.from(env.relations.pointOnLines.entries()).filter(
        /**
         * @brief 内部の集合が指定値を含むかを返す。
         * @param x 1番目の比較・演算対象。
         * @return 内部の集合が指定値を含むかを表す真偽値。
         */
        x => x[1].has(line)).map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param x 1番目の比較・演算対象。
         * @return 対象の点。
         */
        x => x[0]);
    return new Set<Point>(points);
}

/**
 * @brief 二直線の登録済み共通点が一つなら返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lineA 一つ目の直線。
 * @param lineB 二つ目の直線。
 * @return 対象の点。取得・生成できない場合はundefined。
 */
export function getCommonPointOfLines(env: Env, lineA : AbstractLine, lineB : AbstractLine) : Point | undefined {
    const pointsA = getPointsFromLine(env, lineA);
    const pointsB = getPointsFromLine(env, lineB);
    const common_points = intersection<Point>(pointsA, pointsB);
    if(common_points.length == 1){
        return common_points[0];
    }

    return undefined;
}

/**
 * @brief 三角形の頂点対応を保って合同または相似のグループへ登録する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param is_congruent 合同を扱う場合はtrue、相似を扱う場合はfalse。
 * @param triangle1 一つ目の三角形。
 * @param triangle2 二つ目の三角形。
 */
export function addCongruentSimilarTriangles(env: Env, is_congruent : boolean, triangle1 : Triangle, triangle2 : Triangle){
    if(!(relationTypes.isTriangle(triangle1) &&  relationTypes.isTriangle(triangle2))){
        msg("old Congruent Triangles")
        return;
    }

    const triangles_list = is_congruent ? env.relations.congruentTriangles : env.relations.similarTriangles;

    for(const triangles of triangles_list){
        let equal_triangle1 = triangles.find(
            /**
             * @brief 頂点の順序を無視し、同じ頂点集合を持つかを判定する。
             * @param x 1番目の比較・演算対象。
             * @return 頂点の順序を無視し、同じ頂点集合を持つかを表す真偽値。
             */
            x => x.isEqual(triangle1));
        let equal_triangle2 = triangles.find(
            /**
             * @brief 頂点の順序を無視し、同じ頂点集合を持つかを判定する。
             * @param x 1番目の比較・演算対象。
             * @return 頂点の順序を無視し、同じ頂点集合を持つかを表す真偽値。
             */
            x => x.isEqual(triangle2));

        let indexes1 : number[] | undefined;
        let indexes2 : number[] | undefined;
        if(equal_triangle1 != undefined){
            indexes1 = triangle1.points.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param p 点の処理対象。
                 * @return 計算または取得した数値。
                 */
                p => equal_triangle1.points.indexOf(p)) ;
        }

        if(equal_triangle2 != undefined){
            indexes2 = triangle2.points.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param p 点の処理対象。
                 * @return 計算または取得した数値。
                 */
                p => equal_triangle2.points.indexOf(p)) ;
        }

        if(indexes1 != undefined){
            if(indexes2 != undefined){
                if(range(3).every(
                    /**
                     * @brief 各要素が共通条件を満たすかを判定する。
                     * @param i 処理対象の数値または添字。
                     * @return 各要素が共通条件を満たすかを表す真偽値。
                     */
                    i => indexes1[i] == indexes2[i])){
                    return;
                }
                else{
                    throw new MyError();
                }
            }
            else{
                if(range(3).every(
                    /**
                     * @brief 各要素が共通条件を満たすかを判定する。
                     * @param i 処理対象の数値または添字。
                     * @return 各要素が共通条件を満たすかを表す真偽値。
                     */
                    i => indexes1[i] == i)){
                    triangles.push(triangle2);
                    return;
                }
                else{
                    throw new MyError();
                }
            }
        }
        else if(indexes2 != undefined){
            if(range(3).every(
                /**
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param i 処理対象の数値または添字。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                i => indexes2[i] == i)){
                triangles.push(triangle1);
                return;
            }
            else{
                throw new MyError();
            }

        }
    }

    triangles_list.push(new MyArray<Triangle>(env, [triangle1, triangle2]));
}

/**
 * @brief 二つの三角形を合同のグループへ登録する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param triangle1 一つ目の三角形。
 * @param triangle2 二つ目の三角形。
 */
export function addCongruentTriangles(env: Env, triangle1 : Triangle, triangle2 : Triangle){
    return addCongruentSimilarTriangles(env, true, triangle1, triangle2);
}

/**
 * @brief 二つの三角形を相似のグループへ登録する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param triangle1 一つ目の三角形。
 * @param triangle2 二つ目の三角形。
 */
export function addSimilarTriangles(env: Env, triangle1 : Triangle, triangle2 : Triangle){
    return addCongruentSimilarTriangles(env, false, triangle1, triangle2);
}

/**
 * @brief 二組の端点に対応する寸法記号が同じ等長集合にあるかを調べる。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param As 一つ目の線分の端点対。
 * @param Bs 二つ目の線分の端点対。
 * @return 等長集合に属する二つの寸法記号。見つからない場合はundefined。
 */
export function findEqualLengthsByPointsPair(env: Env, As : [Point, Point], Bs : [Point, Point]) : [LengthSymbol, LengthSymbol] | undefined {
    for(const length_symbol_set of env.relations.equalLengths){
        const length_symbols = Array.from(length_symbol_set);

        const length_symbolA = length_symbols.find(
            /**
             * @brief 検索条件に一致する要素を判定する。
             * @param x 寸法記号の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => areSetsEqual<Point>([x.pointA, x.pointB], [As[0], As[1]]));
        if(length_symbolA != undefined){

            const length_symbolB = length_symbols.find(
                /**
                 * @brief 検索条件に一致する要素を判定する。
                 * @param x 寸法記号の処理対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => areSetsEqual<Point>([x.pointA, x.pointB], [Bs[0], Bs[1]]));
            if(length_symbolB != undefined){
                return [length_symbolA, length_symbolB];
            }
            else{
                return undefined;
            }
        }
    }

    return undefined;
}

/**
 * @brief 頂点集合が一致する登録済みの平行四辺形判定を探す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param points 対象の点を順に並べた配列。
 * @return 平行四辺形の分類結果。取得・生成できない場合はundefined。
 */
export function getParallelogramClassifier(env: Env, points : Point[]) : ParallelogramClassifier | undefined {
    return Mylist(env.relations.parallelogramClassifiers).find(
        /**
         * @brief 検索条件に一致する要素を判定する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => areSetsEqual(x.quadrilateral().points, points) );
}

/**
 * @brief 同一直線上で端点を共有する二寸法から、対応する平行四辺形を探す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lengthSymbolA 一つ目の長さを表す寸法記号。
 * @param lengthSymbolB 二つ目の長さを表す寸法記号。
 * @return 対象の四角形の配列。
 */
export function getParallelogramsByDiagonalLengthSymbols(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : Quadrilateral[]{
    if(lengthSymbolA.line == undefined || lengthSymbolA.line != lengthSymbolB.line){
        msg(TT("length symbols are not on the same line."));
        return [];
    }

    const connection_point = lengthSymbolA.points().find(
        /**
         * @brief 検索条件に一致する要素を判定する。
         * @param x 点の処理対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => lengthSymbolB.points().includes(x));
    if(connection_point == undefined){
        msg(TT("no connection point of two length symbols"));
        return [];
    }

    const pointA = lengthSymbolA.points().find(
        /**
         * @brief 検索条件に一致する要素を判定する。
         * @param x 点の処理対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x != connection_point);
    const pointB = lengthSymbolB.points().find(
        /**
         * @brief 検索条件に一致する要素を判定する。
         * @param x 点の処理対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x != connection_point);

    const parallelograms : Quadrilateral[] = [];
    for(const parallelogramClassifier of env.relations.parallelogramClassifiers){
        const parallelogram = parallelogramClassifier.quadrilateral();
        const points = parallelogram.points;
        if(areSetsEqual([points[0], points[2]], [pointA, pointB]) || areSetsEqual([points[1], points[3]], [pointA, pointB]) ){
            parallelograms.push(parallelogram);
        }
    }

    return parallelograms;
}

/**
 * @brief 頂点集合に一致する平行四辺形判定が登録済みかを返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param points 対象の点を順に並べた配列。
 * @return 頂点集合に一致する平行四辺形判定が登録済みかを表す真偽値。
 */
export function isParallelogramPoints(env: Env, points : Point[]) : boolean {
    return getParallelogramClassifier(env, points) != undefined;
}

/**
 * @brief 指定角を内角として含む三角形を候補列から返す。
 * @param angle 処理対象の角。
 * @param triangles 対象の三角形の集合。
 * @return 対象の三角形の配列。
 */
export function getTrianglesByAngle(angle : Angle, triangles : MyArray<Triangle>) : Triangle[] {
    const triangles_with_inner_angle : Triangle[] = [];

    LA : for(const triangle of triangles){
        const angle_points : Point[] = [ angle.intersection ];

        for(const line of [angle.lineA, angle.lineB]){
            const points = triangle.points.filter(
                /**
                 * @brief 所属環境の登録済み関係で、この図形上の点かを判定する。
                 * @param point 対象の点。
                 * @return 所属環境の登録済み関係で、この図形上の点かを表す真偽値。
                 */
                point => line.includesPoint(point));
            if(points.length != 2){
                continue LA;
            }

            if(points[0] == angle.intersection){
                angle_points.push(points[1]);
            }
            else if(points[1] == angle.intersection){
                angle_points.push(points[0]);
            }
            else{
                continue LA;
            }
        }
        assert(angle_points.length == 3);

        if(isClockwise(angle_points)){
            triangles_with_inner_angle.push(triangle);
        }
    }

    return triangles_with_inner_angle;
}

/**
 * @brief 指定寸法の端点を一辺として持つ三角形を候補列から返す。
 * @param length_symbol 対象の長さを表す寸法記号。
 * @param triangles 対象の三角形の集合。
 * @return 対象の三角形の配列。
 */
export function getTrianglesByLengthSymbol(length_symbol : LengthSymbol, triangles : MyArray<Triangle>) : Triangle[] {
    const triangles_with_length_symbol : Triangle[] = [];

    const Length_symbol_points = [ length_symbol.pointA, length_symbol.pointB ];

    for(const triangle of triangles){
        const points = triangle.points.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param point 対象の点。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            point => Length_symbol_points.includes(point) );
        if(points.length == 2){
            triangles_with_length_symbol.push(triangle);
        }
    }

    return triangles_with_length_symbol;
}

// Helpers for the relation collections and their change history.
/**
 * @brief 履歴対応集合・配列の内容を通常の配列で返す。未定義なら空配列。
 * @param set 対象の集合。
 * @return 対象の要素の配列。
 */
export function Mylist<T>(set : MySet<T> | undefined) : T[] {
    if(set == undefined){
        return [];
    }
    else{

        return set.toArray();
    }
}

/**
 * @brief 二つの履歴対応集合の共通要素を返す。未定義なら空配列。
 * @param set1 一つ目の集合。
 * @param set2 二つ目の集合。
 * @return 対象の要素の配列。
 */
export function MyIntersection<T>(set1 : MySet<T> | undefined, set2 : MySet<T> | undefined) : T[] {
    if(set1 == undefined || set2 == undefined){
        return [];
    }

    return Array.from(set1.values()).filter(
        /**
         * @brief 内部の集合が指定値を含むかを返す。
         * @param x 1番目の比較・演算対象。
         * @return 内部の集合が指定値を含むかを表す真偽値。
         */
        x => set2.has(x));
}

/**
 * @brief 図形をビューへ追加してから、その幾何関係を登録する。
 * @param view 図形の表示・座標変換を担当するビュー。
 * @param shape 処理対象の図形。
 */
export function addShapeSetRelations(view : View, shape : MathEntity){
    view.addShape(shape);
    shape.setRelations();
}

/**
 * @brief 同じ寸法記号か、同じ等長集合へ登録済みかを返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lengthSymbolA 一つ目の長さを表す寸法記号。
 * @param lengthSymbolB 二つ目の長さを表す寸法記号。
 * @return 同じ寸法記号か、同じ等長集合へ登録済みかを表す真偽値。
 */
export function isEqualLength(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : boolean {
    if(lengthSymbolA == lengthSymbolB){
        return true;
    }

    return env.relations.equalLengths.find(
        /**
         * @brief 検索条件に一致する要素を判定する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.has(lengthSymbolA) && x.has(lengthSymbolB)) != undefined;
}

// Angle registration and lookup using line directions and point ordering.
/**
 * @brief 二直線・向き・交点のIDを連結し、角の登録キーを返す。
 * @param lineA 一つ目の直線。
 * @param directionA 一つ目の直線について選択した向き。
 * @param lineB 二つ目の直線。
 * @param directionB 二つ目の直線について選択した向き。
 * @param intersection 二つの直線に共通する交点。
 * @return 角の登録キー。
 */
export function angleKey(lineA : AbstractLine, directionA : number, lineB : AbstractLine, directionB : number, intersection : Point) : string {
    return `${lineA.id}:${directionA}:${lineB.id}:${directionB}:${intersection.id}`;
}

/**
 * @brief 頂点・両辺の所属と向きが指定した三点の角に一致するかを判定する。
 * @param angle 処理対象の角。
 * @param points 対象の点を順に並べた配列。
 * @return 頂点・両辺の所属と向きが指定した三点の角に一致するかを表す真偽値。
 */
export function angleMatches3points(angle : Angle, points : Point[]) : boolean {
    if(angle.intersection == points[1] && angle.lineA.includesPoint(points[2]) && angle.lineB.includesPoint(points[0])){

        const vB = points[0].sub(points[1]);   // a vector form point1 to point0
        const vA = points[2].sub(points[1]);   // a vector form point1 to point2

        if(0 < vB.dot(angle.eB) && 0 < vA.dot(angle.eA)){
            return true;
        }
    }

    return false;
}

/**
 * @brief 三点に一致する角を候補列から探す。複数の一致は前提違反とする。
 * @param angles 処理対象の角の並び。
 * @param points 対象の点を順に並べた配列。
 * @return 対象の角。取得・生成できない場合はundefined。
 */
export function findAngleBy3points(angles : Angle[], points : Point[]) : Angle | undefined {
    const matched_angles = angles.filter(
        /**
         * @brief 頂点・両辺の所属と向きが指定した三点の角に一致するかを判定する。
         * @param x 角の処理対象。
         * @return 頂点・両辺の所属と向きが指定した三点の角に一致するかを表す真偽値。
         */
        x => angleMatches3points(x, points));
    if(matched_angles.length == 0){
        return undefined;
    }
    assert(matched_angles.length == 1);
    return matched_angles[0];
}

/**
 * @brief 二組の三点に対応する角が、等角または直角の集合にあるかを調べる。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param points1 一つ目の図形の点の並び。
 * @param points2 二つ目の図形の点の並び。
 * @return 等角または直角の集合に属する二つの角。見つからない場合はundefined。
 */
export function findEqualAnglesBy3pointsPair(env: Env, points1 : Point[], points2 : Point[]) : [Angle, Angle] | undefined {
    assert(isClockwise(points1));
    assert(isClockwise(points2));

    const angles_list = env.relations.supplementaryAngles.flat();
    angles_list.push(env.relations.rightAngles);

    for(const angle_set of angles_list){
        const angles = angle_set.toArray();
        const angle1 = findAngleBy3points(angles, points1);
        if(angle1 != undefined){
            const angle2 = findAngleBy3points(angles, points2);
            if(angle2 != undefined){
                return [angle1, angle2];
            }
            else{
                return undefined;
            }
        }
    }

    return undefined;
}

/**
 * @brief 頂点を時計回りにそろえ、多角形の各内角を登録済みの角から探す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param points_arg 対象図形を構成する点の並び。
 * @return 対象の角の配列。
 */
export function findAnglesInPolygon(env: Env, points_arg: Point[]) : Angle[] {
    const all_angles = Array.from(env.relations.angleMap.values());
    const points = toClockwisePoints(points_arg);
    const angles : Angle[] = [];

    for(const idx of range(points.length)){
        const pts = [0, 1, 2].map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param i 処理対象の数値または添字。
             * @return 対象の点。
             */
            i => points[(idx + i) % points.length]);
        const angle = findAngleBy3points(all_angles, pts)!;
        assert(angle != undefined);

        angles.push(angle);
    }

    return angles;
}

/**
 * @brief 三点の向きを整え、直線と方向の組から登録済みの角を探す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param angle_points_arg 角を定める点の並び。
 * @return 対象の角。取得・生成できない場合はundefined。
 */
export function findAngle(env: Env, angle_points_arg : Point[]) : Angle | undefined {
    let angle_points =angle_points_arg.slice();
    if(! isClockwise(angle_points)){
        angle_points = [2, 1, 0].map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param i 処理対象の数値または添字。
             * @return 対象の点。
             */
            i => angle_points_arg[i]);
    }

    const [B, C, A] = angle_points;
    const lineA = getCommonLineOfPoints(env, C, A);
    const lineB = getCommonLineOfPoints(env, C, B);
    if(lineA == undefined || lineB == undefined){
        return undefined;
    }
    const CA = A.sub(C);
    const CB = B.sub(C);
    const directionA = Math.sign(CA.dot(lineA.e));
    const directionB = Math.sign(CB.dot(lineB.e));

    const key = angleKey(lineA, directionA, lineB, directionB, C);
    return env.relations.angleMap.get(key);
}

/**
 * @brief 二角を同じ等角集合へ登録し、既存の補角の組と統合する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param angle1 一つ目の角。
 * @param angle2 二つ目の角。
 */
export function addEqualAngles(env: Env, angle1 : Angle, angle2 : Angle){
    const angle_sets = env.relations.supplementaryAngles.flat().filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.has(angle1) || x.has(angle2));

    let angle_set : MySet<Angle>;

    switch(angle_sets.length){
    case 0 :
        angle_set = new MySet<Angle>(env);
        env.relations.supplementaryAngles.push([angle_set, new MySet<Angle>(env)]);
        break;

    case 1 :
        angle_set = angle_sets[0];
        break;
    default :
        throw new MyError();
    }

    angle_set.add(angle1);
    angle_set.add(angle2);
}

/**
 * @brief 両角が直角、または同じ等角集合へ登録されているかを返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param angleA 一つ目の角。
 * @param angleB 二つ目の角。
 * @return 両角が直角、または同じ等角集合へ登録されているかを表す真偽値。
 */
export function isEqualAngle(env: Env, angleA : Angle, angleB : Angle) : boolean {
    if(angleA.isRightAngle() && angleB.isRightAngle()){
        return true;
    }

    for(const angle_set of env.relations.supplementaryAngles.flat()){
        if(angle_set.has(angleA)){
            return angle_set.has(angleB);
        }
    }

    return false;
}

/**
 * @brief 角に対応する頂点位置を照合し、同一グループ内の三角形の組を探す。
 * @param angleA 一つ目の角。
 * @param angleB 二つ目の角。
 * @param triangles_list 関係ごとにまとめた三角形の集合。
 * @return 角に対応する頂点を持つ三角形の組。見つからない場合はundefined。
 */
export function findTrianglePairByAngles(angleA : Angle, angleB : Angle, triangles_list : MyArray<MyArray<Triangle>>) : [Triangle, Triangle] | undefined {
    for(const triangles of triangles_list){
        const trianglesA = getTrianglesByAngle(angleA, triangles);
        if(trianglesA.length == 0){
            continue;
        }

        const trianglesB = getTrianglesByAngle(angleB, triangles);
        if(trianglesB.length == 0){
            continue;
        }

        for(const triangleA of trianglesA){
            const idxA = triangleA.points.indexOf(angleA.intersection);
            assert(idxA != -1);

            for(const triangleB of trianglesB){
                const idxB = triangleB.points.indexOf(angleB.intersection);
                assert(idxB != -1);

                if(idxA == idxB){

                    return [triangleA, triangleB];

                }
                else{
                    msg(`make Angle Equality By Congruent Triangles : idx-A:${idxA} != idx-B:${idxB}`);
                }
            }
        }
    }

}

/**
 * @brief 二つの角を構成する四方向のベクトルを返す。
 * @param angleA 一つ目の角。
 * @param angleB 二つ目の角。
 * @return 処理結果を定義された順序で格納した組。
 */
export function getAngleUnitVectors(angleA : Angle, angleB : Angle) : [Vec2, Vec2, Vec2, Vec2]{
    const e_AA = angleA.lineA.e.mul(angleA.directionA);
    const e_AB = angleA.lineB.e.mul(angleA.directionB);
    const e_BA = angleB.lineA.e.mul(angleB.directionA);
    const e_BB = angleB.lineB.e.mul(angleB.directionB);

    return [ e_AA, e_AB, e_BA, e_BB ];
}

/**
 * @brief 式の変数名を図形名へ解決し、すべて角なら等角を登録して対象を返す。
 * ExprTransformがこの参照を保持することで、名前変更後も同じ等角を保存・復元できる。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param refvars 数式中の変数参照の並び。
 * @return 対象の角の配列。
 */
export function setEqualShapes(env: Env, refvars : RefVar[]): Angle[] {
    const map = new Map<string, Shape>();
    env.view!.allRealShapes().filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param x 図形の処理対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.name != "").forEach(
        /**
         * @brief 列挙した各要素に処理を適用する。
         * @param x 図形の処理対象。
         * @return 対象のキーと値を組み合わせた対応表。
         */
        x => map.set(x.name, x));
    const ref_shapes = refvars.map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param x 1番目の比較・演算対象。
         * @return 処理対象の描画図形。取得・生成できない場合はundefined。
         */
        x => map.get(x.name)).filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x != undefined);
    if(ref_shapes.every(
        /**
         * @brief 対象が角記号かを判定する、起動時に接続する型判定。
         * @param x 図形の処理対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => relationTypes.isAngle(x))){
        // msg(`eq angles:${ref_shapes.map(x => x.name).join(" = ")}`);
        for(const i of range(ref_shapes.length - 1)){
            const angleA = ref_shapes[i] as Angle;
            const angleB = ref_shapes[i+1] as Angle;
            addEqualAngles(env, angleA, angleB);
        }
        return ref_shapes as Angle[];
    }
    return [];
}

// Equal lengths and corresponding sides of parallel/congruent/similar shapes.
/**
 * @brief 二つの寸法記号を同じ等長集合へ登録し、既存集合を統合する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lengthSymbolA 一つ目の長さを表す寸法記号。
 * @param lengthSymbolB 二つ目の長さを表す寸法記号。
 */
export function addEqualLengths(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol){
    let set = env.relations.equalLengths.find(
        /**
         * @brief 検索条件に一致する要素を判定する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.has(lengthSymbolA) || x.has(lengthSymbolB));
    if(set == undefined){
        set = new MySet<LengthSymbol>(env, [ lengthSymbolA, lengthSymbolB ]);
        env.relations.equalLengths.push(set);
    }
    else{
        set.add(lengthSymbolA);
        set.add(lengthSymbolB);
    }
}

/**
 * @brief 二つの寸法が共有する端点と、それぞれの反対側の端点を返す。
 * @param lengthSymbolA 一つ目の長さを表す寸法記号。
 * @param lengthSymbolB 二つ目の長さを表す寸法記号。
 * @return 処理結果を定義された順序で格納した組。
 */
export function getCommonPoint(lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : [Point, Point, Point] | undefined {
    const [AA, AB] = [ lengthSymbolA.pointA, lengthSymbolA.pointB ];
    const [BA, BB] = [ lengthSymbolB.pointA, lengthSymbolB.pointB ];

    if(AA == BA){
        return [ AA, AB, BB ];
    }
    else if(AA == BB){
        return [ AA, AB, BA ];
    }
    else if(AB == BA){
        return [ AB, AA, BB ];
    }
    else if(AB == BB){
        return [ AB, AA, BA ];
    }
    else{
        return undefined;
    }
}

/**
 * @brief 二組の端点の所属直線を取得し、登録済みの平行な組なら返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param As 一つ目の線分の端点対。
 * @param Bs 二つ目の線分の端点対。
 * @return 処理結果を定義された順序で格納した組。
 */
export function getParallelLinesByPointsPair(env: Env, As : [Point, Point], Bs : [Point, Point]) : [AbstractLine, AbstractLine] | undefined {
    const lineA = getCommonLineOfPoints(env, As[0], As[1]);
    const lineB = getCommonLineOfPoints(env, Bs[0], Bs[1]);
    if(lineA == undefined || lineB == undefined){
        return undefined;
    }

    if(isParallel(env, lineA, lineB)){
        return [lineA, lineB];
    }
    else{
        return undefined;
    }
}

/**
 * @brief 寸法に対応する辺の位置を照合し、同一グループ内の三角形の組を探す。
 * @param lengthSymbolA 一つ目の長さを表す寸法記号。
 * @param lengthSymbolB 二つ目の長さを表す寸法記号。
 * @param triangles_list 関係ごとにまとめた三角形の集合。
 * @return 寸法に対応する辺を持つ三角形の組。見つからない場合はundefined。
 */
export function findTrianglePairByLengthSymbols(lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol, triangles_list : MyArray<MyArray<Triangle>>) : [Triangle, Triangle] | undefined {
    for(const triangles of triangles_list){
        const trianglesA = getTrianglesByLengthSymbol(lengthSymbolA, triangles);
        if(trianglesA.length == 0){
            continue;
        }

        const trianglesB = getTrianglesByLengthSymbol(lengthSymbolB, triangles);
        if(trianglesB.length == 0){
            continue;
        }

        for(const triangleA of trianglesA){
            const idxA = triangleA.lines.indexOf(lengthSymbolA.line!);
            assert(idxA != -1);

            for(const triangleB of trianglesB){
                const idxB = triangleB.lines.indexOf(lengthSymbolB.line!);
                assert(idxB != -1);

                if(idxA == idxB){

                    return [triangleA, triangleB];

                }
                else{
                    msg(`make Angle Equality By Congruent Triangles : idx-A:${idxA} != idx-B:${idxB}`);
                }
            }
        }
    }

}


/**
 * @brief この作図の幾何関係。内部の変更記録も同じEnvへ書き込む。
 */
export class Relations {
    /**
     * @brief 平行な直線集合を、互いに垂直な組として保持する。
     */
    readonly perpendicularPairs: MyArray<[MySet<AbstractLine>, MySet<AbstractLine>]>;
    /**
     * @brief 同じ半径として登録された円・円弧の集合群。
     */
    readonly equalCircleArcs: MyArray<MySet<CircleArc>>;
    /**
     * @brief 等角の集合を、互いに補角となる組として保持する。
     */
    readonly supplementaryAngles: MyArray<[MySet<Angle>, MySet<Angle>]>;
    /**
     * @brief 直角として登録された角の集合。
     */
    readonly rightAngles: MySet<Angle>;
    /**
     * @brief 順序に依存しない端点の組から寸法記号への対応。
     */
    readonly pointsToLengthSymbol: MyMap<string, LengthSymbol>;
    /**
     * @brief 中心点からその点を中心とする円弧への対応。
     */
    readonly centerOfCircleArcs: MyMap<Point, MySet<CircleArc>>;
    /**
     * @brief 点からその点が所属する円弧への対応。
     */
    readonly pointOnCircleArcs: MyMap<Point, MySet<CircleArc>>;
    /**
     * @brief 点からその点が所属する直線への対応。
     */
    readonly pointOnLines: MyMap<Point, MySet<AbstractLine>>;
    /**
     * @brief 直線と向きの組から角記号への対応。
     */
    readonly angleMap: MyMap<string, Angle>;
    /**
     * @brief 平行四辺形としての判定が登録された命題。
     */
    readonly parallelogramClassifiers: MySet<ParallelogramClassifier>;
    /**
     * @brief 同じ長さとして登録された寸法記号の集合群。
     */
    readonly equalLengths: MyArray<MySet<LengthSymbol>>;
    /**
     * @brief 対応する頂点順を持つ合同三角形のグループ。
     */
    readonly congruentTriangles: MyArray<MyArray<Triangle>>;
    /**
     * @brief 対応する頂点順を持つ相似三角形のグループ。
     */
    readonly similarTriangles: MyArray<MyArray<Triangle>>;
    /**
     * @brief 二等辺三角形。
     */
    readonly isoscelesTriangle: MyArray<Triangle>;
    /**
     * @brief 作図内で登録された主張の一覧。
     */
    readonly propositions: MyArray<Proposition>;

    /**
     * @brief Relationsの初期状態を、定義に必要な引数と参照から設定する。
     * @param env この対象が所属する作図環境。
     */
    constructor(
        /**
         * @brief この対象が所属する作図環境。
         */
         readonly env: Env) {
        this.perpendicularPairs = new MyArray<[MySet<AbstractLine>, MySet<AbstractLine>]>(env);
        this.equalCircleArcs = new MyArray<MySet<CircleArc>>(env);
        this.supplementaryAngles = new MyArray<[MySet<Angle>, MySet<Angle>]>(env);
        this.rightAngles = new MySet<Angle>(env);
        this.pointsToLengthSymbol = new MyMap<string, LengthSymbol>(env);
        this.centerOfCircleArcs = new MyMap<Point, MySet<CircleArc>>(env);
        this.pointOnCircleArcs = new MyMap<Point, MySet<CircleArc>>(env);
        this.pointOnLines = new MyMap<Point, MySet<AbstractLine>>(env);
        this.angleMap = new MyMap<string, Angle>(env);
        this.parallelogramClassifiers = new MySet<ParallelogramClassifier>(env);
        this.equalLengths = new MyArray<MySet<LengthSymbol>>(env);
        this.congruentTriangles = new MyArray<MyArray<Triangle>>(env);
        this.similarTriangles = new MyArray<MyArray<Triangle>>(env);
        this.isoscelesTriangle = new MyArray<Triangle>(env);
        this.propositions = new MyArray<Proposition>(env);
    }
}
