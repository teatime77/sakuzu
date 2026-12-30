/**
 * @file plane/ts/ai_workspace.ts
 * @brief 512x512固定レイアウトのAI専用統合画面（ツールバー・キャンバス・理由選択・定理2分割・ステータスバー・ヒント・goalチャネル）を描画し、ヒット領域とターゲット変換を提供する。
 */
import { Vec2 } from "@i18n";
import type { AiClickTarget, AiHintOptions } from "./ai_target_map";
import { drawAiHints } from "./ai_target_map";
import { isPseudoEquation, PseudoEquation } from "./deduction/pseudo_equation";
import { Angle, LengthSymbol } from "./dimension_symbol";
import { assumptionColor, provedColor } from "./display_settings";
import { AngleEqualityReason, AreaEqualityReason, LengthEqualityReason, LineKind, PseudoEquationKind } from "./enums";
import type { Env } from "./env";
import { AbstractLine, Arc, ArcByPoint, ArcByRadius, Arc__getAngles, Circle, LineByPoints, Point, Polygon, Shape } from "./shape";

/**
 * @brief AI専用統合画面の1辺ピクセル数。
 */
export const AI_FRAME_SIZE = 512;
/**
 * @brief 上部ツールアイコン領域の高さ（px）。
 */
export const AI_TOOLBAR_HEIGHT = 64;
/**
 * @brief メインキャンバス領域の上端Y座標（px）。
 */
export const AI_CANVAS_Y = 64;
/**
 * @brief メインキャンバス領域の高さ（px）。
 */
export const AI_CANVAS_HEIGHT = 384;
/**
 * @brief 下部ステータスバー領域の上端Y座標（px）。
 */
export const AI_STATUS_Y = 448;
/**
 * @brief 下部ステータスバー領域の高さ（px）。
 */
export const AI_STATUS_HEIGHT = 64;

/**
 * @brief 矩形領域を表す。
 */
export interface AiRect {
    /**
     * @brief 左端ピクセルX座標。
     */
    readonly x: number;
    /**
     * @brief 上端ピクセルY座標。
     */
    readonly y: number;
    /**
     * @brief 幅（px）。
     */
    readonly width: number;
    /**
     * @brief 高さ（px）。
     */
    readonly height: number;
}

/**
 * @brief 定理適用キャンセルボタンの固定矩形領域。
 */
export const AI_CANCEL_BUTTON_RECT: AiRect = {
    x: 448,
    y: 456,
    width: 56,
    height: 48,
};

/**
 * @brief 定理対応付け時の左（定理プレビュー）領域。
 */
export const AI_THEOREM_LEFT_RECT: AiRect = {
    x: 0,
    y: AI_CANVAS_Y,
    width: 256,
    height: AI_CANVAS_HEIGHT,
};

/**
 * @brief 定理対応付け時の右（本図）領域。
 */
export const AI_THEOREM_RIGHT_RECT: AiRect = {
    x: 256,
    y: AI_CANVAS_Y,
    width: 256,
    height: AI_CANVAS_HEIGHT,
};

/**
 * @brief 通常時のメインキャンバス領域。
 */
export const AI_MAIN_CANVAS_RECT: AiRect = {
    x: 0,
    y: AI_CANVAS_Y,
    width: AI_FRAME_SIZE,
    height: AI_CANVAS_HEIGHT,
};

/**
 * @brief AIワークスペースの表示モードを表す。
 */
export type AiWorkspaceMode = "normal" | "enum_select" | "theorem_matching";

/**
 * @brief 定理対応付け時のマッチング・仮定検証ステータスを表す。
 */
export type AiTheoremMatchingStatus = "pending" | "multiple" | "none" | "hypothesis_failed";

/**
 * @brief ツールバー上の1ボタン配置情報を表す。
 */
export interface AiToolButtonLayout {
    /**
     * @brief ツール名（TheoremApplyを含む）。
     */
    readonly name: string;
    /**
     * @brief 配置矩形。
     */
    readonly rect: AiRect;
}

/**
 * @brief 理由選択ダイアログ上の1項目配置情報を表す。
 */
export interface AiEnumItemLayout {
    /**
     * @brief 理由列挙値。
     */
    readonly value: number;
    /**
     * @brief 配置矩形。
     */
    readonly rect: AiRect;
}

/**
 * @brief キャンバス内へ配置された疑似数式カードの矩形情報を表す。
 */
export interface AiPseudoEqCardLayout {
    /**
     * @brief 疑似数式のID。
     */
    readonly shapeId: string;
    /**
     * @brief カード配置矩形。
     */
    readonly rect: AiRect;
}

/**
 * @brief 矩形領域と作図座標を等方スケールで対応付けるビューポートを表す。
 */
export interface AiRectViewport {
    /**
     * @brief 描画領域の左端ピクセルX座標。
     */
    readonly x: number;
    /**
     * @brief 描画領域の上端ピクセルY座標。
     */
    readonly y: number;
    /**
     * @brief 描画領域の幅（px）。
     */
    readonly width: number;
    /**
     * @brief 描画領域の高さ（px）。
     */
    readonly height: number;
    /**
     * @brief 作図座標系の中心X。
     */
    readonly centerX: number;
    /**
     * @brief 作図座標系の中心Y。
     */
    readonly centerY: number;
    /**
     * @brief 1作図単位あたりのピクセル数（等方スケール）。
     */
    readonly scale: number;
    /**
     * @brief 回転角（度、定理プレビュー用）。既定は0。
     */
    readonly angleDeg: number;
    /**
     * @brief 左右反転フラグ（定理プレビュー用）。
     */
    readonly flipH: boolean;
    /**
     * @brief 上下反転フラグ（定理プレビュー用）。
     */
    readonly flipV: boolean;
}

/**
 * @brief 進行中ツールの選択済み図形と順序情報を表す。
 */
export interface AiSelectedShapeEntry {
    /**
     * @brief 選択済みの図形。
     */
    readonly shape: Shape;
    /**
     * @brief グループ内での1始まり選択順。
     */
    readonly order: number;
    /**
     * @brief 三角形2組などで使うグループ番号（0または1）。
     */
    readonly group: number;
}

/**
 * @brief 現在選択中ツールの操作進行状況を表す。
 */
export interface AiToolProgress {
    /**
     * @brief 選択中のツール名。
     */
    readonly toolName: string;
    /**
     * @brief 完了までの総クリック数（目安）。
     */
    readonly totalSlots: number;
    /**
     * @brief 現在までに完了しているクリック数。
     */
    readonly completedSlots: number;
    /**
     * @brief 入力途中に選択済みの図形と順序一覧。
     */
    readonly selectedShapes: AiSelectedShapeEntry[];
}

/**
 * @brief 検出された回転矩形（OBB）を表す（本図キャンバス上のガイド枠用）。
 */
export interface AiDetectedObb {
    /**
     * @brief 中心の作図座標X。
     */
    readonly cx: number;
    /**
     * @brief 中心の作図座標Y。
     */
    readonly cy: number;
    /**
     * @brief 幅（作図座標単位）。
     */
    readonly w: number;
    /**
     * @brief 高さ（作図座標単位）。
     */
    readonly h: number;
    /**
     * @brief 回転角（度）。
     */
    readonly angleDeg: number;
}

/**
 * @brief 定理対応付け描画に必要な状態を表す。
 */
export interface AiTheoremMatchingRenderState {
    /**
     * @brief 定理側(GA)の作図環境。
     */
    readonly theoremEnv: Env;
    /**
     * @brief 定理側の主張図形ID一覧（赤色表示用）。
     */
    readonly theoremConclusionShapeIds: string[];
    /**
     * @brief 定理プレビューへ適用する回転角（度）。
     */
    readonly angleDeg: number;
    /**
     * @brief 定理プレビューへ適用する左右反転フラグ。
     */
    readonly flipH: boolean;
    /**
     * @brief 定理プレビューへ適用する上下反転フラグ。
     */
    readonly flipV: boolean;
    /**
     * @brief 現在本図側の対応クリックを待機している定理側図形ID。
     */
    readonly pendingTheoremShapeId?: string;
    /**
     * @brief 既に対応付け済みの定理側図形ID一覧。
     */
    readonly pairedTheoremShapeIds: string[];
    /**
     * @brief 既に対応付け済みの本図側図形ID一覧。
     */
    readonly pairedDrawingShapeIds: string[];
    /**
     * @brief 検出された本図上の回転矩形（ガイド枠描画用）。
     */
    readonly detectedObb?: AiDetectedObb;
    /**
     * @brief 現在のマッチング・仮定検証ステータス。
     */
    readonly status: AiTheoremMatchingStatus;
}

/**
 * @brief 統合画面描画への入力オプションを表す。
 */
export interface AiWorkspaceRenderOptions {
    /**
     * @brief 現在のワークスペースモード。既定は"normal"。
     */
    readonly mode?: AiWorkspaceMode;
    /**
     * @brief 共通ビューポート計算およびgoalチャネル描画に使う目標環境。
     */
    readonly goalEnv?: Env;
    /**
     * @brief 目標環境上の主張図形ID一覧（赤色表示用）。
     */
    readonly goalConclusionShapeIds?: string[];
    /**
     * @brief 理由選択中（mode="enum_select"）のツール名。
     */
    readonly pendingMenuToolName?: string;
    /**
     * @brief 定理適用アイコンを無効状態（グレーアウト＋×）で描く場合はtrue。
     */
    readonly theoremDetectDisabled?: boolean;
    /**
     * @brief 定理対応付け中（mode="theorem_matching"）の描画状態。
     */
    readonly theoremMatching?: AiTheoremMatchingRenderState;
    /**
     * @brief 入力ヒントの重畳対象ターゲット一覧。
     */
    readonly hintTargets?: AiClickTarget[];
    /**
     * @brief 入力ヒントのカリキュラム描画設定。
     */
    readonly hintOptions?: AiHintOptions;
}

/**
 * @brief 統合画面のヒットテスト・座標変換に使うレイアウトスナップショットを表す。
 */
export interface AiWorkspaceLayout {
    /**
     * @brief 画面の1辺ピクセル数（512）。
     */
    readonly frameSize: number;
    /**
     * @brief 現在のモード。
     */
    readonly mode: AiWorkspaceMode;
    /**
     * @brief ツールバー上の全ボタン配置。
     */
    readonly toolButtons: AiToolButtonLayout[];
    /**
     * @brief 理由選択中の全項目配置（理由選択中以外は空）。
     */
    readonly enumItems: AiEnumItemLayout[];
    /**
     * @brief キャンセルボタン矩形（定理対応付け中のみ有効）。
     */
    readonly cancelButton: AiRect | null;
    /**
     * @brief 通常時・本図側のメインビューポート。
     */
    readonly mainViewport: AiRectViewport;
    /**
     * @brief 定理対応付け時の左（定理プレビュー）ビューポート。
     */
    readonly theoremViewport: AiRectViewport | null;
    /**
     * @brief キャンバス内へ配置された疑似数式カードの矩形一覧。
     */
    readonly pseudoEqCards: AiPseudoEqCardLayout[];
}

/**
 * @brief 統合画面（curr・goal）の描画結果を返す。
 */
export interface AiWorkspaceRenderResult {
    /**
     * @brief 現在画面（curr、512x512）のPNG DataURL。
     */
    readonly currDataUrl: string;
    /**
     * @brief 目標画面（goal、512x512、共通ビューポート）のPNG DataURL。
     */
    readonly goalDataUrl: string;
    /**
     * @brief ヒットテストおよびターゲットマップ生成に使うレイアウト情報。
     */
    readonly layout: AiWorkspaceLayout;
    /**
     * @brief 検出された現在ツールの進行状況。
     */
    readonly progress: AiToolProgress;
}

/**
 * @brief AIワークスペースの上部ツールバーに固定配置する24ツール一覧。
 */
export const AI_TOOLBAR_TOOL_NAMES: readonly string[] = [
    "SelectionTool",
    "PointBuilder",
    "IntersectionBuilder",
    "LineSegmentBuilder",
    "PolygonBuilder",
    "PerpendicularLineBuilder",
    "ParallelLineBuilder",
    "CircleByPointBuilder",
    "CircleByRadiusBuilder",
    "ArcByPointBuilder",
    "ArcByRadiusBuilder",
    "AngleBuilder",
    "LengthSymbolBuilder",
    "TriangleCongruenceBuilder",
    "TriangleSimilarityBuilder",
    "LengthEqualityBuilder",
    "AngleEqualityBuilder",
    "AreaEqualityBuilder",
    "EqualityConstraintBuilder",
    "ParallelConstraintBuilder",
    "PerpendicularConstraintBuilder",
    "PseudoEquationBuilder",
    "CaseSplitBuilder",
    "TheoremApply",
];

/**
 * @brief 既知事実（仮定・証明済み）の表示色。
 */
const AI_KNOWN_COLOR = assumptionColor;
/**
 * @brief 主張（ゴール）の表示色。
 */
const AI_GOAL_COLOR = provedColor;
/**
 * @brief 一般図形の表示色。
 */
