/**
 * @file plane/ts/deduction/pseudo_equation_render.ts
 * @brief 疑似数式（局所図カード）の配置計算・当たり判定・Canvas 2D描画を担当する。
 */
import { assert, range, unique, Vec2 } from "@i18n";
import { bgColor, fgColor, getModeColor } from "../core/display_settings";
import type { Angle } from "../entities/dimension_symbol";
import { ANGLE_NUM_MARKS, ANGLE_OUTER_SCALE, defaultLineWidth } from "../core/display_settings";
import { PseudoEquationKind, ShapeMode } from "../core/enums";
import type { Polygon } from "../entities/polygon";
import type { Point } from "../entities/shape";
import type { PseudoEquation } from "./pseudo_equation";

/**
 * @brief 疑似数式カードの描画領域を表すピクセル矩形。
 */
export interface PseudoEquationCardRect {
    /**
     * @brief 左端のピクセルX座標。
     */
    readonly x : number;
    /**
     * @brief 上端のピクセルY座標。
     */
    readonly y : number;
    /**
     * @brief カード幅。単位はpx。
     */
    readonly width : number;
    /**
     * @brief カード高さ。単位はpx。
     */
    readonly height : number;
}

/**
 * @brief カードの左余白。単位はpx。
 */
const CARD_MARGIN_X = 14;
/**
 * @brief カードの上余白。単位はpx。
 */
const CARD_MARGIN_Y = 14;
/**
 * @brief カード同士の縦間隔。単位はpx。
 */
const CARD_GAP_Y = 12;
/**
 * @brief 縮小・多列配置時のカード上下余白。単位はpx。
 */
const COMPACT_MARGIN_Y = 10;
/**
 * @brief 縮小・多列配置時のカード縦間隔。単位はpx。
 */
const COMPACT_GAP_Y = 8;
/**
 * @brief 多列配置時のカード横間隔。単位はpx。
 */
const CARD_GAP_X = 8;
/**
 * @brief カードの幅。単位はpx。
 */
const CARD_WIDTH = 160;
/**
 * @brief カードの高さ。単位はpx。
 */
const CARD_HEIGHT = 112;
/**
 * @brief 縮小配置時の最小カード幅。単位はpx。
 */
const MIN_CARD_WIDTH = 96;
/**
 * @brief 縮小配置時の最小カード高さ。単位はpx。
 */
const MIN_CARD_HEIGHT = 68;
/**
 * @brief カード枠の線幅。単位はpx。
 */
const CARD_BORDER_WIDTH = 5;
/**
 * @brief カード内側の余白。単位はpx。
 */
const CARD_PADDING = 14;
/**
 * @brief 通常時のカード枠色。
 */
const CARD_BORDER_COLOR = "#7a7a7a";

/**
 * @brief キャンバス左側における指定疑似数式カードの描画矩形を計算する。
 * @param card 対象の疑似数式カード。
 * @param isCard 対象が疑似数式カードかどうかを判定する関数。
 * @return カードのピクセル矩形。非表示または未登録時はundefined。
 */
