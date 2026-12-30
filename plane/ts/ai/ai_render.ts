/**
 * @file plane/ts/ai/ai_render.ts
 * @brief 生徒AI（VLM）向けに、図形の中央自動フィット・高コントラスト配色・鋭角拡大・Set-of-Markラベル付き正方形PNGを描画する。
 */
import { Vec2 } from "@i18n";
import { isPseudoEquation } from "../deduction/pseudo_equation";
import { Angle, LengthSymbol } from "../entities/dimension_symbol";
import { LineKind } from "../core/enums";
import type { Env } from "../core/env";
import { AbstractLine, Arc, ArcByPoint, ArcByRadius, Arc__getAngles, Circle, LineByPoints, Point, Polygon, Shape } from "../entities/shape";

/**
 * @brief AI向けオフスクリーン描画の設定を表す。
 */
export interface AiRenderOptions {
    /**
     * @brief 出力画像の1辺のピクセル数（正方形）。既定は672。
     */
    readonly size?: number;
    /**
     * @brief 図形外接矩形の周囲に確保する余白比率。既定は0.15。
     */
    readonly marginRatio?: number;
    /**
     * @brief Set-of-Mark用のshapeIdラベルを描画するかどうか。既定はfalse（非言語・純粋図形）。
     */
    readonly showLabels?: boolean;
    /**
     * @brief 背景色。既定は白（#ffffff）。
     */
    readonly backgroundColor?: string;
    /**
     * @brief 直前の操作対象など強調表示したい図形ID一覧。
     */
    readonly highlightShapeIds?: string[];
}

/**
 * @brief 正方形ビューポートの座標変換パラメータを表す。
 */
export interface SquareViewport {
    /**
     * @brief 出力画像の1辺のピクセル数。
     */
    readonly size: number;
    /**
     * @brief 表示範囲の最小X（作図座標）。
     */
    readonly minX: number;
    /**
     * @brief 表示範囲の最小Y（作図座標）。
     */
    readonly minY: number;
    /**
     * @brief 表示範囲の1辺の長さ（作図座標）。
     */
    readonly span: number;
}

/**
 * @brief AI向け描画の画像データと座標変換ビューポートの組を表す。
 */
export interface AiRenderResult {
    /**
     * @brief PNG画像のDataURL文字列。
     */
    readonly dataUrl: string;
    /**
     * @brief 画像ピクセル座標と作図座標を相互変換する正方形ビューポート。
     */
    readonly viewport: SquareViewport;
}

/**
 * @brief 配置済みバッジの矩形領域を表す。
 */
interface BadgeRect {
    /**
     * @brief 矩形の左端ピクセルX。
     */
    readonly x: number;
    /**
     * @brief 矩形の上端ピクセルY。
     */
    readonly y: number;
    /**
     * @brief 矩形の幅（px）。
     */
    readonly width: number;
    /**
     * @brief 矩形の高さ（px）。
     */
    readonly height: number;
}

/**
 * @brief 等角・等長グループの識別用高コントラストカラーパレット。
 */
const GROUP_PALETTE: readonly string[] = [
    "#e11d48",
    "#2563eb",
    "#059669",
    "#d97706",
    "#7c3aed",
    "#0891b2",
    "#db2777",
    "#65a30d",
];

/**
 * @brief 作図座標をピクセル座標へ変換する。
 * @param vp 正方形ビューポート設定。
 * @param pos 作図座標。
 * @return ピクセル座標。
 */
function toPixel(vp: SquareViewport, pos: Vec2): Vec2 {
    const px = ((pos.x - vp.minX) / vp.span) * vp.size;
    const py = vp.size - ((pos.y - vp.minY) / vp.span) * vp.size;
    return new Vec2(px, py);
}

/**
 * @brief 作図座標の長さをピクセル長へ変換する。
 * @param vp 正方形ビューポート設定。
 * @param len 作図座標での長さ。
 * @return ピクセル単位の長さ。
 */