const AI_NEUTRAL_COLOR = "#1e293b";
/**
 * @brief 選択中・進行中要素の強調色。
 */
const AI_ACTIVE_GREEN = "#16a34a";

/**
 * @brief ベクトル成分が有限値か判定する。
 * @param v 判定対象ベクトル。
 * @return x・yともに有限値ならtrue。
 */
function isFiniteVec2(v: Vec2 | undefined): boolean {
    if (v === undefined) {
        return false;
    }
    return Number.isFinite(v.x) && Number.isFinite(v.y);
}

/**
 * @brief 反時計回りの角度差（0以上2π未満）を返す。
 * @param start 始角（rad）。
 * @param end 終角（rad）。
 * @return 角度差（rad）。
 */
function ccwAngleSpan(start: number, end: number): number {
    const twoPi = 2 * Math.PI;
    return (((end - start) % twoPi) + twoPi) % twoPi;
}

/**
 * @brief 上部ツールバーの全24ボタンの固定配置矩形を返す。
 * @return ツールボタン配置一覧。
 */
export function buildAiToolButtonLayouts(): AiToolButtonLayout[] {
    const cols = 12;
    const cellW = 40;
    const cellH = 28;
    const gapX = 2;
    const gapY = 4;
    const totalW = cols * cellW + (cols - 1) * gapX;
    const startX = Math.floor((AI_FRAME_SIZE - totalW) * 0.5);
    const startY = 2;
    const out: AiToolButtonLayout[] = [];

    for (let i = 0; i < AI_TOOLBAR_TOOL_NAMES.length; i++) {
        const row = Math.floor(i / cols);
        const col = i % cols;
        out.push({
            name: AI_TOOLBAR_TOOL_NAMES[i],
            rect: {
                x: startX + col * (cellW + gapX),
                y: startY + row * (cellH + gapY),
                width: cellW,
                height: cellH,
            },
        });
    }
    return out;
}

/**
 * @brief メニュー必須ツール名に対応する理由列挙値の一覧を返す。
 * @param toolName ツール名。
 * @return 理由列挙値の配列。
 */
export function getEnumValuesForTool(toolName: string): number[] {
    switch (toolName) {
        case "LengthEqualityBuilder": {
            return [
                LengthEqualityReason.radii_equal,
                LengthEqualityReason.common_circle,
                LengthEqualityReason.congruent_triangles,
                LengthEqualityReason.equivalence_class,
                LengthEqualityReason.pseudo_equation,
            ];
        }
        case "AngleEqualityBuilder": {
            return [
                AngleEqualityReason.congruent_triangles,
                AngleEqualityReason.similar_triangles,
                AngleEqualityReason.pseudo_equation,
                AngleEqualityReason.equivalence_class,
            ];
        }
        case "AreaEqualityBuilder": {
            return [
                AreaEqualityReason.congruent_triangles,
                AreaEqualityReason.same_base_parallel,
                AreaEqualityReason.pseudo_equation,
                AreaEqualityReason.equivalence_class,
            ];
        }
        case "PseudoEquationBuilder": {
            return [
                PseudoEquationKind.angle_sum_pi,
                PseudoEquationKind.angle_sum_right,
                PseudoEquationKind.angle_sum_2pi,
                PseudoEquationKind.angle_sum_equal,
                PseudoEquationKind.length_sum_equal,
                PseudoEquationKind.area_sum_equal,
                PseudoEquationKind.area_half_equal,
                PseudoEquationKind.length_ratio,
            ];
        }
        default: {
            return [];
        }
    }
}

/**
 * @brief 理由選択画面の項目配置矩形一覧を計算する。
 * @param toolName 理由選択中のツール名。
 * @return 理由項目の配置一覧。
 */
export function buildAiEnumItemLayouts(toolName: string): AiEnumItemLayout[] {
    const values = getEnumValuesForTool(toolName);
    if (values.length === 0) {
        return [];
    }
    const cols = values.length <= 4 ? values.length : 4;
    const rows = Math.ceil(values.length / cols);
    const tileW = 84;
    const tileH = 84;
    const gap = 18;
    const gridW = cols * tileW + (cols - 1) * gap;
    const gridH = rows * tileH + (rows - 1) * gap;
    const startX = Math.round(AI_MAIN_CANVAS_RECT.x + (AI_MAIN_CANVAS_RECT.width - gridW) * 0.5);
    const startY = Math.round(AI_MAIN_CANVAS_RECT.y + (AI_MAIN_CANVAS_RECT.height - gridH) * 0.5);

    const out: AiEnumItemLayout[] = [];
    for (let i = 0; i < values.length; i++) {
        const r = Math.floor(i / cols);
        const c = i % cols;
        out.push({
            value: values[i],
            rect: {
                x: startX + c * (tileW + gap),
                y: startY + r * (tileH + gap),
                width: tileW,
                height: tileH,
            },
        });
    }
    return out;
}

/**
 * @brief 作図座標をビューポート内の画面ピクセル座標へ変換する（回転・反転対応）。
 * @param vp 矩形ビューポート。
 * @param pos 作図座標。
 * @return 画面ピクセル座標。
 */
