/**
 * @file plane/ts/view.ts
 * @brief 作図の描画・座標変換・入力・undo/redoを管理する。図形の定義はshape.tsなどへ分離する。
 */
import { getPlayMode } from "./play_mode";
import type { Env } from "./env";
import { msg, PlayMode, unique, Vec2 } from "@i18n";
import { bgColor, fgColor } from "@layout";
import { Angle, DimensionLine, LengthSymbol } from "./dimension_symbol";
import { Angle__radius1Pix, defaultLineWidth, getModeColor, modeLineWidth, modePointRadius, Point__radiusPix } from "./display_settings";
import { LineKind, ShapeMode } from "./enums";
import { Motion } from "./geometry";
import { linear } from "./geometry_math";
import type { MathEntity } from "./json";
import { TextBlock } from "./json";
import type { Operation } from "./operation";
import { ClickShape } from "./operation";
import type { UndoData } from "./plane_util";
import type { RelationLog } from "./relation_history";
import { redoRelationLogs, undoRelationLogs } from "./relation_history";
import { getParallelLines, getPerpendicularLines, getPointsFromLine, initRelations } from "./relations";
import { AbstractLine, CircleArcEllipse, isShape, Point, Shape } from "./shape";
import { addToShapeHistory, clearShapeList, popShapeList, pushShapeList } from "./shape_history";
import { removeDiv } from "./text_block_context";
import { SelectionTool, StatementBuilder } from "./tool";
import { drawParallelMarks } from "./parallel_marks";
/**
 * @brief canvasと描画コンテキスト、および入力イベントの寿命を持つ基底。
 */
export abstract class AbstractCanvas {
    /**
     * @brief 図形を描画して入力を受けるcanvas要素。
     */
    canvas : HTMLCanvasElement;
    /**
     * @brief 二次元の描画命令を発行するcanvasコンテキスト。
     */
    ctx : CanvasRenderingContext2D;
    /**
     * @brief ポインターの直近の位置。単位は作図座標。
     */
    movePos : Vec2 = Vec2.zero();
    /**
     * @brief 現在処理するポインターの識別番号。
     */
    pointerId : number = NaN;
    /**
     * @brief 登録したイベントの解除をまとめる制御器。
     */
    protected listeners = new AbortController();
    /**
     * @brief このcanvasへ登録するイベントの終了シグナルを返す。
     * @return このcanvasへ登録するイベントの終了シグナル。
     */
    get eventSignal(): AbortSignal { return this.listeners.signal; }
    /**
     * @brief 終了処理が済んでいるかどうか。
     */
    protected disposed = false;

    /**
     * @brief AbstractCanvasの初期状態を、定義に必要な引数と参照から設定する。
     * @param env この対象が所属する作図環境。
     * @param canvas_html 描画先のcanvas要素。
     */
    constructor(
        /**
         * @brief この対象が所属する作図環境。
         */
         readonly env: Env, canvas_html : HTMLCanvasElement){
        this.canvas = canvas_html;
        this.ctx = this.canvas.getContext('2d')!; // Or 'webgl', 'webgl2'
        if (!this.ctx) {
            console.error("Canvas context not supported!");
        }

        this.canvas.addEventListener("pointerdown", this.pointerdown.bind(this), { signal: this.listeners.signal });
        this.canvas.addEventListener("pointermove", this.pointermove.bind(this), { signal: this.listeners.signal });
        this.canvas.addEventListener("pointerup"  ,
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             * @param ev この処理を起動したイベント。
             */
            async (ev:PointerEvent)=>{
            await this.pointerup(ev);
        }, { signal: this.listeners.signal });
    }

    /**
     * @brief canvasを破棄済みにし、登録した入力イベントを解除する。
     */
    dispose(): void {
        this.disposed = true;
        this.listeners.abort();
    }

    /**
     * @brief ポインター入力を作図座標へ変換する派生クラスの契約。
     * @param event 操作位置や入力内容を持つイベント。
     * @return 計算または生成した二次元ベクトル。
     */
    abstract getPositionInCanvas(event : MouseEvent) : Vec2;
    /**
     * @brief ポインターの押下を処理する派生クラスの契約。
     * @param ev この処理を起動したイベント。
     */
    abstract pointerdown(ev:PointerEvent) : void;
    /**
     * @brief ポインター移動を処理する派生クラスの契約。
     * @param ev この処理を起動したイベント。
     */
    abstract pointermove(ev:PointerEvent) : void;
    /**
     * @brief ポインター解放を処理する派生クラスの契約。
     * @param ev この処理を起動したイベント。
     */
    abstract pointerup(ev:PointerEvent) : Promise<void>;
    /**
     * @brief 表示領域に応じてcanvasの寸法を更新する派生クラスの契約。
     */
    abstract resizeCanvas() : void;
    /**
     * @brief 背景を描画し直す派生クラスの契約。
     */
    abstract repaint() : void;
    /**
     * @brief 作図状態を初期化する派生クラスの契約。
     */
    abstract clearCanvas() : void;
}

