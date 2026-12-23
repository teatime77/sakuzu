/**
 * @file plane/ts/deduction/pseudo_equation.ts
 * @brief 数式を使わずに幾何関係を局所図カード（疑似数式）として表示・推論する。
 */
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { areSetsEqual, assert, msg, MyError, permutation, range, TT, unique, Vec2, lastItem } from "@i18n";
import { bgColor, fgColor } from "@layout";
import { Angle, isAngle, isLengthSymbol, LengthSymbol } from "../dimension_symbol";
import { Angle__numMarks, Angle__outerAngleScale, defaultLineWidth } from "../display_settings";
import { PseudoEquationKind, ShapeMode } from "../enums";
import type { MathEntity } from "../json";
import type { AngleSumRelation, AreaSumRelation, LengthSumRelation } from "../relations";
import { addAngleSum, addAreaSum, addLengthSum, findAnglesInPolygon, getCommonPointOfLines, isEqualAngle, isEqualArea, isEqualLength } from "../relations";
import type { Point, Shape } from "../shape";
import { isPoint, Polygon } from "../shape";
import { Statement } from "../statement";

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
 * @brief カードの幅。単位はpx。
 */
const CARD_WIDTH = 160;
/**
 * @brief カードの高さ。単位はpx。
 */
const CARD_HEIGHT = 112;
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
 * @brief キャンバス左側に局所図として表示する疑似数式を表す。
 */
export class PseudoEquation extends Statement {
    /**
     * @brief 疑似数式の種類。
     */
    kind : PseudoEquationKind;
    /**
     * @brief 和の左辺を構成する角の配列。
     */
    terms : Angle[];
    /**
     * @brief 和の右辺となる全体の角。平角または長さの和の場合はundefined。
     */
    total : Angle | undefined;
    /**
     * @brief 長さの和の左辺を構成する長さ記号の配列。
     */
    lengthTerms : LengthSymbol[];
    /**
     * @brief 長さの和の右辺となる全体の長さ記号。
     */
    lengthTotal : LengthSymbol | undefined;
    /**
     * @brief 面積の和の左辺を構成する多角形の配列。
     */
    areaTerms : Polygon[];
    /**
     * @brief 面積の和の右辺となる全体の多角形。
     */
    areaTotal : Polygon | undefined;

