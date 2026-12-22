/**
 * @file plane/ts/tool.ts
 * @brief 入力途中の作図状態を保持し、クリック・ドラッグから図形・制約・推論を生成する。
 */
import type { Env } from "./env";
import { simplify } from "@algebra";
import { last, msg, MyError, permutation, TT, Vec2 } from "@i18n";
import { fgColor, Grid } from "@layout";
import type { App } from "@parser";
import { RefVar } from "@parser";
import { lastItem } from "@i18n";
import type { Constraint, ParallelPerpendicularConstraint } from "./constraint";
import { AngleEqualityConstraint, LengthEqualityConstraint, ParallelConstraint, PerpendicularConstraint } from "./constraint";
import { AngleEquality, makeAngleEqualityByCongruentTriangles, makeAngleEqualityBySimilarTriangles } from "./deduction/angle_equality";
import { isLengthEquality, LengthEquality, makeEqualLengthByCommonCircle, makeEqualLengthByCongruentTriangles, makeEqualLengthByEquivalenceClass, makeEqualLengthByRadiiEqual } from "./deduction/length_equality";
import { makeShapeEquation, ShapeEquation } from "./deduction/shape_equation";
import { isTriangleCongruence, makeTriangleCongruence, TriangleCongruence } from "./deduction/triangle_congruence";
import { makeTriangleSimilarity, TriangleSimilarity } from "./deduction/triangle_similarity";
import { Angle, DimensionLine, isAngle, isLengthSymbol, LengthSymbol } from "./dimension_symbol";
import { defaultLineWidth, dependColor, NotationState } from "./display_settings";
import { AngleEqualityReason, LengthEqualityReason, LineKind, ShapeEquationReason, ShapeMode } from "./enums";
import { ArcArcIntersection, LineArcIntersection, LineLineIntersection, Motion, PerpendicularLine } from "./geometry";
import { calcFootFrom2Pos, calcLineLineIntersection, MinMaxXY } from "./geometry_math";
import type { EquationTextBlock, MathEntity } from "./json";
import { TextBlock } from "./json";
import { isClickShape, isToolSelection, ToolSelection } from "./operation";
import { propertyServices } from "./property_context";
import { addShapeSetRelations, addSupplementaryAngles, getCommonLineOfPoints, getCommonPointOfLines, isPerpendicular } from "./relations";
import { showMenu } from "./selection_dialog";
import { AbstractLine, Arc__getAngles, ArcByCircle, ArcByLengthSymbol, ArcByPoint, CircleArc, CircleByPoint, CircleByRadius, Ellipse, isAbstractLine, isCircle, isCircleArc, isPoint, LineByPoints, makeLineSegment, makeRay, ParallelLine, Point, Point__fromArgs, Polygon, Shape, sortShape, Triangle } from "./shape";
import { makeShapeButton } from "./shape_history";
import { Statement } from "./statement";
import { makeToolByType, setToolList } from "./tool_context";
import type { View } from "./view";
/**
 * @brief 対象が図形由来の等式を作るツールかどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isShapeEquationBuilder(obj : any) : obj is ShapeEquationBuilder {
    return obj instanceof ShapeEquationBuilder;
}

/**
 * @brief 対象が点の変更を記録するアニメーションツールかどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isMotionBuilder(obj : any) : obj is MotionBuilder {
    return obj instanceof MotionBuilder;
}

/**
 * @brief 三点の入力から選択する三角形を表す。
 */
class TriangleSelector {
    /**
     * @brief 入力または定義に使う頂点列。
     */
    points  : Point[] = [];
    /**
     * @brief 入力済みの三点が定める三角形。
     */
    triangle? : Triangle;

    /**
     * @brief 三点の入力から選択する三角形を初期化する。
     * @param env 状態と表示を所有する作図環境。
     */
    constructor(readonly env: Env) {}

    /**
     * @brief 保持する要素または入力途中の状態を空にする。
     */
    clear(){
        this.points    = [];
        this.triangle = undefined;
    }

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if( isPoint(shape)){
            shape.setMode(ShapeMode.depend);

            this.points.push(shape);
            if(this.points.length == 3){
                this.triangle = new Triangle(this.env, { points: this.points, lines: [] });
            }
        }
    }

    /**
     * @brief 入力途中の図形や選択状態をプレビュー表示する。
     * @param view 描画・入力・履歴を管理する表示。
     */
    drawTool(view : View){
        this.env.view!.drawPartialPolygon(this.points, ShapeMode.depend);
    }

    /**
     * @brief 必要な入力または操作列の消費が完了したか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    done() : boolean {
        return this.triangle != undefined;
    }
}

/**
 * @brief 対応付ける二つの三角形の入力状態を表す。
 */
export class TrianglePairSelector {
    /**
     * @brief 現在入力している三角形の選択器。
     */
    selector: TriangleSelector;
    /**
     * @brief 一方の三角形の対応頂点。
     */
    triangleA? : Triangle;
    /**
     * @brief 他方の三角形の対応頂点。
     */
    triangleB? : Triangle;

    /**
     * @brief 対応付ける二つの三角形の入力状態を初期化する。
     * @param env 状態と表示を所有する作図環境。
     */
    constructor(readonly env: Env){
        this.selector = new TriangleSelector(env);
    }

    /**
     * @brief 保持する要素または入力途中の状態を空にする。
     */
    clear(){
        this.selector.clear();
        this.triangleA = undefined;
        this.triangleB = undefined;
    }

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        this.selector.click(view, position, shape);
        if(this.selector.done()){
            this.selector.triangle!.setMode(ShapeMode.depend);
            if(this.triangleA == undefined){
                this.triangleA = this.selector.triangle;
            }
            else{

                this.triangleB = this.selector.triangle;
            }

            this.selector.clear();
        }
    }

    /**
     * @brief 必要な入力または操作列の消費が完了したか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    done() : boolean {
        return this.triangleA != undefined && this.triangleB != undefined;
    }

    /**
     * @brief 入力途中の図形や選択状態をプレビュー表示する。
     * @param view 描画・入力・履歴を管理する表示。
     */
    drawTool(view : View){
        this.selector.drawTool(view);
        [this.triangleA, this.triangleB].filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x != undefined).forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.draw());
    }

}

/**
 * @brief 作図ツールの入力と完了通知の共通部分を表す。
 */
export class Builder {
    /**
     * @brief 作図ツールの入力と完了通知の共通部分を初期化する。
     * @param env 状態と表示を所有する作図環境。
     */
    constructor(readonly env: Env) {}


    /**
     * @brief 入力が完了した状態。
     */
    done : boolean = false;


    /**
     * @brief ツールの入力状態を初期化するための拡張点を提供する。既定では何もしない。
     */
    async init(){
    }

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映するための拡張点を提供する。既定では何もしない。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
    }

    /**
     * @brief 現在の入力から結果を生成して完了させる。
     * @param view 描画・入力・履歴を管理する表示。
     */
    async finish(view : View){
        throw new MyError();
    }

    /**
     * @brief ポインター押下時の作図入力を開始するための拡張点を提供する。既定では何もしない。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映するための拡張点を提供する。既定では何もしない。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
    }

    /**
     * @brief ポインター解放時の作図入力を確定するための拡張点を提供する。既定では何もしない。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerup(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
    }

    /**
     * @brief 対象の配置位置を取得する。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     * @return 取得・生成した二次元ベクトル。
     */
    getPosition(position : Vec2, shape : Shape | undefined) : Vec2 {
        if( isPoint(shape)){
            return shape.position;
        }
        else{
            return position;
        }
    }

    /**
     * @brief 既存点を再利用し、必要なら所属付きの新しい点を生成する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     * @return 取得・生成した座標と所属先を持つ点。
     */
    makePointOnClick(view : View, position : Vec2, shape : Shape | undefined) : Point {
        if( isPoint(shape)){
            return shape;
        }
        else{
            const point = Point__fromArgs(this.env, position);
            if( isAbstractLine(shape) ||  isCircleArc(shape)){

                point.setBound(shape);
            }

            if(view.operations.length != 0){
                const last_operation = last(view.operations);
                if( isClickShape(last_operation) && last_operation.position === position){
                    last_operation.createdPoint = point;
                    // msg(`point is created.`);
                }
            }
            return point;
        }
    }

    /**
     * @brief 入力途中の図形や選択状態をプレビュー表示するための拡張点を提供する。既定では何もしない。
     * @param view 描画・入力・履歴を管理する表示。
     */
    drawTool(view : View){
    }

    /**
     * @brief 操作の完了区切りを記録し、結果の属性を表示する。
     * @param shape 操作する作図要素。
     */
    resetTool(shape : MathEntity | undefined){
        if(this.env.view!.operations.length != 0){
            const last_operation = last(this.env.view!.operations);
            last_operation.shapesLength = this.env.view!.shapes.length;
            last_operation.relationLogsLength = this.env.view!.relationLogs.length;
        }
        this.env.view!.resetMode();

        if(shape != undefined){

            propertyServices.showProperty(this.env, shape, 0);
        }

        this.done = true;
    }

    /**
     * @brief まだ履歴へ登録していない入力途中の図形を列挙する。
     * @return 取得・生成した描画・所属・制約を持つ図形の配列。
     */
    pendingShapes() : Shape[] {
        return [];
    }
}