export function drawingToAiPixel(vp: AiRectViewport, pos: Vec2): Vec2 {
    let dx = (pos.x - vp.centerX) * vp.scale;
    let dy = -(pos.y - vp.centerY) * vp.scale;
    if (vp.flipH) {
        dx = -dx;
    }
    if (vp.flipV) {
        dy = -dy;
    }
    if (vp.angleDeg !== 0) {
        const rad = (vp.angleDeg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const rx = cos * dx - sin * dy;
        const ry = sin * dx + cos * dy;
        dx = rx;
        dy = ry;
    }
    return new Vec2(vp.x + vp.width * 0.5 + dx, vp.y + vp.height * 0.5 + dy);
}

/**
 * @brief 画面ピクセル座標をビューポートの逆変換で作図座標へ戻す（回転・反転対応）。
 * @param vp 矩形ビューポート。
 * @param px 画面ピクセルX座標。
 * @param py 画面ピクセルY座標。
 * @return 作図座標。
 */
export function aiPixelToDrawing(vp: AiRectViewport, px: number, py: number): Vec2 {
    let dx = px - (vp.x + vp.width * 0.5);
    let dy = py - (vp.y + vp.height * 0.5);
    if (vp.angleDeg !== 0) {
        const rad = (-vp.angleDeg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const rx = cos * dx - sin * dy;
        const ry = sin * dx + cos * dy;
        dx = rx;
        dy = ry;
    }
    if (vp.flipV) {
        dy = -dy;
    }
    if (vp.flipH) {
        dx = -dx;
    }
    return new Vec2(vp.centerX + dx / vp.scale, vp.centerY - dy / vp.scale);
}

/**
 * @brief 複数の作図環境に含まれる表示図形の和集合から共通の等方ビューポートを計算する。
 * @param envs 対象環境の配列（curr と goal 等）。
 * @param rect 描画先矩形領域。
 * @param marginRatio 周囲の余白比率。既定は0.15。
 * @param transform 回転・反転パラメータ（省略時は無変換）。
 * @return 計算した共通ビューポート。
 */
export function computeSharedRectViewport(
    envs: Env[],
    rect: AiRect,
    marginRatio = 0.15,
    transform?: { readonly angleDeg?: number; readonly flipH?: boolean; readonly flipV?: boolean }
): AiRectViewport {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    /**
     * @brief 指定座標を外接矩形へ取り込む。
     * @param x X座標。
     * @param y Y座標。
     */
    const includeXY = (x: number, y: number): void => {
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            return;
        }
        if (x < minX) {
            minX = x;
        }
        if (x > maxX) {
            maxX = x;
        }
        if (y < minY) {
            minY = y;
        }
        if (y > maxY) {
            maxY = y;
        }
    };

    for (const env of envs) {
        if (env.view === undefined) {
            continue;
        }
        for (const s of env.view.allRealShapes()) {
            if (!s.visible || isPseudoEquation(s)) {
                continue;
            }
            if (s instanceof Point) {
                includeXY(s.position.x, s.position.y);
            }
            else if (s instanceof Circle) {
                const r = s.radius();
                if (isFiniteVec2(s.center.position) && Number.isFinite(r) && r > 0) {
                    includeXY(s.center.position.x - r, s.center.position.y - r);
                    includeXY(s.center.position.x + r, s.center.position.y + r);
                }
            }
            else if (s instanceof ArcByPoint || s instanceof ArcByRadius) {
                includeXY(s.center.position.x, s.center.position.y);
                includeXY(s.pointA.position.x, s.pointA.position.y);
                includeXY(s.pointB.position.x, s.pointB.position.y);
            }
        }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
        minX = -4;
        maxX = 4;
        minY = -3;
        maxY = 3;
    }

    const angleDeg = transform?.angleDeg ?? 0;
    const flipH = transform?.flipH ?? false;
    const flipV = transform?.flipV ?? false;

    const rawW = Math.max(1.0, maxX - minX);
    const rawH = Math.max(1.0, maxY - minY);
    // 回転がある場合は対角線長を基準にしてはみ出しを防ぐ。
    const effectiveW = angleDeg !== 0 ? Math.hypot(rawW, rawH) : rawW;
    const effectiveH = angleDeg !== 0 ? Math.hypot(rawW, rawH) : rawH;
    const padFactor = 1 + 2 * marginRatio;
    const scaleX = rect.width / (effectiveW * padFactor);
    const scaleY = rect.height / (effectiveH * padFactor);
    const scale = Math.max(1e-3, Math.min(scaleX, scaleY));

    return {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        centerX: (minX + maxX) * 0.5,
        centerY: (minY + maxY) * 0.5,
        scale,
        angleDeg,
        flipH,
        flipV,
    };
}

/**
 * @brief 現在選択中のツールの進行状況と入力途中図形を取得する。
 * @param env 作図環境。
 * @return ツールの進行状況。
 */
export function inspectToolProgress(env: Env): AiToolProgress {
    const toolName = env.tool.Builder__toolName ?? "SelectionTool";
    const tool = env.tool.Builder__tool as unknown as Record<string, unknown> | undefined;
    const selectedShapes: AiSelectedShapeEntry[] = [];
    let totalSlots = 1;
    let completedSlots = 0;

    /**
     * @brief 有効なShapeであれば選択済み配列へ追加する。
     * @param candidate 候補値。
     * @param order 1始まり選択順。
     * @param group グループ番号。
     */
    const pushIfShape = (candidate: unknown, order: number, group = 0): void => {
        if (candidate instanceof Shape) {
            selectedShapes.push({ shape: candidate, order, group });
        }
    };

    if (tool === undefined) {
        return { toolName, totalSlots: 0, completedSlots: 0, selectedShapes };
    }

    switch (toolName) {
        case "SelectionTool": {
            totalSlots = 0;
            completedSlots = 0;
            break;
        }
        case "PointBuilder":
        case "CaseSplitBuilder": {
            totalSlots = 1;
            completedSlots = 0;
            break;
        }
        case "LineSegmentBuilder":
        case "LengthSymbolBuilder": {
            totalSlots = 2;
            if (tool.pointA instanceof Shape) {
                pushIfShape(tool.pointA, 1, 0);
                completedSlots = 1;
            }
            break;
        }
        case "IntersectionBuilder": {
            totalSlots = 2;
            if (tool.shape1 instanceof Shape) {
                pushIfShape(tool.shape1, 1, 0);
                completedSlots = 1;
            }
            break;
        }
        case "AlgebraBuilder": {
            totalSlots = 2;
            if (tool.pseudoEqA instanceof Shape) {
                pushIfShape(tool.pseudoEqA, 1, 0);
                completedSlots = 1;
            }
            if (tool.polyA instanceof Shape) {
                totalSlots = 3;
                pushIfShape(tool.polyA, 2, 0);
                completedSlots = 2;
            }
            break;
        }
        case "ParallelLineBuilder":
        case "PerpendicularLineBuilder":
        case "ParallelConstraintBuilder":
        case "PerpendicularConstraintBuilder": {
            totalSlots = 2;
            if (tool.line instanceof Shape) {
                pushIfShape(tool.line, 1, 0);
                completedSlots = 1;
            }
            break;
        }
        case "CircleByPointBuilder":
        case "CircleByRadiusBuilder": {
            totalSlots = 2;
            if (tool.center instanceof Shape) {
                pushIfShape(tool.center, 1, 0);
                completedSlots = 1;
            }
            break;
        }
        case "ArcByPointBuilder": {
            totalSlots = 3;
            if (tool.center instanceof Shape) {
                pushIfShape(tool.center, 1, 0);
                completedSlots = 1;
            }
            if (tool.pointA instanceof Shape) {
                pushIfShape(tool.pointA, 2, 0);
                completedSlots = 2;
            }
            break;
        }
        case "AngleBuilder": {
            totalSlots = 2;
            if (tool.line1 instanceof Shape) {
                pushIfShape(tool.line1, 1, 0);
                completedSlots = 1;
            }
            break;
        }
        case "PolygonBuilder": {
            const pts = Array.isArray(tool.points) ? tool.points : [];
            totalSlots = Math.max(4, pts.length + 1);
            for (let i = 0; i < pts.length; i++) {
                pushIfShape(pts[i], i + 1, 0);
            }
            completedSlots = pts.length;
            break;
        }
        case "TriangleCongruenceBuilder":
        case "TriangleSimilarityBuilder": {
            totalSlots = 6;
            const pairSel = tool.trianglePairSelector as Record<string, unknown> | undefined;
            if (pairSel !== undefined) {
                const triA = pairSel.triangleA as { points?: unknown[] } | undefined;
                if (triA !== undefined && Array.isArray(triA.points)) {
                    for (let i = 0; i < triA.points.length; i++) {
                        pushIfShape(triA.points[i], i + 1, 0);
                    }
                    completedSlots += triA.points.length;
                }
                const sel = pairSel.selector as { points?: unknown[] } | undefined;
                if (sel !== undefined && Array.isArray(sel.points)) {
                    const groupIdx = triA !== undefined ? 1 : 0;
                    for (let i = 0; i < sel.points.length; i++) {
                        pushIfShape(sel.points[i], i + 1, groupIdx);
                    }
                    completedSlots += sel.points.length;
                }
            }
            break;
        }
        case "LengthEqualityBuilder": {
            totalSlots = 2;
            let ord = 1;
            if (tool.pseudoEqA instanceof Shape) {
                pushIfShape(tool.pseudoEqA, ord++, 0);
                totalSlots = 3;
            }
            if (tool.lengthSymbolA instanceof Shape) {
                pushIfShape(tool.lengthSymbolA, ord++, 0);
            }
            if (tool.lengthSymbolB instanceof Shape) {
                pushIfShape(tool.lengthSymbolB, ord++, 0);
            }
            completedSlots = selectedShapes.length;
            break;
        }
        case "AngleEqualityBuilder": {
            totalSlots = 2;
            let ord = 1;
            if (tool.pseudoEqA instanceof Shape) {
                pushIfShape(tool.pseudoEqA, ord++, 0);
                totalSlots = 3;
            }
            if (tool.angleA instanceof Shape) {
                pushIfShape(tool.angleA, ord++, 0);
            }
            if (tool.angleB instanceof Shape) {
                pushIfShape(tool.angleB, ord++, 0);
            }
            completedSlots = selectedShapes.length;
            break;
        }
        case "AreaEqualityBuilder": {
            totalSlots = 2;
            let ord = 1;
            if (tool.pseudoEqA instanceof Shape) {
                pushIfShape(tool.pseudoEqA, ord++, 0);
                totalSlots = 3;
            }
            if (tool.polyA instanceof Shape) {
                pushIfShape(tool.polyA, ord++, 0);
            }
            if (tool.polyB instanceof Shape) {
                pushIfShape(tool.polyB, ord++, 0);
            }
            completedSlots = selectedShapes.length;
            break;
        }
        case "EqualityConstraintBuilder": {
            totalSlots = 2;
            if (tool.lengthSymbolA instanceof Shape) {
                pushIfShape(tool.lengthSymbolA, 1, 0);
                completedSlots = 1;
            }
            else if (tool.angleA instanceof Shape) {
                pushIfShape(tool.angleA, 1, 0);
                completedSlots = 1;
            }
            break;
        }
        case "PseudoEquationBuilder": {
            const kind = typeof tool.kind === "number" ? tool.kind : 0;
            const shapes = Array.isArray(tool.shapes) ? tool.shapes : [];
            if (kind === PseudoEquationKind.length_ratio) {
                const firstIsCard = shapes.length > 0 && isPseudoEquation(shapes[0]);
                totalSlots = firstIsCard ? 2 : 4;
            }
            else if (kind === PseudoEquationKind.area_half_equal) {
                totalSlots = 2;
            }
            else {
                totalSlots = Math.max(3, shapes.length + 1);
            }
            for (let i = 0; i < shapes.length; i++) {
                pushIfShape(shapes[i], i + 1, 0);
            }
            completedSlots = shapes.length;
            break;
        }
        default: {
            totalSlots = 2;
            completedSlots = 0;
            break;
        }
    }

    return { toolName, totalSlots, completedSlots, selectedShapes };
}

/**
 * @brief 環境内で既知の幾何関係（等角・直角・等長・平行・垂直・等積）を持つ図形ID集合を構築する。
 * @param env 作図環境。
 * @return 既知関係を持つ図形IDの集合。
 */
function collectKnownRelationShapeIds(env: Env): Set<string> {
    const known = new Set<string>();

    for (const [side0, side1] of env.relations.supplementaryAngles) {
        for (const eqSet of [side0, side1]) {
            const arr = eqSet.toArray();
            if (arr.length >= 2) {
                for (const a of arr) {
                    known.add(a.id);
                }
            }
        }
    }
    for (const a of env.relations.rightAngles) {
        known.add(a.id);
    }
    for (const eqSet of env.relations.equalLengths) {
        const arr = eqSet.toArray();
        if (arr.length >= 2) {
            for (const sym of arr) {
                known.add(sym.id);
            }
        }
    }
    for (const [side0, side1] of env.relations.perpendicularPairs) {
        const arr0 = side0.toArray();
        const arr1 = side1.toArray();
        if (arr0.length >= 2) {
            for (const l of arr0) {
                known.add(l.id);
            }
        }
        if (arr1.length >= 2) {
            for (const l of arr1) {
                known.add(l.id);
            }
        }
        if (arr0.length >= 1 && arr1.length >= 1) {
            for (const l of arr0) {
                known.add(l.id);
            }
            for (const l of arr1) {
                known.add(l.id);
            }
        }
    }
    for (const areaSet of env.relations.equalAreas) {
        const arr = areaSet.toArray();
        if (arr.length >= 2) {
            for (const p of arr) {
                known.add(p.id);
            }
        }
    }
    return known;
}

/**
 * @brief ツールアイコンを非言語の高コントラストベクター図形として描画する。
 * @param ctx 描画コンテキスト。
 * @param toolName ツール名。
 * @param rect 描画矩形。
 * @param progress 現在の進行状況（線分1点目済み時の色変化等）。
 * @param disabled 無効表示にする場合はtrue。
 */
function drawToolIconVector(
    ctx: CanvasRenderingContext2D,
    toolName: string,
    rect: AiRect,
    progress: AiToolProgress,
    disabled: boolean
): void {
    const cx = rect.x + rect.width * 0.5;
    const cy = rect.y + rect.height * 0.5;
    const fg = disabled ? "#94a3b8" : "#0f172a";
    const accent = disabled ? "#94a3b8" : AI_KNOWN_COLOR;

    ctx.save();
    ctx.strokeStyle = fg;
    ctx.fillStyle = fg;
    ctx.lineWidth = 1.8;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    switch (toolName) {
        case "SelectionTool": {
            ctx.beginPath();
            ctx.moveTo(cx - 5, cy - 7);
            ctx.lineTo(cx - 5, cy + 7);
            ctx.lineTo(cx - 1, cy + 3);
            ctx.lineTo(cx + 4, cy + 8);
            ctx.lineTo(cx + 6, cy + 6);
            ctx.lineTo(cx + 1, cy + 1);
            ctx.lineTo(cx + 6, cy + 1);
            ctx.closePath();
            ctx.fill();
            break;
        }
        case "PointBuilder": {
            ctx.beginPath();
            ctx.arc(cx, cy, 4, 0, 2 * Math.PI);
            ctx.fill();
            break;
        }
        case "AlgebraBuilder": {
            ctx.strokeRect(cx - 11, cy - 6, 8, 12);
            ctx.strokeRect(cx + 3, cy - 6, 8, 12);
            ctx.beginPath();
            ctx.moveTo(cx - 2, cy - 2);
            ctx.lineTo(cx + 2, cy - 2);
            ctx.moveTo(cx - 2, cy + 2);
            ctx.lineTo(cx + 2, cy + 2);
            ctx.stroke();
            break;
        }
        case "IntersectionBuilder": {
            ctx.beginPath();
            ctx.moveTo(cx - 9, cy - 7);
            ctx.lineTo(cx + 9, cy + 7);
            ctx.moveTo(cx - 9, cy + 7);
            ctx.lineTo(cx + 9, cy - 7);
            ctx.stroke();
            ctx.fillStyle = AI_GOAL_COLOR;
            ctx.beginPath();
            ctx.arc(cx, cy, 3.2, 0, 2 * Math.PI);
            ctx.fill();
            break;
        }
        case "LineSegmentBuilder": {
            ctx.beginPath();
            ctx.moveTo(cx - 9, cy + 6);
            ctx.lineTo(cx + 9, cy - 6);
            ctx.stroke();
            const firstDone = progress.toolName === "LineSegmentBuilder" && progress.completedSlots >= 1;
            ctx.fillStyle = firstDone ? AI_ACTIVE_GREEN : fg;
            ctx.beginPath();
            ctx.arc(cx - 9, cy + 6, firstDone ? 3.8 : 2.8, 0, 2 * Math.PI);
            ctx.fill();
            ctx.fillStyle = fg;
            ctx.beginPath();
            ctx.arc(cx + 9, cy - 6, 2.8, 0, 2 * Math.PI);
            ctx.fill();
            break;
        }
        case "PolygonBuilder": {
            ctx.beginPath();
            ctx.moveTo(cx, cy - 8);
            ctx.lineTo(cx + 9, cy + 7);
            ctx.lineTo(cx - 9, cy + 7);
            ctx.closePath();
            ctx.fillStyle = "rgba(51, 153, 255, 0.25)";
            ctx.fill();
            ctx.stroke();
            break;
        }
        case "PerpendicularLineBuilder": {
            ctx.beginPath();
            ctx.moveTo(cx - 10, cy + 6);
            ctx.lineTo(cx + 10, cy + 6);
            ctx.moveTo(cx, cy + 6);
            ctx.lineTo(cx, cy - 8);
            ctx.stroke();
            ctx.strokeRect(cx, cy + 1, 5, 5);
            break;
        }
        case "ParallelLineBuilder": {
            ctx.beginPath();
            ctx.moveTo(cx - 10, cy - 4);
            ctx.lineTo(cx + 10, cy - 4);
            ctx.moveTo(cx - 10, cy + 4);
            ctx.lineTo(cx + 10, cy + 4);
            ctx.stroke();
            break;
        }
        case "CircleByPointBuilder": {
            ctx.beginPath();
            ctx.arc(cx, cy, 8, 0, 2 * Math.PI);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(cx, cy, 2.2, 0, 2 * Math.PI);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(cx + 8, cy, 2.2, 0, 2 * Math.PI);
            ctx.fill();
            break;
        }
        case "CircleByRadiusBuilder": {
            ctx.beginPath();
            ctx.arc(cx, cy, 8, 0, 2 * Math.PI);
            ctx.stroke();
            ctx.strokeStyle = accent;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + 8, cy);
            ctx.stroke();
            break;
        }
        case "ArcByPointBuilder": {
            ctx.beginPath();
            ctx.arc(cx, cy + 2, 8, -Math.PI * 0.85, -Math.PI * 0.15, false);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(cx, cy + 2, 2.2, 0, 2 * Math.PI);
            ctx.fill();
            break;
        }
        case "ArcByRadiusBuilder": {
            ctx.beginPath();
            ctx.arc(cx, cy + 2, 8, -Math.PI * 0.85, -Math.PI * 0.15, false);
            ctx.stroke();
            ctx.strokeStyle = accent;
            ctx.beginPath();
            ctx.moveTo(cx, cy + 2);
            ctx.lineTo(cx + 6, cy - 4);
            ctx.stroke();
            break;
        }
        case "AngleBuilder": {
            ctx.beginPath();
            ctx.moveTo(cx + 9, cy + 6);
            ctx.lineTo(cx - 8, cy + 6);
            ctx.lineTo(cx + 6, cy - 7);
            ctx.stroke();
            ctx.strokeStyle = accent;
            ctx.beginPath();
            ctx.arc(cx - 8, cy + 6, 8, -0.75, 0, false);
            ctx.stroke();
            break;
        }
        case "LengthSymbolBuilder": {
            ctx.beginPath();
            ctx.moveTo(cx - 10, cy + 4);
            ctx.lineTo(cx + 10, cy - 4);
            ctx.stroke();
            ctx.strokeStyle = accent;
            ctx.beginPath();
            ctx.moveTo(cx - 2, cy - 5);
            ctx.lineTo(cx + 2, cy + 5);
            ctx.stroke();
            break;
        }
        case "TriangleCongruenceBuilder": {
            ctx.beginPath();
            ctx.moveTo(cx - 11, cy + 6);
            ctx.lineTo(cx - 6, cy - 6);
            ctx.lineTo(cx - 1, cy + 6);
            ctx.closePath();
            ctx.moveTo(cx + 1, cy + 6);
            ctx.lineTo(cx + 6, cy - 6);
            ctx.lineTo(cx + 11, cy + 6);
            ctx.closePath();
            ctx.stroke();
            break;
        }
        case "TriangleSimilarityBuilder": {
            ctx.beginPath();
            ctx.moveTo(cx - 12, cy + 6);
            ctx.lineTo(cx - 7, cy - 7);
            ctx.lineTo(cx - 1, cy + 6);
            ctx.closePath();
            ctx.moveTo(cx + 3, cy + 6);
            ctx.lineTo(cx + 7, cy - 2);
            ctx.lineTo(cx + 11, cy + 6);
            ctx.closePath();
            ctx.stroke();
            break;
        }
        case "LengthEqualityBuilder": {
            ctx.strokeStyle = accent;
            ctx.beginPath();
            ctx.moveTo(cx - 10, cy - 4);
            ctx.lineTo(cx + 10, cy - 4);
            ctx.moveTo(cx - 10, cy + 4);
            ctx.lineTo(cx + 10, cy + 4);
            ctx.moveTo(cx, cy - 7);
            ctx.lineTo(cx, cy - 1);
            ctx.moveTo(cx, cy + 1);
            ctx.lineTo(cx, cy + 7);
            ctx.stroke();
            break;
        }
        case "AngleEqualityBuilder": {
            ctx.strokeStyle = accent;
            ctx.beginPath();
            ctx.arc(cx - 6, cy + 4, 7, -1.0, 0, false);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(cx + 4, cy + 4, 7, -1.0, 0, false);
            ctx.stroke();
            break;
        }
        case "AreaEqualityBuilder": {
            ctx.fillStyle = "rgba(51, 153, 255, 0.35)";
            ctx.fillRect(cx - 10, cy - 5, 8, 10);
            ctx.strokeRect(cx - 10, cy - 5, 8, 10);
            ctx.fillRect(cx + 2, cy - 5, 8, 10);
            ctx.strokeRect(cx + 2, cy - 5, 8, 10);
            break;
        }
        case "EqualityConstraintBuilder": {
            ctx.strokeStyle = AI_KNOWN_COLOR;
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(cx - 8, cy - 3);
            ctx.lineTo(cx + 8, cy - 3);
            ctx.moveTo(cx - 8, cy + 3);
            ctx.lineTo(cx + 8, cy + 3);
            ctx.stroke();
            break;
        }
        case "ParallelConstraintBuilder": {
            ctx.strokeStyle = AI_KNOWN_COLOR;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(cx - 8, cy - 4);
            ctx.lineTo(cx + 8, cy - 4);
            ctx.moveTo(cx - 8, cy + 4);
            ctx.lineTo(cx + 8, cy + 4);
            ctx.stroke();
            break;
        }
        case "PerpendicularConstraintBuilder": {
            ctx.strokeStyle = AI_KNOWN_COLOR;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(cx - 8, cy + 5);
            ctx.lineTo(cx + 8, cy + 5);
            ctx.moveTo(cx, cy + 5);
            ctx.lineTo(cx, cy - 7);
            ctx.stroke();
            break;
        }
        case "PseudoEquationBuilder": {
            ctx.strokeRect(cx - 11, cy - 7, 22, 14);
            ctx.beginPath();
            ctx.moveTo(cx - 6, cy - 2);
            ctx.lineTo(cx - 2, cy - 2);
            ctx.moveTo(cx - 4, cy - 4);
            ctx.lineTo(cx - 4, cy);
            ctx.moveTo(cx + 2, cy - 2);
            ctx.lineTo(cx + 7, cy - 2);
            ctx.moveTo(cx + 2, cy + 2);
            ctx.lineTo(cx + 7, cy + 2);
            ctx.stroke();
            break;
        }
        case "CaseSplitBuilder": {
            ctx.beginPath();
            ctx.arc(cx - 8, cy, 2.2, 0, 2 * Math.PI);
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(cx - 6, cy);
            ctx.lineTo(cx + 6, cy - 6);
            ctx.moveTo(cx - 6, cy);
            ctx.lineTo(cx + 6, cy);
            ctx.moveTo(cx - 6, cy);
            ctx.lineTo(cx + 6, cy + 6);
            ctx.stroke();
            break;
        }
        case "TheoremApply": {
            // 青（仮定）→ 赤（主張）の定理適用シンボル。
            ctx.fillStyle = disabled ? "#94a3b8" : AI_KNOWN_COLOR;
            ctx.fillRect(cx - 11, cy - 6, 8, 12);
            ctx.fillStyle = disabled ? "#94a3b8" : AI_GOAL_COLOR;
            ctx.fillRect(cx + 3, cy - 6, 8, 12);
            ctx.strokeStyle = fg;
            ctx.beginPath();
            ctx.moveTo(cx - 2, cy);
            ctx.lineTo(cx + 2, cy);
            ctx.stroke();
            break;
        }
        default: {
            ctx.strokeRect(cx - 6, cy - 6, 12, 12);
            break;
        }
    }

    if (disabled) {
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(rect.x + 5, rect.y + 4);
        ctx.lineTo(rect.x + rect.width - 5, rect.y + rect.height - 4);
        ctx.moveTo(rect.x + rect.width - 5, rect.y + 4);
        ctx.lineTo(rect.x + 5, rect.y + rect.height - 4);
        ctx.stroke();
    }

    ctx.restore();
}