    /**
     * @brief 疑似数式を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 疑似数式の種別・構成要素・補助図形。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 疑似数式の種類。
         */
        kind : PseudoEquationKind,
        /**
         * @brief 角の和の左辺を構成する角の配列。
         */
        terms? : Angle[],
        /**
         * @brief 角の和の右辺となる全体の角。
         */
        total? : Angle,
        /**
         * @brief 長さの和の左辺を構成する長さ記号の配列。
         */
        lengthTerms? : LengthSymbol[],
        /**
         * @brief 長さの和の右辺となる全体の長さ記号。
         */
        lengthTotal? : LengthSymbol,
        /**
         * @brief 面積の和の左辺を構成する多角形の配列。
         */
        areaTerms? : Polygon[],
        /**
         * @brief 面積の和の右辺となる全体の多角形。
         */
        areaTotal? : Polygon,
        /**
         * @brief 補助対象となる図形配列。
         */
        auxiliaryShapes? : MathEntity[],
        /**
         * @brief 選択対象となる図形配列。
         */
        shapes : MathEntity[] }){
        super(env, {
            reason : obj.kind,
            shapes : obj.shapes,
            auxiliaryShapes : obj.auxiliaryShapes,
        });
        this.kind = obj.kind;
        this.terms = obj.terms ?? [];
        this.total = obj.total;
        this.lengthTerms = obj.lengthTerms ?? [];
        this.lengthTotal = obj.lengthTotal;
        this.areaTerms = obj.areaTerms ?? [];
        this.areaTotal = obj.areaTotal;
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading() : Reading {
        return this.textReading(TT(""));
    }

    /**
     * @brief この疑似数式に対応する角の和の関係を取得する。
     * @return 角の和の関係データ。
     */
    toAngleSumRelation() : AngleSumRelation {
        if(this.kind == PseudoEquationKind.angle_sum_pi || this.kind == PseudoEquationKind.triangle_angle_sum_pi){
            return {
                kind : "pi",
                terms : this.terms.slice(),
            };
        }
        else{
            return {
                kind : "equal",
                terms : this.terms.slice(),
                total : this.total,
            };
        }
    }

    /**
     * @brief この疑似数式に対応する長さの和の関係を取得する。
     * @return 長さの和の関係データ。長さの和でない場合はundefined。
     */
    toLengthSumRelation() : LengthSumRelation | undefined {
        if(this.kind != PseudoEquationKind.length_sum_equal || this.lengthTotal == undefined){
            return undefined;
        }
        return {
            terms : this.lengthTerms.slice(),
            total : this.lengthTotal,
        };
    }

    /**
     * @brief この疑似数式に対応する面積の和の関係を取得する。
     * @return 面積の和の関係データ。面積の和でない場合はundefined。
     */
    toAreaSumRelation() : AreaSumRelation | undefined {
        if((this.kind != PseudoEquationKind.area_sum_equal && this.kind != PseudoEquationKind.area_half_equal)
            || this.areaTotal == undefined){
            return undefined;
        }
        return {
            terms : this.areaTerms.slice(),
            total : this.areaTotal,
        };
    }

    /**
     * @brief この疑似数式の幾何関係を所属Envへ登録する。
     */
    setRelations() : void {
        super.setRelations();

        if(this.kind == PseudoEquationKind.length_sum_equal){
            const rel = this.toLengthSumRelation();
            if(rel != undefined){
                addLengthSum(this.env, rel);
            }
        }
        else if(this.kind == PseudoEquationKind.area_sum_equal || this.kind == PseudoEquationKind.area_half_equal){
            const rel = this.toAreaSumRelation();
            if(rel != undefined){
                addAreaSum(this.env, rel);
            }
        }
        else{
            addAngleSum(this.env, this.toAngleSumRelation());
        }
    }

    /**
     * @brief キャンバス左側におけるこのカードの描画矩形を計算する。
     * @return カードのピクセル矩形。非表示または未登録時はundefined。
     */
    getCardRect() : PseudoEquationCardRect | undefined {
        const view = this.env.view;
        if(view == undefined){
            return undefined;
        }

        const cards = view.shapes.filter(
            /**
             * @brief 表示対象の疑似数式のみを残す。
             * @param x 判定対象の作図要素。
             * @return 表示対象のPseudoEquationならtrue。
             */
            x => x instanceof PseudoEquation && x.visible) as PseudoEquation[];
        const idx = cards.indexOf(this);
        if(idx == -1){
            return undefined;
        }

        return {
            x : CARD_MARGIN_X,
            y : CARD_MARGIN_Y + idx * (CARD_HEIGHT + CARD_GAP_Y),
            width : CARD_WIDTH,
            height : CARD_HEIGHT,
        };
    }

    /**
     * @brief 指定座標がこの疑似数式カードの枠内にあるか調べる。
     * @param position 位置を表す二次元座標。
     * @return 枠内にある場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        const rect = this.getCardRect();
        if(rect == undefined){
            return false;
        }

        const pix = this.env.view!.toPixPosition(position);
        return rect.x <= pix.x && pix.x <= rect.x + rect.width
            && rect.y <= pix.y && pix.y <= rect.y + rect.height;
    }

    /**
     * @brief キャンバス左側に灰色の枠と局所図を描画する。
     */
    draw() : void {
        const rect = this.getCardRect();
        const view = this.env.view;
        if(rect == undefined || view == undefined){
            return;
        }

        const ctx = view.ctx;
        ctx.save();

        // 背景と枠線を描画する。
        ctx.fillStyle = bgColor;
        ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

        const borderColor = (this.mode != ShapeMode.none || this.isOver)
            ? this.modeColor()
            : CARD_BORDER_COLOR;
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = this.isOver ? CARD_BORDER_WIDTH + 1 : CARD_BORDER_WIDTH;
        ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);

        // 枠の内側へクリップして局所図を描画する。
        const inset = CARD_BORDER_WIDTH * 0.5;
        ctx.beginPath();
        ctx.rect(rect.x + inset, rect.y + inset, rect.width - inset * 2, rect.height - inset * 2);
        ctx.clip();

        if(this.kind == PseudoEquationKind.angle_sum_pi || this.kind == PseudoEquationKind.angle_sum_equal){
            this.drawSingleVertexAngles(ctx, rect);
        }
        else if(this.kind == PseudoEquationKind.length_sum_equal){
            this.drawLengthSum(ctx, rect);
        }
        else if(this.kind == PseudoEquationKind.area_sum_equal || this.kind == PseudoEquationKind.area_half_equal){
            this.drawAreaSum(ctx, rect);
        }
        else{
            this.drawPolygonAngles(ctx, rect);
        }

        ctx.restore();
    }

    /**
     * @brief 多角形の面積分割和または平行四辺形と半分の三角形をカード内へ描画する。
     * @param ctx 描画対象の2Dコンテキスト。
     * @param rect カードのピクセル矩形。
     */
    private drawAreaSum(ctx : CanvasRenderingContext2D, rect : PseudoEquationCardRect) : void {
        if(this.areaTotal == undefined || this.areaTerms.length == 0){
            return;
        }

        const uniqueTerms = unique(this.areaTerms);
        const allPolys = [this.areaTotal, ...uniqueTerms];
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

        const toCardPix = (p : Vec2) : Vec2 => {
            return new Vec2(cx + (p.x - midX) * scale, cy - (p.y - midY) * scale);
        };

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
        const totalColor = this.areaTotal.mode == ShapeMode.none ? this.areaTotal.color : this.areaTotal.modeColor();
        if(this.areaTotal.areaMark > 0){
            drawCardHatch(this.areaTotal, totalColor, this.areaTotal.areaMark);
        }
        drawPolyPath(this.areaTotal);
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
     * @param ctx 描画対象の2Dコンテキスト。
     * @param rect カードのピクセル矩形。
     */
    private drawLengthSum(ctx : CanvasRenderingContext2D, rect : PseudoEquationCardRect) : void {
        if(this.lengthTotal == undefined || this.lengthTerms.length == 0){
            return;
        }

        const pStart = this.lengthTotal.pointA.position;
        const pEnd = this.lengthTotal.pointB.position;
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
        const totalColor = this.lengthTotal.mode == ShapeMode.none ? this.lengthTotal.color : this.lengthTotal.modeColor();

        ctx.strokeStyle = totalColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(startPix.x, startPix.y);
        ctx.lineTo(startPix.x + totalOffset.x, startPix.y + totalOffset.y);
        ctx.lineTo(endPix.x + totalOffset.x, endPix.y + totalOffset.y);
        ctx.lineTo(endPix.x, endPix.y);
        ctx.stroke();

        this.drawLengthTicksInCard(
            ctx,
            startPix.add(endPix).mul(0.5).add(totalOffset),
            ePix,
            nPix,
            this.lengthTotal.lengthKind,
            totalColor
        );

        // 主線分と各部分線分を描画する。
        ctx.strokeStyle = fgColor;
        ctx.lineWidth = Math.max(2, defaultLineWidth - 1);
        ctx.beginPath();
        ctx.moveTo(startPix.x, startPix.y);
        ctx.lineTo(endPix.x, endPix.y);
        ctx.stroke();

        const pointsToDraw : Point[] = [this.lengthTotal.pointA, this.lengthTotal.pointB];
        for(const sym of this.lengthTerms){
            const aPix = toCardPix(sym.pointA.position);
            const bPix = toCardPix(sym.pointB.position);
            const symColor = sym.mode == ShapeMode.none ? sym.color : sym.modeColor();

            ctx.strokeStyle = symColor;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(aPix.x, aPix.y);
            ctx.lineTo(bPix.x, bPix.y);
            ctx.stroke();

            this.drawLengthTicksInCard(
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
    private drawLengthTicksInCard(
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
     * @param ctx 描画対象の2Dコンテキスト。
     * @param rect カードのピクセル矩形。
     */
    private drawSingleVertexAngles(ctx : CanvasRenderingContext2D, rect : PseudoEquationCardRect) : void {
        const allAngles = this.total != undefined ? this.terms.concat([this.total]) : this.terms;
        if(allAngles.length == 0){
            return;
        }

        const cx = rect.x + rect.width * 0.5;
        const cy = rect.y + rect.height * 0.5;
        const rayLen = Math.min(rect.width, rect.height) * 0.44;
        const baseRadius = Math.min(rect.width, rect.height) * 0.14;

        // 関係する半直線を重複なく描画する。
        const drawnRays : Vec2[] = [];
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
            const isOuter = (this.total != undefined && angle == this.total) || angle.outerAngle;
            this.drawAngleMarkInCard(ctx, cx, cy, baseRadius, angle, isOuter);
        }

        // 頂点を小さな円で描画する。
        ctx.fillStyle = fgColor;
        ctx.beginPath();
        ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
        ctx.fill();
    }

    /**
     * @brief 三角形の内角和や外角など複数頂点にまたがる角をカード内へ描画する。
     * @param ctx 描画対象の2Dコンテキスト。
     * @param rect カードのピクセル矩形。
     */
    private drawPolygonAngles(ctx : CanvasRenderingContext2D, rect : PseudoEquationCardRect) : void {
        const allAngles = this.total != undefined ? this.terms.concat([this.total]) : this.terms;
        const vertices = unique(allAngles.map(
            /**
             * @brief 角の頂点を取り出す。
             * @param a 対象の角。
             * @return 頂点の座標オブジェクト。
             */
            a => a.intersection));
        if(vertices.length == 0){
            return;
        }

        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for(const v of vertices){
            minX = Math.min(minX, v.position.x);
            maxX = Math.max(maxX, v.position.x);
            minY = Math.min(minY, v.position.y);
            maxY = Math.max(maxY, v.position.y);
        }

        const spanX = Math.max(maxX - minX, 1e-4);
        const spanY = Math.max(maxY - minY, 1e-4);
        const innerW = rect.width - CARD_PADDING * 2;
        const innerH = rect.height - CARD_PADDING * 2;
        const scale = Math.min(innerW / spanX, innerH / spanY) * 0.8;
        const midX = (minX + maxX) * 0.5;
        const midY = (minY + maxY) * 0.5;
        const cx = rect.x + rect.width * 0.5;
        const cy = rect.y + rect.height * 0.5;

        const toCardPix = (p : Vec2) : Vec2 => {
            return new Vec2(cx + (p.x - midX) * scale, cy - (p.y - midY) * scale);
        };

        // 頂点間を結ぶ辺を描画する。
        ctx.strokeStyle = fgColor;
        ctx.lineWidth = Math.max(2, defaultLineWidth - 1);
        if(vertices.length >= 2){
            ctx.beginPath();
            for(let i = 0; i < vertices.length; i++){
                const pix = toCardPix(vertices[i].position);
                if(i == 0){
                    ctx.moveTo(pix.x, pix.y);
                }
                else{
                    ctx.lineTo(pix.x, pix.y);
                }
            }
            ctx.closePath();
            ctx.stroke();
        }

        // 外角の延長線を描画する。
        const extLen = Math.min(innerW, innerH) * 0.3;
        for(const angle of allAngles){
            const vp = toCardPix(angle.intersection.position);
            for(const dir of [angle.lineA.e.mul(angle.directionA), angle.lineB.e.mul(angle.directionB)]){
                ctx.beginPath();
                ctx.moveTo(vp.x, vp.y);
                ctx.lineTo(vp.x + dir.x * extLen, vp.y - dir.y * extLen);
                ctx.stroke();
            }
        }

        // 各角の弧または直角印を描画する。
        const baseRadius = Math.min(rect.width, rect.height) * 0.11;
        for(const angle of allAngles){
            const vp = toCardPix(angle.intersection.position);
            this.drawAngleMarkInCard(ctx, vp.x, vp.y, baseRadius, angle, angle.outerAngle);
        }

        // 各頂点を描画する。
        ctx.fillStyle = fgColor;
        for(const v of vertices){
            const vp = toCardPix(v.position);
            ctx.beginPath();
            ctx.arc(vp.x, vp.y, 2.5, 0, Math.PI * 2);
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
    private drawAngleMarkInCard(
        ctx : CanvasRenderingContext2D,
        cx : number,
        cy : number,
        baseRadius : number,
        angle : Angle,
        isOuter : boolean
    ) : void {
        assert(angle.angleMark < Angle__numMarks);
        const [start, end] = angle.startEndAngle();
        const radiusPlus = isOuter ? Angle__outerAngleScale * baseRadius * 0.45 : 0;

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
}

console.log(`Loaded: pseudo-equation`);

/**
 * @brief 対象が疑似数式かどうか調べる。
 * @param obj 判定対象の値。
 * @return PseudoEquationであればtrue、それ以外はfalse。
 */
export function isPseudoEquation(obj : any) : obj is PseudoEquation {
    return obj instanceof PseudoEquation;
}

/**
 * @brief 向きを保って連結し両端が一直線になる角列から平角の疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angles_arg 選択された角の配列。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeAngleSumPiPseudoEquation(env: Env, angles_arg : Angle[]) : PseudoEquation | undefined {
    if(angles_arg.length < 2){
        return undefined;
    }

    const intersections = unique(angles_arg.map(
        /**
         * @brief 角の頂点を取り出す。
         * @param x 対象の角。
         * @return 頂点。
         */
        x => x.intersection));
    if(intersections.length != 1){
        msg(TT("The vertices of the angles do not match."));
        return undefined;
    }

    for(const angles of permutation(angles_arg)){
        if(range(angles.length - 1).every(
            /**
             * @brief 隣接する角同士が同じ半直線で連結するか調べる。
             * @param i 対象の添字。
             * @return 連結する場合はtrue。
             */
            i => angles[i].commonLineBA(angles[i + 1]))){
            const first_angle = angles[0];
            const last_angle = lastItem(angles);
            if(first_angle.lineA == last_angle.lineB && first_angle.directionA == -last_angle.directionB){
                return new PseudoEquation(env, {
                    kind : PseudoEquationKind.angle_sum_pi,
                    terms : angles,
                    shapes : angles,
                    auxiliaryShapes : angles,
                });
            }
        }
    }

    return undefined;
}

/**
 * @brief 全体の角と連結する部分角列から角の分割和の疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angles_arg 選択された角の配列。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeAngleSumEqualPseudoEquation(env: Env, angles_arg : Angle[]) : PseudoEquation | undefined {
    if(angles_arg.length < 3){
        return undefined;
    }

    const intersections = unique(angles_arg.map(
        /**
         * @brief 角の頂点を取り出す。
         * @param x 対象の角。
         * @return 頂点。
         */
        x => x.intersection));
    if(intersections.length != 1){
        msg(TT("The vertices of the angles do not match."));
        return undefined;
    }

    for(const angles of permutation(angles_arg)){
        const outer_angle = angles[0];
        const inner_angles = angles.slice(1);
        if(outer_angle.commonLineAA(inner_angles[0]) && outer_angle.commonLineBB(lastItem(inner_angles))){
            if(range(inner_angles.length - 1).every(
                /**
                 * @brief 隣接する部分角同士が連結するか調べる。
                 * @param i 対象の添字。
                 * @return 連結する場合はtrue。
                 */
                i => inner_angles[i].commonLineBA(inner_angles[i + 1]))){
                return new PseudoEquation(env, {
                    kind : PseudoEquationKind.angle_sum_equal,
                    terms : inner_angles,
                    total : outer_angle,
                    shapes : angles,
                    auxiliaryShapes : angles,
                });
            }
        }
    }

    return undefined;
}

