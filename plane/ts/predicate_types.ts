/**
 * @file plane/ts/predicate_types.ts
 * @brief 幾何述語・証明目標・性質候補・エンティティ索引に共通する型定義を提供する。
 */
import type { Angle, LengthSymbol } from "./dimension_symbol";
import type { Env } from "./env";
import type { MathEntity } from "./json";
import type { AbstractLine, CircleArc, LineByPoints, Point, Polygon, Shape, Triangle } from "./shape";
import type { TheoremMatchSolution } from "./theorem_matching";

/**
 * @brief 幾何的フォールバック照合に用いる点の参照情報を表す。
 */
export interface GoalPointRef {
    /**
     * @brief 正解環境での点ID。
     */
    readonly id: string;
    /**
     * @brief 正解環境でのX座標。
     */
    readonly x: number;
    /**
     * @brief 正解環境でのY座標。
     */
    readonly y: number;
}

/**
 * @brief 幾何的フォールバック照合に用いる直線の参照情報を表す。
 */
export interface GoalLineRef {
    /**
     * @brief 正解環境での直線ID。
     */
    readonly id: string;
    /**
     * @brief 直線上に属する点の参照情報一覧。
     */
    readonly points: GoalPointRef[];
    /**
     * @brief 直線の単位方向ベクトルX成分。
     */
    readonly ex: number;
    /**
     * @brief 直線の単位方向ベクトルY成分。
     */
    readonly ey: number;
}

/**
 * @brief 幾何的フォールバック照合に用いる角度の参照情報を表す。
 */
export interface GoalAngleRef {
    /**
     * @brief 正解環境での角記号ID。
     */
    readonly id: string;
    /**
     * @brief 頂点の参照情報。
     */
    readonly vertex: GoalPointRef;
    /**
     * @brief 始辺方向の単位ベクトルX成分。
     */
    readonly eAx: number;
    /**
     * @brief 始辺方向の単位ベクトルY成分。
     */
    readonly eAy: number;
    /**
     * @brief 終辺方向の単位ベクトルX成分。
     */
    readonly eBx: number;
    /**
     * @brief 終辺方向の単位ベクトルY成分。
     */
    readonly eBy: number;
}

/**
 * @brief 幾何的フォールバック照合に用いる寸法記号の参照情報を表す。
 */
export interface GoalLengthSymbolRef {
    /**
     * @brief 正解環境での寸法記号ID。
     */
    readonly id: string;
    /**
     * @brief 一方の端点の参照情報。
     */
    readonly pointA: GoalPointRef;
    /**
     * @brief 他方の端点の参照情報。
     */
    readonly pointB: GoalPointRef;
}

/**
 * @brief 幾何的フォールバック照合に用いる多角形の参照情報を表す。
 */
export interface GoalPolygonRef {
    /**
     * @brief 正解環境での多角形ID。
     */
    readonly id: string;
    /**
     * @brief 頂点群の参照情報一覧。
     */
    readonly points: GoalPointRef[];
}

/**
 * @brief 定理の主張を構成する単一の証明目標を表す。
 */
