/**
 * @file plane/ts/theorem/theorem_matching.ts
 * @brief 同一座標系へ変換済みの定理側図形(GA)と作図側図形(GB)をバックトラックで1:1対応付けする。
 */
import type { Vec2 } from "@i18n";

/**
 * @brief マッチング対象の点を表す。
 */
export interface MatchPoint {
    /**
     * @brief 点を識別するID。
     */
    readonly id: string;
    /**
     * @brief 共通座標系での点の位置。
     */
    readonly position: Vec2;
}

/**
 * @brief マッチング対象の直線を表す。
 */
export interface MatchLine {
    /**
     * @brief 直線を識別するID。
     */
    readonly id: string;
    /**
     * @brief 共通座標系での直線の単位方向ベクトル。
     */
    readonly e: Vec2;
    /**
     * @brief この直線上に属する点のID一覧。
     */
    readonly pointIds: string[];
}

/**
 * @brief マッチング対象の角度を表す。
 */
export interface MatchAngle {
    /**
     * @brief 2直線の交点のID。
     */
    readonly intersectionId: string;
    /**
     * @brief 一方の直線のID。
     */
    readonly lineAId: string;
    /**
     * @brief 直線Aの向き（1または-1）。
     */
    readonly directionA: number;
    /**
     * @brief 共通座標系での半直線Aの方向ベクトル。
     */
    readonly eA: Vec2;
    /**
     * @brief 他方の直線のID。
     */
    readonly lineBId: string;
    /**
     * @brief 直線Bの向き（1または-1）。
     */
    readonly directionB: number;
    /**
     * @brief 共通座標系での半直線Bの方向ベクトル。
     */
    readonly eB: Vec2;
}

/**
 * @brief マッチング対象の寸法記号を表す。
 */
export interface MatchLengthSymbol {
    /**
     * @brief 一方の端点のID。
     */
    readonly pointAId: string;
    /**
     * @brief 他方の端点のID。
     */
    readonly pointBId: string;
}

/**
 * @brief マッチング対象の円・円弧を表す。
 */
export interface MatchCircle {
    /**
     * @brief 円・円弧を識別するID。
     */
    readonly id: string;
    /**
     * @brief 中心点のID。
     */
    readonly centerId: string;
    /**
     * @brief 円周上に属する点のID一覧（中心点は除く）。
     */
    readonly pointIds: string[];
}

/**
 * @brief マッチング対象の多角形を表す。
 */
export interface MatchPolygon {
    /**
     * @brief 多角形を識別するID。
     */
    readonly id: string;
    /**
     * @brief 頂点IDの周回順一覧。
     */
    readonly vertexIds: string[];
}

/**
 * @brief 点・直線・円・多角形の結合関係を持つ図形グラフを表す。
 */
export interface MatchGraph {
    /**
     * @brief グラフに含まれる点の一覧。
     */
    readonly points: MatchPoint[];
    /**
     * @brief グラフに含まれる直線の一覧。
     */
    readonly lines: MatchLine[];
    /**
     * @brief グラフに含まれる円・円弧の一覧（省略時は空配列扱い）。
     */
    readonly circles?: MatchCircle[];
    /**
     * @brief グラフに含まれる多角形の一覧（省略時は空配列扱い）。
     */
    readonly polygons?: MatchPolygon[];
}

/**
 * @brief 定理の図形対応付けアルゴリズムへの入力を表す。
 */
export interface TheoremMatchInput {
    /**
     * @brief 事前に座標変換済みの定理側図形グラフ(GA)。
     */
    readonly graphA: MatchGraph;
    /**
     * @brief 作図側図形グラフ(GB)。
     */
    readonly graphB: MatchGraph;
    /**
     * @brief ユーザーが事前に対応付けた角度のペア。
     */
    readonly anglePairs: [MatchAngle, MatchAngle][];
    /**
     * @brief ユーザーが事前に対応付けた寸法記号のペア。
     */
    readonly lengthSymbolPairs: [MatchLengthSymbol, MatchLengthSymbol][];
    /**
     * @brief ユーザーが事前または追加で対応付けた点のIDペア。
     */
    readonly pointPairs: [string, string][];
    /**
     * @brief ユーザーが事前または追加で対応付けた直線のIDペア。
     */
    readonly linePairs?: [string, string][];
    /**
     * @brief ユーザーが事前または追加で対応付けた円・円弧のIDペア。
     */
    readonly circlePairs?: [string, string][];
    /**
     * @brief 2連結成分が同一頂点集合へ異なる頂点順で写る自己対称写像（例：△ABC≡△ACB）を許容する場合はtrue。
     */
    readonly allowSelfSymmetry?: boolean;
    /**
     * @brief 探索で保持する解の上限数。
     */
    readonly maxSolutions?: number;
}

/**
 * @brief 1つの完全な点・直線・円の1:1対応解を表す。
 */
export interface TheoremMatchSolution {
    /**
     * @brief GAの点IDからGBの点IDへの対応。
     */
    readonly pointMap: Map<string, string>;
    /**
     * @brief GAの直線IDからGBの直線IDへの対応。
     */
    readonly lineMap: Map<string, string>;
    /**
     * @brief GAの円・円弧IDからGBの円・円弧IDへの対応。
     */
    readonly circleMap?: Map<string, string>;
}

/**
 * @brief 定理の図形対応付けの探索結果を表す。
 */
export interface TheoremMatchResult {
    /**
     * @brief 探索結果の状態（unique: 1意に確定、multiple: 複数解あり、none: 失敗）。
     */
    readonly status: "unique" | "multiple" | "none";
    /**
     * @brief 見つかった解の配列。
     */
    readonly solutions: TheoremMatchSolution[];
    /**
     * @brief すべての解で共通している点のIDペア。
     */
    readonly commonPointPairs: [string, string][];
    /**
     * @brief すべての解で共通している直線のIDペア。
     */
    readonly commonLinePairs: [string, string][];
    /**
     * @brief すべての解で共通している円・円弧のIDペア。
     */
    readonly commonCirclePairs?: [string, string][];
}

/**
 * @brief 探索用に高速参照できる結合グラフの索引を表す。
 */