/**
 * @brief 理由選択タイルの非言語アイコンを描画する。
 * @param ctx 描画コンテキスト。
 * @param enumVal 理由列挙値。
 * @param rect タイル矩形。
 */
function drawEnumIconVector(ctx: CanvasRenderingContext2D, enumVal: number, rect: AiRect): void {
    const cx = rect.x + rect.width * 0.5;
    const cy = rect.y + rect.height * 0.5;

    ctx.save();
    ctx.fillStyle = "#f8fafc";
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 10);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = "#0f172a";
    ctx.fillStyle = AI_KNOWN_COLOR;
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    switch (enumVal) {
        case PseudoEquationKind.angle_sum_pi: {
            ctx.beginPath();
            ctx.moveTo(cx - 26, cy + 12);
            ctx.lineTo(cx + 26, cy + 12);
            ctx.moveTo(cx, cy + 12);
            ctx.lineTo(cx - 12, cy - 16);
            ctx.stroke();
            ctx.strokeStyle = AI_KNOWN_COLOR;
            ctx.beginPath();
            ctx.arc(cx, cy + 12, 18, -Math.PI, 0, false);
            ctx.stroke();
            break;
        }
        case PseudoEquationKind.angle_sum_right: {
            ctx.beginPath();
            ctx.moveTo(cx - 20, cy + 18);
            ctx.lineTo(cx + 22, cy + 18);
            ctx.moveTo(cx - 20, cy + 18);
            ctx.lineTo(cx - 20, cy - 22);
            ctx.moveTo(cx - 20, cy + 18);
            ctx.lineTo(cx + 12, cy - 14);
            ctx.stroke();
            ctx.strokeStyle = AI_KNOWN_COLOR;
            ctx.strokeRect(cx - 20, cy + 4, 14, 14);
            break;
        }
        case PseudoEquationKind.angle_sum_2pi: {
            ctx.beginPath();
            ctx.arc(cx, cy, 20, 0, 2 * Math.PI);
            ctx.strokeStyle = AI_KNOWN_COLOR;
            ctx.stroke();
            ctx.strokeStyle = "#0f172a";
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + 22, cy);
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx - 14, cy - 18);
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx - 12, cy + 18);
            ctx.stroke();
            break;
        }
        case PseudoEquationKind.angle_sum_equal: {
            ctx.beginPath();
            ctx.moveTo(cx - 20, cy + 16);
            ctx.lineTo(cx + 22, cy + 16);
            ctx.moveTo(cx - 20, cy + 16);
            ctx.lineTo(cx + 10, cy - 20);
            ctx.moveTo(cx - 20, cy + 16);
            ctx.lineTo(cx + 18, cy - 4);
            ctx.stroke();
            ctx.strokeStyle = AI_KNOWN_COLOR;
            ctx.beginPath();
            ctx.arc(cx - 20, cy + 16, 16, -0.9, 0, false);
            ctx.stroke();
            ctx.strokeStyle = AI_GOAL_COLOR;
            ctx.beginPath();
            ctx.arc(cx - 20, cy + 16, 24, -0.9, 0, false);
            ctx.stroke();
            break;
        }
        case PseudoEquationKind.length_sum_equal: {
            ctx.beginPath();
            ctx.moveTo(cx - 26, cy);
            ctx.lineTo(cx + 26, cy);
            ctx.stroke();
            ctx.fillStyle = "#0f172a";
            for (const ox of [-26, -2, 26]) {
                ctx.beginPath();
                ctx.arc(cx + ox, cy, 3.5, 0, 2 * Math.PI);
                ctx.fill();
            }
            ctx.strokeStyle = AI_KNOWN_COLOR;
            ctx.beginPath();
            ctx.moveTo(cx - 26, cy - 12);
            ctx.lineTo(cx - 2, cy - 12);
            ctx.moveTo(cx - 2, cy - 12);
            ctx.lineTo(cx + 26, cy - 12);
            ctx.stroke();
            ctx.strokeStyle = AI_GOAL_COLOR;
            ctx.beginPath();
            ctx.moveTo(cx - 26, cy + 12);
            ctx.lineTo(cx + 26, cy + 12);
            ctx.stroke();
            break;
        }
        case PseudoEquationKind.area_sum_equal: {
            ctx.fillStyle = "rgba(51, 153, 255, 0.35)";
            ctx.fillRect(cx - 24, cy - 16, 22, 32);
            ctx.fillStyle = "rgba(255, 68, 68, 0.3)";
            ctx.fillRect(cx - 2, cy - 16, 26, 32);
            ctx.strokeRect(cx - 24, cy - 16, 48, 32);
            ctx.beginPath();
            ctx.moveTo(cx - 2, cy - 16);
            ctx.lineTo(cx - 2, cy + 16);
            ctx.stroke();
            break;
        }
        case PseudoEquationKind.area_half_equal: {
            ctx.beginPath();
            ctx.moveTo(cx - 24, cy + 16);
            ctx.lineTo(cx - 12, cy - 16);
            ctx.lineTo(cx + 24, cy - 16);
            ctx.lineTo(cx + 12, cy + 16);
            ctx.closePath();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(cx - 24, cy + 16);
            ctx.lineTo(cx + 24, cy - 16);
            ctx.stroke();
            break;
        }
        case PseudoEquationKind.length_ratio:
        case AngleEqualityReason.similar_triangles: {
            ctx.beginPath();
            ctx.moveTo(cx - 26, cy + 16);
            ctx.lineTo(cx - 12, cy - 18);
            ctx.lineTo(cx + 2, cy + 16);
            ctx.closePath();
            ctx.moveTo(cx + 8, cy + 16);
            ctx.lineTo(cx + 16, cy - 4);
            ctx.lineTo(cx + 26, cy + 16);
            ctx.closePath();
            ctx.stroke();
            break;
        }
        case LengthEqualityReason.radii_equal: {
            ctx.beginPath();
            ctx.arc(cx - 14, cy, 12, 0, 2 * Math.PI);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(cx + 14, cy, 12, 0, 2 * Math.PI);
            ctx.stroke();
            ctx.strokeStyle = AI_KNOWN_COLOR;
            ctx.beginPath();
            ctx.moveTo(cx - 14, cy);
            ctx.lineTo(cx - 2, cy);
            ctx.moveTo(cx + 14, cy);
            ctx.lineTo(cx + 26, cy);
            ctx.stroke();
            break;
        }
        case LengthEqualityReason.common_circle: {
            ctx.beginPath();
            ctx.arc(cx, cy, 20, 0, 2 * Math.PI);
            ctx.stroke();
            ctx.strokeStyle = AI_KNOWN_COLOR;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + 18, cy - 8);
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx - 14, cy - 14);
            ctx.stroke();
            break;
        }
        case LengthEqualityReason.congruent_triangles:
        case AngleEqualityReason.congruent_triangles:
        case AreaEqualityReason.congruent_triangles: {
            ctx.beginPath();
            ctx.moveTo(cx - 26, cy + 14);
            ctx.lineTo(cx - 14, cy - 14);
            ctx.lineTo(cx - 2, cy + 14);
            ctx.closePath();
            ctx.moveTo(cx + 2, cy + 14);
            ctx.lineTo(cx + 14, cy - 14);
            ctx.lineTo(cx + 26, cy + 14);
            ctx.closePath();
            ctx.stroke();
            break;
        }
        case AreaEqualityReason.same_base_parallel: {
            ctx.strokeStyle = AI_KNOWN_COLOR;
            ctx.beginPath();
            ctx.moveTo(cx - 26, cy - 14);
            ctx.lineTo(cx + 26, cy - 14);
            ctx.moveTo(cx - 26, cy + 16);
            ctx.lineTo(cx + 26, cy + 16);
            ctx.stroke();
            ctx.strokeStyle = "#0f172a";
            ctx.beginPath();
            ctx.moveTo(cx - 14, cy + 16);
            ctx.lineTo(cx - 8, cy - 14);
            ctx.lineTo(cx + 12, cy + 16);
            ctx.moveTo(cx - 14, cy + 16);
            ctx.lineTo(cx + 16, cy - 14);
            ctx.lineTo(cx + 12, cy + 16);
            ctx.stroke();
            break;
        }
        case LengthEqualityReason.equivalence_class:
        case AngleEqualityReason.equivalence_class:
        case AreaEqualityReason.equivalence_class: {
            for (const [ox, oy] of [[-16, 12], [0, -14], [16, 12]] as [number, number][]) {
                ctx.beginPath();
                ctx.arc(cx + ox, cy + oy, 6, 0, 2 * Math.PI);
                ctx.fill();
            }
            ctx.beginPath();
            ctx.moveTo(cx - 12, cy + 6);
            ctx.lineTo(cx - 3, cy - 8);
            ctx.moveTo(cx + 3, cy - 8);
            ctx.lineTo(cx + 12, cy + 6);
            ctx.stroke();
            break;
        }
        case LengthEqualityReason.pseudo_equation:
        case AngleEqualityReason.pseudo_equation:
        case AreaEqualityReason.pseudo_equation: {
            ctx.strokeRect(cx - 22, cy - 14, 44, 28);
            ctx.beginPath();
            ctx.moveTo(cx - 10, cy - 4);
            ctx.lineTo(cx + 10, cy - 4);
            ctx.moveTo(cx - 10, cy + 4);
            ctx.lineTo(cx + 10, cy + 4);
            ctx.stroke();
            break;
        }
        default: {
            ctx.beginPath();
            ctx.arc(cx, cy, 14, 0, 2 * Math.PI);
            ctx.stroke();
            break;
        }
    }

    ctx.restore();
}