export type TheoremGoal =
    | {
        /**
         * @brief 等角目標。
         */
        readonly kind: "equal_angle";
        /**
         * @brief 一方の角。
         */
        readonly angleA: GoalAngleRef;
        /**
         * @brief 他方の角。
         */
        readonly angleB: GoalAngleRef;
    }
    | {
        /**
         * @brief 直角目標。
         */
        readonly kind: "right_angle";
        /**
         * @brief 対象の角。
         */
        readonly angle: GoalAngleRef;
        /**
         * @brief 角をなす一方の直線。
         */
        readonly lineA: GoalLineRef;
        /**
         * @brief 角をなす他方の直線。
         */
        readonly lineB: GoalLineRef;
    }
    | {
        /**
         * @brief 等長目標。
         */
        readonly kind: "equal_length";
        /**
         * @brief 一方の寸法記号。
         */
        readonly lengthA: GoalLengthSymbolRef;
        /**
         * @brief 他方の寸法記号。
         */
        readonly lengthB: GoalLengthSymbolRef;
    }
    | {
        /**
         * @brief 平行目標。
         */
        readonly kind: "parallel";
        /**
         * @brief 一方の直線。
         */
        readonly lineA: GoalLineRef;
        /**
         * @brief 他方の直線。
         */
        readonly lineB: GoalLineRef;
    }
    | {
        /**
         * @brief 垂直目標。
         */
        readonly kind: "perpendicular";
        /**
         * @brief 一方の直線。
         */
        readonly lineA: GoalLineRef;
        /**
         * @brief 他方の直線。
         */
        readonly lineB: GoalLineRef;
    }
    | {
        /**
         * @brief 等積目標。
         */
        readonly kind: "equal_area";
        /**
         * @brief 一方の多角形。
         */
        readonly polyA: GoalPolygonRef;
        /**
         * @brief 他方の多角形。
         */
        readonly polyB: GoalPolygonRef;
    }
    | {
        /**
         * @brief 比例式目標。
         */
        readonly kind: "length_ratio";
        /**
         * @brief 左辺分子の寸法記号一覧。
         */
        readonly leftNum: GoalLengthSymbolRef[];
        /**
         * @brief 左辺分母の寸法記号一覧。
         */
        readonly leftDen: GoalLengthSymbolRef[];
        /**
         * @brief 右辺分子の寸法記号一覧。
         */
        readonly rightNum: GoalLengthSymbolRef[];
        /**
         * @brief 右辺分母の寸法記号一覧。
         */
        readonly rightDen: GoalLengthSymbolRef[];
    }
    | {
        /**
         * @brief 角の和目標。
         */
        readonly kind: "angle_sum";
        /**
         * @brief 和の種別（right / pi / two_pi / equal）。
         */
        readonly sumKind: "right" | "pi" | "two_pi" | "equal";
        /**
         * @brief 左辺の角一覧。
         */
        readonly terms: GoalAngleRef[];
        /**
         * @brief 右辺全体の角（equal時）。
         */
        readonly total?: GoalAngleRef;
    }
    | {
        /**
         * @brief 長さの和目標。
         */
        readonly kind: "length_sum";
        /**
         * @brief 左辺の部分寸法記号一覧。
         */
        readonly terms: GoalLengthSymbolRef[];
        /**
         * @brief 右辺全体の寸法記号。
         */
        readonly total: GoalLengthSymbolRef;
    }
    | {
        /**
         * @brief 面積の和目標。
         */
        readonly kind: "area_sum";
        /**
         * @brief 左辺の部分多角形一覧。
         */
        readonly terms: GoalPolygonRef[];
        /**
         * @brief 右辺全体の多角形。
         */
        readonly total: GoalPolygonRef;
    }
    | {
        /**
         * @brief 三角形の合同目標。
         */
        readonly kind: "congruent_triangles";
        /**
         * @brief 1つ目の三角形の3頂点。
         */
        readonly triA: GoalPointRef[];
        /**
         * @brief 2つ目の三角形の対応する3頂点。
         */
        readonly triB: GoalPointRef[];
    }
    | {
        /**
         * @brief 三角形の相似目標。
         */
        readonly kind: "similar_triangles";
        /**
         * @brief 1つ目の三角形の3頂点。
         */
        readonly triA: GoalPointRef[];
        /**
         * @brief 2つ目の三角形の対応する3頂点。
         */
        readonly triB: GoalPointRef[];
    }
    | {
        /**
         * @brief 場合分け証明完了目標。
         */
        readonly kind: "case_split_proved";
        /**
         * @brief ルートノードに要求される最小分岐子ノード数。
         */
        readonly minChildren: number;
        /**
         * @brief ルートノードのproved確定まで要求する場合はtrue。
         */
        readonly requireProved: boolean;
    };

/**
 * @brief 1つの定理が持つすべての証明目標の集合を表す。
 */
export interface TheoremGoalSet {
    /**
     * @brief 主張対象として指定された図形ID一覧。
     */
    readonly conclusionShapeIds: string[];
    /**
     * @brief 達成すべき証明目標一覧。
     */
    readonly goals: TheoremGoal[];
}

/**
 * @brief 現在の作図環境に対する目標達成判定の結果を表す。
 */
export interface TheoremGoalEvaluation {
    /**
     * @brief すべての目標が達成されていればtrue。
     */
    readonly completed: boolean;
    /**
     * @brief 目標の総数。
     */
    readonly totalCount: number;
    /**
     * @brief 達成済みの目標件数。
     */
    readonly satisfiedCount: number;
    /**
     * @brief 各目標ごとの達成フラグ。
     */
    readonly satisfiedFlags: boolean[];
}