interface IndexedGraph {
    /**
     * @brief 点IDから点データへの対応。
     */
    readonly pointById: Map<string, MatchPoint>;
    /**
     * @brief 直線IDから直線データへの対応。
     */
    readonly lineById: Map<string, MatchLine>;
    /**
     * @brief 直線IDからその直線上の点一覧への対応。
     */
    readonly pointsOnLine: Map<string, MatchPoint[]>;
    /**
     * @brief 点IDからその点を通る直線一覧への対応。
     */
    readonly linesOnPoint: Map<string, MatchLine[]>;
    /**
     * @brief 円IDから円データへの対応。
     */
    readonly circleById: Map<string, MatchCircle>;
    /**
     * @brief 円IDからその円周上の点ID集合への対応。
     */
    readonly circlePointSet: Map<string, Set<string>>;
    /**
     * @brief 点IDからその点が中心または円周上に属する円一覧への対応。
     */
    readonly circlesOnPoint: Map<string, MatchCircle[]>;
    /**
     * @brief 多角形の頂点集合キー一覧（高速照合用）。
     */
    readonly polygonKeySet: Set<string>;
}

/**
 * @brief バックトラック探索中の部分対応状態を表す。
 */
interface MatchState {
    /**
     * @brief GAの点IDからGBの点IDへの対応。
     */
    pointMap: Map<string, string>;
    /**
     * @brief GBの点IDからGAの点IDへの逆対応。
     */
    reversePointMap: Map<string, string>;
    /**
     * @brief GAの直線IDからGBの直線IDへの対応。
     */
    lineMap: Map<string, string>;
    /**
     * @brief GBの直線IDからGAの直線IDへの逆対応。
     */
    reverseLineMap: Map<string, string>;
    /**
     * @brief GAの円IDからGBの円IDへの対応。
     */
    circleMap: Map<string, string>;
    /**
     * @brief GBの円IDからGAの円IDへの逆対応。
     */
    reverseCircleMap: Map<string, string>;
    /**
     * @brief 対応済み直線におけるGAの方向ベクトルに対するGB側の向き符号（1または-1）。
     */
    lineDirSign: Map<string, 1 | -1>;
    /**
     * @brief 連結成分ごとの平面向き符号（1: 正順、-1: 鏡像反転）。
     */
    compOrientation: Map<number, 1 | -1>;
}

/**
 * @brief 幾何計算で0とみなす微小しきい値。
 */
const EPSILON = 1e-6;

/**
 * @brief 図形グラフから結合関係の索引を構築する。
 * @param graph 元の図形グラフ。
 * @return 点・直線・円・多角形の双方向索引。
 */
function buildIndexedGraph(graph: MatchGraph): IndexedGraph {
    const pointById = new Map<string, MatchPoint>();
    const linesOnPoint = new Map<string, MatchLine[]>();
    const circlesOnPoint = new Map<string, MatchCircle[]>();
    for (const p of graph.points) {
        pointById.set(p.id, p);
        linesOnPoint.set(p.id, []);
        circlesOnPoint.set(p.id, []);
    }

    const lineById = new Map<string, MatchLine>();
    const pointsOnLine = new Map<string, MatchPoint[]>();
    for (const l of graph.lines) {
        lineById.set(l.id, l);
        const pts: MatchPoint[] = [];
        for (const pid of l.pointIds) {
            const pt = pointById.get(pid);
            if (pt !== undefined) {
                pts.push(pt);
                linesOnPoint.get(pid)!.push(l);
            }
        }
        pointsOnLine.set(l.id, pts);
    }

    const circleById = new Map<string, MatchCircle>();
    const circlePointSet = new Map<string, Set<string>>();
    for (const c of graph.circles ?? []) {
        circleById.set(c.id, c);
        const pset = new Set<string>(c.pointIds);
        circlePointSet.set(c.id, pset);
        if (circlesOnPoint.has(c.centerId)) {
            circlesOnPoint.get(c.centerId)!.push(c);
        }
        for (const pid of c.pointIds) {
            if (pid !== c.centerId && circlesOnPoint.has(pid)) {
                circlesOnPoint.get(pid)!.push(c);
            }
        }
    }

    const polygonKeySet = new Set<string>();
    for (const poly of graph.polygons ?? []) {
        if (poly.vertexIds.length >= 3) {
            polygonKeySet.add(poly.vertexIds.slice().sort().join(","));
        }
    }

    return {
        pointById,
        lineById,
        pointsOnLine,
        linesOnPoint,
        circleById,
        circlePointSet,
        circlesOnPoint,
        polygonKeySet,
    };
}

/**
 * @brief 2直線が共有する交点IDを返す。
 * @param graph 索引付き図形グラフ。
 * @param lineId1 一方の直線ID。
 * @param lineId2 他方の直線ID。
 * @return 交点ID。交点がなければundefined。
 */
function findCommonPointId(graph: IndexedGraph, lineId1: string, lineId2: string): string | undefined {
    const pts1 = graph.pointsOnLine.get(lineId1) ?? [];
    const pts2 = graph.pointsOnLine.get(lineId2) ?? [];
    for (const p1 of pts1) {
        for (const p2 of pts2) {
            if (p1.id === p2.id) {
                return p1.id;
            }
        }
    }
    return undefined;
}

/**
 * @brief 2点をともに含む直線IDを返す。
 * @param graph 索引付き図形グラフ。
 * @param pointId1 一方の点ID。
 * @param pointId2 他方の点ID。
 * @return 2点を結ぶ直線ID。存在しなければundefined。
 */
function findCommonLineId(graph: IndexedGraph, pointId1: string, pointId2: string): string | undefined {
    const ls1 = graph.linesOnPoint.get(pointId1) ?? [];
    const ls2 = graph.linesOnPoint.get(pointId2) ?? [];
    for (const l1 of ls1) {
        for (const l2 of ls2) {
            if (l1.id === l2.id) {
                return l1.id;
            }
        }
    }
    return undefined;
}

/**
 * @brief 探索状態を複製する。
 * @param state コピー元の探索状態。
 * @return 複製された探索状態。
 */
function cloneState(state: MatchState): MatchState {
    return {
        pointMap: new Map(state.pointMap),
        reversePointMap: new Map(state.reversePointMap),
        lineMap: new Map(state.lineMap),
        reverseLineMap: new Map(state.reverseLineMap),
        circleMap: new Map(state.circleMap),
        reverseCircleMap: new Map(state.reverseCircleMap),
        lineDirSign: new Map(state.lineDirSign),
        compOrientation: new Map(state.compOrientation),
    };
}

