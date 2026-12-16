/**
 * 作図ごとの幾何関係を登録・検索する。関係の変更はrelation_history.tsの履歴対応コレクションへ記録する。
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
/** 関係の検索に必要な型判定。派生クラスへの実行時依存を起動側で接続する。 */
interface RelationTypes {
    /**
     * 対象が三角形かを判定する、起動時に接続する型判定。
     */
    isTriangle(obj: unknown): obj is Triangle;
    /**
     * 対象が角記号かを判定する、起動時に接続する型判定。
     */
    isAngle(obj: unknown): obj is Angle;
}
/**
 * 循環参照を避けるため起動時に接続する図形の型判定。
 */
let relationTypes: RelationTypes;
/**
 * 三角形・角の型判定関数を接続する。
 */
export function setRelationTypes(types: RelationTypes): void {
    relationTypes = types;
}

/**
 * 二角を補角の組として登録し、既存の等角集合と統合する。
 */
export function addSupplementaryAngles(env: Env, angle1 : Angle, angle2 : Angle) : void {
    if(env.relations.supplementaryAngles.some(x => x[0].has(angle1) && x[1].has(angle2) || x[0].has(angle2) && x[1].has(angle1)) ){
        return;
    }
    const pair = env.relations.supplementaryAngles.find(x => x[0].has(angle1) || x[0].has(angle2) || x[1].has(angle1) || x[1].has(angle2));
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
 * 対応表へキーの集合を必要時に作り、値の追加を関係履歴へ記録する。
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
 * 現在の作図の幾何関係と、その変更履歴を初期化する。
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
 * 点を円弧の中心として履歴付き対応表へ登録する。
 */
export function addCenterOfCircleArcs(env: Env, point : Point, circle : CircleArc){
    addMySetMap<Point,CircleArc>(env, point, circle, env.relations.centerOfCircleArcs);
    assert(env.relations.centerOfCircleArcs.get(point) != undefined);
}

/**
 * 点が円弧上にあることを履歴付き対応表へ登録する。
 */
export function addPointOnCircleArcs(env: Env, point : Point, circle : CircleArc){
    addMySetMap<Point,CircleArc>(env, point, circle, env.relations.pointOnCircleArcs);
    assert(env.relations.pointOnCircleArcs.get(point) != undefined);
}

/**
 * 点が直線上にあることを履歴付き対応表へ登録する。
 */
export function addPointOnLines(env: Env, point : Point, line : AbstractLine){
    addMySetMap<Point,AbstractLine>(env, point, line, env.relations.pointOnLines);
    // msg(`add-Point-On-Lines point${point.id} line:${line.id}`);
    assert(env.relations.pointOnLines.get(point) != undefined);
}

/**
 * 指定点が所属する登録済み直線を返す。未登録なら空配列。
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
 * 指定点が所属する登録済み円弧を返す。未登録なら空配列。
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
 * 平行なら同じ側、垂直なら反対側として二直線を登録する。
 * 別の組にある場合は両側を対応させて統合し、垂直関係の連鎖も維持する。
 * 同じ組で既知の関係と矛盾する入力は、集合を変更する前に拒否する。
 * MySet.addとMyArray.removeだけで変更し、元の集合を残すことでUndo・Redoの参照を保つ。
 */
function registerLineRelation(env: Env, line1: AbstractLine, line2: AbstractLine, perpendicular: boolean): void {
    const pairs = env.relations.perpendicularPairs;
    const first = pairs.find(pair => pair[0].has(line1) || pair[1].has(line1));
    const second = pairs.find(pair => pair[0].has(line2) || pair[1].has(line2));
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
 * 二直線を垂直として登録し、別の組に属していれば両側の平行集合を統合する。
 */
export function addPerpendicularPairs(env: Env, line1: AbstractLine, line2: AbstractLine): void {
    registerLineRelation(env, line1, line2, true);
}

/**
 * 二直線を平行として登録し、別の平行集合とその垂直側の集合を統合する。
 */
export function addParallelLines(env: Env, line1: AbstractLine, line2: AbstractLine): void {
    registerLineRelation(env, line1, line2, false);
}

/**
 * 指定直線の平行集合と対になる垂直な直線集合を返す。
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
 * 指定直線を含む平行集合を返す。
 */
export function getParallelLines(env: Env, line : AbstractLine) : MySet<AbstractLine> | undefined {
    return env.relations.perpendicularPairs.flat().find(x => x.has(line));
}

/**
 * 二直線が同じ平行集合へ登録されているかを返す。
 */
export function isParallel(env: Env, lineA : AbstractLine, lineB : AbstractLine) : boolean {
    const line_set = getParallelLines(env, lineA);
    return line_set != undefined && line_set.has(lineB);
}

/**
 * 二直線が垂直な集合の組へ登録されているかを返す。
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
 * 同じ円弧、または同じ半径の集合に登録された円弧かを判定する。
 */
export function areEqualCircleArcs(env: Env, circle1 : CircleArc, circle2 : CircleArc) : boolean {
    if(circle1 == circle2){
        return true;
    }

    const circle_set1 = env.relations.equalCircleArcs.find(x => x.has(circle1));
    const circle_set2 = env.relations.equalCircleArcs.find(x => x.has(circle2));

    return circle_set1 != undefined && circle_set1 == circle_set2;
}

/**
 * 二つの円弧を同じ半径の集合へ登録し、既存集合を統合する。
 */
export function addEqualCircleArcs(env: Env, circle1 : CircleArc, circle2 : CircleArc){
    const circle_set1 = env.relations.equalCircleArcs.find(x => x.has(circle1));
    const circle_set2 = env.relations.equalCircleArcs.find(x => x.has(circle2));

    if(circle_set1 != undefined){
        if(circle_set2 != undefined){
            if(circle_set1 != circle_set2){

                Mylist(circle_set2).forEach(x => circle_set1.add(x));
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
 * 二点が共通に所属する登録済み直線を探す。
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
 * 指定直線への所属が登録された点の集合を返す。
 */
export function getPointsFromLine(env: Env, line : AbstractLine) : Set<Point>{
    const points = Array.from(env.relations.pointOnLines.entries()).filter(x => x[1].has(line)).map(x => x[0]);
    return new Set<Point>(points);
}

/**
 * 二直線の登録済み共通点が一つなら返す。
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
 * 三角形の頂点対応を保って合同または相似のグループへ登録する。
 */
export function addCongruentSimilarTriangles(env: Env, is_congruent : boolean, triangle1 : Triangle, triangle2 : Triangle){
    if(!(relationTypes.isTriangle(triangle1) &&  relationTypes.isTriangle(triangle2))){
        msg("old Congruent Triangles")
        return;
    }

    const triangles_list = is_congruent ? env.relations.congruentTriangles : env.relations.similarTriangles;

    for(const triangles of triangles_list){
        let equal_triangle1 = triangles.find(x => x.isEqual(triangle1));
        let equal_triangle2 = triangles.find(x => x.isEqual(triangle2));

        let indexes1 : number[] | undefined;
        let indexes2 : number[] | undefined;
        if(equal_triangle1 != undefined){
            indexes1 = triangle1.points.map(p => equal_triangle1.points.indexOf(p)) ;
        }

        if(equal_triangle2 != undefined){
            indexes2 = triangle2.points.map(p => equal_triangle2.points.indexOf(p)) ;
        }

        if(indexes1 != undefined){
            if(indexes2 != undefined){
                if(range(3).every(i => indexes1[i] == indexes2[i])){
                    return;
                }
                else{
                    throw new MyError();
                }
            }
            else{
                if(range(3).every(i => indexes1[i] == i)){
                    triangles.push(triangle2);
                    return;
                }
                else{
                    throw new MyError();
                }
            }
        }
        else if(indexes2 != undefined){
            if(range(3).every(i => indexes2[i] == i)){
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
 * 二つの三角形を合同のグループへ登録する。
 */
export function addCongruentTriangles(env: Env, triangle1 : Triangle, triangle2 : Triangle){
    return addCongruentSimilarTriangles(env, true, triangle1, triangle2);
}

/**
 * 二つの三角形を相似のグループへ登録する。
 */
export function addSimilarTriangles(env: Env, triangle1 : Triangle, triangle2 : Triangle){
    return addCongruentSimilarTriangles(env, false, triangle1, triangle2);
}

/**
 * 二組の端点に対応する寸法記号が同じ等長集合にあるかを調べる。
 */
export function findEqualLengthsByPointsPair(env: Env, As : [Point, Point], Bs : [Point, Point]) : [LengthSymbol, LengthSymbol] | undefined {
    for(const length_symbol_set of env.relations.equalLengths){
        const length_symbols = Array.from(length_symbol_set);

        const length_symbolA = length_symbols.find(x => areSetsEqual<Point>([x.pointA, x.pointB], [As[0], As[1]]));
        if(length_symbolA != undefined){

            const length_symbolB = length_symbols.find(x => areSetsEqual<Point>([x.pointA, x.pointB], [Bs[0], Bs[1]]));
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
 * 頂点集合が一致する登録済みの平行四辺形判定を探す。
 */
export function getParallelogramClassifier(env: Env, points : Point[]) : ParallelogramClassifier | undefined {
    return Mylist(env.relations.parallelogramClassifiers).find(x => areSetsEqual(x.quadrilateral().points, points) );
}

/**
 * 同一直線上で端点を共有する二寸法から、対応する平行四辺形を探す。
 */
export function getParallelogramsByDiagonalLengthSymbols(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : Quadrilateral[]{
    if(lengthSymbolA.line == undefined || lengthSymbolA.line != lengthSymbolB.line){
        msg(TT("length symbols are not on the same line."));
        return [];
    }

    const connection_point = lengthSymbolA.points().find(x => lengthSymbolB.points().includes(x));
    if(connection_point == undefined){
        msg(TT("no connection point of two length symbols"));
        return [];
    }

    const pointA = lengthSymbolA.points().find(x => x != connection_point);
    const pointB = lengthSymbolB.points().find(x => x != connection_point);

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
 * 頂点集合に一致する平行四辺形判定が登録済みかを返す。
 */
export function isParallelogramPoints(env: Env, points : Point[]) : boolean {
    return getParallelogramClassifier(env, points) != undefined;
}

/**
 * 指定角を内角として含む三角形を候補列から返す。
 */
export function getTrianglesByAngle(angle : Angle, triangles : MyArray<Triangle>) : Triangle[] {
    const triangles_with_inner_angle : Triangle[] = [];

    LA : for(const triangle of triangles){
        const angle_points : Point[] = [ angle.intersection ];

        for(const line of [angle.lineA, angle.lineB]){
            const points = triangle.points.filter(point => line.includesPoint(point));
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
 * 指定寸法の端点を一辺として持つ三角形を候補列から返す。
 */
export function getTrianglesByLengthSymbol(length_symbol : LengthSymbol, triangles : MyArray<Triangle>) : Triangle[] {
    const triangles_with_length_symbol : Triangle[] = [];

    const Length_symbol_points = [ length_symbol.pointA, length_symbol.pointB ];

    for(const triangle of triangles){
        const points = triangle.points.filter(point => Length_symbol_points.includes(point) );
        if(points.length == 2){
            triangles_with_length_symbol.push(triangle);
        }
    }

    return triangles_with_length_symbol;
}

// Helpers for the relation collections and their change history.
/**
 * 履歴対応集合・配列の内容を通常の配列で返す。未定義なら空配列。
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
 * 二つの履歴対応集合の共通要素を返す。未定義なら空配列。
 */
export function MyIntersection<T>(set1 : MySet<T> | undefined, set2 : MySet<T> | undefined) : T[] {
    if(set1 == undefined || set2 == undefined){
        return [];
    }

    return Array.from(set1.values()).filter(x => set2.has(x));
}

/**
 * 図形をビューへ追加してから、その幾何関係を登録する。
 */
export function addShapeSetRelations(view : View, shape : MathEntity){
    view.addShape(shape);
    shape.setRelations();
}

/**
 * 同じ寸法記号か、同じ等長集合へ登録済みかを返す。
 */
export function isEqualLength(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : boolean {
    if(lengthSymbolA == lengthSymbolB){
        return true;
    }

    return env.relations.equalLengths.find(x => x.has(lengthSymbolA) && x.has(lengthSymbolB)) != undefined;
}

// Angle registration and lookup using line directions and point ordering.
/**
 * 二直線・向き・交点のIDを連結し、角の登録キーを返す。
 */
export function angleKey(lineA : AbstractLine, directionA : number, lineB : AbstractLine, directionB : number, intersection : Point) : string {
    return `${lineA.id}:${directionA}:${lineB.id}:${directionB}:${intersection.id}`;
}

/**
 * 頂点・両辺の所属と向きが指定した三点の角に一致するかを判定する。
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
 * 三点に一致する角を候補列から探す。複数の一致は前提違反とする。
 */
export function findAngleBy3points(angles : Angle[], points : Point[]) : Angle | undefined {
    const matched_angles = angles.filter(x => angleMatches3points(x, points));
    if(matched_angles.length == 0){
        return undefined;
    }
    assert(matched_angles.length == 1);
    return matched_angles[0];
}

/**
 * 二組の三点に対応する角が、等角または直角の集合にあるかを調べる。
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
 * 頂点を時計回りにそろえ、多角形の各内角を登録済みの角から探す。
 */
export function findAnglesInPolygon(env: Env, points_arg: Point[]) : Angle[] {
    const all_angles = Array.from(env.relations.angleMap.values());
    const points = toClockwisePoints(points_arg);
    const angles : Angle[] = [];

    for(const idx of range(points.length)){
        const pts = [0, 1, 2].map(i => points[(idx + i) % points.length]);
        const angle = findAngleBy3points(all_angles, pts)!;
        assert(angle != undefined);

        angles.push(angle);
    }

    return angles;
}

/**
 * 三点の向きを整え、直線と方向の組から登録済みの角を探す。
 */
export function findAngle(env: Env, angle_points_arg : Point[]) : Angle | undefined {
    let angle_points =angle_points_arg.slice();
    if(! isClockwise(angle_points)){
        angle_points = [2, 1, 0].map(i => angle_points_arg[i]);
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
 * 二角を同じ等角集合へ登録し、既存の補角の組と統合する。
 */
export function addEqualAngles(env: Env, angle1 : Angle, angle2 : Angle){
    const angle_sets = env.relations.supplementaryAngles.flat().filter(x => x.has(angle1) || x.has(angle2));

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
 * 両角が直角、または同じ等角集合へ登録されているかを返す。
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
 * 角に対応する頂点位置を照合し、同一グループ内の三角形の組を探す。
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
 * 二つの角を構成する四方向のベクトルを返す。
 */
export function getAngleUnitVectors(angleA : Angle, angleB : Angle) : [Vec2, Vec2, Vec2, Vec2]{
    const e_AA = angleA.lineA.e.mul(angleA.directionA);
    const e_AB = angleA.lineB.e.mul(angleA.directionB);
    const e_BA = angleB.lineA.e.mul(angleB.directionA);
    const e_BB = angleB.lineB.e.mul(angleB.directionB);

    return [ e_AA, e_AB, e_BA, e_BB ];
}

/**
 * 式の変数名を図形名へ解決し、すべて角なら等角を登録して対象を返す。
 * ExprTransformがこの参照を保持することで、名前変更後も同じ等角を保存・復元できる。
 */
export function setEqualShapes(env: Env, refvars : RefVar[]): Angle[] {
    const map = new Map<string, Shape>();
    env.view!.allRealShapes().filter(x => x.name != "").forEach(x => map.set(x.name, x));
    const ref_shapes = refvars.map(x => map.get(x.name)).filter(x => x != undefined);
    if(ref_shapes.every(x => relationTypes.isAngle(x))){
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
 * 二つの寸法記号を同じ等長集合へ登録し、既存集合を統合する。
 */
export function addEqualLengths(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol){
    let set = env.relations.equalLengths.find(x => x.has(lengthSymbolA) || x.has(lengthSymbolB));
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
 * 二つの寸法が共有する端点と、それぞれの反対側の端点を返す。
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
 * 二組の端点の所属直線を取得し、登録済みの平行な組なら返す。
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
 * 寸法に対応する辺の位置を照合し、同一グループ内の三角形の組を探す。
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


/** この作図の幾何関係。内部の変更記録も同じEnvへ書き込む。 */
export class Relations {
    /**
     * 平行な直線集合を、互いに垂直な組として保持する。
     */
    readonly perpendicularPairs: MyArray<[MySet<AbstractLine>, MySet<AbstractLine>]>;
    /**
     * 同じ半径として登録された円・円弧の集合群。
     */
    readonly equalCircleArcs: MyArray<MySet<CircleArc>>;
    /**
     * 等角の集合を、互いに補角となる組として保持する。
     */
    readonly supplementaryAngles: MyArray<[MySet<Angle>, MySet<Angle>]>;
    /**
     * 直角として登録された角の集合。
     */
    readonly rightAngles: MySet<Angle>;
    /**
     * 順序に依存しない端点の組から寸法記号への対応。
     */
    readonly pointsToLengthSymbol: MyMap<string, LengthSymbol>;
    /**
     * 中心点からその点を中心とする円弧への対応。
     */
    readonly centerOfCircleArcs: MyMap<Point, MySet<CircleArc>>;
    /**
     * 点からその点が所属する円弧への対応。
     */
    readonly pointOnCircleArcs: MyMap<Point, MySet<CircleArc>>;
    /**
     * 点からその点が所属する直線への対応。
     */
    readonly pointOnLines: MyMap<Point, MySet<AbstractLine>>;
    /**
     * 直線と向きの組から角記号への対応。
     */
    readonly angleMap: MyMap<string, Angle>;
    /**
     * 平行四辺形としての判定が登録された命題。
     */
    readonly parallelogramClassifiers: MySet<ParallelogramClassifier>;
    /**
     * 同じ長さとして登録された寸法記号の集合群。
     */
    readonly equalLengths: MyArray<MySet<LengthSymbol>>;
    /**
     * 対応する頂点順を持つ合同三角形のグループ。
     */
    readonly congruentTriangles: MyArray<MyArray<Triangle>>;
    /**
     * 対応する頂点順を持つ相似三角形のグループ。
     */
    readonly similarTriangles: MyArray<MyArray<Triangle>>;
    /**
     * 二等辺三角形。
     */
    readonly isoscelesTriangle: MyArray<Triangle>;
    /**
     * 作図内で登録された主張の一覧。
     */
    readonly propositions: MyArray<Proposition>;

    /**
     * Relationsの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** この対象が所属する作図環境。 */ readonly env: Env) {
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