/**
 * @brief 検出対象となる図形の性質の種別を表す。
 */
export type GeometricPropertyKind =
    | "equal_angle"
    | "right_angle"
    | "equal_length"
    | "parallel"
    | "perpendicular"
    | "length_ratio";

/**
 * @brief 等角の性質候補を表す。
 */
export interface EqualAngleCandidate {
    /**
     * @brief 性質の種別。
     */
    readonly kind: "equal_angle";
    /**
     * @brief 比較対象の一方の角記号。
     */
    readonly angleA: Angle;
    /**
     * @brief 比較対象の他方の角記号。
     */
    readonly angleB: Angle;
}

/**
 * @brief 直角の性質候補を表す。
 */
export interface RightAngleCandidate {
    /**
     * @brief 性質の種別。
     */
    readonly kind: "right_angle";
    /**
     * @brief 直角と判定された角記号。
     */
    readonly angle: Angle;
}

/**
 * @brief 等長の性質候補を表す。
 */
export interface EqualLengthCandidate {
    /**
     * @brief 性質の種別。
     */
    readonly kind: "equal_length";
    /**
     * @brief 一方の長さ要素（長さ記号または線分）。
     */
    readonly itemA: LengthSymbol | LineByPoints;
    /**
     * @brief 他方の長さ要素（長さ記号または線分）。
     */
    readonly itemB: LengthSymbol | LineByPoints;
}

/**
 * @brief 平行の性質候補を表す。
 */
export interface ParallelCandidate {
    /**
     * @brief 性質の種別。
     */
    readonly kind: "parallel";
    /**
     * @brief 一方の線。
     */
    readonly lineA: AbstractLine;
    /**
     * @brief 他方の線。
     */
    readonly lineB: AbstractLine;
}

/**
 * @brief 垂直の性質候補を表す。
 */
export interface PerpendicularCandidate {
    /**
     * @brief 性質の種別。
     */
    readonly kind: "perpendicular";
    /**
     * @brief 一方の線。
     */
    readonly lineA: AbstractLine;
    /**
     * @brief 他方の線。
     */
    readonly lineB: AbstractLine;
}

/**
 * @brief 比例・積の性質候補（leftNum / leftDen = rightNum / rightDen）を表す。
 */
export interface LengthRatioCandidate {
    /**
     * @brief 性質の種別。
     */
    readonly kind: "length_ratio";
    /**
     * @brief 左辺分子の長さ要素。
     */
    readonly leftNum: LengthSymbol | LineByPoints;
    /**
     * @brief 左辺分母の長さ要素。
     */
    readonly leftDen: LengthSymbol | LineByPoints;
    /**
     * @brief 右辺分子の長さ要素。
     */
    readonly rightNum: LengthSymbol | LineByPoints;
    /**
     * @brief 右辺分母の長さ要素。
     */
    readonly rightDen: LengthSymbol | LineByPoints;
}

/**
 * @brief 図形の性質候補の共用型を表す。
 */
export type PropertyCandidate =
    | EqualAngleCandidate
    | RightAngleCandidate
    | EqualLengthCandidate
    | ParallelCandidate
    | PerpendicularCandidate
    | LengthRatioCandidate;

/**
 * @brief 環境内の実図形を種別ごとに事前索引化したスナップショットを表す。
 */
export interface EnvEntityIndex {
    /**
     * @brief 対象の作図環境。
     */
    readonly env: Env;
    /**
     * @brief 環境内の全点。
     */
    readonly points: Point[];
    /**
     * @brief 環境内の全直線。
     */
    readonly lines: AbstractLine[];
    /**
     * @brief 環境内の全角記号。
     */
    readonly angles: Angle[];
    /**
     * @brief 環境内の全寸法記号。
     */
    readonly lengthSymbols: LengthSymbol[];
    /**
     * @brief 環境内の全多角形。
     */
    readonly polygons: Polygon[];
    /**
     * @brief 環境内の全円・円弧。
     */
    readonly circles: CircleArc[];
}

/**
 * @brief 等角経由で写像された角度と主張由来フラグの組を表す。
 */
export interface MappedAngleWithEquality {
    /**
     * @brief GB側へ写像された角記号。
     */
    readonly mapped: Angle;
    /**
     * @brief 主張図形IDに由来する角であればtrue。
     */
    readonly touchesConclusion: boolean;
}

/**
 * @brief 定理側(GA)から作図側(GB)へ図形を写像するマッパーの契約を表す。
 */
