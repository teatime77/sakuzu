/**
 * @file plane/ts/theorem/theorem_graph_matching.ts
 * @brief ユーザーが表示の向きを確定した後の、GAからGBへの結合グラフ対応探索。
 * 登録済み図形の順序照合・制約伝播・完全解の探索を行う。
 * 定理の証明条件の照合・適用はtheorem_application.tsなどの別処理で行う。
 */
import { Vec2 } from "@i18n";
import { Angle, LengthSymbol } from "../dimension_symbol";
import type { CanvasDisplayTransform } from "../canvas_coordinates";
import type { Env } from "../env";
import { ShapeMode } from "../enums";
import { AbstractLine, Point } from "../shape";
import type { Shape } from "../shape";
import type { TheoremCorrespondence } from "./theorem_correspondence";

/**
 * @brief 一つの線の基準方向に対する半直線の向き。異なる線の符号をそのまま比較しない。
 */
export type TheoremMatchDirection = 1 | -1;

/**
 * @brief 点と線の対応集合。GAとGBには別のEnvのオブジェクトを使う。
 */
export type PointPairs = ReadonlyMap<Point, Point>;
/**
 * @brief 定理側の直線から作図側の直線への対応。
 */
export type LinePairs = ReadonlyMap<AbstractLine, AbstractLine>;

/**
 * @brief 単射の一組。逆向きのMapでもGB側の重複使用を検査する。
 */
export interface TheoremPointPair {
    /**
     * @brief 対応元となる定理側の要素。
     */
    readonly theorem: Point;
    /**
     * @brief 対応先となる通常作図側の要素。
     */
    readonly drawing: Point; }

/**
 * @brief directionはGAの正方向がGBの正方向・負方向のどちらへ対応するか。未確定なら省略する。
 */
export interface TheoremLinePair {
    /**
     * @brief 対応元となる定理側の要素。
     */
    readonly theorem: AbstractLine;
    /**
     * @brief 対応先となる通常作図側の要素。
     */
    readonly drawing: AbstractLine;
    /**
     * @brief 直線の向きを表すベクトル。
     */
    readonly direction?: TheoremMatchDirection;
}

/**
 * @brief 角度の腕。端点のない半直線も、交点と既存支持線で表せる。
 */
export interface TheoremMatchRay {
    /**
     * @brief 有向辺や角の頂点。
     */
    readonly vertex: Point;
    /**
     * @brief 定義の参照元となる直線。
     */
    readonly line: AbstractLine;
    /**
     * @brief 直線の向きを表すベクトル。
     */
    readonly direction: TheoremMatchDirection;
}

/**
 * @brief 同じ支持線でも反対側の半直線と取り違えないための対応。
 */
export interface TheoremRayPair {
    /**
     * @brief 対応元となる定理側の要素。
     */
    readonly theorem: TheoremMatchRay;
    /**
     * @brief 対応先となる通常作図側の要素。
     */
    readonly drawing: TheoremMatchRay; }
/**
 * @brief 定理側と作図側の角の対応。
 */
export interface TheoremAnglePair {
    /**
     * @brief 対応元となる定理側の要素。
     */
    readonly theorem: Angle;
    /**
     * @brief 対応先となる通常作図側の要素。
     */
    readonly drawing: Angle; }
/**
 * @brief 定理側と作図側の寸法記号の対応。
 */
export interface TheoremLengthPair {
    /**
     * @brief 対応元となる定理側の要素。
     */
    readonly theorem: LengthSymbol;
    /**
     * @brief 対応先となる通常作図側の要素。
     */
    readonly drawing: LengthSymbol; }

/**
 * @brief [a,b,c,d,e,f]で(x,y)を(ax+cy+e,bx+dy+f)へ移す、モデル座標から表示座標への変換。
 */
export type TheoremMatchDisplayTransform = CanvasDisplayTransform;

/**
 * @brief グラフの隣接要素がない場合に共有する変更不可の空配列。
 */
const noGraphItems = Object.freeze([]);

/**
 * @brief 登録済み図形の集合と逆引き。座標上で交わるだけの場所に点を作らない。
 */
export class TheoremMatchingGraph {
    /**
     * @brief このグラフの所属。対応先のEnvとは分離する。
     */
    readonly env: Env;
    /**
     * @brief GAではすべて対応させる対象。GBではこの集合内から単射を選ぶ。
     */
    readonly points: readonly Point[];
    /**
     * @brief 同一直線上の線分など、別オブジェクトを無断で同一ノードへ統合しない。
     */
    readonly lines: readonly AbstractLine[];
    /**
     * @brief 交点・2本の支持線・腕の順を持つ既存の角度。
     */
    readonly angles: readonly Angle[];
    /**
     * @brief 2端点を持つ既存の寸法記号。
     */
    readonly lengthSymbols: readonly LengthSymbol[];
    /**
     * @brief 点から所属する直線への読取専用の隣接表。
     */
    private readonly pointLines = new Map<Point, readonly AbstractLine[]>();
    /**
     * @brief 直線から所属する点への読取専用の隣接表。
     */
    private readonly linePoints = new Map<AbstractLine, readonly Point[]>();
    /**
     * @brief 対象集合を固定し、登録済みの点と線の結合関係の逆引きを用意する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param points 対象の点を順に並べた配列。
     * @param lines 処理対象の直線の並び。
     * @param angles 処理対象の角の並び。
     * @param lengthSymbols 長さを表す寸法記号の並び。
     */
    constructor(env: Env, points: readonly Point[], lines: readonly AbstractLine[], angles: readonly Angle[], lengthSymbols: readonly LengthSymbol[]) {
        const live = new Set(env.view?.allShapes());
        if (env.disposed || !env.view || [...points, ...lines, ...angles, ...lengthSymbols].some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param shape 処理対象の図形。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            shape =>
            shape.env !== env || env.idMap.get(shape.id) !== shape || !live.has(shape))) {
            throw new Error("現在の作図に属する図形だけを指定してください。");
        }
        this.env = env;
        this.points = Object.freeze([...new Set(points)]);
        this.lines = Object.freeze([...new Set(lines)]);
        this.angles = Object.freeze([...new Set(angles)]);
        this.lengthSymbols = Object.freeze([...new Set(lengthSymbols)]);
        const lineSet = new Set(this.lines);
        const linePoints = new Map(this.lines.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param line 処理対象の直線。
             * @return 処理結果を定義された順序で格納した組。
             */
            line => [line, [] as Point[]]));
        for (const point of this.points) {
            const registered = env.relations.pointOnLines.get(point);
            const incident = registered ? [...registered].filter(
                /**
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param line 処理対象の直線。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                line => lineSet.has(line)) : [];
            this.pointLines.set(point, Object.freeze(incident));
            for (const line of incident) linePoints.get(line)!.push(point);
        }
        for (const [line, incident] of linePoints) this.linePoints.set(line, Object.freeze(incident));
    }
    /**
     * @brief 対象集合に含まれる、その線上の登録済み点を返す。
     * @param line 処理対象の直線。
     * @return 対象の点の配列。
     */
    pointsOnLine(line: AbstractLine): readonly Point[] { return this.linePoints.get(line) ?? noGraphItems; }
    /**
     * @brief 対象集合に含まれる、その点を通る登録済み線を返す。
     * @param point 対象の点。
     * @return 処理対象の直線の配列。
     */
    linesThroughPoint(point: Point): readonly AbstractLine[] { return this.pointLines.get(point) ?? noGraphItems; }
    /**
     * @brief 両点を通る登録済み線の集合。0件・1件・複数件を区別する。
     * @details 既存モデルでは二点を通る線オブジェクトが複数あり得るため、結線は集合として扱う。
     * @param a 線分または図形を定める点。
     * @param b 線分または図形を定める点。
     * @return 処理対象の直線の配列。
     */
    linesThroughPoints(a: Point, b: Point): readonly AbstractLine[] {
        const other = new Set(this.linesThroughPoint(b));
        return Object.freeze(this.linesThroughPoint(a).filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param line 処理対象の直線。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            line => other.has(line)));
    }
    /**
     * @brief 両線に属する登録済み点の集合。数値交点の生成は行わない。
     * @details 複数の登録済み交点を集合として扱う。座標上の数値交点を新規生成しない。
     * @param a 1番目の比較・演算対象。
     * @param b 2番目の比較・演算対象。
     * @return 対象の点の配列。
     */
    intersections(a: AbstractLine, b: AbstractLine): readonly Point[] {
        const other = new Set(this.pointsOnLine(b));
        return Object.freeze(this.pointsOnLine(a).filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param point 対象の点。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            point => other.has(point)));
    }
    /**
     * @brief 登録済みの結合と射影の符号で、交点を含む指定半直線上の点かを確認する。
     * @param point 対象の点。
     * @param ray 支持線・交点・向きで表した角の腕。
     * @return 登録済みの結合と射影の符号で、交点を含む指定半直線上の点かを表す真偽値。
     */
    isPointOnRay(point: Point, ray: TheoremMatchRay): boolean {
        const incident = this.pointsOnLine(ray.line);
        if (!incident.includes(point) || !incident.includes(ray.vertex) || !(ray.line.e.len2() > 0)) return false;
        const projection = point.position.sub(ray.vertex.position).dot(ray.line.e) * ray.direction;
        return Number.isFinite(projection) && projection >= 0;
    }
}

/**
 * @brief 腕の入れ替えや端点の組を、一体として試行するための初期対応候補。
 */
export interface TheoremMatchSeedAlternative {
    /**
     * @brief 定理側から作図側への点の対応。
     */
    readonly pointPairs: readonly TheoremPointPair[];
    /**
     * @brief 定理側から作図側への直線の対応。
     */
    readonly linePairs: readonly TheoremLinePair[];
    /**
     * @brief 頂点・直線・向きで表す有向辺の対応。
     */
    readonly rayPairs: readonly TheoremRayPair[];
    /**
     * @brief 選択した角から導入する角の対応。
     */
    readonly anglePair?: TheoremAnglePair;
    /**
     * @brief 選択した寸法記号から導入する長さの対応。
     */
    readonly lengthPair?: TheoremLengthPair;
}

// 長さの一致は検査しない。丸め誤差で向きが反転しないための、無次元の許容値。
/**
 * @brief 向きと順序の判定に使う無次元の許容誤差。長さの一致判定には使わない。
 */
const orderTolerance = 1e-9;
/**
 * @brief 尺度に応じた許容誤差内を0とし、値の符号を返す。
 * @param value 判定・変換・設定の対象となる値。
 * @param scale 表示変換の拡大率。
 * @return 尺度に応じた許容誤差内を0とし、値の符号。
 */