export function getPseudoEquationCardRect(
    card : PseudoEquation,
    isCard : (x : unknown) => boolean
) : PseudoEquationCardRect | undefined {
    const view = card.env.view;
    if(view == undefined){
        return undefined;
    }

    const cards = view.shapes.filter(
        /**
         * @brief 表示対象の疑似数式のみを残す。
         * @param x 判定対象の作図要素。
         * @return 表示対象のPseudoEquationならtrue。
         */
        x => isCard(x) && x.visible);
    const idx = cards.indexOf(card);
    if(idx == -1){
        return undefined;
    }

    const count = cards.length;
    const canvasH = view.canvas.height > 0 ? view.canvas.height : 480;
    const canvasW = view.canvas.width > 0 ? view.canvas.width : 960;

    // 従来サイズで1列に収まる間は既定レイアウトをそのまま使用する。
    const defaultTotalH = CARD_MARGIN_Y * 2 + count * CARD_HEIGHT + Math.max(0, count - 1) * CARD_GAP_Y;
    if(defaultTotalH <= canvasH){
        return {
            x : CARD_MARGIN_X,
            y : CARD_MARGIN_Y + idx * (CARD_HEIGHT + CARD_GAP_Y),
            width : CARD_WIDTH,
            height : CARD_HEIGHT,
        };
    }

    // はみ出す場合はキャンバス内に収まるよう高さを縮小し、必要なら複数列へ折り返す。
    const availH = Math.max(MIN_CARD_HEIGHT, canvasH - COMPACT_MARGIN_Y * 2);
    const maxRows = Math.max(1, Math.floor((availH + COMPACT_GAP_Y) / (MIN_CARD_HEIGHT + COMPACT_GAP_Y)));
    const cols = Math.max(1, Math.ceil(count / maxRows));
    const rows = Math.ceil(count / cols);

    const rawCardH = Math.floor((availH - COMPACT_GAP_Y * Math.max(0, rows - 1)) / rows);
    const cardH = Math.max(36, Math.min(CARD_HEIGHT, rawCardH));
    const aspectW = Math.round(cardH * (CARD_WIDTH / CARD_HEIGHT));
    const maxColW = Math.floor((canvasW * 0.5 - CARD_MARGIN_X - CARD_GAP_X * Math.max(0, cols - 1)) / cols);
    const cardW = Math.max(56, Math.min(CARD_WIDTH, Math.max(MIN_CARD_WIDTH, aspectW), maxColW));

    const col = Math.floor(idx / rows);
    const row = idx % rows;
    return {
        x : CARD_MARGIN_X + col * (cardW + CARD_GAP_X),
        y : COMPACT_MARGIN_Y + row * (cardH + COMPACT_GAP_Y),
        width : cardW,
        height : cardH,
    };
}

/**
 * @brief 指定座標が疑似数式カードの枠内にあるか調べる。
 * @param card 対象の疑似数式カード。
 * @param position 位置を表す二次元座標。
 * @param rect カードの描画矩形。未算出時はundefined。
 * @return 枠内にある場合はtrue、それ以外はfalse。
 */
export function isNearPseudoEquationCard(
    card : PseudoEquation,
    position : Vec2,
    rect : PseudoEquationCardRect | undefined
) : boolean {
    if(rect == undefined){
        return false;
    }

    const pix = card.env.view!.toPixPosition(position);
    return rect.x <= pix.x && pix.x <= rect.x + rect.width
        && rect.y <= pix.y && pix.y <= rect.y + rect.height;
}

/**
 * @brief キャンバス左側に疑似数式カードの枠と局所図を描画する。
 * @param card 描画対象の疑似数式カード。
 * @param rect カードの描画矩形。未算出時はundefined。
 */
export function drawPseudoEquationCard(
    card : PseudoEquation,
    rect : PseudoEquationCardRect | undefined
) : void {
    const view = card.env.view;
    if(rect == undefined || view == undefined){
        return;
    }

    const ctx = view.ctx;
    ctx.save();

    // 背景と枠線を描画する。
    ctx.fillStyle = bgColor;
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

    const borderColor = (card.mode != ShapeMode.none || card.isOver)
        ? (card.mode == ShapeMode.none ? fgColor : getModeColor(card.mode))
        : CARD_BORDER_COLOR;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = card.isOver ? CARD_BORDER_WIDTH + 1 : CARD_BORDER_WIDTH;
    ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);

    // 枠の内側へクリップして局所図を描画する。
    const inset = CARD_BORDER_WIDTH * 0.5;
    ctx.beginPath();
    ctx.rect(rect.x + inset, rect.y + inset, rect.width - inset * 2, rect.height - inset * 2);
    ctx.clip();

    if(card.kind == PseudoEquationKind.angle_sum_pi
        || card.kind == PseudoEquationKind.angle_sum_right
        || card.kind == PseudoEquationKind.angle_sum_2pi
        || card.kind == PseudoEquationKind.angle_sum_equal){
        const allAngles = card.total != undefined ? card.terms.concat([card.total]) : card.terms;
        const vertexCount = unique(allAngles.map(
            /**
             * @brief 角の頂点を取り出す。
             * @param a 対象の角。
             * @return 頂点。
             */
            a => a.intersection)).length;
        if(vertexCount > 1){
            drawMultiVertexAngles(card, ctx, rect);
        }
        else{
            drawSingleVertexAngles(card, ctx, rect);
        }
    }
    else if(card.kind == PseudoEquationKind.length_sum_equal){
        drawLengthSum(card, ctx, rect);
    }
    else if(card.kind == PseudoEquationKind.length_ratio){
        drawLengthRatio(card, ctx, rect);
    }
    else if(card.kind == PseudoEquationKind.area_sum_equal || card.kind == PseudoEquationKind.area_half_equal){
        drawAreaSum(card, ctx, rect);
    }

    ctx.restore();
}