/**
 * @brief 疑似数式カードをキャンバス左端に非言語ミニカードとして描画し、矩形一覧を返す。
 * @param ctx 描画コンテキスト。
 * @param env 作図環境。
 * @param areaRect キャンバス矩形。
 * @param selectedOrderMap 選択済み図形IDから順序情報への対応表。
 * @return 配置した疑似数式カード矩形の一覧。
 */
function drawPseudoEquationCards(
    ctx: CanvasRenderingContext2D,
    env: Env,
    areaRect: AiRect,
    selectedOrderMap: Map<string, AiSelectedShapeEntry>
): AiPseudoEqCardLayout[] {
    if (env.view === undefined) {
        return [];
    }
    const cards: PseudoEquation[] = [];
    for (const s of env.view.allRealShapes()) {
        if (s.visible && isPseudoEquation(s)) {
            cards.push(s);
        }
    }
    if (cards.length === 0) {
        return [];
    }

    const baseCardW = 48;
    const baseCardH = 30;
    const gap = 6;
    const startX = areaRect.x + 6;
    const startY = areaRect.y + 6;
    const availH = Math.max(baseCardH, areaRect.height - 12);
    const maxRows = Math.max(1, Math.floor((availH + gap) / (baseCardH + gap)));
    const cols = Math.max(1, Math.ceil(cards.length / maxRows));
    const rows = Math.ceil(cards.length / cols);
    const cardH = Math.min(baseCardH, Math.max(20, Math.floor((availH - gap * Math.max(0, rows - 1)) / rows)));
    const cardW = Math.min(baseCardW, Math.max(32, Math.floor((areaRect.width * 0.45 - 6 - gap * Math.max(0, cols - 1)) / cols)));
    const layouts: AiPseudoEqCardLayout[] = [];

    for (let i = 0; i < cards.length; i++) {
        const col = Math.floor(i / rows);
        const row = i % rows;
        const x = startX + col * (cardW + gap);
        const y = startY + row * (cardH + gap);
        const card = cards[i];
        const rect: AiRect = { x, y, width: cardW, height: cardH };
        layouts.push({ shapeId: card.id, rect });

        const sel = selectedOrderMap.get(card.id);
        ctx.save();
        ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
        ctx.strokeStyle = sel !== undefined ? AI_ACTIVE_GREEN : AI_KNOWN_COLOR;
        ctx.lineWidth = sel !== undefined ? 2.8 : 1.6;
        ctx.beginPath();
        ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 5);
        ctx.fill();
        ctx.stroke();

        // 種別に応じた非言語ミニ記号を描画する。
        const cx = rect.x + rect.width * 0.5;
        const cy = rect.y + rect.height * 0.5;
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 1.6;
        if (card.kind === PseudoEquationKind.length_ratio) {
            ctx.beginPath();
            ctx.moveTo(cx - 14, cy - 3);
            ctx.lineTo(cx - 4, cy - 3);
            ctx.moveTo(cx - 14, cy + 3);
            ctx.lineTo(cx - 4, cy + 3);
            ctx.moveTo(cx + 4, cy - 3);
            ctx.lineTo(cx + 14, cy - 3);
            ctx.moveTo(cx + 4, cy + 3);
            ctx.lineTo(cx + 14, cy + 3);
            ctx.stroke();
        }
        else if (card.kind === PseudoEquationKind.area_sum_equal || card.kind === PseudoEquationKind.area_half_equal) {
            ctx.fillStyle = "rgba(51, 153, 255, 0.35)";
            ctx.fillRect(cx - 14, cy - 7, 12, 14);
            ctx.strokeRect(cx - 14, cy - 7, 12, 14);
            ctx.fillRect(cx + 2, cy - 7, 12, 14);
            ctx.strokeRect(cx + 2, cy - 7, 12, 14);
        }
        else if (card.kind === PseudoEquationKind.length_sum_equal) {
            ctx.beginPath();
            ctx.moveTo(cx - 16, cy - 4);
            ctx.lineTo(cx + 16, cy - 4);
            ctx.moveTo(cx - 16, cy + 4);
            ctx.lineTo(cx + 16, cy + 4);
            ctx.stroke();
        }
        else if (card.kind === PseudoEquationKind.angle_sum_right) {
            // 直角和（90°）：L字と直角マーク。
            ctx.beginPath();
            ctx.moveTo(cx - 7, cy - 8);
            ctx.lineTo(cx - 7, cy + 8);
            ctx.lineTo(cx + 9, cy + 8);
            ctx.moveTo(cx - 7, cy + 2);
            ctx.lineTo(cx - 1, cy + 2);
            ctx.lineTo(cx - 1, cy + 8);
            ctx.stroke();
        }
        else if (card.kind === PseudoEquationKind.angle_sum_2pi) {
            // 周角和（360°）：全周円弧と中心点。
            ctx.beginPath();
            ctx.arc(cx, cy, 8, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = "#0f172a";
            ctx.beginPath();
            ctx.arc(cx, cy, 2, 0, Math.PI * 2);
            ctx.fill();
        }
        else if (card.kind === PseudoEquationKind.angle_sum_equal) {
            // 角の分割和：扇形と分割線＋内外2重弧。
            ctx.beginPath();
            ctx.moveTo(cx - 8, cy + 8);
            ctx.lineTo(cx + 10, cy + 8);
            ctx.moveTo(cx - 8, cy + 8);
            ctx.lineTo(cx + 2, cy - 8);
            ctx.moveTo(cx - 8, cy + 8);
            ctx.lineTo(cx + 8, cy - 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(cx - 8, cy + 8, 7, -Math.PI * 0.34, 0, false);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(cx - 8, cy + 8, 11, -Math.PI * 0.34, 0, false);
            ctx.stroke();
        }
        else {
            // 平角和（180°）：水平線と半円弧。
            ctx.beginPath();
            ctx.moveTo(cx - 12, cy + 5);
            ctx.lineTo(cx + 12, cy + 5);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(cx, cy + 5, 9, -Math.PI, 0, false);
            ctx.stroke();
        }

        // 選択順マーク（非言語ドット列）
        if (sel !== undefined) {
            ctx.fillStyle = AI_ACTIVE_GREEN;
            for (let k = 0; k < Math.min(4, sel.order); k++) {
                ctx.beginPath();
                ctx.arc(rect.x + 8 + k * 7, rect.y + 6, 2.2, 0, 2 * Math.PI);
                ctx.fill();
            }
        }
        ctx.restore();
    }

    return layouts;
}

/**
 * @brief 作図環境の幾何図形を指定矩形ビューポートへ青/赤/黒/緑ルールで描画する。
 * @param ctx 描画コンテキスト。
 * @param env 描画対象の作図環境。
 * @param vp 描画に使う矩形ビューポート。
 * @param options 色ルール・強調設定。
 */
function renderGeometryInViewport(
    ctx: CanvasRenderingContext2D,
    env: Env,
    vp: AiRectViewport,
    options: {
        readonly isGoalStyle: boolean;
        readonly conclusionShapeIds?: Set<string>;
        readonly selectedShapes?: AiSelectedShapeEntry[];
        readonly pairedShapeIds?: Set<string>;
        readonly pendingShapeId?: string;
    }
): void {
    if (env.view === undefined) {
        return;
    }

    const conclusionSet = options.conclusionShapeIds ?? new Set<string>();
    const pairedSet = options.pairedShapeIds ?? new Set<string>();
    const selectedMap = new Map<string, AiSelectedShapeEntry>();
    for (const entry of options.selectedShapes ?? []) {
        selectedMap.set(entry.shape.id, entry);
    }
    const knownSet = collectKnownRelationShapeIds(env);

    const shapes = env.view.allRealShapes().filter(
        /**
         * @brief 表示対象かつ疑似数式カード以外の図形のみを残す。
         * @param s 判定対象図形。
         * @return 描画対象ならtrue。
         */
        s => s.visible && !isPseudoEquation(s));

    const polygons: Polygon[] = [];
    const circles: Circle[] = [];
    const arcs: Arc[] = [];
    const lines: AbstractLine[] = [];
    const angles: Angle[] = [];
    const lengthSymbols: LengthSymbol[] = [];
    const points: Point[] = [];

    for (const s of shapes) {
        if (s instanceof Polygon) {
            polygons.push(s);
        }
        else if (s instanceof Circle) {
            circles.push(s);
        }
        else if (s instanceof Arc) {
            arcs.push(s);
        }
        else if (s instanceof AbstractLine) {
            lines.push(s);
        }
        else if (s instanceof Angle) {
            angles.push(s);
        }
        else if (s instanceof LengthSymbol) {
            lengthSymbols.push(s);
        }
        else if (s instanceof Point) {
            points.push(s);
        }
    }

    /**
     * @brief 図形の描画色を決定する（緑＝選択中、赤＝主張、青＝既知事実、黒＝一般）。
     * @param s 対象図形。
     * @return 色文字列。
     */
    const resolveColor = (s: Shape): string => {
        if (options.pendingShapeId === s.id || selectedMap.has(s.id) || pairedSet.has(s.id)) {
            return AI_ACTIVE_GREEN;
        }
        if (options.isGoalStyle && conclusionSet.has(s.id)) {
            return AI_GOAL_COLOR;
        }
        if (knownSet.has(s.id)) {
            return AI_KNOWN_COLOR;
        }
        return AI_NEUTRAL_COLOR;
    };

    ctx.save();
    ctx.beginPath();
    ctx.rect(vp.x, vp.y, vp.width, vp.height);
    ctx.clip();

    // 1. 多角形
    for (const poly of polygons) {
        if (poly.points.length < 3) {
            continue;
        }
        const col = resolveColor(poly);
        ctx.save();
        ctx.beginPath();
        const p0 = drawingToAiPixel(vp, poly.points[0].position);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < poly.points.length; i++) {
            const pi = drawingToAiPixel(vp, poly.points[i].position);
            ctx.lineTo(pi.x, pi.y);
        }
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.globalAlpha = col === AI_NEUTRAL_COLOR ? 0.06 : 0.20;
        ctx.fill();
        if (col !== AI_NEUTRAL_COLOR) {
            ctx.globalAlpha = 0.85;
            ctx.strokeStyle = col;
            ctx.lineWidth = options.pendingShapeId === poly.id ? 3.2 : 2.0;
            ctx.stroke();
        }
        ctx.restore();
    }

    // 2. 円・円弧
    for (const circle of circles) {
        const r = circle.radius();
        if (!isFiniteVec2(circle.center.position) || !Number.isFinite(r) || r <= 0) {
            continue;
        }
        const cPx = drawingToAiPixel(vp, circle.center.position);
        const rPx = r * vp.scale;
        const col = resolveColor(circle);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cPx.x, cPx.y, rPx, 0, 2 * Math.PI);
        ctx.lineWidth = col === AI_ACTIVE_GREEN ? 3.2 : 2.0;
        ctx.strokeStyle = col;
        ctx.stroke();
        ctx.restore();
    }

    for (const arc of arcs) {
        if (!(arc instanceof ArcByPoint || arc instanceof ArcByRadius)) {
            continue;
        }
        const r = arc.radius();
        if (!isFiniteVec2(arc.center.position) || !Number.isFinite(r) || r <= 0) {
            continue;
        }
        const cPx = drawingToAiPixel(vp, arc.center.position);
        const rPx = r * vp.scale;
        const [start, end] = Arc__getAngles(arc.center, arc.pointA, arc.pointB);
        const col = resolveColor(arc);
        // 回転・反転に対応するため弧を折れ線で描画する。
        const span = ccwAngleSpan(start, end);
        const steps = Math.max(12, Math.ceil((span / (2 * Math.PI)) * 48));
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
            const theta = start + (span * i) / steps;
            const pos = arc.center.position.add(new Vec2(Math.cos(theta) * r, Math.sin(theta) * r));
            const pPx = drawingToAiPixel(vp, pos);
            if (i === 0) {
                ctx.moveTo(pPx.x, pPx.y);
            }
            else {
                ctx.lineTo(pPx.x, pPx.y);
            }
        }
        ctx.lineWidth = col === AI_ACTIVE_GREEN ? 3.2 : 2.0;
        ctx.strokeStyle = col;
        ctx.stroke();
        // 未使用警告防止のためrPx参照は不要だがそのまま完結。
        void rPx;
        ctx.restore();
    }

    // 3. 線分・半直線・直線
    const farLen = Math.max(vp.width, vp.height) / Math.max(1e-3, vp.scale) * 2.5;
    for (const line of lines) {
        if (!isFiniteVec2(line.pointA.position) || !isFiniteVec2(line.e)) {
            continue;
        }
        let startPos: Vec2;
        let endPos: Vec2;
        if (line instanceof LineByPoints && line.lineKind === LineKind.line_segment) {
            startPos = line.pointA.position;
            endPos = line.pointB.position;
        }
        else if (line.lineKind === LineKind.ray) {
            startPos = line.pointA.position;
            endPos = line.pointA.position.add(line.e.mul(farLen));
        }
        else if (line.lineKind === LineKind.ray_reverse) {
            startPos = line.pointA.position;
            endPos = line.pointA.position.add(line.e.mul(-farLen));
        }
        else {
            startPos = line.pointA.position.add(line.e.mul(-farLen));
            endPos = line.pointA.position.add(line.e.mul(farLen));
        }

        const p1 = drawingToAiPixel(vp, startPos);
        const p2 = drawingToAiPixel(vp, endPos);
        const col = resolveColor(line);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineWidth = options.pendingShapeId === line.id ? 4.0 : (col === AI_ACTIVE_GREEN ? 3.4 : 2.2);
        ctx.strokeStyle = col;
        ctx.lineCap = "round";
        ctx.stroke();
        ctx.restore();
    }

    // 4. 角度記号（回転・反転対応のため折れ線で扇形・多重弧を描画し、同値類は弧の本数で区別）
    const baseAngleRadiusPx = Math.min(vp.width, vp.height) * 0.07;
    for (const angle of angles) {
        if (!isFiniteVec2(angle.intersection.position) || !isFiniteVec2(angle.lineA.e) || !isFiniteVec2(angle.lineB.e)) {
            continue;
        }
        const [start, end] = angle.startEndAngle();
        const delta = ccwAngleSpan(start, end);
        if (!Number.isFinite(delta) || delta <= 1e-4) {
            continue;
        }
        const col = resolveColor(angle);
        const cPx = drawingToAiPixel(vp, angle.intersection.position);

        if (angle.isRightAngle()) {
            const rDraw = (baseAngleRadiusPx * 0.72) / vp.scale;
            const v1 = new Vec2(Math.cos(start) * rDraw, Math.sin(start) * rDraw);
            const v2 = new Vec2(Math.cos(end) * rDraw, Math.sin(end) * rDraw);
            const p1 = drawingToAiPixel(vp, angle.intersection.position.add(v1));
            const p2 = drawingToAiPixel(vp, angle.intersection.position.add(v1).add(v2));
            const p3 = drawingToAiPixel(vp, angle.intersection.position.add(v2));

            ctx.save();
            ctx.beginPath();
            ctx.moveTo(cPx.x, cPx.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.lineTo(p3.x, p3.y);
            ctx.closePath();
            ctx.fillStyle = col;
            ctx.globalAlpha = 0.22;
            ctx.fill();
            ctx.globalAlpha = 1.0;
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.lineTo(p3.x, p3.y);
            ctx.lineWidth = options.pendingShapeId === angle.id ? 3.4 : 2.2;
            ctx.strokeStyle = col;
            ctx.stroke();
            ctx.restore();
        }
        else {
            const acuteScale = delta < Math.PI / 3
                ? Math.min(1.8, (Math.PI / 3) / Math.max(delta, 0.25))
                : 1.0;
            const outerPlus = angle.outerAngle ? baseAngleRadiusPx * 0.42 : 0;
            const radiusPx = Math.min(Math.min(vp.width, vp.height) * 0.16, baseAngleRadiusPx * acuteScale + outerPlus);
            const steps = Math.max(10, Math.ceil((delta / (2 * Math.PI)) * 40));

            ctx.save();
            ctx.beginPath();
            ctx.moveTo(cPx.x, cPx.y);
            for (let i = 0; i <= steps; i++) {
                const theta = start + (delta * i) / steps;
                const pos = angle.intersection.position.add(
                    new Vec2(Math.cos(theta) * (radiusPx / vp.scale), Math.sin(theta) * (radiusPx / vp.scale))
                );
                const ptPx = drawingToAiPixel(vp, pos);
                ctx.lineTo(ptPx.x, ptPx.y);
            }
            ctx.closePath();
            ctx.fillStyle = col;
            ctx.globalAlpha = 0.20;
            ctx.fill();

            ctx.globalAlpha = 1.0;
            ctx.strokeStyle = col;
            ctx.lineWidth = options.pendingShapeId === angle.id ? 3.4 : 2.2;
            const markCount = Math.max(1, Math.min(4, angle.angleMark));
            const ringStep = 4.5;
            for (let m = 0; m < markCount; m++) {
                const rM = Math.max(7, radiusPx - m * ringStep) / vp.scale;
                ctx.beginPath();
                for (let i = 0; i <= steps; i++) {
                    const theta = start + (delta * i) / steps;
                    const pos = angle.intersection.position.add(new Vec2(Math.cos(theta) * rM, Math.sin(theta) * rM));
                    const ptPx = drawingToAiPixel(vp, pos);
                    if (i === 0) {
                        ctx.moveTo(ptPx.x, ptPx.y);
                    }
                    else {
                        ctx.lineTo(ptPx.x, ptPx.y);
                    }
                }
                ctx.stroke();
            }
            ctx.restore();
        }
    }

    // 5. 寸法記号（同値類はティック本数で区別、色は青/赤/緑/黒）
    for (const sym of lengthSymbols) {
        if (!isFiniteVec2(sym.pointA.position) || !isFiniteVec2(sym.pointB.position)) {
            continue;
        }
        const pA = drawingToAiPixel(vp, sym.pointA.position);
        const pB = drawingToAiPixel(vp, sym.pointB.position);
        const diff = pB.sub(pA);
        const segLen = diff.len();
        if (segLen <= 1e-4) {
            continue;
        }
        const dir = diff.unit();
        const normal = new Vec2(-dir.y, dir.x);
        const mid = pA.add(pB).mul(0.5);
        const col = resolveColor(sym);

        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = options.pendingShapeId === sym.id ? 3.6 : 2.6;
        ctx.lineCap = "round";

        const tickCount = Math.max(1, Math.min(4, sym.lengthKind > 0 ? sym.lengthKind : 1));
        const tickHalf = 8;
        const tickSpacing = 5.5;
        const startOffset = -((tickCount - 1) * tickSpacing) * 0.5;
        for (let t = 0; t < tickCount; t++) {
            const center = mid.add(dir.mul(startOffset + t * tickSpacing));
            const t1 = center.add(normal.mul(-tickHalf));
            const t2 = center.add(normal.mul(tickHalf));
            ctx.beginPath();
            ctx.moveTo(t1.x, t1.y);
            ctx.lineTo(t2.x, t2.y);
            ctx.stroke();
        }
        ctx.restore();
    }

    // 6. 選択順の有向破線（多ステップ操作で複数点が選択済みの場合）
    const selectedPointsByGroup = new Map<number, AiSelectedShapeEntry[]>();
    for (const entry of options.selectedShapes ?? []) {
        if (entry.shape instanceof Point) {
            let list = selectedPointsByGroup.get(entry.group);
            if (list === undefined) {
                list = [];
                selectedPointsByGroup.set(entry.group, list);
            }
            list.push(entry);
        }
    }
    for (const list of selectedPointsByGroup.values()) {
        if (list.length < 2) {
            continue;
        }
        list.sort(
            /**
             * @brief 選択順の昇順へ並べる。
             * @param a 一方。
             * @param b 他方。
             * @return 順序差。
             */
            (a, b) => a.order - b.order);
        ctx.save();
        ctx.strokeStyle = AI_ACTIVE_GREEN;
        ctx.lineWidth = 2.0;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        for (let i = 0; i < list.length; i++) {
            const pPx = drawingToAiPixel(vp, (list[i].shape as Point).position);
            if (i === 0) {
                ctx.moveTo(pPx.x, pPx.y);
            }
            else {
                ctx.lineTo(pPx.x, pPx.y);
            }
        }
        ctx.stroke();
        ctx.restore();
    }

    // 7. 点（白縁取り付き＋非言語順序マーク：1点目=単丸、2点目=二重丸、3点目=三重丸）
    for (const pt of points) {
        if (!isFiniteVec2(pt.position)) {
            continue;
        }
        const pPx = drawingToAiPixel(vp, pt.position);
        const col = resolveColor(pt);
        const selEntry = selectedMap.get(pt.id);
        const isPending = options.pendingShapeId === pt.id;
        ctx.save();
        ctx.beginPath();
        ctx.arc(pPx.x, pPx.y, isPending || selEntry !== undefined ? 5.5 : 4.2, 0, 2 * Math.PI);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();

        // 非言語順序マーク（選択順に応じた同心リング数）
        if (selEntry !== undefined) {
            const rings = Math.max(1, Math.min(3, selEntry.order));
            ctx.strokeStyle = AI_ACTIVE_GREEN;
            ctx.lineWidth = 1.8;
            for (let rIdx = 0; rIdx < rings; rIdx++) {
                ctx.beginPath();
                ctx.arc(pPx.x, pPx.y, 8 + rIdx * 3.5, 0, 2 * Math.PI);
                ctx.stroke();
            }
        }
        else if (isPending) {
            ctx.strokeStyle = AI_ACTIVE_GREEN;
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.arc(pPx.x, pPx.y, 9.5, 0, 2 * Math.PI);
            ctx.stroke();
        }
        ctx.restore();
    }

    ctx.restore();
}