/**
 * @brief 一つのEnvの図形・操作記録・描画範囲を持つ作図ビュー。
 */
export class View extends AbstractCanvas {
    /**
     * @brief 次の描画処理のアニメーションフレーム番号。
     */
    private frameId?: number;

    /**
     * @brief イベントを解除し、予約したアニメーションフレームを取り消す。
     */
    override dispose(): void {
        super.dispose();
        if (this.frameId !== undefined) cancelAnimationFrame(this.frameId);
    }

    /**
     * @brief 対象を識別・表示する名前。
     */
    name  : string = "";
    /**
     * @brief 格子・座標軸・スナップを扱う補助処理。
     */
    grid : CanvasGrid;

    /**
     * @brief 作図の入力を順に並べた操作記録。
     */
    operations : Operation[] = [];
    /**
     * @brief 処理・関係の対象となる図形の並び。
     */
    shapes : MathEntity[] = [];
    /**
     * @brief undo・redoに使う幾何関係の変更履歴。
     */
    relationLogs : RelationLog[] = [];

    /**
     * @brief 取り消した操作・図形・関係変更をredo用に保持する。
     */
    undoStack : UndoData[] = [];

    /**
     * @brief 再計算の起点となる変更済みの数学的要素。
     */
    changed : Set<MathEntity> = new Set<MathEntity>();

    /**
     * @brief maxとは独立に保持する表示範囲の下限。
     */
    min! : Vec2;
    /**
     * @brief minとは独立に保持する表示範囲の上限。
     */
    max! : Vec2;

    /**
     * @brief 数式などの本文を次に配置する作図座標。
     */
    textBase : Vec2;
    /**
     * @brief 本文の配置に使う基準の縦座標。
     */
    textBaseY : number;

    /**
     * @brief 次のフレームで描画を更新する必要があるかどうか。
     */
    dirty : boolean = false;

    /**
     * @brief 指定した作図座標が、この図形を選択できる近傍かを判定する。
     * @param real_distance 作図座標系での距離。
     * @return 指定した作図座標が、この図形を選択できる近傍かを表す真偽値。
     */
    isNear(real_distance : number) : boolean {
        const pix_distance = this.toXPixScale(real_distance);
        return pix_distance < this.env.nearThreshold;
    }

    /**
     * @brief Viewの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param canvas 描画先のcanvas要素。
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

        this.textBaseY = max_y - 0.1 * span_y;
        this.textBase = new Vec2(min_x + 0.05 * span_x, this.textBaseY);

        env.view = this;

        this.resizeCanvas();
    }

    /**
     * @brief 定理・図形・操作・幾何関係などを初期化し、現在の作図を空にする。
     */
    clearCanvas() : void {
        this.env.drawingName = "";
        this.env.theoremBrowser?.reset();
        this.env.theoremStart?.reset();
        this.env.theoremSave?.reset();
        const all_shapes = this.allShapes();
        all_shapes.forEach(
            /**
             * @brief 表示切替の拡張点。
             * @param x 図形要素の処理対象。
             */
            x => x.hide());

        removeDiv(this.env);

        this.env.entity.Widget__maxId = 1;
        this.env.idMap.clear();

        this.operations = [];
        this.env.operationHistoryComplete = true;
        this.shapes = [];
        this.undoStack = [];
        this.changed.clear();
        this.env.entity.MathEntity__orderSet.clear();
        this.env.tempPoints = [];
        this.env.capturedShape = undefined;
        this.env.usedReasons.clear();
        this.env.textBlockEvent.clear();
        this.env.property.ShapesProperty__one = undefined;
        this.env.usedPropertyNames.clear();
        this.env.plane.property_block.clear();
        this.dirty = true;
        this.textBase.y = this.textBaseY;

        this.env.plane!.clearPlane();
        clearShapeList(this.env);

        initRelations(this.env);
    }