/**
 * @brief 選択・点の移動・表示範囲の移動を表す。
 */
export class SelectionTool extends Builder {
    /**
     * @brief 押下位置と選択対象とのずれ。
     */
    downOffset : Vec2 | undefined;

    /**
     * @brief 選択中の作図要素。
     */
    selectedShape : Shape | undefined;
    /**
     * @brief 移動開始時の表示範囲の下限。
     */
    minSave : Vec2 | undefined;
    /**
     * @brief 移動開始時の表示範囲の上限。
     */
    maxSave : Vec2 | undefined;
    /**
     * @brief 移動開始前の点の座標。
     */
    oldPosition? : Vec2;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        msg(`selection click:${position}`);
        this.resetTool(undefined);
        if(shape != undefined){

            shape.setMode(ShapeMode.target);
            propertyServices.showProperty(this.env, shape, 0);
        }
    }

    /**
     * @brief ポインター押下時の作図入力を開始する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        msg(`selection pointerdown:${position}`);
        this.downOffset = new Vec2(event.offsetX, event.offsetY);

        this.selectedShape = shape;
        this.minSave = view.min.copy();
        this.maxSave = view.max.copy();

        if(shape != undefined){

            shape.shapePointerdown(position);

            if( isPoint(shape)){
                this.oldPosition = shape.position;
            }
        }
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){

        if(this.downOffset != undefined){
            const offset = new Vec2(event.offsetX, event.offsetY);
            const diff   = view.fromPixScale(offset.sub(this.downOffset));

            diff.y *= -1;

            if(this.selectedShape == undefined){

                view.min = this.minSave!.sub(diff);
                view.max = this.maxSave!.sub(diff);

                view.allRealShapes().forEach(
                    /**
                     * @brief 各要素へ表示・状態の更新を適用する。
                     * @param x X成分または演算の入力値。
                     */
                    x => x.updateCaption());
            }
            else{

                view.changed.clear();

                this.selectedShape.shapePointermove(position, diff);

                view.updateShapes();
            }

            view.dirty = true;
        }
    }

    /**
     * @brief ポインター解放時の作図入力を確定する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerup(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        msg(`selection pointerup:${position}`);
        if(this instanceof MotionBuilder &&  isPoint(this.selectedShape) && !this.selectedShape.position.equals(this.oldPosition!)){
            msg(`position changed:`)
            this.animation.addPropertyChange(this.selectedShape, "position", this.oldPosition, this.selectedShape.position);
        }

        this.downOffset    = undefined;
        this.selectedShape = undefined;
        this.minSave = undefined;
        this.maxSave = undefined;
    }
}

/**
 * @brief ポップアップ表示向けの単一選択、背景ドラッグ移動、およびドラッグ回転を表す。
 */
export class PreviewSelectionTool extends SelectionTool {
    /**
     * @brief 現在選択中の単一図形。
     */
    selected : Shape | undefined;
    /**
     * @brief ドラッグ時の操作モード（"move": スクロール移動、"rotate": 回転）。
     */
    dragMode : "move" | "rotate" = "move";
    /**
     * @brief 回転ドラッグ時の角度増分を通知するコールバック。
     */
    onRotate? : (deltaAngle : number) => void;
    /**
     * @brief 回転中心となる画面座標（clientX, clientY）を返すコールバック。
     */
    getRotateCenter? : () => Vec2;
    /**
     * @brief クリックで選択図形が変わったときに呼び出すコールバック。
     */
    onSelect? : (shape : Shape | undefined) => void;
    /**
     * @brief 直前のポインター操作でドラッグ移動が発生したかどうか。
     */
    private dragged : boolean = false;
    /**
     * @brief 回転ドラッグ中かどうか。
     */
    private rotating : boolean = false;
    /**
     * @brief 回転ドラッグ開始時のクライアント座標。
     */
    private rotateStartClient : Vec2 | undefined;
    /**
     * @brief 回転ドラッグの直前の角度。単位はラジアン。
     */
    private lastRotateAngle : number = 0;

    /**
     * @brief ポインターイベントからCanvas内のピクセル座標を取得する。
     * @param event 通知されたポインターイベント。
     * @return Canvas内のピクセル座標。
     */
    private getCanvasPixel(event : PointerEvent) : Vec2 {
        if(this.env.canvasPixelFromEvent != undefined){
            return this.env.canvasPixelFromEvent(event);
        }
        return new Vec2(event.offsetX, event.offsetY);
    }

    /**
     * @brief クリックした図形を単一選択し、複数選択は行わない。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.dragged){
            this.dragged = false;
            return;
        }

        view.resetMode();
        if(shape != undefined){
            this.selected = shape;
            shape.setMode(ShapeMode.target);
        }
        else{
            this.selected = undefined;
        }
        view.dirty = true;
        if(this.onSelect != undefined){
            this.onSelect(this.selected);
        }
    }

    /**
     * @brief 現在のドラッグモードに応じてスクロール移動または回転を開始する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        this.dragged = false;
        this.rotating = false;
        this.downOffset = undefined;
        this.minSave = undefined;
        this.maxSave = undefined;

        if(this.dragMode == "rotate"){
            if(this.getRotateCenter == undefined || this.onRotate == undefined){
                return;
            }
            const center = this.getRotateCenter();
            this.rotating = true;
            this.rotateStartClient = new Vec2(event.clientX, event.clientY);
            this.lastRotateAngle = Math.atan2(event.clientY - center.y, event.clientX - center.x);
            view.canvas.setPointerCapture(event.pointerId);
            return;
        }

        if(shape == undefined){
            this.downOffset = this.getCanvasPixel(event);
            this.minSave = view.min.copy();
            this.maxSave = view.max.copy();
            view.canvas.setPointerCapture(event.pointerId);
        }
    }

    /**
     * @brief ドラッグ中に表示範囲のスクロールまたは表示の回転を行う。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.rotating){
            if(this.getRotateCenter == undefined || this.onRotate == undefined || this.rotateStartClient == undefined){
                return;
            }
            const currentClient = new Vec2(event.clientX, event.clientY);
            if(currentClient.sub(this.rotateStartClient).len() > 3){
                this.dragged = true;
            }
            const center = this.getRotateCenter();
            const currentAngle = Math.atan2(event.clientY - center.y, event.clientX - center.x);
            const deltaAngle = currentAngle - this.lastRotateAngle;
            this.lastRotateAngle = currentAngle;
            if(this.dragged && deltaAngle !== 0){
                this.onRotate(deltaAngle);
            }
            return;
        }

        if(this.downOffset == undefined){
            return;
        }

        const offset = this.getCanvasPixel(event);
        const deltaPix = offset.sub(this.downOffset);
        if(deltaPix.len() > 3){
            this.dragged = true;
        }

        const diff = view.fromPixScale(deltaPix);
        diff.y *= -1;

        view.min = this.minSave!.sub(diff);
        view.max = this.maxSave!.sub(diff);

        view.allRealShapes().forEach(
            /**
             * @brief 各図形のラベル位置を移動後の表示範囲へ更新する。
             * @param x 更新対象の図形。
             */
            x => {
                x.updateCaption();
            });

        view.dirty = true;
    }

    /**
     * @brief 移動または回転のドラッグ操作を終了する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerup(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(view.canvas.hasPointerCapture(event.pointerId)){
            view.canvas.releasePointerCapture(event.pointerId);
        }
        this.rotating = false;
        this.rotateStartClient = undefined;
        this.downOffset = undefined;
        this.minSave = undefined;
        this.maxSave = undefined;
    }
}

/**
 * @brief 所属Envのツールをポップアップ表示用の単一選択・スクロールツールへ切り替える。
 * @param env 状態と表示を所有する作図環境。
 * @return 設定したPreviewSelectionToolのインスタンス。
 */