/**
 * @brief 多角形の面積分割和または平行四辺形と半分の三角形をカード内へ描画する。
 * @param card 描画対象の疑似数式カード。
 * @param ctx 描画対象の2Dコンテキスト。
 * @param rect カードのピクセル矩形。
 */
function drawAreaSum(card : PseudoEquation, ctx : CanvasRenderingContext2D, rect : PseudoEquationCardRect) : void {
    if(card.areaTotal == undefined || card.areaTerms.length == 0){
        return;
    }

    const uniqueTerms = unique(card.areaTerms);
    const allPolys = [card.areaTotal, ...uniqueTerms];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for(const poly of allPolys){
        for(const pt of poly.points){
            minX = Math.min(minX, pt.position.x);
            maxX = Math.max(maxX, pt.position.x);
            minY = Math.min(minY, pt.position.y);
            maxY = Math.max(maxY, pt.position.y);
        }
    }

    const spanX = Math.max(maxX - minX, 1e-4);
    const spanY = Math.max(maxY - minY, 1e-4);
    const innerW = rect.width - CARD_PADDING * 2;
    const innerH = rect.height - CARD_PADDING * 2;
    const scale = Math.min(innerW / spanX, innerH / spanY) * 0.86;
    const midX = (minX + maxX) * 0.5;
    const midY = (minY + maxY) * 0.5;
    const cx = rect.x + rect.width * 0.5;
    const cy = rect.y + rect.height * 0.5;

    /**
     * @brief ワールド座標をカード内のピクセル座標へ変換する。
     * @param p ワールド座標。
     * @return カード内のピクセル座標。
     */
    const toCardPix = (p : Vec2) : Vec2 => {
        return new Vec2(cx + (p.x - midX) * scale, cy - (p.y - midY) * scale);
    };

    /**
     * @brief 多角形の輪郭パスをコンテキストへ構築する。
     * @param poly 対象の多角形。
     * @return 各頂点のピクセル座標配列。
     */
    const drawPolyPath = (poly : Polygon) : Vec2[] => {
        const pixList = poly.points.map(
            /**
             * @brief 頂点をカード内のピクセル座標へ変換する。
             * @param pt 頂点。
             * @return ピクセル座標。
             */
            pt => toCardPix(pt.position));
        ctx.beginPath();
        for(let i = 0; i < pixList.length; i++){
            if(i == 0){
                ctx.moveTo(pixList[i].x, pixList[i].y);
            }
            else{
                ctx.lineTo(pixList[i].x, pixList[i].y);
            }
        }
        ctx.closePath();
        return pixList;
    };

    /**
     * @brief 多角形内部へ等積マークに応じたハッチングを描画する。
     * @param poly 対象の多角形。
     * @param color 描画色。
     * @param mark 等積マーク番号。
     */
    const drawCardHatch = (poly : Polygon, color : string, mark : number) : void => {
        ctx.save();
        const pixList = drawPolyPath(poly);
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = color;
        ctx.fill();
        ctx.clip();

        let pMinX = Infinity;
        let pMaxX = -Infinity;
        let pMinY = Infinity;
        let pMaxY = -Infinity;
        for(const p of pixList){
            pMinX = Math.min(pMinX, p.x);
            pMaxX = Math.max(pMaxX, p.x);
            pMinY = Math.min(pMinY, p.y);
            pMaxY = Math.max(pMaxY, p.y);
        }
        const span = Math.max(pMaxX - pMinX, pMaxY - pMinY) + 12;
        const step = 8;
        ctx.globalAlpha = 0.6;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.2;

        const pattern = (mark - 1) % 4;
        /**
         * @brief 指定方向の平行斜線または水平線を描画する。
         * @param slope 傾き種別（1, -1, 0）。
         */
        const drawSlope = (slope : number) : void => {
            ctx.beginPath();
            for(let d = -span; d <= span * 2; d += step){
                if(slope == 1){
                    ctx.moveTo(pMinX + d, pMinY);
                    ctx.lineTo(pMinX + d - span, pMinY + span);
                }
                else if(slope == -1){
                    ctx.moveTo(pMinX + d, pMinY);
                    ctx.lineTo(pMinX + d + span, pMinY + span);
                }
                else{
                    ctx.moveTo(pMinX, pMinY + d);
                    ctx.lineTo(pMaxX, pMinY + d);
                }
            }
            ctx.stroke();
        };

        if(pattern == 0){
            drawSlope(1);
        }
        else if(pattern == 1){
            drawSlope(-1);
        }
        else if(pattern == 2){
            drawSlope(1);
            drawSlope(-1);
        }
        else{
            drawSlope(0);
        }
        ctx.restore();
    };

    // 全体多角形の輪郭とハッチングを描画する。
    const totalColor = card.areaTotal.mode == ShapeMode.none ? card.areaTotal.color : card.areaTotal.modeColor();
    if(card.areaTotal.areaMark > 0){
        drawCardHatch(card.areaTotal, totalColor, card.areaTotal.areaMark);
    }
    drawPolyPath(card.areaTotal);
    ctx.strokeStyle = totalColor;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 部分多角形を描画する。
    for(const [idx, poly] of uniqueTerms.entries()){
        const color = poly.mode == ShapeMode.none ? poly.color : poly.modeColor();
        if(poly.areaMark > 0){
            drawCardHatch(poly, color, poly.areaMark);
        }
        else{
            ctx.save();
            drawPolyPath(poly);
            ctx.globalAlpha = idx % 2 == 0 ? 0.16 : 0.28;
            ctx.fillStyle = fgColor;
            ctx.fill();
            ctx.restore();
        }

        drawPolyPath(poly);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.stroke();
    }
}

