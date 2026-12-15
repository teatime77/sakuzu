/**
 * ユーザーが表示の向きを確定した後の、GAからGBへの結合グラフ対応探索。
 * 登録済み図形の読取用グラフだけを実装し、順序判定・探索・画面接続・定理適用は宣言に留める。
 *
 * アルゴリズム上の補足:
 * - 既存の反転・回転はCSSの表示変換なので、その確定済み変換を順序判定へ渡す。
 *   探索中に大域的な鏡映を選び直さない。lineA/B・pointA/Bの作成順を表示順とはみなさない。
 * - 半直線は交点・支持線・向きで指定し、LinePairsだけで向きを失わないようRayPairsも保持する。
 * - 既に対応済みの交点・結線も毎回整合性を確認する。候補は単射・既知の全結合・順序で絞る。
 * - GBの余分な図形は許す。点順序は対応する点の部分列、点を通る線は巡回順序で比較する。
 * - 既存モデルでは2点を通る線オブジェクトが複数あり得る。交点・結線の検索結果は集合で扱う。
 * - 対応済みの点や線に接しない成分も候補を選んで探索する。探索中に図形を自動生成しない。
 * - 最初の完全対応で全探索を終了せず、最終検査を通った相異なる完全解を集めて解の数を判定する。
 *   未完了の枝は解とは数えない。点の対応が全解で同じなら、点の追加指定だけでは曖昧さを解消できない。
 */
import type { Vec2 } from "@i18n";
import { Angle, LengthSymbol } from "../dimension_symbol";
import type { CanvasDisplayTransform } from "../canvas_coordinates";
import type { Env } from "../env";
import { AbstractLine, Point } from "../shape";
import type { TheoremCorrespondence } from "./theorem_correspondence";

/** 一つの線の基準方向に対する半直線の向き。異なる線の符号をそのまま比較しない。 */
export type TheoremMatchDirection = 1 | -1;

/** 点と線の対応集合。GAとGBには別のEnvのオブジェクトを使う。 */
export type PointPairs = ReadonlyMap<Point, Point>;
export type LinePairs = ReadonlyMap<AbstractLine, AbstractLine>;

/** 単射の一組。逆向きのMapでもGB側の重複使用を検査する。 */
export interface TheoremPointPair { readonly theorem: Point; readonly drawing: Point; }

/** directionはGAの正方向がGBの正方向・負方向のどちらへ対応するか。未確定なら省略する。 */
export interface TheoremLinePair {
    readonly theorem: AbstractLine;
    readonly drawing: AbstractLine;
    readonly direction?: TheoremMatchDirection;
}

/** 角度の腕。端点のない半直線も、交点と既存支持線で表せる。 */
export interface TheoremMatchRay {
    readonly vertex: Point;
    readonly line: AbstractLine;
    readonly direction: TheoremMatchDirection;
}

/** 同じ支持線でも反対側の半直線と取り違えないための対応。 */
export interface TheoremRayPair { readonly theorem: TheoremMatchRay; readonly drawing: TheoremMatchRay; }
export interface TheoremAnglePair { readonly theorem: Angle; readonly drawing: Angle; }
export interface TheoremLengthPair { readonly theorem: LengthSymbol; readonly drawing: LengthSymbol; }

/** [a,b,c,d,e,f]で(x,y)を(ax+cy+e,bx+dy+f)へ移す、モデル座標から表示座標への変換。 */
export type TheoremMatchDisplayTransform = CanvasDisplayTransform;

const noGraphItems = Object.freeze([]);