export function setPreviewSelectionTool(env: Env): PreviewSelectionTool {
    const tool = new PreviewSelectionTool(env);
    env.tool.Builder__toolName = PreviewSelectionTool.name;
    env.tool.Builder__tool = tool;
    return tool;
}

/**
 * @brief 定理完了後に定理の主張となる図形を複数選択・解除するためのツールを表す。
 */
export class TheoremConclusionSelectionTool extends SelectionTool {
    /**
     * @brief 直前のポインター操作でドラッグ移動が発生したかどうか。
     */
    private dragged : boolean = false;

    /**
     * @brief クリックした図形の選択状態をトグルする。複数選択を許可し、2回目のクリックで解除する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.dragged){
            this.dragged = false;
            return;
        }

        if(shape == undefined){
            return;
        }

        if(this.env.theorem.conclusionShapes.has(shape)){
            this.env.theorem.conclusionShapes.delete(shape);
            shape.setMode(ShapeMode.none);
        }
        else{
            this.env.theorem.conclusionShapes.add(shape);
            shape.setMode(ShapeMode.target);
        }
        view.dirty = true;
    }

    /**
     * @brief 図形のない場所でのポインター押下時にスクロール開始位置を記録する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        this.dragged = false;
        if(shape == undefined){
            this.downOffset = new Vec2(event.offsetX, event.offsetY);
            this.minSave = view.min.copy();
            this.maxSave = view.max.copy();
            view.canvas.setPointerCapture(event.pointerId);
        }
        else{
            this.downOffset = undefined;
            this.minSave = undefined;
            this.maxSave = undefined;
        }
    }

    /**
     * @brief 背景ドラッグ中に表示範囲をスクロール移動する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.downOffset == undefined){
            return;
        }

        const offset = new Vec2(event.offsetX, event.offsetY);
        const deltaPix = offset.sub(this.downOffset);
        if(deltaPix.len() > 3){
            this.dragged = true;
        }

        const diff = view.fromPixScale(deltaPix);
        diff.y *= -1;

        view.min = this.minSave!.sub(diff);
        view.max = this.maxSave!.sub(diff);

        view.allRealShapes().forEach(
            /**
             * @brief 各図形のラベル位置を移動後の表示範囲へ更新する。
             * @param x 更新対象の図形。
             */
            x => {
                x.updateCaption();
            });

        view.dirty = true;
    }

    /**
     * @brief スクロール用ドラッグ操作を終了する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerup(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(view.canvas.hasPointerCapture(event.pointerId)){
            view.canvas.releasePointerCapture(event.pointerId);
        }
        this.downOffset = undefined;
        this.minSave = undefined;
        this.maxSave = undefined;
    }
}

/**
 * @brief 所属Envのツールを定理の主張選択ツールへ切り替え、選択済み図形を強調表示する。
 * @param env 状態と表示を所有する作図環境。
 * @return 設定したTheoremConclusionSelectionToolのインスタンス。
 */
export function setTheoremConclusionSelectionTool(env: Env): TheoremConclusionSelectionTool {
    const tool = new TheoremConclusionSelectionTool(env);
    env.tool.Builder__toolName = TheoremConclusionSelectionTool.name;
    env.tool.Builder__tool = tool;
    env.view.resetMode();
    for(const shape of env.theorem.conclusionShapes){
        shape.setMode(ShapeMode.target);
    }
    env.view.dirty = true;
    return tool;
}

/**
 * @brief 矩形による点の範囲選択を表す。
 */
export class RangeTool extends Builder {
    /**
     * @brief 範囲選択した作図要素。
     */
    selections : Shape[] = [];
    /**
     * @brief ポインターを押した作図座標。
     */
    downPosition? : Vec2;
    /**
     * @brief 移動中のポインターの作図座標。
     */
    movePosition? : Vec2;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        msg("range click");
    }

    /**
     * @brief ポインター押下時の作図入力を開始する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        msg("range down");
        this.resetTool(undefined);
        this.downPosition = position;
        this.movePosition = undefined;
        this.selections = [];
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        msg(`move ${event.buttons}`)
        if(this.downPosition == undefined || event.buttons != 1){
            return;
        }

        this.movePosition = position;

        const [ min_x, min_y, max_x, max_y ] = MinMaxXY(this.downPosition, this.movePosition);
        this.selections = [];
        for(const shape of this.env.view!.allShapes()){
            if( isPoint(shape)){
                const pos = shape.position;
                if(min_x <= pos.x && pos.x <= max_x && min_y <= pos.y && pos.y <= max_y){
                    this.selections.push(shape);
                    shape.setMode(ShapeMode.depend);
                }
            }
        }

        view.dirty = true;
    }

    /**
     * @brief ポインター解放時の作図入力を確定する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerup(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        msg("range up");
        if(this.selections.length != 0){

            propertyServices.showProperty(this.env, this.selections, 0);
        }
    }

    /**
     * @brief 入力途中の図形や選択状態をプレビュー表示する。
     * @param view 描画・入力・履歴を管理する表示。
     */
    drawTool(view: View): void {
        if(this.downPosition == undefined || this.movePosition == undefined){
            return;
        }

        this.env.view!.drawRect(undefined, this.downPosition, this.movePosition);
    }
}

/**
 * @brief 点の作成ツールを表す。
 */
export class PointBuilder extends Builder {
    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape == undefined ||  isAbstractLine(shape) ||  isCircle(shape)){

            const new_point = this.makePointOnClick(view, position, shape);
            if(shape != undefined){
                new_point.setBound(shape);
            }
            new_point.updateCaption();

            addShapeSetRelations(view, new_point);

            this.resetTool(new_point);
        }
    }
}

/**
 * @brief 中心と円周点で円を作るツールを表す。
 */
export class CircleByPointBuilder extends Builder {
    /**
     * @brief 中心点または中央の座標。
     */
    center? : Point;
    /**
     * @brief 位置を表す二次元座標。
     */
    position? : Vec2;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.center == undefined){

            this.center = this.makePointOnClick(view, position, shape);
            this.center.setMode(ShapeMode.depend);

            this.position = position;
        }
        else{
            const point = this.makePointOnClick(view, position, shape);

            const circle = new CircleByPoint(this.env, { center : this.center, point });

            addShapeSetRelations(view, circle);

            this.resetTool(circle);
            this.center = undefined;
        }
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        this.position = position;
        this.env.view!.dirty = true;
    }

    /**
     * @brief 入力途中の図形や選択状態をプレビュー表示する。
     * @param view 描画・入力・履歴を管理する表示。
     */
    drawTool(view : View){
        if(this.center != undefined){

            const radius = this.position!.distance(this.center.position);
            this.env.view!.drawCircleRaw(this.center.position, radius, fgColor, defaultLineWidth);
        }
    }
}

/**
 * @brief 長さ記号を半径として円を作るツールを表す。
 */
export class CircleByRadiusBuilder extends Builder {
    /**
     * @brief 中心点または中央の座標。
     */
    center?   : Point;
    /**
     * @brief 位置を表す二次元座標。
     */
    position? : Vec2;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.center == undefined){

            this.center = this.makePointOnClick(view, position, shape);
            this.center.setMode(ShapeMode.depend);

            this.position = this.center.position;
        }
        else{
            if( isLengthSymbol(shape)){

                const circle = new CircleByRadius(this.env, { center : this.center , lengthSymbol : shape });
                addShapeSetRelations(view, circle);

                this.center = undefined;
                this.position = undefined;

                this.resetTool(circle);
            }
        }
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.center != undefined){

            this.position = this.getPosition(position, shape);
            this.env.view!.dirty = true;
        }
    }

    /**
     * @brief 入力途中の図形や選択状態をプレビュー表示する。
     * @param view 描画・入力・履歴を管理する表示。
     */
    drawTool(view : View){
        if(this.center != undefined){
            const radius = this.center.position.distance(this.position!);
            this.env.view!.drawCircleRaw(this.center.position, radius, fgColor, defaultLineWidth);
        }
    }
}

/**
 * @brief 中心と軸から楕円を作るツールを表す。
 */