/**
 * @brief 線分の分割和をカード内へ描画する。
 * @param card 描画対象の疑似数式カード。
 * @param ctx 描画対象の2Dコンテキスト。
 * @param rect カードのピクセル矩形。
 */
function drawLengthSum(card : PseudoEquation, ctx : CanvasRenderingContext2D, rect : PseudoEquationCardRect) : void {
    if(card.lengthTotal == undefined || card.lengthTerms.length == 0){
        return;
    }

    const pStart = card.lengthTotal.pointA.position;
    const pEnd = card.lengthTotal.pointB.position;
    const vec = pEnd.sub(pStart);
    const totalLen = vec.len();
    if(totalLen <= 1e-8){
        return;
    }

    const innerW = rect.width - CARD_PADDING * 2;
    const innerH = rect.height - CARD_PADDING * 2;
    const dir = vec.unit();
    // カード内に収まる最大長さを計算する。
    const maxLenX = Math.abs(dir.x) > 1e-6 ? (innerW * 0.84) / Math.abs(dir.x) : Infinity;
    const maxLenY = Math.abs(dir.y) > 1e-6 ? (innerH * 0.68) / Math.abs(dir.y) : Infinity;
    const drawLen = Math.min(maxLenX, maxLenY, Math.min(innerW, innerH) * 0.9);
    const scale = drawLen / totalLen;

    const midWorld = pStart.add(pEnd).mul(0.5);
    const cx = rect.x + rect.width * 0.5;
    const cy = rect.y + rect.height * 0.5;

    /**
     * @brief ワールド座標をカード内のピクセル座標へ変換する。
     * @param p ワールド座標。
     * @return カード内のピクセル座標。
     */
    const toCardPix = (p : Vec2) : Vec2 => {
        return new Vec2(cx + (p.x - midWorld.x) * scale, cy - (p.y - midWorld.y) * scale);
    };

    // キャンバス座標系での単位方向ベクトルと法線ベクトル。
    const ePix = new Vec2(dir.x, -dir.y);
    const nPix = new Vec2(-ePix.y, ePix.x);

    // 全体線分を少しずらした位置にブラケット風の線分＋ティックマークとして描画する。
    const totalOffset = nPix.mul(14);
    const startPix = toCardPix(pStart);
    const endPix = toCardPix(pEnd);
    const totalColor = card.lengthTotal.mode == ShapeMode.none ? card.lengthTotal.color : card.lengthTotal.modeColor();

    ctx.strokeStyle = totalColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(startPix.x, startPix.y);
    ctx.lineTo(startPix.x + totalOffset.x, startPix.y + totalOffset.y);
    ctx.lineTo(endPix.x + totalOffset.x, endPix.y + totalOffset.y);
    ctx.lineTo(endPix.x, endPix.y);
    ctx.stroke();

    drawLengthTicksInCard(
        ctx,
        startPix.add(endPix).mul(0.5).add(totalOffset),
        ePix,
        nPix,
        card.lengthTotal.lengthKind,
        totalColor
    );

    // 主線分と各部分線分を描画する。
    ctx.strokeStyle = fgColor;
    ctx.lineWidth = Math.max(2, defaultLineWidth - 1);
    ctx.beginPath();
    ctx.moveTo(startPix.x, startPix.y);
    ctx.lineTo(endPix.x, endPix.y);
    ctx.stroke();

    const pointsToDraw : Point[] = [card.lengthTotal.pointA, card.lengthTotal.pointB];
    for(const sym of card.lengthTerms){
        const aPix = toCardPix(sym.pointA.position);
        const bPix = toCardPix(sym.pointB.position);
        const symColor = sym.mode == ShapeMode.none ? sym.color : sym.modeColor();

        ctx.strokeStyle = symColor;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(aPix.x, aPix.y);
        ctx.lineTo(bPix.x, bPix.y);
        ctx.stroke();

        drawLengthTicksInCard(
            ctx,
            aPix.add(bPix).mul(0.5),
            ePix,
            nPix,
            sym.lengthKind,
            symColor
        );

        if(!pointsToDraw.includes(sym.pointA)){
            pointsToDraw.push(sym.pointA);
        }
        if(!pointsToDraw.includes(sym.pointB)){
            pointsToDraw.push(sym.pointB);
        }
    }

    // 端点と分割点を小さな円で描画する。
    ctx.fillStyle = fgColor;
    for(const pt of pointsToDraw){
        const pix = toCardPix(pt.position);
        ctx.beginPath();
        ctx.arc(pix.x, pix.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
    }
}

/**
 * @brief カード内の線分中点へ長さ記号のティックマークを描画する。
 * @param ctx 描画対象の2Dコンテキスト。
 * @param center ティックマークの中心ピクセル座標。
 * @param ePix 線分の単位方向ベクトル（ピクセル座標系）。
 * @param nPix 線分の法線単位ベクトル（ピクセル座標系）。
 * @param lengthKind 長さ記号のマーク種別。
 * @param color 描画色。
 */
function drawLengthTicksInCard(
    ctx : CanvasRenderingContext2D,
    center : Vec2,
    ePix : Vec2,
    nPix : Vec2,
    lengthKind : number,
    color : string
) : void {
    const tickCount = Math.max(1, lengthKind);
    const tickHalf = 5;
    const shifts = (tickCount % 2 == 1)
        ? [0, 1, -1, 2, -2, 3, -3]
        : [0.5, -0.5, 1.5, -1.5, 2.5, -2.5];

    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    for(const idx of range(Math.min(tickCount, shifts.length))){
        const pos = center.add(ePix.mul(shifts[idx] * 4));
        const p1 = pos.add(nPix.mul(-tickHalf));
        const p2 = pos.add(nPix.mul(tickHalf));
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
    }
}

/**
 * @brief 単一頂点に集まる角の和をカード内へ描画する。
 * @param card 描画対象の疑似数式カード。
 * @param ctx 描画対象の2Dコンテキスト。
 * @param rect カードのピクセル矩形。
 */
function drawSingleVertexAngles(card : PseudoEquation, ctx : CanvasRenderingContext2D, rect : PseudoEquationCardRect) : void {
    const allAngles = card.total != undefined ? card.terms.concat([card.total]) : card.terms;
    if(allAngles.length == 0){
        return;
    }

    const cx = rect.x + rect.width * 0.5;
    const cy = rect.y + rect.height * 0.5;
    const rayLen = Math.min(rect.width, rect.height) * 0.44;
    const baseRadius = Math.min(rect.width, rect.height) * 0.14;

    // 関係する半直線を重複なく描画する。
    const drawnRays : Vec2[] = [];
    /**
     * @brief 重複しない半直線方向を一覧へ追加する。
     * @param dir 追加する単位方向ベクトル。
     */
    const addRay = (dir : Vec2) : void => {
        const exists = drawnRays.some(
            /**
             * @brief 既に同じ向きの半直線が登録済みか調べる。
             * @param r 登録済みの単位方向ベクトル。
             * @return ほぼ同じ向きならtrue。
             */
            r => r.dot(dir) > 0.999);
        if(!exists){
            drawnRays.push(dir);
        }
    };

    for(const angle of allAngles){
        addRay(angle.lineA.e.mul(angle.directionA));
        addRay(angle.lineB.e.mul(angle.directionB));
    }

    ctx.strokeStyle = fgColor;
    ctx.lineWidth = Math.max(2, defaultLineWidth - 1);
    for(const dir of drawnRays){
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + dir.x * rayLen, cy - dir.y * rayLen);
        ctx.stroke();
    }

    // 各角の弧または直角印を描画する。
    for(const angle of allAngles){
        const isOuter = (card.total != undefined && angle == card.total) || angle.outerAngle;
        drawAngleMarkInCard(ctx, cx, cy, baseRadius, angle, isOuter);
    }

    // 頂点を小さな円で描画する。
    ctx.fillStyle = fgColor;
    ctx.beginPath();
    ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
    ctx.fill();
}