/**
 * @brief GA図形グラフの連結成分番号（点・直線・円IDごと）を計算する。
 * @param graphA GA側の索引付き図形グラフ。
 * @param rawGraphA GA側の元図形グラフ。
 * @return 点・直線・円ごとの連結成分IDと総成分数。
 */
function computeGraphComponents(
    graphA: IndexedGraph,
    rawGraphA: MatchGraph
): {
    readonly pointComponent: Map<string, number>;
    readonly lineComponent: Map<string, number>;
    readonly circleComponent: Map<string, number>;
    readonly componentCount: number;
} {
    const pointComponent = new Map<string, number>();
    const lineComponent = new Map<string, number>();
    const circleComponent = new Map<string, number>();
    let nextComp = 0;

    for (const startP of rawGraphA.points) {
        if (pointComponent.has(startP.id)) {
            continue;
        }
        const compId = nextComp++;
        const queueP: string[] = [startP.id];
        pointComponent.set(startP.id, compId);
        while (queueP.length > 0) {
            const pid = queueP.shift()!;
            for (const ln of graphA.linesOnPoint.get(pid) ?? []) {
                if (!lineComponent.has(ln.id)) {
                    lineComponent.set(ln.id, compId);
                    for (const pt of graphA.pointsOnLine.get(ln.id) ?? []) {
                        if (!pointComponent.has(pt.id)) {
                            pointComponent.set(pt.id, compId);
                            queueP.push(pt.id);
                        }
                    }
                }
            }
            for (const c of graphA.circlesOnPoint.get(pid) ?? []) {
                if (!circleComponent.has(c.id)) {
                    circleComponent.set(c.id, compId);
                    if (graphA.pointById.has(c.centerId) && !pointComponent.has(c.centerId)) {
                        pointComponent.set(c.centerId, compId);
                        queueP.push(c.centerId);
                    }
                    for (const cpid of c.pointIds) {
                        if (graphA.pointById.has(cpid) && !pointComponent.has(cpid)) {
                            pointComponent.set(cpid, compId);
                            queueP.push(cpid);
                        }
                    }
                }
            }
        }
    }

    for (const startL of rawGraphA.lines) {
        if (!lineComponent.has(startL.id)) {
            lineComponent.set(startL.id, nextComp++);
        }
    }

    for (const startC of rawGraphA.circles ?? []) {
        if (!circleComponent.has(startC.id)) {
            circleComponent.set(startC.id, nextComp++);
        }
    }

    return { pointComponent, lineComponent, circleComponent, componentCount: nextComp };
}

/**
 * @brief 同一連結成分内の1:1制約を検査しながら円の対応を追加する。
 * @param state 更新対象の探索状態。
 * @param cAId GA側の円ID。
 * @param cBId GB側の円ID。
 * @param compId GA側円の連結成分ID。
 * @return 矛盾なく追加または既存と一致すればtrue、矛盾すればfalse。
 */
function assignCircle(state: MatchState, cAId: string, cBId: string, compId: number): boolean {
    const existingB = state.circleMap.get(cAId);
    if (existingB !== undefined) {
        return existingB === cBId;
    }
    const revKey = `${compId}:${cBId}`;
    const existingA = state.reverseCircleMap.get(revKey);
    if (existingA !== undefined) {
        return existingA === cAId;
    }
    state.circleMap.set(cAId, cBId);
    state.reverseCircleMap.set(revKey, cAId);
    return true;
}

/**
 * @brief 同一連結成分内の1:1制約を検査しながら点の対応を追加する。
 * @param state 更新対象の探索状態。
 * @param pAId GA側の点ID。
 * @param pBId GB側の点ID。
 * @param compId GA側点の連結成分ID。
 * @return 矛盾なく追加または既存と一致すればtrue、矛盾すればfalse。
 */
function assignPoint(state: MatchState, pAId: string, pBId: string, compId: number): boolean {
    const existingB = state.pointMap.get(pAId);
    if (existingB !== undefined) {
        return existingB === pBId;
    }
    const revKey = `${compId}:${pBId}`;
    const existingA = state.reversePointMap.get(revKey);
    if (existingA !== undefined) {
        return existingA === pAId;
    }
    state.pointMap.set(pAId, pBId);
    state.reversePointMap.set(revKey, pAId);
    return true;
}

/**
 * @brief 同一連結成分内の1:1制約と向き符号を検査しながら直線の対応を追加する。
 * @param state 更新対象の探索状態。
 * @param lAId GA側の直線ID。
 * @param lBId GB側の直線ID。
 * @param compId GA側直線の連結成分ID。
 * @param dirSign 既知の向き符号（1または-1）。未確定ならundefined。
 * @return 矛盾なく追加または既存と一致すればtrue、矛盾すればfalse。
 */
function assignLine(state: MatchState, lAId: string, lBId: string, compId: number, dirSign?: 1 | -1): boolean {
    const existingB = state.lineMap.get(lAId);
    if (existingB !== undefined) {
        if (existingB !== lBId) {
            return false;
        }
    }
    else {
        const revKey = `${compId}:${lBId}`;
        const existingA = state.reverseLineMap.get(revKey);
        if (existingA !== undefined) {
            return false;
        }
        state.lineMap.set(lAId, lBId);
        state.reverseLineMap.set(revKey, lAId);
    }

    if (dirSign !== undefined) {
        const existingSign = state.lineDirSign.get(lAId);
        if (existingSign !== undefined && existingSign !== dirSign) {
            return false;
        }
        state.lineDirSign.set(lAId, dirSign);
    }
    return true;
}

/**
 * @brief 直線上の点群を直線方向ベクトルへの射影値で昇順に並べる。
 * @param points 並べ替える点の配列。
 * @param line 基準となる直線。
 * @return 直線方向に沿って昇順に並んだ点の配列。
 */
function sortPointsAlongLine(points: MatchPoint[], line: MatchLine): MatchPoint[] {
    return points.slice().sort(
        /**
         * @brief 2点の直線方向射影値を比較する。
         * @param a 一方の点。
         * @param b 他方の点。
         * @return 射影値の差。
         */
        (a, b) => a.position.dot(line.e) - b.position.dot(line.e));
}

/**
 * @brief 対応済み直線上にある対応済み点群の順序が、GA側とGB側で一致しているか検査する。
 * @param state 現在の探索状態。
 * @param lA GA側の直線。
 * @param lB GB側の直線。
 * @param graphA GA側の索引付き図形グラフ。
 * @param graphB GB側の索引付き図形グラフ。
 * @return 順序と既知の向き符号に矛盾がなければtrue。
 */