export class EllipseBuilder extends Builder {
    /**
     * @brief 中心点または中央の座標。
     */
    center : Point | undefined;
    /**
     * @brief 楕円の第一軸を指定する点。
     */
    xPoint : Point | undefined;
    /**
     * @brief 楕円の第二半径。
     */
    radiusY = 0;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.center == undefined){

            this.center = this.makePointOnClick(view, position, shape);
            this.center.setMode(ShapeMode.depend);
        }
        else if(this.xPoint == undefined){
            this.xPoint = this.makePointOnClick(view, position, shape);
            this.xPoint.setMode(ShapeMode.depend);

        }
        else{
            this.radiusY = this.getRadiusY(position);
            const ellipse = new Ellipse(this.env, { center : this.center, xPoint : this.xPoint, radiusY : this.radiusY });
            addShapeSetRelations(view, ellipse);


            this.resetTool(ellipse);
            this.center = undefined;
            this.xPoint = undefined;
        }
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.center != undefined && this.xPoint != undefined){
            this.radiusY = this.getRadiusY(position);
        }
    }

    /**
     * @brief 現行の軸への射影式を使って楕円の第二半径を求める。
     * @param position 位置を表す二次元座標。
     * @return 取得・生成した数値。
     * @details xPoint.positionを方向に使う現行の計算。中心相対の単位方向へ変換してから射影する実装ではない。
     */
    getRadiusY(position : Vec2) : number {
        if(this.center == undefined || this.xPoint == undefined){
            throw new MyError();
        }

        const foot = calcFootFrom2Pos(position, this.center.position, this.xPoint.position);
        const radius_y = foot.distance(position);

        return radius_y;
    }
}

/**
 * @brief 中心と二端点から円弧を作るツールを表す。
 */
export class ArcByPointBuilder extends Builder {
    /**
     * @brief 中心点または中央の座標。
     */
    center : Point | undefined;
    /**
     * @brief 基準となる端点。
     */
    pointA : Point | undefined;
    /**
     * @brief 直前に入力または移動した座標。
     */
    lastPosition : Vec2 | undefined;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.center == undefined){

            this.center = this.makePointOnClick(view, position, shape);
            this.center.setMode(ShapeMode.depend);
        }
        else if(this.pointA == undefined){
            this.pointA = this.makePointOnClick(view, position, shape);
            this.pointA.setMode(ShapeMode.depend);

            this.lastPosition = position;
        }
        else{

            const pointB = this.makePointOnClick(view, position, shape);

            const arc = new ArcByPoint(this.env, { center : this.center, pointA : this.pointA, pointB });

            addShapeSetRelations(view, arc);

            this.resetTool(arc);

            this.center = undefined;
            this.pointA = undefined;
        }
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        this.lastPosition = position;
        view.dirty = true;
    }

    /**
     * @brief 入力途中の図形や選択状態をプレビュー表示する。
     * @param view 描画・入力・履歴を管理する表示。
     */
    drawTool(view: View): void {
        [this.center, this.pointA].filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x != undefined).forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.draw());
        if(this.pointA != undefined){

            const radius = this.center!.position.distance(this.pointA.position)
            const [startAngle, endAngle] = Arc__getAngles(this.center!, this.pointA, this.lastPosition!);
            this.env.view!.drawArcRaw(this.center!.position, radius, startAngle, endAngle, fgColor, defaultLineWidth);

        }
    }
}

/**
 * @brief 既存の半径を使って円弧を作るツールを表す。
 */
export class ArcByRadiusBuilder extends Builder {
    /**
     * @brief 中心点または中央の座標。
     */
    center?   : Point;
    /**
     * @brief 半径や距離の基準となる長さ記号。
     */
    lengthSymbol? : LengthSymbol;
    /**
     * @brief 参照する円または円弧。
     */
    circle? : CircleArc;
    /**
     * @brief 基準となる端点。
     */
    pointA? : Point;
    /**
     * @brief 位置を表す二次元座標。
     */
    position? : Vec2;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if( isLengthSymbol(shape)){
            this.lengthSymbol = shape;
            shape.setMode(ShapeMode.depend);

            this.circle = undefined;
        }
        else if( isCircleArc(shape)){
            this.circle = shape;
            shape.setMode(ShapeMode.depend);

            this.lengthSymbol = undefined;
        }
        else if(this.center == undefined){

            this.center = this.makePointOnClick(view, position, shape);
            this.center.setMode(ShapeMode.depend);
        }
        else if((this.lengthSymbol != undefined || this.circle != undefined) && this.center != undefined){
            this.position = position;

            if(this.pointA == undefined){
                this.pointA = this.makePointOnClick(view, position, shape);
                this.pointA.setMode(ShapeMode.depend);
            }
            else{

                const [startAngle, endAngle] = Arc__getAngles(this.center!, this.pointA, position);

                let arc : ArcByLengthSymbol | ArcByCircle;
                if(this.lengthSymbol != undefined){

                    arc = new ArcByLengthSymbol(this.env, { center : this.center , lengthSymbol : this.lengthSymbol, startAngle, endAngle });
                }
                else{

                    arc = new ArcByCircle(this.env, { center : this.center , circle : this.circle!, startAngle, endAngle });
                }

                addShapeSetRelations(view, arc);

                this.center = undefined;
                this.lengthSymbol = undefined;
                this.circle = undefined;
                this.pointA = undefined;

                this.resetTool(arc);
            }
        }
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.pointA != undefined){
             this.position = position;
            view.dirty = true;
       }
    }

    /**
     * @brief 入力途中の図形や選択状態をプレビュー表示する。
     * @param view 描画・入力・履歴を管理する表示。
     */
    drawTool(view: View): void {
        [this.center, this.lengthSymbol, this.circle, this.pointA].filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x != undefined).forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.draw());

        if((this.lengthSymbol != undefined || this.circle != undefined) && this.center != undefined && this.pointA != undefined){
            const radius = (this.lengthSymbol != undefined ? this.lengthSymbol.length(): this.circle!.radius());
            const [startAngle, endAngle] = Arc__getAngles(this.center!, this.pointA, this.position!);
            this.env.view!.drawArcRaw(this.center.position, radius, startAngle, endAngle, fgColor, defaultLineWidth);
        }
    }
}

/**
 * @brief 二点から線を作る入力処理を表す。
 */
export class LineByPointsBuilder extends Builder {
    /**
     * @brief 基準となる端点。
     */
    pointA? : Point;
    /**
     * @brief 位置を表す二次元座標。
     */
    position? : Vec2;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.pointA == undefined){

            this.pointA = this.makePointOnClick(view, position, shape);
            this.pointA.setMode(ShapeMode.depend);

            this.position = position;
        }
        else{
            const pointB = this.makePointOnClick(view, position, shape);

            let line : LineByPoints;

            if(this instanceof LineSegmentBuilder){

                line = makeLineSegment(this.env, this.pointA, pointB);
            }
            else{

                line = makeRay(this.env, this.pointA, pointB);
            }

            addShapeSetRelations(view, line);

            this.pointA   = undefined;
            this.position = undefined;

            this.resetTool(line);
        }
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.pointA != undefined){
            if( isPoint(shape)){

                this.position = shape.position;
            }
            else{

                this.position = position;
            }

            view.dirty = true;
        }
    }

    /**
     * @brief 入力途中の図形や選択状態をプレビュー表示する。
     * @param view 描画・入力・履歴を管理する表示。
     */
    drawTool(view : View){
        if(this.pointA != undefined){

            this.pointA.draw();
            view.drawLineRaw(this.pointA.position, this.position!, fgColor, defaultLineWidth);
        }
    }
}

/**
 * @brief 二点から線分を作るツールを表す。
 */
export class LineSegmentBuilder extends LineByPointsBuilder {
}

/**
 * @brief 始点を再指定して多角形を閉じるツールを表す。
 */
export class PolygonBuilder extends Builder {
    /**
     * @brief 入力または定義に使う頂点列。
     */
    points : Point[] = [];
    /**
     * @brief 辺または選択された線の列。
     */
    lines  : AbstractLine[] = [];
    /**
     * @brief 直前に入力または移動した座標。
     */
    lastPosition : Vec2 | undefined;