    /**
     * @brief 作図範囲を設定し、点と角の表示半径を作図座標へ換算する。
     * @param min 対象範囲の下限。
     * @param max 対象範囲の上限。
     */
    setMinMax(min : Vec2, max : Vec2){
        this.min = min;
        this.max = max;

        this.env.pointRadius  = this.fromXPixScale(Point__radiusPix);
        this.env.angleRadius = this.fromXPixScale(Angle__radius1Pix);
    }

    /**
     * @brief プレビューの逆変換と縦方向の反転を考慮し、入力を作図座標へ変換する。
     * @param event 操作位置や入力内容を持つイベント。
     * @return 計算または生成した二次元ベクトル。
     */
    getPositionInCanvas(event : MouseEvent) : Vec2 {
        const pixel = this.env.canvasPixelFromEvent?.(event);
        const flipped_y = this.canvas.clientHeight - (pixel?.y ?? event.offsetY);

        const x = linear(0, pixel?.x ?? event.offsetX, this.canvas.clientWidth , this.min.x, this.max.x);
        const y = linear(0, flipped_y , this.canvas.clientHeight, this.min.y, this.max.y);

        return new Vec2(x, y);
    }

    /**
     * @brief 横方向のピクセル距離を作図座標の距離へ変換する。
     * @param pix ピクセルで表した距離または座標。
     * @return 計算または取得した数値。
     */
    fromXPixScale(pix : number) : number {
        return(this.max.x - this.min.x) * (pix / this.canvas.clientWidth);
    }

    /**
     * @brief 縦方向のピクセル距離を作図座標の距離へ変換する。
     * @param pix ピクセルで表した距離または座標。
     * @return 計算または取得した数値。
     */
    fromYPixScale(pix : number) : number {
        return(this.max.y - this.min.y) * (pix / this.canvas.clientHeight);
    }

    /**
     * @brief ピクセルで表した二方向の距離を作図座標の距離へ変換する。
     * @param position 対象位置の二次元座標。
     * @return 計算または生成した二次元ベクトル。
     */
    fromPixScale(position : Vec2) : Vec2 {
        return new Vec2(this.fromXPixScale(position.x), this.fromYPixScale(position.y));
    }

    /**
     * @brief 横方向の作図座標の距離をピクセル距離へ変換する。
     * @param n 個数または範囲の大きさ。
     * @return ピクセルに換算した横方向の距離。
     */
    toXPixScale(n : number) : number {
        return this.canvas.clientWidth * n / (this.max.x - this.min.x);
    }

    /**
     * @brief 縦方向の作図座標の距離をピクセル距離へ変換する。
     * @param n 個数または範囲の大きさ。
     * @return ピクセルに換算した縦方向の距離。
     */
    toYPixScale(n : number) : number {
        return this.canvas.clientHeight * n / (this.max.y - this.min.y);
    }

    /**
     * @brief 作図の横座標をcanvas内のピクセル座標へ変換する。
     * @param x 演算または判定の対象となる数値。
     * @return canvas内のx座標。単位はピクセル。
     */
    toXPix(x : number) : number {
        const x_pix = linear(this.min.x, x, this.max.x, 0, this.canvas.clientWidth);
        return x_pix;
    }

    /**
     * @brief 作図の縦座標を、上下の向きを反転したcanvas内のピクセル座標へ変換する。
     * @param y 演算または判定の対象となる数値。
     * @return canvas内のy座標。単位はピクセル。
     */
    toYPix(y : number) : number {
        const pix_y = linear(this.min.y, y, this.max.y, 0, this.canvas.clientHeight);

        const flipped_y = this.canvas.clientHeight - pix_y;
        return flipped_y;
    }

    /**
     * @brief 作図の二次元座標をcanvas内のピクセル位置へ変換する。
     * @param position 対象位置の二次元座標。
     * @return 計算または生成した二次元ベクトル。
     */
    toPixPosition(position:Vec2) : Vec2 {
        const x_pix = this.toXPix(position.x);
        const y_pix = this.toYPix(position.y);

        return new Vec2(x_pix, y_pix);
    }