/**
 * @brief 外角と対する二内角の線構成を照合して疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param angles 選択された3つの角。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeExteriorAnglePseudoEquation(env: Env, angles : Angle[]) : PseudoEquation | undefined {
    if(angles.length != 3){
        return undefined;
    }

    for(const [angle1, angle2, angle3] of permutation(angles)){
        if(angle1.lineA == angle2.lineB && angle1.directionA == -angle2.directionB){
            const intersection = getCommonPointOfLines(env, angle1.lineB, angle2.lineA);
            if(angle3.intersection == intersection){
                if(areSetsEqual([angle1.lineB, angle2.lineA], [angle3.lineA, angle3.lineB])){
                    return new PseudoEquation(env, {
                        kind : PseudoEquationKind.exterior_angle,
                        terms : [angle1, angle2],
                        total : angle3,
                        shapes : angles,
                        auxiliaryShapes : angles,
                    });
                }
            }
        }
    }

    return undefined;
}

/**
 * @brief 三角形の3頂点から内角和が平角の疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param points 三角形の3頂点。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeTriangleAngleSumPseudoEquation(env: Env, points : Point[]) : PseudoEquation | undefined {
    if(points.length != 3){
        return undefined;
    }

    const angles = findAnglesInPolygon(env, points);
    if(angles.length != 3){
        return undefined;
    }

    return new PseudoEquation(env, {
        kind : PseudoEquationKind.triangle_angle_sum_pi,
        terms : angles,
        shapes : angles,
        auxiliaryShapes : angles,
    });
}

/**
 * @brief 同一直線上に連結する部分線分列と全体線分から長さの和の疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param symbols_arg 選択された長さ記号の配列。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeLengthSumEqualPseudoEquation(env: Env, symbols_arg : LengthSymbol[]) : PseudoEquation | undefined {
    if(symbols_arg.length < 3){
        return undefined;
    }

    for(const total of symbols_arg){
        const others = symbols_arg.filter(
            /**
             * @brief 全体線分以外の部分線分候補を残す。
             * @param s 判定対象の長さ記号。
             * @return 全体線分でなければtrue。
             */
            s => s != total);

        const pStart = total.pointA;
        const pEnd = total.pointB;
        const totalVec = pEnd.position.sub(pStart.position);
        const totalLen = totalVec.len();
        if(totalLen <= 1e-8){
            continue;
        }
        const dir = totalVec.unit();

        // すべての部分線分が全体線分と同一の直線上（同方向・非重複）で連結できるか調べる。
        const remaining = others.slice();
        const orderedTerms : LengthSymbol[] = [];
        let current = pStart;
        let valid = true;

        while(remaining.length > 0){
            const nextIdx = remaining.findIndex(
                /**
                 * @brief 現在の端点から全体線分と同方向へ伸びる部分線分を探す。
                 * @param s 候補の長さ記号。
                 * @return 連結可能であればtrue。
                 */
                s => {
                    let otherEnd : Point | undefined;
                    if(s.pointA == current){
                        otherEnd = s.pointB;
                    }
                    else if(s.pointB == current){
                        otherEnd = s.pointA;
                    }
                    else{
                        return false;
                    }
                    const segVec = otherEnd.position.sub(current.position);
                    const segLen = segVec.len();
                    if(segLen <= 1e-8){
                        return false;
                    }
                    return segVec.unit().dot(dir) > 0.999;
                });

            if(nextIdx == -1){
                valid = false;
                break;
            }

            const chosen = remaining.splice(nextIdx, 1)[0];
            orderedTerms.push(chosen);
            current = chosen.pointA == current ? chosen.pointB : chosen.pointA;
        }

        if(valid && current == pEnd){
            return new PseudoEquation(env, {
                kind : PseudoEquationKind.length_sum_equal,
                lengthTerms : orderedTerms,
                lengthTotal : total,
                shapes : symbols_arg,
                auxiliaryShapes : symbols_arg,
            });
        }
    }

    return undefined;
}