/**
 * @brief 検出された回転矩形（OBB）を本図キャンバスへ薄いガイド枠として描画する。
 * @param ctx 描画コンテキスト。
 * @param vp 本図ビューポート。
 * @param obb 検出回転矩形。
 */
function drawDetectedObbGuide(
    ctx: CanvasRenderingContext2D,
    vp: AiRectViewport,
    obb: AiDetectedObb
): void {
    // angleDeg は画面座標系で時計回り正のため、Y軸上向きの作図座標系では符号を反転する。
    const rad = (-obb.angleDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const hw = obb.w * 0.5;
    const hh = obb.h * 0.5;
    const localCorners: [number, number][] = [
        [-hw, -hh],
        [hw, -hh],
        [hw, hh],
        [-hw, hh],
    ];

    ctx.save();
    ctx.beginPath();
    ctx.rect(vp.x, vp.y, vp.width, vp.height);
    ctx.clip();

    ctx.beginPath();
    for (let i = 0; i < localCorners.length; i++) {
        const [lx, ly] = localCorners[i];
        const wx = obb.cx + cos * lx - sin * ly;
        const wy = obb.cy + sin * lx + cos * ly;
        const pPx = drawingToAiPixel(vp, new Vec2(wx, wy));
        if (i === 0) {
            ctx.moveTo(pPx.x, pPx.y);
        }
        else {
            ctx.lineTo(pPx.x, pPx.y);
        }
    }
    ctx.closePath();
    ctx.strokeStyle = "rgba(124, 58, 237, 0.7)";
    ctx.lineWidth = 2.0;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.restore();
}

/**
 * @brief 下部ステータスバー（操作進行スロット図・エラー×・定理適用キャンセルボタン）を描画する。
 * @param ctx 描画コンテキスト。
 * @param mode 現在のワークスペースモード。
 * @param progress ツール進行状況。
 * @param matching 定理対応付け状態。
 */
function drawStatusBar(
    ctx: CanvasRenderingContext2D,
    mode: AiWorkspaceMode,
    progress: AiToolProgress,
    matching?: AiTheoremMatchingRenderState
): void {
    ctx.save();
    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(0, AI_STATUS_Y, AI_FRAME_SIZE, AI_STATUS_HEIGHT);
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, AI_STATUS_Y);
    ctx.lineTo(AI_FRAME_SIZE, AI_STATUS_Y);
    ctx.stroke();

    const midY = AI_STATUS_Y + AI_STATUS_HEIGHT * 0.5;

    if (mode === "theorem_matching" && matching !== undefined) {
        // 定理対応付け進行図：[左図枠] → [右図枠]
        const leftDone = matching.pendingTheoremShapeId !== undefined;
        const leftRect: AiRect = { x: 24, y: AI_STATUS_Y + 12, width: 46, height: 40 };
        const rightRect: AiRect = { x: 102, y: AI_STATUS_Y + 12, width: 46, height: 40 };

        ctx.fillStyle = leftDone ? "rgba(22, 163, 74, 0.20)" : "#ffffff";
        ctx.strokeStyle = leftDone ? AI_ACTIVE_GREEN : "#0f172a";
        ctx.lineWidth = leftDone ? 3.0 : 2.8;
        ctx.strokeRect(leftRect.x, leftRect.y, leftRect.width, leftRect.height);
        ctx.fillRect(leftRect.x, leftRect.y, leftRect.width, leftRect.height);
        if (!leftDone) {
            ctx.strokeStyle = AI_ACTIVE_GREEN;
            ctx.lineWidth = 2.5;
            ctx.strokeRect(leftRect.x - 3, leftRect.y - 3, leftRect.width + 6, leftRect.height + 6);
        }

        // 矢印
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(76, midY);
        ctx.lineTo(96, midY);
        ctx.moveTo(90, midY - 6);
        ctx.lineTo(96, midY);
        ctx.lineTo(90, midY + 6);
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = leftDone ? AI_ACTIVE_GREEN : "#64748b";
        ctx.lineWidth = leftDone ? 3.0 : 2.0;
        ctx.fillRect(rightRect.x, rightRect.y, rightRect.width, rightRect.height);
        ctx.strokeRect(rightRect.x, rightRect.y, rightRect.width, rightRect.height);
        if (leftDone) {
            ctx.strokeStyle = AI_ACTIVE_GREEN;
            ctx.lineWidth = 2.5;
            ctx.strokeRect(rightRect.x - 3, rightRect.y - 3, rightRect.width + 6, rightRect.height + 6);
        }

        // 対応済みペア件数を緑ドットで表示
        const pairCount = Math.min(8, matching.pairedTheoremShapeIds.length);
        for (let i = 0; i < pairCount; i++) {
            ctx.fillStyle = AI_ACTIVE_GREEN;
            ctx.beginPath();
            ctx.arc(176 + i * 20, midY, 6, 0, 2 * Math.PI);
            ctx.fill();
        }

        // 矛盾または仮定不成立時は大きな赤い×マークを表示
        if (matching.status === "none" || matching.status === "hypothesis_failed") {
            const ex = 384;
            ctx.strokeStyle = "#dc2626";
            ctx.lineWidth = 5.0;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(ex - 16, midY - 16);
            ctx.lineTo(ex + 16, midY + 16);
            ctx.moveTo(ex + 16, midY - 16);
            ctx.lineTo(ex - 16, midY + 16);
            ctx.stroke();
        }

        // 右端の定理適用キャンセルボタン
        ctx.fillStyle = "#fee2e2";
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(
            AI_CANCEL_BUTTON_RECT.x,
            AI_CANCEL_BUTTON_RECT.y,
            AI_CANCEL_BUTTON_RECT.width,
            AI_CANCEL_BUTTON_RECT.height,
            8
        );
        ctx.fill();
        ctx.stroke();

        const bcx = AI_CANCEL_BUTTON_RECT.x + AI_CANCEL_BUTTON_RECT.width * 0.5;
        const bcy = AI_CANCEL_BUTTON_RECT.y + AI_CANCEL_BUTTON_RECT.height * 0.5;
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(bcx - 11, bcy - 11);
        ctx.lineTo(bcx + 11, bcy + 11);
        ctx.moveTo(bcx + 11, bcy - 11);
        ctx.lineTo(bcx - 11, bcy + 11);
        ctx.stroke();
    }
    else {
        // 通常／理由選択時の進行スロット図
        const iconRect: AiRect = { x: 16, y: AI_STATUS_Y + 16, width: 40, height: 32 };
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = AI_ACTIVE_GREEN;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.roundRect(iconRect.x, iconRect.y, iconRect.width, iconRect.height, 6);
        ctx.fill();
        ctx.stroke();
        drawToolIconVector(ctx, progress.toolName, iconRect, progress, false);

        if (mode === "enum_select") {
            // 理由選択待ちアイコン（4連グリッド強調）
            const gx = 84;
            const gy = AI_STATUS_Y + 18;
            ctx.strokeStyle = AI_ACTIVE_GREEN;
            ctx.lineWidth = 2.2;
            for (let r = 0; r < 2; r++) {
                for (let c = 0; c < 2; c++) {
                    ctx.strokeRect(gx + c * 15, gy + r * 15, 11, 11);
                }
            }
        }
        else {
            const slots = Math.min(8, progress.totalSlots);
            const startX = 90;
            const stepX = 36;
            const isTrianglePair = progress.toolName === "TriangleCongruenceBuilder"
                || progress.toolName === "TriangleSimilarityBuilder";

            for (let i = 0; i < slots; i++) {
                const extraGap = isTrianglePair && i >= 3 ? 16 : 0;
                const sx = startX + i * stepX + extraGap;
                const isDone = i < progress.completedSlots;
                const isNext = i === progress.completedSlots;

                ctx.beginPath();
                ctx.arc(sx, midY, 10, 0, 2 * Math.PI);
                if (isDone) {
                    ctx.fillStyle = AI_ACTIVE_GREEN;
                    ctx.fill();
                }
                else if (isNext) {
                    ctx.fillStyle = "#ffffff";
                    ctx.fill();
                    ctx.strokeStyle = AI_ACTIVE_GREEN;
                    ctx.lineWidth = 3.0;
                    ctx.stroke();
                    ctx.beginPath();
                    ctx.arc(sx, midY, 14, 0, 2 * Math.PI);
                    ctx.lineWidth = 1.6;
                    ctx.stroke();
                }
                else {
                    ctx.fillStyle = "#ffffff";
                    ctx.fill();
                    ctx.strokeStyle = "#94a3b8";
                    ctx.lineWidth = 2.0;
                    ctx.stroke();
                }

                // 三角形合同・相似のスロット内にも単・二・三重の非言語順序リングを重ねる。
                if (isTrianglePair && isDone) {
                    const orderInTri = (i % 3) + 1;
                    ctx.strokeStyle = "#ffffff";
                    ctx.lineWidth = 1.4;
                    for (let r = 1; r < orderInTri; r++) {
                        ctx.beginPath();
                        ctx.arc(sx, midY, 10 - r * 3.0, 0, 2 * Math.PI);
                        ctx.stroke();
                    }
                }
            }
        }
    }

    ctx.restore();
}