    /**
     * @brief まだ履歴へ登録していない入力途中の図形を列挙する。
     * @return 取得・生成した描画・所属・制約を持つ図形の配列。
     */
    pendingShapes() : Shape[] {
        return this.points;
    }

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){

        const point = this.makePointOnClick(view, position, shape);

        if(this.points.length != 0){

            const pointA = last(this.points);
            let line = getCommonLineOfPoints(this.env, pointA, point);
            if(line == undefined){

                line = makeLineSegment(this.env, pointA, point);
            }

            this.lines.push(line);
        }

        if(3 <= this.points.length && this.points[0] == point){

            const polygon = new Polygon(this.env, { points : this.points, lines : this.lines });
            addShapeSetRelations(view, polygon);

            this.resetTool(polygon);
            this.points = [];
            this.lines  = [];
        }
        else{
            point.setMode(ShapeMode.depend);

            this.points.push(point);
        }
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.points.length != 0){

            this.lastPosition = position;
            this.env.view!.dirty = true;
        }
    }

    /**
     * @brief 入力途中の図形や選択状態をプレビュー表示する。
     * @param view 描画・入力・履歴を管理する表示。
     */
    drawTool(view: View): void {
        if(this.points.length != 0 && this.lastPosition != undefined){

            this.points.forEach(
                /**
                 * @brief 各要素へ表示・状態の更新を適用する。
                 * @param x X成分または演算の入力値。
                 */
                x => x.draw());

            for(const [idx, point] of this.points.entries()){
                let position : Vec2;

                if(idx + 1 < this.points.length){
                    position = this.points[idx + 1].position;
                }
                else{
                    position = this.lastPosition;
                }

                view.drawLineRaw(point.position, position, dependColor, defaultLineWidth);
            }
        }
    }
}

/**
 * @brief 指定点を通る平行線を作るツールを表す。
 */
export class ParallelLineBuilder extends Builder {
    /**
     * @brief 参照する線。
     */
    line  : AbstractLine | undefined;
    /**
     * @brief 指定された点。
     */
    point : Point | undefined;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if( isPoint(shape)){

            this.point  = this.makePointOnClick(view, position, shape);
            this.point.setMode(ShapeMode.depend);
        }
        else if( isAbstractLine(shape)){
            this.line = shape;
            this.line.setMode(ShapeMode.depend);
        }

        if(this.line != undefined && this.point != undefined){

            const parallel_line = new ParallelLine(this.env,  { lineKind : LineKind.line, pointA : this.point, line : this.line } );
            addShapeSetRelations(view, parallel_line);

            this.line  = undefined;
            this.point = undefined;

            this.resetTool(parallel_line);
        }
    }
}

/**
 * @brief 線上の点を通る垂線を作るツールを表す。
 */
export class PerpendicularLineBuilder extends Builder {
    /**
     * @brief 参照する線。
     */
    line   : AbstractLine | undefined;
    /**
     * @brief 基準となる端点。
     */
    pointA : Point | undefined;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if( isAbstractLine(shape)){
            this.line = shape;
        }
        else if( isPoint(shape)){

            this.pointA = shape;
        }

        if(this.line != undefined && this.pointA != undefined){

            if(this.line.includesPoint(this.pointA)){

                const line = new PerpendicularLine(this.env, { lineKind : LineKind.line, line : this.line, pointA : this.pointA });
                addShapeSetRelations(view, line);

                this.line  = undefined;
                this.pointA = undefined;

                this.resetTool(line);
            }
            else{

                msg("The point is not on the line.");
            }
        }
    }
}

/**
 * @brief 二図形の交点を作るツールを表す。
 */
export class IntersectionBuilder extends Builder {
    /**
     * @brief 交点作成で最初に選んだ図形。
     */
    shape1 : AbstractLine | CircleArc | undefined;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if( isAbstractLine(shape) ||  isCircleArc(shape)){
            if(this.shape1 == undefined){
                this.shape1 = shape;
                this.shape1.setMode(ShapeMode.depend);
            }
            else{
                this.shape1.setMode(ShapeMode.none);

                let new_shape : Shape;
                if( isAbstractLine(this.shape1) && isAbstractLine(shape)){

                    const [ lineA, lineB ] = [ this.shape1, shape ];
                    const position = calcLineLineIntersection(lineA, lineB);

                    new_shape = new LineLineIntersection(this.env, { lineA, lineB, position });
                }
                else if( isCircleArc(this.shape1) &&  isCircleArc(shape)){
                    const pointA = Point__fromArgs(this.env, Vec2.zero())
                    const pointB = Point__fromArgs(this.env, Vec2.zero())
                    new_shape = new ArcArcIntersection(this.env, { arc1 : this.shape1, arc2 : shape, pointA, pointB });
                }
                else{
                    let line : AbstractLine;
                    let circle : CircleArc;

                    if(this.shape1 instanceof AbstractLine){
                        line = this.shape1;
                        circle = shape as CircleArc;
                    }
                    else{
                        circle = this.shape1;
                        line = shape as AbstractLine;
                    }

                    const pointA = Point__fromArgs(this.env, Vec2.zero());
                    const pointB = Point__fromArgs(this.env, Vec2.zero());
                    new_shape = new LineArcIntersection(this.env,  { line, arc : circle, pointA, pointB });
                }

                addShapeSetRelations(view, new_shape);

                this.shape1 = undefined;
                this.resetTool(new_shape);
            }
        }
    }
}

/**
 * @brief 二線とクリック側から角を作るツールを表す。
 */
export class AngleBuilder extends Builder {
    /**
     * @brief 最初に選んだ線。
     */
    line1 : AbstractLine | undefined;
    /**
     * @brief 最初に指定した座標。
     */
    pos1  : Vec2 | undefined;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape instanceof AbstractLine){
            if(this.line1 == undefined){

                this.line1 = shape;
                this.line1.setMode(ShapeMode.depend);

                this.pos1  = position;
            }
            else{
                const [lineA, pos1, lineB, pos2] = [this.line1, this.pos1!, shape, position];
                lineB.setMode(ShapeMode.depend);

                lineA.calc();
                lineB.calc();

                const common_point = getCommonPointOfLines(this.env, lineA, lineB);
                if(common_point == undefined){
                    throw new MyError();
                }

                const directionA = Math.sign(pos1.sub(common_point.position).dot(lineA.e));
                const directionB = Math.sign(pos2.sub(common_point.position).dot(lineB.e));

                let angleMark = 1;
                if(isPerpendicular(this.env, lineA, lineB)){
                    angleMark = NotationState.Angle__RightAngleMark;
                }

                const target = new Angle(this.env, { angleMark, lineA, directionA, lineB, directionB });
                target.calc();
                addShapeSetRelations(view, target);

                this.line1 = undefined;
                this.resetTool(target);
            }
        }
    }
}

/**
 * @brief 二点と離れ量から寸法線を作るツールを表す。
 */
export class DimensionLineBuilder extends Builder {
    /**
     * @brief 基準となる端点。
     */
    pointA : Point | undefined;
    /**
     * @brief もう一方の端点。
     */
    pointB : Point | undefined;
    /**
     * @brief 入力中の寸法線。
     */
    dimLine : DimensionLine | undefined;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.dimLine == undefined){
            if(shape instanceof Point){

                if(this.pointA == undefined){
                    this.pointA = this.makePointOnClick(view, position, shape);
                    this.pointA.setMode(ShapeMode.depend);
                }
                else{
                    this.pointB = this.makePointOnClick(view, position, shape);
                    this.pointB.setMode(ShapeMode.depend);

                    const caption = new TextBlock(this.env, { text : "\\int \\frac{1}{2}", isTex : true, offset : Vec2.zero() });

                    this.dimLine = new DimensionLine(this.env, { caption, pointA: this.pointA, pointB: this.pointB, shift : 0 });
                }

                this.env.view!.dirty = true;
            }
        }
        else{

            addShapeSetRelations(view, this.dimLine);
            this.resetTool(this.dimLine);

            this.pointA  = undefined;
            this.pointB  = undefined;
            this.dimLine = undefined;
        }
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.dimLine != undefined){

            const normal = this.pointB!.sub(this.pointA!).rot90().unit();
            const shift  = position.sub(this.pointB!.position).dot(normal);
            this.dimLine.setShift( shift );
        }
    }

    /**
     * @brief 入力途中の図形や選択状態をプレビュー表示する。
     * @param view 描画・入力・履歴を管理する表示。
     */
    drawTool(view: View): void {
        if(this.dimLine != undefined){
            this.dimLine.draw();
        }
    }
}

/**
 * @brief 線または二点に長さ記号を付けるツールを表す。
 */