/**
 * @brief 多角形の分割和（S1 + S2 + ... = S）から面積の疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param polygons_arg 選択された多角形の配列。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeAreaSumEqualPseudoEquation(env: Env, polygons_arg : Polygon[]) : PseudoEquation | undefined {
    if(polygons_arg.length < 3){
        return undefined;
    }

    // 面積最大の多角形を全体候補とする。
    const sorted = polygons_arg.slice().sort(
        /**
         * @brief 面積降順に並べる。
         * @param a 比較対象A。
         * @param b 比較対象B。
         * @return 面積差。
         */
        (a, b) => b.area() - a.area());
    const total = sorted[0];
    const terms = sorted.slice(1);
    const totalArea = total.area();
    if(totalArea <= 1e-8){
        return undefined;
    }

    let sumArea = 0;
    for(const term of terms){
        if(!total.containsPoint(term.centroid())){
            return undefined;
        }
        sumArea += term.area();
    }

    if(Math.abs(sumArea - totalArea) / totalArea > 1e-2){
        return undefined;
    }

    return new PseudoEquation(env, {
        kind : PseudoEquationKind.area_sum_equal,
        areaTerms : terms,
        areaTotal : total,
        shapes : polygons_arg,
        auxiliaryShapes : polygons_arg,
    });
}