function toPixelScale(vp: SquareViewport, len: number): number {
    return (len / vp.span) * vp.size;
}

/**
 * @brief ベクトル成分が有限値か判定する。
 * @param v 判定対象の二次元ベクトル。
 * @return x・yともに有限値ならtrue。
 */
function isFiniteVec2(v: Vec2 | undefined): boolean {
    if (v == undefined) {
        return false;
    }
    return Number.isFinite(v.x) && Number.isFinite(v.y);
}

/**
 * @brief 図形全体が中央に大きく収まる正方形ビューポートを計算する。
 * @param env 作図環境。
 * @param shapes 描画対象の図形一覧。
 * @param size 出力画像の1辺のピクセル数。
 * @param marginRatio 余白比率。
 * @return 計算した正方形ビューポート。
 */
function computeSquareViewport(
    env: Env,
    shapes: Shape[],
    size: number,
    marginRatio: number
): SquareViewport {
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
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
    };

    for (const s of shapes) {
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

    if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
        const view = env.view;
        if (view != undefined && isFiniteVec2(view.min) && isFiniteVec2(view.max)) {
            const cx = (view.min.x + view.max.x) * 0.5;
            const cy = (view.min.y + view.max.y) * 0.5;
            const span = Math.max(1, Math.min(view.max.x - view.min.x, view.max.y - view.min.y));
            return {
                size,
                minX: cx - span * 0.5,
                minY: cy - span * 0.5,
                span,
            };
        }
        return {
            size,
            minX: -5,
            minY: -5,
            span: 10,
        };
    }

    const width = maxX - minX;
    const height = maxY - minY;
    const baseSpan = Math.max(width, height, 1.0);
    const span = baseSpan * (1 + 2 * marginRatio);
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;

    return {
        size,
        minX: cx - span * 0.5,
        minY: cy - span * 0.5,
        span,
    };
}

/**
 * @brief 等角関係または角印番号に基づいて角記号の表示色を割り当てる。
 * @param env 作図環境。
 * @param angles 描画対象の角記号一覧。
 * @return 角記号と色文字列の対応表。
 */
function buildAngleColorMap(env: Env, angles: Angle[]): Map<Angle, string> {
    const colorMap = new Map<Angle, string>();
    let colorIdx = 0;

    for (const pair of env.relations.supplementaryAngles) {
        for (const group of pair) {
            const items = group.toArray();
            if (items.length >= 2) {
                const color = GROUP_PALETTE[colorIdx % GROUP_PALETTE.length];
                colorIdx++;
                for (const a of items) {
                    if (!colorMap.has(a)) {
                        colorMap.set(a, color);
                    }
                }
            }
        }
    }

    for (const a of angles) {
        if (!colorMap.has(a)) {
            if (a.isRightAngle()) {
                colorMap.set(a, "#0284c7");
            }
            else if (a.angleMark > 0) {
                colorMap.set(a, GROUP_PALETTE[(a.angleMark - 1) % GROUP_PALETTE.length]);
            }
            else {
                colorMap.set(a, "#475569");
            }
        }
    }

    return colorMap;
}

/**
 * @brief 等長関係または長さ印番号に基づいて長さ記号の表示色を割り当てる。
 * @param env 作図環境。
 * @param symbols 描画対象の長さ記号一覧。
 * @return 長さ記号と色文字列の対応表。
 */
function buildLengthColorMap(env: Env, symbols: LengthSymbol[]): Map<LengthSymbol, string> {
    const colorMap = new Map<LengthSymbol, string>();
    let colorIdx = 0;

    for (const group of env.relations.equalLengths) {
        const items = group.toArray();
        if (items.length >= 2) {
            const color = GROUP_PALETTE[colorIdx % GROUP_PALETTE.length];
            colorIdx++;
            for (const sym of items) {
                if (!colorMap.has(sym)) {
                    colorMap.set(sym, color);
                }
            }
        }
    }

    for (const sym of symbols) {
        if (!colorMap.has(sym)) {
            if (sym.lengthKind > 0) {
                colorMap.set(sym, GROUP_PALETTE[(sym.lengthKind - 1) % GROUP_PALETTE.length]);
            }
            else {
                colorMap.set(sym, "#0f766e");
            }
        }
    }

    return colorMap;
}

