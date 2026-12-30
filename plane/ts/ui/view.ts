/**
 * @file plane/ts/ui/view.ts
 * @brief Canvasの座標変換・描画・近傍選択・入力と、操作履歴・再計算を管理する。
 */
import type { Env } from "../core/env";
import { msg, PlayMode, unique, Vec2 } from "@i18n";
import type { UI } from "@layout";
import { bgColor, fgColor } from "@layout";
import { Angle, LengthSymbol } from "../entities/dimension_symbol";
import { isPseudoEquation, PseudoEquation } from "../deduction/pseudo_equation";
import { Angle__radius1Pix, defaultLineWidth, getModeColor, modeLineWidth, modePointRadius, Point__radiusPix } from "../core/display_settings";
import { LineKind, ShapeMode } from "../core/enums";
import { Motion } from "../entities/geometry";
import { linear } from "../core/geometry_math";
import type { MathEntity } from "../core/json";
import type { Operation } from "../interaction/operation";
import { ClickShape } from "../interaction/operation";
import type { RelationLog } from "../relations/relation_history";
import { getParallelLines, getPerpendicularLines, getPointsFromLine, hasContradiction, initRelations } from "../relations/relations";
import { AbstractLine, CircleArcEllipse, isShape, Point, Polygon, Shape } from "../entities/shape";
import { addToShapeHistory, clearShapeList, popShapeList, pushShapeList } from "./shape_history";
import { SelectionTool, StatementBuilder } from "../interaction/tool";

/**
 * @brief 取り消し時に退避する操作と図形を表す。
 */
export class UndoData {
    /**
     * @brief 順番に記録した操作列。
     */
    operations : Operation[] = [];
    /**
     * @brief 操作・制約・履歴の対象とする作図要素。
     */
    shapes     : MathEntity[] = [];
    /**
     * @brief コレクションに加えた変更の記録。
     */
    relationLogs : RelationLog[] = [];
    /**
     * @brief 図形履歴の表示部品。
     */
    historyUIs   : UI[] = [];
}

/**
 * @brief Canvasと入力イベントの寿命管理を表す。
 */
export abstract class AbstractCanvas {
    /**
     * @brief 描画とポインター入力を受け付けるCanvas。
     */
    canvas : HTMLCanvasElement;
    /**
     * @brief Canvasの二次元描画コンテキスト。
     */
    ctx : CanvasRenderingContext2D;
    /**
     * @brief 最後のポインター位置。
     */
    movePos : Vec2 = Vec2.zero();
    /**
     * @brief 解除対象として保持するイベント接続。
     */
    protected listeners = new AbortController();
    /**
     * @brief Canvasの寿命に結び付けるイベント解除用シグナルを取得する。
     * @return 取得・生成した中止信号。
     */
    get eventSignal(): AbortSignal { return this.listeners.signal; }
    /**
     * @brief 破棄が始まった後はtrue。
     */
    protected disposed = false;

    /**
     * @brief Canvasと入力イベントの寿命管理を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param canvas_html 作図に使用するCanvas要素。
     */
    constructor(readonly env: Env, canvas_html : HTMLCanvasElement){
        this.canvas = canvas_html;
        this.ctx = this.canvas.getContext('2d')!; // Or 'webgl', 'webgl2'
        if (!this.ctx) {
            console.error("Canvas context not supported!");
        }

        this.canvas.addEventListener("pointerdown", this.pointerdown.bind(this), { signal: this.listeners.signal });
        this.canvas.addEventListener("pointermove", this.pointermove.bind(this), { signal: this.listeners.signal });
        this.canvas.addEventListener("pointerup"  ,
            /**
             * @brief pointerupイベントを受け取り、対応する状態・表示を更新する。
             * @param ev ブラウザーから届いたイベント。
             */
            async (ev:PointerEvent)=>{
            await this.pointerup(ev);
        }, { signal: this.listeners.signal });
    }

    /**
     * @brief 所有するイベント・表示更新・資源を終了する。
     */
    dispose(): void {
        this.disposed = true;
        this.listeners.abort();
    }

    /**
     * @brief マウス位置をY軸反転を含む作図座標へ変換する。
     * @param event 通知された入力イベント。
     * @return 取得・生成した二次元ベクトル。
     */
    abstract getPositionInCanvas(event : MouseEvent) : Vec2;
    /**
     * @brief ポインター押下時の作図入力を開始する。
     * @param ev ブラウザーから届いたイベント。
     */
    abstract pointerdown(ev:PointerEvent) : void;
    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param ev ブラウザーから届いたイベント。
     */
    abstract pointermove(ev:PointerEvent) : void;
    /**
     * @brief ポインター解放時の作図入力を確定する。
     * @param ev ブラウザーから届いたイベント。
     */
    abstract pointerup(ev:PointerEvent) : Promise<void>;
    /**
     * @brief 表示領域に合わせてCanvas寸法と文字位置を更新する。
     */
    abstract resizeCanvas() : void;
    /**
     * @brief Canvasを背景色で塗り直す。
     */
    abstract repaint() : void;
    /**
     * @brief 図形・操作・関連表示・所属Envの作図状態を空にする。
     */
    abstract clearCanvas() : void;
}

/**
 * @brief 一つの作図の描画・入力・履歴を表す。
 * @details 図形はY軸が上向きの作図座標、CanvasとポインターはY軸が下向きのpx座標を使う。canvas_coordinates.tsで相互変換し、geometry_math.tsへは作図座標を渡す。
 */
export class View extends AbstractCanvas {
    /**
     * @brief 取消に使う描画フレーム要求のID。
     */
    private frameId?: number;

    /**
     * @brief 所有するイベント・表示更新・資源を終了する。
     */
    override dispose(): void {
        super.dispose();
        if (this.frameId !== undefined) cancelAnimationFrame(this.frameId);
    }

    /**
     * @brief 表示の名前。現在は計算・描画の選択には使わない。
     */
    name  : string = "";
    /**
     * @brief 格子・座標軸・吸着の表示。
     */
    grid : CanvasGrid;

    /**
     * @brief 順番に記録した操作列。
     */
    operations : Operation[] = [];
    /**
     * @brief 操作・制約・履歴の対象とする作図要素。
     */
    shapes : MathEntity[] = [];
    /**
     * @brief コレクションに加えた変更の記録。
     */
    relationLogs : RelationLog[] = [];