/** 登録済み図形の集合と逆引き。座標上で交わるだけの場所に点を作らない。 */
export class TheoremMatchingGraph {
    /** このグラフの所属。対応先のEnvとは分離する。 */
    readonly env: Env;
    /** GAではすべて対応させる対象。GBではこの集合内から単射を選ぶ。 */
    readonly points: readonly Point[];
    /** 同一直線上の線分など、別オブジェクトを無断で同一ノードへ統合しない。 */
    readonly lines: readonly AbstractLine[];
    /** 交点・2本の支持線・腕の順を持つ既存の角度。 */
    readonly angles: readonly Angle[];
    /** 2端点を持つ既存の寸法記号。 */
    readonly lengthSymbols: readonly LengthSymbol[];
    private readonly pointLines = new Map<Point, readonly AbstractLine[]>();
    private readonly linePoints = new Map<AbstractLine, readonly Point[]>();
    /** 対象集合を固定し、登録済みの点と線の結合関係の逆引きを用意する。 */
    constructor(env: Env, points: readonly Point[], lines: readonly AbstractLine[], angles: readonly Angle[], lengthSymbols: readonly LengthSymbol[]) {
        const live = new Set(env.view?.allShapes());
        if (env.disposed || !env.view || [...points, ...lines, ...angles, ...lengthSymbols].some(shape =>
            shape.env !== env || env.idMap.get(shape.id) !== shape || !live.has(shape))) {
            throw new Error("現在の作図に属する図形だけを指定してください。");
        }
        this.env = env;
        this.points = Object.freeze([...new Set(points)]);
        this.lines = Object.freeze([...new Set(lines)]);
        this.angles = Object.freeze([...new Set(angles)]);
        this.lengthSymbols = Object.freeze([...new Set(lengthSymbols)]);
        const lineSet = new Set(this.lines);
        const linePoints = new Map(this.lines.map(line => [line, [] as Point[]]));
        for (const point of this.points) {
            const registered = env.relations.pointOnLines.get(point);
            const incident = registered ? [...registered].filter(line => lineSet.has(line)) : [];
            this.pointLines.set(point, Object.freeze(incident));
            for (const line of incident) linePoints.get(line)!.push(point);
        }
        for (const [line, incident] of linePoints) this.linePoints.set(line, Object.freeze(incident));
    }
    /** 対象集合に含まれる、その線上の登録済み点を返す。 */
    pointsOnLine(line: AbstractLine): readonly Point[] { return this.linePoints.get(line) ?? noGraphItems; }
    /** 対象集合に含まれる、その点を通る登録済み線を返す。 */
    linesThroughPoint(point: Point): readonly AbstractLine[] { return this.pointLines.get(point) ?? noGraphItems; }
    /** 両点を通る登録済み線の集合。0件・1件・複数件を区別する。 */
    linesThroughPoints(a: Point, b: Point): readonly AbstractLine[] {
        const other = new Set(this.linesThroughPoint(b));
        return Object.freeze(this.linesThroughPoint(a).filter(line => other.has(line)));
    }
    /** 両線に属する登録済み点の集合。数値交点の生成は行わない。 */
    intersections(a: AbstractLine, b: AbstractLine): readonly Point[] {
        const other = new Set(this.pointsOnLine(b));
        return Object.freeze(this.pointsOnLine(a).filter(point => other.has(point)));
    }
    /** 登録済みの結合と射影の符号で、交点を含む指定半直線上の点かを確認する。 */
    isPointOnRay(point: Point, ray: TheoremMatchRay): boolean {
        const incident = this.pointsOnLine(ray.line);
        if (!incident.includes(point) || !incident.includes(ray.vertex) || !(ray.line.e.len2() > 0)) return false;
        const projection = point.position.sub(ray.vertex.position).dot(ray.line.e) * ray.direction;
        return Number.isFinite(projection) && projection >= 0;
    }
}

/** 腕の入れ替えや端点の組を、一体として試行するための初期対応候補。 */
export interface TheoremMatchSeedAlternative {
    readonly pointPairs: readonly TheoremPointPair[];
    readonly linePairs: readonly TheoremLinePair[];
    readonly rayPairs: readonly TheoremRayPair[];
}

/**
 * 確定済みの表示向きに基づく順序規則。変換は探索開始時のコピーを保持する。
 * 大域的な反転の候補は生成しない。構成要素の順が未指定の場合だけ局所候補を残す。
 */