function sign(value: number, scale = 1): -1 | 0 | 1 {
    return Math.abs(value) <= orderTolerance * scale ? 0 : value > 0 ? 1 : -1;
}
/**
 * @brief 表示変換の線形成分だけを二次元ベクトルへ適用する。
 * @param matrix 表示座標へ変換するアフィン変換。
 * @param value 判定・変換・設定の対象となる値。
 * @return 計算または生成した二次元ベクトル。
 */
function vector(matrix: TheoremMatchDisplayTransform, value: Vec2): Vec2 {
    return new Vec2(matrix[0] * value.x + matrix[2] * value.y, matrix[1] * value.x + matrix[3] * value.y);
}
/**
 * @brief 表示変換の線形成分の行列式を返す。
 * @param matrix 表示座標へ変換するアフィン変換。
 * @return 表示変換の線形成分の行列式。
 */
function determinant(matrix: TheoremMatchDisplayTransform): number { return matrix[0] * matrix[3] - matrix[1] * matrix[2]; }
/**
 * @brief 六成分が有限で、線形成分が可逆な表示変換かを判定する。
 * @param matrix 表示座標へ変換するアフィン変換。
 * @return 六成分が有限で、線形成分が可逆な表示変換かを表す真偽値。
 */
function validTransform(matrix: TheoremMatchDisplayTransform): boolean {
    return matrix.length === 6 && matrix.every(Number.isFinite) && Number.isFinite(determinant(matrix)) && determinant(matrix) !== 0;
}
/**
 * @brief ベクトル長を尺度にして、外積の符号を判定する。
 * @param a 演算対象の二次元座標またはベクトル。
 * @param b 演算対象の二次元座標またはベクトル。
 * @return 外積が正なら1、負なら-1、許容誤差内なら0。
 */
function crossSign(a: Vec2, b: Vec2): -1 | 0 | 1 { return sign(a.cross(b), a.len() * b.len()); }
/**
 * @brief ベクトル長を尺度にして、指定方向への射影の符号を判定する。
 * @param delta 移動させる変位。
 * @param direction 基準となる方向ベクトル。
 * @return 射影が正なら1、負なら-1、許容誤差内なら0。
 */
function projectionSign(delta: Vec2, direction: Vec2): -1 | 0 | 1 { return sign(delta.dot(direction), delta.len() * direction.len()); }
/**
 * @brief 二組の向きの回転方向が一致するかを、同一直線の場合も含めて判定する。
 * @param a 演算対象の二次元座標またはベクトル。
 * @param b 演算対象の二次元座標またはベクトル。
 * @param x 演算対象の二次元座標またはベクトル。
 * @param y 演算対象の二次元座標またはベクトル。
 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
 */
function sameRayTurn(a: Vec2, b: Vec2, x: Vec2, y: Vec2): boolean {
    const turn = crossSign(a, b);
    return turn === crossSign(x, y) && (turn !== 0 || projectionSign(a, b) === projectionSign(x, y));
}
/**
 * @brief 角を構成する二辺を、頂点・直線・向きの組で返す。
 * @param angle 処理対象の角。
 * @return 処理対象の要素を並べた配列。
 */
function angleRays(angle: Angle): readonly TheoremMatchRay[] {
    return [{vertex: angle.intersection, line: angle.lineA, direction: angle.directionA as TheoremMatchDirection},
        {vertex: angle.intersection, line: angle.lineB, direction: angle.directionB as TheoremMatchDirection}];
}

/**
 * @brief 確定済みの表示向きに基づく順序規則。変換は探索開始時のコピーを保持する。
 * 大域的な反転の候補は生成しない。構成要素の順が未指定の場合だけ局所候補を残す。
 */
export class TheoremMatchingOrder {
    /**
     * @brief GAの確定済み表示変換。CSSだけの反転もこの値へ反映する。
     */
    readonly theoremTransform: TheoremMatchDisplayTransform;
    /**
     * @brief GBの表示変換。線の内部の基準方向とは区別する。
     */
    readonly drawingTransform: TheoremMatchDisplayTransform;
    /**
     * @brief 2つの変換から一意に決まる向きの符号。探索中に符号を選び直さない。
     */
    readonly orientationSign: TheoremMatchDirection;
    /**
     * @brief 有限で非退化な表示変換をコピーする。
     * @param theoremTransform 定理側のモデル座標から表示座標への変換。
     * @param drawingTransform 作図側のモデル座標から表示座標への変換。
     */
    constructor(theoremTransform: TheoremMatchDisplayTransform, drawingTransform: TheoremMatchDisplayTransform) {
        if (!validTransform(theoremTransform) || !validTransform(drawingTransform)) throw new Error("有限で非退化な表示変換が必要です。");
        this.theoremTransform = Object.freeze([...theoremTransform]) as TheoremMatchDisplayTransform;
        this.drawingTransform = Object.freeze([...drawingTransform]) as TheoremMatchDisplayTransform;
        this.orientationSign = Math.sign(determinant(theoremTransform)) === Math.sign(determinant(drawingTransform)) ? 1 : -1;
    }
    /**
     * @brief GAの位置を固定済みの表示座標へ移す。
     * @param position 対象位置の二次元座標。
     * @return 計算または生成した二次元ベクトル。
     */
    theoremPosition(position: Vec2): Vec2 {
        return vector(this.theoremTransform, position).add(new Vec2(this.theoremTransform[4], this.theoremTransform[5]));
    }
    /**
     * @brief GBの位置を表示座標へ移す。
     * @param position 対象位置の二次元座標。
     * @return 計算または生成した二次元ベクトル。
     */
    drawingPosition(position: Vec2): Vec2 {
        return vector(this.drawingTransform, position).add(new Vec2(this.drawingTransform[4], this.drawingTransform[5]));
    }
    /**
     * @brief 合わせ済みの表示で正方向を比較する。直交に近く決められない場合は未確定にする。
     * @details CSSで確定した反転・回転を含む表示変換で比較する。lineA/BやpointA/Bの作成順を表示順として扱わない。
     * @param a 1番目の比較・演算対象。
     * @param b 2番目の比較・演算対象。
     * @return 対応先の支持線に沿う向き。取得・生成できない場合はundefined。
     */
    displayLineDirection(a: AbstractLine, b: AbstractLine): TheoremMatchDirection | undefined {
        const x = vector(this.theoremTransform, a.e), y = vector(this.drawingTransform, b.e);
        return projectionSign(x, y) || undefined;
    }
    /**
     * @brief 角の交点・2本の支持線・2本の半直線を同時に対応付ける候補。
     * Angleが保持する弧の向きと表示の鏡映から腕の順を決め、既知対応と両立する場合だけ返す。
     * @param pair 定理側と作図側の図形の対応。
     * @param state 現在の図形対応と候補を保持する探索状態。
     * @return 処理対象の要素を並べた配列。
     */
    angleSeeds(pair: TheoremAnglePair, state: TheoremMatchState): readonly TheoremMatchSeedAlternative[] {
        const a = angleRays(pair.theorem), b = [...angleRays(pair.drawing)];
        // Angleはモデルの反時計回りの弧を表す。鏡映済みの画面では腕の順も反転する。
        if (this.orientationSign === -1) b.reverse();
        if (!sameRayTurn(vector(this.theoremTransform, a[0].line.e.mul(a[0].direction)), vector(this.theoremTransform, a[1].line.e.mul(a[1].direction)),
            vector(this.drawingTransform, b[0].line.e.mul(b[0].direction)), vector(this.drawingTransform, b[1].line.e.mul(b[1].direction)))) return [];
        const seed: TheoremMatchSeedAlternative = {pointPairs: [{theorem: pair.theorem.intersection, drawing: pair.drawing.intersection}],
            linePairs: [], rayPairs: a.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param ray 支持線・交点・向きで表した角の腕。
                 * @param i 処理対象の数値または添字。
                 * @return 各要素を対応する値へ変換した結果。
                 */
                (ray, i) => ({theorem: ray, drawing: b[i]})), anglePair: pair};
        const trial = state.clone();
        return trial.bindSeed(seed) !== "conflict" && compatibleState(trial) ? [seed] : [];
    }
    /**
     * @brief 端点の対応が決まれば1件。未指定なら2端点を同時に入れ替えた候補を保持する。
     * @param pair 定理側と作図側の図形の対応。
     * @param state 現在の図形対応と候補を保持する探索状態。
     * @return 処理対象の要素を並べた配列。
     */
    lengthSeeds(pair: TheoremLengthPair, state: TheoremMatchState): readonly TheoremMatchSeedAlternative[] {
        const a = [pair.theorem.pointA, pair.theorem.pointB];
        const targets = [pair.drawing.pointA, pair.drawing.pointB];
        const result: TheoremMatchSeedAlternative[] = [];
        for (const b of [targets, [...targets].reverse()]) {
            const seed: TheoremMatchSeedAlternative = {pointPairs: a.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param point 対象の点。
                 * @param i 処理対象の数値または添字。
                 * @return 各要素を対応する値へ変換した結果。
                 */
                (point, i) => ({theorem: point, drawing: b[i]})),
                linePairs: [], rayPairs: [], lengthPair: pair};
            const trial = state.clone();
            if (trial.bindSeed(seed) !== "conflict" && compatibleState(trial)) result.push(seed);
        }
        return result;
    }
    /**
     * @brief 線の対応方向と既知の点対応で、GBの余分な点を許した順序保存を確認する。
     * @details GB側の余分な点を許し、対応する点の部分列の順序を比較する。
     * @param pair 定理側と作図側の図形の対応。
     * @param state 現在の図形対応と候補を保持する探索状態。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    pointOrderCompatible(pair: TheoremLinePair, state: TheoremMatchState): boolean {
        const {graphA} = state.input;
        const mapped = graphA.pointsOnLine(pair.theorem).filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param point 対象の点。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            point => state.pointPairs.has(point));
        const direction = pair.direction ?? state.lineDirections.get(pair.theorem);
        return (direction ? [direction] : [1, -1]).some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param dir 処理対象の数値または添字。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            dir => {
            for (let i = 0; i < mapped.length; i++) for (let j = i + 1; j < mapped.length; j++) {
                const a = projectionSign(mapped[j].position.sub(mapped[i].position), pair.theorem.e);
                const b = projectionSign(state.pointPairs.get(mapped[j])!.position.sub(state.pointPairs.get(mapped[i])!.position), pair.drawing.e);
                if (a !== b * dir) return false;
            }
            return true;
        });
    }
    /**
     * @brief 線の巡回順序を確認する。開始位置の巡回シフトとGB側の余分な線を許す。
     * @details 点を通る線の順序は巡回順序として比較し、GB側の余分な線を許す。
     * @param pair 定理側と作図側の図形の対応。
     * @param state 現在の図形対応と候補を保持する探索状態。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    lineOrderCompatible(pair: TheoremPointPair, state: TheoremMatchState): boolean {
        const {graphA} = state.input;
        const lines = graphA.linesThroughPoint(pair.theorem).filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param line 処理対象の直線。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            line => state.linePairs.has(line));
        // 支持線はπ周期。同じ支持線上の別オブジェクトは同じ角度の群として扱う。
        /**
         * @brief 直線の向きを半周で正規化したラジアン角として返す。
         * @param v 演算対象の二次元座標またはベクトル。
         * @return 計算または取得した数値。
         */
        const angle = (v: Vec2): number => (Math.atan2(v.y, v.x) % Math.PI + Math.PI) % Math.PI;
        const ordered = lines.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param line 処理対象の直線。
             * @return 各要素を対応する値へ変換した結果。
             */
            line => ({a: angle(vector(this.theoremTransform, line.e)),
            b: angle(vector(this.drawingTransform, state.linePairs.get(line)!.e))})).sort(
                /**
                 * @brief 並べ替えのために二つの要素の順序を比較する。
                 * @param x 1番目の比較・演算対象。
                 * @param y 2番目の比較・演算対象。
                 * @return 計算または取得した数値。
                 */
                (x, y) => x.a - y.a);
        let turns = 0;
        for (let i = 0; i < ordered.length; i++) {
            const x = ordered[i], y = ordered[(i + 1) % ordered.length];
            if (ordered.length < 2) break;
            const sameA = Math.abs(x.a - y.a) <= orderTolerance || Math.PI - Math.abs(x.a - y.a) <= orderTolerance;
            const sameB = Math.abs(x.b - y.b) <= orderTolerance || Math.PI - Math.abs(x.b - y.b) <= orderTolerance;
            if (sameA !== sameB) return false;
            if (!sameB && y.b < x.b) turns++;
        }
        if (turns > 1) return false;
        // 点へ向かう半直線の左右も確認する。2本しかない頂点でも鏡映を取り違えない。
        const neighbours = [...state.pointPairs.keys()].filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param point 対象の点。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            point => point !== pair.theorem
            && graphA.linesThroughPoints(point, pair.theorem).length > 0);
        for (let i = 0; i < neighbours.length; i++) for (let j = i + 1; j < neighbours.length; j++) {
            const a = crossSign(vector(this.theoremTransform, neighbours[i].position.sub(pair.theorem.position)),
                vector(this.theoremTransform, neighbours[j].position.sub(pair.theorem.position)));
            if (a === 0) continue;
            const b = crossSign(vector(this.drawingTransform, state.pointPairs.get(neighbours[i])!.position.sub(pair.drawing.position)),
                vector(this.drawingTransform, state.pointPairs.get(neighbours[j])!.position.sub(pair.drawing.position)));
            if (a !== b) return false;
        }
        return true;
    }
    /**
     * @brief 角の腕に対する同じ側・反対側の関係を、既知の点対応について確認する。
     * @param pair 定理側と作図側の図形の対応。
     * @param state 現在の図形対応と候補を保持する探索状態。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    rayOrderCompatible(pair: TheoremRayPair, state: TheoremMatchState): boolean {
        const {graphA, graphB} = state.input;
        if (state.pointPairs.get(pair.theorem.vertex) !== pair.drawing.vertex || state.linePairs.get(pair.theorem.line) !== pair.drawing.line) return false;
        for (const point of graphA.pointsOnLine(pair.theorem.line)) {
            const target = state.pointPairs.get(point);
            if (target && graphA.isPointOnRay(point, pair.theorem) !== graphB.isPointOnRay(target, pair.drawing)) return false;
        }
        return true;
    }
}

/**
 * @brief 事前指定のID対応は既存の定理ブラウザーと共通の形式で受け取る。
 */