/**
 * @brief 512x512のAI専用統合画面（curr・goalの2枚）とレイアウト情報を描画して返す。
 * @param env 現在の作図環境（curr）。
 * @param options モード・目標環境・定理対応付け状態・ヒント設定。
 * @return curr/goal画像DataURLとレイアウト・進行状況。
 */
export function renderAiWorkspace(
    env: Env,
    options?: AiWorkspaceRenderOptions
): AiWorkspaceRenderResult {
    const mode: AiWorkspaceMode = options?.mode ?? "normal";
    const toolButtons = buildAiToolButtonLayouts();
    const progress = inspectToolProgress(env);
    const activeToolName = mode === "theorem_matching"
        ? "TheoremApply"
        : (options?.pendingMenuToolName ?? progress.toolName);
    const enumItems = mode === "enum_select" && options?.pendingMenuToolName !== undefined
        ? buildAiEnumItemLayouts(options.pendingMenuToolName)
        : [];
    const cancelButton = mode === "theorem_matching" ? AI_CANCEL_BUTTON_RECT : null;

    const sharedEnvs: Env[] = [env];
    if (options?.goalEnv !== undefined) {
        sharedEnvs.push(options.goalEnv);
    }

    const mainCanvasRect = mode === "theorem_matching" ? AI_THEOREM_RIGHT_RECT : AI_MAIN_CANVAS_RECT;
    const mainViewport = computeSharedRectViewport(sharedEnvs, mainCanvasRect, 0.14);

    let theoremViewport: AiRectViewport | null = null;
    if (mode === "theorem_matching" && options?.theoremMatching !== undefined) {
        theoremViewport = computeSharedRectViewport(
            [options.theoremMatching.theoremEnv],
            AI_THEOREM_LEFT_RECT,
            0.14,
            {
                angleDeg: options.theoremMatching.angleDeg,
                flipH: options.theoremMatching.flipH,
                flipV: options.theoremMatching.flipV,
            }
        );
    }

    // 1. curr キャンバス（512x512）を描画する。
    const currCanvas = document.createElement("canvas");
    currCanvas.width = AI_FRAME_SIZE;
    currCanvas.height = AI_FRAME_SIZE;
    const currCtx = currCanvas.getContext("2d");

    let pseudoEqCards: AiPseudoEqCardLayout[] = [];
    if (currCtx !== null) {
        currCtx.fillStyle = "#ffffff";
        currCtx.fillRect(0, 0, AI_FRAME_SIZE, AI_FRAME_SIZE);

        // 上部ツールバー背景
        currCtx.fillStyle = "#f8fafc";
        currCtx.fillRect(0, 0, AI_FRAME_SIZE, AI_TOOLBAR_HEIGHT);
        currCtx.strokeStyle = "#cbd5e1";
        currCtx.lineWidth = 1.5;
        currCtx.beginPath();
        currCtx.moveTo(0, AI_TOOLBAR_HEIGHT);
        currCtx.lineTo(AI_FRAME_SIZE, AI_TOOLBAR_HEIGHT);
        currCtx.stroke();

        // ツールアイコン群
        for (const btn of toolButtons) {
            const isSelected = btn.name === activeToolName;
            const isDisabled = btn.name === "TheoremApply" && options?.theoremDetectDisabled === true;
            currCtx.save();
            currCtx.fillStyle = isSelected ? "#dcfce7" : (isDisabled ? "#e2e8f0" : "#ffffff");
            currCtx.strokeStyle = isSelected ? AI_ACTIVE_GREEN : "#94a3b8";
            currCtx.lineWidth = isSelected ? 2.8 : 1.0;
            currCtx.beginPath();
            currCtx.roundRect(btn.rect.x, btn.rect.y, btn.rect.width, btn.rect.height, 4);
            currCtx.fill();
            currCtx.stroke();
            currCtx.restore();

            drawToolIconVector(currCtx, btn.name, btn.rect, progress, isDisabled);
        }

        // 中央メインキャンバス
        if (mode === "enum_select") {
            currCtx.fillStyle = "#f8fafc";
            currCtx.fillRect(
                AI_MAIN_CANVAS_RECT.x,
                AI_MAIN_CANVAS_RECT.y,
                AI_MAIN_CANVAS_RECT.width,
                AI_MAIN_CANVAS_RECT.height
            );
            for (const item of enumItems) {
                drawEnumIconVector(currCtx, item.value, item.rect);
            }
        }
        else if (mode === "theorem_matching" && options?.theoremMatching !== undefined && theoremViewport !== null) {
            const tm = options.theoremMatching;
            // 左：向き合わせ済み定理プレビュー（仮定=青、主張=赤）
            renderGeometryInViewport(currCtx, tm.theoremEnv, theoremViewport, {
                isGoalStyle: true,
                conclusionShapeIds: new Set<string>(tm.theoremConclusionShapeIds),
                pairedShapeIds: new Set<string>(tm.pairedTheoremShapeIds),
                pendingShapeId: tm.pendingTheoremShapeId,
            });
            // 右：本図（検出矩形ガイド枠付き）
            renderGeometryInViewport(currCtx, env, mainViewport, {
                isGoalStyle: false,
                pairedShapeIds: new Set<string>(tm.pairedDrawingShapeIds),
            });
            if (tm.detectedObb !== undefined) {
                drawDetectedObbGuide(currCtx, mainViewport, tm.detectedObb);
            }
            // 中央分割線
            currCtx.strokeStyle = "#64748b";
            currCtx.lineWidth = 2.0;
            currCtx.beginPath();
            currCtx.moveTo(256, AI_CANVAS_Y);
            currCtx.lineTo(256, AI_CANVAS_Y + AI_CANVAS_HEIGHT);
            currCtx.stroke();
        }
        else {
            const selectedMap = new Map<string, AiSelectedShapeEntry>();
            for (const entry of progress.selectedShapes) {
                selectedMap.set(entry.shape.id, entry);
            }
            renderGeometryInViewport(currCtx, env, mainViewport, {
                isGoalStyle: false,
                selectedShapes: progress.selectedShapes,
            });
            pseudoEqCards = drawPseudoEquationCards(currCtx, env, AI_MAIN_CANVAS_RECT, selectedMap);
        }

        // 下部ステータスバー
        drawStatusBar(currCtx, mode, progress, options?.theoremMatching);

        // 入力ヒントの重畳描画（有効時のみ）
        if (options?.hintTargets !== undefined && options.hintOptions !== undefined) {
            drawAiHints(currCtx, options.hintTargets, options.hintOptions);
        }
    }

    // 2. goal キャンバス（512x512、ツールバー・ステータスバーはゼロ埋め黒、メイン領域は共通ビューポート）
    const goalCanvas = document.createElement("canvas");
    goalCanvas.width = AI_FRAME_SIZE;
    goalCanvas.height = AI_FRAME_SIZE;
    const goalCtx = goalCanvas.getContext("2d");

    if (goalCtx !== null) {
        goalCtx.fillStyle = "#000000";
        goalCtx.fillRect(0, 0, AI_FRAME_SIZE, AI_FRAME_SIZE);

        if (options?.goalEnv !== undefined && mode === "normal") {
            goalCtx.fillStyle = "#ffffff";
            goalCtx.fillRect(
                AI_MAIN_CANVAS_RECT.x,
                AI_MAIN_CANVAS_RECT.y,
                AI_MAIN_CANVAS_RECT.width,
                AI_MAIN_CANVAS_RECT.height
            );
            renderGeometryInViewport(goalCtx, options.goalEnv, mainViewport, {
                isGoalStyle: true,
                conclusionShapeIds: new Set<string>(options.goalConclusionShapeIds ?? []),
            });
        }
    }

    const layout: AiWorkspaceLayout = {
        frameSize: AI_FRAME_SIZE,
        mode,
        toolButtons,
        enumItems,
        cancelButton,
        mainViewport,
        theoremViewport,
        pseudoEqCards,
    };

    return {
        currDataUrl: currCanvas.toDataURL("image/png"),
        goalDataUrl: goalCanvas.toDataURL("image/png"),
        layout,
        progress,
    };
}