export declare class TheoremMatchingOrder {
    /** GAの確定済み表示変換。CSSだけの反転もこの値へ反映する。 */
    readonly theoremTransform: TheoremMatchDisplayTransform;
    /** GBの表示変換。線の内部の基準方向とは区別する。 */
    readonly drawingTransform: TheoremMatchDisplayTransform;
    /** 2つの変換から一意に決まる向きの符号。探索中に符号を選び直さない。 */
    readonly orientationSign: TheoremMatchDirection;
    /** 有限で非退化な表示変換をコピーする。 */
    constructor(theoremTransform: TheoremMatchDisplayTransform, drawingTransform: TheoremMatchDisplayTransform);
    /** GAの位置を固定済みの表示座標へ移す。 */
    theoremPosition(position: Vec2): Vec2;
    /** GBの位置を表示座標へ移す。 */
    drawingPosition(position: Vec2): Vec2;
    /**
     * 角の交点・2本の支持線・2本の半直線を同時に対応付ける候補。
     * 腕の対応が表示順と既知対応で決まれば1件。未指定なら同順・逆順を整合する範囲で保持する。
     */
    angleSeeds(pair: TheoremAnglePair, state: TheoremMatchState): readonly TheoremMatchSeedAlternative[];
    /** 端点の対応が決まれば1件。未指定なら2端点を同時に入れ替えた候補を保持する。 */
    lengthSeeds(pair: TheoremLengthPair, state: TheoremMatchState): readonly TheoremMatchSeedAlternative[];
    /** 線の対応方向と既知の点対応で、GBの余分な点を許した順序保存を確認する。 */
    pointOrderCompatible(pair: TheoremLinePair, state: TheoremMatchState): boolean;
    /** 線の巡回順序を確認する。開始位置の巡回シフトとGB側の余分な線を許す。 */
    lineOrderCompatible(pair: TheoremPointPair, state: TheoremMatchState): boolean;
    /** 角の腕に対する同じ側・反対側の関係を、既知の点対応について確認する。 */
    rayOrderCompatible(pair: TheoremRayPair, state: TheoremMatchState): boolean;
}

/** 事前指定のID対応は既存の定理ブラウザーと共通の形式で受け取る。 */
export interface TheoremMatchingInput {
    readonly graphA: TheoremMatchingGraph;
    readonly graphB: TheoremMatchingGraph;
    readonly anchors: readonly TheoremCorrespondence[];
    readonly order: TheoremMatchingOrder;
}

/** 変更なしと、新たな確定・候補削除と、矛盾を区別する。 */
export type TheoremMatchChange = "unchanged" | "changed" | "conflict";

/** 枝ごとの対応集合と候補集合。図形・Envの関係集合は書き換えない。 */
export declare class TheoremMatchState {
    /** 読取専用の探索入力。 */
    readonly input: TheoremMatchingInput;
    /** 現在確定している点の単射。 */
    readonly pointPairs: PointPairs;
    /** 現在確定している線の単射。 */
    readonly linePairs: LinePairs;
    /** 既知の線の対応方向。未確定の線には値を置かない。 */
    readonly lineDirections: ReadonlyMap<AbstractLine, TheoremMatchDirection>;
    /** 角度の対応から確定・仮定した半直線の対応。 */
    readonly rayPairs: readonly TheoremRayPair[];
    /** GB側の点が複数のGA側の点に使われることを防ぐ逆引き。 */
    private reversePoints: Map<Point, Point>;
    /** GB側の線の重複使用を防ぐ逆引き。 */
    private reverseLines: Map<AbstractLine, AbstractLine>;
    /** 制約で削除していく点候補。 */
    private pointDomains: Map<Point, Set<Point>>;
    /** 制約で削除していく線候補。 */
    private lineDomains: Map<AbstractLine, Set<AbstractLine>>;
    /** 同じ種類の登録済み図形から候補を作り、点の事前対応を反映する。 */
    constructor(input: TheoremMatchingInput);
    /** 枝の対応・候補集合を独立してコピーする。図形オブジェクト自体は複製しない。 */
    clone(): TheoremMatchState;
    /** 既存対応との一致・逆方向の重複使用も検査して点を確定する。 */
    bindPoint(pair: TheoremPointPair): TheoremMatchChange;
    /** 既存対応との一致・単射・既知の方向の整合を検査して線を確定する。 */
    bindLine(pair: TheoremLinePair): TheoremMatchChange;
    /** 交点・支持線の対応と半直線の向きの整合を検査して追加する。 */
    bindRay(pair: TheoremRayPair): TheoremMatchChange;
    /** コピーした枝へ構成要素を同時に反映する。失敗した枝は破棄し、親の枝は変更しない。 */
    bindSeed(seed: TheoremMatchSeedAlternative): TheoremMatchChange;
    /** 既知の全対応と両立する点候補を返す。 */
    pointCandidates(point: Point): readonly Point[];
    /** 既知の全対応と両立する線候補を返す。 */
    lineCandidates(line: AbstractLine): readonly AbstractLine[];
    /** 点の候補を制限し、空集合はconflict、一候補は対応確定へつなげる。 */
    restrictPoints(point: Point, allowed: readonly Point[]): TheoremMatchChange;
    /** 線の候補を制限する。候補数とGB上の未対応要素の総数を混同しない。 */
    restrictLines(line: AbstractLine, allowed: readonly AbstractLine[]): TheoremMatchChange;
    /** GAの全点・全線が対応済みかを返す。これだけでは最終検査の成功を意味しない。 */
    isComplete(): boolean;
}