function checkCollinearOrder(
    state: MatchState,
    lA: MatchLine,
    lB: MatchLine,
    graphA: IndexedGraph,
    graphB: IndexedGraph
): boolean {
    const ptsA = graphA.pointsOnLine.get(lA.id) ?? [];
    const matchedA: MatchPoint[] = [];
    for (const pA of ptsA) {
        if (state.pointMap.has(pA.id)) {
            matchedA.push(pA);
        }
    }
    if (matchedA.length < 2) {
        return true;
    }

    const sortedA = sortPointsAlongLine(matchedA, lA);
    let sign: 1 | -1 | undefined = state.lineDirSign.get(lA.id);

    for (let i = 0; i + 1 < sortedA.length; i++) {
        const pA1 = sortedA[i];
        const pA2 = sortedA[i + 1];
        const dA = pA2.position.dot(lA.e) - pA1.position.dot(lA.e);
        if (Math.abs(dA) <= EPSILON) {
            continue;
        }
        const pB1 = graphB.pointById.get(state.pointMap.get(pA1.id)!)!;
        const pB2 = graphB.pointById.get(state.pointMap.get(pA2.id)!)!;
        const dB = pB2.position.dot(lB.e) - pB1.position.dot(lB.e);
        if (Math.abs(dB) <= EPSILON) {
            return false;
        }
        const pairSign: 1 | -1 = dB > 0 ? 1 : -1;
        if (sign === undefined) {
            sign = pairSign;
        }
        else if (sign !== pairSign) {
            return false;
        }
    }

    if (sign !== undefined) {
        state.lineDirSign.set(lA.id, sign);
    }
    return true;
}

/**
 * @brief ベクトルの角度を[0, π)の範囲で返す。
 * @param v 方向ベクトル。
 * @return [0, π)の範囲の角度（ラジアン）。
 */
function lineAngleModPi(v: Vec2): number {
    let angle = Math.atan2(v.y, v.x) % Math.PI;
    if (angle < 0) {
        angle += Math.PI;
    }
    return angle;
}

/**
 * @brief 対応済みの点を通る対応済み直線の巡回順（mod π）がGA側とGB側で一致（正順または鏡像反転）し、連結成分内で向きが一貫しているか検査する。
 * @param state 現在の探索状態。
 * @param linesThroughPA GA側で点pAを通る直線の配列。
 * @param graphB GB側の索引付き図形グラフ。
 * @param compId 点pAの連結成分ID。
 * @return 巡回順および連結成分内の向きに矛盾がなければtrue。
 */
function checkCyclicLineOrder(
    state: MatchState,
    linesThroughPA: MatchLine[],
    graphB: IndexedGraph,
    compId: number
): boolean {
    const matchedA: MatchLine[] = [];
    for (const lA of linesThroughPA) {
        if (state.lineMap.has(lA.id)) {
            matchedA.push(lA);
        }
    }
    if (matchedA.length < 3) {
        return true;
    }

    const orderA = matchedA.slice().sort(
        /**
         * @brief GA側の直線角度(mod π)を比較する。
         * @param a 一方の直線。
         * @param b 他方の直線。
         * @return 角度の差。
         */
        (a, b) => lineAngleModPi(a.e) - lineAngleModPi(b.e));

    const orderB = matchedA.slice().sort(
        /**
         * @brief GB側の対応直線の角度(mod π)を比較する。
         * @param a 一方の直線。
         * @param b 他方の直線。
         * @return 角度の差。
         */
        (a, b) => {
            const lB1 = graphB.lineById.get(state.lineMap.get(a.id)!)!;
            const lB2 = graphB.lineById.get(state.lineMap.get(b.id)!)!;
            return lineAngleModPi(lB1.e) - lineAngleModPi(lB2.e);
        });

    const n = orderA.length;
    const first = orderA[0];
    const shift = orderB.indexOf(first);
    if (shift < 0) {
        return false;
    }

    let forwardOk = true;
    for (let i = 0; i < n; i++) {
        if (orderA[i] !== orderB[(shift + i) % n]) {
            forwardOk = false;
            break;
        }
    }

    let reverseOk = true;
    for (let i = 0; i < n; i++) {
        if (orderA[i] !== orderB[(shift - i + n) % n]) {
            reverseOk = false;
            break;
        }
    }

    if (!forwardOk && !reverseOk) {
        return false;
    }

    const dir: 1 | -1 = forwardOk ? 1 : -1;
    const existingDir = state.compOrientation.get(compId);
    if (existingDir !== undefined && existingDir !== dir) {
        return false;
    }
    if (existingDir === undefined) {
        state.compOrientation.set(compId, dir);
    }
    return true;
}

/**
 * @brief 同一座標系にあるGAとGBの点・直線をバックトラック探索で1:1対応付けする。
 * @param input 探索対象のGA/GB図形グラフと事前対応。
 * @return 1意解・複数解・失敗の探索結果。
 */