    /**
     * @brief 直下の要素からShapeを継承する図形だけを返す。
     * @return 処理対象の描画図形の配列。
     */
    getShapes() : Shape[] {
        return this.shapes.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 図形要素の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Shape) as Shape[];
    }

    /**
     * @brief 所有される要素も含む全体からShapeだけを返す。
     * @return 処理対象の描画図形の配列。
     */
    allRealShapes() : Shape[] {
        return this.allShapes().filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 図形要素の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Shape) as Shape[];
    }

    /**
     * @brief 直下の要素と所有される要素を集め、同じ参照の重複を除いて返す。
     * @return 処理対象の図形要素の配列。
     */
    allShapes() : MathEntity[] {
        const shapes : MathEntity[] = [];
        this.shapes.forEach(
            /**
             * @brief 自身と所有する数学的要素を指定配列へ追加する。
             * @param x 図形要素の処理対象。
             */
            x => x.getAllShapes(shapes));

        const unique_shapes = unique(shapes);

        return unique_shapes;
    }

    /**
     * @brief 全要素の強調とポインター重なりを解除し、再描画を要求する。
     */
    resetMode(){
        this.allShapes().forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param x 図形要素の処理対象。
             */
            x =>{ x.setMode(ShapeMode.none); x.isOver = false; });
        this.dirty = true;
    }

    /**
     * @brief 変更がある場合に背景・格子・図形・操作中の表示を描き、次の描画を予約する。
     */
    drawShapes(){
        if (this.disposed) return;
        if(this.dirty){
            this.dirty = false;

            // msg("redraw");

            this.repaint();
            this.env.entity.Polygon__colorIndex = 0;

            this.grid.showGrid(this.env.plane!.show_axis.checked(), this.env.plane!.show_grid.checked());

            const shapes = this.allRealShapes();
            const visible_shapes = shapes.filter(
                /**
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param x 図形の処理対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x.visible);

            if(getPlayMode(this.env) != PlayMode.stop || ! this.env.plane!.editMode){

                visible_shapes.forEach(
                    /**
                     * @brief この図形の表示内容を作図ビューへ描画する。
                     * @param c 処理対象の図形。
                     */
                    c => c.draw());
            }
            else{

                shapes.forEach(
                    /**
                     * @brief この図形の表示内容を作図ビューへ描画する。
                     * @param c 処理対象の図形。
                     */
                    c => c.draw());
            }

            visible_shapes.filter(
                /**
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param x 図形の処理対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x =>  x.mode != ShapeMode.none).forEach(
                /**
                 * @brief この図形の表示内容を作図ビューへ描画する。
                 * @param c 処理対象の図形。
                 */
                c => c.draw());

            // 支持線や寸法記号の再描画で消えないよう、平行記号は通常図形の後へ重ねる。
            drawParallelMarks(this.env);

            this.env.tool.Builder__tool!.drawTool(this);

            if(this.env.plane!.snap_to_grid.checked()){
                this.grid.showPointer();
            }
        }

        this.frameId = window.requestAnimationFrame(this.drawShapes.bind(this));
    }

    /**
     * @brief 読み取り専用・定理入力・ツール状態に応じてクリックを処理し、必要な操作を記録する。
     * @param event 操作位置や入力内容を持つイベント。
     */
    async click(event : MouseEvent){
        msg("click");
        let position = this.getPositionInCanvas(event);
        if(this.env.plane!.snap_to_grid.checked() && !this.env.theoremCorrespondence && !this.env.readOnly){
            position = this.grid.snap(position);
        }

        const correspondence = this.env.theoremCorrespondence;
        if (correspondence && this.env.tool.Builder__tool === correspondence) {
            await correspondence.click(this, position, this.getShape(position));
            this.dirty = true;
            return;
        }
        if (this.env.readOnly) return;

        if (!this.env.theoremStart?.isEditing) this.env.tempPoints = [];
        const shape = this.getShape(position);
        // 主張の対象選択は、作図の操作履歴や前のツールの途中状態を変更しない。
        if (this.env.theoremStart?.isEditing) {
            await this.env.tool.Builder__tool!.click(this, position, shape);
            this.dirty = true;
            return;
        }

        if(this.env.tool.Builder__tool instanceof SelectionTool){
            if(shape instanceof Point){

                const click_shape = this.operations.find(
                    /**
                     * @brief 検索条件に一致する要素を判定する。
                     * @param x 1番目の比較・演算対象。
                     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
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

        this.dirty = true;
    }

    /**
     * @brief 編集可能な場合だけ図形を探し、現在のツールへダブルクリックを渡す。
     * @param event 操作位置や入力内容を持つイベント。
     */
    async dblclick(event : MouseEvent){
        if (this.env.readOnly || this.env.theoremCorrespondence) return;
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
                     * @brief 内部の集合が指定値を含むかを返す。
                     * @param x 1番目の比較・演算対象。
                     * @return 内部の集合が指定値を含むかを表す真偽値。
                     */
                    x => x.has(shape));
                if(length_symbols != undefined){
                    Array.from(length_symbols.values()).forEach(
                        /**
                         * @brief 選択・依存・対象などの表示モードを設定する。
                         * @param x 寸法記号の処理対象。
                         */
                        x => x.setMode(ShapeMode.depend));
                    this.dirty = true;
                }
            }
            else if(shape instanceof Angle){
                const angles = Array.from(this.env.relations.supplementaryAngles.flat()).find(
                    /**
                     * @brief 内部の集合が指定値を含むかを返す。
                     * @param x 1番目の比較・演算対象。
                     * @return 内部の集合が指定値を含むかを表す真偽値。
                     */
                    x => x.has(shape));
                if(angles != undefined){
                    this.resetMode();
                    angles.forEach(
                        /**
                         * @brief 選択・依存・対象などの表示モードを設定する。
                         * @param x 角の処理対象。
                         */
                        x => x.setMode(ShapeMode.depend));
                    this.dirty = true;
                }
            }
            else if(shape instanceof AbstractLine){
                const points = getPointsFromLine(this.env, shape);
                points.forEach(
                    /**
                     * @brief 選択・依存・対象などの表示モードを設定する。
                     * @param x 点の処理対象。
                     */
                    x => x.setMode(ShapeMode.depend));

                const parallel_lines = getParallelLines(this.env, shape);
                if(parallel_lines != undefined){
                    parallel_lines.forEach(
                        /**
                         * @brief 選択・依存・対象などの表示モードを設定する。
                         * @param x 直線の処理対象。
                         */
                        x => x.setMode(ShapeMode.target));
                }

                const perpendicular_lines = getPerpendicularLines(this.env, shape);
                if(perpendicular_lines != undefined){
                    perpendicular_lines.forEach(
                        /**
                         * @brief 選択・依存・対象などの表示モードを設定する。
                         * @param x 直線の処理対象。
                         */
                        x => x.setMode(ShapeMode.depend));
                }
            }

            shape.setMode(ShapeMode.target);
        }

        this.dirty = true;
    }


    /**
     * @brief 編集可能な左ボタン入力で、スナップと図形のドラッグ開始を処理する。
     * @param event 操作位置や入力内容を持つイベント。
     */
    pointerdown(event : PointerEvent) : void {
        if (this.env.readOnly || this.env.theoremCorrespondence) return;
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
     * @brief スナップ・図形のドラッグ・ポインターの重なり・ツールの仮表示を更新する。
     * @param event 操作位置や入力内容を持つイベント。
     */
    pointermove(event : PointerEvent) : void {
        // タッチによる画面スクロールを止める
        event.preventDefault();

        let position = this.getPositionInCanvas(event);
        if(this.env.plane!.snap_to_grid.checked() && !this.env.theoremCorrespondence && !this.env.readOnly){
            position = this.grid.snap(position);
        }

        const shapes = this.allShapes().concat(this.env.tool.Builder__tool!.pendingShapes());

        const old_near_shape = shapes.find(
            /**
             * @brief 検索条件に一致する要素を判定する。
             * @param x 図形要素の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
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
     * @brief 編集可能な左ボタン入力で、ドラッグを終了してツールへ解放を通知する。
     * @param event 操作位置や入力内容を持つイベント。
     */
    async pointerup(event : PointerEvent) : Promise<void> {
        if (this.env.readOnly || this.env.theoremCorrespondence) return;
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
     * @brief ホイール位置を基準に表示範囲を拡大・縮小する。
     * @param event 操作位置や入力内容を持つイベント。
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

        this.allRealShapes().forEach(
            /**
             * @brief 名前表示の位置更新の拡張点。
             * @param x 図形の処理対象。
             */
            x => x.updateCaption());

        this.env.view!.dirty = true;
    }

    /**
     * @brief CSS上の寸法にcanvasを合わせ、文字位置と描画を更新する。
     */
    resizeCanvas() : void {
        this.canvas.width  = this.canvas.clientWidth;
        this.canvas.height = this.canvas.clientHeight;

        this.updateTextBlockPositions();
        this.dirty = true;

        msg(`resize: w:${this.canvas.width} h:${this.canvas.height} max:${this.max}`);
    }

    /**
     * @brief 同じEnvの操作だけを追加し、redo用の退避内容を消去する。
     * @param operation 実行または記録する操作。
     */
    addOperation(operation : Operation){
        if (operation.env !== this.env) throw new Error("Operation belongs to another environment.");
        this.undoStack = [];
        this.operations.push(operation);
    }

    /**
     * @brief 同じEnvの図形だけを追加し、順序と履歴表示を設定する。
     * @param shape 処理対象の図形。
     */
    addShape(shape : MathEntity){
        if (shape.env !== this.env) throw new Error("Shape belongs to another environment.");
        this.undoStack = [];
        this.shapes.push(shape);
        shape.setOrder();
        addToShapeHistory(this.env, shape);
    }

    /**
     * @brief 既存・作成中の図形から近傍の対象を探す。点を優先する。
     * @param position 対象位置の二次元座標。
     * @return 処理対象の描画図形。取得・生成できない場合はundefined。
     */
    getShape(position : Vec2) : Shape | undefined {
        const shapes = this.allRealShapes().concat(this.env.tool.Builder__tool!.pendingShapes());
        const point = shapes.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 図形の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Point).find(
            /**
             * @brief 指定した作図座標が、この図形を選択できる近傍かを判定する。
             * @param x 点の処理対象。
             * @return 指定した作図座標が、この図形を選択できる近傍かを表す真偽値。
             */
            x => x.isNear(position));
        if(point != undefined){
            return point;
        }

        const symbol = shapes.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 図形の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof LengthSymbol).find(
            /**
             * @brief 指定した作図座標が、この図形を選択できる近傍かを判定する。
             * @param x 寸法記号の処理対象。
             * @return 指定した作図座標が、この図形を選択できる近傍かを表す真偽値。
             */
            x => x.isNear(position));
        if(symbol != undefined){
            return symbol;
        }

        const angle = shapes.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 図形の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Angle).find(
            /**
             * @brief 指定した作図座標が、この図形を選択できる近傍かを判定する。
             * @param x 角の処理対象。
             * @return 指定した作図座標が、この図形を選択できる近傍かを表す真偽値。
             */
            x => x.isNear(position));
        if(angle != undefined){
            return angle;
        }

        const line = shapes.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 図形の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof AbstractLine).find(
            /**
             * @brief 指定した作図座標が、この図形を選択できる近傍かを判定する。
             * @param x 直線の処理対象。
             * @return 指定した作図座標が、この図形を選択できる近傍かを表す真偽値。
             */
            x => x.isNear(position));
        if(line != undefined){
            return line;
        }

        const circle = shapes.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 図形の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof CircleArcEllipse).find(
            /**
             * @brief 近傍判定の拡張点。
             * @param x 1番目の比較・演算対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.isNear(position));
        return circle;
    }

    /**
     * @brief 点の所属先への補正と、変更に依存する図形の再計算を行う。
     */
    updateShapes(){
        for(const shape of this.getShapes()){
            let shapes : MathEntity[] = [];

            shape.getAllShapes(shapes);

            const points = shapes.filter(
                /**
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param x 図形要素の処理対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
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
     * @brief 点・寸法線の名前と独立した文字ブロックの画面位置を更新する。
     */
    updateTextBlockPositions(){
        const shapes = this.allShapes();

        const parents = shapes.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 図形要素の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => (x instanceof Point || x instanceof DimensionLine) && x.caption != undefined) as (Point | DimensionLine)[];
        parents.forEach(
            /**
             * @brief 点の名前表示と、その表示位置を更新する。
             * @param x 1番目の比較・演算対象。
             */
            x => x.updateCaption());

        const text_blocks = this.shapes.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 図形要素の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof TextBlock) as TextBlock[];
        text_blocks.forEach(
            /**
             * @brief 保持するオフセットを作図座標としてDOM上の位置へ反映する。
             * @param x 1番目の比較・演算対象。
             */
            x => x.updateTextPosition());
    }

    /**
     * @brief 記録したまとまりまで操作・図形・関係変更を戻し、redo用に退避する。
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
        }

        // 全Undoでも集合を初期化しない。Redoのログが参照する集合を維持する。
        undoRelationLogs(undoData.relationLogs);
        undoData.shapes.forEach(
            /**
             * @brief 表示切替の拡張点。
             * @param x 図形要素の処理対象。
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
     * @brief 退避した関係・操作・図形を戻し、画面と履歴を更新する。
     */
    async redo(){
        if(this.undoStack.length == 0){
            return;
        }

        const undoData = this.undoStack.pop()!;

        redoRelationLogs(undoData.relationLogs);
        this.operations.push(... undoData.operations);
        this.shapes.push(... undoData.shapes);
        this.relationLogs.push(... undoData.relationLogs);

        undoData.shapes.forEach(
            /**
             * @brief 表示切替の拡張点。
             * @param x 図形要素の処理対象。
             */
            x => x.show());

        undoData.historyUIs.forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param x 1番目の比較・演算対象。
             */
            x => pushShapeList(this.env, x));

        this.dirty = true;
    }

    /**
     * @brief 後から追加したMotionから逆順に属性値を元へ戻す。
     */
    restoreView(){
        const motions = this.shapes.filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 図形要素の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Motion) as Motion[];
        motions.reverse().forEach(
            /**
             * @brief 記録した属性変更を逆順で元へ戻す。
             * @param x 1番目の比較・演算対象。
             */
            x => x.restorePropertyChanges());
    }

    /**
     * @brief 図形の強調状態または既定値から描画色と線幅を返す。
     * @param shape 処理対象の図形。
     * @return 処理結果を定義された順序で格納した組。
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
     * @brief canvas自身の寸法を使い、全体を背景色で塗る。
     */
    repaint() : void {
        this.ctx.fillStyle = bgColor;
        // CSSの画面回転後の外接矩形ではなく、canvas自体の寸法で消去する。
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }

    /**
     * @brief 二点をピクセルへ変換し、指定色と線幅の線分を描く。
     * @param p1 一つ目の座標。
     * @param p2 二つ目の座標。
     * @param color 描画に使用する色。
     * @param line_width 描画する線の幅。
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
     * @brief 図形の表示属性を使い、二点の間の線分を描く。
     * @param shape 処理対象の図形。
     * @param p1 一つ目の座標。
     * @param p2 二つ目の座標。
     */
    drawLine(shape : Shape | undefined, p1 : Vec2, p2 : Vec2){
        const [color, line_width] = this.getAttributes(shape);
        this.drawLineRaw(p1, p2, color, line_width);
    }

    /**
     * @brief 直線・半直線・線分の種類に応じて描画する両端を決める。
     * @param line 処理対象の直線。
     * @param pointB 二つ目の点。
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
     * @brief 位置列をピクセルへ変換し、輪郭または半透明の内部を描く。
     * @param positions 対象の座標の並び。
     * @param color 描画に使用する色。
     * @param line_width 描画する線の幅。
     * @param fill 輪郭の内側を塗りつぶすかどうか。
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
     * @brief 図形の表示属性を使い、位置列の多角形を描く。
     * @param shape 処理対象の図形。
     * @param positions 対象の座標の並び。
     */
    drawPolygon(shape : Shape, positions : Vec2[]){
        const [color, line_width] = this.getAttributes(shape);
        this.drawPolygonRaw(positions, color, line_width);
    }

    /**
     * @brief 選択済みの頂点と辺を指定の強調モードで描く。
     * @param points 対象の点を順に並べた配列。
     * @param mode 図形の選択・強調表示の状態。
     */
    drawPartialPolygon(points : Point[], mode : ShapeMode){
        const color = getModeColor(mode);
        const radius = modePointRadius(this.env, mode);

        const positions = points.map(
            /**
             * @brief 対象の位置を取り出す。
             * @param x 点の処理対象。
             * @return 計算または生成した二次元ベクトル。
             */
            x => x.position);
        positions.forEach(
            /**
             * @brief 指定色と線幅で一周分の円弧を描く。
             * @param x 1番目の比較・演算対象。
             */
            x => this.env.view!.drawCircleRaw(x, radius, color));

        const line_width = modeLineWidth(mode);
        this.env.view!.drawPolygonRaw(positions, color, line_width);
    }

    /**
     * @brief 二点の組の列を、指定色と線幅でそれぞれ描く。
     * @param lines 処理対象の直線の並び。
     * @param color 描画に使用する色。
     * @param line_width 描画する線の幅。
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
     * @brief 上下反転を考慮し、中心・半径・ラジアン角から円弧を描く。
     * @param center 円または回転の中心。
     * @param radius 円または円弧の半径。
     * @param start_angle 開始角。単位はラジアン。
     * @param end_angle 終了角。単位はラジアン。
     * @param color 描画に使用する色。
     * @param line_width 描画する線の幅。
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
     * @brief 指定色と線幅で一周分の円弧を描く。
     * @param center 円または回転の中心。
     * @param radius 円または円弧の半径。
     * @param color 描画に使用する色。
     * @param line_width 描画する線の幅。
     */
    drawCircleRaw(center : Vec2, radius : number, color : string, line_width? : number){
        this.drawArcRaw(center, radius, 0, 2 * Math.PI, color, line_width)
    }

    /**
     * @brief 図形の表示属性を使い、指定角度の円弧を描く。
     * @param shape 処理対象の図形。
     * @param center 円または回転の中心。
     * @param radius 円または円弧の半径。
     * @param start_angle 開始角。単位はラジアン。
     * @param end_angle 終了角。単位はラジアン。
     */
    drawArc(shape : Shape, center : Vec2, radius : number, start_angle : number, end_angle : number){
        const [color, line_width] = this.getAttributes(shape);
        this.drawArcRaw(center, radius, start_angle, end_angle, color, line_width)
    }

    /**
     * @brief 図形の表示属性を使い、円周全体を描く。
     * @param shape 処理対象の図形。
     * @param center 円または回転の中心。
     * @param radius 円または円弧の半径。
     */
    drawCircle(shape : Shape, center : Vec2, radius : number){
        this.drawArc(shape, center, radius, 0, 2 * Math.PI)
    }

    /**
     * @brief 中心・二方向の半径・回転角をcanvasへ渡して楕円を描く。
     * @param center 円または回転の中心。
     * @param radius_x 楕円の横軸方向の半径。
     * @param radius_y 楕円の縦軸方向の半径。
     * @param rotation 楕円の回転角。単位はラジアン。
     * @param color 描画に使用する色。
     * @param line_width 描画する線の幅。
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
     * @brief 指定の作図座標へ、指定色の文字列を描く。
     * @param position 対象位置の二次元座標。
     * @param text 処理対象の文字列。
     * @param color 描画に使用する色。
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
     * @brief 二点を含む矩形を、図形または既定の描画属性で描く。
     * @param shape 処理対象の図形。
     * @param p1 一つ目の座標。
     * @param p2 二つ目の座標。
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
 * @brief 作図範囲に応じた格子・座標軸とスナップ位置を扱う。
 */