/** 候補が複数のときに分岐する対象。孤立・非連結成分の対象も選べる。 */
export type TheoremMatchBranch =
    | { readonly kind: "point"; readonly theorem: Point; readonly candidates: readonly Point[] }
    | { readonly kind: "line"; readonly theorem: AbstractLine; readonly candidates: readonly AbstractLine[] };

/** 対応の追加・候補削除がなくなるまで、結合と順序の制約を伝播する。 */
export declare class TheoremMatchPropagator {
    /** 判定する2つのグラフと、確定済み向き・事前対応。 */
    readonly input: TheoremMatchingInput;
    /** 数値的な図形生成をせず、既存の逆引きだけを使う。 */
    constructor(input: TheoremMatchingInput);
    /** 固定点まで反復する。conflictの場合はその枝を破棄する。 */
    propagate(state: TheoremMatchState): "stable" | "conflict";
    /** 対応済み2線のGA交点について、GBの登録済み交点を候補にする。既対応の交点も照合する。 */
    propagateIntersections(state: TheoremMatchState): TheoremMatchChange;
    /** 対応済み2点のGA結線について、GBの登録済み結線を候補にする。複数線は候補として残す。 */
    propagateJoiningLines(state: TheoremMatchState): TheoremMatchChange;
    /** 対応する線上の点候補を、単射・他の所属線・点順序・半直線関係で絞る。 */
    propagatePointsOnLines(state: TheoremMatchState): TheoremMatchChange;
    /** 対応する点を通る線候補を、単射・他の所属点・巡回順序で絞る。 */
    propagateLinesThroughPoints(state: TheoremMatchState): TheoremMatchChange;
    /** 候補1個の対応を追加し、候補0個の矛盾を検出する。 */
    bindSingletons(state: TheoremMatchState): TheoremMatchChange;
}

/** 最終検査を通った完全な対応。返却時にMapや配列の内容を固定・コピーする。 */
export interface TheoremMatchSolution {
    readonly pointPairs: PointPairs;
    readonly linePairs: LinePairs;
    readonly lineDirections: ReadonlyMap<AbstractLine, TheoremMatchDirection>;
    readonly rayPairs: readonly TheoremRayPair[];
}

/** 完全解ごとに対応先が異なる点について、追加指定を依頼する。 */
export interface TheoremAdditionalPointRequest {
    readonly theorem: Point;
    readonly drawingCandidates: readonly Point[];
}