/**
 * @brief 二つのバッジ矩形が重なっているか判定する。
 * @param a 一方の矩形。
 * @param b 他方の矩形。
 * @return 重なっていればtrue。
 */
function rectsOverlap(a: BadgeRect, b: BadgeRect): boolean {
    const pad = 2;
    return !(
        a.x + a.width + pad <= b.x
        || b.x + b.width + pad <= a.x
        || a.y + a.height + pad <= b.y
        || b.y + b.height + pad <= a.y
    );
}

/**
 * @brief Set-of-Mark用のshapeIdバッジを重なりを避けながら描画する。
 * @param ctx 描画コンテキスト。
 * @param size キャンバスの1辺ピクセル数。
 * @param placed 配置済みバッジの矩形一覧。
 * @param anchorPx 配置基準となるピクセル座標。
 * @param label 表示するID文字列。
 * @param borderColor バッジ枠と文字の色。
 */
function drawBadge(
    ctx: CanvasRenderingContext2D,
    size: number,
    placed: BadgeRect[],
    anchorPx: Vec2,
    label: string,
    borderColor: string
): void {
    if (!isFiniteVec2(anchorPx)) {
        return;
    }

    ctx.save();
    ctx.font = "bold 12px sans-serif";
    const textWidth = ctx.measureText(label).width;
    const width = Math.max(18, Math.ceil(textWidth) + 8);
    const height = 16;

    const offsets: [number, number][] = [
        [0, 0],
        [14, -14],
        [-14, -14],
        [14, 14],
        [-14, 14],
        [0, -22],
        [0, 22],
        [24, 0],
        [-24, 0],
        [24, -22],
        [-24, -22],
        [24, 22],
        [-24, 22],
    ];

    let chosen: BadgeRect | undefined;
    for (const [ox, oy] of offsets) {
        const cx = Math.min(size - width * 0.5 - 3, Math.max(width * 0.5 + 3, anchorPx.x + ox));
        const cy = Math.min(size - height * 0.5 - 3, Math.max(height * 0.5 + 3, anchorPx.y + oy));
        const rect: BadgeRect = {
            x: cx - width * 0.5,
            y: cy - height * 0.5,
            width,
            height,
        };
        const overlaps = placed.some(
            /**
             * @brief 既存バッジとの衝突を確認する。
             * @param p 配置済み矩形。
             * @return 衝突すればtrue。
             */
            p => {
                return rectsOverlap(rect, p);
            }
        );
        if (!overlaps) {
            chosen = rect;
            break;
        }
    }

    if (chosen == undefined) {
        const cx = Math.min(size - width * 0.5 - 3, Math.max(width * 0.5 + 3, anchorPx.x));
        const cy = Math.min(size - height * 0.5 - 3, Math.max(height * 0.5 + 3, anchorPx.y));
        chosen = {
            x: cx - width * 0.5,
            y: cy - height * 0.5,
            width,
            height,
        };
    }

    placed.push(chosen);

    const r = 4;
    ctx.beginPath();
    ctx.roundRect(chosen.x, chosen.y, chosen.width, chosen.height, r);
    ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    ctx.fillStyle = borderColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, chosen.x + chosen.width * 0.5, chosen.y + chosen.height * 0.5 + 0.5);
    ctx.restore();
}

/**
 * @brief 反時計回りの角度差（0以上2π未満）を計算する。
 * @param start 始角（rad）。
 * @param end 終角（rad）。
 * @return 反時計回りの角度差（rad）。
 */
function ccwAngleSpan(start: number, end: number): number {
    const twoPi = 2 * Math.PI;
    const raw = (((end - start) % twoPi) + twoPi) % twoPi;
    return raw;
}

