/**
 * @file src/ts/ai/ai_icons.ts
 * @brief AIワークスペースのツールボタンおよび理由選択タイルの非言語ベクターアイコンを描画する。
 */
import { PseudoEquationKind } from "../core/enums";
import { AI_ACTIVE_GREEN, AI_GOAL_COLOR, AI_KNOWN_COLOR } from "./ai_tool_specs";
import type { AiRect, AiToolProgress } from "./ai_workspace";

/**
 * @brief ベクターアイコンの1描画プリミティブを表すデータ定義。
 */
type IconDrawOp =
    | readonly ["S", readonly (readonly number[])[], string?, number?]
    | readonly ["P", readonly number[], string?, string?, number?]
    | readonly ["R", number, number, number, number, string?, string?]
    | readonly ["C", number, number, number, string?, string?, number?, number?];

/**
 * @brief アイコン描画テーブルの色トークンを実際のCSS色文字列へ解決する。
 * @param token 色トークンまたはCSS色文字列。
 * @param fg 前景色。
 * @param accent アクセント色。
 * @param disabled 無効表示時はtrue。
 * @return 解決後のCSS色文字列。
 */
function resolveIconColor(token: string | undefined, fg: string, accent: string, disabled: boolean): string {
    switch (token) {
        case undefined:
        case "fg": {
            return fg;
        }
        case "accent": {
            return accent;
        }
        case "known": {
            return AI_KNOWN_COLOR;
        }
        case "goal": {
            return AI_GOAL_COLOR;
        }
        case "goal_d": {
            return disabled ? "#94a3b8" : AI_GOAL_COLOR;
        }
        default: {
            return token;
        }
    }
}

/**
 * @brief 宣言的な描画プリミティブ配列を中心座標基準でCanvasへ描画する。
 * @param ctx 描画コンテキスト。
 * @param cx 中心X座標（px）。
 * @param cy 中心Y座標（px）。
 * @param ops 描画プリミティブ一覧。
 * @param fg 前景色。
 * @param accent アクセント色。
 * @param disabled 無効表示時はtrue。
 * @param baseLw 既定線幅（px）。
 */
function renderIconOps(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    ops: readonly IconDrawOp[],
    fg: string,
    accent: string,
    disabled: boolean,
    baseLw: number
): void {
    for (const op of ops) {
        ctx.lineWidth = baseLw;
        if (op[0] === "S") {
            ctx.strokeStyle = resolveIconColor(op[2], fg, accent, disabled);
            if (op[3] !== undefined) {
                ctx.lineWidth = op[3];
            }
            ctx.beginPath();
            for (const seg of op[1]) {
                ctx.moveTo(cx + seg[0], cy + seg[1]);
                for (let i = 2; i + 1 < seg.length; i += 2) {
                    ctx.lineTo(cx + seg[i], cy + seg[i + 1]);
                }
            }
            ctx.stroke();
        }
        else if (op[0] === "P") {
            const pts = op[1];
            ctx.beginPath();
            ctx.moveTo(cx + pts[0], cy + pts[1]);
            for (let i = 2; i + 1 < pts.length; i += 2) {
                ctx.lineTo(cx + pts[i], cy + pts[i + 1]);
            }
            ctx.closePath();
            if (op[2] !== undefined) {
                ctx.fillStyle = resolveIconColor(op[2], fg, accent, disabled);
                ctx.fill();
            }
            if (op[3] !== undefined) {
                ctx.strokeStyle = resolveIconColor(op[3], fg, accent, disabled);
                if (op[4] !== undefined) {
                    ctx.lineWidth = op[4];
                }
                ctx.stroke();
            }
        }
        else if (op[0] === "R") {
            if (op[5] !== undefined) {
                ctx.fillStyle = resolveIconColor(op[5], fg, accent, disabled);
                ctx.fillRect(cx + op[1], cy + op[2], op[3], op[4]);
            }
            if (op[6] !== undefined) {
                ctx.strokeStyle = resolveIconColor(op[6], fg, accent, disabled);
                ctx.strokeRect(cx + op[1], cy + op[2], op[3], op[4]);
            }
        }
        else {
            ctx.beginPath();
            ctx.arc(cx + op[1], cy + op[2], op[3], op[6] ?? 0, op[7] ?? 2 * Math.PI, false);
            if (op[4] !== undefined) {
                ctx.fillStyle = resolveIconColor(op[4], fg, accent, disabled);
                ctx.fill();
            }
            if (op[5] !== undefined) {
                ctx.strokeStyle = resolveIconColor(op[5], fg, accent, disabled);
                ctx.stroke();
            }
        }
    }
}

