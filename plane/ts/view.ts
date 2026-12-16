/**
 * 作図の描画・座標変換・入力・undo/redoを管理する。図形の定義はshape.tsなどへ分離する。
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
 * canvasと描画コンテキスト、および入力イベントの寿命を持つ基底。
 */
export abstract class AbstractCanvas {
    /**
     * 図形を描画して入力を受けるcanvas要素。
     */
    canvas : HTMLCanvasElement;
    /**
     * 二次元の描画命令を発行するcanvasコンテキスト。
     */
    ctx : CanvasRenderingContext2D;
    /**
     * ポインターの直近の位置。単位は作図座標。
     */
    movePos : Vec2 = Vec2.zero();
    /**
     * 現在処理するポインターの識別番号。
     */
    pointerId : number = NaN;
    /**
     * 登録したイベントの解除をまとめる制御器。
     */
    protected listeners = new AbortController();
    /**
     * このcanvasへ登録するイベントの終了シグナルを返す。
     */
    get eventSignal(): AbortSignal { return this.listeners.signal; }
    /**
     * 終了処理が済んでいるかどうか。
     */
    protected disposed = false;

    /**
     * AbstractCanvasの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** この対象が所属する作図環境。 */ readonly env: Env, canvas_html : HTMLCanvasElement){
        this.canvas = canvas_html;
        this.ctx = this.canvas.getContext('2d')!; // Or 'webgl', 'webgl2'
        if (!this.ctx) {
            console.error("Canvas context not supported!");
        }

        this.canvas.addEventListener("pointerdown", this.pointerdown.bind(this), { signal: this.listeners.signal });
        this.canvas.addEventListener("pointermove", this.pointermove.bind(this), { signal: this.listeners.signal });
        this.canvas.addEventListener("pointerup"  , async (ev:PointerEvent)=>{
            await this.pointerup(ev);
        }, { signal: this.listeners.signal });
    }

    /**
     * canvasを破棄済みにし、登録した入力イベントを解除する。
     */
    dispose(): void {
        this.disposed = true;
        this.listeners.abort();
    }

    /**
     * ポインター入力を作図座標へ変換する派生クラスの契約。
     */
    abstract getPositionInCanvas(event : MouseEvent) : Vec2;
    /**
     * ポインターの押下を処理する派生クラスの契約。
     */
    abstract pointerdown(ev:PointerEvent) : void;
    /**
     * ポインター移動を処理する派生クラスの契約。
     */
    abstract pointermove(ev:PointerEvent) : void;
    /**
     * ポインター解放を処理する派生クラスの契約。
     */
    abstract pointerup(ev:PointerEvent) : Promise<void>;
    /**
     * 表示領域に応じてcanvasの寸法を更新する派生クラスの契約。
     */
    abstract resizeCanvas() : void;
    /**
     * 背景を描画し直す派生クラスの契約。
     */
    abstract repaint() : void;
    /**
     * 作図状態を初期化する派生クラスの契約。
     */
    abstract clearCanvas() : void;
}

/**
 * 一つのEnvの図形・操作記録・描画範囲を持つ作図ビュー。
 */
export class View extends AbstractCanvas {
    /**
     * 次の描画処理のアニメーションフレーム番号。
     */
    private frameId?: number;

    /**
     * イベントを解除し、予約したアニメーションフレームを取り消す。
     */
    override dispose(): void {
        super.dispose();
        if (this.frameId !== undefined) cancelAnimationFrame(this.frameId);
    }

    /**
     * 対象を識別・表示する名前。
     */
    name  : string = "";
    /**
     * 格子・座標軸・スナップを扱う補助処理。
     */
    grid : CanvasGrid;

    /**
     * 作図の入力を順に並べた操作記録。
     */
    operations : Operation[] = [];
    /**
     * 処理・関係の対象となる図形の並び。
     */
    shapes : MathEntity[] = [];
    /**
     * undo・redoに使う幾何関係の変更履歴。
     */
    relationLogs : RelationLog[] = [];

    /**
     * 取り消した操作・図形・関係変更をredo用に保持する。
     */
    undoStack : UndoData[] = [];

    /**
     * 再計算の起点となる変更済みの数学的要素。
     */
    changed : Set<MathEntity> = new Set<MathEntity>();