/**
 * @brief 異なる頂点に分散する角の和（三角形・四角形の内角和など）を実図形の頂点配置ミニチュアとして描画する。
 * @param card 描画対象の疑似数式カード。
 * @param ctx 描画対象の2Dコンテキスト。
 * @param rect カードのピクセル矩形。
 */
function drawMultiVertexAngles(card : PseudoEquation, ctx : CanvasRenderingContext2D, rect : PseudoEquationCardRect) : void {
    const allAngles = card.total != undefined ? card.terms.concat([card.total]) : card.terms;
    if(allAngles.length == 0){
        return;
    }

    const vertices = unique(allAngles.map(
        /**
         * @brief 角の頂点を取り出す。
         * @param a 対象の角。
         * @return 頂点。
         */
        a => a.intersection));
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for(const pt of vertices){
        minX = Math.min(minX, pt.position.x);
        maxX = Math.max(maxX, pt.position.x);
        minY = Math.min(minY, pt.position.y);
        maxY = Math.max(maxY, pt.position.y);
    }

    const spanX = Math.max(maxX - minX, 1e-4);
    const spanY = Math.max(maxY - minY, 1e-4);
    const innerW = rect.width - CARD_PADDING * 2;
    const innerH = rect.height - CARD_PADDING * 2;
    const scale = Math.min(innerW / spanX, innerH / spanY) * 0.78;
    const midX = (minX + maxX) * 0.5;
    const midY = (minY + maxY) * 0.5;
    const cx = rect.x + rect.width * 0.5;
    const cy = rect.y + rect.height * 0.5;

    /**
     * @brief ワールド座標をカード内のピクセル座標へ変換する。
     * @param p ワールド座標。
     * @return カード内のピクセル座標。
     */
    const toCardPix = (p : Vec2) : Vec2 => {
        return new Vec2(cx + (p.x - midX) * scale, cy - (p.y - midY) * scale);
    };

    const rayLen = Math.min(rect.width, rect.height) * 0.22;
    const baseRadius = Math.max(5, Math.min(rect.width, rect.height) * 0.11);

    // 各角の辺を、他頂点と結ばれる共有辺は頂点間線分で、それ以外は短い半直線で描画する。
    ctx.strokeStyle = fgColor;
    ctx.lineWidth = Math.max(1.6, defaultLineWidth - 1.5);
    const drawnSegments = new Set<string>();

    for(const angle of allAngles){
        const v = angle.intersection;
        const vPix = toCardPix(v.position);
        const rays : [typeof angle.lineA, Vec2][] = [
            [angle.lineA, angle.lineA.e.mul(angle.directionA)],
            [angle.lineB, angle.lineB.e.mul(angle.directionB)],
        ];
        for(const [line, dir] of rays){
            // 同じ直線上の正方向にある他の関与頂点を探し、見つかれば辺として結ぶ。
            let targetPt : Point | undefined;
            let bestDist = Infinity;
            for(const other of vertices){
                if(other == v || !line.includesPoint(other)){
                    continue;
                }
                const delta = other.position.sub(v.position);
                const proj = delta.dot(dir);
                if(proj > 1e-4 && proj < bestDist){
                    bestDist = proj;
                    targetPt = other;
                }
            }
            if(targetPt != undefined){
                const key = v.id < targetPt.id ? `${v.id}:${targetPt.id}` : `${targetPt.id}:${v.id}`;
                if(!drawnSegments.has(key)){
                    drawnSegments.add(key);
                    const tPix = toCardPix(targetPt.position);
                    ctx.beginPath();
                    ctx.moveTo(vPix.x, vPix.y);
                    ctx.lineTo(tPix.x, tPix.y);
                    ctx.stroke();
                }
            }
            else{
                ctx.beginPath();
                ctx.moveTo(vPix.x, vPix.y);
                ctx.lineTo(vPix.x + dir.x * rayLen, vPix.y - dir.y * rayLen);
                ctx.stroke();
            }
        }
    }

    // 各頂点に角弧または直角印を描画する。
    for(const angle of allAngles){
        const vPix = toCardPix(angle.intersection.position);
        const isOuter = (card.total != undefined && angle == card.total) || angle.outerAngle;
        drawAngleMarkInCard(ctx, vPix.x, vPix.y, baseRadius, angle, isOuter);
    }

    // 頂点を小さな円で描画する。
    ctx.fillStyle = fgColor;
    for(const pt of vertices){
        const vPix = toCardPix(pt.position);
        ctx.beginPath();
        ctx.arc(vPix.x, vPix.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
    }
}

/**
 * @brief 4線分の比例関係（a : b = c : d）をカード内へ描画する。
 * @param card 描画対象の疑似数式カード。
 * @param ctx 描画対象の2Dコンテキスト。
 * @param rect カードのピクセル矩形。
 */
function drawLengthRatio(card : PseudoEquation, ctx : CanvasRenderingContext2D, rect : PseudoEquationCardRect) : void {
    const leftSyms = unique([...card.ratioLeftNum, ...card.ratioLeftDen]);
    const rightSyms = unique([...card.ratioRightNum, ...card.ratioRightDen]);
    const allSyms = unique([...leftSyms, ...rightSyms]);
    if(allSyms.length == 0){
        return;
    }

    const points = unique(allSyms.flatMap(
        /**
         * @brief 長さ記号の両端点を取り出す。
         * @param s 対象の長さ記号。
         * @return 両端点の配列。
         */
        s => [s.pointA, s.pointB]));
    if(points.length < 2){
        return;
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for(const p of points){
        minX = Math.min(minX, p.position.x);
        maxX = Math.max(maxX, p.position.x);
        minY = Math.min(minY, p.position.y);
        maxY = Math.max(maxY, p.position.y);
    }

    const spanX = Math.max(maxX - minX, 1e-4);
    const spanY = Math.max(maxY - minY, 1e-4);
    const innerW = rect.width - CARD_PADDING * 2;
    const innerH = rect.height - CARD_PADDING * 2;
    const scale = Math.min(innerW / spanX, innerH / spanY) * 0.84;
    const midX = (minX + maxX) * 0.5;
    const midY = (minY + maxY) * 0.5;
    const cx = rect.x + rect.width * 0.5;
    const cy = rect.y + rect.height * 0.5;

    /**
     * @brief ワールド座標をカード内のピクセル座標へ変換する。
     * @param p ワールド座標。
     * @return カード内のピクセル座標。
     */
    const toCardPix = (p : Vec2) : Vec2 => {
        return new Vec2(cx + (p.x - midX) * scale, cy - (p.y - midY) * scale);
    };

    // 左辺を実線、右辺を破線で描いて対応を視覚的に区別する。
    const groups = [leftSyms, rightSyms];
    for(const [groupIdx, group] of groups.entries()){
        for(const sym of group){
            const aPix = toCardPix(sym.pointA.position);
            const bPix = toCardPix(sym.pointB.position);
            const vec = bPix.sub(aPix);
            const len = vec.len();
            if(len <= 1e-6){
                continue;
            }
            const ePix = vec.mul(1 / len);
            const nPix = new Vec2(-ePix.y, ePix.x);
            const color = sym.mode == ShapeMode.none ? sym.color : sym.modeColor();

            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = groupIdx == 0 ? 2.5 : 2;
            if(groupIdx == 1){
                ctx.setLineDash([5, 3]);
            }
            ctx.beginPath();
            ctx.moveTo(aPix.x, aPix.y);
            ctx.lineTo(bPix.x, bPix.y);
            ctx.stroke();
            ctx.restore();

            drawLengthTicksInCard(ctx, aPix.add(bPix).mul(0.5), ePix, nPix, sym.lengthKind, color);
        }
    }

    // 各端点を小さな円で描画する。
    ctx.fillStyle = fgColor;
    for(const p of points){
        const pix = toCardPix(p.position);
        ctx.beginPath();
        ctx.arc(pix.x, pix.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
    }
}

/**
 * @brief カード内の指定頂点位置へ角記号の弧または直角印を描画する。
 * @param ctx 描画対象の2Dコンテキスト。
 * @param cx 頂点のピクセルX座標。
 * @param cy 頂点のピクセルY座標。
 * @param baseRadius 基準となる弧の半径。単位はpx。
 * @param angle 描画対象の角。
 * @param isOuter 外側の角として半径を広げる場合はtrue。
 */
function drawAngleMarkInCard(
    ctx : CanvasRenderingContext2D,
    cx : number,
    cy : number,
    baseRadius : number,
    angle : Angle,
    isOuter : boolean
) : void {
    assert(angle.angleMark < ANGLE_NUM_MARKS);
    const [start, end] = angle.startEndAngle();
    const radiusPlus = isOuter ? ANGLE_OUTER_SCALE * baseRadius * 0.45 : 0;

    ctx.strokeStyle = angle.mode == ShapeMode.none ? angle.color : angle.modeColor();
    ctx.lineWidth = 2;

    if(angle.isRightAngle()){
        const r = baseRadius;
        const vx = new Vec2(r, 0).rot(start);
        const vy = new Vec2(r, 0).rot(end);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + vx.x, cy - vx.y);
        ctx.lineTo(cx + vx.x + vy.x, cy - (vx.y + vy.y));
        ctx.lineTo(cx + vy.x, cy - vy.y);
        ctx.closePath();
        ctx.stroke();
    }
    else{
        const scales = [1, 0.65, 1.35, 1.85, 2.35, 2.85];
        const markCount = Math.max(1, angle.angleMark);
        for(const i of range(markCount)){
            assert(i < scales.length);
            const radius = baseRadius * scales[i] + radiusPlus;
            ctx.beginPath();
            ctx.arc(cx, cy, radius, -start, -end, true);
            ctx.stroke();
        }
    }
}
