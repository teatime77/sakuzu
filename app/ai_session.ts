/**
 * @file app/ai_session.ts
 * @brief 512x512統合画面のクリックルーティング・定理候補キュー・却下リスト・自動結合グラフマッチング・仮定検証付き自動適用・ターゲットマップ生成を管理する。
 */
import { PlayMode, Vec2 } from "@i18n";
import { $grid } from "@layout";
import {
    AI_CANCEL_BUTTON_RECT,
    AI_FRAME_SIZE,
    AI_TOOLBAR_HEIGHT,
    AbstractLine,
    Angle,
    applyTheorem,
    aiPixelToDrawing,
    buildClickTargetsForShape,
    CircleArc,
    computeAiTargetHeatmap,
    drawingToAiPixel,
    Env,
    evaluateTheoremGoals,
    extractTheoremGoals,
    getPointsFromLine,
    initPlane,
    initRelations,
    LengthSymbol,
    loadOperationsJSON,
    matchTheoremShapes,
    MathEntity,
    Plane,
    PlayBack,
    Point,
    Polygon,
    PseudoEquationKind,
    renderAiTheoremTemplate,
    renderAiWorkspace,
    Shape,
    snapshotTheoremHypotheses,
    Statement,
    TheoremApply,
    verifyTheoremHypotheses,
    type AiClickTarget,
    type AiDetectedObb,
    type AiHintOptions,
    type AiRect,
    type AiRectViewport,
    type AiTargetMapOptions,
    type AiTargetMapResult,
    type AiTheoremMatchingRenderState,
    type AiTheoremMatchingStatus,
    type AiTheoremTemplateResult,
    type AiWorkspaceMode,
    type AiWorkspaceRenderResult,
    type MatchAngle,
    type MatchGraph,
    type MatchLengthSymbol,
    type TheoremGoalEvaluation,
    type TheoremGoalSet,
    type TheoremHypothesisSnapshot,
    type TheoremMatchSolution,
} from "@plane";
import { readTextFile } from "./local-files";

/**
 * @brief 定理適用モードAI（物体検出）が出力する単一候補を表す。
 */
export interface AiTheoremCandidate {
    /**
     * @brief 定理JSONファイルパス（public/drawingsからの相対パス）。
     */
    readonly theoremFile: string;
    /**
     * @brief 定理JSONオブジェクト。省略時はpublic/drawingsから読み込む。
     */
    readonly theoremJson?: unknown;
    /**
     * @brief 検出された本図上の回転矩形（作図座標系）。
     */
    readonly obb?: AiDetectedObb;
    /**
     * @brief 検出された回転角（度）。
     */
    readonly angleDeg?: number;
    /**
     * @brief 検出された左右反転フラグ。
     */
    readonly flipH?: boolean;
    /**
     * @brief 検出された上下反転フラグ。
     */
    readonly flipV?: boolean;
    /**
     * @brief 検出信頼度スコア。
     */
    readonly score: number;
}

/**
 * @brief 却下または適用済み候補の識別キーを表す。
 */
interface CandidateSignature {
    /**
     * @brief 定理ファイル名。
     */
    readonly theoremFile: string;
    /**
     * @brief 検出矩形の中心X（作図座標）。未指定時はNaN。
     */
    readonly cx: number;
    /**
     * @brief 検出矩形の中心Y（作図座標）。未指定時はNaN。
     */
    readonly cy: number;
    /**
     * @brief 回転角（度）。
     */
    readonly angleDeg: number;
    /**
     * @brief 左右反転フラグ。
     */
    readonly flipH: boolean;
    /**
     * @brief 上下反転フラグ。
     */
    readonly flipV: boolean;
}

/**
 * @brief 進行中の定理対応付けセッション内部状態を表す。
 */
interface ActiveTheoremMatching {
    /**
     * @brief 対象候補。
     */
    readonly candidate: AiTheoremCandidate;
    /**
     * @brief 定理側(GA)のオフスクリーン環境。
     */
    readonly theoremEnv: Env;
    /**
     * @brief オフスクリーン環境の破棄関数。
     */
    readonly disposeTheoremEnv: () => void;
    /**
     * @brief 仮定時点のスナップショット。
     */
    readonly hypothesisSnapshot: TheoremHypothesisSnapshot | undefined;
    /**
     * @brief 定理側の主張図形ID一覧。
     */
    readonly conclusionShapeIds: string[];
    /**
     * @brief 回転角（度）。
     */
    readonly angleDeg: number;
    /**
     * @brief 左右反転フラグ。
     */
    readonly flipH: boolean;
    /**
     * @brief 上下反転フラグ。
     */
    readonly flipV: boolean;
    /**
     * @brief 対応付けた角度ペア。
     */
    readonly anglePairs: [Angle, Angle][];
    /**
     * @brief 対応付けた寸法記号ペア。
     */
    readonly lengthSymbolPairs: [LengthSymbol, LengthSymbol][];
    /**
     * @brief 対応付けた点ペア。
     */
    readonly pointPairs: [Point, Point][];
    /**
     * @brief 対応付けた直線ペア。
     */
    readonly linePairs: [AbstractLine, AbstractLine][];
    /**
     * @brief 本図側の対応クリックを待機している定理側図形。
     */
    pendingTheoremShape: Angle | LengthSymbol | Point | AbstractLine | undefined;
    /**
     * @brief マッチング・仮定検証ステータス。
     */
    status: AiTheoremMatchingStatus;
}

/**
 * @brief 統合画面クリックの実行結果を表す。
 */
export interface AiClickExecutionResult {
    /**
     * @brief クリックが有効な操作として処理された場合はtrue。
     */
    readonly ok: boolean;
    /**
     * @brief 実行されたアクション種別。
     */
    readonly actionKind:
        | "tool_select"
        | "enter_enum_select"
        | "enum_select"
        | "canvas_click"
        | "enter_theorem_detect"
        | "theorem_detect_disabled"
        | "theorem_select_source"
        | "theorem_pair_added"
        | "theorem_applied"
        | "theorem_hypothesis_failed"
        | "theorem_match_none"
        | "theorem_cancelled"
        | "miss";
    /**
     * @brief クリック実行後のワークスペースモード。
     */
    readonly mode: AiWorkspaceMode;
    /**
     * @brief 定理が自動適用された場合はtrue。
     */
    readonly theoremApplied: boolean;
    /**
     * @brief 定理適用モードAIの起動が必要な場合はtrue。
     */
    readonly requestTheoremDetect: boolean;
    /**
     * @brief 現在の目標達成評価（セッション初期化済み時）。
     */
    readonly goalEvaluation: TheoremGoalEvaluation | null;
    /**
     * @brief エラーまたは補足メッセージ。
     */
    readonly message: string | null;
}

/**
 * @brief 候補投入APIの実行結果を表す。
 */
export interface AiSubmitCandidatesResult {
    /**
     * @brief 候補が選ばれて定理対応付け状態へ遷移した場合はtrue。
     */
    readonly accepted: boolean;
    /**
     * @brief 選ばれた定理ファイル名。未選択時はnull。
     */
    readonly selectedTheoremFile: string | null;
    /**
     * @brief 現在のモード。
     */
    readonly mode: AiWorkspaceMode;
    /**
     * @brief 有効候補が0件で定理適用アイコンが無効表示になった場合はtrue。
     */
    readonly theoremDetectDisabled: boolean;
}

/**
 * @brief 統合ワークスペースキャプチャの結果を表す。
 */
export interface AiWorkspaceCaptureResult {
    /**
     * @brief 現在画面（curr、512x512）のPNG DataURL。
     */
    readonly currDataUrl: string;
    /**
     * @brief 目標画面（goal、512x512）のPNG DataURL。
     */
    readonly goalDataUrl: string;
    /**
     * @brief 現在のワークスペースモード。
     */
    readonly mode: AiWorkspaceMode;
    /**
     * @brief 定理適用アイコンが無効表示中ならtrue。
     */
    readonly theoremDetectDisabled: boolean;
    /**
     * @brief 定理対応付けステータス。非対応付け時はnull。
     */
    readonly matchingStatus: AiTheoremMatchingStatus | null;
    /**
     * @brief 現在の目標達成評価。
     */
    readonly goalEvaluation: TheoremGoalEvaluation | null;
    /**
     * @brief レイアウトと進行状況。
     */
    readonly render: AiWorkspaceRenderResult;
    /**
     * @brief 要求された場合に生成された距離場ターゲットマップ。
     */
    readonly targetMap: AiTargetMapResult | null;
}

/**
 * @brief 単一操作実行関数の型を表す。
 */
export type ExecuteSingleOperationFn = (opJson: unknown) => Promise<{ readonly ok: boolean; readonly error: string | null }>;

/**
 * @brief ビーム探索やロールバック再生で再現する1行動を表す。
 */
export type AiSessionReplayAction =
    | {
        /**
         * @brief クリック操作種別。
         */
        readonly kind: "click";
        /**
         * @brief 正規化X座標（0〜1）。
         */
        readonly u: number;
        /**
         * @brief 正規化Y座標（0〜1）。
         */
        readonly v: number;
    }
    | {
        /**
         * @brief 定理候補投入操作種別。
         */
        readonly kind: "submit_candidates";
        /**
         * @brief 定理候補一覧。
         */
        readonly candidates: AiTheoremCandidate[];
        /**
         * @brief 候補投入オプション。
         */
        readonly options?: {
            /**
             * @brief 有効候補が0件のとき定理適用アイコンを無効表示にする場合はtrue。
             */
            readonly disableOnEmpty?: boolean;
        };
    };

/**
 * @brief セッションの仮定巻き戻し＋行動列一括リプレイの結果を表す。
 */
export interface AiReplaySessionResult {
    /**
     * @brief リプレイした行動の総数。
     */
    readonly replayedCount: number;
    /**
     * @brief 最後に実行したクリックの結果。クリックなし時はnull。
     */
    readonly lastClickResult: AiClickExecutionResult | null;
    /**
     * @brief 最後に実行した定理候補投入の結果。投入なし時はnull。
     */
    readonly lastSubmitResult: AiSubmitCandidatesResult | null;
    /**
     * @brief リプレイ完了時点の512x512統合画面キャプチャ結果。
     */
    readonly capture: AiWorkspaceCaptureResult;
    /**
     * @brief リプレイ完了時点の目標達成評価。
     */
    readonly goalEvaluation: TheoremGoalEvaluation | null;
    /**
     * @brief リプレイ完了時点のキャンバス状態サマリー。
     */
    readonly stateSummary: {
        /**
         * @brief 実体図形の総数。
         */
        readonly shapeCount: number;
        /**
         * @brief 関係ログの総数。
         */
        readonly relationCount: number;
        /**
         * @brief 推論・証明ステートメントの総数。
         */
        readonly statementCount: number;
    };
}

/**
 * @brief メニュー選択が必要なツール名一覧。
 */