/**
 * @brief 平行四辺形と面積がその半分となる三角形（T + T = P）から面積の疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param polygons_arg 選択された2つの多角形（三角形1つと四角形1つ）。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makeAreaHalfEqualPseudoEquation(env: Env, polygons_arg : Polygon[]) : PseudoEquation | undefined {
    if(polygons_arg.length != 2){
        return undefined;
    }

    const tri = polygons_arg.find(
        /**
         * @brief 三角形を探す。
         * @param p 対象の多角形。
         * @return 3頂点ならtrue。
         */
        p => p.points.length == 3);
    const quad = polygons_arg.find(
        /**
         * @brief 四角形を探す。
         * @param p 対象の多角形。
         * @return 4頂点ならtrue。
         */
        p => p.points.length == 4);
    if(tri == undefined || quad == undefined){
        return undefined;
    }

    // 四角形が平行四辺形（対辺ベクトルが平行かつ等長）であることを確認する。
    const q = quad.points;
    const v01 = q[1].position.sub(q[0].position);
    const v32 = q[2].position.sub(q[3].position);
    if(v01.len() <= 1e-8 || v01.sub(v32).len() / v01.len() > 1e-2){
        return undefined;
    }

    const quadArea = quad.area();
    const triArea = tri.area();
    if(quadArea <= 1e-8 || Math.abs(triArea * 2 - quadArea) / quadArea > 1e-2){
        return undefined;
    }

    // 三角形が平行四辺形の1辺（2頂点）を共有していることを確認する。
    const shared = tri.points.filter(
        /**
         * @brief 平行四辺形の頂点に含まれるか調べる。
         * @param pt 判定対象の点。
         * @return 含まれればtrue。
         */
        pt => quad.points.includes(pt));
    if(shared.length < 2){
        return undefined;
    }

    return new PseudoEquation(env, {
        kind : PseudoEquationKind.area_half_equal,
        areaTerms : [tri, tri],
        areaTotal : quad,
        shapes : polygons_arg,
        auxiliaryShapes : polygons_arg,
    });
}