/**
 * @brief 物体検出用合成データ向けに、定理の仮定図と主張図のクリーンな正方形テンプレートを描画する結果を表す。
 */
export interface AiTheoremTemplateResult {
    /**
     * @brief 仮定のみ図形（curr合成用、白背景）のPNG DataURL。
     */
    readonly hypDataUrl: string;
    /**
     * @brief 仮定(青)＋主張(赤)図形（goal合成用、白背景）のPNG DataURL。
     */
    readonly goalDataUrl: string;
    /**
     * @brief テンプレートの1辺ピクセル数。
     */
    readonly size: number;
    /**
     * @brief テンプレート内の図形外接幅（正規化 0〜1）。
     */
    readonly boxWidthNorm: number;
    /**
     * @brief テンプレート内の図形外接高さ（正規化 0〜1）。
     */
    readonly boxHeightNorm: number;
}

/**
 * @brief 物体検出用合成データ向けに、定理の仮定環境と目標環境を共通ビューポートで正方形テンプレートPNGとして描画する。
 * @param hypEnv theoremStartIndex時点（仮定のみ）の環境。
 * @param goalEnv 仮定＋主張のみ表示状態の目標環境。
 * @param conclusionShapeIds 主張図形ID一覧（赤色表示用）。
 * @param size 出力テンプレートの1辺ピクセル数。既定は256。
 * @return 仮定・目標テンプレートPNGと正規化外接サイズ。
 */
export function renderAiTheoremTemplate(
    hypEnv: Env,
    goalEnv: Env,
    conclusionShapeIds: string[],
    size = 256
): AiTheoremTemplateResult {
    const rect: AiRect = { x: 0, y: 0, width: size, height: size };
    const vp = computeSharedRectViewport([hypEnv, goalEnv], rect, 0.08);

    const hypCanvas = document.createElement("canvas");
    hypCanvas.width = size;
    hypCanvas.height = size;
    const hypCtx = hypCanvas.getContext("2d");
    if (hypCtx !== null) {
        hypCtx.fillStyle = "#ffffff";
        hypCtx.fillRect(0, 0, size, size);
        renderGeometryInViewport(hypCtx, hypEnv, vp, {
            isGoalStyle: false,
        });
    }

    const goalCanvas = document.createElement("canvas");
    goalCanvas.width = size;
    goalCanvas.height = size;
    const goalCtx = goalCanvas.getContext("2d");
    if (goalCtx !== null) {
        goalCtx.fillStyle = "#ffffff";
        goalCtx.fillRect(0, 0, size, size);
        renderGeometryInViewport(goalCtx, goalEnv, vp, {
            isGoalStyle: true,
            conclusionShapeIds: new Set<string>(conclusionShapeIds),
        });
    }

    // テンプレート内での表示点群の正規化外接サイズを計算する。
    let minPx = size;
    let maxPx = 0;
    let minPy = size;
    let maxPy = 0;
    for (const targetEnv of [hypEnv, goalEnv]) {
        if (targetEnv.view === undefined) {
            continue;
        }
        for (const s of targetEnv.view.allRealShapes()) {
            if (!s.visible || isPseudoEquation(s)) {
                continue;
            }
            if (s instanceof Point && isFiniteVec2(s.position)) {
                const p = drawingToAiPixel(vp, s.position);
                minPx = Math.min(minPx, p.x);
                maxPx = Math.max(maxPx, p.x);
                minPy = Math.min(minPy, p.y);
                maxPy = Math.max(maxPy, p.y);
            }
            else if (s instanceof Circle && isFiniteVec2(s.center.position)) {
                const rPx = s.radius() * vp.scale;
                const c = drawingToAiPixel(vp, s.center.position);
                minPx = Math.min(minPx, c.x - rPx);
                maxPx = Math.max(maxPx, c.x + rPx);
                minPy = Math.min(minPy, c.y - rPx);
                maxPy = Math.max(maxPy, c.y + rPx);
            }
        }
    }
    const padPx = size * 0.06;
    const boxW = maxPx > minPx ? Math.min(1.0, (maxPx - minPx + 2 * padPx) / size) : 0.85;
    const boxH = maxPy > minPy ? Math.min(1.0, (maxPy - minPy + 2 * padPx) / size) : 0.85;

    return {
        hypDataUrl: hypCanvas.toDataURL("image/png"),
        goalDataUrl: goalCanvas.toDataURL("image/png"),
        size,
        boxWidthNorm: boxW,
        boxHeightNorm: boxH,
    };
}

/**
 * @brief 指定の図形と操作コンテキストから、距離場ターゲットマップ・ヒント描画用のクリックターゲット配列を構築する。
 * @param env 作図環境。
 * @param vp 図形が描かれているビューポート。
 * @param shape 対象図形（未指定時はclickPosの点ターゲットを生成）。
 * @param clickPos 作図座標上のクリック位置。
 * @param toolName 現在選択中のツール名（AngleBuilder時の半直線判定に使用）。
 * @param pseudoEqCards 配置済み疑似数式カードの矩形一覧。
 * @return クリックターゲット配列。
 */
export function buildClickTargetsForShape(
    env: Env,
    vp: AiRectViewport,
    shape: Shape | undefined,
    clickPos: Vec2,
    toolName: string,
    pseudoEqCards: AiPseudoEqCardLayout[] = []
): AiClickTarget[] {
    if (shape === undefined) {
        const pPx = drawingToAiPixel(vp, clickPos);
        return [{ kind: "point", x: pPx.x, y: pPx.y, radiusPx: 16 }];
    }

    // 疑似数式カード
    if (isPseudoEquation(shape)) {
        const card = pseudoEqCards.find(
            /**
             * @brief IDが一致するカードを探す。
             * @param c カード配置。
             * @return 一致すればtrue。
             */
            c => c.shapeId === shape.id);
        if (card !== undefined) {
            return [{
                kind: "button",
                x: card.rect.x,
                y: card.rect.y,
                width: card.rect.width,
                height: card.rect.height,
            }];
        }
    }

    // 点
    if (shape instanceof Point) {
        const pPx = drawingToAiPixel(vp, shape.position);
        return [{ kind: "point", x: pPx.x, y: pPx.y, radiusPx: 14 }];
    }

    // 円
    if (shape instanceof Circle) {
        const cPx = drawingToAiPixel(vp, shape.center.position);
        const rPx = shape.radius() * vp.scale;
        return [{ kind: "circle", cx: cPx.x, cy: cPx.y, radiusPx: rPx, bandHalfWidthPx: 12 }];
    }

    // 既存角記号
    if (shape instanceof Angle) {
        const cPx = drawingToAiPixel(vp, shape.intersection.position);
        const [start, end] = shape.startEndAngle();
        const delta = ccwAngleSpan(start, end);
        const baseR = Math.min(vp.width, vp.height) * 0.07;
        const acuteScale = delta < Math.PI / 3 ? Math.min(1.8, (Math.PI / 3) / Math.max(delta, 0.25)) : 1.0;
        const radiusPx = Math.min(Math.min(vp.width, vp.height) * 0.16, baseR * acuteScale);
        // 変換がない通常時はそのまま弧ターゲットを返し、回転・反転時は弧の中点ターゲットへフォールバック。
        if (vp.angleDeg === 0 && !vp.flipH && !vp.flipV) {
            return [{
                kind: "angle_arc",
                cx: cPx.x,
                cy: cPx.y,
                radiusPx,
                startAngle: start,
                endAngle: end,
                bandHalfWidthPx: 12,
            }];
        }
        const midTheta = start + delta * 0.5;
        const midPos = shape.intersection.position.add(
            new Vec2(Math.cos(midTheta) * (radiusPx / vp.scale), Math.sin(midTheta) * (radiusPx / vp.scale))
        );
        const midPx = drawingToAiPixel(vp, midPos);
        return [{ kind: "point", x: midPx.x, y: midPx.y, radiusPx: 16 }];
    }

    // 寸法記号
    if (shape instanceof LengthSymbol) {
        const pA = drawingToAiPixel(vp, shape.pointA.position);
        const pB = drawingToAiPixel(vp, shape.pointB.position);
        return [{ kind: "segment", x1: pA.x, y1: pA.y, x2: pB.x, y2: pB.y, halfWidthPx: 12 }];
    }

    // 直線・半直線・線分
    if (shape instanceof AbstractLine) {
        // 角度作成ツール（AngleBuilder）ではクリック側の半直線をターゲットとする。
        if (toolName === "AngleBuilder") {
            const pClick = drawingToAiPixel(vp, clickPos);
            const pOrigin = drawingToAiPixel(vp, shape.pointA.position);
            const pStep = drawingToAiPixel(vp, shape.pointA.position.add(shape.e));
            const dirPx = pStep.sub(pOrigin);
            const dLen = dirPx.len();
            if (dLen > 1e-6) {
                const ux = dirPx.x / dLen;
                const uy = dirPx.y / dLen;
                // クリック位置の近傍点からクリック方向への半直線を作る。
                const proj = (pClick.x - pOrigin.x) * ux + (pClick.y - pOrigin.y) * uy;
                const sign = proj >= 0 ? 1 : -1;
                return [{
                    kind: "ray",
                    ox: pOrigin.x,
                    oy: pOrigin.y,
                    dx: ux * sign,
                    dy: uy * sign,
                    lengthPx: Math.max(80, Math.abs(proj) + 40),
                    halfWidthPx: 12,
                }];
            }
        }
        if (shape instanceof LineByPoints && shape.lineKind === LineKind.line_segment) {
            const p1 = drawingToAiPixel(vp, shape.pointA.position);
            const p2 = drawingToAiPixel(vp, shape.pointB.position);
            return [{ kind: "segment", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, halfWidthPx: 12 }];
        }
        const pOrigin = drawingToAiPixel(vp, shape.pointA.position);
        const pStep = drawingToAiPixel(vp, shape.pointA.position.add(shape.e));
        const dir = pStep.sub(pOrigin);
        if (shape.lineKind === LineKind.ray) {
            return [{ kind: "ray", ox: pOrigin.x, oy: pOrigin.y, dx: dir.x, dy: dir.y, lengthPx: 200, halfWidthPx: 12 }];
        }
        if (shape.lineKind === LineKind.ray_reverse) {
            return [{ kind: "ray", ox: pOrigin.x, oy: pOrigin.y, dx: -dir.x, dy: -dir.y, lengthPx: 200, halfWidthPx: 12 }];
        }
        return [{ kind: "line", ox: pOrigin.x, oy: pOrigin.y, dx: dir.x, dy: dir.y, halfWidthPx: 12 }];
    }

    // 多角形やその他の図形
    if (shape instanceof Polygon && shape.points.length >= 3) {
        let sx = 0;
        let sy = 0;
        for (const pt of shape.points) {
            const pPx = drawingToAiPixel(vp, pt.position);
            sx += pPx.x;
            sy += pPx.y;
        }
        return [{
            kind: "point",
            x: sx / shape.points.length,
            y: sy / shape.points.length,
            radiusPx: 20,
        }];
    }

    void env;
    const fallbackPx = drawingToAiPixel(vp, clickPos);
    return [{ kind: "point", x: fallbackPx.x, y: fallbackPx.y, radiusPx: 16 }];
}