export interface TheoremMatchingInput {
    /**
     * @brief 照合元となる定理側の幾何グラフ。
     */
    readonly graphA: TheoremMatchingGraph;
    /**
     * @brief 照合先となる通常作図側の幾何グラフ。
     */
    readonly graphB: TheoremMatchingGraph;
    /**
     * @brief 利用者が明示的に指定した定理側と作図側の対応。
     */
    readonly anchors: readonly TheoremCorrespondence[];
    /**
     * @brief 図形の依存順序を表す番号。
     */
    readonly order: TheoremMatchingOrder;
}

/**
 * @brief 変更なしと、新たな確定・候補削除と、矛盾を区別する。
 */
export type TheoremMatchChange = "unchanged" | "changed" | "conflict";

/**
 * @brief 枝ごとの対応集合と候補集合。図形・Envの関係集合は書き換えない。
 */
export class TheoremMatchState {
    /**
     * @brief 現在確定した定理側から作図側への点の対応表。
     */
    private points = new Map<Point, Point>();
    /**
     * @brief 現在確定した定理側から作図側への直線の対応表。
     */
    private lines = new Map<AbstractLine, AbstractLine>();
    /**
     * @brief 対応する直線の正方向の一致・反転。
     */
    private directions = new Map<AbstractLine, TheoremMatchDirection>();
    /**
     * @brief 伝播中に保持する有向辺の対応。
     */
    private rays: TheoremRayPair[] = [];
    /**
     * @brief 現在確定した定理側から作図側への角の対応表。
     */
    private angles = new Map<Angle, Angle>();
    /**
     * @brief 伝播中に確定した寸法記号の対応。
     */
    private lengths = new Map<LengthSymbol, LengthSymbol>();
    /**
     * @brief 作図側から定理側への点の逆対応。一対一を確認する。
     */
    private reversePoints = new Map<Point, Point>();
    /**
     * @brief 作図側から定理側への直線の逆対応。一対一を確認する。
     */
    private reverseLines = new Map<AbstractLine, AbstractLine>();
    /**
     * @brief 定理側の各点に残っている作図側の候補集合。
     */
    private pointDomains = new Map<Point, Set<Point>>();
    /**
     * @brief 定理側の各直線に残っている作図側の候補集合。
     */
    private lineDomains = new Map<AbstractLine, Set<AbstractLine>>();
    /**
     * @brief 現在の対応・候補が矛盾しているかどうか。
     */
    private failed = false;
    /**
     * @brief 現在確定している定理側から作図側への点の対応を返す。
     * @return 現在確定している定理側から作図側への点の対応。
     */
    get pointPairs(): PointPairs { return this.points; }
    /**
     * @brief 現在確定している定理側から作図側への直線の対応を返す。
     * @return 現在確定している定理側から作図側への直線の対応。
     */
    get linePairs(): LinePairs { return this.lines; }
    /**
     * @brief 対応する直線の正方向どうしの一致・反転を返す。
     * @return 対象のキーと値を組み合わせた対応表。
     */
    get lineDirections(): ReadonlyMap<AbstractLine, TheoremMatchDirection> { return this.directions; }
    /**
     * @brief 頂点・直線・向きを含む有向辺の対応を返す。
     * @return 処理対象の要素を並べた配列。
     */
    get rayPairs(): readonly TheoremRayPair[] { return this.rays; }
    /**
     * @brief 現在確定している角の対応を返す。
     * @return 対象のキーと値を組み合わせた対応表。
     */
    get anglePairs(): ReadonlyMap<Angle, Angle> { return this.angles; }
    /**
     * @brief 現在確定している寸法記号の対応を返す。
     * @return 対象のキーと値を組み合わせた対応表。
     */
    get lengthPairs(): ReadonlyMap<LengthSymbol, LengthSymbol> { return this.lengths; }
    /**
     * @brief 対応候補が矛盾した状態になっているかを返す。
     * @return 対応候補が矛盾した状態になっているかを表す真偽値。
     */
    get hasConflict(): boolean { return this.failed; }