export interface TheoremEntityMapperLike {
    /**
     * @brief 定理側(GA)の作図環境。
     */
    readonly envA: Env;
    /**
     * @brief 作図側(GB)の作図環境。
     */
    readonly envB: Env;
    /**
     * @brief GA側の事前索引。
     */
    readonly indexA: EnvEntityIndex;
    /**
     * @brief GB側の事前索引。
     */
    readonly indexB: EnvEntityIndex;
    /**
     * @brief 確定した点・直線の1:1対応解。
     */
    readonly solution: TheoremMatchSolution;
    /**
     * @brief GAの点をGBの点へ写像する。
     */
    mapPoint(pointA: Point): Point | undefined;
    /**
     * @brief GAの直線をGBの直線へ写像する。
     */
    mapLine(lineA: AbstractLine): AbstractLine | undefined;
    /**
     * @brief GAの角をGBの角へ写像する。
     */
    mapAngle(angleA: Angle): Angle | undefined;
    /**
     * @brief GAの角を直接または等角経由でGBの角へ写像する。
     */
    mapAngleViaEquality(angleA: Angle, conclusionSet?: ReadonlySet<string>): MappedAngleWithEquality | undefined;
    /**
     * @brief GAの寸法記号をGBの寸法記号へ写像する。
     */
    mapLengthSymbol(symA: LengthSymbol): LengthSymbol | undefined;
    /**
     * @brief GAの寸法記号を直接または等長経由でGBの寸法記号へ写像する。
     */
    mapLengthSymbolViaEquality(symA: LengthSymbol, conclusionSet?: ReadonlySet<string>): LengthSymbol | undefined;
    /**
     * @brief GAの多角形をGBの多角形へ写像する。
     */
    mapPolygon(polyA: Polygon): Polygon | undefined;
    /**
     * @brief GAの円・円弧をGBの円・円弧へ写像する。
     */
    mapCircleArc(circleA: CircleArc): CircleArc | undefined;
    /**
     * @brief GAの三角形をGBの三角形へ写像する。
     */
    mapTriangle(triA: Triangle): Triangle | undefined;
}

/**
 * @brief サポートする全幾何述語の識別子を表す。
 */
export type PredicateKind =
    | "equal_angle"
    | "right_angle"
    | "equal_length"
    | "parallel"
    | "perpendicular"
    | "equal_area"
    | "equal_circle_arc"
    | "point_on_circle"
    | "angle_sum"
    | "length_sum"
    | "area_sum"
    | "length_ratio"
    | "congruent_triangles"
    | "similar_triangles"
    | "case_split_proved";

/**
 * @brief 等角事実を表す。
 */
export interface EqualAngleFact {
    readonly kind: "equal_angle"; ///< 述語種別。
    readonly angleA: Angle;       ///< 一方の角。
    readonly angleB: Angle;       ///< 他方の角。
}

/**
 * @brief 直角事実を表す。
 */
export interface RightAngleFact {
    readonly kind: "right_angle";  ///< 述語種別。
    readonly angle?: Angle;        ///< 対象の角記号（未作図フォールバック時はundefined）。
    readonly lineA: AbstractLine;  ///< 角をなす一方の直線。
    readonly lineB: AbstractLine;  ///< 角をなす他方の直線。
}

/**
 * @brief 等長事実を表す。
 */
export interface EqualLengthFact {
    readonly kind: "equal_length"; ///< 述語種別。
    readonly lengthA: LengthSymbol; ///< 一方の寸法記号。
    readonly lengthB: LengthSymbol; ///< 他方の寸法記号。
}

/**
 * @brief 平行事実を表す。
 */
export interface ParallelFact {
    readonly kind: "parallel";    ///< 述語種別。
    readonly lineA: AbstractLine; ///< 一方の直線。
    readonly lineB: AbstractLine; ///< 他方の直線。
}

/**
 * @brief 垂直事実を表す。
 */
export interface PerpendicularFact {
    readonly kind: "perpendicular"; ///< 述語種別。
    readonly lineA: AbstractLine;   ///< 一方の直線。
    readonly lineB: AbstractLine;   ///< 他方の直線。
}

/**
 * @brief 等積事実を表す。
 */
export interface EqualAreaFact {
    readonly kind: "equal_area"; ///< 述語種別。
    readonly polyA: Polygon;     ///< 一方の多角形。
    readonly polyB: Polygon;     ///< 他方の多角形。
}

