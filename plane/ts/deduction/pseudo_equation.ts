/**
 * @file plane/ts/deduction/pseudo_equation.ts
 * @brief 数式を使わずに幾何関係を局所図カード（疑似数式）として表示・推論する。
 */
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { areSetsEqual, assert, msg, MyError, permutation, range, TT, unique, Vec2, lastItem } from "@i18n";
import { bgColor, fgColor } from "@layout";
import { Angle, isAngle } from "../dimension_symbol";
import { Angle__numMarks, Angle__outerAngleScale, defaultLineWidth } from "../display_settings";
import { PseudoEquationKind, ShapeMode } from "../enums";
import type { MathEntity } from "../json";
import type { AngleSumRelation } from "../relations";
import { addAngleSum, findAnglesInPolygon, getCommonPointOfLines, isEqualAngle } from "../relations";
import type { Point, Shape } from "../shape";
import { isPoint } from "../shape";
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
     * @brief 和の右辺となる全体の角。平角の場合はundefined。
     */
    total : Angle | undefined;

    /**
     * @brief 疑似数式を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 疑似数式の種別・構成角・補助図形。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 疑似数式の種類。
         */
        kind : PseudoEquationKind,
        /**
         * @brief 和の左辺を構成する角の配列。
         */
        terms : Angle[],
        /**
         * @brief 和の右辺となる全体の角。
         */
        total? : Angle,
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
        this.terms = obj.terms;
        this.total = obj.total;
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
     * @brief この疑似数式の幾何関係を所属Envへ登録する。
     */
    setRelations() : void {
        super.setRelations();

        addAngleSum(this.env, this.toAngleSumRelation());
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
        else{
            this.drawPolygonAngles(ctx, rect);
        }

        ctx.restore();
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
 * @brief 二つの角のリストから等角な組を1対1で消去し、残った角の組を返す。
 * @param env 状態と表示を所有する作図環境。
 * @param listA 一方の角リスト。
 * @param listB 他方の角リスト。
 * @param stopAtSinglePair 残り1対1になった時点で消去を止める場合はtrue。
 * @return 消去後に残った二つの角リストの組。
 */
function cancelEqualAngles(env: Env, listA : Angle[], listB : Angle[], stopAtSinglePair : boolean) : [Angle[], Angle[]] {
    const remA = listA.slice();
    const remB = listB.slice();

    // まず同一の角オブジェクト同士を優先して消去する。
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

    // 次に既知の等角関係にある組を消去する。
    for(let i = remA.length - 1; i >= 0; i--){
        if(stopAtSinglePair && remA.length == 1 && remB.length == 1){
            break;
        }
        const a = remA[i];
        const matchIdx = remB.findIndex(
            /**
             * @brief 既知の等角関係で一致するか調べる。
             * @param b 比較対象の角。
             * @return 等しければtrue。
             */
            b => isEqualAngle(env, a, b));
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

    const rel1 = eq1.toAngleSumRelation();
    const rel2 = eq2.toAngleSumRelation();

    // 両方が平角（a + ... = pi）の場合：等しい角を消去して残り1対1なら等角。
    if(rel1.kind == "pi" && rel2.kind == "pi"){
        const [rem1, rem2] = cancelEqualAngles(env, rel1.terms, rel2.terms, true);
        if(rem1.length == 1 && rem2.length == 1 && rem1[0] != rem2[0]){
            return [rem1[0], rem2[0]];
        }
        return undefined;
    }

    // 両方が分割和（a + ... = c）の場合：
    if(rel1.kind == "equal" && rel2.kind == "equal" && rel1.total != undefined && rel2.total != undefined){
        // 左辺がすべて等しければ右辺同士が等しい（和の等式）。
        const [allRem1, allRem2] = cancelEqualAngles(env, rel1.terms, rel2.terms, false);
        if(allRem1.length == 0 && allRem2.length == 0 && rel1.total != rel2.total){
            return [rel1.total, rel2.total];
        }

        // 右辺が等しく左辺の残りが1対1なら残り同士が等しい（差の消去）。
        if(isEqualAngle(env, rel1.total, rel2.total)){
            const [rem1, rem2] = cancelEqualAngles(env, rel1.terms, rel2.terms, true);
            if(rem1.length == 1 && rem2.length == 1 && rem1[0] != rem2[0]){
                return [rem1[0], rem2[0]];
            }
        }
    }

    return undefined;
}