/**
 * @brief ツール名ごとの非言語ベクターアイコン定義テーブル。
 */
const TOOL_ICON_OPS: Readonly<Record<string, readonly IconDrawOp[]>> = {
    SelectionTool: [["P", [-5, -7, -5, 7, -1, 3, 4, 8, 6, 6, 1, 1, 6, 1], "fg"]],
    PointBuilder: [["C", 0, 0, 4, "fg"]],
    AlgebraBuilder: [["R", -11, -6, 8, 12, undefined, "fg"], ["R", 3, -6, 8, 12, undefined, "fg"], ["S", [[-2, -2, 2, -2], [-2, 2, 2, 2]]]],
    IntersectionBuilder: [["S", [[-9, -7, 9, 7], [-9, 7, 9, -7]]], ["C", 0, 0, 3.2, "goal"]],
    LineSegmentBuilder: [["S", [[-9, 6, 9, -6]]], ["C", 9, -6, 2.8, "fg"]],
    PolygonBuilder: [["P", [0, -8, 9, 7, -9, 7], "rgba(51, 153, 255, 0.25)", "fg"]],
    PerpendicularLineBuilder: [["S", [[-10, 6, 10, 6], [0, 6, 0, -8]]], ["R", 0, 1, 5, 5, undefined, "fg"]],
    ParallelLineBuilder: [["S", [[-10, -4, 10, -4], [-10, 4, 10, 4]]]],
    CircleByPointBuilder: [["C", 0, 0, 8, undefined, "fg"], ["C", 0, 0, 2.2, "fg"], ["C", 8, 0, 2.2, "fg"]],
    CircleByRadiusBuilder: [["C", 0, 0, 8, undefined, "fg"], ["S", [[0, 0, 8, 0]], "accent"]],
    ArcByPointBuilder: [["C", 0, 2, 8, undefined, "fg", -Math.PI * 0.85, -Math.PI * 0.15], ["C", 0, 2, 2.2, "fg"]],
    ArcByRadiusBuilder: [["C", 0, 2, 8, undefined, "fg", -Math.PI * 0.85, -Math.PI * 0.15], ["S", [[0, 2, 6, -4]], "accent"]],
    AngleBuilder: [["S", [[9, 6, -8, 6, 6, -7]]], ["C", -8, 6, 8, undefined, "accent", -0.75, 0]],
    LengthSymbolBuilder: [["S", [[-10, 4, 10, -4]]], ["S", [[-2, -5, 2, 5]], "accent"]],
    EqualityConstraintBuilder: [["S", [[-8, -3, 8, -3], [-8, 3, 8, 3]], "known", 2.4]],
    ParallelConstraintBuilder: [["S", [[-8, -4, 8, -4], [-8, 4, 8, 4]], "known", 2.2]],
    PerpendicularConstraintBuilder: [["S", [[-8, 5, 8, 5], [0, 5, 0, -7]], "known", 2.2]],
    PseudoEquationBuilder: [["R", -11, -7, 22, 14, undefined, "fg"], ["S", [[-6, -2, -2, -2], [-4, -4, -4, 0], [2, -2, 7, -2], [2, 2, 7, 2]]]],
    CaseSplitBuilder: [["C", -8, 0, 2.2, "fg"], ["S", [[-6, 0, 6, -6], [-6, 0, 6, 0], [-6, 0, 6, 6]]]],
    TheoremApply: [["R", -11, -6, 8, 12, "accent"], ["R", 3, -6, 8, 12, "goal_d"], ["S", [[-2, 0, 2, 0]]]],
};