/**
 * @brief 等半径円・円弧事実を表す。
 */
export interface EqualCircleArcFact {
    readonly kind: "equal_circle_arc"; ///< 述語種別。
    readonly circleA: CircleArc;       ///< 一方の円・円弧。
    readonly circleB: CircleArc;       ///< 他方の円・円弧。
}

/**
 * @brief 共円（円周上点）事実を表す。
 */
export interface PointOnCircleFact {
    readonly kind: "point_on_circle"; ///< 述語種別。
    readonly circle: CircleArc;       ///< 対象の円・円弧。
    readonly point: Point;            ///< 円周上の点。
}

/**
 * @brief 角の和事実を表す。
 */
export interface AngleSumFact {
    readonly kind: "angle_sum";                           ///< 述語種別。
    readonly sumKind: "right" | "pi" | "two_pi" | "equal"; ///< 和の種別。
    readonly terms: Angle[];                              ///< 左辺の角一覧。
    readonly total?: Angle;                               ///< 右辺全体の角（equal時）。
}

/**
 * @brief 長さの和事実を表す。
 */
export interface LengthSumFact {
    readonly kind: "length_sum";     ///< 述語種別。
    readonly terms: LengthSymbol[];  ///< 左辺の寸法記号一覧。
    readonly total: LengthSymbol;    ///< 右辺全体の寸法記号。
}

/**
 * @brief 面積の和事実を表す。
 */
export interface AreaSumFact {
    readonly kind: "area_sum"; ///< 述語種別。
    readonly terms: Polygon[]; ///< 左辺の多角形一覧。
    readonly total: Polygon;   ///< 右辺全体の多角形。
}

/**
 * @brief 比例式事実を表す。
 */
export interface LengthRatioFact {
    readonly kind: "length_ratio";      ///< 述語種別。
    readonly leftNum: LengthSymbol[];   ///< 左辺分子。
    readonly leftDen: LengthSymbol[];   ///< 左辺分母。
    readonly rightNum: LengthSymbol[];  ///< 右辺分子。
    readonly rightDen: LengthSymbol[];  ///< 右辺分母。
}

/**
 * @brief 三角形合同事実を表す（Phase R2で直接主張公理へ移行予定）。
 */
export interface CongruentTrianglesFact {
    readonly kind: "congruent_triangles"; ///< 述語種別。
    readonly triA: Triangle;              ///< 一方の三角形。
    readonly triB: Triangle;              ///< 他方の三角形。
}

/**
 * @brief 三角形相似事実を表す（Phase R2で直接主張公理へ移行予定）。
 */
export interface SimilarTrianglesFact {
    readonly kind: "similar_triangles"; ///< 述語種別。
    readonly triA: Triangle;            ///< 一方の三角形。
    readonly triB: Triangle;            ///< 他方の三角形。
}

/**
 * @brief 場合分け証明完了事実を表す。
 */
export interface CaseSplitProvedFact {
    readonly kind: "case_split_proved"; ///< 述語種別。
    readonly minChildren: number;       ///< ルートノードに要求される最小子ノード数。
    readonly requireProved: boolean;    ///< proved確定まで要求する場合はtrue。
}

/**
 * @brief すべての幾何事実の共用型を表す。
 */
export type PredicateFact =
    | EqualAngleFact
    | RightAngleFact
    | EqualLengthFact
    | ParallelFact
    | PerpendicularFact
    | EqualAreaFact
    | EqualCircleArcFact
    | PointOnCircleFact
    | AngleSumFact
    | LengthSumFact
    | AreaSumFact
    | LengthRatioFact
    | CongruentTrianglesFact
    | SimilarTrianglesFact
    | CaseSplitProvedFact;

/**
 * @brief 事実抽出時のフィルタオプションを表す。
 */
export interface PredicateExtractOptions {
    /**
     * @brief 除外する図形ID集合（仮定スナップショット時の主張図形除外）。
     */
    readonly excludeShapeIds?: ReadonlySet<string>;
    /**
     * @brief 対象とする主張図形ID集合（定理適用・目標抽出時）。
     */
    readonly conclusionShapeIds?: ReadonlySet<string>;
    /**
     * @brief conclusionShapeIdsの判定方式（any: 1つ以上含む、all: すべて含む）。
     */
    readonly conclusionMatchMode?: "any" | "all";
    /**
     * @brief trueの場合は表示中（visible）の図形のみを対象とする。
     */
    readonly visibleOnly?: boolean;
}