    /**
     * @brief 取り消した操作と図形の退避先。
     */
    undoStack : UndoData[] = [];

    /**
     * @brief 再計算の起点となる変更要素。
     */
    changed : Set<MathEntity> = new Set<MathEntity>();

    /**
     * @brief 表示する作図座標範囲の左下。
     */
    min! : Vec2;
    /**
     * @brief 表示する作図座標範囲の右上。
     */
    max! : Vec2;

    /**
     * @brief 次のフレームで再描画する必要がある状態。
     */
    dirty : boolean = false;

    /**
     * @brief 指定距離または位置が選択のしきい値内か調べる。
     * @param real_distance 作図座標で表した距離。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isNear(real_distance : number) : boolean {
        const pix_distance = this.toXPixScale(real_distance);
        return pix_distance < this.env.nearThreshold;
    }

    /**
     * @brief 一つの作図の描画・入力・履歴を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param canvas 作図に使用するCanvas要素。
     */
    constructor(env: Env, canvas : HTMLCanvasElement){
        super(env, canvas);
        this.canvas.innerHTML = "";

        this.movePos = Vec2.fromXY(NaN, NaN);

        this.grid   = new CanvasGrid(this);

        this.canvas.width  = this.canvas.clientWidth;
        this.canvas.height = this.canvas.clientHeight;

        const scale = 100;
        const span_x = this.canvas.clientWidth  / scale;
        const min_x = -0.75 * span_x;
        const max_x =  0.25 * span_x;

        const span_y = this.canvas.clientHeight / scale;
        const max_y = 0.5 * span_y;
        const min_y = -max_y;
        msg(`min-x:${min_x} max-x:${max_x} max-y:${max_y}`);

        this.setMinMax(new Vec2(min_x, min_y), new Vec2(max_x,  max_y));

        env.view = this;

        this.resizeCanvas();
    }

    /**
     * @brief 図形・操作・関連表示・所属Envの作図状態を空にする。
     */
    clearCanvas() : void {
        const all_shapes = this.allShapes();
        all_shapes.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.hide());

        this.env.entity.Widget__maxId = 1;
        this.env.idMap.clear();

        this.operations = [];
        this.shapes = [];
        this.undoStack = [];
        this.changed.clear();
        this.env.entity.MathEntity__orderSet.clear();
        this.env.tempPoints = [];
        this.env.capturedShape = undefined;
        this.env.usedReasons.clear();
        this.env.property.ShapesProperty__one = undefined;
        this.env.usedPropertyNames.clear();
        this.env.plane.property_block.clear();
        this.env.theorem.startOperationIndex = undefined;
        this.env.theorem.conclusionShapes.clear();
        if(!this.env.caseTree.isSwitching && !this.env.playback.View__isPlayBack){
            this.env.caseTree.reset();
        }
        this.dirty = true;

        this.env.plane!.clearPlane();
        clearShapeList(this.env);