    /**
     * @brief 度数はGBの余分な図形を許す下限として使う。点の事前対応もここで反映する。
     * @param input 照合する二つのグラフ・表示変換・明示的対応。
     */
    constructor(
        /**
         * @brief 照合する二つのグラフ・表示変換・明示的対応。
         */
         readonly input: TheoremMatchingInput) {
        const {graphA: a, graphB: b} = input;
        for (const point of a.points) this.pointDomains.set(point, new Set(b.points.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param candidate 処理対象の点。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            candidate => b.linesThroughPoint(candidate).length >= a.linesThroughPoint(point).length)));
        for (const line of a.lines) this.lineDomains.set(line, new Set(b.lines.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param candidate 処理対象の直線。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            candidate => b.pointsOnLine(candidate).length >= a.pointsOnLine(line).length)));
        for (const anchor of input.anchors) if (anchor.kind === "point") {
            const theorem = a.points.find(
                /**
                 * @brief 検索条件に一致する要素を判定する。
                 * @param point 対象の点。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                point => point.id === anchor.theoremId), drawing = b.points.find(
                /**
                 * @brief 検索条件に一致する要素を判定する。
                 * @param point 対象の点。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                point => point.id === anchor.drawingId);
            if (!theorem || !drawing || this.bindPoint({theorem, drawing}) === "conflict") this.failed = true;
        }
    }

    /**
     * @brief 対応・候補・逆引きはすべて枝ごとにコピーする。図形オブジェクトは共有する。
     * @return 図形対応と残る候補を保持する探索状態。
     */
    clone(): TheoremMatchState {
        const copy = Object.create(TheoremMatchState.prototype) as TheoremMatchState;
        Object.assign(copy, {input: this.input, points: new Map(this.points), lines: new Map(this.lines), directions: new Map(this.directions),
            rays: [...this.rays], angles: new Map(this.angles), lengths: new Map(this.lengths), reversePoints: new Map(this.reversePoints), reverseLines: new Map(this.reverseLines),
            pointDomains: new Map([...this.pointDomains].map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param arg1 列挙したキーと値、または添字と要素の組。
                 * @return 処理結果を定義された順序で格納した組。
                 */
                ([point, domain]) => [point, new Set(domain)])),
            lineDomains: new Map([...this.lineDomains].map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param arg1 列挙したキーと値、または添字と要素の組。
                 * @return 処理結果を定義された順序で格納した組。
                 */
                ([line, domain]) => [line, new Set(domain)])), failed: this.failed});
        return copy;
    }

    /**
     * @brief 候補範囲と逆対応の一意性を確認し、点の対応を拘束する。
     * @param arg1 定理側と作図側の図形、および必要に応じて直線の向きを持つ対応。
     * @return 矛盾・更新あり・変更なしを区別する伝播結果。
     */
    bindPoint({theorem, drawing}: TheoremPointPair): TheoremMatchChange {
        if (this.failed || !this.pointDomains.get(theorem)?.has(drawing) || this.reversePoints.has(drawing) && this.reversePoints.get(drawing) !== theorem) return this.conflict();
        const previous = this.points.get(theorem);
        if (previous) return previous === drawing ? "unchanged" : this.conflict();
        this.points.set(theorem, drawing); this.reversePoints.set(drawing, theorem); this.pointDomains.set(theorem, new Set([drawing]));
        return "changed";
    }

    /**
     * @brief 候補範囲・逆対応・向きの整合を確認し、直線の対応を拘束する。
     * @param arg1 定理側と作図側の図形、および必要に応じて直線の向きを持つ対応。
     * @return 矛盾・更新あり・変更なしを区別する伝播結果。
     */
    bindLine({theorem, drawing, direction}: TheoremLinePair): TheoremMatchChange {
        if (this.failed || !this.lineDomains.get(theorem)?.has(drawing) || this.reverseLines.has(drawing) && this.reverseLines.get(drawing) !== theorem) return this.conflict();
        if (this.lines.has(theorem) && this.lines.get(theorem) !== drawing) return this.conflict();
        if (direction !== undefined && direction !== 1 && direction !== -1) return this.conflict();
        const previous = this.directions.get(theorem);
        if (direction !== undefined && previous !== undefined && previous !== direction) return this.conflict();
        const changed = !this.lines.has(theorem) || direction !== undefined && previous === undefined;
        this.lines.set(theorem, drawing); this.reverseLines.set(drawing, theorem); this.lineDomains.set(theorem, new Set([drawing]));
        if (direction !== undefined) this.directions.set(theorem, direction);
        return changed ? "changed" : "unchanged";
    }

    /**
     * @brief 頂点の直線への所属と向きを確認し、有向辺の対応を点・直線へ伝える。
     * @details 半直線は交点・支持線・向きで指定する。LinePairsに加えてRayPairsにも対応を保持し、腕の向きを失わないようにする。
     * @param pair 定理側と作図側の図形の対応。
     * @return 矛盾・更新あり・変更なしを区別する伝播結果。
     */
    bindRay(pair: TheoremRayPair): TheoremMatchChange {
        const {theorem: a, drawing: b} = pair;
        if (!this.input.graphA.pointsOnLine(a.line).includes(a.vertex) || !this.input.graphB.pointsOnLine(b.line).includes(b.vertex)
            || ![1, -1].includes(a.direction) || ![1, -1].includes(b.direction)) return this.conflict();
        const p = this.bindPoint({theorem: a.vertex, drawing: b.vertex});
        const l = this.bindLine({theorem: a.line, drawing: b.line, direction: a.direction * b.direction as TheoremMatchDirection});
        if (p === "conflict" || l === "conflict") return this.conflict();
        const old = this.rays.find(
            /**
             * @brief 検索条件に一致する要素を判定する。
             * @param ray 支持線・交点・向きで表した角の腕。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            ray => ray.theorem.vertex === a.vertex && ray.theorem.line === a.line && ray.theorem.direction === a.direction);
        if (old) return old.drawing.vertex === b.vertex && old.drawing.line === b.line && old.drawing.direction === b.direction ? mergeChanges(p, l) : this.conflict();
        this.rays.push(Object.freeze({theorem: Object.freeze({...a}), drawing: Object.freeze({...b})}));
        return "changed";
    }

    /**
     * @brief 失敗したseedを親の状態に残さないよう、コピーへ一括して適用する。
     * @param seed 対応の起点として試す一組の候補。
     * @return 矛盾・更新あり・変更なしを区別する伝播結果。
     */
    bindSeed(seed: TheoremMatchSeedAlternative): TheoremMatchChange {
        const trial = this.clone();
        let result: TheoremMatchChange = "unchanged";
        for (const pair of seed.pointPairs) result = mergeChanges(result, trial.bindPoint(pair));
        for (const pair of seed.linePairs) result = mergeChanges(result, trial.bindLine(pair));
        for (const pair of seed.rayPairs) result = mergeChanges(result, trial.bindRay(pair));
        if (result === "conflict") return "conflict";
        for (const [pair, map, sources, targets] of [
            [seed.anglePair, trial.angles, this.input.graphA.angles, this.input.graphB.angles],
            [seed.lengthPair, trial.lengths, this.input.graphA.lengthSymbols, this.input.graphB.lengthSymbols],
        ] as const) {
            if (!pair) continue;
            // 種類ごとのMapは異なるが、共通なのはオブジェクトの単射だけ。
            const pairs = map as Map<Angle | LengthSymbol, Angle | LengthSymbol>;
            if (!(sources as readonly (Angle | LengthSymbol)[]).includes(pair.theorem) || !(targets as readonly (Angle | LengthSymbol)[]).includes(pair.drawing)
                || pairs.has(pair.theorem) && pairs.get(pair.theorem) !== pair.drawing
                || [...pairs].some(
                    /**
                     * @brief 条件に一致する要素があるかを判定する。
                     * @param arg1 列挙したキーと値、または添字と要素の組。
                     * @return 条件に一致する要素があるかを表す真偽値。
                     */
                    ([source, target]) => target === pair.drawing && source !== pair.theorem)) return "conflict";
            if (!pairs.has(pair.theorem)) result = "changed";
            pairs.set(pair.theorem, pair.drawing);
        }
        Object.assign(this, trial);
        return result;
    }

    /**
     * @brief 点の候補を仮に拘束し、現在の対応と両立する候補だけを返す。
     * @param point 対象の点。
     * @return 対象の点の配列。
     */
    pointCandidates(point: Point): readonly Point[] {
        if (this.failed) return [];
        return [...this.pointDomains.get(point) ?? []].filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param drawing 保存する作図の図形JSON文書。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            drawing => {
            const trial = this.clone();
            return trial.bindPoint({theorem: point, drawing}) !== "conflict" && compatibleState(trial);
        });
    }
    /**
     * @brief 直線の候補を仮に拘束し、現在の対応と両立する候補だけを返す。
     * @param line 処理対象の直線。
     * @return 処理対象の直線の配列。
     */
    lineCandidates(line: AbstractLine): readonly AbstractLine[] {
        if (this.failed) return [];
        return [...this.lineDomains.get(line) ?? []].filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param drawing 保存する作図の図形JSON文書。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            drawing => {
            const trial = this.clone();
            return trial.bindLine({theorem: line, drawing}) !== "conflict" && compatibleState(trial);
        });
    }

    /**
     * @brief 点の候補を許可集合との共通部分へ絞る。候補がなくなると矛盾にする。
     * @param point 対象の点。
     * @param allowed 対応先として許可する図形の並び。
     * @return 矛盾・更新あり・変更なしを区別する伝播結果。
     */
    restrictPoints(point: Point, allowed: readonly Point[]): TheoremMatchChange {
        const previous = this.pointDomains.get(point);
        if (this.failed || !previous) return this.conflict();
        const permitted = new Set(allowed), next = new Set([...previous].filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param candidate 処理対象の点。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            candidate => permitted.has(candidate)));
        if (next.size === 0) return this.conflict();
        this.pointDomains.set(point, next);
        const binding = next.size === 1 ? this.bindPoint({theorem: point, drawing: next.values().next().value!}) : "unchanged";
        return mergeChanges(next.size === previous.size ? "unchanged" : "changed", binding);
    }
    /**
     * @brief 直線の候補を許可集合との共通部分へ絞る。候補がなくなると矛盾にする。
     * @param line 処理対象の直線。
     * @param allowed 対応先として許可する図形の並び。
     * @return 矛盾・更新あり・変更なしを区別する伝播結果。
     */
    restrictLines(line: AbstractLine, allowed: readonly AbstractLine[]): TheoremMatchChange {
        const previous = this.lineDomains.get(line);
        if (this.failed || !previous) return this.conflict();
        const permitted = new Set(allowed), next = new Set([...previous].filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param candidate 処理対象の直線。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            candidate => permitted.has(candidate)));
        if (next.size === 0) return this.conflict();
        this.lineDomains.set(line, next);
        const binding = next.size === 1 ? this.bindLine({theorem: line, drawing: next.values().next().value!}) : "unchanged";
        return mergeChanges(next.size === previous.size ? "unchanged" : "changed", binding);
    }
    /**
     * @brief 点・線だけでなく、角度・寸法記号も単射で対応済みであることを確認する。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    isComplete(): boolean {
        const a = this.input.graphA;
        return !this.failed && this.points.size === a.points.length && this.lines.size === a.lines.length
            && this.angles.size === a.angles.length && this.lengths.size === a.lengthSymbols.length;
    }
    /**
     * @brief 矛盾の発生を保持し、conflictを返す。
     * @return 矛盾の発生を保持し、conflict。
     */
    private conflict(): "conflict" { this.failed = true; return "conflict"; }
}

/**
 * @brief 二つの更新結果を矛盾・変更あり・変更なしの優先順でまとめる。
 * @param a 演算対象の行列。
 * @param b 演算対象の行列。
 * @return 矛盾・更新あり・変更なしを区別する伝播結果。
 */
function mergeChanges(a: TheoremMatchChange, b: TheoremMatchChange): TheoremMatchChange {
    return a === "conflict" || b === "conflict" ? "conflict" : a === "changed" || b === "changed" ? "changed" : "unchanged";
}

/**
 * @brief 部分対応の検査。GBだけに存在する結合は許し、GAの結合と順序を必ず保存する。
 * @param state 現在の図形対応と候補を保持する探索状態。
 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
 */