class CanvasGrid {
    /**
     * @brief この対象が属する作図環境を返す。
     * @return この対象が属する作図環境。
     */
    get env(): Env { return this.view.env; }

    /**
     * @brief 図形の表示と座標変換を担当する作図ビュー。
     */
    view : View;
    /**
     * @brief 横方向の細かい格子・スナップの間隔。
     */
    subSpanX : number | undefined;
    /**
     * @brief 縦方向の細かい格子・スナップの間隔。
     */
    subSpanY : number | undefined;
    /**
     * @brief 最寄りの格子点へ丸めた現在位置。
     */
    snapPosition : Vec2 = Vec2.zero();

    /**
     * @brief CanvasGridの初期状態を、定義に必要な引数と参照から設定する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    constructor(view : View){
        this.view = view;
    }

    /**
     * @brief 表示範囲と画面寸法から一軸の格子間隔を決め、格子・軸・目盛りを描く。
     * @param axis 描画する座標軸の名前。
     * @param show_grid グリッドを表示するかどうか。
     * @param show_axis 座標軸を表示するかどうか。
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
     * @brief 指定された格子・座標軸を両方向へ描く。
     * @param show_grid グリッドを表示するかどうか。
     * @param show_axis 座標軸を表示するかどうか。
     */
    showGrid(show_grid : boolean, show_axis : boolean){
        if(show_grid || show_axis){
            this.drawGridAxis("X", show_grid, show_axis);
            this.drawGridAxis("Y", show_grid, show_axis);
        }
    }