const MENU_REQUIRED_TOOLS = new Set<string>([
    "LengthEqualityBuilder",
    "AngleEqualityBuilder",
    "AreaEqualityBuilder",
    "PseudoEquationBuilder",
]);

/**
 * @brief 点(px, py)が矩形内に含まれるか判定する。
 * @param rect 矩形。
 * @param px X座標。
 * @param py Y座標。
 * @return 矩形内ならtrue。
 */
function pointInRect(rect: AiRect, px: number, py: number): boolean {
    return px >= rect.x && px <= rect.x + rect.width && py >= rect.y && py <= rect.y + rect.height;
}

/**
 * @brief 数学座標系（Y上向き）のベクトルへ左右反転・上下反転・回転を適用する。
 * @param v 変換対象ベクトル。
 * @param angleDeg 画面系回転角（度）。
 * @param flipH 左右反転フラグ。
 * @param flipV 上下反転フラグ。
 * @return 変換後の数学座標系ベクトル。
 */
function transformMathVector(v: Vec2, angleDeg: number, flipH: boolean, flipV: boolean): Vec2 {
    const px = flipH ? -v.x : v.x;
    const py = flipV ? v.y : -v.y;
    const rad = (angleDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const sx = cos * px - sin * py;
    const sy = sin * px + cos * py;
    return new Vec2(sx, -sy);
}

/**
 * @brief 2つの候補署名が同一候補（同じ定理・近傍矩形・同一反転）とみなせるか判定する。
 * @param a 一方の署名。
 * @param b 他方の署名。
 * @return 同一候補とみなすならtrue。
 */
function signaturesMatch(a: CandidateSignature, b: CandidateSignature): boolean {
    if (a.theoremFile !== b.theoremFile || a.flipH !== b.flipH || a.flipV !== b.flipV) {
        return false;
    }
    const angleDiff = Math.abs((((a.angleDeg - b.angleDeg) % 360) + 540) % 360 - 180);
    if (angleDiff > 20) {
        return false;
    }
    if (Number.isFinite(a.cx) && Number.isFinite(a.cy) && Number.isFinite(b.cx) && Number.isFinite(b.cy)) {
        return Math.hypot(a.cx - b.cx, a.cy - b.cy) < 0.75;
    }
    return true;
}

/**
 * @brief 候補から識別署名を作成する。
 * @param c 定理候補。
 * @return 候補署名。
 */
function makeCandidateSignature(c: AiTheoremCandidate): CandidateSignature {
    return {
        theoremFile: c.theoremFile,
        cx: c.obb?.cx ?? NaN,
        cy: c.obb?.cy ?? NaN,
        angleDeg: c.angleDeg ?? 0,
        flipH: c.flipH ?? false,
        flipV: c.flipV ?? false,
    };
}

/**
 * @brief 線分または直線と点(px, py)との最短ピクセル距離を返す。
 * @param px 点X。
 * @param py 点Y。
 * @param x1 始点X。
 * @param y1 始点Y。
 * @param x2 終点X。
 * @param y2 終点Y。
 * @param infinite 無限直線として測る場合はtrue。
 * @return 最短距離（px）。
 */
function pixelLineDistance(
    px: number,
    py: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    infinite: boolean
): number {
    const vx = x2 - x1;
    const vy = y2 - y1;
    const len2 = vx * vx + vy * vy;
    if (len2 <= 1e-12) {
        return Math.hypot(px - x1, py - y1);
    }
    let t = ((px - x1) * vx + (py - y1) * vy) / len2;
    if (!infinite) {
        if (t < 0) {
            t = 0;
        }
        else if (t > 1) {
            t = 1;
        }
    }
    return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

/**
 * @brief 定理側(GA)の結合グラフに属する構造点ID集合（角頂点・寸法記号端点・2直線以上の交点）を収集する。
 * @param env 対象の作図環境。
 * @param visibleShapes 表示中の図形一覧。
 * @return 構造点ID集合。
 */
function collectStructuralPointIds(env: Env, visibleShapes: Shape[]): Set<string> {
    const ids = new Set<string>();
    const lineDegree = new Map<string, number>();
    let hasStructuredShapes = false;
    for (const s of visibleShapes) {
        if (s instanceof Angle) {
            ids.add(s.intersection.id);
            hasStructuredShapes = true;
        }
        else if (s instanceof LengthSymbol) {
            ids.add(s.pointA.id);
            ids.add(s.pointB.id);
            hasStructuredShapes = true;
        }
        else if (s instanceof AbstractLine) {
            hasStructuredShapes = true;
            for (const pt of getPointsFromLine(env, s)) {
                lineDegree.set(pt.id, (lineDegree.get(pt.id) ?? 0) + 1);
            }
        }
    }
    for (const [ptId, deg] of lineDegree.entries()) {
        if (deg >= 2) {
            ids.add(ptId);
        }
    }
    for (const s of visibleShapes) {
        if (s instanceof CircleArc && (lineDegree.get(s.center.id) ?? 0) >= 1) {
            ids.add(s.center.id);
        }
    }
    if (!hasStructuredShapes) {
        for (const s of visibleShapes) {
            if (s instanceof Point) {
                ids.add(s.id);
            }
        }
    }
    return ids;
}

/**
 * @brief 指定ビューポート上のピクセル座標から、定理対応付け対象（角・寸法記号・点・直線）の最近傍図形を検索する。
 * @param env 検索対象の作図環境。
 * @param vp 表示ビューポート。
 * @param px クリックX座標（px）。
 * @param py クリックY座標（px）。
 * @param requiredKind 期待する図形種別。未指定時は全4種から優先順検索する。
 * @param excludeAuxiliaryEndpoints 定理側(GA)の次数1補助端点を点候補から除外する場合はtrue。
 * @return 見つかった図形。該当なしならundefined。
 */
function findHitMatchableShape(
    env: Env,
    vp: AiRectViewport,
    px: number,
    py: number,
    requiredKind?: "angle" | "length" | "point" | "line",
    excludeAuxiliaryEndpoints = false
): Angle | LengthSymbol | Point | AbstractLine | undefined {
    if (env.view === undefined) {
        return undefined;
    }
    const visibleShapes = env.view.allRealShapes().filter(
        /**
         * @brief 表示中図形のみ残す。
         * @param s 図形。
         * @return 表示中ならtrue。
         */
        s => s.visible);

    const structuralPointIds = excludeAuxiliaryEndpoints
        ? collectStructuralPointIds(env, visibleShapes)
        : undefined;

    let bestPoint: { shape: Point; dist: number } | undefined;
    let bestAngle: { shape: Angle; dist: number } | undefined;

    // 1. 点の検索（描画半径4.2pxに対し近傍10px。定理側では次数1の補助端点を除外する）
    if (requiredKind === undefined || requiredKind === "point") {
        let bestDist = 10;
        for (const s of visibleShapes) {
            if (!(s instanceof Point)) {
                continue;
            }
            if (structuralPointIds !== undefined && !structuralPointIds.has(s.id)) {
                continue;
            }
            const pPx = drawingToAiPixel(vp, s.position);
            const d = Math.hypot(px - pPx.x, py - pPx.y);
            if (d < bestDist) {
                bestDist = d;
                bestPoint = { shape: s, dist: d };
            }
        }
    }

    // 2. 角記号の検索（弧上の3サンプル点との最短距離で判定）
    if (requiredKind === undefined || requiredKind === "angle") {
        const baseR = Math.min(vp.width, vp.height) * 0.07;
        let bestDist = 18;
        const arcFractions = [0.25, 0.5, 0.75];
        for (const s of visibleShapes) {
            if (!(s instanceof Angle)) {
                continue;
            }
            const [start, end] = s.startEndAngle();
            const twoPi = 2 * Math.PI;
            const span = (((end - start) % twoPi) + twoPi) % twoPi;
            const acuteScale = span < Math.PI / 3 ? Math.min(1.8, (Math.PI / 3) / Math.max(span, 0.25)) : 1.0;
            const radiusPx = Math.min(Math.min(vp.width, vp.height) * 0.16, baseR * acuteScale);
            const rDraw = (radiusPx * 0.85) / vp.scale;
            let minArcDist = Infinity;
            for (const frac of arcFractions) {
                const theta = start + span * frac;
                const samplePos = s.intersection.position.add(
                    new Vec2(Math.cos(theta) * rDraw, Math.sin(theta) * rDraw)
                );
                const samplePx = drawingToAiPixel(vp, samplePos);
                const d = Math.hypot(px - samplePx.x, py - samplePx.y);
                if (d < minArcDist) {
                    minArcDist = d;
                }
            }
            if (minArcDist < bestDist) {
                bestDist = minArcDist;
                bestAngle = { shape: s, dist: minArcDist };
            }
        }
    }

    if (bestPoint !== undefined && bestAngle !== undefined) {
        return bestPoint.dist <= bestAngle.dist ? bestPoint.shape : bestAngle.shape;
    }
    if (bestPoint !== undefined) {
        return bestPoint.shape;
    }
    if (bestAngle !== undefined) {
        return bestAngle.shape;
    }

    // 3. 寸法記号の検索（共線に重なる全体/部分の記号を区別するため、線分距離18px以内で中点距離によるタイブレークを行う）
    if (requiredKind === undefined || requiredKind === "length") {
        let bestSym: LengthSymbol | undefined;
        let bestScore = Infinity;
        for (const s of visibleShapes) {
            if (!(s instanceof LengthSymbol)) {
                continue;
            }
            const pA = drawingToAiPixel(vp, s.pointA.position);
            const pB = drawingToAiPixel(vp, s.pointB.position);
            const midX = (pA.x + pB.x) * 0.5;
            const midY = (pA.y + pB.y) * 0.5;
            const dMid = Math.hypot(px - midX, py - midY);
            const dSeg = pixelLineDistance(px, py, pA.x, pA.y, pB.x, pB.y, false);
            if (Math.min(dMid, dSeg) < 18) {
                const score = dSeg + 0.05 * dMid;
                if (score < bestScore) {
                    bestScore = score;
                    bestSym = s;
                }
            }
        }
        if (bestSym !== undefined) {
            return bestSym;
        }
    }

    // 4. 直線・線分の検索
    if (requiredKind === undefined || requiredKind === "line") {
        let bestLine: AbstractLine | undefined;
        let bestDist = 14;
        for (const s of visibleShapes) {
            if (!(s instanceof AbstractLine)) {
                continue;
            }
            const pA = drawingToAiPixel(vp, s.pointA.position);
            const pB = drawingToAiPixel(vp, s.pointA.position.add(s.e));
            const isSegment = s.constructor.name === "LineByPoints" && (s as { lineKind?: number }).lineKind === 0;
            let d: number;
            if (isSegment) {
                const segB = drawingToAiPixel(vp, (s as unknown as { pointB: Point }).pointB.position);
                d = pixelLineDistance(px, py, pA.x, pA.y, segB.x, segB.y, false);
            }
            else {
                d = pixelLineDistance(px, py, pA.x, pA.y, pB.x, pB.y, true);
            }
            if (d < bestDist) {
                bestDist = d;
                bestLine = s;
            }
        }
        if (bestLine !== undefined) {
            return bestLine;
        }
    }

    return undefined;
}

/**
 * @brief 既存の1:1重複を除いて対応ペアを登録する。
 * @param list 登録先ペア配列。
 * @param a 定理側要素。
 * @param b 本図側要素。
 */
function upsertPair<T>(list: [T, T][], a: T, b: T): void {
    for (let i = list.length - 1; i >= 0; i--) {
        if (list[i][0] === a || list[i][1] === b) {
            list.splice(i, 1);
        }
    }
    list.push([a, b]);
}

/**
 * @brief オフスクリーン一時環境を生成し、指定JSONを再生して仮定スナップショットと可視フィルタを構成する。
 * @param parentEnv 定理適用コールバックを継承する親環境。
 * @param jsonData 再生対象の作図JSON。
 * @param limitSteps 再生ステップ数上限（未指定時は最後まで）。
 * @param applyTheoremVisibility trueのとき、theoremStartIndex時点の図形＋主張IDのみ表示する。
 * @return 生成したオフスクリーン環境・仮定スナップショット・破棄関数。
 */
async function buildOffscreenEnv(
    parentEnv: Env,
    jsonData: unknown,
    limitSteps?: number,
    applyTheoremVisibility = false
): Promise<{
    readonly tempEnv: Env;
    readonly hypothesisSnapshot: TheoremHypothesisSnapshot | undefined;
    readonly conclusionIds: string[];
    readonly dispose: () => void;
}> {
    const data = jsonData as Record<string, unknown>;
    const hasStart = typeof data.theoremStartIndex === "number";
    const startIndex = hasStart ? (data.theoremStartIndex as number) : 0;
    const conclusionIds: string[] = Array.isArray(data.theoremConclusionShapeIds)
        ? data.theoremConclusionShapeIds.filter(
            /**
             * @brief 文字列IDのみ残す。
             * @param id 検査対象。
             * @return 文字列ならtrue。
             */
            (id: unknown): id is string => typeof id === "string")
        : [];

    const tempEnv = new Env();
    tempEnv.applyTheoremOperation = parentEnv.applyTheoremOperation;
    const host = document.createElement("div");
    host.style.position = "fixed";
    host.style.left = "-9999px";
    host.style.top = "-9999px";
    host.style.width = "960px";
    host.style.height = "480px";

    const tempPlane = new Plane(tempEnv);
    tempPlane.editMode = false;
    tempPlane.canvas_block.div.style.width = "100%";
    tempPlane.canvas_block.div.style.height = "100%";
    tempPlane.canvas_block.div.style.position = "relative";

    const tempRoot = $grid({
        rows: "100%",
        columns: "100%",
        children: [tempPlane.canvas_block],
    });
    tempRoot.div.style.width = "100%";
    tempRoot.div.style.height = "100%";
    host.append(tempRoot.div);
    document.body.append(host);

    await initPlane(tempEnv, tempPlane, tempRoot);
    initRelations(tempEnv);

    const ops = await loadOperationsJSON(tempEnv, data);
    tempEnv.playback.View__isPlayBack = true;
    tempEnv.setPlayMode(PlayMode.fastForward);
    const pb = new PlayBack(tempEnv, tempEnv.view, ops);
    tempEnv.playback.playBackOperations = pb;

    let hypothesisSnapshot: TheoremHypothesisSnapshot | undefined;
    let idx = 0;
    while (!pb.done()) {
        if (limitSteps !== undefined && idx >= limitSteps) {
            break;
        }
        if (hasStart && idx === startIndex) {
            hypothesisSnapshot = snapshotTheoremHypotheses(tempEnv);
        }
        await pb.stepSilent();
        idx++;
    }
    if (hasStart && hypothesisSnapshot === undefined && limitSteps === undefined) {
        hypothesisSnapshot = snapshotTheoremHypotheses(tempEnv);
    }

    tempEnv.playback.View__isPlayBack = false;
    tempEnv.setPlayMode(PlayMode.stop);

    if (applyTheoremVisibility && hasStart) {
        const conclusionSet = new Set<string>(conclusionIds);
        const visibleEntities = new Set<MathEntity>();
        for (const shape of tempEnv.view.shapes) {
            const createdAt = pb.shapeToIndex.get(shape);
            if (createdAt !== undefined && createdAt <= startIndex) {
                visibleEntities.add(shape);
                const subShapes: MathEntity[] = [];
                shape.getAllShapes(subShapes);
                for (const sub of subShapes) {
                    visibleEntities.add(sub);
                }
            }
        }
        for (const id of conclusionSet) {
            const widget = tempEnv.idMap.get(id);
            if (widget instanceof MathEntity) {
                visibleEntities.add(widget);
            }
        }
        for (const entity of tempEnv.view.allShapes()) {
            if (visibleEntities.has(entity)) {
                entity.visible = true;
                entity.show();
            }
            else {
                entity.visible = false;
                entity.hide();
            }
        }
    }

    tempEnv.view.resetMode();
    tempEnv.view.renderNow();

    return {
        tempEnv,
        hypothesisSnapshot,
        conclusionIds,
        dispose: () => {
            tempEnv.dispose();
            host.remove();
        },
    };
}

/**
 * @brief 通常モードのキャンバスクリック解決結果を表す。
 */
interface ResolvedCanvasClick {
    /**
     * @brief 送信する作図座標（点スナップ時は点座標、それ以外はクリック座標）。
     */
    readonly pos: Vec2;
    /**
     * @brief ヒットした図形ID。該当なしまたは自由クリック時はundefined。
     */
    readonly shapeId: string | undefined;
}

/**
 * @brief 指定ビューポート上のピクセル座標から、最近傍の可視点を検索する。
 * @param env 検索対象の作図環境。
 * @param vp 表示ビューポート。
 * @param px クリックX座標（px）。
 * @param py クリックY座標（px）。
 * @param maxDistPx 最大許容距離（px）。
 * @return 見つかった点。該当なしならundefined。
 */
function findHitPointInViewport(
    env: Env,
    vp: AiRectViewport,
    px: number,
    py: number,
    maxDistPx: number
): Point | undefined {
    if (env.view === undefined) {
        return undefined;
    }
    let best: Point | undefined;
    let bestDist = maxDistPx;
    for (const s of env.view.allRealShapes()) {
        if (!s.visible || !(s instanceof Point)) {
            continue;
        }
        const pPx = drawingToAiPixel(vp, s.position);
        const d = Math.hypot(px - pPx.x, py - pPx.y);
        if (d < bestDist) {
            bestDist = d;
            best = s;
        }
    }
    return best;
}

/**
 * @brief 指定ビューポート上のピクセル座標から、最近傍の可視直線・線分・円弧を検索する。
 * @param env 検索対象の作図環境。
 * @param vp 表示ビューポート。
 * @param px クリックX座標（px）。
 * @param py クリックY座標（px）。
 * @param maxDistPx 最大許容距離（px）。
 * @param includeCircles 円・円弧も対象に含める場合はtrue。
 * @return 見つかった直線または円弧。該当なしならundefined。
 */
function findHitCurveInViewport(
    env: Env,
    vp: AiRectViewport,
    px: number,
    py: number,
    maxDistPx: number,
    includeCircles: boolean
): AbstractLine | CircleArc | undefined {
    if (env.view === undefined) {
        return undefined;
    }
    let best: AbstractLine | CircleArc | undefined;
    let bestDist = maxDistPx;
    for (const s of env.view.allRealShapes()) {
        if (!s.visible) {
            continue;
        }
        if (s instanceof AbstractLine) {
            const pA = drawingToAiPixel(vp, s.pointA.position);
            const pB = drawingToAiPixel(vp, s.pointA.position.add(s.e));
            const isSegment = s.constructor.name === "LineByPoints" && (s as { lineKind?: number }).lineKind === 0;
            let d: number;
            if (isSegment) {
                const segB = drawingToAiPixel(vp, (s as unknown as { pointB: Point }).pointB.position);
                d = pixelLineDistance(px, py, pA.x, pA.y, segB.x, segB.y, false);
            }
            else {
                d = pixelLineDistance(px, py, pA.x, pA.y, pB.x, pB.y, true);
            }
            if (d < bestDist) {
                bestDist = d;
                best = s;
            }
        }
        else if (includeCircles && s instanceof CircleArc) {
            const cPx = drawingToAiPixel(vp, s.center.position);
            const rPx = s.radius() * vp.scale;
            const d = Math.abs(Math.hypot(px - cPx.x, py - cPx.y) - rPx);
            if (d < bestDist) {
                bestDist = d;
                best = s;
            }
        }
    }
    return best;
}

/**
 * @brief ピクセル座標が2D多角形の内部にあるか偶奇法（レイキャスティング）で判定する。
 * @param px クリックX座標（px）。
 * @param py クリックY座標（px）。
 * @param verts 多角形頂点のピクセル座標列。
 * @return 内部ならtrue。
 */
function isPointInPixelPolygon(px: number, py: number, verts: { x: number; y: number }[]): boolean {
    let inside = false;
    for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
        const xi = verts[i].x;
        const yi = verts[i].y;
        const xj = verts[j].x;
        const yj = verts[j].y;
        const intersects = ((yi > py) !== (yj > py))
            && (px < ((xj - xi) * (py - yi)) / ((yj - yi) + 1e-12) + xi);
        if (intersects) {
            inside = !inside;
        }
    }
    return inside;
}

/**
 * @brief 指定ビューポート上のピクセル座標から、該当する可視多角形を検索する。
 * @param env 検索対象の作図環境。
 * @param vp 表示ビューポート。
 * @param px クリックX座標（px）。
 * @param py クリックY座標（px）。
 * @return 見つかった多角形。該当なしならundefined。
 */
function findHitPolygonInViewport(
    env: Env,
    vp: AiRectViewport,
    px: number,
    py: number
): Polygon | undefined {
    if (env.view === undefined) {
        return undefined;
    }
    let bestInside: Polygon | undefined;
    let bestInsideArea = Infinity;
    let bestNear: Polygon | undefined;
    let bestNearDist = 24;

    for (const s of env.view.allRealShapes()) {
        if (!s.visible || !(s instanceof Polygon) || s.points.length < 3) {
            continue;
        }
        const verts = s.points.map(
            /**
             * @brief 多角形頂点をピクセル座標へ変換する。
             * @param p 頂点。
             * @return ピクセル座標。
             */
            p => drawingToAiPixel(vp, p.position));
        if (isPointInPixelPolygon(px, py, verts)) {
            let area2 = 0;
            for (let i = 0; i < verts.length; i++) {
                const j = (i + 1) % verts.length;
                area2 += verts[i].x * verts[j].y - verts[j].x * verts[i].y;
            }
            const area = Math.abs(area2) * 0.5;
            if (area < bestInsideArea) {
                bestInsideArea = area;
                bestInside = s;
            }
            continue;
        }
        let cx = 0;
        let cy = 0;
        let minEdgeDist = Infinity;
        for (let i = 0; i < verts.length; i++) {
            const j = (i + 1) % verts.length;
            cx += verts[i].x;
            cy += verts[i].y;
            const dEdge = pixelLineDistance(px, py, verts[i].x, verts[i].y, verts[j].x, verts[j].y, false);
            if (dEdge < minEdgeDist) {
                minEdgeDist = dEdge;
            }
        }
        const dCenter = Math.hypot(px - cx / verts.length, py - cy / verts.length);
        const d = Math.min(minEdgeDist, dCenter);
        if (d < bestNearDist) {
            bestNearDist = d;
            bestNear = s;
        }
    }
    return bestInside ?? bestNear;
}

/**
 * @brief 通常モードのアクティブツールに応じて、AIビューポート基準でクリック座標と図形IDを解決する。
 * @param env 作図環境。
 * @param vp メインキャンバスのAIビューポート。
 * @param px クリックX座標（px）。
 * @param py クリックY座標（px）。
 * @param activeTool 現在選択中のツール名。
 * @return スナップ後の作図座標と図形ID。
 */
function resolveNormalCanvasClick(
    env: Env,
    vp: AiRectViewport,
    px: number,
    py: number,
    activeTool: string
): ResolvedCanvasClick {
    const drawPos = aiPixelToDrawing(vp, px, py);

    switch (activeTool) {
        case "TriangleCongruenceBuilder":
        case "TriangleSimilarityBuilder":
        case "LengthSymbolBuilder": {
            const pt = findHitPointInViewport(env, vp, px, py, 18);
            if (pt !== undefined) {
                return { pos: pt.position, shapeId: pt.id };
            }
            return { pos: drawPos, shapeId: undefined };
        }
        case "LineSegmentBuilder":
        case "PolygonBuilder":
        case "CircleByPointBuilder":
        case "ArcByPointBuilder": {
            const pt = findHitPointInViewport(env, vp, px, py, 16);
            if (pt !== undefined) {
                return { pos: pt.position, shapeId: pt.id };
            }
            return { pos: drawPos, shapeId: undefined };
        }
        case "CircleByRadiusBuilder": {
            const builder = env.tool.Builder__tool as { center?: Point } | undefined;
            if (builder?.center === undefined) {
                const pt = findHitPointInViewport(env, vp, px, py, 16);
                if (pt !== undefined) {
                    return { pos: pt.position, shapeId: pt.id };
                }
                return { pos: drawPos, shapeId: undefined };
            }
            const sym = findHitMatchableShape(env, vp, px, py, "length");
            return { pos: drawPos, shapeId: sym?.id };
        }
        case "ArcByRadiusBuilder": {
            const builder = env.tool.Builder__tool as {
                lengthSymbol?: LengthSymbol;
                circle?: CircleArc;
                center?: Point;
            } | undefined;
            if (builder?.lengthSymbol === undefined && builder?.circle === undefined) {
                const sym = findHitMatchableShape(env, vp, px, py, "length");
                if (sym !== undefined) {
                    return { pos: drawPos, shapeId: sym.id };
                }
                const pt = findHitPointInViewport(env, vp, px, py, 14);
                if (pt !== undefined) {
                    return { pos: pt.position, shapeId: pt.id };
                }
                const curve = findHitCurveInViewport(env, vp, px, py, 16, true);
                if (curve instanceof CircleArc) {
                    return { pos: drawPos, shapeId: curve.id };
                }
                return { pos: drawPos, shapeId: undefined };
            }
            const pt = findHitPointInViewport(env, vp, px, py, 16);
            if (pt !== undefined) {
                return { pos: pt.position, shapeId: pt.id };
            }
            return { pos: drawPos, shapeId: undefined };
        }
        case "PointBuilder": {
            const curve = findHitCurveInViewport(env, vp, px, py, 14, true);
            return { pos: drawPos, shapeId: curve?.id };
        }
        case "ParallelLineBuilder":
        case "PerpendicularLineBuilder": {
            const builder = env.tool.Builder__tool as {
                line?: AbstractLine;
                point?: Point;
                pointA?: Point;
            } | undefined;
            const hasLine = builder?.line !== undefined;
            const hasPoint = builder?.point !== undefined || builder?.pointA !== undefined;
            if (hasLine && !hasPoint) {
                const pt = findHitPointInViewport(env, vp, px, py, 18);
                if (pt !== undefined) {
                    return { pos: pt.position, shapeId: pt.id };
                }
                return { pos: drawPos, shapeId: undefined };
            }
            if (hasPoint && !hasLine) {
                const line = findHitCurveInViewport(env, vp, px, py, 18, false);
                return { pos: drawPos, shapeId: line?.id };
            }
            const nearPt = findHitPointInViewport(env, vp, px, py, 12);
            if (nearPt !== undefined) {
                return { pos: nearPt.position, shapeId: nearPt.id };
            }
            const line = findHitCurveInViewport(env, vp, px, py, 18, false);
            return { pos: drawPos, shapeId: line?.id };
        }
        case "AngleBuilder":
        case "ParallelConstraintBuilder":
        case "PerpendicularConstraintBuilder": {
            const line = findHitCurveInViewport(env, vp, px, py, 18, false);
            return { pos: drawPos, shapeId: line?.id };
        }
        case "IntersectionBuilder":
        case "CaseSplitBuilder": {
            const curve = findHitCurveInViewport(env, vp, px, py, 18, true);
            return { pos: drawPos, shapeId: curve?.id };
        }
        case "AngleEqualityBuilder": {
            const angle = findHitMatchableShape(env, vp, px, py, "angle");
            return { pos: drawPos, shapeId: angle?.id };
        }
        case "LengthEqualityBuilder": {
            const builder = env.tool.Builder__tool as {
                lengthSymbolA?: LengthSymbol;
                lengthSymbolB?: LengthSymbol;
                lengthEqualityReason?: number;
            } | undefined;
            // common_circle(102)で2つの長さ記号選択後は3クリック目の円・円弧を優先ヒットする。
            if (builder?.lengthEqualityReason === 102 && builder.lengthSymbolA !== undefined && builder.lengthSymbolB !== undefined) {
                const curve = findHitCurveInViewport(env, vp, px, py, 18, true);
                if (curve instanceof CircleArc) {
                    return { pos: drawPos, shapeId: curve.id };
                }
            }
            const sym = findHitMatchableShape(env, vp, px, py, "length");
            return { pos: drawPos, shapeId: sym?.id };
        }
        case "AreaEqualityBuilder": {
            const poly = findHitPolygonInViewport(env, vp, px, py);
            return { pos: drawPos, shapeId: poly?.id };
        }
        case "PseudoEquationBuilder": {
            const builder = env.tool.Builder__tool as { kind?: number } | undefined;
            const eqKind = typeof builder?.kind === "number" ? builder.kind : PseudoEquationKind.none;
            if (
                eqKind === PseudoEquationKind.angle_sum_pi
                || eqKind === PseudoEquationKind.angle_sum_right
                || eqKind === PseudoEquationKind.angle_sum_2pi
                || eqKind === PseudoEquationKind.angle_sum_equal
            ) {
                const hitAngle = findHitMatchableShape(env, vp, px, py, "angle");
                return { pos: drawPos, shapeId: hitAngle?.id };
            }
            if (
                eqKind === PseudoEquationKind.length_sum_equal
                || eqKind === PseudoEquationKind.length_ratio
            ) {
                const hitLen = findHitMatchableShape(env, vp, px, py, "length");
                return { pos: drawPos, shapeId: hitLen?.id };
            }
            if (
                eqKind === PseudoEquationKind.area_sum_equal
                || eqKind === PseudoEquationKind.area_half_equal
            ) {
                const hitPoly = findHitPolygonInViewport(env, vp, px, py);
                return { pos: drawPos, shapeId: hitPoly?.id };
            }
            const hitAngle = findHitMatchableShape(env, vp, px, py, "angle");
            if (hitAngle !== undefined) {
                return { pos: drawPos, shapeId: hitAngle.id };
            }
            const hitLen = findHitMatchableShape(env, vp, px, py, "length");
            if (hitLen !== undefined) {
                return { pos: drawPos, shapeId: hitLen.id };
            }
            const hitPoly = findHitPolygonInViewport(env, vp, px, py);
            return { pos: drawPos, shapeId: hitPoly?.id };
        }
        case "EqualityConstraintBuilder": {
            const hitAngle = findHitMatchableShape(env, vp, px, py, "angle");
            if (hitAngle !== undefined) {
                return { pos: drawPos, shapeId: hitAngle.id };
            }
            const hitLen = findHitMatchableShape(env, vp, px, py, "length");
            if (hitLen !== undefined) {
                return { pos: drawPos, shapeId: hitLen.id };
            }
            const hitPoly = findHitPolygonInViewport(env, vp, px, py);
            return { pos: drawPos, shapeId: hitPoly?.id };
        }
        default: {
            return { pos: drawPos, shapeId: undefined };
        }
    }
}

/**
 * @brief AI証明セッション全体の状態・クリックルーティング・定理候補キュー・自動定理適用を管理するクラス。
 */
export class AiProofSession {
    /**
     * @brief 現在のワークスペースモード。
     */
    private mode: AiWorkspaceMode = "normal";
    /**
     * @brief 理由選択待ちのツール名。
     */
    private pendingMenuToolName: string | undefined;
    /**
     * @brief 目標画面描画用のオフスクリーン環境。
     */
    private goalEnv: Env | undefined;
    /**
     * @brief 目標環境の破棄関数。
     */
    private disposeGoalEnv: (() => void) | undefined;
    /**
     * @brief 目標環境の主張図形ID一覧。
     */
    private goalConclusionShapeIds: string[] = [];
    /**
     * @brief 抽出済みの証明目標集合。
     */
    private goalSet: TheoremGoalSet | null = null;
    /**
     * @brief 進行中の定理対応付け状態。
     */
    private theoremMatching: ActiveTheoremMatching | undefined;
    /**
     * @brief 現盤面状態でキャンセル（却下）された定理候補一覧。
     */
    private rejectedCandidates: CandidateSignature[] = [];
    /**
     * @brief 適用済みの定理候補一覧。
     */
    private appliedCandidates: CandidateSignature[] = [];
    /**
     * @brief 有効候補が0件で定理適用アイコンが無効表示中かどうか。
     */
    private theoremDetectDisabled = false;
    /**
     * @brief 却下リストの有効基準となる盤面状態キー。
     */
    private lastBoardKey = "";
    /**
     * @brief 現在の問題JSON（仮定への高速巻き戻しリプレイ用）。
     */
    private initialDrawingData: Record<string, unknown> | undefined;
    /**
     * @brief 現在の問題の仮定終了ステップ番号。
     */
    private initialTheoremStartIndex = 0;
    /**
     * @brief 定理ファイル名ごとの定理JSONキャッシュ（リプレイ高速化用）。
     */
    private readonly theoremJsonCache = new Map<string, unknown>();

    /**
     * @brief AI証明セッションを初期化する。
     * @param env メインの作図環境。
     * @param executeSingleOp 単一操作JSONを実行するコールバック。
     */
    constructor(
        /**
         * @brief メインの作図環境。
         */
        private readonly env: Env,
        /**
         * @brief 単一操作JSONを実行するコールバック。
         */
        private readonly executeSingleOp: ExecuteSingleOperationFn
    ) {
        this.lastBoardKey = this.computeBoardKey();
    }

    /**
     * @brief 現在の盤面状態キー（図形数と関係ログ数）を返す。
     * @return 状態キー文字列。
     */
    private computeBoardKey(): string {
        const view = this.env.view;
        if (view === undefined) {
            return "0:0";
        }
        return `${view.shapes.length}:${view.relationLogs.length}`;
    }

    /**
     * @brief 盤面に新しい図形や関係が増えた場合、却下リストと定理適用無効表示をリセットする。
     */
    private syncBoardChange(): void {
        const currentKey = this.computeBoardKey();
        if (currentKey !== this.lastBoardKey) {
            this.lastBoardKey = currentKey;
            this.rejectedCandidates = [];
            this.theoremDetectDisabled = false;
        }
    }

    /**
     * @brief 進行中の定理対応付け環境を破棄して解除する。
     */
    private clearTheoremMatching(): void {
        if (this.theoremMatching !== undefined) {
            this.theoremMatching.disposeTheoremEnv();
            this.theoremMatching = undefined;
        }
    }

    /**
     * @brief セッションの全資源を解放し初期状態へ戻す。
     */
    reset(): void {
        this.clearTheoremMatching();
        if (this.disposeGoalEnv !== undefined) {
            this.disposeGoalEnv();
            this.disposeGoalEnv = undefined;
            this.goalEnv = undefined;
        }
        this.goalConclusionShapeIds = [];
        this.goalSet = null;
        this.initialDrawingData = undefined;
        this.initialTheoremStartIndex = 0;
        this.mode = "normal";
        this.pendingMenuToolName = undefined;
        this.rejectedCandidates = [];
        this.appliedCandidates = [];
        this.theoremDetectDisabled = false;
        this.lastBoardKey = this.computeBoardKey();
    }

    /**
     * @brief goalEnvとgoalSetを保持したまま、メインキャンバスとセッション状態を仮定作図完了時点へ巻き戻す。
     * @details 探索（Beam Search等）でオフスクリーン目標環境を再構築せずに高速ロールバックするために使用する。
     */
    private async replayAssumptionsToStart(): Promise<void> {
        if (this.initialDrawingData === undefined) {
            throw new Error("AI証明セッションが初期化されていません。先に initProofSession を実行してください。");
        }
        this.clearTheoremMatching();
        this.mode = "normal";
        this.pendingMenuToolName = undefined;
        this.rejectedCandidates = [];
        this.appliedCandidates = [];
        this.theoremDetectDisabled = false;

        const view = this.env.view!;
        view.clearCanvas();
        const ops = await loadOperationsJSON(this.env, this.initialDrawingData);
        this.env.playback.View__isPlayBack = true;
        this.env.setPlayMode(PlayMode.fastForward);
        const pb = new PlayBack(this.env, view, ops);
        this.env.playback.playBackOperations = pb;
        let idx = 0;
        while (!pb.done() && idx < this.initialTheoremStartIndex) {
            await pb.stepSilent();
            idx++;
        }
        this.env.playback.View__isPlayBack = false;
        this.env.setPlayMode(PlayMode.stop);
        this.env.playback.playBackOperations = undefined;
        view.resetMode();
        view.renderNow();

        this.lastBoardKey = this.computeBoardKey();
    }

    /**
     * @brief 定理JSONを読み込み、仮定作図（theoremStartIndexまで）＋目標画面（goalEnv）＋証明目標（goalSet）を初期化する。
     * @param drawingJson 問題となる定理JSONオブジェクト。
     * @return 初期化された目標集合と開始時点の評価。
     */
    async initProofSession(drawingJson: unknown): Promise<{
        readonly goalSet: TheoremGoalSet;
        readonly goalEvaluation: TheoremGoalEvaluation;
        readonly theoremStartIndex: number;
    }> {
        this.reset();
        const data = drawingJson as Record<string, unknown>;
        const startIndex = typeof data.theoremStartIndex === "number" ? data.theoremStartIndex : 0;

        // 1. 仮定状態と完了状態のオフスクリーン環境を構築して goalSet と goalEnv を作る。
        const startHandle = await buildOffscreenEnv(this.env, data, startIndex, false);
        const goalHandle = await buildOffscreenEnv(this.env, data, undefined, true);
        try {
            this.goalSet = extractTheoremGoals(startHandle.tempEnv, goalHandle.tempEnv, goalHandle.conclusionIds);
        }
        finally {
            startHandle.dispose();
        }
        this.goalEnv = goalHandle.tempEnv;
        this.disposeGoalEnv = goalHandle.dispose;
        this.goalConclusionShapeIds = goalHandle.conclusionIds;
        this.initialDrawingData = data;
        this.initialTheoremStartIndex = startIndex;

        // 2. メイン環境を theoremStartIndex まで仮定作図する。
        await this.replayAssumptionsToStart();

        const evalRes = evaluateTheoremGoals(this.env, this.goalSet);
        return {
            goalSet: this.goalSet,
            goalEvaluation: evalRes,
            theoremStartIndex: startIndex,
        };
    }

    /**
     * @brief 仮定作図時点へ高速に巻き戻したうえで指定行動列を一括リプレイし、最新画面・評価・状態サマリーを返す。
     * @param actions 仮定時点から順に実行するクリック・定理候補投入の行動列。
     * @return リプレイ結果と最新キャプチャ情報。
     */
    async replaySessionActions(actions: AiSessionReplayAction[]): Promise<AiReplaySessionResult> {
        await this.replayAssumptionsToStart();
        let lastClickResult: AiClickExecutionResult | null = null;
        let lastSubmitResult: AiSubmitCandidatesResult | null = null;

        for (const action of actions) {
            if (action.kind === "click") {
                lastClickResult = await this.executeAiClick(action.u, action.v);
            }
            else if (action.kind === "submit_candidates") {
                lastSubmitResult = await this.submitTheoremCandidates(action.candidates, action.options);
            }
        }

        const capture = this.captureWorkspace();
        const view = this.env.view!;
        const stateSummary = {
            shapeCount: view.shapes.length,
            relationCount: view.relationLogs.length,
            statementCount: view.shapes.filter(
                /**
                 * @brief 推論・証明ステートメントか判定する。
                 * @param s 図形エンティティ。
                 * @return Statementのインスタンスならtrue。
                 */
                s => s instanceof Statement).length,
        };

        return {
            replayedCount: actions.length,
            lastClickResult,
            lastSubmitResult,
            capture,
            goalEvaluation: capture.goalEvaluation,
            stateSummary,
        };
    }

    /**
     * @brief 定理対応付け描画用の状態オブジェクトを構築する。
     * @return 描画用状態。非対応付け時はundefined。
     */
    private buildMatchingRenderState(): AiTheoremMatchingRenderState | undefined {
        const tm = this.theoremMatching;
        if (tm === undefined) {
            return undefined;
        }
        const pairedA: string[] = [];
        const pairedB: string[] = [];
        for (const [a, b] of tm.anglePairs) {
            pairedA.push(a.id);
            pairedB.push(b.id);
        }
        for (const [a, b] of tm.lengthSymbolPairs) {
            pairedA.push(a.id);
            pairedB.push(b.id);
        }
        for (const [a, b] of tm.pointPairs) {
            pairedA.push(a.id);
            pairedB.push(b.id);
        }
        for (const [a, b] of tm.linePairs) {
            pairedA.push(a.id);
            pairedB.push(b.id);
        }
        return {
            theoremEnv: tm.theoremEnv,
            theoremConclusionShapeIds: tm.conclusionShapeIds,
            angleDeg: tm.angleDeg,
            flipH: tm.flipH,
            flipV: tm.flipV,
            pendingTheoremShapeId: tm.pendingTheoremShape?.id,
            pairedTheoremShapeIds: pairedA,
            pairedDrawingShapeIds: pairedB,
            detectedObb: tm.candidate.obb,
            status: tm.status,
        };
    }

    /**
     * @brief 現在の512x512統合画面（curr/goal）とレイアウト、必要に応じターゲットマップを取得する。
     * @param options ヒントおよびターゲットマップ生成オプション。
     * @return 統合ワークスペースのキャプチャ結果。
     */
    captureWorkspace(options?: {
        readonly hintTargets?: AiClickTarget[];
        readonly hintOptions?: AiHintOptions;
        readonly targetMapOptions?: AiTargetMapOptions;
    }): AiWorkspaceCaptureResult {
        this.syncBoardChange();
        const render = renderAiWorkspace(this.env, {
            mode: this.mode,
            goalEnv: this.goalEnv,
            goalConclusionShapeIds: this.goalConclusionShapeIds,
            pendingMenuToolName: this.pendingMenuToolName,
            theoremDetectDisabled: this.theoremDetectDisabled,
            theoremMatching: this.buildMatchingRenderState(),
            hintTargets: options?.hintTargets,
            hintOptions: options?.hintOptions,
        });
        const targetMap = options?.hintTargets !== undefined
            ? computeAiTargetHeatmap(options.hintTargets, options.targetMapOptions)
            : null;
        const goalEvaluation = this.goalSet !== null ? evaluateTheoremGoals(this.env, this.goalSet) : null;

        return {
            currDataUrl: render.currDataUrl,
            goalDataUrl: render.goalDataUrl,
            mode: this.mode,
            theoremDetectDisabled: this.theoremDetectDisabled,
            matchingStatus: this.theoremMatching?.status ?? null,
            goalEvaluation,
            render,
            targetMap,
        };
    }

    /**
     * @brief 物体検出AIが出力した定理候補リストを受け取り、却下済み・適用済みを除外した最上位候補で定理対応付けモードへ入る。
     * @param candidates スコア付きの定理候補一覧。
     * @param options 候補0件時の無効化動作などのオプション。
     * @return 候補採択結果。
     */
    async submitTheoremCandidates(
        candidates: AiTheoremCandidate[],
        options?: {
            /**
             * @brief 有効候補が0件のとき定理適用アイコンを無効表示にする場合はtrue。既定はtrue。
             */
            readonly disableOnEmpty?: boolean;
        }
    ): Promise<AiSubmitCandidatesResult> {
        this.syncBoardChange();
        this.clearTheoremMatching();

        for (const cand of candidates) {
            if (cand.theoremJson !== undefined) {
                this.theoremJsonCache.set(cand.theoremFile, cand.theoremJson);
            }
        }

        const sorted = candidates.slice().sort(
            /**
             * @brief スコア降順に並べる。
             * @param a 一方の候補。
             * @param b 他方の候補。
             * @return スコア差。
             */
            (a, b) => b.score - a.score);

        let chosen: AiTheoremCandidate | undefined;
        for (const cand of sorted) {
            const sig = makeCandidateSignature(cand);
            const isRejected = this.rejectedCandidates.some(
                /**
                 * @brief 却下リストと一致するか調べる。
                 * @param r 却下済み署名。
                 * @return 一致すればtrue。
                 */
                r => signaturesMatch(r, sig));
            if (isRejected) {
                continue;
            }
            const isApplied = this.appliedCandidates.some(
                /**
                 * @brief 適用済みリストと一致するか調べる。
                 * @param a 適用済み署名。
                 * @return 一致すればtrue。
                 */
                a => signaturesMatch(a, sig));
            if (isApplied) {
                continue;
            }
            chosen = cand;
            break;
        }

        if (chosen === undefined) {
            this.mode = "normal";
            if (options?.disableOnEmpty !== false) {
                this.theoremDetectDisabled = true;
            }
            return {
                accepted: false,
                selectedTheoremFile: null,
                mode: this.mode,
                theoremDetectDisabled: this.theoremDetectDisabled,
            };
        }

        let theoremJson: unknown;
        if (chosen.theoremJson !== undefined) {
            theoremJson = chosen.theoremJson;
            this.theoremJsonCache.set(chosen.theoremFile, theoremJson);
        }
        else if (this.theoremJsonCache.has(chosen.theoremFile)) {
            theoremJson = this.theoremJsonCache.get(chosen.theoremFile);
        }
        else {
            theoremJson = JSON.parse(await readTextFile(`public/drawings/${chosen.theoremFile}`));
            this.theoremJsonCache.set(chosen.theoremFile, theoremJson);
        }

        const handle = await buildOffscreenEnv(this.env, theoremJson, undefined, true);
        this.theoremMatching = {
            candidate: chosen,
            theoremEnv: handle.tempEnv,
            disposeTheoremEnv: handle.dispose,
            hypothesisSnapshot: handle.hypothesisSnapshot,
            conclusionShapeIds: handle.conclusionIds,
            angleDeg: chosen.angleDeg ?? 0,
            flipH: chosen.flipH ?? false,
            flipV: chosen.flipV ?? false,
            anglePairs: [],
            lengthSymbolPairs: [],
            pointPairs: [],
            linePairs: [],
            pendingTheoremShape: undefined,
            status: "pending",
        };
        this.mode = "theorem_matching";
        this.pendingMenuToolName = undefined;

        return {
            accepted: true,
            selectedTheoremFile: chosen.theoremFile,
            mode: this.mode,
            theoremDetectDisabled: false,
        };
    }

    /**
     * @brief 現在の定理対応付けペアで結合グラフ探索と仮定成立チェックを実行し、一意確定＋仮定成立なら自動適用する。
     * @return 自動適用・矛盾・仮定不成立・継続の判定結果。
     */
    private tryAutoMatchAndApply(): {
        readonly outcome: "applied" | "hypothesis_failed" | "none" | "multiple";
        readonly message: string | null;
    } {
        const tm = this.theoremMatching!;
        const targetEnv = tm.theoremEnv;

        const gaPointSet = new Set<Point>();
        const gaLineSet = new Set<AbstractLine>();
        const visiblePoints: Point[] = [];
        const visibleLines: AbstractLine[] = [];
        for (const entity of targetEnv.view.allRealShapes()) {
            if (!entity.visible) {
                continue;
            }
            if (entity instanceof Point) {
                visiblePoints.push(entity);
            }
            else if (entity instanceof AbstractLine) {
                visibleLines.push(entity);
                gaLineSet.add(entity);
            }
            else if (entity instanceof Angle) {
                gaPointSet.add(entity.intersection);
                gaLineSet.add(entity.lineA);
                gaLineSet.add(entity.lineB);
            }
            else if (entity instanceof LengthSymbol) {
                gaPointSet.add(entity.pointA);
                gaPointSet.add(entity.pointB);
            }
        }
        // 2本以上の表示直線が交わる交点（次数 >= 2）は構造点としてGAに含める。
        // 1本の直線を描くためだけに置かれた次数1の補助端点はGAから除外し、ParallelLine等への適用を可能にする。
        const lineDegree = new Map<string, number>();
        for (const line of visibleLines) {
            for (const pt of getPointsFromLine(targetEnv, line)) {
                lineDegree.set(pt.id, (lineDegree.get(pt.id) ?? 0) + 1);
            }
        }
        for (const pt of visiblePoints) {
            if ((lineDegree.get(pt.id) ?? 0) >= 2) {
                gaPointSet.add(pt);
            }
        }
        for (const entity of targetEnv.view.allRealShapes()) {
            if (entity.visible && entity instanceof CircleArc && (lineDegree.get(entity.center.id) ?? 0) >= 1) {
                gaPointSet.add(entity.center);
            }
        }
        for (const [angleA] of tm.anglePairs) {
            gaPointSet.add(angleA.intersection);
            gaLineSet.add(angleA.lineA);
            gaLineSet.add(angleA.lineB);
        }
        for (const [symA] of tm.lengthSymbolPairs) {
            gaPointSet.add(symA.pointA);
            gaPointSet.add(symA.pointB);
        }
        for (const [pointA] of tm.pointPairs) {
            gaPointSet.add(pointA);
        }
        for (const [lineA] of tm.linePairs) {
            gaLineSet.add(lineA);
        }

        const pointsB: Point[] = [];
        const linesB: AbstractLine[] = [];
        for (const shape of this.env.view.allRealShapes()) {
            if (!shape.visible) {
                continue;
            }
            if (shape instanceof Point) {
                pointsB.push(shape);
            }
            else if (shape instanceof AbstractLine) {
                linesB.push(shape);
            }
        }

        /**
         * @brief 指定点・直線からマッチング用グラフを構築する。
         * @param graphEnv 対象環境。
         * @param pts 点一覧。
         * @param lns 直線一覧。
         * @param mapVec 座標・方向変換関数。
         * @return マッチング用グラフ。
         */
        const buildGraph = (
            graphEnv: Env,
            pts: Point[],
            lns: AbstractLine[],
            mapVec: (v: Vec2) => Vec2
        ): MatchGraph => {
            const ptSet = new Set<string>(pts.map(p => p.id));
            return {
                points: pts.map(p => ({ id: p.id, position: mapVec(p.position) })),
                lines: lns.map(l => ({
                    id: l.id,
                    e: mapVec(l.e),
                    pointIds: Array.from(getPointsFromLine(graphEnv, l))
                        .filter(p => ptSet.has(p.id))
                        .map(p => p.id),
                })),
            };
        };

        const mapVecA = (v: Vec2): Vec2 => transformMathVector(v, tm.angleDeg, tm.flipH, tm.flipV);
        const mapVecB = (v: Vec2): Vec2 => v;

        const toMatchAngle = (angle: Angle, mapVec: (v: Vec2) => Vec2): MatchAngle => ({
            intersectionId: angle.intersection.id,
            lineAId: angle.lineA.id,
            directionA: angle.directionA,
            eA: mapVec(angle.eA),
            lineBId: angle.lineB.id,
            directionB: angle.directionB,
            eB: mapVec(angle.eB),
        });

        const toMatchLength = (sym: LengthSymbol): MatchLengthSymbol => ({
            pointAId: sym.pointA.id,
            pointBId: sym.pointB.id,
        });

        const result = matchTheoremShapes({
            graphA: buildGraph(targetEnv, Array.from(gaPointSet), Array.from(gaLineSet), mapVecA),
            graphB: buildGraph(this.env, pointsB, linesB, mapVecB),
            anglePairs: tm.anglePairs.map(([a, b]): [MatchAngle, MatchAngle] => [
                toMatchAngle(a, mapVecA),
                toMatchAngle(b, mapVecB),
            ]),
            lengthSymbolPairs: tm.lengthSymbolPairs.map(([a, b]): [MatchLengthSymbol, MatchLengthSymbol] => [
                toMatchLength(a),
                toMatchLength(b),
            ]),
            pointPairs: tm.pointPairs.map(([a, b]): [string, string] => [a.id, b.id]),
            linePairs: tm.linePairs.map(([a, b]): [string, string] => [a.id, b.id]),
        });

        if (result.status === "none") {
            tm.status = "none";
            return { outcome: "none", message: "結合グラフの対応に矛盾があります。" };
        }
        if (result.status === "multiple") {
            tm.status = "multiple";
            return { outcome: "multiple", message: null };
        }

        // status === "unique": 仮定成立チェックを実行する。
        const solution: TheoremMatchSolution = result.solutions[0];
        const verification = verifyTheoremHypotheses({
            envA: targetEnv,
            envB: this.env,
            solution,
            anglePairs: tm.anglePairs,
            lengthSymbolPairs: tm.lengthSymbolPairs,
            theoremConclusionShapeIds: tm.conclusionShapeIds,
            hypothesisSnapshot: tm.hypothesisSnapshot,
        });
        if (!verification.satisfied) {
            tm.status = "hypothesis_failed";
            return {
                outcome: "hypothesis_failed",
                message: verification.failedReasons[0] ?? "定理の仮定条件が満たされていません。",
            };
        }

        // 仮定成立確認通過 → 自動適用して通常モードへ復帰する。
        const applied = applyTheorem({
            theoremFile: tm.candidate.theoremFile,
            envA: targetEnv,
            envB: this.env,
            solution,
            anglePairs: tm.anglePairs,
            lengthSymbolPairs: tm.lengthSymbolPairs,
            theoremConclusionShapeIds: tm.conclusionShapeIds,
        });
        if (applied.appliedCount === 0) {
            tm.status = "multiple";
            return {
                outcome: "multiple",
                message: "主張図形の対応が一意に特定できなかったため追加の対応付けが必要です。",
            };
        }
        const theoremOp = new TheoremApply(this.env, {
            theoremFile: tm.candidate.theoremFile,
            pointMap: Object.fromEntries(solution.pointMap),
            lineMap: Object.fromEntries(solution.lineMap),
            anglePairs: tm.anglePairs.map(pair => [pair[0].id, pair[1].id] as [string, string]),
            lengthSymbolPairs: tm.lengthSymbolPairs.map(pair => [pair[0].id, pair[1].id] as [string, string]),
        });
        theoremOp.shapesLength = this.env.view.shapes.length;
        theoremOp.relationLogsLength = this.env.view.relationLogs.length;
        this.env.view.addOperation(theoremOp);

        this.appliedCandidates.push(makeCandidateSignature(tm.candidate));
        this.clearTheoremMatching();
        this.mode = "normal";
        this.syncBoardChange();

        return {
            outcome: "applied",
            message: `定理を自動適用しました（拘束 ${applied.appliedCount}件）。`,
        };
    }

    /**
     * @brief 512x512統合画面上の正規化クリック座標(u, v)を受け取り、領域に応じて適切な操作へルーティング実行する。
     * @param u 正規化X座標（0〜1）。
     * @param v 正規化Y座標（0〜1）。
     * @return クリック実行結果。
     */
    async executeAiClick(u: number, v: number): Promise<AiClickExecutionResult> {
        this.syncBoardChange();
        const px = Math.max(0, Math.min(AI_FRAME_SIZE, u * AI_FRAME_SIZE));
        const py = Math.max(0, Math.min(AI_FRAME_SIZE, v * AI_FRAME_SIZE));

        const captured = this.captureWorkspace();
        const layout = captured.render.layout;

        const evalGoals = (): TheoremGoalEvaluation | null => {
            return this.goalSet !== null ? evaluateTheoremGoals(this.env, this.goalSet) : null;
        };

        // 1. 上部ツールアイコン領域（y < 64）
        if (py < AI_TOOLBAR_HEIGHT) {
            let hitBtn = layout.toolButtons.find(
                /**
                 * @brief ボタン矩形内にクリック位置があるか判定する。
                 * @param b ツールボタン配置。
                 * @return 矩形内ならtrue。
                 */
                b => pointInRect(b.rect, px, py));
            if (hitBtn === undefined) {
                // ボタン間の数pxの隙間に落ちた場合は、境界から6px以内の最近傍ボタンへ吸着する。
                let bestDist = 6;
                for (const b of layout.toolButtons) {
                    const dx = Math.max(b.rect.x - px, 0, px - (b.rect.x + b.rect.width));
                    const dy = Math.max(b.rect.y - py, 0, py - (b.rect.y + b.rect.height));
                    const d = Math.hypot(dx, dy);
                    if (d <= bestDist) {
                        bestDist = d;
                        hitBtn = b;
                    }
                }
            }
            if (hitBtn !== undefined) {
                const btn = hitBtn;
                if (btn.name === "TheoremApply") {
                    if (this.theoremDetectDisabled) {
                        return {
                            ok: false,
                            actionKind: "theorem_detect_disabled",
                            mode: this.mode,
                            theoremApplied: false,
                            requestTheoremDetect: false,
                            goalEvaluation: evalGoals(),
                            message: "現在の盤面では適用可能な未試行定理候補がありません。",
                        };
                    }
                    return {
                        ok: true,
                        actionKind: "enter_theorem_detect",
                        mode: this.mode,
                        theoremApplied: false,
                        requestTheoremDetect: true,
                        goalEvaluation: evalGoals(),
                        message: null,
                    };
                }

                // 定理対応付け中に別ツールを選んだ場合は、進行中の候補を却下リストへ登録してから対応付けを中断する。
                if (this.mode === "theorem_matching" && this.theoremMatching !== undefined) {
                    this.rejectedCandidates.push(makeCandidateSignature(this.theoremMatching.candidate));
                    this.clearTheoremMatching();
                }

                if (MENU_REQUIRED_TOOLS.has(btn.name)) {
                    const execRes = await this.executeSingleOp({ op: "tool", name: btn.name });
                    if (!execRes.ok) {
                        return {
                            ok: false,
                            actionKind: "miss",
                            mode: this.mode,
                            theoremApplied: false,
                            requestTheoremDetect: false,
                            goalEvaluation: evalGoals(),
                            message: execRes.error,
                        };
                    }
                    this.mode = "enum_select";
                    this.pendingMenuToolName = btn.name;
                    return {
                        ok: true,
                        actionKind: "enter_enum_select",
                        mode: this.mode,
                        theoremApplied: false,
                        requestTheoremDetect: false,
                        goalEvaluation: evalGoals(),
                        message: null,
                    };
                }

                this.mode = "normal";
                this.pendingMenuToolName = undefined;
                const execRes = await this.executeSingleOp({ op: "tool", name: btn.name });
                this.syncBoardChange();
                return {
                    ok: execRes.ok,
                    actionKind: execRes.ok ? "tool_select" : "miss",
                    mode: this.mode,
                    theoremApplied: false,
                    requestTheoremDetect: false,
                    goalEvaluation: evalGoals(),
                    message: execRes.error,
                };
            }
            return {
                ok: false,
                actionKind: "miss",
                mode: this.mode,
                theoremApplied: false,
                requestTheoremDetect: false,
                goalEvaluation: evalGoals(),
                message: "ツールボタン外をクリックしました。",
            };
        }

        // 2. 理由選択モード（enum_select）
        if (this.mode === "enum_select") {
            for (const item of layout.enumItems) {
                if (pointInRect(item.rect, px, py)) {
                    const execRes = await this.executeSingleOp({ op: "enum", value: item.value });
                    this.mode = "normal";
                    this.pendingMenuToolName = undefined;
                    this.syncBoardChange();
                    return {
                        ok: execRes.ok,
                        actionKind: execRes.ok ? "enum_select" : "miss",
                        mode: this.mode,
                        theoremApplied: false,
                        requestTheoremDetect: false,
                        goalEvaluation: evalGoals(),
                        message: execRes.error,
                    };
                }
            }
            return {
                ok: false,
                actionKind: "miss",
                mode: this.mode,
                theoremApplied: false,
                requestTheoremDetect: false,
                goalEvaluation: evalGoals(),
                message: "理由アイコン外をクリックしました。",
            };
        }

        // 3. 定理対応付けモード（theorem_matching）
        if (this.mode === "theorem_matching" && this.theoremMatching !== undefined) {
            // 3a. キャンセルボタン（端の数pxズレを許容するため8pxマージンを持たせる）
            const cancelHitRect: AiRect = {
                x: AI_CANCEL_BUTTON_RECT.x - 8,
                y: AI_CANCEL_BUTTON_RECT.y - 8,
                width: AI_CANCEL_BUTTON_RECT.width + 16,
                height: AI_CANCEL_BUTTON_RECT.height + 16,
            };
            if (pointInRect(cancelHitRect, px, py)) {
                this.rejectedCandidates.push(makeCandidateSignature(this.theoremMatching.candidate));
                this.clearTheoremMatching();
                this.mode = "normal";
                return {
                    ok: true,
                    actionKind: "theorem_cancelled",
                    mode: this.mode,
                    theoremApplied: false,
                    requestTheoremDetect: false,
                    goalEvaluation: evalGoals(),
                    message: "定理適用をキャンセルし却下リストへ登録しました。",
                };
            }

            const tm = this.theoremMatching;

            // 3b. 左領域（定理プレビュー側）のクリック（GA外の次数1補助端点は点候補から除外する）
            if (layout.theoremViewport !== null && px < 256 && py >= layout.theoremViewport.y && py <= layout.theoremViewport.y + layout.theoremViewport.height) {
                const hit = findHitMatchableShape(tm.theoremEnv, layout.theoremViewport, px, py, undefined, true);
                if (hit !== undefined) {
                    tm.pendingTheoremShape = hit;
                    return {
                        ok: true,
                        actionKind: "theorem_select_source",
                        mode: this.mode,
                        theoremApplied: false,
                        requestTheoremDetect: false,
                        goalEvaluation: evalGoals(),
                        message: null,
                    };
                }
                return {
                    ok: false,
                    actionKind: "miss",
                    mode: this.mode,
                    theoremApplied: false,
                    requestTheoremDetect: false,
                    goalEvaluation: evalGoals(),
                    message: "定理側に該当図形が見つかりませんでした。",
                };
            }

            // 3c. 右領域（本図側）のクリック
            if (px >= 256 && py >= layout.mainViewport.y && py <= layout.mainViewport.y + layout.mainViewport.height) {
                if (tm.pendingTheoremShape === undefined) {
                    return {
                        ok: false,
                        actionKind: "miss",
                        mode: this.mode,
                        theoremApplied: false,
                        requestTheoremDetect: false,
                        goalEvaluation: evalGoals(),
                        message: "先に定理側（左）の図形を選択してください。",
                    };
                }
                const requiredKind: "angle" | "length" | "point" | "line" =
                    tm.pendingTheoremShape instanceof Angle
                        ? "angle"
                        : (tm.pendingTheoremShape instanceof LengthSymbol
                            ? "length"
                            : (tm.pendingTheoremShape instanceof Point ? "point" : "line"));
                const hitB = findHitMatchableShape(this.env, layout.mainViewport, px, py, requiredKind);
                if (hitB === undefined) {
                    return {
                        ok: false,
                        actionKind: "miss",
                        mode: this.mode,
                        theoremApplied: false,
                        requestTheoremDetect: false,
                        goalEvaluation: evalGoals(),
                        message: "本図側に同種の図形が見つかりませんでした。",
                    };
                }

                const prevAnglePairs = tm.anglePairs.slice();
                const prevLengthPairs = tm.lengthSymbolPairs.slice();
                const prevPointPairs = tm.pointPairs.slice();
                const prevLinePairs = tm.linePairs.slice();

                if (tm.pendingTheoremShape instanceof Angle && hitB instanceof Angle) {
                    upsertPair(tm.anglePairs, tm.pendingTheoremShape, hitB);
                }
                else if (tm.pendingTheoremShape instanceof LengthSymbol && hitB instanceof LengthSymbol) {
                    upsertPair(tm.lengthSymbolPairs, tm.pendingTheoremShape, hitB);
                }
                else if (tm.pendingTheoremShape instanceof Point && hitB instanceof Point) {
                    upsertPair(tm.pointPairs, tm.pendingTheoremShape, hitB);
                }
                else if (tm.pendingTheoremShape instanceof AbstractLine && hitB instanceof AbstractLine) {
                    upsertPair(tm.linePairs, tm.pendingTheoremShape, hitB);
                }
                tm.pendingTheoremShape = undefined;

                const matchOutcome = this.tryAutoMatchAndApply();
                if (matchOutcome.outcome === "applied") {
                    return {
                        ok: true,
                        actionKind: "theorem_applied",
                        mode: this.mode,
                        theoremApplied: true,
                        requestTheoremDetect: false,
                        goalEvaluation: evalGoals(),
                        message: matchOutcome.message,
                    };
                }
                if (matchOutcome.outcome === "hypothesis_failed") {
                    return {
                        ok: true,
                        actionKind: "theorem_hypothesis_failed",
                        mode: this.mode,
                        theoremApplied: false,
                        requestTheoremDetect: false,
                        goalEvaluation: evalGoals(),
                        message: matchOutcome.message,
                    };
                }
                if (matchOutcome.outcome === "none") {
                    // 矛盾を引き起こした直前ペアのみ取り消し、赤×表示は維持したまま回復またはキャンセルを可能にする。
                    tm.anglePairs.splice(0, tm.anglePairs.length, ...prevAnglePairs);
                    tm.lengthSymbolPairs.splice(0, tm.lengthSymbolPairs.length, ...prevLengthPairs);
                    tm.pointPairs.splice(0, tm.pointPairs.length, ...prevPointPairs);
                    tm.linePairs.splice(0, tm.linePairs.length, ...prevLinePairs);
                    return {
                        ok: true,
                        actionKind: "theorem_match_none",
                        mode: this.mode,
                        theoremApplied: false,
                        requestTheoremDetect: false,
                        goalEvaluation: evalGoals(),
                        message: matchOutcome.message,
                    };
                }
                return {
                    ok: true,
                    actionKind: "theorem_pair_added",
                    mode: this.mode,
                    theoremApplied: false,
                    requestTheoremDetect: false,
                    goalEvaluation: evalGoals(),
                    message: null,
                };
            }

            return {
                ok: false,
                actionKind: "miss",
                mode: this.mode,
                theoremApplied: false,
                requestTheoremDetect: false,
                goalEvaluation: evalGoals(),
                message: "定理対応付け中の有効領域外をクリックしました。",
            };
        }

        // 4. 通常モード（normal）のメインキャンバス領域
        if (py >= layout.mainViewport.y && py <= layout.mainViewport.y + layout.mainViewport.height) {
            // 4a. 疑似数式カードヒットチェック
            for (const card of layout.pseudoEqCards) {
                if (pointInRect(card.rect, px, py)) {
                    const execRes = await this.executeSingleOp({ op: "click", x: 0, y: 0, shapeId: card.shapeId });
                    this.syncBoardChange();
                    return {
                        ok: execRes.ok,
                        actionKind: execRes.ok ? "canvas_click" : "miss",
                        mode: this.mode,
                        theoremApplied: false,
                        requestTheoremDetect: false,
                        goalEvaluation: evalGoals(),
                        message: execRes.error,
                    };
                }
            }

            // 4b. キャンバス作図座標へのクリック
            // 128x128ヒートマップの量子化誤差（2〜4px）やAI画面の拡大記号に追従するため、全ツール共通でAIビューポート基準のスナップとshapeId解決を行う。
            const activeTool = this.env.tool.Builder__toolName ?? "";
            const resolved = resolveNormalCanvasClick(this.env, layout.mainViewport, px, py, activeTool);

            const clickOp: Record<string, unknown> = {
                op: "click",
                x: Number(resolved.pos.x.toFixed(4)),
                y: Number(resolved.pos.y.toFixed(4)),
            };
            if (resolved.shapeId !== undefined) {
                clickOp.shapeId = resolved.shapeId;
            }
            const execRes = await this.executeSingleOp(clickOp);
            this.syncBoardChange();
            return {
                ok: execRes.ok,
                actionKind: execRes.ok ? "canvas_click" : "miss",
                mode: this.mode,
                theoremApplied: false,
                requestTheoremDetect: false,
                goalEvaluation: evalGoals(),
                message: execRes.error,
            };
        }

        return {
            ok: false,
            actionKind: "miss",
            mode: this.mode,
            theoremApplied: false,
            requestTheoremDetect: false,
            goalEvaluation: evalGoals(),
            message: "ステータスバーの無効領域をクリックしました。",
        };
    }

    /**
     * @brief 教師データ生成用に、次の正解操作JSONからクリックターゲット・距離場ターゲットマップ・ヒント付きcurr/goal画像を計算する。
     * @param opJson 次の正解操作（tool / enum / click / theorem / cancel）。
     * @param options ヒント設定およびターゲットマップ設定。
     * @return ターゲット配列・ターゲットマップ・curr/goal画像。
     */
    computeTargetForOperation(
        opJson: unknown,
        options?: {
            readonly hintOptions?: AiHintOptions;
            readonly targetMapOptions?: AiTargetMapOptions;
        }
    ): {
        readonly targets: AiClickTarget[];
        readonly targetMap: AiTargetMapResult;
        readonly currDataUrl: string;
        readonly goalDataUrl: string;
        readonly mode: AiWorkspaceMode;
    } {
        const baseCapture = this.captureWorkspace();
        const layout = baseCapture.render.layout;
        const op = opJson as Record<string, unknown>;
        const targets: AiClickTarget[] = [];

        if (op !== null && typeof op === "object") {
            const kind = op.op;
            if (kind === "tool" && typeof op.name === "string") {
                const btn = layout.toolButtons.find(b => b.name === op.name);
                if (btn !== undefined) {
                    targets.push({
                        kind: "button",
                        x: btn.rect.x,
                        y: btn.rect.y,
                        width: btn.rect.width,
                        height: btn.rect.height,
                    });
                }
            }
            else if (kind === "theorem") {
                const btn = layout.toolButtons.find(b => b.name === "TheoremApply");
                if (btn !== undefined) {
                    targets.push({
                        kind: "button",
                        x: btn.rect.x,
                        y: btn.rect.y,
                        width: btn.rect.width,
                        height: btn.rect.height,
                    });
                }
            }
            else if (kind === "cancel" && layout.cancelButton !== null) {
                targets.push({
                    kind: "button",
                    x: layout.cancelButton.x,
                    y: layout.cancelButton.y,
                    width: layout.cancelButton.width,
                    height: layout.cancelButton.height,
                });
            }
            else if (kind === "enum" && typeof op.value === "number") {
                const item = layout.enumItems.find(it => it.value === op.value);
                if (item !== undefined) {
                    targets.push({
                        kind: "button",
                        x: item.rect.x,
                        y: item.rect.y,
                        width: item.rect.width,
                        height: item.rect.height,
                    });
                }
            }
            else if (kind === "theorem_click_source" && typeof op.shapeId === "string" && this.theoremMatching !== undefined && layout.theoremViewport !== null) {
                const entity = this.theoremMatching.theoremEnv.idMap.get(op.shapeId);
                if (entity instanceof Shape) {
                    const shapeTargets = buildClickTargetsForShape(
                        this.theoremMatching.theoremEnv,
                        layout.theoremViewport,
                        entity,
                        new Vec2(0, 0),
                        "TheoremApply",
                        []
                    );
                    targets.push(...shapeTargets);
                }
            }
            else if (kind === "theorem_click_dest" && typeof op.shapeId === "string") {
                const entity = this.env.idMap.get(op.shapeId);
                if (entity instanceof Shape) {
                    const shapeTargets = buildClickTargetsForShape(
                        this.env,
                        layout.mainViewport,
                        entity,
                        new Vec2(0, 0),
                        "TheoremApply",
                        []
                    );
                    targets.push(...shapeTargets);
                }
            }
            else if (kind === "click" && typeof op.x === "number" && typeof op.y === "number") {
                const clickPos = new Vec2(op.x, op.y);
                const shapeId = typeof op.shapeId === "string" ? op.shapeId : undefined;
                const entity = shapeId !== undefined ? this.env.idMap.get(shapeId) : undefined;
                const shape = entity instanceof Shape ? entity : undefined;
                const toolName = this.env.tool.Builder__toolName ?? "";
                const shapeTargets = buildClickTargetsForShape(
                    this.env,
                    layout.mainViewport,
                    shape,
                    clickPos,
                    toolName,
                    layout.pseudoEqCards
                );
                targets.push(...shapeTargets);
            }
        }

        const withHints = this.captureWorkspace({
            hintTargets: targets,
            hintOptions: options?.hintOptions,
            targetMapOptions: options?.targetMapOptions,
        });
        return {
            targets,
            targetMap: withHints.targetMap ?? computeAiTargetHeatmap(targets, options?.targetMapOptions),
            currDataUrl: withHints.currDataUrl,
            goalDataUrl: withHints.goalDataUrl,
            mode: withHints.mode,
        };
    }

    /**
     * @brief 指定した定理JSONから物体検出合成データ用の仮定・目標テンプレートPNGを生成する。
     * @param theoremJson 定理JSONオブジェクト。
     * @param size テンプレートの1辺ピクセル数。既定は256。
     * @return 仮定・目標テンプレートPNGと正規化外接サイズ。
     */
    async captureTheoremTemplate(theoremJson: unknown, size = 256): Promise<AiTheoremTemplateResult> {
        const data = theoremJson as Record<string, unknown>;
        const startIndex = typeof data.theoremStartIndex === "number" ? data.theoremStartIndex : 0;
        const hypHandle = await buildOffscreenEnv(this.env, data, startIndex, false);
        const goalHandle = await buildOffscreenEnv(this.env, data, undefined, true);
        try {
            return renderAiTheoremTemplate(hypHandle.tempEnv, goalHandle.tempEnv, goalHandle.conclusionIds, size);
        }
        finally {
            hypHandle.dispose();
            goalHandle.dispose();
        }
    }

    /**
     * @brief 指定した本図側の図形ID群（定理適用時の対象点・角・線等）の512x512統合画面上での正規化外接矩形を返す。
     * @param shapeIds 本図側の対象図形ID一覧。
     * @return 正規化外接矩形（cx, cy, w, h）。対象が見つからない場合はnull。
     */
    computeWorkspaceBboxForShapeIds(shapeIds: string[]): {
        readonly cxNorm: number;
        readonly cyNorm: number;
        readonly wNorm: number;
        readonly hNorm: number;
    } | null {
        const cap = this.captureWorkspace();
        const vp = cap.render.layout.mainViewport;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        /**
         * @brief 点のピクセル座標を外接矩形へ取り込む。
         * @param pt 対象の点。
         */
        const includePoint = (pt: Point): void => {
            const pPx = drawingToAiPixel(vp, pt.position);
            if (pPx.x < minX) {
                minX = pPx.x;
            }
            if (pPx.y < minY) {
                minY = pPx.y;
            }
            if (pPx.x > maxX) {
                maxX = pPx.x;
            }
            if (pPx.y > maxY) {
                maxY = pPx.y;
            }
        };

        for (const id of shapeIds) {
            const ent = this.env.idMap.get(id);
            if (ent instanceof Point) {
                includePoint(ent);
            }
            else if (ent instanceof Angle) {
                includePoint(ent.intersection);
            }
            else if (ent instanceof LengthSymbol) {
                includePoint(ent.pointA);
                includePoint(ent.pointB);
            }
            else if (ent instanceof AbstractLine) {
                for (const pt of getPointsFromLine(this.env, ent)) {
                    includePoint(pt);
                }
            }
        }

        if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
            return null;
        }
        const pad = 28;
        const clampedMinX = Math.max(vp.x, minX - pad);
        const clampedMaxX = Math.min(vp.x + vp.width, maxX + pad);
        const clampedMinY = Math.max(vp.y, minY - pad);
        const clampedMaxY = Math.min(vp.y + vp.height, maxY + pad);
        const w = Math.max(36, clampedMaxX - clampedMinX);
        const h = Math.max(36, clampedMaxY - clampedMinY);
        const cx = (clampedMinX + clampedMaxX) * 0.5;
        const cy = (clampedMinY + clampedMaxY) * 0.5;
        return {
            cxNorm: cx / AI_FRAME_SIZE,
            cyNorm: cy / AI_FRAME_SIZE,
            wNorm: w / AI_FRAME_SIZE,
            hNorm: h / AI_FRAME_SIZE,
        };
    }
}