        initRelations(this.env);
    }

    /**
     * @brief 表示範囲を変更し、点と角の表示半径を換算し直す。
     * @param min 入力値または表示範囲の下限。
     * @param max 入力値または表示範囲の上限。
     */
    setMinMax(min : Vec2, max : Vec2){
        this.min = min;
        this.max = max;

        this.env.pointRadius  = this.fromXPixScale(Point__radiusPix);
        this.env.angleRadius = this.fromXPixScale(Angle__radius1Pix);
    }

    /**
     * @brief マウス位置をY軸反転を含む作図座標へ変換する。
     * @param event 通知された入力イベント。
     * @return 取得・生成した二次元ベクトル。
     */
    getPositionInCanvas(event : MouseEvent) : Vec2 {
        const pixel = this.env.canvasPixelFromEvent !== undefined
            ? this.env.canvasPixelFromEvent(event)
            : undefined;
        const pixelX = pixel !== undefined ? pixel.x : event.offsetX;
        const pixelY = pixel !== undefined ? pixel.y : event.offsetY;
        const flipped_y = this.canvas.clientHeight - pixelY;

        const x = linear(0, pixelX, this.canvas.clientWidth , this.min.x, this.max.x);
        const y = linear(0, flipped_y , this.canvas.clientHeight, this.min.y, this.max.y);

        return new Vec2(x, y);
    }

    /**
     * @brief 横方向のピクセル長を作図座標の長さへ変換する。
     * @param pix ピクセル単位の座標または距離。
     * @return 取得・生成した数値。
     */
    fromXPixScale(pix : number) : number {
        return(this.max.x - this.min.x) * (pix / this.canvas.clientWidth);
    }

    /**
     * @brief 縦方向のピクセル長を作図座標の長さへ変換する。
     * @param pix ピクセル単位の座標または距離。
     * @return 取得・生成した数値。
     */
    fromYPixScale(pix : number) : number {
        return(this.max.y - this.min.y) * (pix / this.canvas.clientHeight);
    }

    /**
     * @brief ピクセル単位の変位を作図座標の変位へ変換する。
     * @param position 位置を表す二次元座標。
     * @return 取得・生成した二次元ベクトル。
     */
    fromPixScale(position : Vec2) : Vec2 {
        return new Vec2(this.fromXPixScale(position.x), this.fromYPixScale(position.y));
    }

    /**
     * @brief 作図座標の横方向の長さをピクセル長へ変換する。
     * @param n 要素数または演算の入力値。
     * @return 取得・生成した数値。
     */
    toXPixScale(n : number) : number {
        return this.canvas.clientWidth * n / (this.max.x - this.min.x);
    }

    /**
     * @brief 作図座標の縦方向の長さをピクセル長へ変換する。
     * @param n 要素数または演算の入力値。
     * @return 取得・生成した数値。
     */
    toYPixScale(n : number) : number {
        return this.canvas.clientHeight * n / (this.max.y - this.min.y);
    }

    /**
     * @brief 作図座標のX位置をCanvas内のピクセル位置へ変換する。
     * @param x X成分または演算の入力値。
     * @return 取得・生成した数値。
     */
    toXPix(x : number) : number {
        const x_pix = linear(this.min.x, x, this.max.x, 0, this.canvas.clientWidth);
        return x_pix;
    }

    /**
     * @brief 作図座標のY位置を上下反転してCanvas内のピクセル位置へ変換する。
     * @param y Y成分または演算の入力値。
     * @return 取得・生成した数値。
     */
    toYPix(y : number) : number {
        const pix_y = linear(this.min.y, y, this.max.y, 0, this.canvas.clientHeight);

        const flipped_y = this.canvas.clientHeight - pix_y;
        return flipped_y;
    }

    /**
     * @brief 作図座標の位置をCanvas内のピクセル位置へ変換する。
     * @param position 位置を表す二次元座標。
     * @return 取得・生成した二次元ベクトル。
     */
    toPixPosition(position:Vec2) : Vec2 {
        const x_pix = this.toXPix(position.x);
        const y_pix = this.toYPix(position.y);

        return new Vec2(x_pix, y_pix);
    }

    /**
     * @brief 履歴の直接の要素から図形だけを取り出す。
     * @return 取得・生成した描画・所属・制約を持つ図形の配列。
     */
    getShapes() : Shape[] {
        return this.shapes.filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Shape) as Shape[];
    }

    /**
     * @brief 構成要素を含む全要素から図形だけを取り出す。
     * @return 取得・生成した描画・所属・制約を持つ図形の配列。
     */
    allRealShapes() : Shape[] {
        return this.allShapes().filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Shape) as Shape[];
    }

    /**
     * @brief 履歴の構成要素を再帰的に集め、同じ要素の重複を除く。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    allShapes() : MathEntity[] {
        const shapes : MathEntity[] = [];
        this.shapes.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.getAllShapes(shapes));

        const unique_shapes = unique(shapes);

        return unique_shapes;
    }

    /**
     * @brief 図形の強調と近傍表示を解除する。
     */
    resetMode(){
        this.allShapes().forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x =>{ x.setMode(ShapeMode.none); x.isOver = false; });
        this.dirty = true;
    }

    /**
     * @brief 現在の図形と疑似数式カードを即座にCanvasへ描画する。
     */
    renderNow() : void {
        if(this.disposed){
            return;
        }
        this.dirty = false;

        this.repaint();
        this.env.entity.Polygon__colorIndex = 0;

        this.grid.showGrid(this.env.plane!.show_axis.checked(), this.env.plane!.show_grid.checked());

        const shapes = this.allRealShapes();
        const visible_shapes = shapes.filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.visible);

        const drawList = (this.env.getPlayMode() != PlayMode.stop || ! this.env.plane!.editMode)
            ? visible_shapes
            : shapes;

        const main_shapes = drawList.filter(
            /**
             * @brief 疑似数式以外の通常図形のみを残す。
             * @param x 判定対象の図形。
             * @return 通常図形ならtrue。
             */
            x => !isPseudoEquation(x));
        const card_shapes = drawList.filter(
            /**
             * @brief 疑似数式カードのみを残す。
             * @param x 判定対象の図形。
             * @return 疑似数式カードならtrue。
             */
            x => isPseudoEquation(x));

        main_shapes.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param c 変換または判定する値。
             */
            c => c.draw());

        main_shapes.filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.visible && x.mode != ShapeMode.none).forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param c 変換または判定する値。
             */
            c => c.draw());

        this.env.tool.Builder__tool!.drawTool(this);

        // 疑似数式カードはキャンバス左側の最前面に描画する。
        card_shapes.forEach(
            /**
             * @brief 各疑似数式カードを描画する。
             * @param c 描画対象のカード。
             */
            c => c.draw());

        if(this.env.plane!.snap_to_grid.checked()){
            this.grid.showPointer();
        }

        // 場合分けの木構造をキャンバス右上へ描画する。
        this.env.caseTree.draw(this.ctx, this.canvas.width);
    }

    /**
     * @brief 変更時にCanvasを再描画し、次の描画フレームを予約する。
     */
    drawShapes(){
        if (this.disposed){
            return;
        }
        if(this.dirty){
            this.renderNow();
        }

        this.frameId = window.requestAnimationFrame(this.drawShapes.bind(this));
    }

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param event 通知された入力イベント。
     */
    async click(event : MouseEvent){
        msg("click");
        let position = this.getPositionInCanvas(event);
        const pix = this.toPixPosition(position);

        // キャンバス右上の場合分け木ノードがクリックされた場合はそのケースへ切り替える。
        const clickedNode = this.env.caseTree.hitTest(pix);
        if(clickedNode != undefined){
            if(this.env.switchCaseNode != undefined){
                await this.env.switchCaseNode(clickedNode.id);
            }
            return;
        }

        if(this.env.plane!.snap_to_grid.checked()){
            position = this.grid.snap(position);
        }

        this.env.tempPoints = [];
        const shape = this.getShape(position);


        if(this.env.tool.Builder__tool instanceof SelectionTool){
            if(shape instanceof Point){

                const click_shape = this.operations.find(
                    /**
                     * @brief 検索対象の要素が条件を満たすか調べる。
                     * @param x X成分または演算の入力値。
                     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                     */
                    x => x instanceof ClickShape && x.createdPoint === shape) as ClickShape;
                if(click_shape != undefined){
                    msg(`click shape position is changed: ${click_shape.position}=>${position}`);
                    click_shape.position = position;
                }
            }

            await this.env.tool.Builder__tool.click(this, position, shape);
        }
        else{
            this.addOperation(new ClickShape(this.env, position, (shape != undefined ? shape.id : undefined)));

            if(this.env.tool.Builder__tool instanceof StatementBuilder){

                await this.env.tool.Builder__tool.clickWithMouseEvent(event, this, position, shape);
            }
            else{

                await this.env.tool.Builder__tool!.click(this, position, shape);
            }
        }

        // 場合分け中の葉ノードで大小関係と等号の矛盾が検出された場合は自動で棄却する。
        if(this.env.caseTree.hasBranches() && this.env.caseTree.current.status == "open" && hasContradiction(this.env)){
            this.env.caseTree.setNodeStatus(this.env.caseTree.current, "rejected");
            this.env.showPrompt("仮定と大小関係の矛盾を検出したため、このケースを棄却しました。");
        }

        this.dirty = true;
    }

    /**
     * @brief 選択図形に登録された等長・角・所属・平行・垂直の関係を強調する。
     * @param event 通知された入力イベント。
     */
    async dblclick(event : MouseEvent){
        let position = this.getPositionInCanvas(event);
        const shape = this.getShape(position);
        if(shape == undefined){
            return;
        }

        if(this.env.tool.Builder__tool instanceof SelectionTool){
            this.resetMode();

            if(shape instanceof LengthSymbol){
                const length_symbols = this.env.relations.equalLengths.find(
                    /**
                     * @brief 検索対象の要素が条件を満たすか調べる。
                     * @param x X成分または演算の入力値。
                     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                     */
                    x => x.has(shape));
                if(length_symbols != undefined){
                    Array.from(length_symbols.values()).forEach(
                        /**
                         * @brief 各要素へ表示・状態の更新を適用する。
                         * @param x X成分または演算の入力値。
                         */
                        x => x.setMode(ShapeMode.depend));
                    this.dirty = true;
                }
            }
            else if(shape instanceof Angle){
                const angles = Array.from(this.env.relations.supplementaryAngles.flat()).find(
                    /**
                     * @brief 検索対象の要素が条件を満たすか調べる。
                     * @param x X成分または演算の入力値。
                     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                     */
                    x => x.has(shape));
                if(angles != undefined){
                    this.resetMode();
                    angles.forEach(
                        /**
                         * @brief 各要素へ表示・状態の更新を適用する。
                         * @param x X成分または演算の入力値。
                         */
                        x => x.setMode(ShapeMode.depend));
                    this.dirty = true;
                }
            }
            else if(shape instanceof AbstractLine){
                const points = getPointsFromLine(this.env, shape);
                points.forEach(
                    /**
                     * @brief 各要素へ表示・状態の更新を適用する。
                     * @param x X成分または演算の入力値。
                     */
                    x => x.setMode(ShapeMode.depend));

                const parallel_lines = getParallelLines(this.env, shape);
                if(parallel_lines != undefined){
                    parallel_lines.forEach(
                        /**
                         * @brief 各要素へ表示・状態の更新を適用する。
                         * @param x X成分または演算の入力値。
                         */
                        x => x.setMode(ShapeMode.target));
                }

                const perpendicular_lines = getPerpendicularLines(this.env, shape);
                if(perpendicular_lines != undefined){
                    perpendicular_lines.forEach(
                        /**
                         * @brief 各要素へ表示・状態の更新を適用する。
                         * @param x X成分または演算の入力値。
                         */
                        x => x.setMode(ShapeMode.depend));
                }
            }

            shape.setMode(ShapeMode.target);
        }

        this.dirty = true;
    }


    /**
     * @brief ポインター押下時の作図入力を開始する。
     * @param event 通知された入力イベント。
     */
    pointerdown(event : PointerEvent) : void {
        if(event.button != 0){
            msg(`pointerdown:${event.button.toString(2)}`);
            return;
        }

        let position = this.getPositionInCanvas(event);
        if(this.env.plane!.snap_to_grid.checked()){
            position = this.grid.snap(position);
        }

        const shape = this.getShape(position);

        this.env.tool.Builder__tool!.pointerdown(event, this, position, shape);
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param event 通知された入力イベント。
     */
    pointermove(event : PointerEvent) : void {
        // タッチによる画面スクロールを止める
        event.preventDefault();

        let position = this.getPositionInCanvas(event);
        if(this.env.plane!.snap_to_grid.checked()){
            position = this.grid.snap(position);
        }

        const shapes = this.allShapes().concat(this.env.tool.Builder__tool!.pendingShapes());

        const old_near_shape = shapes.find(
            /**
             * @brief 検索対象の要素が条件を満たすか調べる。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.isOver);
        const near_shape = this.getShape(position);

        if(old_near_shape != near_shape){
            if(old_near_shape != undefined){
                old_near_shape.isOver = false;
            }

            if(near_shape != undefined){
                near_shape.isOver = true;
                // msg(`over:${near_shape.constructor.name}`);
            }

            this.dirty = true;
        }

        const shape = this.getShape(position);
        this.env.tool.Builder__tool!.pointermove(event, this, position, shape);

        this.movePos = position;

        if(this.env.plane!.snap_to_grid.checked()){
            const prev_snap_position = this.grid.snapPosition;
            this.grid.setSnapPosition();
            if(! prev_snap_position.equals(this.grid.snapPosition)){
                this.dirty = true;
            }
        }
    }

    /**
     * @brief ポインター解放時の作図入力を確定する。
     * @param event 通知された入力イベント。
     */
    async pointerup(event : PointerEvent) : Promise<void> {
        if(event.button != 0){
            msg(`pointerup:${event.button.toString(2)}`);
            return;
        }

        let position = this.getPositionInCanvas(event);
        if(this.env.plane!.snap_to_grid.checked()){
            position = this.grid.snap(position);
        }

        const shape = this.getShape(position);
        this.env.tool.Builder__tool!.pointerup(event, this, position, shape);
    }

    /**
     * @brief ポインター位置を基準として表示範囲を拡大・縮小する。
     * @param event 通知された入力イベント。
     */
    wheel(event : WheelEvent){
        event.preventDefault();

        let position = this.getPositionInCanvas(event);
        if(this.env.plane!.snap_to_grid.checked()){
            position = this.grid.snap(position);
        }

        const ratio = 0.002 * event.deltaY;
        const min_x = this.min.x - (position.x - this.min.x) * ratio;
        const min_y = this.min.y - (position.y - this.min.y) * ratio;

        const max_x = this.max.x + (this.max.x - position.x) * ratio;
        const max_y = this.max.y + (this.max.y - position.y) * ratio;

        this.setMinMax(new Vec2(min_x, min_y), new Vec2(max_x, max_y));

        this.env.view!.dirty = true;
    }

    /**
     * @brief 表示領域に合わせてCanvas寸法を更新する。
     */
    resizeCanvas() : void {
        this.canvas.width  = this.canvas.clientWidth;
        this.canvas.height = this.canvas.clientHeight;

        this.dirty = true;

        msg(`resize: w:${this.canvas.width} h:${this.canvas.height} max:${this.max}`);
    }

    /**
     * @brief 同じEnvに属する操作を記録列へ追加する。
     * @param operation 読み込むか適用する操作。
     */
    addOperation(operation : Operation){
        if (operation.env !== this.env) throw new Error("Operation belongs to another environment.");
        this.operations.push(operation);
    }

    /**
     * @brief 同じEnvに属する要素を履歴へ追加し、依存順序を設定する。
     * @param shape 操作する作図要素。
     */
    addShape(shape : MathEntity){
        if (shape.env !== this.env) throw new Error("Shape belongs to another environment.");
        this.shapes.push(shape);
        shape.setOrder();
        addToShapeHistory(this.env, shape);
    }

    /**
     * @brief 点・長さ・角・線・曲線の順で近傍の図形を検索する。
     * @param position 位置を表す二次元座標。
     * @return 取得・生成した描画・所属・制約を持つ図形。
     * @details 同じ位置に複数の候補があれば、点、長さ記号、角、線、曲線の順に探す。
     */
    getShape(position : Vec2) : Shape | undefined {
        const all = this.allRealShapes().concat(this.env.tool.Builder__tool!.pendingShapes());
        const shapes = this.env.plane!.editMode
            ? all
            : all.filter(
                /**
                 * @brief 表示中の図形のみを残す。
                 * @param x 判定対象の図形。
                 * @return 表示中であればtrue。
                 */
                x => x.visible);

        const pseudo_eq = shapes.filter(
            /**
             * @brief 疑似数式カードのみを残す。
             * @param x 判定対象の図形。
             * @return PseudoEquationであればtrue。
             */
            x => x instanceof PseudoEquation).find(
            /**
             * @brief 指定座標がカード枠内にあるか調べる。
             * @param x 判定対象のカード。
             * @return 枠内であればtrue。
             */
            x => x.isNear(position));
        if(pseudo_eq != undefined){
            return pseudo_eq;
        }

        const point = shapes.filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Point).find(
            /**
             * @brief 検索対象の要素が条件を満たすか調べる。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.isNear(position));
        if(point != undefined){
            return point;
        }

        const symbol = shapes.filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof LengthSymbol).find(
            /**
             * @brief 検索対象の要素が条件を満たすか調べる。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.isNear(position));
        if(symbol != undefined){
            return symbol;
        }

        const angle = shapes.filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Angle).find(
            /**
             * @brief 検索対象の要素が条件を満たすか調べる。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.isNear(position));
        if(angle != undefined){
            return angle;
        }

        const line = shapes.filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof AbstractLine).find(
            /**
             * @brief 検索対象の要素が条件を満たすか調べる。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.isNear(position));
        if(line != undefined){
            return line;
        }

        const circle = shapes.filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof CircleArcEllipse).find(
            /**
             * @brief 検索対象の要素が条件を満たすか調べる。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.isNear(position));
        if(circle != undefined){
            return circle;
        }

        const polygons = shapes.filter(
            /**
             * @brief 多角形かつ指定座標を内部に含む要素のみを残す。
             * @param x 判定対象の図形。
             * @return 条件を満たせばtrue。
             */
            x => x instanceof Polygon && x.isNear(position)) as Polygon[];
        if(polygons.length > 0){
            polygons.sort(
                /**
                 * @brief 重なりがある場合に小さい多角形を優先するため面積昇順で並べる。
                 * @param a 比較対象A。
                 * @param b 比較対象B。
                 * @return 面積差。
                 */
                (a, b) => a.area() - b.area());
            return polygons[0];
        }

        return undefined;
    }

    /**
     * @brief 所属先による点の補正と、変更した依存先に続く再計算を行う。
     */
    updateShapes(){
        for(const shape of this.getShapes()){
            let shapes : MathEntity[] = [];

            shape.getAllShapes(shapes);

            const points = shapes.filter(
                /**
                 * @brief 条件を満たす要素を残す。
                 * @param x X成分または演算の入力値。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x instanceof Point) as Point[];

            for(const point of points){
                const bounds = point.getBounds();
                if(bounds.length == 1){
                    const bound = bounds[0];

                    bound.adjustPosition(point, point.position);

                    this.changed.add(point);
                }
            }

            recalc(shape, this.changed);
        }
    }

    /**
     * @brief 直前の完了区切り以後の操作・図形・履歴部品を退避する。
     * @details 操作・図形・履歴表示の末尾と関係変更記録の区切りを退避する。relationLogsの内容を逆適用して幾何関係を復元する処理は含まない。
     */
    async undo(){
        if(this.operations.length == 0){
            return;
        }

        let undoData : UndoData | undefined;

        for(let idx = this.operations.length - 1 - 1; 0 <= idx; idx--){
            const operation = this.operations[idx];
            if(!isNaN(operation.shapesLength)){
                undoData = {
                    operations : this.operations.slice(idx + 1),
                    shapes     : this.shapes.slice(operation.shapesLength),
                    relationLogs : this.relationLogs.slice(operation.relationLogsLength),
                    historyUIs   : []
                }

                this.operations   = this.operations.slice(0, idx + 1);
                this.shapes       = this.shapes.slice(0, operation.shapesLength);
                this.relationLogs = this.relationLogs.slice(0, operation.relationLogsLength);
                break;
            }
        }

        if(undoData == undefined){

            undoData = {
                operations : this.operations.slice(),
                shapes     : this.shapes.slice(),
                relationLogs : this.relationLogs.slice(),
                historyUIs   : []
            }

            this.operations   = [];
            this.shapes       = [];
            this.relationLogs = [];

            initRelations(this.env);
        }

        undoData.shapes.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.hide());

        while(this.env.view!.shapes.length < this.env.plane!.shapes_block.children.length){
            const ui = popShapeList(this.env);
            if(ui != undefined){
                undoData.historyUIs.unshift(ui);
            }
        }

        this.undoStack.push(undoData);

        this.dirty = true;
    }

    /**
     * @brief 直近に退避した操作・図形・履歴部品を戻す。
     * @details 取り消しで退避した操作・図形・履歴表示を戻す。関係変更記録から幾何関係を再適用する処理は含まない。
     */
    async redo(){
        if(this.undoStack.length == 0){
            return;
        }

        const undoData = this.undoStack.pop()!;

        this.operations.push(... undoData.operations);
        this.shapes.push(... undoData.shapes);
        this.relationLogs.push(... undoData.relationLogs);

        undoData.shapes.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.show());

        undoData.historyUIs.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => pushShapeList(this.env, x));

        this.dirty = true;
    }

    /**
     * @brief アニメーションの属性変更を変更前の値へ戻す。
     */
    restoreView(){
        const motions = this.shapes.filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Motion) as Motion[];
        motions.reverse().forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.restorePropertyChanges());
    }

    /**
     * @brief 図形の強調状態を考慮して描画色と線幅を得る。
     * @param shape 操作する作図要素。
     * @return 宣言した順に結果を並べた組。
     */
    getAttributes(shape : Shape | undefined) : [string, number]{
        let color : string;
        let line_width : number;

        if(shape != undefined){

            color      = shape.modeColor();
            line_width = shape.modeLineWidth();
        }
        else{

            color = fgColor;
            line_width = defaultLineWidth;
        }

        return [color, line_width];
    }

    /**
     * @brief Canvasを背景色で塗り直す。
     */
    repaint() : void {
        const rc = this.canvas.getBoundingClientRect();
        this.ctx.fillStyle = bgColor;
        this.ctx.fillRect(0, 0, rc.width, rc.height);
    }

    /**
     * @brief 指定した座標・色・線幅で線分を描く。
     * @param p1 一方の位置。
     * @param p2 他方の位置。
     * @param color 設定または描画する色。
     * @param line_width 描画する線幅。単位はpx。
     */
    drawLineRaw(p1 : Vec2, p2 : Vec2, color : string, line_width : number){
        const pix1 = this.toPixPosition(p1);
        const pix2 = this.toPixPosition(p2);

        const ctx = this.ctx;
        ctx.beginPath();
        ctx.moveTo(pix1.x, pix1.y);
        ctx.lineTo(pix2.x, pix2.y);
        ctx.strokeStyle = color;
        ctx.lineWidth = line_width;
        ctx.stroke();
    }

    /**
     * @brief 図形の表示属性を使って線分を描く。
     * @param shape 操作する作図要素。
     * @param p1 一方の位置。
     * @param p2 他方の位置。
     */
    drawLine(shape : Shape | undefined, p1 : Vec2, p2 : Vec2){
        const [color, line_width] = this.getAttributes(shape);
        this.drawLineRaw(p1, p2, color, line_width);
    }

    /**
     * @brief 線種に応じて直線・半直線・線分の描画範囲を選ぶ。
     * @param line 対象の線。
     * @param pointB もう一方の点。
     */
    drawLineWith2Points(line : AbstractLine, pointB : Point){
        const l = this.env.view!.max.distance(this.env.view!.min);
        const p_plus  = line.pointA.position.add(line.e.mul( l));
        const p_minus = line.pointA.position.add(line.e.mul(-l));

        switch(line.lineKind){
        case LineKind.line_segment:
            this.drawLine(line, line.pointA.position, pointB.position);
            break;

        case LineKind.ray:
            this.drawLine(line, line.pointA.position, p_plus);
            break;

        case LineKind.ray_reverse:
            this.drawLine(line, line.pointA.position, p_minus);
            break;

        case LineKind.line:
            this.drawLine(line, p_minus, p_plus);
            break;
        }
    }

    /**
     * @brief 指定した座標列の多角形を塗りまたは輪郭で描く。
     * @param positions 項の木内位置を表す添字列。
     * @param color 設定または描画する色。
     * @param line_width 描画する線幅。単位はpx。
     * @param fill 内部を塗りつぶす場合はtrue。
     */
    drawPolygonRaw(positions : Vec2[], color : string, line_width : number, fill : boolean = false){
        const ctx = this.ctx;

        ctx.beginPath();
        if(fill){

            ctx.globalAlpha = 0.5;
            ctx.fillStyle = color;
        }
        else{

            ctx.strokeStyle = color;
            ctx.lineWidth   = line_width;
        }

        for(const [idx, position] of positions.entries()){
            const pix = this.toPixPosition(position);

            if(idx == 0){

                ctx.moveTo(pix.x, pix.y);
            }
            else{

                ctx.lineTo(pix.x, pix.y);
            }
        }

        ctx.closePath();

        if(fill){

            ctx.fill();
            ctx.globalAlpha = 1;
        }
        else{

            ctx.stroke();
        }
    }

    /**
     * @brief 図形の表示属性を使って多角形の輪郭を描く。
     * @param shape 操作する作図要素。
     * @param positions 項の木内位置を表す添字列。
     */
    drawPolygon(shape : Shape, positions : Vec2[]){
        const [color, line_width] = this.getAttributes(shape);
        this.drawPolygonRaw(positions, color, line_width);
    }

    /**
     * @brief 多角形の内部を半透明塗りとマーク番号に応じたハッチング線で描画する。
     * @param positions 多角形の頂点座標列。
     * @param color 描画色。
     * @param mark ハッチング種別を示す番号（1以上）。
     */
    drawPolygonHatch(positions : Vec2[], color : string, mark : number) : void {
        if(positions.length < 3){
            return;
        }

        const pixList = positions.map(
            /**
             * @brief 作図座標をピクセル座標へ変換する。
             * @param p 作図座標。
             * @return ピクセル座標。
             */
            p => this.toPixPosition(p));
        const ctx = this.ctx;
        ctx.save();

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

        // 薄い半透明塗り
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = color;
        ctx.fill();

        // マーク番号に応じたハッチング線を描画する。
        ctx.clip();
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for(const p of pixList){
            minX = Math.min(minX, p.x);
            maxX = Math.max(maxX, p.x);
            minY = Math.min(minY, p.y);
            maxY = Math.max(maxY, p.y);
        }

        const span = Math.max(maxX - minX, maxY - minY) + 20;
        const step = 12;
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;

        const pattern = (mark - 1) % 4;
        const drawSlope = (slope : number) : void => {
            ctx.beginPath();
            for(let d = -span; d <= span * 2; d += step){
                if(slope == 1){
                    ctx.moveTo(minX + d, minY);
                    ctx.lineTo(minX + d - span, minY + span);
                }
                else if(slope == -1){
                    ctx.moveTo(minX + d, minY);
                    ctx.lineTo(minX + d + span, minY + span);
                }
                else{
                    ctx.moveTo(minX, minY + d);
                    ctx.lineTo(maxX, minY + d);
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
    }

    /**
     * @brief 入力中の頂点とその間の輪郭を描く。
     * @param points 対象の点の配列。
     * @param mode 設定または実行するモード。
     */
    drawPartialPolygon(points : Point[], mode : ShapeMode){
        const color = getModeColor(mode);
        const radius = modePointRadius(this.env, mode);

        const positions = points.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した二次元ベクトル。
             */
            x => x.position);
        positions.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => this.env.view!.drawCircleRaw(x, radius, color));

        const line_width = modeLineWidth(mode);
        this.env.view!.drawPolygonRaw(positions, color, line_width);
    }

    /**
     * @brief 指定した線分列を同じ色と線幅で描く。
     * @param lines 対象の線の配列。
     * @param color 設定または描画する色。
     * @param line_width 描画する線幅。単位はpx。
     */
    drawLinesRaw(lines : [Vec2, Vec2][], color : string, line_width : number){
        const ctx = this.ctx;

        for(const [p1, p2] of lines){
            const pix1 = this.toPixPosition(p1);
            const pix2 = this.toPixPosition(p2);

            ctx.beginPath();
            ctx.moveTo(pix1.x, pix1.y);
            ctx.lineTo(pix2.x, pix2.y);
            ctx.strokeStyle = color;
            ctx.lineWidth   = line_width;
            ctx.stroke();
        }
    }

    /**
     * @brief 角度の上下反転を行って円弧を描く。
     * @param center 中心となる点。
     * @param radius 作図座標で表す半径。
     * @param start_angle 円弧の始角。単位はrad。
     * @param end_angle 円弧の終角。単位はrad。
     * @param color 設定または描画する色。
     * @param line_width 描画する線幅。単位はpx。
     */
    drawArcRaw(center : Vec2, radius : number, start_angle : number, end_angle : number, color : string, line_width? : number){
        const ctx = this.ctx;
        const pix = this.toPixPosition(center);

        // flip Y
        start_angle = 2 * Math.PI - start_angle;
        end_angle   = 2 * Math.PI - end_angle;

        const radius_pix = this.toXPixScale(radius);

        ctx.beginPath();
        ctx.arc(pix.x, pix.y, radius_pix, start_angle, end_angle, true);

        if(line_width == undefined){

            ctx.fillStyle = color;
            ctx.fill();
        }
        else{

            ctx.lineWidth   = line_width;
            ctx.strokeStyle = color;
            ctx.stroke();
        }
    }

    /**
     * @brief 指定色で円の塗りまたは円周を描く。
     * @param center 中心となる点。
     * @param radius 作図座標で表す半径。
     * @param color 設定または描画する色。
     * @param line_width 描画する線幅。単位はpx。
     */
    drawCircleRaw(center : Vec2, radius : number, color : string, line_width? : number){
        this.drawArcRaw(center, radius, 0, 2 * Math.PI, color, line_width)
    }

    /**
     * @brief 図形の表示属性を使って円弧を描く。
     * @param shape 操作する作図要素。
     * @param center 中心となる点。
     * @param radius 作図座標で表す半径。
     * @param start_angle 円弧の始角。単位はrad。
     * @param end_angle 円弧の終角。単位はrad。
     */
    drawArc(shape : Shape, center : Vec2, radius : number, start_angle : number, end_angle : number){
        const [color, line_width] = this.getAttributes(shape);
        this.drawArcRaw(center, radius, start_angle, end_angle, color, line_width)
    }

    /**
     * @brief 図形の表示属性を使って円周を描く。
     * @param shape 操作する作図要素。
     * @param center 中心となる点。
     * @param radius 作図座標で表す半径。
     */
    drawCircle(shape : Shape, center : Vec2, radius : number){
        this.drawArc(shape, center, radius, 0, 2 * Math.PI)
    }

    /**
     * @brief 作図座標の二半径と回転角から楕円を描く。
     * @param center 中心となる点。
     * @param radius_x 楕円の第一半径。
     * @param radius_y 楕円の第二半径。
     * @param rotation 楕円の回転角。単位はrad。
     * @param color 設定または描画する色。
     * @param line_width 描画する線幅。単位はpx。
     */
    drawEllipse(center : Vec2, radius_x : number, radius_y : number, rotation : number, color : string, line_width : number){

        const center_pix = this.toPixPosition(center);
        const radius_x_pix = this.toXPixScale(radius_x);
        const radius_y_pix = this.toXPixScale(radius_y);

        const ctx = this.ctx;

        ctx.beginPath();
        ctx.ellipse(center_pix.x, center_pix.y, radius_x_pix, radius_y_pix, rotation, 0, 2 * Math.PI);
        ctx.lineWidth = line_width;
        ctx.strokeStyle = color;
        ctx.stroke();
    }

    /**
     * @brief 作図座標の位置へ文字を描く。
     * @param position 位置を表す二次元座標。
     * @param text 表示・解析・読み上げに使う文字列。
     * @param color 設定または描画する色。
     */
    drawText(position : Vec2, text : string, color : string){
        const pos_pix = this.toPixPosition(position);
        const ctx = this.ctx;
        ctx.font = "16px serif";
        ctx.lineWidth = 1;
        ctx.strokeStyle = color;
        ctx.strokeText(text, pos_pix.x, pos_pix.y);
    }

    /**
     * @brief 二点で指定された矩形の輪郭を描く。
     * @param shape 操作する作図要素。
     * @param p1 一方の位置。
     * @param p2 他方の位置。
     */
    drawRect(shape : Shape | undefined, p1 : Vec2, p2 : Vec2){
        const [color, line_width] = this.getAttributes(shape);

        const pix1 = this.toPixPosition(p1);
        const pix2 = this.toPixPosition(p2);

        const x = Math.min(pix1.x, pix2.x);
        const y = Math.min(pix1.y, pix2.y);
        const w = Math.abs(pix1.x - pix2.x);
        const h = Math.abs(pix1.y - pix2.y);

        const ctx = this.ctx;
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = line_width;
        ctx.rect(x, y, w, h);
        ctx.stroke();
    }

}