    /**
     * @brief 現在の移動位置を格子へ丸め、スナップ位置を保持する。
     */
    setSnapPosition(){
        if(isNaN(this.view.movePos.x) || this.subSpanX == undefined || this.subSpanY == undefined){
            return;
        }

        this.snapPosition = this.snap(this.view.movePos);
    }

    /**
     * @brief 現在のスナップ位置に十字の補助表示を描く。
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
     * @brief 格子間隔が決まっていれば最寄りの格子点へ丸める。未設定なら元の位置。
     * @param position 対象位置の二次元座標。
     * @return 計算または生成した二次元ベクトル。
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
 * @brief 依存先を先にたどり、変更された要素に依存する図形を再計算する。
 * @param shape 処理対象の図形。
 * @param changed 再計算や表示更新が必要な図形の集合。
 */
export function recalc(shape : MathEntity, changed : Set<MathEntity>){
    const dependencies = shape.dependencies();
    for(const dep of dependencies){
        recalc(dep, changed);
    }

    if( isShape(shape) && dependencies.some(
        /**
         * @brief 条件に一致する要素があるかを判定する。
         * @param x 図形要素の処理対象。
         * @return 条件に一致する要素があるかを表す真偽値。
         */
        x => changed.has(x)) ){
        shape.calc();

        changed.add(shape);
    }
}