function compatibleState(state: TheoremMatchState): boolean {
    if (state.hasConflict) return false;
    const {graphA: a, graphB: b, order} = state.input;
    for (const [line, drawing] of state.linePairs) {
        for (const point of a.pointsOnLine(line)) {
            const target = state.pointPairs.get(point);
            if (target && !b.pointsOnLine(drawing).includes(target)) return false;
        }
        if (!order.pointOrderCompatible({theorem: line, drawing}, state)) return false;
    }
    for (const [point, drawing] of state.pointPairs) if (!order.lineOrderCompatible({theorem: point, drawing}, state)) return false;
    return state.rayPairs.every(
        /**
         * @brief 角の腕に対する同じ側・反対側の関係を、既知の点対応について確認する。
         * @param pair 定理側と作図側の図形の対応。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        pair => order.rayOrderCompatible(pair, state));
}

/**
 * @brief 候補が複数のときに分岐する対象。孤立・非連結成分の対象も選べる。
 */
export type TheoremMatchBranch =
    | {
    /**
     * @brief 対象や処理の種類を区別する文字列。
     */
    readonly kind: "point";
    /**
     * @brief 対応元となる定理側の要素。
     */
    readonly theorem: Point;
    /**
     * @brief 次の探索分岐で試す作図側の候補。
     */
    readonly candidates: readonly Point[] }
    | {
    /**
     * @brief 対象や処理の種類を区別する文字列。
     */
    readonly kind: "line";
    /**
     * @brief 対応元となる定理側の要素。
     */
    readonly theorem: AbstractLine;
    /**
     * @brief 次の探索分岐で試す作図側の候補。
     */
    readonly candidates: readonly AbstractLine[] };

/**
 * @brief 対応の追加・候補削除がなくなるまで、結合と順序の制約を伝播する。
 */
export class TheoremMatchPropagator {
    /**
     * @brief TheoremMatchPropagatorの初期状態を、定義に必要な引数と参照から設定する。
     * @param input 照合する二つのグラフ・表示変換・明示的対応。
     */
    constructor(
        /**
         * @brief 照合する二つのグラフ・表示変換・明示的対応。
         */
         readonly input: TheoremMatchingInput) {}
    /**
     * @brief 固定点まで反復する。conflictの場合はその枝を破棄する。
     * @details 対応済みの交点や結線も再検査する。候補を単射・既知の全結合・順序によって絞り込む。
     * @param state 現在の図形対応と候補を保持する探索状態。
     * @return 固定点まで反復した結果。
     */
    propagate(state: TheoremMatchState): "stable" | "conflict" {
        if (state.input !== this.input) throw new Error("異なる探索入力の状態は使えません。");
        for (;;) {
            if (!compatibleState(state)) return "conflict";
            let result: TheoremMatchChange = "unchanged";
            for (const step of [this.propagateIntersections, this.propagateJoiningLines, this.propagatePointsOnLines, this.propagateLinesThroughPoints, this.bindSingletons]) {
                result = mergeChanges(result, step.call(this, state));
                if (result === "conflict") return "conflict";
            }
            if (result === "unchanged") return compatibleState(state) ? "stable" : "conflict";
        }
    }
    /**
     * @brief 対応済み2線のGA交点について、GBの登録済み交点を候補にする。既対応の交点も照合する。
     * @param state 現在の図形対応と候補を保持する探索状態。
     * @return 矛盾・更新あり・変更なしを区別する伝播結果。
     */
    propagateIntersections(state: TheoremMatchState): TheoremMatchChange {
        const lines = [...state.linePairs], {graphA: a, graphB: b} = this.input;
        let result: TheoremMatchChange = "unchanged";
        for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
            const targets = b.intersections(lines[i][1], lines[j][1]);
            for (const point of a.intersections(lines[i][0], lines[j][0])) {
                result = mergeChanges(result, state.restrictPoints(point, targets));
                if (result === "conflict") return result;
            }
        }
        return result;
    }
    /**
     * @brief 対応済み2点のGA結線について、GBの登録済み結線を候補にする。複数線は候補として残す。
     * @param state 現在の図形対応と候補を保持する探索状態。
     * @return 矛盾・更新あり・変更なしを区別する伝播結果。
     */
    propagateJoiningLines(state: TheoremMatchState): TheoremMatchChange {
        const points = [...state.pointPairs], {graphA: a, graphB: b} = this.input;
        let result: TheoremMatchChange = "unchanged";
        for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
            const targets = b.linesThroughPoints(points[i][1], points[j][1]);
            for (const line of a.linesThroughPoints(points[i][0], points[j][0])) {
                result = mergeChanges(result, state.restrictLines(line, targets));
                if (result === "conflict") return result;
            }
        }
        return result;
    }
    /**
     * @brief 対応する線上の点候補を、単射・他の所属線・点順序・半直線関係で絞る。
     * @param state 現在の図形対応と候補を保持する探索状態。
     * @return 矛盾・更新あり・変更なしを区別する伝播結果。
     */
    propagatePointsOnLines(state: TheoremMatchState): TheoremMatchChange {
        const {graphA: a, graphB: b} = this.input;
        let result: TheoremMatchChange = "unchanged";
        for (const point of a.points) {
            const candidates = state.pointCandidates(point).filter(
                /**
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param target 検索・変形・対応付けの対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                target => a.linesThroughPoint(point).every(
                /**
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param line 処理対象の直線。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                line =>
                state.lineCandidates(line).some(
                    /**
                     * @brief 条件に一致する要素があるかを判定する。
                     * @param candidate 処理対象の直線。
                     * @return 条件に一致する要素があるかを表す真偽値。
                     */
                    candidate => b.pointsOnLine(candidate).includes(target))));
            result = mergeChanges(result, state.restrictPoints(point, candidates));
            if (result === "conflict") return result;
        }
        return result;
    }
    /**
     * @brief 対応する点を通る線候補を、単射・他の所属点・巡回順序で絞る。
     * @param state 現在の図形対応と候補を保持する探索状態。
     * @return 矛盾・更新あり・変更なしを区別する伝播結果。
     */
    propagateLinesThroughPoints(state: TheoremMatchState): TheoremMatchChange {
        const {graphA: a, graphB: b} = this.input;
        let result: TheoremMatchChange = "unchanged";
        for (const line of a.lines) {
            const candidates = state.lineCandidates(line).filter(
                /**
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param target 検索・変形・対応付けの対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                target => a.pointsOnLine(line).every(
                /**
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param point 対象の点。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                point =>
                state.pointCandidates(point).some(
                    /**
                     * @brief 条件に一致する要素があるかを判定する。
                     * @param candidate 処理対象の点。
                     * @return 条件に一致する要素があるかを表す真偽値。
                     */
                    candidate => b.pointsOnLine(target).includes(candidate))));
            result = mergeChanges(result, state.restrictLines(line, candidates));
            if (result === "conflict") return result;
        }
        return result;
    }
    /**
     * @brief 候補1個の対応を追加し、候補0個の矛盾を検出する。
     * @param state 現在の図形対応と候補を保持する探索状態。
     * @return 矛盾・更新あり・変更なしを区別する伝播結果。
     */
    bindSingletons(state: TheoremMatchState): TheoremMatchChange {
        let result: TheoremMatchChange = "unchanged";
        for (const point of this.input.graphA.points) {
            result = mergeChanges(result, state.restrictPoints(point, state.pointCandidates(point)));
            if (result === "conflict") return result;
        }
        for (const line of this.input.graphA.lines) {
            result = mergeChanges(result, state.restrictLines(line, state.lineCandidates(line)));
            if (result === "conflict") return result;
        }
        return result;
    }
}

/**
 * @brief 最終検査を通った完全な対応。返却時にMapや配列の内容を固定・コピーする。
 */
export interface TheoremMatchSolution {
    /**
     * @brief 定理側から作図側への点の対応。
     */
    readonly pointPairs: PointPairs;
    /**
     * @brief 定理側から作図側への直線の対応。
     */
    readonly linePairs: LinePairs;
    /**
     * @brief 対応する直線の正方向どうしの一致・反転。
     */
    readonly lineDirections: ReadonlyMap<AbstractLine, TheoremMatchDirection>;
    /**
     * @brief 頂点・直線・向きで表す有向辺の対応。
     */
    readonly rayPairs: readonly TheoremRayPair[];
    /**
     * @brief 定理側から作図側への角の対応。
     */
    readonly anglePairs: ReadonlyMap<Angle, Angle>;
    /**
     * @brief 定理側から作図側への寸法記号の対応。
     */
    readonly lengthPairs: ReadonlyMap<LengthSymbol, LengthSymbol>;
}

/**
 * @brief 完全解ごとに対応先が異なる点について、追加指定を依頼する。
 */
export interface TheoremAdditionalPointRequest {
    /**
     * @brief 対応元となる定理側の要素。
     */
    readonly theorem: Point;
    /**
     * @brief 追加の対応指定で選べる作図側の点。
     */
    readonly drawingCandidates: readonly Point[];
}

/**
 * @brief 完全解の数で判定する。線だけが曖昧ならpointRequestを作らない。
 */
export type TheoremMatchingResult =
    | {
    /**
     * @brief 入力不正・解なし・一意・複数候補を区別する照合結果。
     */
    readonly status: "invalid_input";
    /**
     * @brief 入力や照合条件を満たさなかった理由の一覧。
     */
    readonly errors: readonly string[] }
    | {
    /**
     * @brief 入力不正・解なし・一意・複数候補を区別する照合結果。
     */
    readonly status: "no_match" }
    | {
    /**
     * @brief 入力不正・解なし・一意・複数候補を区別する照合結果。
     */
    readonly status: "unique";
    /**
     * @brief 一意に確定した図形の対応。
     */
    readonly solution: TheoremMatchSolution }
    | {
    /**
     * @brief 入力不正・解なし・一意・複数候補を区別する照合結果。
     */
    readonly status: "ambiguous";
    /**
     * @brief 複数の対応が残ったときの解の一覧。
     */
    readonly solutions: readonly TheoremMatchSolution[];
    /**
     * @brief 解を区別するため利用者へ求める追加の点の対応。
     */
    readonly pointRequest?: TheoremAdditionalPointRequest };

/**
 * @brief 制約伝播とバックトラックを組み合わせ、相異なる完全解を探索する。
 */