/**
 * @brief 種別と選択図形から疑似数式を生成する。
 * @param env 状態と表示を所有する作図環境。
 * @param kind 疑似数式の種類。
 * @param shapes 選択された作図要素。
 * @return 成立時は疑似数式、不成立時はundefined。
 */
export function makePseudoEquation(env: Env, kind : PseudoEquationKind, shapes : Shape[]) : PseudoEquation | undefined {
    switch(kind){
    case PseudoEquationKind.angle_sum_pi:
        if(!shapes.every(
            /**
             * @brief すべて角かどうか調べる。
             * @param x 判定対象の図形。
             * @return 角であればtrue。
             */
            x => isAngle(x))){
            return undefined;
        }
        return makeAngleSumPiPseudoEquation(env, shapes as Angle[]);

    case PseudoEquationKind.angle_sum_equal:
        if(!shapes.every(
            /**
             * @brief すべて角かどうか調べる。
             * @param x 判定対象の図形。
             * @return 角であればtrue。
             */
            x => isAngle(x))){
            return undefined;
        }
        return makeAngleSumEqualPseudoEquation(env, shapes as Angle[]);

    case PseudoEquationKind.length_sum_equal:
        if(!shapes.every(
            /**
             * @brief すべて長さ記号かどうか調べる。
             * @param x 判定対象の図形。
             * @return 長さ記号であればtrue。
             */
            x => isLengthSymbol(x))){
            return undefined;
        }
        return makeLengthSumEqualPseudoEquation(env, shapes as LengthSymbol[]);

    case PseudoEquationKind.area_sum_equal:
        if(!shapes.every(
            /**
             * @brief すべて多角形かどうか調べる。
             * @param x 判定対象の図形。
             * @return 多角形であればtrue。
             */
            x => x instanceof Polygon)){
            return undefined;
        }
        return makeAreaSumEqualPseudoEquation(env, shapes as Polygon[]);

    case PseudoEquationKind.area_half_equal:
        if(!shapes.every(
            /**
             * @brief すべて多角形かどうか調べる。
             * @param x 判定対象の図形。
             * @return 多角形であればtrue。
             */
            x => x instanceof Polygon)){
            return undefined;
        }
        return makeAreaHalfEqualPseudoEquation(env, shapes as Polygon[]);

    case PseudoEquationKind.exterior_angle:
        if(!shapes.every(
            /**
             * @brief すべて角かどうか調べる。
             * @param x 判定対象の図形。
             * @return 角であればtrue。
             */
            x => isAngle(x))){
            return undefined;
        }
        return makeExteriorAnglePseudoEquation(env, shapes as Angle[]);

    case PseudoEquationKind.triangle_angle_sum_pi:
        if(!shapes.every(
            /**
             * @brief すべて点かどうか調べる。
             * @param x 判定対象の図形。
             * @return 点であればtrue。
             */
            x => isPoint(x))){
            return undefined;
        }
        return makeTriangleAngleSumPseudoEquation(env, shapes as Point[]);

    default:
        throw new MyError();
    }
}