export class LengthSymbolBuilder extends LineByPointsBuilder {

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape instanceof LineByPoints){
            const symbol = new LengthSymbol(this.env, {pointA : shape.pointA, pointB : shape.pointB, lengthKind : 0});
            addShapeSetRelations(view, symbol);
        }
        else{
            if(this.pointA == undefined){
                this.pointA = this.makePointOnClick(view, position, shape);
                this.position = position;
            }
            else{
                const clicked_point = this.makePointOnClick(view, position, shape);
                const [pointA, pointB] = sortShape<Point>([ this.pointA, clicked_point ]);

                let line = getCommonLineOfPoints(this.env, pointA, pointB);
                if(line == undefined){

                    line = makeLineSegment(this.env, pointA, pointB);
                    // msg(`make line:${pointA.id} - ${line.id} - ${pointB.id}`);
                    addShapeSetRelations(view, line);
                }

                const symbol = new LengthSymbol(this.env, { pointA, pointB, lengthKind : 0});
                addShapeSetRelations(view, symbol);

                this.pointA   = undefined;
                this.position = undefined;

                this.resetTool(symbol);
            }
        }
    }
}

/**
 * @brief 文字を配置するツールを表す。
 */
export class TextBlockBuilder extends Builder {
    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        const text_block = new TextBlock(this.env, { text : "Text", isTex : false, offset : position });
        text_block.updateTextPosition();

        addShapeSetRelations(view, text_block);
        this.resetTool(text_block);
    }
}

/**
 * @brief 記述の対象一覧を編集するツールを表す。
 */
export class StatementBuilder extends Builder {
    /**
     * @brief 編集している記述。
     */
    statement : Statement;
    /**
     * @brief 明示的に指定した対象一覧。
     */
    specifiedShapes : Shape[] = [];

    /**
     * @brief 記述の対象一覧を編集するツールを初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param statement 編集する記述。
     */
    constructor(env: Env, statement? : Statement){
        super(env);

        if(statement == undefined){

            this.statement = new Statement(env, { shapes : [] });

            env.view!.addShape(this.statement);
        }
        else{
            this.statement = statement;
        }

        propertyServices.showProperty(env, this.statement, 0);
    }

    /**
     * @brief 通常指定とCtrlによる複数指定を記述の対象一覧へ反映する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async clickWithMouseEvent(event : MouseEvent, view : View, position : Vec2, shape : MathEntity | undefined){
        if(shape != undefined){
            let selected_shape = shape;

            if(event.ctrlKey){

                if(shape instanceof Shape){
                    shape.setMode(ShapeMode.depend);
                    this.specifiedShapes.push(shape);
                }

                return;
            }
            else{

                if(this.specifiedShapes.length != 0){

                    if(shape instanceof Shape){

                        this.specifiedShapes.push(shape);

                        this.statement.selectedShapes.push(... this.specifiedShapes);

                        this.specifiedShapes.forEach(
                            /**
                             * @brief 各要素へ表示・状態の更新を適用する。
                             * @param x X成分または演算の入力値。
                             */
                            x => x.setMode(ShapeMode.none));
                        this.specifiedShapes = [];
                    }
                    else{
                        return;
                    }
                }
                else{

                    this.statement.selectedShapes.push(shape);
                }
            }

            const button = makeShapeButton(this.env, selected_shape, false);
            button.button.style.position = "";

            if(this.env.property.ShapesProperty__one!.buttonsUI instanceof Grid){
                this.env.property.ShapesProperty__one!.buttonsUI.addChild(button);
            }
            else{
                throw new MyError();
            }
        }
    }
}

/**
 * @brief 合同・相似の二組の頂点入力を表す。
 */
abstract class TriangleCongruenceSimilarityBuilder extends Builder {
    /**
     * @brief 対応する二つの三角形の入力状態。
     */
    trianglePairSelector = new TrianglePairSelector(this.env);

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        this.trianglePairSelector.click(view, position, shape);
        if(this.trianglePairSelector.done()){

            const triangle_statement = this.makeTriangleCongruenceSimilarity(this.trianglePairSelector.triangleA!, this.trianglePairSelector.triangleB!);
            if(triangle_statement != undefined){

                addShapeSetRelations(view, triangle_statement);

                this.resetTool(triangle_statement);
            }
            else{

                this.resetTool(undefined);
            }

            this.trianglePairSelector.clear();
        }
    }

    /**
     * @brief 入力途中の図形や選択状態をプレビュー表示する。
     * @param view 描画・入力・履歴を管理する表示。
     */
    drawTool(view : View){
        this.trianglePairSelector.drawTool(view);
    }

    /**
     * @brief 入力された二つの三角形について合同または相似の結果を生成する。
     * @param A 一方の配列または集合。
     * @param B 他方の配列または集合。
     * @return 取得・生成した理由・対象・補助対象を持つ記述。
     */
    abstract makeTriangleCongruenceSimilarity(A : Triangle, B : Triangle) : Statement | undefined;
}

/**
 * @brief 三角形の合同を判定するツールを表す。
 */
export class TriangleCongruenceBuilder extends TriangleCongruenceSimilarityBuilder {

    /**
     * @brief 入力された二つの三角形について合同または相似の結果を生成する。
     * @param A 一方の配列または集合。
     * @param B 他方の配列または集合。
     * @return 取得・生成した理由・対象・補助対象を持つ記述。
     */
    makeTriangleCongruenceSimilarity(A : Triangle, B : Triangle) : Statement | undefined {
        return makeTriangleCongruence(this.env, A, B);
    }
}

/**
 * @brief 三角形の相似を判定するツールを表す。
 */
export class TriangleSimilarityBuilder extends TriangleCongruenceSimilarityBuilder {

    /**
     * @brief 入力された二つの三角形について合同または相似の結果を生成する。
     * @param A 一方の配列または集合。
     * @param B 他方の配列または集合。
     * @return 取得・生成した理由・対象・補助対象を持つ記述。
     */
    makeTriangleCongruenceSimilarity(A : Triangle, B : Triangle) : Statement | undefined {
        return makeTriangleSimilarity(this.env, A, B);
    }
}

/**
 * @brief 理由を選んで等長を判定するツールを表す。
 */
export class LengthEqualityBuilder extends Builder {
    /**
     * @brief 比較または制約の基準となる長さ記号。
     */
    lengthSymbolA? : LengthSymbol;
    /**
     * @brief 比較または制約の相手となる長さ記号。
     */
    lengthSymbolB? : LengthSymbol;
    /**
     * @brief 等長の判定で選択した理由。
     */
    lengthEqualityReason : LengthEqualityReason | undefined;

    /**
     * @brief ツールの入力状態を初期化する。
     */
    async init(){
        this.lengthEqualityReason = await showMenu(this.env, LengthEqualityReason);
    }

    /**
     * @brief 保持する要素または入力途中の状態を空にする。
     */
    clear(){
        this.lengthSymbolA = undefined;
        this.lengthSymbolB = undefined;
        this.lengthEqualityReason = LengthEqualityReason.none;
    }

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        let lengthEquality : LengthEquality | undefined;

        if(shape instanceof LengthSymbol){
            if(this.lengthSymbolA == undefined){
                this.lengthSymbolA = shape;
                shape.setMode(ShapeMode.depend);
            }
            else if(this.lengthSymbolB == undefined){
                this.lengthSymbolB = shape;
                shape.setMode(ShapeMode.depend);

                switch(this.lengthEqualityReason!){
                case LengthEqualityReason.radii_equal:
                    lengthEquality = makeEqualLengthByRadiiEqual(this.env, this.lengthSymbolA, this.lengthSymbolB);
                    break;
                case LengthEqualityReason.common_circle:
                    this.env.showPrompt(TT("click the common circle."));
                    break;
                case LengthEqualityReason.congruent_triangles:
                    lengthEquality = makeEqualLengthByCongruentTriangles(this.env, this.lengthSymbolA, this.lengthSymbolB);
                    break;
                case LengthEqualityReason.equivalence_class:
                    lengthEquality = makeEqualLengthByEquivalenceClass(this.env, this.lengthSymbolA, this.lengthSymbolB);
                    break;

                default:
                    throw new MyError();
                }
            }
        }
        else{
            if(this.lengthSymbolA == undefined || this.lengthSymbolB == undefined){
                throw new MyError();
            }

            switch(this.lengthEqualityReason){
            // case LengthEqualityReason.radii_equal:
            case LengthEqualityReason.common_circle:
                if(shape instanceof CircleArc){
                    lengthEquality = makeEqualLengthByCommonCircle(this.env, this.lengthSymbolA, this.lengthSymbolB, shape);
                }
                break;
            case LengthEqualityReason.congruent_triangles:
                break;
            default:
                throw new MyError();
            }
        }