/**
 * @brief 現在の作図状態をAI向けに視認性の高い正方形PNGとして描画し、座標変換用のビューポート情報も併せて返す。
 * @param env 対象の作図環境。
 * @param options サイズ・余白・ラベル表示などの描画設定。
 * @return PNG画像のDataURLと正方形ビューポートの組。
 * @details 既存のCanvasやView状態には一切副作用を与えず、オフスクリーンCanvas上へ高コントラスト・中央拡大・鋭角拡大で描画する。既定ではテキストやIDバッジを含めない。
 */
export function renderAiCanvasWithViewport(env: Env, options?: AiRenderOptions): AiRenderResult {
    const size = options?.size ?? 672;
    const marginRatio = options?.marginRatio ?? 0.15;
    const showLabels = options?.showLabels ?? false;
    const backgroundColor = options?.backgroundColor ?? "#ffffff";
    const highlightSet = new Set<string>(options?.highlightShapeIds ?? []);

    const defaultViewport: SquareViewport = {
        size,
        minX: -5,
        minY: -5,
        span: 10,
    };

    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx == null) {
        return { dataUrl: "", viewport: defaultViewport };
    }

    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, size, size);

    if (env.view == undefined) {
        return { dataUrl: canvas.toDataURL("image/png"), viewport: defaultViewport };
    }

    const shapes = env.view.allRealShapes().filter(
        /**
         * @brief 表示対象かつ疑似数式カード以外の図形のみを抽出する。
         * @param s 判定対象の図形。
         * @return 描画対象ならtrue。
         */
        s => {
            return s.visible && !isPseudoEquation(s);
        }
    );

    const vp = computeSquareViewport(env, shapes, size, marginRatio);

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

    // 1. 多角形の薄い塗りつぶし
    for (const poly of polygons) {
        if (poly.points.length < 3) {
            continue;
        }
        ctx.save();
        ctx.beginPath();
        const p0 = toPixel(vp, poly.points[0].position);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < poly.points.length; i++) {
            const pi = toPixel(vp, poly.points[i].position);
            ctx.lineTo(pi.x, pi.y);
        }
        ctx.closePath();
        const fillCol = poly.areaMark > 0
            ? GROUP_PALETTE[(poly.areaMark - 1) % GROUP_PALETTE.length]
            : "#64748b";
        ctx.globalAlpha = poly.areaMark > 0 ? 0.16 : 0.06;
        ctx.fillStyle = fillCol;
        ctx.fill();
        ctx.restore();
    }

    // 2. 円と円弧
    for (const circle of circles) {
        const r = circle.radius();
        if (!isFiniteVec2(circle.center.position) || !Number.isFinite(r) || r <= 0) {
            continue;
        }
        const cPx = toPixel(vp, circle.center.position);
        const rPx = toPixelScale(vp, r);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cPx.x, cPx.y, rPx, 0, 2 * Math.PI);
        ctx.lineWidth = highlightSet.has(circle.id) ? 3.5 : 2.2;
        ctx.strokeStyle = highlightSet.has(circle.id) ? "#ea580c" : "#1e293b";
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
        const cPx = toPixel(vp, arc.center.position);
        const rPx = toPixelScale(vp, r);
        const [start, end] = Arc__getAngles(arc.center, arc.pointA, arc.pointB);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cPx.x, cPx.y, rPx, -start, -end, true);
        ctx.lineWidth = highlightSet.has(arc.id) ? 3.5 : 2.2;
        ctx.strokeStyle = highlightSet.has(arc.id) ? "#ea580c" : "#1e293b";
        ctx.stroke();
        ctx.restore();
    }

    // 3. 線分・半直線・直線
    const farLen = vp.span * 2.5;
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

        const p1 = toPixel(vp, startPos);
        const p2 = toPixel(vp, endPos);

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineWidth = highlightSet.has(line.id) ? 3.8 : 2.4;
        ctx.strokeStyle = highlightSet.has(line.id) ? "#ea580c" : "#1e293b";
        ctx.lineCap = "round";
        ctx.stroke();
        ctx.restore();
    }

    // 4. 角度記号（鋭角ほど半径を拡大し、半透明の扇形塗り＋色分けで視認性を高める）
    const angleColorMap = buildAngleColorMap(env, angles);
    const baseAngleRadiusPx = size * 0.055;

    for (const angle of angles) {
        if (!isFiniteVec2(angle.intersection.position) || !isFiniteVec2(angle.lineA.e) || !isFiniteVec2(angle.lineB.e)) {
            continue;
        }
        const [start, end] = angle.startEndAngle();
        const delta = ccwAngleSpan(start, end);
        if (!Number.isFinite(delta) || delta <= 1e-4) {
            continue;
        }

        const cPx = toPixel(vp, angle.intersection.position);
        const color = highlightSet.has(angle.id) ? "#ea580c" : (angleColorMap.get(angle) ?? "#475569");

        if (angle.isRightAngle()) {
            const rPx = size * 0.036;
            const vx = new Vec2(Math.cos(start), -Math.sin(start)).mul(rPx);
            const vy = new Vec2(Math.cos(end), -Math.sin(end)).mul(rPx);
            const p1 = cPx.add(vx);
            const p2 = p1.add(vy);
            const p3 = cPx.add(vy);

            ctx.save();
            ctx.beginPath();
            ctx.moveTo(cPx.x, cPx.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.lineTo(p3.x, p3.y);
            ctx.closePath();
            ctx.fillStyle = color;
            ctx.globalAlpha = 0.22;
            ctx.fill();

            ctx.globalAlpha = 1.0;
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.lineTo(p3.x, p3.y);
            ctx.lineWidth = 2.4;
            ctx.strokeStyle = color;
            ctx.stroke();
            ctx.restore();
        }
        else {
            const acuteScale = delta < Math.PI / 3
                ? Math.min(1.9, (Math.PI / 3) / Math.max(delta, 0.25))
                : 1.0;
            const outerPlus = angle.outerAngle ? baseAngleRadiusPx * 0.42 : 0;
            const radiusPx = Math.min(size * 0.13, baseAngleRadiusPx * acuteScale + outerPlus);

            ctx.save();
            ctx.beginPath();
            ctx.moveTo(cPx.x, cPx.y);
            ctx.arc(cPx.x, cPx.y, radiusPx, -start, -end, true);
            ctx.closePath();
            ctx.fillStyle = color;
            ctx.globalAlpha = 0.20;
            ctx.fill();

            ctx.globalAlpha = 1.0;
            ctx.strokeStyle = color;
            ctx.lineWidth = 2.4;

            const markCount = Math.max(1, Math.min(4, angle.angleMark));
            const ringStep = 5.5;
            for (let m = 0; m < markCount; m++) {
                const r = Math.max(8, radiusPx - m * ringStep);
                ctx.beginPath();
                ctx.arc(cPx.x, cPx.y, r, -start, -end, true);
                ctx.stroke();
            }
            ctx.restore();
        }
    }

    // 5. 長さ記号（色分け＋太めのティック）
    const lengthColorMap = buildLengthColorMap(env, lengthSymbols);
    for (const sym of lengthSymbols) {
        if (!isFiniteVec2(sym.pointA.position) || !isFiniteVec2(sym.pointB.position)) {
            continue;
        }
        const pA = toPixel(vp, sym.pointA.position);
        const pB = toPixel(vp, sym.pointB.position);
        const diff = pB.sub(pA);
        const segLen = diff.len();
        if (segLen <= 1e-4) {
            continue;
        }

        const dir = diff.unit();
        const normal = new Vec2(-dir.y, dir.x);
        const mid = pA.add(pB).mul(0.5);
        const color = highlightSet.has(sym.id) ? "#ea580c" : (lengthColorMap.get(sym) ?? "#0f766e");

        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.8;
        ctx.lineCap = "round";

        const tickCount = Math.max(1, Math.min(4, sym.lengthKind > 0 ? sym.lengthKind : 1));
        const tickHalf = 9;
        const tickSpacing = 6;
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

    // 6. 点（白縁取り付きで交点でもくっきり見えるようにする）
    for (const pt of points) {
        if (!isFiniteVec2(pt.position)) {
            continue;
        }
        const pPx = toPixel(vp, pt.position);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pPx.x, pPx.y, highlightSet.has(pt.id) ? 6.5 : 5.0, 0, 2 * Math.PI);
        ctx.fillStyle = highlightSet.has(pt.id) ? "#ea580c" : "#0f172a";
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.restore();
    }

    // 7. Set-of-Mark（shapeIdバッジ）
    if (showLabels) {
        const placed: BadgeRect[] = [];

        for (const pt of points) {
            if (!isFiniteVec2(pt.position)) {
                continue;
            }
            const pPx = toPixel(vp, pt.position);
            drawBadge(ctx, size, placed, pPx.add(new Vec2(12, -12)), pt.id, "#0f172a");
        }

        for (const angle of angles) {
            if (!isFiniteVec2(angle.intersection.position)) {
                continue;
            }
            const [start, end] = angle.startEndAngle();
            const delta = ccwAngleSpan(start, end);
            const midAngle = start + delta * 0.5;
            const cPx = toPixel(vp, angle.intersection.position);
            const dist = Math.min(size * 0.14, baseAngleRadiusPx * 1.45);
            const anchor = cPx.add(new Vec2(Math.cos(midAngle) * dist, -Math.sin(midAngle) * dist));
            const color = angleColorMap.get(angle) ?? "#e11d48";
            drawBadge(ctx, size, placed, anchor, angle.id, color);
        }

        for (const sym of lengthSymbols) {
            if (!isFiniteVec2(sym.pointA.position) || !isFiniteVec2(sym.pointB.position)) {
                continue;
            }
            const pA = toPixel(vp, sym.pointA.position);
            const pB = toPixel(vp, sym.pointB.position);
            const diff = pB.sub(pA);
            const segLen = diff.len();
            if (segLen <= 1e-4) {
                continue;
            }
            const normal = new Vec2(-diff.y / segLen, diff.x / segLen);
            const mid = pA.add(pB).mul(0.5);
            const color = lengthColorMap.get(sym) ?? "#059669";
            drawBadge(ctx, size, placed, mid.add(normal.mul(18)), sym.id, color);
        }

        for (const line of lines) {
            let anchorPos: Vec2 | undefined;
            if (line instanceof LineByPoints) {
                anchorPos = line.pointA.position.add(line.pointB.position).mul(0.5);
            }
            else if (isFiniteVec2(line.pointA.position) && isFiniteVec2(line.e)) {
                anchorPos = line.pointA.position.add(line.e.mul(vp.span * 0.18));
            }
            if (anchorPos != undefined && isFiniteVec2(anchorPos)) {
                drawBadge(ctx, size, placed, toPixel(vp, anchorPos), line.id, "#2563eb");
            }
        }

        for (const circle of circles) {
            const r = circle.radius();
            if (!isFiniteVec2(circle.center.position) || !Number.isFinite(r) || r <= 0) {
                continue;
            }
            const topPos = circle.center.position.add(new Vec2(r * 0.707, r * 0.707));
            drawBadge(ctx, size, placed, toPixel(vp, topPos), circle.id, "#7c3aed");
        }
    }

    return {
        dataUrl: canvas.toDataURL("image/png"),
        viewport: vp,
    };
}

/**
 * @brief 現在の作図状態をAI向けに視認性の高い正方形PNG（DataURL）として描画する。
 * @param env 対象の作図環境。
 * @param options サイズ・余白・ラベル表示などの描画設定。
 * @return PNG画像のDataURL文字列。
 */
export function renderAiCanvasPngBase64(env: Env, options?: AiRenderOptions): string {
    return renderAiCanvasWithViewport(env, options).dataUrl;
}
