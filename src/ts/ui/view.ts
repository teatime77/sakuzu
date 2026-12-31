/**
 * @file src/ts/ui/view.ts
 * @brief Canvasの座標変換・描画・近傍選択・入力と、操作履歴・再計算を管理する。
 */
import type { Env } from "../core/env";
import { msg, PlayMode, t, unique, Vec2 } from "@i18n";
import { Angle, LengthSymbol } from "../entities/dimension_symbol";
import { isPseudoEquation, PseudoEquation } from "../deduction/pseudo_equation";
import { ANGLE_RADIUS_PX, bgColor, defaultLineWidth, fgColor, getModeColor, modeLineWidth, modePointRadius, POINT_RADIUS_PX } from "../core/display_settings";
import { LineKind, ShapeMode } from "../core/enums";
import { linear } from "../core/geometry_math";
import type { MathEntity } from "../core/entity_base";
import type { Operation } from "../interaction/operation";
import { ClickShape } from "../interaction/operation";
import type { RelationLog } from "../relations/relation_history";
import { getParallelLines, getPerpendicularLines, getPointsFromLine, hasContradiction, initRelations } from "../relations/relations";
import { CircleArc } from "../entities/circle";
import { AbstractLine } from "../entities/line";
import { Polygon } from "../entities/polygon";
import { Point, Shape } from "../entities/shape";
import { CanvasGrid } from "./canvas_grid";
import { addToShapeHistory, clearShapeList, popShapeList, pushShapeList } from "./shape_history";
import { SelectionTool } from "../interaction/tool";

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
    historyUIs   : HTMLElement[] = [];
}

/**
 * @brief 一つの作図の描画・入力・履歴を表す。
 * @details 図形はY軸が上向きの作図座標、CanvasとポインターはY軸が下向きのpx座標を使う。canvas_coordinates.tsで相互変換し、geometry_math.tsへは作図座標を渡す。
 */
export class View {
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
    get eventSignal(): AbortSignal {
        return this.listeners.signal;
    }
    /**
     * @brief 破棄が始まった後はtrue。
     */
    protected disposed = false;
    /**
     * @brief 取消に使う描画フレーム要求のID。
     */
    private frameId?: number;