/**
 * @brief 理由列挙値ごとの非言語ベクターアイコン定義テーブル。
 */
const ENUM_ICON_OPS: Readonly<Record<number, readonly IconDrawOp[]>> = {
    [PseudoEquationKind.angle_sum_pi]: [["S", [[-26, 12, 26, 12], [0, 12, -12, -16]]], ["C", 0, 12, 18, undefined, "known", -Math.PI, 0]],
    [PseudoEquationKind.angle_sum_right]: [["S", [[-20, 18, 22, 18], [-20, 18, -20, -22], [-20, 18, 12, -14]]], ["R", -20, 4, 14, 14, undefined, "known"]],
    [PseudoEquationKind.angle_sum_2pi]: [["C", 0, 0, 20, undefined, "known"], ["S", [[0, 0, 22, 0], [0, 0, -14, -18], [0, 0, -12, 18]]]],
    [PseudoEquationKind.angle_sum_equal]: [["S", [[-20, 16, 22, 16], [-20, 16, 10, -20], [-20, 16, 18, -4]]], ["C", -20, 16, 16, undefined, "known", -0.9, 0], ["C", -20, 16, 24, undefined, "goal", -0.9, 0]],
    [PseudoEquationKind.length_sum_equal]: [["S", [[-26, 0, 26, 0]]], ["C", -26, 0, 3.5, "fg"], ["C", -2, 0, 3.5, "fg"], ["C", 26, 0, 3.5, "fg"], ["S", [[-26, -12, -2, -12], [-2, -12, 26, -12]], "known"], ["S", [[-26, 12, 26, 12]], "goal"]],
    [PseudoEquationKind.area_sum_equal]: [["R", -24, -16, 22, 32, "rgba(51, 153, 255, 0.35)"], ["R", -2, -16, 26, 32, "rgba(255, 68, 68, 0.3)"], ["R", -24, -16, 48, 32, undefined, "fg"], ["S", [[-2, -16, -2, 16]]]],
    [PseudoEquationKind.area_half_equal]: [["P", [-24, 16, -12, -16, 24, -16, 12, 16], undefined, "fg"], ["S", [[-24, 16, 24, -16]]]],
    [PseudoEquationKind.length_ratio]: [["P", [-26, 16, -12, -18, 2, 16], undefined, "fg"], ["P", [8, 16, 16, -4, 26, 16], undefined, "fg"]],
};

/**
 * @brief ツールボタン用の非言語ベクターアイコンを描画する。
 * @param ctx 描画コンテキスト。
 * @param toolName 描画対象のツール名。
 * @param rect ボタン矩形。
 * @param progress 現在のツール進行状況。
 * @param disabled 無効状態として描画する場合はtrue。
 */
export function drawToolIconVector(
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
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const ops = TOOL_ICON_OPS[toolName] ?? [["R", -6, -6, 12, 12, undefined, "fg"]];
    renderIconOps(ctx, cx, cy, ops, fg, accent, disabled, 1.8);

    if (toolName === "LineSegmentBuilder") {
        const firstDone = progress.toolName === "LineSegmentBuilder" && progress.completedSlots >= 1;
        ctx.fillStyle = firstDone ? AI_ACTIVE_GREEN : fg;
        ctx.beginPath();
        ctx.arc(cx - 9, cy + 6, firstDone ? 3.8 : 2.8, 0, 2 * Math.PI);
        ctx.fill();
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
export function drawEnumIconVector(ctx: CanvasRenderingContext2D, enumVal: number, rect: AiRect): void {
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

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const ops = ENUM_ICON_OPS[enumVal] ?? [["C", 0, 0, 14, undefined, "fg"]];
    renderIconOps(ctx, cx, cy, ops, "#0f172a", AI_KNOWN_COLOR, false, 2.6);
    ctx.restore();
}