/**
 * @brief 目盛り・座標値・吸着位置の表示を表す。
 */
class CanvasGrid {
    /**
     * @brief 対象が所属する作図環境を取得する。
     * @return 取得・生成した一つの作図の状態と資源。
     */
    get env(): Env { return this.view.env; }

    /**
     * @brief この画面の描画と操作履歴。
     */
    view : View;
    /**
     * @brief X軸の小目盛り間隔。
     */
    subSpanX : number | undefined;
    /**
     * @brief Y軸の小目盛り間隔。
     */
    subSpanY : number | undefined;
    /**
     * @brief 格子へ吸着させる候補位置。
     */
    snapPosition : Vec2 = Vec2.zero();

    /**
     * @brief 目盛り・座標値・吸着位置の表示を初期化する。
     * @param view 描画・入力・履歴を管理する表示。
     */
    constructor(view : View){
        this.view = view;
    }

    /**
     * @brief 一軸の目盛り間隔を決め、格子線と座標値を描く。
     * @param axis 描画する軸の番号。
     * @param show_grid 格子線を描く指定。
     * @param show_axis 座標軸を描く指定。
     */
    drawGridAxis(axis : string, show_grid : boolean, show_axis : boolean){
        let size : number;
        let min_a : number;
        let max_a : number

        let min_b : number;
        let max_b : number

        if(axis == "X"){

            size = this.view.fromXPixScale(75);
            [min_a, max_a] = [this.view.min.x, this.view.max.x];
            [min_b, max_b] = [this.view.min.y, this.view.max.y];
        }
        else{

            size = this.view.fromYPixScale(75);
            [min_a, max_a] = [this.view.min.y, this.view.max.y];
            [min_b, max_b] = [this.view.min.x, this.view.max.x];
        }

        const power = Math.round( Math.log10(size) );

        let fraction_digits : number;
        fraction_digits = -power;

        let main_span = 10 ** power;
        if(main_span < size){
            if(Math.abs(2 * main_span - size) < size - main_span){
                main_span = 2 * main_span;
            }
        }
        else{
            if(Math.abs(0.5 * main_span - size) < main_span - size){
                main_span = 0.5 * main_span;
                fraction_digits++;
            }
        }
        fraction_digits = Math.max(0, fraction_digits);

        let sub_span = main_span / 5;

        if(show_grid){

            const n1 = Math.floor(min_a / sub_span);
            const n2 = Math.ceil(max_a / sub_span);

            const main_lines : [Vec2, Vec2][] = [];
            const sub_lines : [Vec2, Vec2][] = [];
            const axis_lines : [Vec2, Vec2][] = [];

            for(let n = n1; n <= n2; n++){

                const a = n * sub_span;
                let p1 : Vec2;
                let p2 : Vec2;
                if(axis == "X"){

                    p1 = new Vec2(a, min_b);
                    p2 = new Vec2(a, max_b);
                }
                else{

                    p1 = new Vec2(min_b, a);
                    p2 = new Vec2(max_b, a);
                }

                if(n == 0){

                    axis_lines.push([p1, p2]);
                }
                else if(n % 5 == 0){

                    main_lines.push([p1, p2]);
                }
                else{

                    sub_lines.push([p1, p2]);
                }
            }

            this.view.drawLinesRaw(axis_lines, fgColor, 1.0);
            this.view.drawLinesRaw(main_lines, "gray", 0.5);
            this.view.drawLinesRaw(sub_lines , "gray", 0.2);
        }

        if(show_axis){
            const n1 = Math.floor(min_a / main_span);
            const n2 = Math.ceil(max_a / main_span);

            for(let n = n1; n <= n2; n++){
                const a = n * main_span;

                const text = (n == 0 ? "0" : a.toFixed(fraction_digits));
                if(axis == "X"){
                    this.view.drawText(new Vec2(a, 0), text, fgColor);
                }
                else{

                    this.view.drawText(new Vec2(0, a), text, fgColor);
                }
            }
        }

        if(axis == "X"){
            this.subSpanX = sub_span;
        }
        else{
            this.subSpanY = sub_span;
        }
    }

