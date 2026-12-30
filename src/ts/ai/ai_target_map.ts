/**
 * @file plane/ts/ai/ai_target_map.ts
 * @brief 距離場ベース（点＝ガウス円、線分/半直線＝カプセル、円＝円環、角記号＝弧近傍、ボタン＝矩形）の損失計算用ターゲットマップ生成と入力ヒント描画を提供する。
 */

/**
 * @brief ボタン・アイコン領域を正答とするクリックターゲットを表す。
 */
export interface AiButtonTarget {
    /**
     * @brief ターゲット種別。
     */
    readonly kind: "button";
    /**
     * @brief 矩形の左端ピクセルX座標。
     */
    readonly x: number;
    /**
     * @brief 矩形の上端ピクセルY座標。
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
 * @brief 点（既存点または点作成位置）を正答とするクリックターゲットを表す。
 */
export interface AiPointTarget {
    /**
     * @brief ターゲット種別。
     */
    readonly kind: "point";
    /**
     * @brief 中心ピクセルX座標。
     */
    readonly x: number;
    /**
     * @brief 中心ピクセルY座標。
     */
    readonly y: number;
    /**
     * @brief 基準ヒント半径（px）。既定は16。
     */
    readonly radiusPx?: number;
}

/**
 * @brief 線分を正答とするクリックターゲットを表す。
 */
export interface AiSegmentTarget {
    /**
     * @brief ターゲット種別。
     */
    readonly kind: "segment";
    /**
     * @brief 始点ピクセルX座標。
     */
    readonly x1: number;
    /**
     * @brief 始点ピクセルY座標。
     */
    readonly y1: number;
    /**
     * @brief 終点ピクセルX座標。
     */
    readonly x2: number;
    /**
     * @brief 終点ピクセルY座標。
     */
    readonly y2: number;
    /**
     * @brief カプセルの基準半幅（px）。既定は12。
     */
    readonly halfWidthPx?: number;
}

/**
 * @brief 半直線を正答とするクリックターゲット（角度作成時など）を表す。
 */
export interface AiRayTarget {
    /**
     * @brief ターゲット種別。
     */
    readonly kind: "ray";
    /**
     * @brief 始点ピクセルX座標。
     */
    readonly ox: number;
    /**
     * @brief 始点ピクセルY座標。
     */
    readonly oy: number;
    /**
     * @brief 単位方向ベクトルX成分（画面ピクセル系）。
     */
    readonly dx: number;
    /**
     * @brief 単位方向ベクトルY成分（画面ピクセル系）。
     */
    readonly dy: number;
    /**
     * @brief ヒントおよび距離場計算に用いる半直線の有効長さ（px）。既定は120。
     */
    readonly lengthPx?: number;
    /**
     * @brief カプセルの基準半幅（px）。既定は12。
     */
    readonly halfWidthPx?: number;
}

/**
 * @brief 直線を正答とするクリックターゲットを表す。
 */
export interface AiLineTarget {
    /**
     * @brief ターゲット種別。
     */
    readonly kind: "line";
    /**
     * @brief 直線上の基準点ピクセルX座標。
     */
    readonly ox: number;
    /**
     * @brief 直線上の基準点ピクセルY座標。
     */
    readonly oy: number;
    /**
     * @brief 単位方向ベクトルX成分（画面ピクセル系）。
     */
    readonly dx: number;
    /**
     * @brief 単位方向ベクトルY成分（画面ピクセル系）。
     */
    readonly dy: number;
    /**
     * @brief カプセルの基準半幅（px）。既定は12。
     */
    readonly halfWidthPx?: number;
}

/**
 * @brief 円を正答とするクリックターゲットを表す。
 */
export interface AiCircleTarget {
    /**
     * @brief ターゲット種別。
     */
    readonly kind: "circle";
    /**
     * @brief 円中心ピクセルX座標。
     */
    readonly cx: number;
    /**
     * @brief 円中心ピクセルY座標。
     */
    readonly cy: number;
    /**
     * @brief 円半径（px）。
     */
    readonly radiusPx: number;
    /**
     * @brief 円環帯の基準半幅（px）。既定は12。
     */
    readonly bandHalfWidthPx?: number;
}

/**
 * @brief 既存の角記号（弧）を正答とするクリックターゲットを表す。
 */
export interface AiAngleArcTarget {
    /**
     * @brief ターゲット種別。
     */
    readonly kind: "angle_arc";
    /**
     * @brief 角の頂点ピクセルX座標。
     */
    readonly cx: number;
    /**
     * @brief 角の頂点ピクセルY座標。
     */
    readonly cy: number;
    /**
     * @brief 角記号の弧半径（px）。
     */
    readonly radiusPx: number;
    /**
     * @brief 開始角（数学座標系、rad）。
     */
    readonly startAngle: number;
    /**
     * @brief 終了角（数学座標系、rad）。
     */
    readonly endAngle: number;
    /**
     * @brief 弧近傍の基準半幅（px）。既定は12。
     */
    readonly bandHalfWidthPx?: number;
}

/**
 * @brief AIがクリックすべき正答領域の定義を表す。
 */
export type AiClickTarget =
    | AiButtonTarget
    | AiPointTarget
    | AiSegmentTarget
    | AiRayTarget
    | AiLineTarget
    | AiCircleTarget
    | AiAngleArcTarget;

/**
 * @brief 入力画像へ重畳するヒントのカリキュラム描画設定を表す。
 */
export interface AiHintOptions {
    /**
     * @brief ヒントを描画するかどうか。
     */
    readonly enabled: boolean;
    /**
     * @brief ヒント領域のサイズ倍率（学習進行に伴い1.0から拡大）。既定は1.0。
     */
    readonly sizeScale?: number;
    /**
     * @brief ヒントの一様不透明度（0〜1。学習進行に伴い減衰して0で消失）。既定は0.45。
     */
    readonly alpha?: number;
    /**
     * @brief ヒントの描画色。既定は#facc15（専用黄色）。
     */
    readonly color?: string;
}

/**
 * @brief ターゲットマップ計算時のオプションを表す。
 */
export interface AiTargetMapOptions {
    /**
     * @brief 画面の1辺ピクセル数。既定は512。
     */
    readonly frameSize?: number;
    /**
     * @brief 出力ヒートマップの1辺グリッド数。既定は128。
     */
    readonly gridSize?: number;
    /**
     * @brief 距離場ガウス減衰の標準偏差（画面ピクセル単位）。既定は10。
     */
    readonly sigmaPx?: number;
    /**
     * @brief 可視化用のグレースケールPNG DataURLを生成するかどうか。既定はfalse。
     */
    readonly includePng?: boolean;
}

/**
 * @brief 距離場ベースの損失計算用ターゲットマップの結果を表す。
 */
export interface AiTargetMapResult {
    /**
     * @brief グリッドの1辺サイズ。
     */
    readonly gridSize: number;
    /**
     * @brief 総和1に正規化された2次元確率分布（行優先、長さ gridSize * gridSize）。
     */
    readonly values: number[];
    /**
     * @brief 正規化前の最大強度（0〜1）。
     */
    readonly rawMax: number;
    /**
     * @brief ピーク位置の正規化X座標（0〜1）。
     */
    readonly peakX: number;
    /**
     * @brief ピーク位置の正規化Y座標（0〜1）。
     */
    readonly peakY: number;
    /**
     * @brief 可視化グレースケールPNGのDataURL。未生成時は空文字。
     */
    readonly pngDataUrl: string;
}

/**
 * @brief 角度を[0, 2π)へ正規化する。
 * @param angle 対象角（rad）。
 * @return [0, 2π)の角度（rad）。
 */
function normalizeAngle(angle: number): number {
    const twoPi = 2 * Math.PI;
    return ((angle % twoPi) + twoPi) % twoPi;
}

/**
 * @brief 反時計回りの角度差（0以上2π未満）を返す。
 * @param start 始角（rad）。
 * @param end 終角（rad）。
 * @return 反時計回りの角度幅（rad）。
 */
function ccwSpan(start: number, end: number): number {
    return normalizeAngle(end - start);
}

/**
 * @brief 点(px, py)から線分(x1, y1)-(x2, y2)までの最短ユークリッド距離を返す。
 * @param px 点のX座標。
 * @param py 点のY座標。
 * @param x1 線分始点X。
 * @param y1 線分始点Y。
 * @param x2 線分終点X。
 * @param y2 線分終点Y。
 * @return 最短距離（px）。
 */
function pointToSegmentDistance(
    px: number,
    py: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number
): number {
    const vx = x2 - x1;
    const vy = y2 - y1;
    const len2 = vx * vx + vy * vy;
    if (len2 <= 1e-12) {
        return Math.hypot(px - x1, py - y1);
    }
    let t = ((px - x1) * vx + (py - y1) * vy) / len2;
    if (t < 0) {
        t = 0;
    }
    else if (t > 1) {
        t = 1;
    }
    const projX = x1 + t * vx;
    const projY = y1 + t * vy;
    return Math.hypot(px - projX, py - projY);
}

/**
 * @brief 点(px, py)から指定クリックターゲットまでの距離場値（px、領域内は0）を計算する。
 * @param target クリックターゲット定義。
 * @param px 評価点の画面ピクセルX座標。
 * @param py 評価点の画面ピクセルY座標。
 * @return ターゲットまでの最短距離（px）。
 */
export function computeTargetDistance(target: AiClickTarget, px: number, py: number): number {
    switch (target.kind) {
        case "button": {
            const dx = Math.max(target.x - px, 0, px - (target.x + target.width));
            const dy = Math.max(target.y - py, 0, py - (target.y + target.height));
            return Math.hypot(dx, dy);
        }
        case "point": {
            return Math.hypot(px - target.x, py - target.y);
        }
        case "segment": {
            return pointToSegmentDistance(px, py, target.x1, target.y1, target.x2, target.y2);
        }
        case "ray": {
            const dLen = Math.hypot(target.dx, target.dy);
            if (dLen <= 1e-12) {
                return Math.hypot(px - target.ox, py - target.oy);
            }
            const ux = target.dx / dLen;
            const uy = target.dy / dLen;
            const maxLen = target.lengthPx ?? 120;
            return pointToSegmentDistance(
                px,
                py,
                target.ox,
                target.oy,
                target.ox + ux * maxLen,
                target.oy + uy * maxLen
            );
        }
        case "line": {
            const dLen = Math.hypot(target.dx, target.dy);
            if (dLen <= 1e-12) {
                return Math.hypot(px - target.ox, py - target.oy);
            }
            const ux = target.dx / dLen;
            const uy = target.dy / dLen;
            // 外積の大きさ＝直線への垂線距離。
            return Math.abs((px - target.ox) * uy - (py - target.oy) * ux);
        }
        case "circle": {
            const r = Math.hypot(px - target.cx, py - target.cy);
            return Math.abs(r - target.radiusPx);
        }
        case "angle_arc": {
            const dx = px - target.cx;
            const dy = -(py - target.cy);
            const r = Math.hypot(dx, dy);
            const theta = normalizeAngle(Math.atan2(dy, dx));
            const start = normalizeAngle(target.startAngle);
            const span = ccwSpan(target.startAngle, target.endAngle);
            const rel = normalizeAngle(theta - start);
            if (rel <= span) {
                return Math.abs(r - target.radiusPx);
            }
            const sX = target.cx + Math.cos(target.startAngle) * target.radiusPx;
            const sY = target.cy - Math.sin(target.startAngle) * target.radiusPx;
            const eX = target.cx + Math.cos(target.endAngle) * target.radiusPx;
            const eY = target.cy - Math.sin(target.endAngle) * target.radiusPx;
            return Math.min(Math.hypot(px - sX, py - sY), Math.hypot(px - eX, py - eY));
        }
        default: {
            return Infinity;
        }
    }
}

/**
 * @brief 複数の正答クリックターゲットから距離場ベースの厳密な損失計算用ターゲットマップを生成する。
 * @param targets 許容される正答ターゲットの配列。
 * @param options 画面サイズ・グリッド解像度・ガウス標準偏差などの設定。
 * @return 正規化済み確率マップとピーク情報。
 */
export function computeAiTargetHeatmap(
    targets: AiClickTarget[],
    options?: AiTargetMapOptions
): AiTargetMapResult {
    const frameSize = options?.frameSize ?? 512;
    const gridSize = options?.gridSize ?? 128;
    const sigmaPx = options?.sigmaPx ?? 10;
    const includePng = options?.includePng ?? false;

    const totalCells = gridSize * gridSize;
    const raw = new Float32Array(totalCells);
    if (targets.length === 0) {
        return {
            gridSize,
            values: new Array<number>(totalCells).fill(0),
            rawMax: 0,
            peakX: 0.5,
            peakY: 0.5,
            pngDataUrl: "",
        };
    }

    const invTwoSigma2 = 1.0 / (2.0 * sigmaPx * sigmaPx);
    const cellStep = frameSize / gridSize;
    let sum = 0;
    let rawMax = 0;
    let peakGx = 0;
    let peakGy = 0;

    for (let gy = 0; gy < gridSize; gy++) {
        const py = (gy + 0.5) * cellStep;
        const rowOffset = gy * gridSize;
        for (let gx = 0; gx < gridSize; gx++) {
            const px = (gx + 0.5) * cellStep;
            let best = 0;
            for (const target of targets) {
                const dist = computeTargetDistance(target, px, py);
                const val = Math.exp(-(dist * dist) * invTwoSigma2);
                if (val > best) {
                    best = val;
                }
            }
            raw[rowOffset + gx] = best;
            sum += best;
            if (best > rawMax) {
                rawMax = best;
                peakGx = gx;
                peakGy = gy;
            }
        }
    }

    const values = new Array<number>(totalCells);
    if (sum > 0) {
        for (let i = 0; i < totalCells; i++) {
            values[i] = raw[i] / sum;
        }
    }
    else {
        values.fill(0);
    }

    let pngDataUrl = "";
    if (includePng && typeof document !== "undefined") {
        const canvas = document.createElement("canvas");
        canvas.width = gridSize;
        canvas.height = gridSize;
        const ctx = canvas.getContext("2d");
        if (ctx != null && typeof ctx.createImageData === "function" && typeof ctx.putImageData === "function") {
            const imgData = ctx.createImageData(gridSize, gridSize);
            const scale = rawMax > 0 ? 255 / rawMax : 0;
            for (let i = 0; i < totalCells; i++) {
                const v = Math.max(0, Math.min(255, Math.round(raw[i] * scale)));
                const base = i * 4;
                imgData.data[base] = v;
                imgData.data[base + 1] = v;
                imgData.data[base + 2] = v;
                imgData.data[base + 3] = 255;
            }
            ctx.putImageData(imgData, 0, 0);
            pngDataUrl = canvas.toDataURL("image/png");
        }
    }

    return {
        gridSize,
        values,
        rawMax,
        peakX: (peakGx + 0.5) / gridSize,
        peakY: (peakGy + 0.5) / gridSize,
        pngDataUrl,
    };
}

/**
 * @brief 入力画像キャンバスへ一様色の半透明ヒント領域を重畳描画する。
 * @param ctx 描画先コンテキスト。
 * @param targets 正答クリックターゲットの配列。
 * @param options カリキュラム設定（サイズ倍率・不透明度・描画色）。
 * @details ピーク色検出によるショートカット学習を防ぐため、領域内はグラデーションを付けず一様色で描画する。
 */
export function drawAiHints(
    ctx: CanvasRenderingContext2D,
    targets: AiClickTarget[],
    options?: AiHintOptions
): void {
    if (options === undefined || !options.enabled || targets.length === 0) {
        return;
    }
    const alpha = options.alpha ?? 0.45;
    if (alpha <= 0) {
        return;
    }
    const sizeScale = Math.max(0.25, options.sizeScale ?? 1.0);
    const color = options.color ?? "#facc15";

    ctx.save();
    ctx.globalAlpha = Math.min(1.0, Math.max(0.0, alpha));
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (const target of targets) {
        switch (target.kind) {
            case "button": {
                const cx = target.x + target.width * 0.5;
                const cy = target.y + target.height * 0.5;
                const baseRadius = Math.hypot(target.width * 0.5, target.height * 0.5) + 4;
                ctx.beginPath();
                ctx.arc(cx, cy, baseRadius * sizeScale, 0, 2 * Math.PI);
                ctx.fill();
                break;
            }
            case "point": {
                const r = (target.radiusPx ?? 16) * sizeScale;
                ctx.beginPath();
                ctx.arc(target.x, target.y, r, 0, 2 * Math.PI);
                ctx.fill();
                break;
            }
            case "segment": {
                const width = (target.halfWidthPx ?? 12) * 2 * sizeScale;
                ctx.beginPath();
                ctx.moveTo(target.x1, target.y1);
                ctx.lineTo(target.x2, target.y2);
                ctx.lineWidth = width;
                ctx.stroke();
                break;
            }
            case "ray": {
                const dLen = Math.hypot(target.dx, target.dy);
                if (dLen > 1e-12) {
                    const ux = target.dx / dLen;
                    const uy = target.dy / dLen;
                    const maxLen = target.lengthPx ?? 120;
                    const width = (target.halfWidthPx ?? 12) * 2 * sizeScale;
                    ctx.beginPath();
                    ctx.moveTo(target.ox, target.oy);
                    ctx.lineTo(target.ox + ux * maxLen, target.oy + uy * maxLen);
                    ctx.lineWidth = width;
                    ctx.stroke();
                }
                break;
            }
            case "line": {
                const dLen = Math.hypot(target.dx, target.dy);
                if (dLen > 1e-12) {
                    const ux = target.dx / dLen;
                    const uy = target.dy / dLen;
                    const span = 600;
                    const width = (target.halfWidthPx ?? 12) * 2 * sizeScale;
                    ctx.beginPath();
                    ctx.moveTo(target.ox - ux * span, target.oy - uy * span);
                    ctx.lineTo(target.ox + ux * span, target.oy + uy * span);
                    ctx.lineWidth = width;
                    ctx.stroke();
                }
                break;
            }
            case "circle": {
                const halfBand = (target.bandHalfWidthPx ?? 12) * sizeScale;
                const outerR = target.radiusPx + halfBand;
                const innerR = Math.max(0, target.radiusPx - halfBand);
                ctx.beginPath();
                ctx.arc(target.cx, target.cy, outerR, 0, 2 * Math.PI, false);
                if (innerR > 0) {
                    ctx.arc(target.cx, target.cy, innerR, 0, 2 * Math.PI, true);
                }
                ctx.fill("evenodd");
                break;
            }
            case "angle_arc": {
                const bandWidth = (target.bandHalfWidthPx ?? 12) * 2 * sizeScale;
                ctx.beginPath();
                ctx.arc(
                    target.cx,
                    target.cy,
                    target.radiusPx,
                    -target.startAngle,
                    -target.endAngle,
                    true
                );
                ctx.lineWidth = bandWidth;
                ctx.stroke();
                break;
            }
            default: {
                break;
            }
        }
    }

    ctx.restore();
}