export class TheoremGraphMatcher {
    /**
     * @brief 全探索・最終検査を終えて、失敗・一意・複数解を判定する。最初の解で打ち切らない。
     * @details 最初の完全対応で打ち切らず、最終検査を通った相異なる完全解を集めて数を判定する。未完了の枝は解に数えない。
     * @param input 照合する二つの図形グラフと探索条件。
     * @return 入力不正・解なし・一意・複数候補を区別する照合結果。
     */
    search(input: TheoremMatchingInput): TheoremMatchingResult {
        const errors = validateTheoremMatchingInput(input);
        if (errors.length) return {status: "invalid_input", errors};
        const solutions: TheoremMatchSolution[] = [];
        const seen = new Set<string>();
        for (const state of createTheoremMatchSeeds(input)) this.searchBranch(state, solutions, seen);
        if (solutions.length === 0) return {status: "no_match"};
        if (solutions.length === 1) return {status: "unique", solution: solutions[0]};
        return {status: "ambiguous", solutions: Object.freeze(solutions), pointRequest: createTheoremAdditionalPointRequest(input, solutions)};
    }
    /**
     * @brief 追加された点対応を事前対応へ加え、入力を変更せずに探索し直す。
     * @param input 照合する二つの図形グラフと探索条件。
     * @param additional 追加で固定する点の対応。
     * @return 入力不正・解なし・一意・複数候補を区別する照合結果。
     */
    resume(input: TheoremMatchingInput, additional: TheoremPointPair): TheoremMatchingResult {
        if (!input.graphA.points.includes(additional.theorem) || !input.graphB.points.includes(additional.drawing)) {
            return {status: "invalid_input", errors: ["追加対応には両グラフに含まれる点を指定してください。"]};
        }
        return this.search({...input, anchors: [...input.anchors, {kind: "point", theoremId: additional.theorem.id, drawingId: additional.drawing.id}]});
    }
    /**
     * @brief 対応済み部分の近傍を優先し、残れば非連結成分も含めて候補数最少の対象を選ぶ。
     * @details 対応済みの点や線に接しない成分も探索対象にする。探索中に図形を自動生成しない。
     * @param state 現在の図形対応と候補を保持する探索状態。
     * @return 次に試す図形と対応先候補。取得・生成できない場合はundefined。
     */
    selectBranch(state: TheoremMatchState): TheoremMatchBranch | undefined {
        const branches: {
            /**
             * @brief 未確定の対応を一つ選んだ探索分岐。
             */
            branch: TheoremMatchBranch;
            /**
             * @brief 照合の候補選択で近傍として扱うかどうか。
             */
            nearby: boolean}[] = [];
        const a = state.input.graphA;
        for (const point of a.points) if (!state.pointPairs.has(point)) branches.push({branch: {kind: "point", theorem: point, candidates: state.pointCandidates(point)},
            nearby: a.linesThroughPoint(point).some(
                /**
                 * @brief 条件に一致する要素があるかを判定する。
                 * @param line 処理対象の直線。
                 * @return 条件に一致する要素があるかを表す真偽値。
                 */
                line => state.linePairs.has(line))});
        for (const line of a.lines) if (!state.linePairs.has(line)) branches.push({branch: {kind: "line", theorem: line, candidates: state.lineCandidates(line)},
            nearby: a.pointsOnLine(line).some(
                /**
                 * @brief 条件に一致する要素があるかを判定する。
                 * @param point 対象の点。
                 * @return 条件に一致する要素があるかを表す真偽値。
                 */
                point => state.pointPairs.has(point))});
        branches.sort(
            /**
             * @brief 並べ替えのために二つの要素の順序を比較する。
             * @param x 1番目の比較・演算対象。
             * @param y 2番目の比較・演算対象。
             * @return 計算または取得した数値。
             */
            (x, y) => x.branch.candidates.length - y.branch.candidates.length || Number(y.nearby) - Number(x.nearby));
        return branches[0]?.branch;
    }
    /**
     * @brief 状態をコピーして仮定し、矛盾した枝を捨てる。完全対応だけを検査・重複除去して集める。
     * @param state 現在の図形対応と候補を保持する探索状態。
     * @param solutions 検出した図形対応の解の並び。
     * @param seen 処理済みの候補を識別するキー集合。
     */
    private searchBranch(state: TheoremMatchState, solutions: TheoremMatchSolution[], seen: Set<string>): void {
        if (new TheoremMatchPropagator(state.input).propagate(state) === "conflict") return;
        if (state.isComplete()) {
            const solution = captureSolution(state);
            const key = solutionKey(solution);
            if (!seen.has(key) && validateTheoremMatchSolution(state.input, solution).length === 0) { seen.add(key); solutions.push(solution); }
            return;
        }
        const branch = this.selectBranch(state);
        if (!branch) return;
        for (const candidate of branch.candidates) {
            const child = state.clone();
            const bound = branch.kind === "point" ? child.bindPoint({theorem: branch.theorem, drawing: candidate as Point})
                : child.bindLine({theorem: branch.theorem, drawing: candidate as AbstractLine});
            if (bound !== "conflict") this.searchBranch(child, solutions, seen);
        }
    }
}

/**
 * @brief Object.freeze(Map)ではsetを禁止できないため、変更メソッドを持たないコピーを返す。
 */