    /**
     * @brief 表示設定に従って両軸の格子と座標値を描く。
     * @param show_grid 格子線を描く指定。
     * @param show_axis 座標軸を描く指定。
     */
    showGrid(show_grid : boolean, show_axis : boolean){
        if(show_grid || show_axis){
            this.drawGridAxis("X", show_grid, show_axis);
            this.drawGridAxis("Y", show_grid, show_axis);
        }
    }

    /**
     * @brief 現在のポインターから吸着先の格子位置を更新する。
     */
    setSnapPosition(){
        if(isNaN(this.view.movePos.x) || this.subSpanX == undefined || this.subSpanY == undefined){
            return;
        }

        this.snapPosition = this.snap(this.view.movePos);
    }

    /**
     * @brief 格子へ吸着する位置の目印を描く。
     */
    showPointer(){
        if(this.subSpanX == undefined || this.subSpanY == undefined){
            return;
        }

        let position = this.snapPosition;
        const lines : [Vec2, Vec2][] = [
            [ new Vec2(position.x - this.subSpanX, position.y), new Vec2(position.x + this.subSpanX, position.y) ],
            [ new Vec2(position.x, position.y - this.subSpanY), new Vec2(position.x, position.y + this.subSpanY) ]
        ]

        this.view.drawLinesRaw(lines, "blue", 1);
    }

    /**
     * @brief 指定位置を有効な格子間隔へ丸める。
     * @param position 位置を表す二次元座標。
     * @return 取得・生成した二次元ベクトル。
     */
    snap(position : Vec2) : Vec2 {
        if(this.subSpanX == undefined || this.subSpanY == undefined){
            return position;
        }

        const x = Math.round(position.x / this.subSpanX) * this.subSpanX;
        const y = Math.round(position.y / this.subSpanY) * this.subSpanY;

        return new Vec2(x, y);
    }


}

console.log(`Loaded: view`);

/**
 * @brief 依存先の変更をたどり、必要な要素だけを再計算する。
 * @param shape 操作する作図要素。
 * @param changed 依存再計算の起点となる変更要素。
 */
export function recalc(shape : MathEntity, changed : Set<MathEntity>){
    const dependencies = shape.dependencies();
    for(const dep of dependencies){
        recalc(dep, changed);
    }

    if( isShape(shape) && dependencies.some(
        /**
         * @brief 条件を満たす要素があるか調べるための判定を行う。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => changed.has(x)) ){
        shape.calc();

        changed.add(shape);
    }
}