    /**
     * @brief 所有するイベント・表示更新・資源を終了する。
     */
    dispose(): void {
        this.disposed = true;
        this.listeners.abort();
        if (this.frameId !== undefined) {
            cancelAnimationFrame(this.frameId);
        }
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
    constructor(readonly env: Env, canvas : HTMLCanvasElement){
        this.canvas = canvas;
        this.ctx = this.canvas.getContext("2d")!;
        if (!this.ctx) {
            console.error("Canvas context not supported!");
        }

        this.canvas.addEventListener("pointerdown", this.pointerdown.bind(this), { signal: this.listeners.signal });
        this.canvas.addEventListener("pointermove", this.pointermove.bind(this), { signal: this.listeners.signal });
        this.canvas.addEventListener("pointerup",
            /**
             * @brief pointerupイベントを受け取り、対応する状態・表示を更新する。
             * @param ev ブラウザーから届いたイベント。
             */
            async (ev: PointerEvent) => {
                await this.pointerup(ev);
            }, { signal: this.listeners.signal });

        this.canvas.innerHTML = "";

        this.movePos = Vec2.fromXY(NaN, NaN);

        this.grid = new CanvasGrid(this);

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

        this.setMinMax(new Vec2(min_x, min_y), new Vec2(max_x, max_y));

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

        this.env.entity.maxWidgetId = 1;
        this.env.idMap.clear();

        this.operations = [];
        this.shapes = [];
        this.undoStack = [];
        this.changed.clear();
        this.env.entity.orderSet.clear();
        this.env.tempPoints = [];
        this.env.capturedShape = undefined;
        this.env.usedReasons.clear();
        this.env.theorem.startOperationIndex = undefined;
        this.env.theorem.conclusionShapes.clear();
        if(!this.env.caseTree.isSwitching && !this.env.playback.isPlaying){
            this.env.caseTree.reset();
        }
        this.dirty = true;

        this.env.plane!.clearPlane();
        this.env.plane!.setSelectedLineKind(undefined);
        this.env.plane!.setTheoremStartActive(false);
        this.env.plane!.setTheoremFinishActive(false);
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

        this.env.pointRadius  = this.fromXPixScale(POINT_RADIUS_PX);
        this.env.angleRadius = this.fromXPixScale(ANGLE_RADIUS_PX);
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
        this.env.entity.polygonColorIndex = 0;

        this.grid.showGrid(this.env.plane!.show_grid.checked, this.env.plane!.show_axis.checked);

        const shapes = this.allRealShapes();
        const visible_shapes = shapes.filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.visible);

        const showAll = this.env.getPlayMode() == PlayMode.stop && this.env.plane!.editMode;
        const main_shapes = showAll ? shapes : visible_shapes;
        const all_cards = this.allShapes().filter(
            /**
             * @brief 疑似数式カードのみを残す。
             * @param x 判定対象の作図要素。
             * @return 疑似数式カードならtrue。
             */
            x => isPseudoEquation(x)) as PseudoEquation[];
        const card_shapes = showAll
            ? all_cards
            : all_cards.filter(
                /**
                 * @brief 表示中の疑似数式カードのみを残す。
                 * @param x 判定対象のカード。
                 * @return 表示中であればtrue。
                 */
                x => x.visible);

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

        this.env.tool.current!.drawTool(this);

        // 疑似数式カードはキャンバス左側の最前面に描画する。
        card_shapes.forEach(
            /**
             * @brief 各疑似数式カードを描画する。
             * @param c 描画対象のカード。
             */
            c => c.draw());

        if(this.env.plane!.snap_to_grid.checked){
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

        if(this.env.plane!.snap_to_grid.checked){
            position = this.grid.snap(position);
        }

        this.env.tempPoints = [];
        const shape = this.getShape(position);


        if(this.env.tool.current instanceof SelectionTool){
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

            await this.env.tool.current.click(this, position, shape);
        }
        else{
            this.addOperation(new ClickShape(this.env, position, (shape != undefined ? shape.id : undefined)));
            await this.env.tool.current!.click(this, position, shape);
        }

        // 場合分け中の葉ノードで大小関係と等号の矛盾が検出された場合は自動で棄却する。
        if(this.env.caseTree.hasBranches() && this.env.caseTree.current.status == "open" && hasContradiction(this.env)){
            this.env.caseTree.setNodeStatus(this.env.caseTree.current, "rejected");
            this.env.showPrompt(t("prompt.caseRejected"));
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

        if(this.env.tool.current instanceof SelectionTool){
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
        if(this.env.plane!.snap_to_grid.checked){
            position = this.grid.snap(position);
        }

        const shape = this.getShape(position);

        this.env.tool.current!.pointerdown(event, this, position, shape);
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param event 通知された入力イベント。
     */
    pointermove(event : PointerEvent) : void {
        // タッチによる画面スクロールを止める
        event.preventDefault();

        let position = this.getPositionInCanvas(event);
        if(this.env.plane!.snap_to_grid.checked){
            position = this.grid.snap(position);
        }

        const shapes = this.allShapes().concat(this.env.tool.current!.pendingShapes());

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
        this.env.tool.current!.pointermove(event, this, position, shape);

        this.movePos = position;

        if(this.env.plane!.snap_to_grid.checked){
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
        if(this.env.plane!.snap_to_grid.checked){
            position = this.grid.snap(position);
        }

        const shape = this.getShape(position);
        this.env.tool.current!.pointerup(event, this, position, shape);
    }

    /**
     * @brief ポインター位置を基準として表示範囲を拡大・縮小する。
     * @param event 通知された入力イベント。
     */
    wheel(event : WheelEvent){
        event.preventDefault();

        let position = this.getPositionInCanvas(event);
        if(this.env.plane!.snap_to_grid.checked){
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
     * @brief 表示領域に合わせてCanvas寸法と等方座標スケールを更新する。
     */
    resizeCanvas() : void {
        const oldW = this.canvas.width;
        const oldH = this.canvas.height;
        const newW = this.canvas.clientWidth;
        const newH = this.canvas.clientHeight;

        this.canvas.width  = newW;
        this.canvas.height = newH;

        if (newW > 0 && newH > 0 && this.min != undefined && this.max != undefined) {
            const oldSpanX = this.max.x - this.min.x;
            const oldSpanY = this.max.y - this.min.y;
            const isSizeChanged = oldW !== newW || oldH !== newH;
            const isAnisotropic = Math.abs((oldSpanX / newW) - (oldSpanY / newH)) > 1e-9;

            if (isSizeChanged || isAnisotropic) {
                const unitsPerPix = oldH > 0 && oldSpanY > 0 ? oldSpanY / oldH : 0.01;
                const cx = (this.min.x + this.max.x) * 0.5;
                const cy = (this.min.y + this.max.y) * 0.5;
                const newSpanX = unitsPerPix * newW;
                const newSpanY = unitsPerPix * newH;
                this.setMinMax(
                    new Vec2(cx - newSpanX * 0.5, cy - newSpanY * 0.5),
                    new Vec2(cx + newSpanX * 0.5, cy + newSpanY * 0.5)
                );
            }
        }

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
    getShape(position : Vec2) : MathEntity | undefined {
        const allCards = this.allShapes().filter(
            /**
             * @brief 疑似数式カードのみを残す。
             * @param x 判定対象の作図要素。
             * @return PseudoEquationであればtrue。
             */
            x => x instanceof PseudoEquation) as PseudoEquation[];
        const cards = this.env.plane!.editMode
            ? allCards
            : allCards.filter(
                /**
                 * @brief 表示中のカードのみを残す。
                 * @param x 判定対象のカード。
                 * @return 表示中であればtrue。
                 */
                x => x.visible);
        const pseudo_eq = cards.find(
            /**
             * @brief 指定座標がカード枠内にあるか調べる。
             * @param x 判定対象のカード。
             * @return 枠内であればtrue。
             */
            x => x.isNear(position));
        if(pseudo_eq != undefined){
            return pseudo_eq;
        }

        const all = this.allRealShapes().concat(this.env.tool.current!.pendingShapes());
        const shapes = this.env.plane!.editMode
            ? all
            : all.filter(
                /**
                 * @brief 表示中の図形のみを残す。
                 * @param x 判定対象の図形。
                 * @return 表示中であればtrue。
                 */
                x => x.visible);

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
            x => x instanceof CircleArc).find(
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
        for(const shape of this.shapes){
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

    if(dependencies.some(
        /**
         * @brief 条件を満たす要素があるか調べるための判定を行う。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => changed.has(x))){
        shape.calc();

        changed.add(shape);
    }
}