class ImmutableMap<K, V> implements ReadonlyMap<K, V> {
    /**
     * @brief 外部から直接変更できない内部の対応表。
     */
    readonly #data: Map<K, V>;
    /**
     * @brief ImmutableMapの初期状態を、定義に必要な引数と参照から設定する。
     * @param entries 初期登録するキーと値の組。
     */
    constructor(entries: Iterable<readonly [K, V]>) { this.#data = new Map(entries); Object.freeze(this); }
    /**
     * @brief 読み取り専用に保持する対応表の要素数を返す。
     * @return 読み取り専用に保持する対応表の要素数。
     */
    get size(): number { return this.#data.size; }
    /**
     * @brief 指定キーに対応する値を返す。
     * @param key 対象の値を引くキー。
     * @return キーに対応する値。取得・生成できない場合はundefined。
     */
    get(key: K): V | undefined { return this.#data.get(key); }
    /**
     * @brief 指定キーが登録されているかを返す。
     * @param key 対象の値を引くキー。
     * @return 指定キーが登録されているかを表す真偽値。
     */
    has(key: K): boolean { return this.#data.has(key); }
    /**
     * @brief キーと値の組を列挙する。
     * @return 対象の要素またはキーと値の組を順に取り出す反復子。
     */
    entries(): MapIterator<[K, V]> { return this.#data.entries(); }
    /**
     * @brief 登録されたキーを列挙する。
     * @return 対象の要素またはキーと値の組を順に取り出す反復子。
     */
    keys(): MapIterator<K> { return this.#data.keys(); }
    /**
     * @brief 登録された値を列挙する。
     * @return 対象の要素またはキーと値の組を順に取り出す反復子。
     */
    values(): MapIterator<V> { return this.#data.values(); }
    /**
     * @brief キーと値の組を順に列挙する。
     * @return 対象の要素またはキーと値の組を順に取り出す反復子。
     */
    [Symbol.iterator](): MapIterator<[K, V]> { return this.entries(); }
    /**
     * @brief 各キーと値を、この読み取り専用の表を渡して処理する。
     * @param callback 各要素に対して呼び出す処理。
     * @param thisArg コールバック呼出時に使うthis。
     */
    forEach(callback:
        /**
         * @brief 呼出元から値を受け取る関数の型を定義する。
         * @param value 判定・変換・設定の対象となる値。
         * @param key 対象の値を引くキー。
         * @param map キーと値の対応表。
         */
        (value: V, key: K, map: ReadonlyMap<K, V>) => void, thisArg?: unknown): void {
        this.#data.forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param value 判定・変換・設定の対象となる値。
             * @param key 対象の値を引くキー。
             */
            (value, key) => callback.call(thisArg, value, key, this));
    }
}

/**
 * @brief 確定状態から直線の向きを補い、外部へ公開する変更不可の解を作る。
 * @param state 現在の図形対応と候補を保持する探索状態。
 * @return 検査済みの完全な図形対応。
 */
function captureSolution(state: TheoremMatchState): TheoremMatchSolution {
    const directions = new Map(state.lineDirections);
    for (const [line, target] of state.linePairs) if (!directions.has(line)) {
        const points = state.input.graphA.pointsOnLine(line);
        let direction: TheoremMatchDirection | undefined;
        for (let i = 0; i < points.length && direction === undefined; i++) for (let j = i + 1; j < points.length; j++) {
            const a = projectionSign(points[j].position.sub(points[i].position), line.e);
            const b = projectionSign(state.pointPairs.get(points[j])!.position.sub(state.pointPairs.get(points[i])!.position), target.e);
            if (a && b) { direction = a * b as TheoremMatchDirection; break; }
        }
        directions.set(line, direction ?? state.input.order.displayLineDirection(line, target) ?? 1);
    }
    return Object.freeze({pointPairs: new ImmutableMap(state.pointPairs), linePairs: new ImmutableMap(state.linePairs), lineDirections: new ImmutableMap(directions),
        rayPairs: Object.freeze([...state.rayPairs]), anglePairs: new ImmutableMap(state.anglePairs), lengthPairs: new ImmutableMap(state.lengthPairs)});
}

/**
 * @brief IDで整列した対応の文字列表現を返し、同じ解の重複を見分ける。
 * @param solution 検査または表示する一つの図形対応の解。
 * @return 生成または取得した文字列。
 */
function solutionKey(solution: TheoremMatchSolution): string {
    return JSON.stringify([solution.pointPairs, solution.linePairs, solution.anglePairs, solution.lengthPairs].map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param pairs 確定済みの一対一対応。
         * @return 処理対象の要素を並べた配列。
         */
        pairs =>
        [...pairs].map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param arg1 列挙したキーと値、または添字と要素の組。
             * @return 生成または取得した文字列の配列。
             */
            ([a, b]) => [a.id, b.id]).sort(
            /**
             * @brief 並べ替えのために二つの要素の順序を比較する。
             * @param x 1番目の比較・演算対象。
             * @param y 2番目の比較・演算対象。
             * @return 計算または取得した数値。
             */
            (x, y) => x[0].localeCompare(y[0]))));
}

/**
 * @brief 複数解の点・線を色で示し、追加の点対応を受け取る表示接続。
 */
export class TheoremMatchingPresenter {
    /**
     * @brief 照合結果を強調する前の図形の表示モード。
     */
    private readonly savedModes = new Map<Shape, ShapeMode>();
    /**
     * @brief 対象の寿命が終わるとイベントや待機を解除する制御器。
     */
    private readonly lifetime = new AbortController();
    /**
     * @brief 待機中の追加点の選択要求を終了する処理。
     */
    private cancelRequest?: () => void;
    /**
     * @brief 終了処理が済んでいるかどうか。
     */
    private disposed = false;
    /**
     * @brief 選択モードだけを一時変更する。図形の色プロパティ・関係・操作履歴は変更しない。
     * @param theoremEnv 対応元となる定理側の環境。
     * @param drawingEnv 対応先となる通常作図側の環境。
     */
    constructor(
        /**
         * @brief 対応元となる定理側の環境。
         */
         readonly theoremEnv: Env,
        /**
         * @brief 対応先となる通常作図側の環境。
         */
         readonly drawingEnv: Env) {
        if (theoremEnv === drawingEnv) throw new Error("定理と作図には別のEnvが必要です。");
        for (const env of [theoremEnv, drawingEnv]) env.lifetime.signal.addEventListener("abort",
            /**
             * @brief 表示用イベント接続を破棄する。
             */
            () => this.dispose(), {signal: this.lifetime.signal});
    }
    /**
     * @brief 完全解の点・線の対応を色で示す。未完了の探索枝は表示対象の解に含めない。
     * @param solutions 検出した図形対応の解の並び。
     */
    showSolutions(solutions: readonly TheoremMatchSolution[]): void {
        this.clear();
        if (this.disposed || !solutions.length) return;
        const colors = [ShapeMode.depend, ShapeMode.depend1, ShapeMode.depend2, ShapeMode.target1, ShapeMode.target2];
        let index = 0;
        for (const pairs of [solutions[0].pointPairs, solutions[0].linePairs]) for (const [source, target] of pairs) {
            const common = solutions.every(
                /**
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param solution 検査または表示する一つの図形対応の解。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                solution => source instanceof Point ? solution.pointPairs.get(source) === target : solution.linePairs.get(source) === target);
            if (common) { const mode = colors[index++ % colors.length]; this.highlight(source, mode); this.highlight(target, mode); }
        }
    }
    /**
     * @brief GAの対象点とGB候補を強調し、クリックで追加の点対応を受け取る。取消はundefined。
     * @param request 探索を進めるために利用者へ求める追加の点対応。
     * @return 非同期処理の完了時に得られる、定理側と作図側の点の組。取得・生成できない場合はundefined。
     */
    requestPointPair(request: TheoremAdditionalPointRequest): Promise<TheoremPointPair | undefined> {
        this.cancelRequest?.();
        if (this.disposed || this.theoremEnv.disposed || this.drawingEnv.disposed) return Promise.resolve(undefined);
        this.highlight(request.theorem, ShapeMode.target);
        request.drawingCandidates.forEach(
            /**
             * @brief 対象の強調表示を指定した状態へ切り替える。
             * @param point 対象の点。
             */
            point => this.highlight(point, ShapeMode.target1));
        return new Promise(
            /**
             * @brief 非同期処理を開始し、完了または失敗をPromiseへ通知する。
             * @param resolve コールバックに渡された対象の要素。
             */
            resolve => {
            const events = new AbortController(), canvas = this.drawingEnv.view.canvas;
            /**
             * @brief 追加点の選択イベントを解除し、選択した対応または取消を待機元へ返す。
             * @param drawing 作図側で対応する点。
             */
            const finish = (drawing?: Point): void => {
                events.abort(); this.cancelRequest = undefined;
                resolve(drawing ? {theorem: request.theorem, drawing} : undefined);
            };
            this.cancelRequest =
                /**
                 * @brief cancelRequestイベントに応じた処理を実行する。
                 */
                () => finish();
            canvas.addEventListener("pointerdown",
                /**
                 * @brief 通知されたイベントに応じて画面または状態を更新する。
                 * @param event 操作位置や入力内容を持つイベント。
                 */
                event => { event.stopImmediatePropagation(); }, {capture: true, signal: events.signal});
            canvas.addEventListener("pointerup",
                /**
                 * @brief 通知されたイベントに応じて画面または状態を更新する。
                 * @param event 操作位置や入力内容を持つイベント。
                 */
                event => {
                event.preventDefault(); event.stopImmediatePropagation();
                if (event.button !== 0 || !event.isPrimary) return;
                const position = this.drawingEnv.view.getPositionInCanvas(event);
                const drawing = request.drawingCandidates.find(
                    /**
                     * @brief 検索条件に一致する要素を判定する。
                     * @param point 対象の点。
                     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                     */
                    point => this.drawingEnv.view.allShapes().includes(point) && point.isNear(position));
                if (drawing) finish(drawing);
            }, {capture: true, signal: events.signal});
            window.addEventListener("keydown",
                /**
                 * @brief 通知されたイベントに応じて画面または状態を更新する。
                 * @param event 操作位置や入力内容を持つイベント。
                 */
                event => {
                if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); finish(); }
            }, {capture: true, signal: events.signal});
        });
    }
    /**
     * @brief 色と一時的なクリック選択を元に戻す。
     */
    clear(): void {
        this.cancelRequest?.();
        for (const [shape, mode] of this.savedModes) if (shape.env.idMap.get(shape.id) === shape) shape.setMode(mode);
        this.savedModes.clear();
        for (const env of [this.theoremEnv, this.drawingEnv]) if (env.view) env.view.dirty = true;
    }
    /**
     * @brief 表示用イベント接続を破棄する。両Env自体は破棄しない。
     */
    dispose(): void { this.clear(); this.disposed = true; this.lifetime.abort(); }
    /**
     * @brief 対象の強調表示を指定した状態へ切り替える。
     * @param shape 処理対象の図形。
     * @param mode 図形の選択・強調表示の状態。
     */
    private highlight(shape: Shape, mode: ShapeMode): void {
        if (!this.savedModes.has(shape)) this.savedModes.set(shape, shape.mode);
        shape.setMode(mode); shape.env.view.dirty = true;
    }
}

/**
 * @brief Env内の既存図形から、対象となる点・線・角度・寸法記号と逆引きを取り出す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @return 登録済み図形と接続の逆引き索引。
 */
export function createTheoremMatchingGraph(env: Env): TheoremMatchingGraph {
    const shapes = env.view.allShapes();
    return new TheoremMatchingGraph(env, shapes.filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param shape 処理対象の図形。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        (shape): shape is Point => shape instanceof Point),
        shapes.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param shape 処理対象の図形。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            (shape): shape is AbstractLine => shape instanceof AbstractLine),
        shapes.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param shape 処理対象の図形。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            (shape): shape is Angle => shape instanceof Angle),
        shapes.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param shape 処理対象の図形。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            (shape): shape is LengthSymbol => shape instanceof LengthSymbol));
}

/**
 * @brief 所属・事前対応の種類と単射・表示変換・構成要素を、探索失敗と区別して検査する。
 * @param input 照合する二つの図形グラフと探索条件。
 * @return 生成または取得した文字列の配列。
 */
export function validateTheoremMatchingInput(input: TheoremMatchingInput): readonly string[] {
    const errors: string[] = [], {graphA: a, graphB: b, order} = input;
    if (a.env === b.env) errors.push("定理と作図には別のEnvが必要です。");
    if (!validTransform(order.theoremTransform) || !validTransform(order.drawingTransform)) errors.push("表示変換が不正です。");
    for (const graph of [a, b]) {
        if (graph.env.disposed || !graph.env.view) { errors.push("閉じた作図は探索できません。"); continue; }
        const live = new Set(graph.env.view.allShapes());
        for (const shape of [...graph.points, ...graph.lines, ...graph.angles, ...graph.lengthSymbols]) {
            if (shape.env !== graph.env || graph.env.idMap.get(shape.id) !== shape || !live.has(shape)) errors.push(`図形[${shape.id}]は現在の作図にありません。`);
        }
        for (const point of graph.points) {
            if (![point.position.x, point.position.y].every(Number.isFinite)) errors.push(`点[${point.id}]の位置が不正です。`);
            const current = [...graph.env.relations.pointOnLines.get(point) ?? []].filter(
                /**
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param line 処理対象の直線。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                line => graph.lines.includes(line));
            const saved = graph.linesThroughPoint(point);
            if (current.length !== saved.length || current.some(
                /**
                 * @brief 条件に一致する要素があるかを判定する。
                 * @param line 処理対象の直線。
                 * @return 条件に一致する要素があるかを表す真偽値。
                 */
                line => !saved.includes(line))) errors.push("点と線の結合が変更されています。グラフを取得し直してください。");
        }
        for (const line of graph.lines) if (![line.e.x, line.e.y].every(Number.isFinite) || line.e.len2() === 0) errors.push(`線[${line.id}]の方向が不正です。`);
        for (const angle of graph.angles) {
            if (!graph.points.includes(angle.intersection) || !graph.lines.includes(angle.lineA) || !graph.lines.includes(angle.lineB)
                || !graph.pointsOnLine(angle.lineA).includes(angle.intersection) || !graph.pointsOnLine(angle.lineB).includes(angle.intersection)
                || ![1, -1].includes(angle.directionA) || ![1, -1].includes(angle.directionB)) errors.push(`角度[${angle.id}]の構成要素がグラフにありません。`);
        }
        for (const length of graph.lengthSymbols) if (!graph.points.includes(length.pointA) || !graph.points.includes(length.pointB) || length.pointA === length.pointB) errors.push(`寸法記号[${length.id}]の端点が不正です。`);
    }
    const forward = new Map<string, string>(), reverse = new Map<string, string>();
    for (const anchor of input.anchors) {
        const sources = anchor.kind === "point" ? a.points : anchor.kind === "angle" ? a.angles : anchor.kind === "length_symbol" ? a.lengthSymbols : [];
        const targets = anchor.kind === "point" ? b.points : anchor.kind === "angle" ? b.angles : anchor.kind === "length_symbol" ? b.lengthSymbols : [];
        if (!sources.some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param shape 処理対象の図形。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            shape => shape.id === anchor.theoremId) || !targets.some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param shape 処理対象の図形。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            shape => shape.id === anchor.drawingId)) errors.push("事前対応の図形の種類または所属が不正です。");
        if (forward.has(anchor.theoremId) && forward.get(anchor.theoremId) !== anchor.drawingId
            || reverse.has(anchor.drawingId) && reverse.get(anchor.drawingId) !== anchor.theoremId) errors.push("事前対応が単射になっていません。");
        forward.set(anchor.theoremId, anchor.drawingId); reverse.set(anchor.drawingId, anchor.theoremId);
    }
    return Object.freeze([...new Set(errors)]);
}

/**
 * @brief 角度と寸法の構成要素を展開した初期枝を作る。確定済みの大域的向きは分岐しない。
 * @param input 照合する二つの図形グラフと探索条件。
 * @return 図形対応と残る候補を保持する探索状態の配列。
 */