    /**
     * maxとは独立に保持する表示範囲の下限。
     */
    min! : Vec2;
    /**
     * minとは独立に保持する表示範囲の上限。
     */
    max! : Vec2;

    /**
     * 数式などの本文を次に配置する作図座標。
     */
    textBase : Vec2;
    /**
     * 本文の配置に使う基準の縦座標。
     */
    textBaseY : number;

    /**
     * 次のフレームで描画を更新する必要があるかどうか。
     */
    dirty : boolean = false;

    /**
     * 指定した作図座標が、この図形を選択できる近傍かを判定する。
     */
    isNear(real_distance : number) : boolean {
        const pix_distance = this.toXPixScale(real_distance);
        return pix_distance < this.env.nearThreshold;
    }

    /**
     * Viewの初期状態を、定義に必要な引数と参照から設定する。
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
     * 定理・図形・操作・幾何関係などを初期化し、現在の作図を空にする。
     */
    clearCanvas() : void {
        this.env.drawingName = "";
        this.env.theoremBrowser?.reset();
        this.env.theoremStart?.reset();
        this.env.theoremSave?.reset();
        const all_shapes = this.allShapes();
        all_shapes.forEach(x => x.hide());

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
     * 作図範囲を設定し、点と角の表示半径を作図座標へ換算する。
     */
    setMinMax(min : Vec2, max : Vec2){
        this.min = min;
        this.max = max;

        this.env.pointRadius  = this.fromXPixScale(Point__radiusPix);
        this.env.angleRadius = this.fromXPixScale(Angle__radius1Pix);
    }

    /**
     * プレビューの逆変換と縦方向の反転を考慮し、入力を作図座標へ変換する。
     */
    getPositionInCanvas(event : MouseEvent) : Vec2 {
        const pixel = this.env.canvasPixelFromEvent?.(event);
        const flipped_y = this.canvas.clientHeight - (pixel?.y ?? event.offsetY);

        const x = linear(0, pixel?.x ?? event.offsetX, this.canvas.clientWidth , this.min.x, this.max.x);
        const y = linear(0, flipped_y , this.canvas.clientHeight, this.min.y, this.max.y);

        return new Vec2(x, y);
    }

    /**
     * 横方向のピクセル距離を作図座標の距離へ変換する。
     */
    fromXPixScale(pix : number) : number {
        return(this.max.x - this.min.x) * (pix / this.canvas.clientWidth);
    }

    /**
     * 縦方向のピクセル距離を作図座標の距離へ変換する。
     */
    fromYPixScale(pix : number) : number {
        return(this.max.y - this.min.y) * (pix / this.canvas.clientHeight);
    }

    /**
     * ピクセルで表した二方向の距離を作図座標の距離へ変換する。
     */
    fromPixScale(position : Vec2) : Vec2 {
        return new Vec2(this.fromXPixScale(position.x), this.fromYPixScale(position.y));
    }

    /**
     * 横方向の作図座標の距離をピクセル距離へ変換する。
     */
    toXPixScale(n : number) : number {
        return this.canvas.clientWidth * n / (this.max.x - this.min.x);
    }

    /**
     * 縦方向の作図座標の距離をピクセル距離へ変換する。
     */
    toYPixScale(n : number) : number {
        return this.canvas.clientHeight * n / (this.max.y - this.min.y);
    }

    /**
     * 作図の横座標をcanvas内のピクセル座標へ変換する。
     */
    toXPix(x : number) : number {
        const x_pix = linear(this.min.x, x, this.max.x, 0, this.canvas.clientWidth);
        return x_pix;
    }

    /**
     * 作図の縦座標を、上下の向きを反転したcanvas内のピクセル座標へ変換する。
     */
    toYPix(y : number) : number {
        const pix_y = linear(this.min.y, y, this.max.y, 0, this.canvas.clientHeight);

        const flipped_y = this.canvas.clientHeight - pix_y;
        return flipped_y;
    }

    /**
     * 作図の二次元座標をcanvas内のピクセル位置へ変換する。
     */
    toPixPosition(position:Vec2) : Vec2 {
        const x_pix = this.toXPix(position.x);
        const y_pix = this.toYPix(position.y);

        return new Vec2(x_pix, y_pix);
    }

    /**
     * 直下の要素からShapeを継承する図形だけを返す。
     */
    getShapes() : Shape[] {
        return this.shapes.filter(x => x instanceof Shape) as Shape[];
    }

    /**
     * 所有される要素も含む全体からShapeだけを返す。
     */
    allRealShapes() : Shape[] {
        return this.allShapes().filter(x => x instanceof Shape) as Shape[];
    }

    /**
     * 直下の要素と所有される要素を集め、同じ参照の重複を除いて返す。
     */
    allShapes() : MathEntity[] {
        const shapes : MathEntity[] = [];
        this.shapes.forEach(x => x.getAllShapes(shapes));

        const unique_shapes = unique(shapes);

        return unique_shapes;
    }

    /**
     * 全要素の強調とポインター重なりを解除し、再描画を要求する。
     */
    resetMode(){
        this.allShapes().forEach(x =>{ x.setMode(ShapeMode.none); x.isOver = false; });
        this.dirty = true;
    }

    /**
     * 変更がある場合に背景・格子・図形・操作中の表示を描き、次の描画を予約する。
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
            const visible_shapes = shapes.filter(x => x.visible);

            if(getPlayMode(this.env) != PlayMode.stop || ! this.env.plane!.editMode){

                visible_shapes.forEach(c => c.draw());
            }
            else{

                shapes.forEach(c => c.draw());
            }

            visible_shapes.filter(x =>  x.mode != ShapeMode.none).forEach(c => c.draw());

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
     * 読み取り専用・定理入力・ツール状態に応じてクリックを処理し、必要な操作を記録する。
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

                const click_shape = this.operations.find(x => x instanceof ClickShape && x.createdPoint === shape) as ClickShape;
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
     * 編集可能な場合だけ図形を探し、現在のツールへダブルクリックを渡す。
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
                const length_symbols = this.env.relations.equalLengths.find(x => x.has(shape));
                if(length_symbols != undefined){
                    Array.from(length_symbols.values()).forEach(x => x.setMode(ShapeMode.depend));
                    this.dirty = true;
                }
            }
            else if(shape instanceof Angle){
                const angles = Array.from(this.env.relations.supplementaryAngles.flat()).find(x => x.has(shape));
                if(angles != undefined){
                    this.resetMode();
                    angles.forEach(x => x.setMode(ShapeMode.depend));
                    this.dirty = true;
                }
            }
            else if(shape instanceof AbstractLine){
                const points = getPointsFromLine(this.env, shape);
                points.forEach(x => x.setMode(ShapeMode.depend));

                const parallel_lines = getParallelLines(this.env, shape);
                if(parallel_lines != undefined){
                    parallel_lines.forEach(x => x.setMode(ShapeMode.target));
                }

                const perpendicular_lines = getPerpendicularLines(this.env, shape);
                if(perpendicular_lines != undefined){
                    perpendicular_lines.forEach(x => x.setMode(ShapeMode.depend));
                }
            }

            shape.setMode(ShapeMode.target);
        }

        this.dirty = true;
    }


    /**
     * 編集可能な左ボタン入力で、スナップと図形のドラッグ開始を処理する。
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
     * スナップ・図形のドラッグ・ポインターの重なり・ツールの仮表示を更新する。
     */
    pointermove(event : PointerEvent) : void {
        // タッチによる画面スクロールを止める
        event.preventDefault();

        let position = this.getPositionInCanvas(event);
        if(this.env.plane!.snap_to_grid.checked() && !this.env.theoremCorrespondence && !this.env.readOnly){
            position = this.grid.snap(position);
        }

        const shapes = this.allShapes().concat(this.env.tool.Builder__tool!.pendingShapes());

        const old_near_shape = shapes.find(x => x.isOver);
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
     * 編集可能な左ボタン入力で、ドラッグを終了してツールへ解放を通知する。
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
     * ホイール位置を基準に表示範囲を拡大・縮小する。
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

        this.allRealShapes().forEach(x => x.updateCaption());

        this.env.view!.dirty = true;
    }

    /**
     * CSS上の寸法にcanvasを合わせ、文字位置と描画を更新する。
     */
    resizeCanvas() : void {
        this.canvas.width  = this.canvas.clientWidth;
        this.canvas.height = this.canvas.clientHeight;

        this.updateTextBlockPositions();
        this.dirty = true;

        msg(`resize: w:${this.canvas.width} h:${this.canvas.height} max:${this.max}`);
    }

    /**
     * 同じEnvの操作だけを追加し、redo用の退避内容を消去する。
     */
    addOperation(operation : Operation){
        if (operation.env !== this.env) throw new Error("Operation belongs to another environment.");
        this.undoStack = [];
        this.operations.push(operation);
    }

    /**
     * 同じEnvの図形だけを追加し、順序と履歴表示を設定する。
     */
    addShape(shape : MathEntity){
        if (shape.env !== this.env) throw new Error("Shape belongs to another environment.");
        this.undoStack = [];
        this.shapes.push(shape);
        shape.setOrder();
        addToShapeHistory(this.env, shape);
    }

    /**
     * 既存・作成中の図形から近傍の対象を探す。点を優先する。
     */
    getShape(position : Vec2) : Shape | undefined {
        const shapes = this.allRealShapes().concat(this.env.tool.Builder__tool!.pendingShapes());
        const point = shapes.filter(x => x instanceof Point).find(x => x.isNear(position));
        if(point != undefined){
            return point;
        }

        const symbol = shapes.filter(x => x instanceof LengthSymbol).find(x => x.isNear(position));
        if(symbol != undefined){
            return symbol;
        }

        const angle = shapes.filter(x => x instanceof Angle).find(x => x.isNear(position));
        if(angle != undefined){
            return angle;
        }

        const line = shapes.filter(x => x instanceof AbstractLine).find(x => x.isNear(position));
        if(line != undefined){
            return line;
        }

        const circle = shapes.filter(x => x instanceof CircleArcEllipse).find(x => x.isNear(position));
        return circle;
    }

    /**
     * 点の所属先への補正と、変更に依存する図形の再計算を行う。
     */
    updateShapes(){
        for(const shape of this.getShapes()){
            let shapes : MathEntity[] = [];

            shape.getAllShapes(shapes);

            const points = shapes.filter(x => x instanceof Point) as Point[];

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
     * 点・寸法線の名前と独立した文字ブロックの画面位置を更新する。
     */
    updateTextBlockPositions(){
        const shapes = this.allShapes();

        const parents = shapes.filter(x => (x instanceof Point || x instanceof DimensionLine) && x.caption != undefined) as (Point | DimensionLine)[];
        parents.forEach(x => x.updateCaption());

        const text_blocks = this.shapes.filter(x => x instanceof TextBlock) as TextBlock[];
        text_blocks.forEach(x => x.updateTextPosition());
    }

    /**
     * 記録したまとまりまで操作・図形・関係変更を戻し、redo用に退避する。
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
        undoData.shapes.forEach(x => x.hide());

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
     * 退避した関係・操作・図形を戻し、画面と履歴を更新する。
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

        undoData.shapes.forEach(x => x.show());

        undoData.historyUIs.forEach(x => pushShapeList(this.env, x));

        this.dirty = true;
    }

    /**
     * 後から追加したMotionから逆順に属性値を元へ戻す。
     */
    restoreView(){
        const motions = this.shapes.filter(x => x instanceof Motion) as Motion[];
        motions.reverse().forEach(x => x.restorePropertyChanges());
    }

    /**
     * 図形の強調状態または既定値から描画色と線幅を返す。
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
     * canvas自身の寸法を使い、全体を背景色で塗る。
     */
    repaint() : void {
        this.ctx.fillStyle = bgColor;
        // CSSの画面回転後の外接矩形ではなく、canvas自体の寸法で消去する。
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }

    /**
     * 二点をピクセルへ変換し、指定色と線幅の線分を描く。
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
     * 図形の表示属性を使い、二点の間の線分を描く。
     */
    drawLine(shape : Shape | undefined, p1 : Vec2, p2 : Vec2){
        const [color, line_width] = this.getAttributes(shape);
        this.drawLineRaw(p1, p2, color, line_width);
    }

    /**
     * 直線・半直線・線分の種類に応じて描画する両端を決める。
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
     * 位置列をピクセルへ変換し、輪郭または半透明の内部を描く。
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
     * 図形の表示属性を使い、位置列の多角形を描く。
     */
    drawPolygon(shape : Shape, positions : Vec2[]){
        const [color, line_width] = this.getAttributes(shape);
        this.drawPolygonRaw(positions, color, line_width);
    }

    /**
     * 選択済みの頂点と辺を指定の強調モードで描く。
     */
    drawPartialPolygon(points : Point[], mode : ShapeMode){
        const color = getModeColor(mode);
        const radius = modePointRadius(this.env, mode);

        const positions = points.map(x => x.position);
        positions.forEach(x => this.env.view!.drawCircleRaw(x, radius, color));

        const line_width = modeLineWidth(mode);
        this.env.view!.drawPolygonRaw(positions, color, line_width);
    }

    /**
     * 二点の組の列を、指定色と線幅でそれぞれ描く。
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
     * 上下反転を考慮し、中心・半径・ラジアン角から円弧を描く。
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
     * 指定色と線幅で一周分の円弧を描く。
     */
    drawCircleRaw(center : Vec2, radius : number, color : string, line_width? : number){
        this.drawArcRaw(center, radius, 0, 2 * Math.PI, color, line_width)
    }

    /**
     * 図形の表示属性を使い、指定角度の円弧を描く。
     */
    drawArc(shape : Shape, center : Vec2, radius : number, start_angle : number, end_angle : number){
        const [color, line_width] = this.getAttributes(shape);
        this.drawArcRaw(center, radius, start_angle, end_angle, color, line_width)
    }

    /**
     * 図形の表示属性を使い、円周全体を描く。
     */
    drawCircle(shape : Shape, center : Vec2, radius : number){
        this.drawArc(shape, center, radius, 0, 2 * Math.PI)
    }

    /**
     * 中心・二方向の半径・回転角をcanvasへ渡して楕円を描く。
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
     * 指定の作図座標へ、指定色の文字列を描く。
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
     * 二点を含む矩形を、図形または既定の描画属性で描く。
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
 * 作図範囲に応じた格子・座標軸とスナップ位置を扱う。
 */
class CanvasGrid {
    /**
     * この対象が属する作図環境を返す。
     */
    get env(): Env { return this.view.env; }

    /**
     * 図形の表示と座標変換を担当する作図ビュー。
     */
    view : View;
    /**
     * 横方向の細かい格子・スナップの間隔。
     */
    subSpanX : number | undefined;
    /**
     * 縦方向の細かい格子・スナップの間隔。
     */
    subSpanY : number | undefined;
    /**
     * 最寄りの格子点へ丸めた現在位置。
     */
    snapPosition : Vec2 = Vec2.zero();

    /**
     * CanvasGridの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(view : View){
        this.view = view;
    }

    /**
     * 表示範囲と画面寸法から一軸の格子間隔を決め、格子・軸・目盛りを描く。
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
     * 指定された格子・座標軸を両方向へ描く。
     */
    showGrid(show_grid : boolean, show_axis : boolean){
        if(show_grid || show_axis){
            this.drawGridAxis("X", show_grid, show_axis);
            this.drawGridAxis("Y", show_grid, show_axis);
        }
    }

    /**
     * 現在の移動位置を格子へ丸め、スナップ位置を保持する。
     */
    setSnapPosition(){
        if(isNaN(this.view.movePos.x) || this.subSpanX == undefined || this.subSpanY == undefined){
            return;
        }

        this.snapPosition = this.snap(this.view.movePos);
    }

    /**
     * 現在のスナップ位置に十字の補助表示を描く。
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
     * 格子間隔が決まっていれば最寄りの格子点へ丸める。未設定なら元の位置。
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
 * 依存先を先にたどり、変更された要素に依存する図形を再計算する。
 */
export function recalc(shape : MathEntity, changed : Set<MathEntity>){
    const dependencies = shape.dependencies();
    for(const dep of dependencies){
        recalc(dep, changed);
    }

    if( isShape(shape) && dependencies.some(x => changed.has(x)) ){
        shape.calc();

        changed.add(shape);
    }
}