/**
 * @brief 1件の事実をGB側へ適用した結果を表す。
 */
export interface PredicateApplyResult {
    /**
     * @brief 実際に1件以上の関係・拘束を追加した場合はtrue。
     */
    readonly applied: boolean;
    /**
     * @brief 履歴へ追加すべき生成済み拘束・疑似数式（view.addShapeは呼出元が実行する）。
     */
    readonly createdShapes: Shape[];
    /**
     * @brief 関係が付与された対象図形一覧。
     */
    readonly affectedShapes: MathEntity[];
}

/**
 * @brief 幾何述語1種別に関する抽出・写像・論理検証・適用・目標評価の統一コーデックを表す。
 */
export interface GeometricPredicateCodec<
    TFact extends PredicateFact = PredicateFact,
    TGoal extends TheoremGoal = TheoremGoal,
> {
    /**
     * @brief 述語識別子。
     */
    readonly kind: TFact["kind"];
    /**
     * @brief 各パイプラインへの参加フラグ。
     */
    readonly capabilities: {
        readonly hypothesis: boolean; ///< 仮定スナップショット・仮定検証に参加するか。
        readonly apply: boolean;      ///< 定理主張適用に参加するか。
        readonly goal: boolean;       ///< 証明目標抽出・評価に参加するか。
        readonly discovery: boolean;  ///< 不変性質発見に参加するか。
    };
    /**
     * @brief 環境から論理的に成立している事実一覧を重複なく抽出する。
     */
    extractFacts(index: EnvEntityIndex, options?: PredicateExtractOptions): TFact[];
    /**
     * @brief 同一事実の重複排除に使う正規化キーを返す。
     */
    factKey(fact: TFact): string;
    /**
     * @brief GA側の事実をGB側の事実へ写像する。
     */
    mapFact?(factA: TFact, mapper: TheoremEntityMapperLike, conclusionSet?: ReadonlySet<string>): TFact | undefined;
    /**
     * @brief 環境で対象事実が論理的に成立しているか検証する。
     */
    verifyLogical(env: Env, fact: TFact): boolean;
    /**
     * @brief 対象事実を証明済み関係・拘束としてGB側へ適用する。
     */
    applyToEnv?(envB: Env, factB: TFact): PredicateApplyResult;
    /**
     * @brief 事実を座標フォールバック付きTheoremGoalへ変換する。
     */
    toGoal?(index: EnvEntityIndex, fact: TFact): TGoal;
    /**
     * @brief TheoremGoalが任意環境で論理的に達成されているか評価する。
     */
    evaluateGoal?(index: EnvEntityIndex, goal: TGoal): boolean;
}

/**
 * @brief 公理JSON（version 4）のaxiomConclusions配列における1件の主張宣言を表す。
 */
export type AxiomConclusionSpec =
    | {
        readonly kind: "equal_angle";   ///< 等角主張。
        readonly ids: [string, string]; ///< 2つのAngle ID。
    }
    | {
        readonly kind: "equal_length";  ///< 等長主張。
        readonly ids: [string, string]; ///< 2つのLengthSymbol ID。
    }
    | {
        readonly kind: "parallel";      ///< 平行主張。
        readonly ids: [string, string]; ///< 2つのAbstractLine ID。
    }
    | {
        readonly kind: "perpendicular"; ///< 垂直主張。
        readonly ids: [string, string]; ///< 2つのAbstractLine ID。
    }
    | {
        readonly kind: "equal_area";    ///< 等積主張。
        readonly ids: [string, string]; ///< 2つのPolygon ID。
    }
    | {
        readonly kind: "area_sum";      ///< 面積の和主張。
        readonly termIds: string[];     ///< 左辺多角形ID一覧。
        readonly totalId: string;       ///< 右辺全体多角形ID。
    }
    | {
        readonly kind: "length_ratio";  ///< 比例式主張。
        readonly leftNumIds: string[];  ///< 左辺分子のLengthSymbol ID一覧。
        readonly leftDenIds: string[];  ///< 左辺分母のLengthSymbol ID一覧。
        readonly rightNumIds: string[]; ///< 右辺分子のLengthSymbol ID一覧。
        readonly rightDenIds: string[]; ///< 右辺分母のLengthSymbol ID一覧。
    };