export function createTheoremMatchSeeds(input: TheoremMatchingInput): readonly TheoremMatchState[] {
    if (validateTheoremMatchingInput(input).length) return [];
    const propagator = new TheoremMatchPropagator(input), initial = new TheoremMatchState(input);
    if (propagator.propagate(initial) === "conflict") return [];
    let states = [initial];
    // 未指定の角度・寸法も同じ種類の候補から選ぶ。構成要素の候補は一組として枝に保存する。
    for (const source of [...input.graphA.angles, ...input.graphA.lengthSymbols]) {
        const next: TheoremMatchState[] = [];
        const isAngle = input.graphA.angles.includes(source as Angle);
        const anchor = input.anchors.find(
            /**
             * @brief 検索条件に一致する要素を判定する。
             * @param pair 定理側と作図側の図形の対応。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            pair => pair.theoremId === source.id);
        const targets = isAngle ? input.graphB.angles : input.graphB.lengthSymbols;
        for (const state of states) for (const target of targets) {
            if (anchor && anchor.drawingId !== target.id) continue;
            const seeds = isAngle ? input.order.angleSeeds({theorem: source as Angle, drawing: target as Angle}, state)
                : input.order.lengthSeeds({theorem: source as LengthSymbol, drawing: target as LengthSymbol}, state);
            for (const seed of seeds) {
                const child = state.clone();
                if (child.bindSeed(seed) !== "conflict" && propagator.propagate(child) !== "conflict") next.push(child);
            }
        }
        states = next;
        if (states.length === 0) break;
    }
    return states;
}

/**
 * @brief 単射・全GA対象の対応・結合・順序・角の腕・寸法端点・事前対応を探索とは独立に検査する。
 * @param input 照合する二つの図形グラフと探索条件。
 * @param solution 検査または表示する一つの図形対応の解。
 * @return 生成または取得した文字列の配列。
 */
export function validateTheoremMatchSolution(input: TheoremMatchingInput, solution: TheoremMatchSolution): readonly string[] {
    const errors = [...validateTheoremMatchingInput(input)];
    if (errors.length) return errors;
    const {graphA: a, graphB: b, order} = input;
    /**
     * @brief 対応が定理側の全要素を過不足なく含み、作図側の要素へ一対一で写るかを検査する。
     * @param pairs 確定済みの一対一対応。
     * @param sources 対応元の候補の並び。
     * @param targets 対応先の候補の並び。
     */
    const checkPairs = <T>(pairs: ReadonlyMap<T, T>, sources: readonly T[], targets: readonly T[]): void => {
        if (pairs.size !== sources.length || sources.some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param source コールバックに渡された対象の要素。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            source => !pairs.has(source)) || [...pairs.keys()].some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param source コールバックに渡された対象の要素。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            source => !sources.includes(source))
            || [...pairs.values()].some(
                /**
                 * @brief 条件に一致する要素があるかを判定する。
                 * @param target 検索・変形・対応付けの対象。
                 * @return 条件に一致する要素があるかを表す真偽値。
                 */
                target => !targets.includes(target)) || new Set(pairs.values()).size !== pairs.size) errors.push("全図形の単射対応が成立していません。");
    };
    checkPairs(solution.pointPairs, a.points, b.points); checkPairs(solution.linePairs, a.lines, b.lines);
    checkPairs(solution.anglePairs, a.angles, b.angles); checkPairs(solution.lengthPairs, a.lengthSymbols, b.lengthSymbols);
    if (errors.length) return errors;
    if (solution.lineDirections.size !== a.lines.length || [...solution.lineDirections].some(
        /**
         * @brief 条件に一致する要素があるかを判定する。
         * @param arg1 列挙したキーと値、または添字と要素の組。
         * @return 条件に一致する要素があるかを表す真偽値。
         */
        ([line, direction]) => !a.lines.includes(line) || ![1, -1].includes(direction))) errors.push("線の対応方向が不正です。");
    const state = new TheoremMatchState(input);
    for (const [theorem, drawing] of solution.pointPairs) if (state.bindPoint({theorem, drawing}) === "conflict") errors.push("点の対応が矛盾しています。");
    for (const [theorem, drawing] of solution.linePairs) if (state.bindLine({theorem, drawing, direction: solution.lineDirections.get(theorem)}) === "conflict") errors.push("線の対応が矛盾しています。");
    for (const [line, target] of solution.linePairs) {
        for (const point of a.pointsOnLine(line)) if (!b.pointsOnLine(target).includes(solution.pointPairs.get(point)!)) errors.push("点と線の結合が保存されていません。");
        if (!order.pointOrderCompatible({theorem: line, drawing: target, direction: solution.lineDirections.get(line)}, state)) errors.push("直線上の点の順序が保存されていません。");
    }
    for (const [theorem, drawing] of solution.pointPairs) if (!order.lineOrderCompatible({theorem, drawing}, state)) errors.push("点を通る線の順序が保存されていません。");
    for (const ray of solution.rayPairs) if (state.bindRay(ray) === "conflict" || !order.rayOrderCompatible(ray, state)) errors.push("半直線の対応が矛盾しています。");
    for (const [theorem, drawing] of solution.anglePairs) {
        const x = angleRays(theorem), y = [...angleRays(drawing)];
        if (order.orientationSign === -1) y.reverse();
        if (solution.pointPairs.get(theorem.intersection) !== drawing.intersection) errors.push("角度の交点が対応していません。");
        for (let i = 0; i < 2; i++) {
            if (solution.linePairs.get(x[i].line) !== y[i].line || solution.lineDirections.get(x[i].line)! * x[i].direction !== y[i].direction
                || !solution.rayPairs.some(
                    /**
                     * @brief 条件に一致する要素があるかを判定する。
                     * @param pair 定理側と作図側の図形の対応。
                     * @return 条件に一致する要素があるかを表す真偽値。
                     */
                    pair => pair.theorem.vertex === x[i].vertex && pair.theorem.line === x[i].line && pair.theorem.direction === x[i].direction
                    && pair.drawing.vertex === y[i].vertex && pair.drawing.line === y[i].line && pair.drawing.direction === y[i].direction)) errors.push("角度の腕が対応していません。");
        }
        if (!sameRayTurn(vector(order.theoremTransform, x[0].line.e.mul(x[0].direction)), vector(order.theoremTransform, x[1].line.e.mul(x[1].direction)),
            vector(order.drawingTransform, y[0].line.e.mul(y[0].direction)), vector(order.drawingTransform, y[1].line.e.mul(y[1].direction)))) errors.push("角度の内側が保存されていません。");
    }
    for (const [theorem, drawing] of solution.lengthPairs) {
        const p = solution.pointPairs.get(theorem.pointA)!, q = solution.pointPairs.get(theorem.pointB)!;
        if (!(p === drawing.pointA && q === drawing.pointB || p === drawing.pointB && q === drawing.pointA)) errors.push("寸法記号の両端点が対応していません。");
    }
    for (const anchor of input.anchors) {
        const pairs = anchor.kind === "point" ? solution.pointPairs : anchor.kind === "angle" ? solution.anglePairs : solution.lengthPairs;
        if (![...pairs].some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param arg1 列挙したキーと値、または添字と要素の組。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            ([source, target]) => source.id === anchor.theoremId && target.id === anchor.drawingId)) errors.push("事前対応が保存されていません。");
    }
    return Object.freeze([...new Set(errors)]);
}

/**
 * @brief 相異なる完全解で対応先が変わる点を選ぶ。点の追加指定で区別できるものがなければundefined。
 * @details 点の対応が全解で同じ場合は、点の追加指定だけでは曖昧さを解消できない。
 * @param input 照合する二つの図形グラフと探索条件。
 * @param solutions 検出した図形対応の解の並び。
 * @return 解を区別するために必要な追加の点対応。取得・生成できない場合はundefined。
 */
export function createTheoremAdditionalPointRequest(input: TheoremMatchingInput, solutions: readonly TheoremMatchSolution[]): TheoremAdditionalPointRequest | undefined {
    if (solutions.length < 2) return undefined;
    const seeds = createTheoremMatchSeeds(input), propagator = new TheoremMatchPropagator(input);
    const before = commonBindingCount(seeds);
    let best: TheoremAdditionalPointRequest | undefined, bestScore = -1;
    for (const theorem of input.graphA.points) {
        const drawingCandidates = [...new Set(solutions.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param solution 検査または表示する一つの図形対応の解。
             * @return 対象の点。
             */
            solution => solution.pointPairs.get(theorem)!))];
        if (drawingCandidates.length < 2) continue;
        let score = 0;
        for (const drawing of drawingCandidates) {
            const survivors: TheoremMatchState[] = [];
            for (const seed of seeds) {
                const trial = seed.clone();
                if (trial.bindPoint({theorem, drawing}) === "conflict" || propagator.propagate(trial) === "conflict") continue;
                survivors.push(trial);
            }
            if (survivors.length) score += commonBindingCount(survivors) - before;
        }
        score /= drawingCandidates.length;
        if (score > bestScore || score === bestScore && drawingCandidates.length < (best?.drawingCandidates.length ?? Infinity)) {
            best = Object.freeze({theorem, drawingCandidates: Object.freeze(drawingCandidates)}); bestScore = score;
        }
    }
    return best;
}

/**
 * @brief 構成要素の候補枝をまたいで同じ対応だけを、確定した図形として数える。
 * @param states 比較する探索状態の並び。
 * @return 計算または取得した数値。
 */
function commonBindingCount(states: readonly TheoremMatchState[]): number {
    if (!states.length) return 0;
    /**
     * @brief 複数の候補解で共通する対応の数を返す。
     * @param maps 比較する対応表の並び。
     * @return 複数の候補解で共通する対応の数。
     */
    const count = <T>(maps: readonly ReadonlyMap<T, T>[]): number => [...maps[0]].filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param arg1 列挙したキーと値、または添字と要素の組。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        ([a, b]) => maps.every(
        /**
         * @brief 各要素が共通条件を満たすかを判定する。
         * @param map キーと値の対応表。
         * @return 各要素が共通条件を満たすかを表す真偽値。
         */
        map => map.get(a) === b)).length;
    return count(states.map(
        /**
         * @brief 現在確定している定理側から作図側への点の対応を返すを取り出す。
         * @param state 現在の図形対応と候補を保持する探索状態。
         * @return 現在確定している定理側から作図側への点の対応。
         */
        state => state.pointPairs)) + count(states.map(
        /**
         * @brief 現在確定している定理側から作図側への直線の対応を返すを取り出す。
         * @param state 現在の図形対応と候補を保持する探索状態。
         * @return 現在確定している定理側から作図側への直線の対応。
         */
        state => state.linePairs))
        + count(states.map(
            /**
             * @brief 現在確定している角の対応を返すを取り出す。
             * @param state 現在の図形対応と候補を保持する探索状態。
             * @return 対象のキーと値を組み合わせた対応表。
             */
            state => state.anglePairs)) + count(states.map(
            /**
             * @brief 現在確定している寸法記号の対応を返すを取り出す。
             * @param state 現在の図形対応と候補を保持する探索状態。
             * @return 対象のキーと値を組み合わせた対応表。
             */
            state => state.lengthPairs));
}