        if(lengthEquality != undefined){
            addShapeSetRelations(view, lengthEquality);
            this.resetTool(lengthEquality);
            this.clear();
        }
    }
}

/**
 * @brief 理由を選んで等角を判定するツールを表す。
 */
export class AngleEqualityBuilder extends Builder {
    /**
     * @brief 最初に選んだ角。
     */
    angleA? : Angle;
    /**
     * @brief 次に選んだ角。
     */
    angleB? : Angle;
    /**
     * @brief 等角の判定で選択した理由。
     */
    angleEqualityReason : AngleEqualityReason = AngleEqualityReason.none;

    /**
     * @brief ツールの入力状態を初期化する。
     */
    async init(){
        this.angleEqualityReason = await showMenu(this.env, AngleEqualityReason);
    }

    /**
     * @brief 保持する要素または入力途中の状態を空にする。
     */
    clear(){
        this.angleA = undefined;
        this.angleB = undefined;
        this.angleEqualityReason = AngleEqualityReason.none;
    }

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        let angleEquality : AngleEquality | undefined;

        if(this.angleA == undefined || this.angleB == undefined){

            if(shape instanceof Angle){
                if(this.angleA == undefined){
                    this.angleA = shape;
                    shape.setMode(ShapeMode.depend);
                }
                else if(this.angleB == undefined){
                    this.angleB = shape;
                    shape.setMode(ShapeMode.depend);

                    switch(this.angleEqualityReason){
                    case AngleEqualityReason.congruent_triangles:
                        angleEquality = makeAngleEqualityByCongruentTriangles(this.env, this.angleA, this.angleB);
                        break;
                    case AngleEqualityReason.similar_triangles:
                        angleEquality = makeAngleEqualityBySimilarTriangles(this.env, this.angleA, this.angleB);
                        break;
                    default:
                        throw new MyError();
                    }
                }
            }
        }
        else{

            switch(this.angleEqualityReason){
            case AngleEqualityReason.congruent_triangles:
                break;

            case AngleEqualityReason.similar_triangles:
                break;

            default:
                throw new MyError();
            }
        }

        if(angleEquality != undefined){

            addShapeSetRelations(view, angleEquality);
            this.resetTool(angleEquality);

            this.clear();
        }
    }
}

/**
 * @brief 等長または等角の制約を付けるツールを表す。
 */
export class EqualityConstraintBuilder extends Builder {
    /**
     * @brief 比較または制約の基準となる長さ記号。
     */
    lengthSymbolA? : LengthSymbol;
    /**
     * @brief 最初に選んだ角。
     */
    angleA? : Angle;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        let constraint : Constraint | undefined;

        if(shape instanceof LengthSymbol){
            if(this.lengthSymbolA == undefined){
                this.lengthSymbolA = shape;
                shape.setMode(ShapeMode.depend);
            }
            else{

                constraint = new LengthEqualityConstraint(this.env, {
                    lengthSymbolA : this.lengthSymbolA,
                    lengthSymbolB : shape
                });
            }
        }
        else if(shape instanceof Angle){
            if(this.angleA == undefined){
                this.angleA = shape;
                shape.setMode(ShapeMode.depend);
            }
            else{

                constraint = new AngleEqualityConstraint(this.env, {
                    shapes : [ this.angleA, shape ]
                });
            }
        }

        if(constraint != undefined){

            addShapeSetRelations(view, constraint);
            this.resetTool(constraint);

            this.lengthSymbolA = undefined;
            this.angleA = undefined;
        }
    }
}

/**
 * @brief 二線の方向制約を付ける入力処理を表す。
 */
abstract class ParallelPerpendicularLineBuilder extends Builder {
    /**
     * @brief 参照する線。
     */
    line  : AbstractLine | undefined;

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape instanceof AbstractLine){
            if(this.line == undefined){

                this.line = shape;
                this.line.setMode(ShapeMode.depend);
            }
            else{
                const [lineA, lineB] = sortShape<AbstractLine>([this.line, shape]);
                if(lineB instanceof LineByPoints){

                    let constraint : ParallelPerpendicularConstraint;

                    if(this instanceof ParallelConstraintBuilder){

                        constraint = new ParallelConstraint(this.env, { lineA, lineB });
                    }
                    else{
                        constraint = new PerpendicularConstraint(this.env, { lineA, lineB });
                    }

                    addShapeSetRelations(view, constraint);

                    this.line  = undefined;

                    this.resetTool(constraint);
                }
                else{
                    this.line.setMode(ShapeMode.none);
                    this.line = undefined;
                }

            }
        }
    }
}

/**
 * @brief 平行制約を付けるツールを表す。
 */
export class ParallelConstraintBuilder extends ParallelPerpendicularLineBuilder {
}

/**
 * @brief 垂直制約を付けるツールを表す。
 */
export class PerpendicularConstraintBuilder extends ParallelPerpendicularLineBuilder {
}

/**
 * @brief 二つの名前付き角の和がpiの式から補角関係を登録する。
 * @param env 状態と表示を所有する作図環境。
 * @param root 操作する数式木の根。
 */
function checkSupplementaryAngles(env: Env, root : App){
    if(root.isRootEq()){
        for(const [side1, side2] of permutation(root.args)){
            if(side1 instanceof RefVar && side1.name == "pi"){
                if(side2.isAdd()){
                    const add = side2 as App;
                    if(add.args.length == 2 && add.args.every(
                        /**
                         * @brief すべての要素に要求する条件を判定する。
                         * @param x X成分または演算の入力値。
                         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                         */
                        x => x instanceof RefVar)){
                        const all_angles = env.view!.allRealShapes().filter(
                            /**
                             * @brief 条件を満たす要素を残す。
                             * @param x X成分または演算の入力値。
                             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                             */
                            x => isAngle(x)) as Angle[];
                        const refs = add.args as RefVar[];

                        const angles = refs.map(
                            /**
                             * @brief 各要素を出力用の値へ変換する。
                             * @param x X成分または演算の入力値。
                             * @return 取得・生成した二線の向きと共通点で定義する角記号。
                             */
                            x => all_angles.find(
                            /**
                             * @brief 検索対象の要素が条件を満たすか調べる。
                             * @param y Y成分または演算の入力値。
                             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                             */
                            y => y.name == x.name));
                        if(angles.every(
                            /**
                             * @brief すべての要素に要求する条件を判定する。
                             * @param x X成分または演算の入力値。
                             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                             */
                            x => x != undefined)){
                            // msg(`check-Supplementary-Angles ${angles[0].name} ${angles[1].name}`);
                            addSupplementaryAngles(env, angles[0], angles[1]);
                        }
                    }
                }
            }
        }
    }
}

/**
 * @brief 図形由来の式を簡約し、文字表示と補角の関係を更新する。
 * @param env 状態と表示を所有する作図環境。
 * @param eqText 数式文字の項選択処理。
 */
async function simplifyEquationTextBlock(env: Env, eqText : EquationTextBlock){
    const textBlock = eqText.textBlock;
    const speech = env.createSpeech()
    eqText.equation = await simplify(speech, textBlock.div, eqText.equation) as App;

    textBlock.text = eqText.equation.tex();
    textBlock.updateTextDiv();

    checkSupplementaryAngles(env, eqText.equation);
}

/**
 * @brief 図形由来の等式を作るツールを表す。
 */
export class ShapeEquationBuilder extends Builder {
    /**
     * @brief 成立の理由を表す列挙値。
     */
    reason : ShapeEquationReason = ShapeEquationReason.none;
    /**
     * @brief 操作・制約・履歴の対象とする作図要素。
     */
    shapes : Shape[] = [];

    /**
     * @brief ツールの入力状態を初期化する。
     */
    async init(){
        this.reason  = await showMenu(this.env, ShapeEquationReason);
    }