/**
 * @brief 二つのリストから同値な組を1対1で消去し、残った組を返す。
 * @param listA 一方のリスト。
 * @param listB 他方のリスト。
 * @param isEqual 二要素が既知の関係で等しいか判定する関数。
 * @param stopAtSinglePair 残り1対1になった時点で消去を止める場合はtrue。
 * @return 消去後に残った二つのリストの組。
 */
function cancelEqualItems<T>(
    listA : T[],
    listB : T[],
    isEqual : (a : T, b : T) => boolean,
    stopAtSinglePair : boolean
) : [T[], T[]] {
    const remA = listA.slice();
    const remB = listB.slice();

    // まず同一オブジェクト同士を優先して消去する。
    for(let i = remA.length - 1; i >= 0; i--){
        if(stopAtSinglePair && remA.length == 1 && remB.length == 1){
            break;
        }
        const matchIdx = remB.indexOf(remA[i]);
        if(matchIdx != -1){
            remA.splice(i, 1);
            remB.splice(matchIdx, 1);
        }
    }

    // 次に既知の同値関係にある組を消去する。
    for(let i = remA.length - 1; i >= 0; i--){
        if(stopAtSinglePair && remA.length == 1 && remB.length == 1){
            break;
        }
        const a = remA[i];
        const matchIdx = remB.findIndex(
            /**
             * @brief 既知の同値関係で一致するか調べる。
             * @param b 比較対象の要素。
             * @return 等しければtrue。
             */
            b => isEqual(a, b));
        if(matchIdx != -1){
            remA.splice(i, 1);
            remB.splice(matchIdx, 1);
        }
    }

    return [remA, remB];
}

/**
 * @brief 二枚の疑似数式カードを比較し、共通項の消去または和の等式から等角を導出する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq1 一方の疑似数式。
 * @param eq2 他方の疑似数式。
 * @return 導出できた等角ペア。導出できない場合はundefined。
 */
export function deduceAngleEqualityFromPseudoEquations(env: Env, eq1 : PseudoEquation, eq2 : PseudoEquation) : [Angle, Angle] | undefined {
    if(eq1 == eq2){
        return undefined;
    }
    if(eq1.kind == PseudoEquationKind.length_sum_equal
        || eq2.kind == PseudoEquationKind.length_sum_equal
        || eq1.kind == PseudoEquationKind.area_sum_equal
        || eq2.kind == PseudoEquationKind.area_sum_equal
        || eq1.kind == PseudoEquationKind.area_half_equal
        || eq2.kind == PseudoEquationKind.area_half_equal){
        return undefined;
    }

    const eqAngle = (a : Angle, b : Angle) : boolean => isEqualAngle(env, a, b);
    const rel1 = eq1.toAngleSumRelation();
    const rel2 = eq2.toAngleSumRelation();

    // 両方が平角（a + ... = pi）の場合：等しい角を消去して残り1対1なら等角。
    if(rel1.kind == "pi" && rel2.kind == "pi"){
        const [rem1, rem2] = cancelEqualItems(rel1.terms, rel2.terms, eqAngle, true);
        if(rem1.length == 1 && rem2.length == 1 && rem1[0] != rem2[0]){
            return [rem1[0], rem2[0]];
        }
        return undefined;
    }

    // 両方が分割和（a + ... = c）の場合：
    if(rel1.kind == "equal" && rel2.kind == "equal" && rel1.total != undefined && rel2.total != undefined){
        // 左辺がすべて等しければ右辺同士が等しい（和の等式）。
        const [allRem1, allRem2] = cancelEqualItems(rel1.terms, rel2.terms, eqAngle, false);
        if(allRem1.length == 0 && allRem2.length == 0 && rel1.total != rel2.total){
            return [rel1.total, rel2.total];
        }

        // 右辺が等しく左辺の残りが1対1なら残り同士が等しい（差の消去）。
        if(isEqualAngle(env, rel1.total, rel2.total)){
            const [rem1, rem2] = cancelEqualItems(rel1.terms, rel2.terms, eqAngle, true);
            if(rem1.length == 1 && rem2.length == 1 && rem1[0] != rem2[0]){
                return [rem1[0], rem2[0]];
            }
        }
    }

    return undefined;
}