/** 完全解の数で判定する。線だけが曖昧ならpointRequestを作らない。 */
export type TheoremMatchingResult =
    | { readonly status: "invalid_input"; readonly errors: readonly string[] }
    | { readonly status: "no_match" }
    | { readonly status: "unique"; readonly solution: TheoremMatchSolution }
    | { readonly status: "ambiguous"; readonly solutions: readonly TheoremMatchSolution[]; readonly pointRequest?: TheoremAdditionalPointRequest };

/** 制約伝播とバックトラックを組み合わせ、相異なる完全解を探索する。 */
export declare class TheoremGraphMatcher {
    /** 全探索・最終検査を終えて、失敗・一意・複数解を判定する。最初の解で打ち切らない。 */
    search(input: TheoremMatchingInput): TheoremMatchingResult;
    /** 追加された点対応を事前対応へ加え、入力を変更せずに探索し直す。 */
    resume(input: TheoremMatchingInput, additional: TheoremPointPair): TheoremMatchingResult;
    /** 対応済み部分の近傍を優先し、残れば非連結成分も含めて候補数最少の対象を選ぶ。 */
    selectBranch(state: TheoremMatchState): TheoremMatchBranch | undefined;
    /** 状態をコピーして仮定し、矛盾した枝を捨てる。完全対応だけを検査・重複除去して集める。 */
    private searchBranch(state: TheoremMatchState, solutions: TheoremMatchSolution[]): void;
}

/** 複数解の点・線を色で示し、追加の点対応を受け取る表示接続。 */
export declare class TheoremMatchingPresenter {
    /** プレビューのEnv。通常作図のEnvとは別にする。 */
    readonly theoremEnv: Env;
    /** 現在の作図のEnv。 */
    readonly drawingEnv: Env;
    /** ハイライトとクリックイベントを接続する。図形や操作履歴は変更しない。 */
    constructor(theoremEnv: Env, drawingEnv: Env);
    /** 完全解の点・線の対応を色で示す。未完了の探索枝は表示対象の解に含めない。 */
    showSolutions(solutions: readonly TheoremMatchSolution[]): void;
    /** GAの対象点とGB候補を強調し、クリックで追加の点対応を受け取る。取消はundefined。 */
    requestPointPair(request: TheoremAdditionalPointRequest): Promise<TheoremPointPair | undefined>;
    /** 色と一時的なクリック選択を元に戻す。 */
    clear(): void;
    /** 表示用イベント接続を破棄する。両Env自体は破棄しない。 */
    dispose(): void;
}

/** Env内の既存図形から、対象となる点・線・角度・寸法記号と逆引きを取り出す。 */
export function createTheoremMatchingGraph(env: Env): TheoremMatchingGraph {
    const shapes = env.view.allShapes();
    return new TheoremMatchingGraph(env, shapes.filter((shape): shape is Point => shape instanceof Point),
        shapes.filter((shape): shape is AbstractLine => shape instanceof AbstractLine),
        shapes.filter((shape): shape is Angle => shape instanceof Angle),
        shapes.filter((shape): shape is LengthSymbol => shape instanceof LengthSymbol));
}

/** 所属・事前対応の種類と単射・表示変換、GAの角度・寸法の事前対応の不足を、探索失敗と区別して検査する。 */
export declare function validateTheoremMatchingInput(input: TheoremMatchingInput): readonly string[];

/** 角度と寸法の構成要素を展開した初期枝を作る。確定済みの大域的向きは分岐しない。 */
export declare function createTheoremMatchSeeds(input: TheoremMatchingInput): readonly TheoremMatchState[];

/** 単射・全GA対象の対応・結合・順序・角の腕・寸法端点・事前対応を探索とは独立に検査する。 */
export declare function validateTheoremMatchSolution(input: TheoremMatchingInput, solution: TheoremMatchSolution): readonly string[];

/** 相異なる完全解で対応先が変わる点を選ぶ。点の追加指定で区別できるものがなければundefined。 */
export declare function createTheoremAdditionalPointRequest(input: TheoremMatchingInput, solutions: readonly TheoremMatchSolution[]): TheoremAdditionalPointRequest | undefined;