    /**
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape == undefined || this.shapes.includes(shape)){
            return;
        }

        switch(this.reason){
        case ShapeEquationReason.sum_of_angles_is_pi:
        case ShapeEquationReason.sum_of_angles_is_equal:
        case ShapeEquationReason.exterior_angle_theorem:
            if(shape instanceof Angle){
                if(shape.name == ""){
                    msg(TT("The name of the shape is blank."))
                    return;
                }

                this.shapes.push(shape);
                shape.setMode(ShapeMode.depend);
                // msg(`click eq ${this.shapes.length}`);

                if(this.reason == ShapeEquationReason.exterior_angle_theorem && this.shapes.length == 3){
                    await this.finish(view);
                }
            }
            break;

        case ShapeEquationReason.sum_of_lengths_is_equal:
            throw new MyError();

        case ShapeEquationReason.sum_of_interior_angles_of_triangle_is_pi:
        case ShapeEquationReason.sum_of_interior_angles_of_quadrilateral_is_2pi:
            if(shape instanceof Point){

                this.shapes.push(shape);
                shape.setMode(ShapeMode.depend);

                const num_vertices = (this.reason == ShapeEquationReason.sum_of_interior_angles_of_triangle_is_pi ? 3 : 4);

                if(this.shapes.length == num_vertices){
                    await this.finish(view);
                }
            }
            break;

        default:
            throw new MyError();
        }
    }

    /**
     * @brief 現在の入力から結果を生成して完了させる。
     * @param view 描画・入力・履歴を管理する表示。
     */
    async finish(view : View){
        // msg(`finish shapes ${this.shapes.length}`);

        const shapeEquation = await makeShapeEquation(this.env, this.reason, this.shapes);
        if(shapeEquation != undefined){
            addShapeSetRelations(view, shapeEquation);
            this.resetTool(shapeEquation);

            await simplifyEquationTextBlock(this.env, shapeEquation);
        }

        this.shapes = [];
    }
}

/**
 * @brief 点の変更を記録するアニメーションツールを表す。
 */
export class MotionBuilder extends SelectionTool {
    /**
     * @brief 記録中の属性変更アニメーション。
     */
    animation : Motion;

    /**
     * @brief 点の変更を記録するアニメーションツールを初期化する。
     * @param env 状態と表示を所有する作図環境。
     */
    constructor(env: Env){
        super(env);

        this.animation = new Motion(env, { propertyChanges : [] });
        env.view!.addShape(this.animation);

        propertyServices.showProperty(env, this.animation, 0);
    }
}

console.log(`Loaded: tool`);

/**
 * @brief 現在ツール以後の途中記録を除き、同じツールの入力状態を初期化する。
 * @param env 状態と表示を所有する作図環境。
 * @param view 描画・入力・履歴を管理する表示。
 */
export async function Builder__builderResetTool(env: Env, view : View){
    while(view.operations.length != 0){
        if( isToolSelection(lastItem(view.operations))){
            break;
        }
        view.operations.pop();
    }
    view.operations.forEach(
        /**
         * @brief 各要素へ表示・状態の更新を適用する。
         * @param x X成分または演算の入力値。
         */
        x => msg(x.dump()));

    env.tool.Builder__tool!.resetTool(undefined);

    await Builder__setToolByName(env, env.tool.Builder__toolName!, false);
}

/**
 * @brief 登録された名前からツールを切り替え、必要なら選択操作を記録する。
 * @param env 状態と表示を所有する作図環境。
 * @param tool_name 選択するツールの登録名。
 * @param record_operation ツール選択を操作列へ記録する場合はtrue。
 */
export async function Builder__setToolByName(env: Env, tool_name : string, record_operation : boolean){
    env.tool.Builder__toolName = tool_name;
    env.tool.Builder__tool = makeToolByType(env, tool_name);

    if(record_operation){
        if(tool_name != "SelectionTool" && tool_name != "RangeTool"){
            env.view!.addOperation(new ToolSelection(env, tool_name))
        }
    }

    await env.tool.Builder__tool.init();
    if(tool_name == "RangeTool"){
        msg(`dump:\n${env.view!.operations.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した文字列。
             */
            x => x.dump()).join("\n")}`);
    }
}

/**
 * @brief 履歴で選んだ記述の種類に対応する編集ツールへ切り替える。
 * @param env 状態と表示を所有する作図環境。
 * @param shape 操作する作図要素。
 */
export function Builder__setToolByShape(env: Env, shape : Statement) : void {
    if( isTriangleCongruence(shape)){

        msg("set Triangle Congruence Builder");
        env.tool.Builder__tool = new TriangleCongruenceBuilder(env);
    }
    else if( isLengthEquality(shape)){

        msg("set Equal Length Builder");
        env.tool.Builder__tool = new LengthEqualityBuilder(env);
    }
    else{

        msg("set Statement Builder");
        env.tool.Builder__tool = new StatementBuilder(env, shape);
    }
}

/**
 * @brief 通常の作図ツールの登録一覧。クラス名が保存・再生の識別子になる。
 */
const tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][] = [
    [ SelectionTool             , "selection"          , TT("selection")          , [  ] ],
    [ PointBuilder              , "point"              , TT("point")              , [ Point ] ],
    [ IntersectionBuilder       , "intersection"       , TT("intersection")       , [ LineLineIntersection, LineArcIntersection, ArcArcIntersection ] ],
    [ LineSegmentBuilder        , "line_segment"       , TT("line segment")       , [ LineByPoints ] ],
    [ PolygonBuilder            , "polygon"            , TT("polygon")            , [ Polygon ] ],
    [ PerpendicularLineBuilder  , "perpendicular_line" , TT("perpendicular")      , [ PerpendicularLine ] ],
    [ ParallelLineBuilder       , "parallel_line"      , TT("parallel line")      , [ ParallelLine ] ],
    [ CircleByPointBuilder      , "circle_by_point"    , TT("circle by point")    , [ CircleByPoint ] ],
    [ CircleByRadiusBuilder     , "circle_by_radius"   , TT("circle by radius")   , [ CircleByRadius ] ],
    [ ArcByPointBuilder         , "arc_by_point"       , TT("arc by point")       , [ ArcByPoint ] ],
    [ ArcByRadiusBuilder        , "arc_by_radius"      , TT("arc by radius")      , [ ArcByLengthSymbol, ArcByCircle ] ],
    [ AngleBuilder              , "angle"              , TT("angle")              , [ Angle ] ],
    [ LengthSymbolBuilder       , "length_symbol"      , TT("length symbol")      , [ LengthSymbol ] ],
    [ TriangleCongruenceBuilder , "triangle_congruence", TT("triangle congruence"), [ TriangleCongruence ] ],
    [ TriangleSimilarityBuilder , "triangle_similarity", TT("triangle similarity"), [ TriangleSimilarity ] ],
    [ LengthEqualityBuilder     , "equal_length"       , TT("equal length")       , [ LengthEquality ] ],
    [ AngleEqualityBuilder      , "equal_angle"        , TT("equal angle")        , [ AngleEquality ] ],
    [ EqualityConstraintBuilder , "equality_constraint", TT("equality constraint"), [ LengthEqualityConstraint, AngleEqualityConstraint ] ],
    [ ParallelConstraintBuilder , "parallel_constraint", TT("parallel constraint"), [ ParallelConstraint ]],
    [ PerpendicularConstraintBuilder , "perpendicular_constraint" , TT("perpendicular constraint"), [ PerpendicularConstraint ]],
    [ ShapeEquationBuilder      , "shape_equation"     , TT("shape equation")     , [ ShapeEquation ] ],
    [ TextBlockBuilder          , "text"               , TT("text")               , [ TextBlock ] ],
];

/**
 * @brief 編集時に使えるツールの登録一覧。
 */
const edit_tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][] = [
    [ RangeTool                 , "range"              , TT("range")              , [  ] ],
    [ EllipseBuilder            , "ellipse"            , TT("ellipse")            , [ Ellipse ] ],
    [ DimensionLineBuilder      , "dimension_line"     , TT("dimension line")     , [ DimensionLine ] ],
    [ StatementBuilder          , "statement"          , TT("statement")          , [ Statement ] ],
    [ MotionBuilder             , "animation"          , TT("animation")          , [ Motion ] ],
];

/**
 * @brief 作図画面の生成前に通常用・編集用のツール一覧を登録する。
 * @details クラス名を操作JSONのツール名に使う。登録一覧をtool_context.tsへ接続し、playback.tsと同じ識別子で選択できるようにする。
 * @details ツール一覧の登録は、画面を生成する前に一度行う。
 */
export function initializeToolCatalog(): void {
    setToolList(tool_list, edit_tool_list);
}