/**
 * @brief 二枚の長さの疑似数式カードを比較し、和の等式または差の消去から等長を導出する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq1 一方の疑似数式。
 * @param eq2 他方の疑似数式。
 * @return 導出できた等長ペア。導出できない場合はundefined。
 */
export function deduceLengthEqualityFromPseudoEquations(env: Env, eq1 : PseudoEquation, eq2 : PseudoEquation) : [LengthSymbol, LengthSymbol] | undefined {
    if(eq1 == eq2){
        return undefined;
    }

    const rel1 = eq1.toLengthSumRelation();
    const rel2 = eq2.toLengthSumRelation();
    if(rel1 == undefined || rel2 == undefined){
        return undefined;
    }

    const eqLen = (a : LengthSymbol, b : LengthSymbol) : boolean => isEqualLength(env, a, b);

    // 左辺がすべて等長なら右辺同士が等長（和の等式）。
    const [allRem1, allRem2] = cancelEqualItems(rel1.terms, rel2.terms, eqLen, false);
    if(allRem1.length == 0 && allRem2.length == 0 && rel1.total != rel2.total){
        return [rel1.total, rel2.total];
    }

    // 右辺が等長で左辺の残りが1対1なら残り同士が等長（差の消去）。
    if(isEqualLength(env, rel1.total, rel2.total)){
        const [rem1, rem2] = cancelEqualItems(rel1.terms, rel2.terms, eqLen, true);
        if(rem1.length == 1 && rem2.length == 1 && rem1[0] != rem2[0]){
            return [rem1[0], rem2[0]];
        }
    }

    return undefined;
}

/**
 * @brief 二枚の面積疑似数式カードを比較し、和の等式・差の消去・半分から等積を導出する。
 * @param env 状態と表示を所有する作図環境。
 * @param eq1 一方の疑似数式。
 * @param eq2 他方の疑似数式。
 * @return 導出できた等積ペア。導出できない場合はundefined。
 */
export function deduceAreaEqualityFromPseudoEquations(env: Env, eq1 : PseudoEquation, eq2 : PseudoEquation) : [Polygon, Polygon] | undefined {
    if(eq1 == eq2){
        return undefined;
    }

    const rel1 = eq1.toAreaSumRelation();
    const rel2 = eq2.toAreaSumRelation();
    if(rel1 == undefined || rel2 == undefined){
        return undefined;
    }

    const eqArea = (a : Polygon, b : Polygon) : boolean => isEqualArea(env, a, b);

    // 左辺がすべて等積なら右辺同士が等積（和の等式、および 2*T1 = P1, 2*T2 = P2, T1 = T2 => P1 = P2）。
    const [allRem1, allRem2] = cancelEqualItems(rel1.terms, rel2.terms, eqArea, false);
    if(allRem1.length == 0 && allRem2.length == 0 && !rel1.total.isEqual(rel2.total)){
        return [rel1.total, rel2.total];
    }

    // 右辺が等積の場合：
    if(isEqualArea(env, rel1.total, rel2.total)){
        // 2*T1 = P1, 2*T2 = P2, P1 = P2 => T1 = T2（等しいものの半分は等しい）。
        if(rel1.terms.length == 2 && rel2.terms.length == 2
            && rel1.terms[0] == rel1.terms[1] && rel2.terms[0] == rel2.terms[1]
            && !rel1.terms[0].isEqual(rel2.terms[0])){
            return [rel1.terms[0], rel2.terms[0]];
        }

        // 左辺の残りが1対1なら残り同士が等積（差の消去）。
        const [rem1, rem2] = cancelEqualItems(rel1.terms, rel2.terms, eqArea, true);
        if(rem1.length == 1 && rem2.length == 1 && !rem1[0].isEqual(rem2[0])){
            return [rem1[0], rem2[0]];
        }
    }

    return undefined;
}