export function matchTheoremShapes(input: TheoremMatchInput): TheoremMatchResult {
    const maxSolutions = input.maxSolutions ?? 64;
    const circlesA = input.graphA.circles ?? [];
    const circlesB = input.graphB.circles ?? [];
    const polygonsA = input.graphA.polygons ?? [];
    const graphA = buildIndexedGraph(input.graphA);
    const graphB = buildIndexedGraph(input.graphB);
    const { pointComponent, lineComponent, circleComponent, componentCount } = computeGraphComponents(graphA, input.graphA);
    const assignPt = (state: MatchState, pAId: string, pBId: string): boolean => {
        return assignPoint(state, pAId, pBId, pointComponent.get(pAId) ?? 0);
    };
    const assignLn = (state: MatchState, lAId: string, lBId: string, dirSign?: 1 | -1): boolean => {
        return assignLine(state, lAId, lBId, lineComponent.get(lAId) ?? 0, dirSign);
    };
    const assignCir = (state: MatchState, cAId: string, cBId: string): boolean => {
        return assignCircle(state, cAId, cBId, circleComponent.get(cAId) ?? 0);
    };
    const isPtUsedInComp = (state: MatchState, pAId: string, pBId: string): boolean => {
        const compId = pointComponent.get(pAId) ?? 0;
        return state.reversePointMap.has(`${compId}:${pBId}`);
    };
    const isLnUsedInComp = (state: MatchState, lAId: string, lBId: string): boolean => {
        const compId = lineComponent.get(lAId) ?? 0;
        return state.reverseLineMap.has(`${compId}:${lBId}`);
    };
    const isCirUsedInComp = (state: MatchState, cAId: string, cBId: string): boolean => {
        const compId = circleComponent.get(cAId) ?? 0;
        return state.reverseCircleMap.has(`${compId}:${cBId}`);
    };

    /**
     * @brief 現在の対応状態が結合関係・直線上の点順序・点周りの直線順序と矛盾しないか検査する。
     * @param state 検査対象の探索状態。
     * @return 矛盾がなければtrue。
     */
    const isConsistent = (state: MatchState): boolean => {
        for (const [lAId, lBId] of state.lineMap.entries()) {
            const lA = graphA.lineById.get(lAId)!;
            const lB = graphB.lineById.get(lBId)!;
            const ptsA = graphA.pointsOnLine.get(lAId) ?? [];
            const ptsBSet = new Set((graphB.pointsOnLine.get(lBId) ?? []).map(
                /**
                 * @brief 点のIDを取得する。
                 * @param p 対象の点。
                 * @return 点ID。
                 */
                p => p.id));
            for (const pA of ptsA) {
                const pBId = state.pointMap.get(pA.id);
                if (pBId !== undefined && !ptsBSet.has(pBId)) {
                    return false;
                }
            }
            if (!checkCollinearOrder(state, lA, lB, graphA, graphB)) {
                return false;
            }
        }
        for (const pAId of state.pointMap.keys()) {
            const lsA = graphA.linesOnPoint.get(pAId) ?? [];
            const compId = pointComponent.get(pAId) ?? 0;
            if (!checkCyclicLineOrder(state, lsA, graphB, compId)) {
                return false;
            }
        }
        // 対応済み円の中心点・円周上点の結合整合性を検査する。
        for (const [cAId, cBId] of state.circleMap.entries()) {
            const cA = graphA.circleById.get(cAId)!;
            const cB = graphB.circleById.get(cBId)!;
            const mappedCenterB = state.pointMap.get(cA.centerId);
            if (mappedCenterB !== undefined && mappedCenterB !== cB.centerId) {
                return false;
            }
            const cBPts = graphB.circlePointSet.get(cBId)!;
            for (const pAId of cA.pointIds) {
                const pBId = state.pointMap.get(pAId);
                if (pBId !== undefined && !cBPts.has(pBId)) {
                    return false;
                }
            }
        }
        // 多角形制約が与えられている場合、全頂点確定時にGB側の多角形存在を検証する。
        if (polygonsA.length > 0 && graphB.polygonKeySet.size > 0) {
            for (const polyA of polygonsA) {
                const mappedVerts: string[] = [];
                let allMapped = true;
                for (const vId of polyA.vertexIds) {
                    const bId = state.pointMap.get(vId);
                    if (bId === undefined) {
                        allMapped = false;
                        break;
                    }
                    mappedVerts.push(bId);
                }
                if (allMapped) {
                    const key = mappedVerts.slice().sort().join(",");
                    if (!graphB.polygonKeySet.has(key)) {
                        return false;
                    }
                }
            }
        }
        return true;
    };

    /**
     * @brief 規則1（2直線の交点）・規則2（2点を結ぶ直線）・寸法記号の片側確定を変化がなくなるまで伝播する。
     * @param state 更新対象の探索状態。
     * @return 矛盾なく伝播できたらtrue、失敗したらfalse。
     */
    const propagate = (state: MatchState): boolean => {
        let changed = true;
        while (changed) {
            changed = false;

            const matchedLines = Array.from(state.lineMap.entries());
            for (let i = 0; i < matchedLines.length; i++) {
                const [lA1, lB1] = matchedLines[i];
                for (let j = i + 1; j < matchedLines.length; j++) {
                    const [lA2, lB2] = matchedLines[j];
                    const pAId = findCommonPointId(graphA, lA1, lA2);
                    if (pAId !== undefined && !state.pointMap.has(pAId)) {
                        const pBId = findCommonPointId(graphB, lB1, lB2);
                        if (pBId === undefined) {
                            return false;
                        }
                        if (!assignPt(state, pAId, pBId)) {
                            return false;
                        }
                        changed = true;
                    }
                }
            }

            const matchedPoints = Array.from(state.pointMap.entries());
            for (let i = 0; i < matchedPoints.length; i++) {
                const [pA1, pB1] = matchedPoints[i];
                for (let j = i + 1; j < matchedPoints.length; j++) {
                    const [pA2, pB2] = matchedPoints[j];
                    const lAId = findCommonLineId(graphA, pA1, pA2);
                    if (lAId !== undefined && !state.lineMap.has(lAId)) {
                        const lBId = findCommonLineId(graphB, pB1, pB2);
                        if (lBId === undefined) {
                            return false;
                        }
                        if (!assignLn(state, lAId, lBId)) {
                            return false;
                        }
                        changed = true;
                    }
                }
            }

            for (const [symA, symB] of input.lengthSymbolPairs) {
                const mappedA = state.pointMap.get(symA.pointAId);
                const mappedB = state.pointMap.get(symA.pointBId);
                if (mappedA !== undefined && mappedB === undefined) {
                    if (mappedA === symB.pointAId) {
                        if (!assignPt(state, symA.pointBId, symB.pointBId)) {
                            return false;
                        }
                        changed = true;
                    }
                    else if (mappedA === symB.pointBId) {
                        if (!assignPt(state, symA.pointBId, symB.pointAId)) {
                            return false;
                        }
                        changed = true;
                    }
                    else {
                        return false;
                    }
                }
                else if (mappedB !== undefined && mappedA === undefined) {
                    if (mappedB === symB.pointAId) {
                        if (!assignPt(state, symA.pointAId, symB.pointBId)) {
                            return false;
                        }
                        changed = true;
                    }
                    else if (mappedB === symB.pointBId) {
                        if (!assignPt(state, symA.pointAId, symB.pointAId)) {
                            return false;
                        }
                        changed = true;
                    }
                    else {
                        return false;
                    }
                }
                else if (mappedA !== undefined && mappedB !== undefined) {
                    const same = mappedA === symB.pointAId && mappedB === symB.pointBId;
                    const swapped = mappedA === symB.pointBId && mappedB === symB.pointAId;
                    if (!same && !swapped) {
                        return false;
                    }
                }
            }

            // 円の対応から中心点を自動確定し、既知の点集合から一意な円を自動確定する。
            for (const [cAId, cBId] of Array.from(state.circleMap.entries())) {
                const cA = graphA.circleById.get(cAId)!;
                const cB = graphB.circleById.get(cBId)!;
                if (graphA.pointById.has(cA.centerId) && !state.pointMap.has(cA.centerId)) {
                    if (!graphB.pointById.has(cB.centerId) || !assignPt(state, cA.centerId, cB.centerId)) {
                        return false;
                    }
                    changed = true;
                }
            }

            for (const cA of circlesA) {
                if (state.circleMap.has(cA.id)) {
                    continue;
                }
                const mappedCenterB = state.pointMap.get(cA.centerId);
                const mappedCircumB: string[] = [];
                for (const pid of cA.pointIds) {
                    const bId = state.pointMap.get(pid);
                    if (bId !== undefined) {
                        mappedCircumB.push(bId);
                    }
                }
                const matchedPointCount = (mappedCenterB !== undefined ? 1 : 0) + mappedCircumB.length;
                if (matchedPointCount < 2) {
                    continue;
                }
                const cCandidates: MatchCircle[] = [];
                for (const cB of circlesB) {
                    if (isCirUsedInComp(state, cA.id, cB.id)) {
                        continue;
                    }
                    if (mappedCenterB !== undefined && cB.centerId !== mappedCenterB) {
                        continue;
                    }
                    const psetB = graphB.circlePointSet.get(cB.id)!;
                    let allOn = true;
                    for (const bId of mappedCircumB) {
                        if (!psetB.has(bId)) {
                            allOn = false;
                            break;
                        }
                    }
                    if (allOn) {
                        cCandidates.push(cB);
                    }
                }
                if (cCandidates.length === 0) {
                    return false;
                }
                if (cCandidates.length === 1) {
                    if (!assignCir(state, cA.id, cCandidates[0].id)) {
                        return false;
                    }
                    changed = true;
                }
            }

            if (!isConsistent(state)) {
                return false;
            }
        }
        return true;
    };

    const initialState: MatchState = {
        pointMap: new Map(),
        reversePointMap: new Map(),
        lineMap: new Map(),
        reverseLineMap: new Map(),
        circleMap: new Map(),
        reverseCircleMap: new Map(),
        lineDirSign: new Map(),
        compOrientation: new Map(),
    };

    for (const [pAId, pBId] of input.pointPairs) {
        if (!graphA.pointById.has(pAId) || !graphB.pointById.has(pBId)) {
            return { status: "none", solutions: [], commonPointPairs: [], commonLinePairs: [], commonCirclePairs: [] };
        }
        if (!assignPt(initialState, pAId, pBId)) {
            return { status: "none", solutions: [], commonPointPairs: [], commonLinePairs: [], commonCirclePairs: [] };
        }
    }

    for (const [lAId, lBId] of input.linePairs ?? []) {
        if (!graphA.lineById.has(lAId) || !graphB.lineById.has(lBId)) {
            return { status: "none", solutions: [], commonPointPairs: [], commonLinePairs: [], commonCirclePairs: [] };
        }
        if (!assignLn(initialState, lAId, lBId)) {
            return { status: "none", solutions: [], commonPointPairs: [], commonLinePairs: [], commonCirclePairs: [] };
        }
    }

    for (const [cAId, cBId] of input.circlePairs ?? []) {
        if (!graphA.circleById.has(cAId) || !graphB.circleById.has(cBId)) {
            return { status: "none", solutions: [], commonPointPairs: [], commonLinePairs: [], commonCirclePairs: [] };
        }
        if (!assignCir(initialState, cAId, cBId)) {
            return { status: "none", solutions: [], commonPointPairs: [], commonLinePairs: [], commonCirclePairs: [] };
        }
    }

    for (const [angleA, angleB] of input.anglePairs) {
        if (!assignPt(initialState, angleA.intersectionId, angleB.intersectionId)) {
            return { status: "none", solutions: [], commonPointPairs: [], commonLinePairs: [], commonCirclePairs: [] };
        }
    }

    /**
     * @brief 指定した連結成分の向き符号（1: 正順、-1: 鏡像反転）で1組の角度ペアの2辺対応を状態へ適用する。
     * @param state 更新対象の探索状態。
     * @param angleA GA側の角度。
     * @param angleB GB側の角度。
     * @param compId 角度頂点の連結成分ID。
     * @param orient 適用する向き符号（1または-1）。
     * @return 矛盾なく適用できればtrue、矛盾すればfalse。
     */
    const applyAnglePairWithOrientation = (
        state: MatchState,
        angleA: MatchAngle,
        angleB: MatchAngle,
        compId: number,
        orient: 1 | -1
    ): boolean => {
        const existingDir = state.compOrientation.get(compId);
        if (existingDir !== undefined && existingDir !== orient) {
            return false;
        }
        const crossA = angleA.eA.cross(angleA.eB);
        const crossB = angleB.eA.cross(angleB.eB);
        const sameCross = crossA * crossB >= 0;
        const sameOrder = orient === 1 ? sameCross : !sameCross;

        if (sameOrder) {
            const dirSignA: 1 | -1 = angleA.directionA * angleB.directionA >= 0 ? 1 : -1;
            const dirSignB: 1 | -1 = angleA.directionB * angleB.directionB >= 0 ? 1 : -1;
            if (!assignLn(state, angleA.lineAId, angleB.lineAId, dirSignA)) {
                return false;
            }
            if (!assignLn(state, angleA.lineBId, angleB.lineBId, dirSignB)) {
                return false;
            }
        }
        else {
            const dirSignA: 1 | -1 = angleA.directionA * angleB.directionB >= 0 ? 1 : -1;
            const dirSignB: 1 | -1 = angleA.directionB * angleB.directionA >= 0 ? 1 : -1;
            if (!assignLn(state, angleA.lineAId, angleB.lineBId, dirSignA)) {
                return false;
            }
            if (!assignLn(state, angleA.lineBId, angleB.lineAId, dirSignB)) {
                return false;
            }
        }
        state.compOrientation.set(compId, orient);
        return true;
    };

    const solutions: TheoremMatchSolution[] = [];

    /**
     * @brief 複数の連結成分がGB側で完全に同一の点集合へ潰れていないか検査する。
     * @param state 完了した探索状態。
     * @return 異なる連結成分が同一像へ退化していなければtrue。
     */
    const componentsHaveDistinctImages = (state: MatchState): boolean => {
        if (componentCount <= 1) {
            return true;
        }
        const compImages = new Map<number, string[]>();
        for (const pA of input.graphA.points) {
            const c = pointComponent.get(pA.id) ?? 0;
            const bId = state.pointMap.get(pA.id);
            if (bId === undefined) {
                continue;
            }
            let list = compImages.get(c);
            if (list === undefined) {
                list = [];
                compImages.set(c, list);
            }
            list.push(bId);
        }
        const seenKeys = new Set<string>();
        for (const list of compImages.values()) {
            const key = input.allowSelfSymmetry === true
                ? list.join(",")
                : list.slice().sort().join(",");
            if (seenKeys.has(key)) {
                return false;
            }
            seenKeys.add(key);
        }
        return true;
    };

    /**
     * @brief バックトラック探索を再帰的に実行する。
     * @param state 現在の部分対応状態。
     */
    const search = (state: MatchState): void => {
        if (solutions.length >= maxSolutions) {
            return;
        }
        if (!propagate(state)) {
            return;
        }

        if (state.pointMap.size === input.graphA.points.length
            && state.lineMap.size === input.graphA.lines.length
            && state.circleMap.size === circlesA.length) {
            if (!componentsHaveDistinctImages(state)) {
                return;
            }
            solutions.push({
                pointMap: new Map(state.pointMap),
                lineMap: new Map(state.lineMap),
                circleMap: new Map(state.circleMap),
            });
            return;
        }

        // 0. 2辺の対応が未確定の角度ペアがあれば、正順・鏡像反転の向きで分岐する。
        for (const [angleA, angleB] of input.anglePairs) {
            const compId = pointComponent.get(angleA.intersectionId) ?? 0;
            const hasA = state.lineMap.has(angleA.lineAId);
            const hasB = state.lineMap.has(angleA.lineBId);
            const existingDir = state.compOrientation.get(compId);
            const orientations: (1 | -1)[] = existingDir !== undefined ? [existingDir] : [1, -1];
            if (!hasA || !hasB) {
                for (const orient of orientations) {
                    const branch = cloneState(state);
                    if (applyAnglePairWithOrientation(branch, angleA, angleB, compId, orient)) {
                        search(branch);
                    }
                    if (solutions.length >= maxSolutions) {
                        return;
                    }
                }
                return;
            }
            let matchedAny = false;
            for (const orient of orientations) {
                const check = cloneState(state);
                if (applyAnglePairWithOrientation(check, angleA, angleB, compId, orient)) {
                    matchedAny = true;
                    break;
                }
            }
            if (!matchedAny) {
                return;
            }
        }

        // 1. 端点が未確定の対応済み寸法記号があれば、2通りの端点対応で分岐する。
        for (const [symA, symB] of input.lengthSymbolPairs) {
            if (!state.pointMap.has(symA.pointAId) && !state.pointMap.has(symA.pointBId)) {
                const branch1 = cloneState(state);
                if (assignPt(branch1, symA.pointAId, symB.pointAId) && assignPt(branch1, symA.pointBId, symB.pointBId)) {
                    search(branch1);
                }
                const branch2 = cloneState(state);
                if (assignPt(branch2, symA.pointAId, symB.pointBId) && assignPt(branch2, symA.pointBId, symB.pointAId)) {
                    search(branch2);
                }
                return;
            }
        }

        // 2. GAの対応済み直線上にある未対応の点を探す。
        for (const [lAId, lBId] of state.lineMap.entries()) {
            const lA = graphA.lineById.get(lAId)!;
            const lB = graphB.lineById.get(lBId)!;
            const ptsA = graphA.pointsOnLine.get(lAId) ?? [];
            const unmatchedPA = ptsA.find(
                /**
                 * @brief 未対応の点かどうかを判定する。
                 * @param p 判定対象の点。
                 * @return 未対応であればtrue。
                 */
                p => !state.pointMap.has(p.id));
            if (unmatchedPA !== undefined) {
                const ptsB = graphB.pointsOnLine.get(lBId) ?? [];
                const candidates: MatchPoint[] = [];
                for (const pB of ptsB) {
                    if (isPtUsedInComp(state, unmatchedPA.id, pB.id)) {
                        continue;
                    }
                    const testState = cloneState(state);
                    if (assignPt(testState, unmatchedPA.id, pB.id) && checkCollinearOrder(testState, lA, lB, graphA, graphB)) {
                        candidates.push(pB);
                    }
                }
                if (candidates.length === 0) {
                    return;
                }
                if (candidates.length === 1) {
                    const nextState = cloneState(state);
                    if (assignPt(nextState, unmatchedPA.id, candidates[0].id)) {
                        search(nextState);
                    }
                    return;
                }
                for (const pB of candidates) {
                    const nextState = cloneState(state);
                    if (assignPt(nextState, unmatchedPA.id, pB.id)) {
                        search(nextState);
                    }
                    if (solutions.length >= maxSolutions) {
                        return;
                    }
                }
                return;
            }
        }

        // 3. GAの対応済み点を通る未対応の直線を探す。
        for (const [pAId, pBId] of state.pointMap.entries()) {
            const lsA = graphA.linesOnPoint.get(pAId) ?? [];
            const unmatchedLA = lsA.find(
                /**
                 * @brief 未対応の直線かどうかを判定する。
                 * @param l 判定対象の直線。
                 * @return 未対応であればtrue。
                 */
                l => !state.lineMap.has(l.id));
            if (unmatchedLA !== undefined) {
                const lsB = graphB.linesOnPoint.get(pBId) ?? [];
                const candidates: MatchLine[] = [];
                for (const lB of lsB) {
                    if (isLnUsedInComp(state, unmatchedLA.id, lB.id)) {
                        continue;
                    }
                    const testState = cloneState(state);
                    const compId = pointComponent.get(pAId) ?? 0;
                    if (assignLn(testState, unmatchedLA.id, lB.id) && checkCyclicLineOrder(testState, lsA, graphB, compId)) {
                        candidates.push(lB);
                    }
                }
                if (candidates.length === 0) {
                    return;
                }
                if (candidates.length === 1) {
                    const nextState = cloneState(state);
                    if (assignLn(nextState, unmatchedLA.id, candidates[0].id)) {
                        search(nextState);
                    }
                    return;
                }
                for (const lB of candidates) {
                    const nextState = cloneState(state);
                    if (assignLn(nextState, unmatchedLA.id, lB.id)) {
                        search(nextState);
                    }
                    if (solutions.length >= maxSolutions) {
                        return;
                    }
                }
                return;
            }
        }

        // 3.5. GAの対応済み円上にある未対応の点、または対応済み点に接する未対応の円を探す。
        for (const [cAId, cBId] of state.circleMap.entries()) {
            const cA = graphA.circleById.get(cAId)!;
            const cB = graphB.circleById.get(cBId)!;
            const unmatchedPAId = cA.pointIds.find(
                /**
                 * @brief 未対応の円周上点かを判定する。
                 * @param pid 点ID。
                 * @return 未対応ならtrue。
                 */
                pid => {
                    return graphA.pointById.has(pid) && !state.pointMap.has(pid);
                }
            );
            if (unmatchedPAId !== undefined) {
                for (const pBId of cB.pointIds) {
                    if (!graphB.pointById.has(pBId) || isPtUsedInComp(state, unmatchedPAId, pBId)) {
                        continue;
                    }
                    const nextState = cloneState(state);
                    if (assignPt(nextState, unmatchedPAId, pBId)) {
                        search(nextState);
                    }
                    if (solutions.length >= maxSolutions) {
                        return;
                    }
                }
                return;
            }
        }

        for (const [pAId, pBId] of state.pointMap.entries()) {
            const csA = graphA.circlesOnPoint.get(pAId) ?? [];
            const unmatchedCA = csA.find(
                /**
                 * @brief 未対応の円かを判定する。
                 * @param c 円データ。
                 * @return 未対応ならtrue。
                 */
                c => {
                    return !state.circleMap.has(c.id);
                }
            );
            if (unmatchedCA !== undefined) {
                const csB = graphB.circlesOnPoint.get(pBId) ?? [];
                for (const cB of csB) {
                    if (isCirUsedInComp(state, unmatchedCA.id, cB.id)) {
                        continue;
                    }
                    if (unmatchedCA.centerId === pAId && cB.centerId !== pBId) {
                        continue;
                    }
                    const nextState = cloneState(state);
                    if (assignCir(nextState, unmatchedCA.id, cB.id)) {
                        search(nextState);
                    }
                    if (solutions.length >= maxSolutions) {
                        return;
                    }
                }
                return;
            }
        }

        // 4. 連結していない未対応の点・直線・円が残っている場合のフォールバック分岐。
        const remainingPA = input.graphA.points.find(
            /**
             * @brief 未対応の点かどうかを判定する。
             * @param p 判定対象の点。
             * @return 未対応であればtrue。
             */
            p => !state.pointMap.has(p.id));
        if (remainingPA !== undefined) {
            for (const pB of input.graphB.points) {
                if (isPtUsedInComp(state, remainingPA.id, pB.id)) {
                    continue;
                }
                const nextState = cloneState(state);
                if (assignPt(nextState, remainingPA.id, pB.id)) {
                    search(nextState);
                }
                if (solutions.length >= maxSolutions) {
                    return;
                }
            }
            return;
        }

        const remainingLA = input.graphA.lines.find(
            /**
             * @brief 未対応の直線かどうかを判定する。
             * @param l 判定対象の直線。
             * @return 未対応であればtrue。
             */
            l => !state.lineMap.has(l.id));
        if (remainingLA !== undefined) {
            for (const lB of input.graphB.lines) {
                if (isLnUsedInComp(state, remainingLA.id, lB.id)) {
                    continue;
                }
                const nextState = cloneState(state);
                if (assignLn(nextState, remainingLA.id, lB.id)) {
                    search(nextState);
                }
                if (solutions.length >= maxSolutions) {
                    return;
                }
            }
            return;
        }

        const remainingCA = circlesA.find(
            /**
             * @brief 未対応の円かどうかを判定する。
             * @param c 判定対象の円。
             * @return 未対応であればtrue。
             */
            c => {
                return !state.circleMap.has(c.id);
            }
        );
        if (remainingCA !== undefined) {
            for (const cB of circlesB) {
                if (isCirUsedInComp(state, remainingCA.id, cB.id)) {
                    continue;
                }
                const nextState = cloneState(state);
                if (assignCir(nextState, remainingCA.id, cB.id)) {
                    search(nextState);
                }
                if (solutions.length >= maxSolutions) {
                    return;
                }
            }
        }
    };

    search(initialState);

    if (solutions.length === 0) {
        return {
            status: "none",
            solutions: [],
            commonPointPairs: [],
            commonLinePairs: [],
            commonCirclePairs: [],
        };
    }

    const commonPointPairs: [string, string][] = [];
    for (const pA of input.graphA.points) {
        const firstB = solutions[0].pointMap.get(pA.id);
        if (firstB === undefined) {
            continue;
        }
        let allSame = true;
        for (let i = 1; i < solutions.length; i++) {
            if (solutions[i].pointMap.get(pA.id) !== firstB) {
                allSame = false;
                break;
            }
        }
        if (allSame) {
            commonPointPairs.push([pA.id, firstB]);
        }
    }

    const commonLinePairs: [string, string][] = [];
    for (const lA of input.graphA.lines) {
        const firstB = solutions[0].lineMap.get(lA.id);
        if (firstB === undefined) {
            continue;
        }
        let allSame = true;
        for (let i = 1; i < solutions.length; i++) {
            if (solutions[i].lineMap.get(lA.id) !== firstB) {
                allSame = false;
                break;
            }
        }
        if (allSame) {
            commonLinePairs.push([lA.id, firstB]);
        }
    }

    const commonCirclePairs: [string, string][] = [];
    for (const cA of circlesA) {
        const firstB = solutions[0].circleMap?.get(cA.id);
        if (firstB === undefined) {
            continue;
        }
        let allSame = true;
        for (let i = 1; i < solutions.length; i++) {
            if (solutions[i].circleMap?.get(cA.id) !== firstB) {
                allSame = false;
                break;
            }
        }
        if (allSame) {
            commonCirclePairs.push([cA.id, firstB]);
        }
    }

    return {
        status: solutions.length === 1 ? "unique" : "multiple",
        solutions,
        commonPointPairs,
        commonLinePairs,
        commonCirclePairs,
    };
}
