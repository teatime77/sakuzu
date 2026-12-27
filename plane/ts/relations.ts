/**
 * @file plane/ts/relations.ts
 * @brief 幾何関係を所属Envへ登録し、所属・等長・等角・対応頂点を検索する。
 */
import type { Env } from "./env";
import { MyError, assert, intersection, msg, range } from "@i18n";
import type { Angle, LengthSymbol } from "./dimension_symbol";
import { isClockwise, toClockwisePoints } from "./geometry_math";
import type { MathEntity } from "./json";
import { MyArray, MyMap, MySet } from "./relation_history";
import type { AbstractLine, CircleArc, Point, Polygon, Triangle } from "./shape";
import type { View } from "./view";
/**
 * @brief 下位モジュールで使う図形の型判定接続を表す。
 * @details 関係の検索に必要な型判定。派生クラスへの実行時依存を起動側で接続する。
 */
interface RelationTypes {
    /**
     * @brief 対象が三角形かどうか調べる。
     * @param obj 変換・探索・復元する値。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isTriangle(obj: unknown): obj is Triangle;
    /**
     * @brief 対象が二線の向きと共通点で定義する角記号かどうか調べる。
     * @param obj 変換・探索・復元する値。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isAngle(obj: unknown): obj is Angle;
}
/**
 * @brief bootstrap.tsが接続する図形クラスの型判定。
 */
let relationTypes: RelationTypes;
/**
 * @brief 関係検索から使う図形の型判定関数を登録する。
 * @param types 図形クラスの型判定に使う接続先。
 * @details bootstrap.tsがisTriangleとisAngleを渡す。関係検索の下位層から図形の派生クラスへ実行時の逆依存を作らないための接続。
 */
export function setRelationTypes(types: RelationTypes): void {
    relationTypes = types;
}

/**
 * @brief 補角の二側の集合へ二角を登録する。
 * @param env 状態と表示を所有する作図環境。
 * @param angle1 一方の角。
 * @param angle2 他方の角。
 */
export function addSupplementaryAngles(env: Env, angle1 : Angle, angle2 : Angle) : void {
    if(env.relations.supplementaryAngles.some(
        /**
         * @brief 条件を満たす要素があるか調べるための判定を行う。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x[0].has(angle1) && x[1].has(angle2) || x[0].has(angle2) && x[1].has(angle1)) ){
        return;
    }
    const pair = env.relations.supplementaryAngles.find(
        /**
         * @brief 検索対象の要素が条件を満たすか調べる。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
 * @brief キーに対応する集合を用意し、所属要素を追加する。
 * @param env 状態と表示を所有する作図環境。
 * @param a 一方の値。
 * @param b 他方の値。
 * @param map 対象の辞書。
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
 * @brief 所属Envの幾何関係と関係変更の記録を初期化する。
 * @param env 状態と表示を所有する作図環境。
 */
export function initRelations(env: Env){
    env.relations.perpendicularPairs.clear();
    env.relations.supplementaryAngles.clear();
    env.relations.angleSums.clear();
    env.relations.rightAngles.clear();

    env.relations.pointsToLengthSymbol.clear();
    env.relations.centerOfCircleArcs.clear();
    env.relations.pointOnCircleArcs.clear();
    env.relations.pointOnLines.clear();
    env.relations.angleMap.clear();

    env.relations.equalLengths.clear();
    env.relations.lengthSums.clear();
    env.relations.proportionalLengths.clear();
    env.relations.equalAreas.clear();
    env.relations.areaSums.clear();
    env.relations.equalCircleArcs.clear();
    env.relations.congruentTriangles.clear();
    env.relations.similarTriangles.clear();

    env.view!.relationLogs = [];
}

/**
 * @brief 円・円弧を中心点に対応付ける。
 * @param env 状態と表示を所有する作図環境。
 * @param point 対象の点。
 * @param circle 参照する円または円弧。
 */
export function addCenterOfCircleArcs(env: Env, point : Point, circle : CircleArc){
    addMySetMap<Point,CircleArc>(env, point, circle, env.relations.centerOfCircleArcs);
    assert(env.relations.centerOfCircleArcs.get(point) != undefined);
}

/**
 * @brief 点の所属する円・円弧を登録する。
 * @param env 状態と表示を所有する作図環境。
 * @param point 対象の点。
 * @param circle 参照する円または円弧。
 */
export function addPointOnCircleArcs(env: Env, point : Point, circle : CircleArc){
    addMySetMap<Point,CircleArc>(env, point, circle, env.relations.pointOnCircleArcs);
    assert(env.relations.pointOnCircleArcs.get(point) != undefined);
}

/**
 * @brief 点の所属する線を登録する。
 * @param env 状態と表示を所有する作図環境。
 * @param point 対象の点。
 * @param line 対象の線。
 */
export function addPointOnLines(env: Env, point : Point, line : AbstractLine){
    addMySetMap<Point,AbstractLine>(env, point, line, env.relations.pointOnLines);
    // msg(`add-Point-On-Lines point${point.id} line:${line.id}`);
    assert(env.relations.pointOnLines.get(point) != undefined);
}

/**
 * @brief 点の所属として登録された線を列挙する。
 * @param env 状態と表示を所有する作図環境。
 * @param point 対象の点。
 * @return 取得・生成した基準点と方向を持つ線の配列。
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
 * @brief 点の所属として登録された円・円弧を列挙する。
 * @param env 状態と表示を所有する作図環境。
 * @param point 対象の点。
 * @return 取得・生成した円と円弧の共通部分の配列。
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
 * @brief 垂直関係の二側の集合へ二線を登録する。
 * @param env 状態と表示を所有する作図環境。
 * @param line1 一方の線。
 * @param line2 他方の線。
 */
export function addPerpendicularPairs(env: Env, line1 : AbstractLine, line2 : AbstractLine){
    if(env.relations.perpendicularPairs.some(
        /**
         * @brief 条件を満たす要素があるか調べるための判定を行う。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x[0].has(line1) && x[1].has(line2) || x[0].has(line2) && x[1].has(line1)) ){
        return;
    }
    const pair = env.relations.perpendicularPairs.find(
        /**
         * @brief 検索対象の要素が条件を満たすか調べる。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x[0].has(line1) || x[0].has(line2) || x[1].has(line1) || x[1].has(line2));
    if(pair != undefined){
        const lines = [line1, line2];
        for(const [i, line_set] of pair.entries()){
            for(const [j, line] of lines.entries()){
                if(line_set.has(line)){
                    pair[1 - i].add( lines[1 - j] );
                    return;
                }
            }
        }
    }

    env.relations.perpendicularPairs.push([ new MySet<AbstractLine>(env, [line1]), new MySet<AbstractLine>(env, [line2])  ])
}

/**
 * @brief 二線を同じ方向の関係グループへ登録する。
 * @param env 状態と表示を所有する作図環境。
 * @param line1 一方の線。
 * @param line2 他方の線。
 */
export function addParallelLines(env: Env, line1 : AbstractLine, line2 : AbstractLine){
    const line_sets = env.relations.perpendicularPairs.flat().filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.has(line1) || x.has(line2));

    let line_set : MySet<AbstractLine>;

    switch(line_sets.length){
    case 0 :
        line_set = new MySet<AbstractLine>(env);
        env.relations.perpendicularPairs.push([line_set, new MySet<AbstractLine>(env)]);
        break;

    case 1 :
        line_set = line_sets[0];
        break;
    default :
        throw new MyError();
    }

    line_set.add(line1);
    line_set.add(line2);
}

/**
 * @brief 指定線と反対側の垂直グループを検索する。
 * @param env 状態と表示を所有する作図環境。
 * @param line 対象の線。
 * @return 条件に一致する対象。見つからない場合はundefined。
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
 * @brief 指定線を含む方向グループを検索する。
 * @param env 状態と表示を所有する作図環境。
 * @param line 対象の線。
 * @return 条件に一致する対象。見つからない場合はundefined。
 */
export function getParallelLines(env: Env, line : AbstractLine) : MySet<AbstractLine> | undefined {
    return env.relations.perpendicularPairs.flat().find(
        /**
         * @brief 検索対象の要素が条件を満たすか調べる。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.has(line));
}

/**
 * @brief 二線が垂直関係として登録されているか調べる。
 * @param env 状態と表示を所有する作図環境。
 * @param lineA 一方の線。
 * @param lineB 他方の線。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
 * @brief 円・円弧が同一または同じ等半径グループにあるか調べる。
 * @param env 状態と表示を所有する作図環境。
 * @param circle1 一方の円または円弧。
 * @param circle2 他方の円または円弧。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function areEqualCircleArcs(env: Env, circle1 : CircleArc, circle2 : CircleArc) : boolean {
    if(circle1 == circle2){
        return true;
    }

    const circle_set1 = env.relations.equalCircleArcs.find(
        /**
         * @brief 検索対象の要素が条件を満たすか調べる。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.has(circle1));
    const circle_set2 = env.relations.equalCircleArcs.find(
        /**
         * @brief 検索対象の要素が条件を満たすか調べる。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.has(circle2));

    return circle_set1 != undefined && circle_set1 == circle_set2;
}

/**
 * @brief 二つの円・円弧の等半径グループを登録・統合する。
 * @param env 状態と表示を所有する作図環境。
 * @param circle1 一方の円または円弧。
 * @param circle2 他方の円または円弧。
 */
export function addEqualCircleArcs(env: Env, circle1 : CircleArc, circle2 : CircleArc){
    const circle_set1 = env.relations.equalCircleArcs.find(
        /**
         * @brief 検索対象の要素が条件を満たすか調べる。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.has(circle1));
    const circle_set2 = env.relations.equalCircleArcs.find(
        /**
         * @brief 検索対象の要素が条件を満たすか調べる。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.has(circle2));

    if(circle_set1 != undefined){
        if(circle_set2 != undefined){
            if(circle_set1 != circle_set2){

                Mylist(circle_set2).forEach(
                    /**
                     * @brief 各要素へ表示・状態の更新を適用する。
                     * @param x X成分または演算の入力値。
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
 * @brief 二点の所属に共通する線を検索する。
 * @param env 状態と表示を所有する作図環境。
 * @param pointA 基準となる点。
 * @param pointB もう一方の点。
 * @return 取得・生成した基準点と方向を持つ線。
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
 * @brief 指定線への所属が登録された点を集める。
 * @param env 状態と表示を所有する作図環境。
 * @param line 対象の線。
 * @return 取得・生成した要素の集合。
 */
export function getPointsFromLine(env: Env, line : AbstractLine) : Set<Point>{
    const points = Array.from(env.relations.pointOnLines.entries()).filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x[1].has(line)).map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した座標と所属先を持つ点。
         */
        x => x[0]);
    return new Set<Point>(points);
}

/**
 * @brief 二線に共通する所属点を検索する。
 * @param env 状態と表示を所有する作図環境。
 * @param lineA 一方の線。
 * @param lineB 他方の線。
 * @return 取得・生成した座標と所属先を持つ点。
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
 * @brief 頂点の対応添字を保って合同・相似グループへ三角形を登録する。
 * @param env 状態と表示を所有する作図環境。
 * @param is_congruent 合同の対応を使う場合はtrue、相似の対応を使う場合はfalse。
 * @param triangle1 一方の三角形の対応頂点。
 * @param triangle2 他方の三角形の対応頂点。
 */
export function addCongruentSimilarTriangles(env: Env, is_congruent : boolean, triangle1 : Triangle, triangle2 : Triangle){
    if(!(relationTypes.isTriangle(triangle1) &&  relationTypes.isTriangle(triangle2))){
        msg("old Congruent Triangles")
        return;
    }

    const triangles_list = is_congruent ? env.relations.congruentTriangles : env.relations.similarTriangles;
    const isSameOrder = (a : Triangle, b : Triangle) : boolean => {
        return a.points.length == b.points.length
            && range(a.points.length).every(
                /**
                 * @brief 同じ位置の頂点が一致するか調べる。
                 * @param i 対象の添字。
                 * @return 一致すればtrue。
                 */
                i => a.points[i] == b.points[i]);
    };

    for(const triangles of triangles_list){
        // 自己合同・自己相似（例: △ABC ≡ △ACB）の重複再登録を安全にスキップする。
        if(triangles.some(
            /**
             * @brief 第1三角形と頂点順まで一致するか調べる。
             * @param x 登録済み三角形。
             * @return 一致すればtrue。
             */
            x => isSameOrder(x, triangle1))
            && triangles.some(
                /**
                 * @brief 第2三角形と頂点順まで一致するか調べる。
                 * @param x 登録済み三角形。
                 * @return 一致すればtrue。
                 */
                x => isSameOrder(x, triangle2))){
            return;
        }
        // 自己対称ペア同士は別グループとの頂点順衝突を避けるためスキップする。
        if(triangle1.isEqual(triangle2)){
            continue;
        }

        let equal_triangle1 = triangles.find(
            /**
             * @brief 検索対象の要素が条件を満たすか調べる。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.isEqual(triangle1));
        let equal_triangle2 = triangles.find(
            /**
             * @brief 検索対象の要素が条件を満たすか調べる。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.isEqual(triangle2));

        let indexes1 : number[] | undefined;
        let indexes2 : number[] | undefined;
        if(equal_triangle1 != undefined){
            indexes1 = triangle1.points.map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param p 処理対象の点または項。
                 * @return 取得・生成した数値。
                 */
                p => equal_triangle1.points.indexOf(p)) ;
        }

        if(equal_triangle2 != undefined){
            indexes2 = triangle2.points.map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param p 処理対象の点または項。
                 * @return 取得・生成した数値。
                 */
                p => equal_triangle2.points.indexOf(p)) ;
        }

        if(indexes1 != undefined){
            if(indexes2 != undefined){
                if(range(3).every(
                    /**
                     * @brief すべての要素に要求する条件を判定する。
                     * @param i 対象の添字。
                     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
                     * @brief すべての要素に要求する条件を判定する。
                     * @param i 対象の添字。
                     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
                 * @brief すべての要素に要求する条件を判定する。
                 * @param i 対象の添字。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
 * @brief 三角形を対応頂点付きの合同グループへ登録する。
 * @param env 状態と表示を所有する作図環境。
 * @param triangle1 一方の三角形の対応頂点。
 * @param triangle2 他方の三角形の対応頂点。
 */
export function addCongruentTriangles(env: Env, triangle1 : Triangle, triangle2 : Triangle){
    return addCongruentSimilarTriangles(env, true, triangle1, triangle2);
}

/**
 * @brief 三角形を対応頂点付きの相似グループへ登録する。
 * @param env 状態と表示を所有する作図環境。
 * @param triangle1 一方の三角形の対応頂点。
 * @param triangle2 他方の三角形の対応頂点。
 */
export function addSimilarTriangles(env: Env, triangle1 : Triangle, triangle2 : Triangle){
    return addCongruentSimilarTriangles(env, false, triangle1, triangle2);
}

/**
 * @brief 角記号が内角として一致する三角形を検索する。
 * @param angle 対象の角。
 * @param triangles 探索する三角形の組。
 * @return 取得・生成した三角形の配列。
 */
export function getTrianglesByAngle(angle : Angle, triangles : MyArray<Triangle>) : Triangle[] {
    const triangles_with_inner_angle : Triangle[] = [];

    LA : for(const triangle of triangles){
        const angle_points : Point[] = [ angle.intersection ];

        for(const line of [angle.lineA, angle.lineB]){
            const points = triangle.points.filter(
                /**
                 * @brief 条件を満たす要素を残す。
                 * @param point 対象の点。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
 * @brief 長さ記号が辺に対応する三角形を検索する。
 * @param length_symbol 対象の長さ記号。
 * @param triangles 探索する三角形の組。
 * @return 取得・生成した三角形の配列。
 */
export function getTrianglesByLengthSymbol(length_symbol : LengthSymbol, triangles : MyArray<Triangle>) : Triangle[] {
    const triangles_with_length_symbol : Triangle[] = [];

    const Length_symbol_points = [ length_symbol.pointA, length_symbol.pointB ];

    for(const triangle of triangles){
        const points = triangle.points.filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param point 対象の点。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
 * @brief 未登録の集合を空配列として扱い、登録済みの値を列挙する。
 * @param set 対象の集合。
 * @return 取得・生成したの配列。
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
 * @brief 未登録の集合を考慮して共通要素を求める。
 * @param set1 一方の集合。
 * @param set2 他方の集合。
 * @return 取得・生成したの配列。
 */
export function MyIntersection<T>(set1 : MySet<T> | undefined, set2 : MySet<T> | undefined) : T[] {
    if(set1 == undefined || set2 == undefined){
        return [];
    }

    return Array.from(set1.values()).filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => set2.has(x));
}

/**
 * @brief 作図要素を履歴へ追加し、幾何関係と依存順序を設定する。
 * @param view 描画・入力・履歴を管理する表示。
 * @param shape 操作する作図要素。
 */
export function addShapeSetRelations(view : View, shape : MathEntity){
    view.addShape(shape);
    shape.setRelations();
}

/**
 * @brief 同一記号または既知の等長グループへの所属から等長を調べる。
 * @param env 状態と表示を所有する作図環境。
 * @param lengthSymbolA 一方の長さ記号。
 * @param lengthSymbolB 他方の長さ記号。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isEqualLength(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : boolean {
    if(lengthSymbolA == lengthSymbolB){
        return true;
    }

    return env.relations.equalLengths.find(
        /**
         * @brief 検索対象の要素が条件を満たすか調べる。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.has(lengthSymbolA) && x.has(lengthSymbolB)) != undefined;
}

// Angle registration and lookup using line directions and point ordering.
/**
 * @brief 二線・向き・頂点を角検索用のキーへ変換する。
 * @param lineA 一方の線。
 * @param directionA 線Aの正逆を表す1または-1。
 * @param lineB 他方の線。
 * @param directionB 線Bの正逆を表す1または-1。
 * @param intersection 二線の共通点。
 * @return 取得・生成した文字列。
 */
export function angleKey(lineA : AbstractLine, directionA : number, lineB : AbstractLine, directionB : number, intersection : Point) : string {
    return `${lineA.id}:${directionA}:${lineB.id}:${directionB}:${intersection.id}`;
}

/**
 * @brief 三点の線所属と方向が角記号の内角に一致するか調べる。
 * @param angle 対象の角。
 * @param points 対象の点の配列。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
 * @brief 指定した三点に一致する一意の角記号を検索する。
 * @param angles 対象の角の配列。
 * @param points 対象の点の配列。
 * @return 取得・生成した二線の向きと共通点で定義する角記号。
 */
export function findAngleBy3points(angles : Angle[], points : Point[]) : Angle | undefined {
    const matched_angles = angles.filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => angleMatches3points(x, points));
    if(matched_angles.length == 0){
        return undefined;
    }
    assert(matched_angles.length == 1);
    return matched_angles[0];
}

/**
 * @brief 多角形の頂点を周回して既存の内角記号を列挙する。
 * @param env 状態と表示を所有する作図環境。
 * @param points_arg 対象の点の入力列。
 * @return 取得・生成した二線の向きと共通点で定義する角記号の配列。
 */
export function findAnglesInPolygon(env: Env, points_arg: Point[]) : Angle[] {
    const all_angles = Array.from(env.relations.angleMap.values());
    const points = toClockwisePoints(points_arg);
    const angles : Angle[] = [];

    for(const idx of range(points.length)){
        const pts = [0, 1, 2].map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param i 対象の添字。
             * @return 取得・生成した座標と所属先を持つ点。
             */
            i => points[(idx + i) % points.length]);
        const angle = findAngleBy3points(all_angles, pts)!;
        assert(angle != undefined);

        angles.push(angle);
    }

    return angles;
}

/**
 * @brief 三点から線と向きを決め、登録済みの角記号を検索する。
 * @param env 状態と表示を所有する作図環境。
 * @param angle_points_arg 角に対応する頂点の組。
 * @return 取得・生成した二線の向きと共通点で定義する角記号。
 */
export function findAngle(env: Env, angle_points_arg : Point[]) : Angle | undefined {
    let angle_points =angle_points_arg.slice();
    if(! isClockwise(angle_points)){
        angle_points = [2, 1, 0].map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param i 対象の添字。
             * @return 取得・生成した座標と所属先を持つ点。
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
 * @brief 等角とする二角を既存の関係グループへ登録する。
 * @param env 状態と表示を所有する作図環境。
 * @param angle1 一方の角。
 * @param angle2 他方の角。
 */
export function addEqualAngles(env: Env, angle1 : Angle, angle2 : Angle){
    // 一直線上の隣接補角（線対）同士が等角となった場合は、両方とも直角かつ2直線が垂直となる。
    const isLinearPair = (a : Angle, b : Angle) : boolean => {
        if(a.intersection != b.intersection){
            return false;
        }
        if(a.commonLineBA(b) && a.lineA == b.lineB && a.directionA == -b.directionB){
            return true;
        }
        if(b.commonLineBA(a) && b.lineA == a.lineB && b.directionA == -a.directionB){
            return true;
        }
        return false;
    };
    if(isLinearPair(angle1, angle2)){
        env.relations.rightAngles.add(angle1);
        env.relations.rightAngles.add(angle2);
        addPerpendicularPairs(env, angle1.lineA, angle1.lineB);
    }

    const findPair = (angle : Angle) : [[MySet<Angle>, MySet<Angle>], 0 | 1] | undefined => {
        for(const pair of env.relations.supplementaryAngles){
            if(pair[0].has(angle)){
                return [pair, 0];
            }
            if(pair[1].has(angle)){
                return [pair, 1];
            }
        }
        return undefined;
    };

    const loc1 = findPair(angle1);
    const loc2 = findPair(angle2);

    if(loc1 == undefined && loc2 == undefined){
        const angle_set = new MySet<Angle>(env, [angle1, angle2]);
        env.relations.supplementaryAngles.push([angle_set, new MySet<Angle>(env)]);
        return;
    }

    if(loc1 != undefined && loc2 == undefined){
        loc1[0][loc1[1]].add(angle2);
        return;
    }

    if(loc1 == undefined && loc2 != undefined){
        loc2[0][loc2[1]].add(angle1);
        return;
    }

    const [pair1, side1] = loc1!;
    const [pair2, side2] = loc2!;
    if(pair1 == pair2){
        if(side1 == side2){
            return;
        }
        // 補角同士が等しい場合は両方とも直角および2直線の垂直として登録する。
        for(const a of pair1[0]){
            env.relations.rightAngles.add(a);
            addPerpendicularPairs(env, a.lineA, a.lineB);
        }
        for(const a of pair1[1]){
            env.relations.rightAngles.add(a);
            addPerpendicularPairs(env, a.lineA, a.lineB);
        }
        return;
    }

    // 異なる補角ペア同士を対応側ごとに統合する。
    for(const a of pair2[side2]){
        pair1[side1].add(a);
    }
    for(const a of pair2[1 - side2]){
        pair1[1 - side1].add(a);
    }
    env.relations.supplementaryAngles.remove(pair2);
}

/**
 * @brief 同一参照の配列が順不同マルチセットとして一致するか調べる。
 * @param a 一方の配列。
 * @param b 他方の配列。
 * @return 一致すればtrue、それ以外はfalse。
 */
function sameEntityMultiset<T>(a : T[], b : T[]) : boolean {
    if(a.length != b.length){
        return false;
    }
    const used = new Array<boolean>(b.length).fill(false);
    for(const item of a){
        let found = false;
        for(let j = 0; j < b.length; j++){
            if(!used[j] && b[j] == item){
                used[j] = true;
                found = true;
                break;
            }
        }
        if(!found){
            return false;
        }
    }
    return true;
}

/**
 * @brief 角の和の関係を所属Envへ登録する。同一関係が既に登録済みの場合は重複登録しない。
 * @param env 状態と表示を所有する作図環境。
 * @param relation 登録する角の和の関係。
 */
export function addAngleSum(env: Env, relation : AngleSumRelation) : void {
    const exists = env.relations.angleSums.some(
        /**
         * @brief 同一の角の和関係か調べる。
         * @param r 既存の角の和関係。
         * @return 一致すればtrue。
         */
        r => r.kind == relation.kind
            && r.total == relation.total
            && sameEntityMultiset(r.terms, relation.terms));
    if(!exists){
        env.relations.angleSums.push(relation);
    }
}

/**
 * @brief 直角印と登録済みの角・三角形の対応から等角を調べる。
 * @param env 状態と表示を所有する作図環境。
 * @param angleA 一方の角。
 * @param angleB 他方の角。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isEqualAngle(env: Env, angleA : Angle, angleB : Angle) : boolean {
    if(angleA == angleB){
        return true;
    }

    if((angleA.isRightAngle() || env.relations.rightAngles.has(angleA))
        && (angleB.isRightAngle() || env.relations.rightAngles.has(angleB))){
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
 * @brief 二角が同じ頂点番号に対応する三角形の組を検索する。
 * @param angleA 一方の角。
 * @param angleB 他方の角。
 * @param triangles_list 対応順に登録した三角形の組の一覧。
 * @return 宣言した順に結果を並べた組。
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

// Equal lengths and corresponding sides of parallel/congruent/similar shapes.
/**
 * @brief 等長とする二記号を既存グループへ登録・統合する。
 * @param env 状態と表示を所有する作図環境。
 * @param lengthSymbolA 一方の長さ記号。
 * @param lengthSymbolB 他方の長さ記号。
 */
export function addEqualLengths(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol){
    const sets : MySet<LengthSymbol>[] = [];
    for(const s of env.relations.equalLengths){
        if(s.has(lengthSymbolA) || s.has(lengthSymbolB)){
            sets.push(s);
        }
    }

    if(sets.length == 0){
        const new_set = new MySet<LengthSymbol>(env, [ lengthSymbolA, lengthSymbolB ]);
        env.relations.equalLengths.push(new_set);
    }
    else if(sets.length == 1){
        sets[0].add(lengthSymbolA);
        sets[0].add(lengthSymbolB);
    }
    else{
        const target = sets[0];
        for(let i = 1; i < sets.length; i++){
            for(const sym of sets[i]){
                target.add(sym);
            }
            env.relations.equalLengths.remove(sets[i]);
        }
        target.add(lengthSymbolA);
        target.add(lengthSymbolB);
    }
}

/**
 * @brief 長さの和の関係を所属Envへ登録する。同一関係が既に登録済みの場合は重複登録しない。
 * @param env 状態と表示を所有する作図環境。
 * @param relation 登録する長さの和の関係。
 */
export function addLengthSum(env: Env, relation : LengthSumRelation) : void {
    const exists = env.relations.lengthSums.some(
        /**
         * @brief 同一の長さの和関係か調べる。
         * @param r 既存の長さの和関係。
         * @return 一致すればtrue。
         */
        r => r.total == relation.total && sameEntityMultiset(r.terms, relation.terms));
    if(!exists){
        env.relations.lengthSums.push(relation);
    }
}

/**
 * @brief 比例関係（a : b = c : d）を所属Envへ登録する。同一関係が既に登録済みの場合は重複登録しない。
 * @param env 状態と表示を所有する作図環境。
 * @param relation 登録する比例関係。
 */
export function addLengthRatio(env: Env, relation : LengthRatioRelation) : void {
    const exists = env.relations.proportionalLengths.some(
        /**
         * @brief 同一の比例関係か調べる。
         * @param r 既存の比例関係。
         * @return 一致すればtrue。
         */
        r => sameEntityMultiset(r.leftNum, relation.leftNum)
            && sameEntityMultiset(r.leftDen, relation.leftDen)
            && sameEntityMultiset(r.rightNum, relation.rightNum)
            && sameEntityMultiset(r.rightDen, relation.rightDen));
    if(!exists){
        env.relations.proportionalLengths.push(relation);
    }
}

/**
 * @brief 等積とする二多角形を既存グループへ登録・統合する。
 * @param env 状態と表示を所有する作図環境。
 * @param polyA 一方の多角形。
 * @param polyB 他方の多角形。
 */
export function addEqualAreas(env: Env, polyA : Polygon, polyB : Polygon) : void {
    const sets : MySet<Polygon>[] = [];
    for(const s of env.relations.equalAreas){
        if(s.has(polyA) || s.has(polyB)){
            sets.push(s);
        }
    }

    if(sets.length == 0){
        const new_set = new MySet<Polygon>(env, [ polyA, polyB ]);
        env.relations.equalAreas.push(new_set);
    }
    else if(sets.length == 1){
        sets[0].add(polyA);
        sets[0].add(polyB);
    }
    else{
        const target = sets[0];
        for(let i = 1; i < sets.length; i++){
            for(const poly of sets[i]){
                target.add(poly);
            }
            env.relations.equalAreas.remove(sets[i]);
        }
        target.add(polyA);
        target.add(polyB);
    }
}

/**
 * @brief 二つの多角形が等積として登録されているか調べる。
 * @param env 状態と表示を所有する作図環境。
 * @param polyA 一方の多角形。
 * @param polyB 他方の多角形。
 * @return 等積であればtrue、それ以外はfalse。
 */
export function isEqualArea(env: Env, polyA : Polygon, polyB : Polygon) : boolean {
    if(polyA == polyB || polyA.isEqual(polyB)){
        return true;
    }

    for(const s of env.relations.equalAreas){
        let hasA = false;
        let hasB = false;
        for(const p of s){
            if(p == polyA || p.isEqual(polyA)){
                hasA = true;
            }
            if(p == polyB || p.isEqual(polyB)){
                hasB = true;
            }
        }
        if(hasA && hasB){
            return true;
        }
    }

    return false;
}

/**
 * @brief 面積の和の関係を所属Envへ登録する。同一関係が既に登録済みの場合は重複登録しない。
 * @param env 状態と表示を所有する作図環境。
 * @param relation 登録する面積の和の関係。
 */
export function addAreaSum(env: Env, relation : AreaSumRelation) : void {
    const exists = env.relations.areaSums.some(
        /**
         * @brief 同一の面積の和関係か調べる。
         * @param r 既存の面積の和関係。
         * @return 一致すればtrue。
         */
        r => r.total == relation.total && sameEntityMultiset(r.terms, relation.terms));
    if(!exists){
        env.relations.areaSums.push(relation);
    }
}

/**
 * @brief 同値関係と狭義の大小関係（greater > smaller）から矛盾（a > a）の有無を検出する。
 * @param items 出現する要素一覧。
 * @param edges 狭義の大小関係 [大きい要素, 小さい要素] の配列。
 * @param isEqual 二要素が既知の等値関係にあるか判定する関数。
 * @return 矛盾があればtrue、なければfalse。
 */
function hasOrderContradiction<T>(
    items : T[],
    edges : [T, T][],
    isEqual : (a : T, b : T) => boolean
) : boolean {
    if(edges.length == 0){
        return false;
    }

    // 等値クラスごとに代表インデックスを割り当てる。
    const reps : T[] = [];
    const getClass = (item : T) : number => {
        for(let i = 0; i < reps.length; i++){
            if(isEqual(reps[i], item)){
                return i;
            }
        }
        reps.push(item);
        return reps.length - 1;
    };

    for(const item of items){
        getClass(item);
    }

    const n = reps.length;
    const reach : boolean[][] = Array.from({ length : n }, () => Array<boolean>(n).fill(false));

    for(const [hi, lo] of edges){
        const u = getClass(hi);
        const v = getClass(lo);
        if(u == v){
            return true;
        }
        reach[u][v] = true;
    }

    // ワーシャル・フロイド法で推移閉包を計算し、閉路（x > x）があれば矛盾とする。
    for(let k = 0; k < n; k++){
        for(let i = 0; i < n; i++){
            if(!reach[i][k]){
                continue;
            }
            for(let j = 0; j < n; j++){
                if(reach[k][j]){
                    reach[i][j] = true;
                }
            }
            if(reach[i][i]){
                return true;
            }
        }
    }

    return false;
}

/**
 * @brief 登録済みの角の和（a + b = c => c > a, c > b）と等角関係に矛盾があるか調べる。
 * @param env 状態と表示を所有する作図環境。
 * @return 矛盾があればtrue、なければfalse。
 */
export function hasAngleContradiction(env: Env) : boolean {
    const items : Angle[] = [];
    const edges : [Angle, Angle][] = [];
    for(const rel of env.relations.angleSums){
        if(rel.kind == "equal" && rel.total != undefined && rel.terms.length >= 2){
            items.push(rel.total);
            for(const term of rel.terms){
                items.push(term);
                edges.push([rel.total, term]);
            }
        }
    }
    return hasOrderContradiction(items, edges, (a, b) => isEqualAngle(env, a, b));
}

/**
 * @brief 登録済みの長さの和（a + b = c => c > a, c > b）と等長関係に矛盾があるか調べる。
 * @param env 状態と表示を所有する作図環境。
 * @return 矛盾があればtrue、なければfalse。
 */
export function hasLengthContradiction(env: Env) : boolean {
    const items : LengthSymbol[] = [];
    const edges : [LengthSymbol, LengthSymbol][] = [];
    for(const rel of env.relations.lengthSums){
        if(rel.terms.length >= 2){
            items.push(rel.total);
            for(const term of rel.terms){
                items.push(term);
                edges.push([rel.total, term]);
            }
        }
    }
    return hasOrderContradiction(items, edges, (a, b) => isEqualLength(env, a, b));
}

/**
 * @brief 登録済みの面積の和（S1 + S2 = S => S > S1, S > S2）と等積関係に矛盾があるか調べる。
 * @param env 状態と表示を所有する作図環境。
 * @return 矛盾があればtrue、なければfalse。
 */
export function hasAreaContradiction(env: Env) : boolean {
    const items : Polygon[] = [];
    const edges : [Polygon, Polygon][] = [];
    for(const rel of env.relations.areaSums){
        if(rel.terms.length >= 2){
            items.push(rel.total);
            for(const term of rel.terms){
                items.push(term);
                edges.push([rel.total, term]);
            }
        }
    }
    return hasOrderContradiction(items, edges, (a, b) => isEqualArea(env, a, b));
}

/**
 * @brief 角・長さ・面積のいずれかに等号と不等号の矛盾が生じているか調べる。
 * @param env 状態と表示を所有する作図環境。
 * @return 矛盾があればtrue、なければfalse。
 */
export function hasContradiction(env: Env) : boolean {
    return hasAngleContradiction(env) || hasLengthContradiction(env) || hasAreaContradiction(env);
}

/**
 * @brief 二つの長さ記号の共通端点と残る両端点を取得する。
 * @param lengthSymbolA 一方の長さ記号。
 * @param lengthSymbolB 他方の長さ記号。
 * @return 宣言した順に結果を並べた組。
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
 * @brief 二つの長さ記号が同じ辺番号に対応する三角形の組を検索する。
 * @param lengthSymbolA 一方の長さ記号。
 * @param lengthSymbolB 他方の長さ記号。
 * @param triangles_list 対応順に登録した三角形の組の一覧。
 * @return 宣言した順に結果を並べた組。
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
 * @brief 角の和の関係（直角・平角・周角・分割和）を表す。
 */
export interface AngleSumRelation {
    /**
     * @brief 直角（right）・平角（pi）・周角（two_pi）・分割和（equal）の種別。
     */
    readonly kind : "right" | "pi" | "two_pi" | "equal";
    /**
     * @brief 左辺を構成する角の配列。
     */
    readonly terms : Angle[];
    /**
     * @brief kindがequalのときの右辺（全体の角）。
     */
    readonly total? : Angle;
}

/**
 * @brief 長さの和の関係（線分の分割和）を表す。
 */
export interface LengthSumRelation {
    /**
     * @brief 左辺を構成する部分長さ記号の配列。
     */
    readonly terms : LengthSymbol[];
    /**
     * @brief 右辺となる全体の長さ記号。
     */
    readonly total : LengthSymbol;
}

/**
 * @brief 線分の積による比例関係（leftNum / leftDen = rightNum / rightDen）を表す。
 */
export interface LengthRatioRelation {
    /**
     * @brief 左辺の分子を構成する長さ記号の配列。
     */
    readonly leftNum : LengthSymbol[];
    /**
     * @brief 左辺の分母を構成する長さ記号の配列。
     */
    readonly leftDen : LengthSymbol[];
    /**
     * @brief 右辺の分子を構成する長さ記号の配列。
     */
    readonly rightNum : LengthSymbol[];
    /**
     * @brief 右辺の分母を構成する長さ記号の配列。
     */
    readonly rightDen : LengthSymbol[];
}

/**
 * @brief 面積の和の関係（多角形の分割和・2倍関係）を表す。
 */
export interface AreaSumRelation {
    /**
     * @brief 左辺を構成する多角形の配列。
     */
    readonly terms : Polygon[];
    /**
     * @brief 右辺となる全体の多角形。
     */
    readonly total : Polygon;
}

/**
 * @brief 一つの作図に登録された幾何関係を表す。
 * @details 登録済みの所属・等長・等角・三角形の対応をEnv単位で保持する。座標の近さによる幾何判定や一般の推移閉包の計算は行わない。変更の記録はrelation_history.tsのコレクションがView.relationLogsへ追加する。
 * @details この作図の幾何関係。内部の変更記録も同じEnvへ書き込む。
 */
export class Relations {
    /**
     * @brief 二線と向きの一致・垂直の指定を登録する集合。
     */
    readonly perpendicularPairs: MyArray<[MySet<AbstractLine>, MySet<AbstractLine>]>;
    /**
     * @brief 半径が等しい円・円弧の組。
     */
    readonly equalCircleArcs: MyArray<MySet<CircleArc>>;
    /**
     * @brief 同じ関係に属する角の組。
     */
    readonly supplementaryAngles: MyArray<[MySet<Angle>, MySet<Angle>]>;
    /**
     * @brief 角の和の関係（平角・分割和）の配列。
     */
    readonly angleSums: MyArray<AngleSumRelation>;
    /**
     * @brief 直角として登録した角。
     */
    readonly rightAngles: MySet<Angle>;
    /**
     * @brief 二端点の組と長さ記号との対応。
     */
    readonly pointsToLengthSymbol: MyMap<string, LengthSymbol>;
    /**
     * @brief 中心点と円・円弧との対応。
     */
    readonly centerOfCircleArcs: MyMap<Point, MySet<CircleArc>>;
    /**
     * @brief 円・円弧上に属する点の組。
     */
    readonly pointOnCircleArcs: MyMap<Point, MySet<CircleArc>>;
    /**
     * @brief 線上に属する点の組。
     */
    readonly pointOnLines: MyMap<Point, MySet<AbstractLine>>;
    /**
     * @brief 二線と向きの組から角記号への対応。
     */
    readonly angleMap: MyMap<string, Angle>;
    /**
     * @brief 等長と登録した長さ記号の組。
     */
    readonly equalLengths: MyArray<MySet<LengthSymbol>>;
    /**
     * @brief 長さの和の関係（線分の分割和）の配列。
     */
    readonly lengthSums: MyArray<LengthSumRelation>;
    /**
     * @brief 4線分の比例関係（a : b = c : d）の配列。
     */
    readonly proportionalLengths: MyArray<LengthRatioRelation>;
    /**
     * @brief 等積と登録した多角形の組。
     */
    readonly equalAreas: MyArray<MySet<Polygon>>;
    /**
     * @brief 面積の和の関係（分割和・2倍関係）の配列。
     */
    readonly areaSums: MyArray<AreaSumRelation>;
    /**
     * @brief 対応頂点順に登録した合同な三角形。
     */
    readonly congruentTriangles: MyArray<MyArray<Triangle>>;
    /**
     * @brief 対応頂点順に登録した相似な三角形。
     */
    readonly similarTriangles: MyArray<MyArray<Triangle>>;

    /**
     * @brief 一つの作図に登録された幾何関係を初期化する。
     * @param env 状態と表示を所有する作図環境。
     */
    constructor(readonly env: Env) {
        this.perpendicularPairs = new MyArray<[MySet<AbstractLine>, MySet<AbstractLine>]>(env);
        this.equalCircleArcs = new MyArray<MySet<CircleArc>>(env);
        this.supplementaryAngles = new MyArray<[MySet<Angle>, MySet<Angle>]>(env);
        this.angleSums = new MyArray<AngleSumRelation>(env);
        this.rightAngles = new MySet<Angle>(env);
        this.pointsToLengthSymbol = new MyMap<string, LengthSymbol>(env);
        this.centerOfCircleArcs = new MyMap<Point, MySet<CircleArc>>(env);
        this.pointOnCircleArcs = new MyMap<Point, MySet<CircleArc>>(env);
        this.pointOnLines = new MyMap<Point, MySet<AbstractLine>>(env);
        this.angleMap = new MyMap<string, Angle>(env);
        this.equalLengths = new MyArray<MySet<LengthSymbol>>(env);
        this.lengthSums = new MyArray<LengthSumRelation>(env);
        this.proportionalLengths = new MyArray<LengthRatioRelation>(env);
        this.equalAreas = new MyArray<MySet<Polygon>>(env);
        this.areaSums = new MyArray<AreaSumRelation>(env);
        this.congruentTriangles = new MyArray<MyArray<Triangle>>(env);
        this.similarTriangles = new MyArray<MyArray<Triangle>>(env);
    }
}
