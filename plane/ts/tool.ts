/**
 * @file plane/ts/tool.ts
 * @brief クリック・選択・ドラッグを図形や命題へ変換する作図ツール群。画面への登録はtool_context.tsへ公開する。
 */
import type { Env } from "./env";
/**
 * @brief 作図ツール、選択・解除・リセットと、使用するクラスの一覧。
 */
import { initHashTerm, setHashTerm, simplify } from "@algebra";
import { assert, last, msg, MyError, permutation, TT, Vec2 } from "@i18n";
import { fgColor, Grid } from "@layout";
import type { App, Term } from "@parser";
import { parseMath, RefVar, renderKatexSub } from "@parser";
import { lastItem } from "./collections";
import type { Constraint, ParallelPerpendicularConstraint } from "./constraint";
import { AngleEqualityConstraint, LengthEqualityConstraint, ParallelConstraint, PerpendicularConstraint } from "./constraint";
import { AngleEquality, makeAngleEqualityByAngleBisector, makeAngleEqualityByCongruentTriangles, makeAngleEqualityByIsoscelesTriangleBaseAngles, makeAngleEqualityByParallelLines, makeAngleEqualityByParallelogramOppositeAngles, makeAngleEqualityBySimilarTriangles, makeAngleEqualityByVertical_angles } from "./deduction/angle_equality";
import { ExprTransform, makeExprTransformByAddEquation, makeExprTransformByDividingEquation, makeExprTransformByEquality, makeExprTransformBySubstitution, makeExprTransformByTransposition } from "./deduction/expr_transform";
import { isLengthEquality, LengthEquality, makeEqualLengthByCommonCircle, makeEqualLengthByCongruentTriangles, makeEqualLengthByEquivalenceClass, makeEqualLengthByParallelLines, makeEqualLengthByParallelogramDiagonalBisection, makeEqualLengthByParallelogramOppositeSides, makeEqualLengthByRadiiEqual } from "./deduction/length_equality";
import { makeParallelDetectorByCorrespondingAlternateAnglesEqual, makeParallelDetectorByParallelogram, makeParallelDetectorBySupplementaryAngles, ParallelDetector } from "./deduction/parallel_detector";
import { makeEquationProposition, makeShapeProposition, Proposition } from "./deduction/proposition";
import type { TriangleQuadrilateralDetector } from "./deduction/quadrilateral";
import { makeQuadrilateralClassifier, ParallelogramClassifier, RhombusClassifier } from "./deduction/quadrilateral";
import { enumToImgName } from "./deduction/reasons";
import { makeShapeEquation, ShapeEquation } from "./deduction/shape_equation";
import { isTriangleCongruence, makeTriangleCongruence, TriangleCongruence } from "./deduction/triangle_congruence";
import { makeIsoscelesTriangleDetector, TriangleDetector } from "./deduction/triangle_detector";
import { makeTriangleSimilarity, TriangleSimilarity } from "./deduction/triangle_similarity";
import { Angle, DimensionLine, isAngle, isLengthSymbol, LengthSymbol } from "./dimension_symbol";
import { defaultLineWidth, dependColor, NotationState } from "./display_settings";
import { showPrompt } from "./dom";
import { AngleEqualityReason, ExprTransformReason, IsoscelesTriangleReason, LengthEqualityReason, LineKind, ParallelogramReason, ParallelReason, PropositionReason, RhombusReason, ShapeEquationReason, ShapeMode, ShapeType } from "./enums";
import type { EquationTextBlock } from "./equation_text";
import { AngleBisector, ArcArcIntersection, CircleCircleTangent, CirclePointTangent, FootOfPerpendicular, LineArcIntersection, LineLineIntersection, Midpoint, Motion, PerpendicularLine } from "./geometry";
import { calcFootFrom2Pos, calcLineLineIntersection, MinMaxXY } from "./geometry_math";
import { toClockwisePoints } from "./geometry_order";
import type { MathEntity, TermRect } from "./json";
import { TextBlock } from "./json";
import { inputTextPrompt, isClickShape, isToolSelection, ToolSelection } from "./operation";
import { propertyServices } from "./property_context";
import { addShapeSetRelations, addSupplementaryAngles, getCommonLineOfPoints, getCommonPointOfLines, isPerpendicular } from "./relations";
import { showMenu } from "./selection_dialog";
import { AbstractLine, Arc__getAngles, ArcByCircle, ArcByLengthSymbol, ArcByPoint, Circle, CircleArc, CircleByPoint, CircleByRadius, Ellipse, isAbstractLine, isCircle, isCircleArc, isPoint, LineByPoints, makeLineSegment, makeRay, ParallelLine, Point, Point__fromArgs, Polygon, Quadrilateral, Shape, Triangle } from "./shape";
import { makeShapeButton } from "./shape_history";
import { sortShape } from "./shape_order";
import { Assumption, Statement } from "./statement";
import type { IShapesSelector } from "./tool_context";
import { makeToolByType, setToolList } from "./tool_context";
import type { View } from "./view";
/**
 * @brief 対象がShapeEquationBuilderのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がShapeEquationBuilderのインスタンスかを表す真偽値。
 */
export function isShapeEquationBuilder(obj : any) : obj is ShapeEquationBuilder {
    return obj instanceof ShapeEquationBuilder;
}

/**
 * @brief 対象がExprTransformBuilderのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がExprTransformBuilderのインスタンスかを表す真偽値。
 */
export function isExprTransformBuilder(obj : any) : obj is ExprTransformBuilder {
    return obj instanceof ExprTransformBuilder;
}

/**
 * @brief 対象がMotionBuilderのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がMotionBuilderのインスタンスかを表す真偽値。
 */
export function isMotionBuilder(obj : any) : obj is MotionBuilder {
    return obj instanceof MotionBuilder;
}

/**
 * @brief 指定個数の同種図形を選ぶ選択器の基底。
 */
abstract class shapesSelector implements IShapesSelector{
    /**
     * @brief 選択を完了するために必要な図形数。
     */
    numShapes : number;
    /**
     * @brief 処理・関係の対象となる図形の並び。
     */
    shapes     : Shape[] = [];

    /**
     * @brief shapesSelectorの初期状態を、定義に必要な引数と参照から設定する。
     * @param env この対象が所属する作図環境。
     * @param numShapes 必要な図形の個数。
     */
    constructor(
        /**
         * @brief この対象が所属する作図環境。
         */
         readonly env: Env, numShapes : number){
        this.numShapes = numShapes;
    }

    /**
     * @brief 選択できる図形の種類に一致するかを判定する派生クラスの契約。
     * @param shape 処理対象の図形。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    abstract isInstanceof(shape : Shape | undefined) : boolean;

    /**
     * @brief 選択中の図形列を空にする。
     */
    clear() : void {
        this.shapes = [];
    }

    /**
     * @brief 指定個数の同種図形を選ぶ選択器の基底として、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.isInstanceof(shape)){
            this.shapes.push(shape as Shape);
        }
    }

    /**
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view : View){
        this.shapes.forEach(
            /**
             * @brief この図形の表示内容を作図ビューへ描画する。
             * @param x 図形の処理対象。
             */
            x => x.draw());
    }

    /**
     * @brief 選択数が必要な図形数と一致するかを返す。
     * @return 選択数が必要な図形数と一致するかを表す真偽値。
     */
    done() : boolean {
        return this.shapes.length == this.numShapes;
    }
}

/**
 * @brief 直線を指定個数選ぶ選択器。
 */
export class LinesSelector extends shapesSelector {
    /**
     * @brief 直線の基底型に属する図形かを判定する。
     * @param shape 処理対象の図形。
     * @return 直線の基底型に属する図形かを表す真偽値。
     */
    isInstanceof(shape : Shape | undefined) : boolean {
        return  isAbstractLine(shape);
    }
}

/**
 * @brief 円・円弧を指定個数選ぶ選択器。
 */
export class CircleArcsSelector extends shapesSelector {
    /**
     * @brief 円・円弧の型に属する図形かを判定する。
     * @param shape 処理対象の図形。
     * @return 円・円弧の型に属する図形かを表す真偽値。
     */
    isInstanceof(shape : Shape | undefined) : boolean {
        return  isCircleArc(shape);
    }
}

/**
 * @brief 頂点の選択から多角形を確定する選択器。
 */
export class PolygonsSelector {
    /**
     * @brief 作成する多角形の頂点数。
     */
    numVertices : number;
    /**
     * @brief 図形を構成する点の並び。
     */
    points  : Point[] = [];
    /**
     * @brief 選択した頂点から確定した多角形。
     */
    polygon? : Polygon;

    /**
     * @brief PolygonsSelectorの初期状態を、定義に必要な引数と参照から設定する。
     * @param env この対象が所属する作図環境。
     * @param numVertices 必要な頂点の個数。
     */
    constructor(
        /**
         * @brief この対象が所属する作図環境。
         */
         readonly env: Env, numVertices : number){
        this.numVertices = numVertices;
    }

    /**
     * @brief 選択した頂点と確定した多角形を解除する。
     */
    clear(){
        this.points    = [];
        this.polygon  = undefined;
    }

    /**
     * @brief 頂点の選択から多角形を確定する選択器として、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if( isPoint(shape)){
            shape.setMode(ShapeMode.depend);

            this.points.push(shape);
            if(this.points.length == this.numVertices){

                if(this.numVertices == 3){

                    this.polygon = new Triangle(this.env, {
                        points : this.points,
                        lines : []
                    });
                }
                else if(this.numVertices == 4){
                    this.polygon = new Quadrilateral(this.env, {
                        points : this.points,
                        lines : []
                    });
                }
                else{
                    throw new MyError();
                }
            }
        }
    }

    /**
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view : View){
        this.env.view!.drawPartialPolygon(this.points, ShapeMode.depend);
    }

    /**
     * @brief 頂点の選択から多角形が確定したかを返す。
     * @return 頂点の選択から多角形が確定したかを表す真偽値。
     */
    done() : boolean {
        return this.polygon != undefined;
    }
}

/**
 * @brief 対応する頂点順を持つ二つの三角形を選ぶ選択器。
 */
export class TrianglePairSelector {
    /**
     * @brief 入力中の頂点から多角形を選ぶ補助選択器。
     */
    selector: PolygonsSelector;
    /**
     * @brief 一つ目に確定した三角形。
     */
    triangleA? : Triangle;
    /**
     * @brief 二つ目に確定した三角形。
     */
    triangleB? : Triangle;

    /**
     * @brief TrianglePairSelectorの初期状態を、定義に必要な引数と参照から設定する。
     * @param env この対象が所属する作図環境。
     */
    constructor(
        /**
         * @brief この対象が所属する作図環境。
         */
         readonly env: Env){
        this.selector = new PolygonsSelector(env, 3);
    }

    /**
     * @brief 確定した二つの三角形を選択順で返す。
     * @return 確定した二つの三角形。順序は選択順。
     */
    triangles() : [Triangle, Triangle] {
        return [ this.triangleA!, this.triangleB! ];
    }

    /**
     * @brief 作成中の多角形と二つの三角形の選択を解除する。
     */
    clear(){
        this.selector.clear();
        this.triangleA = undefined;
        this.triangleB = undefined;
    }

    /**
     * @brief 対応する頂点順を持つ二つの三角形を選ぶ選択器として、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        this.selector.click(view, position, shape);
        if(this.selector.done()){
            this.selector.polygon!.setMode(ShapeMode.depend);
            if(this.triangleA == undefined){
                this.triangleA = this.selector.polygon as Triangle;
            }
            else{

                this.triangleB = this.selector.polygon as Triangle;
            }

            this.selector.clear();
        }
    }

    /**
     * @brief 二つの三角形がともに確定したかを返す。
     * @return 二つの三角形がともに確定したかを表す真偽値。
     */
    done() : boolean {
        return this.triangleA != undefined && this.triangleB != undefined;
    }

    /**
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view : View){
        this.selector.drawTool(view);
        [this.triangleA, this.triangleB].filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 1番目の比較・演算対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x != undefined).forEach(
            /**
             * @brief この図形の表示内容を作図ビューへ描画する。
             * @param x 1番目の比較・演算対象。
             */
            x => x.draw());
    }

}

/**
 * @brief 四頂点の四角形を選ぶ選択器。
 */
export class QuadrilateralSelector extends PolygonsSelector {
    /**
     * @brief QuadrilateralSelectorの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     */
    constructor(env: Env){
        super(env, 4);
    }
}

/**
 * @brief 作図環境に所属し、入力から図形を生成するツールの基底。
 */
export class Builder {
    /**
     * @brief Builderの初期状態を、定義に必要な引数と参照から設定する。
     * @param env この対象が所属する作図環境。
     */
    constructor(
        /**
         * @brief この対象が所属する作図環境。
         */
         readonly env: Env) {}


    /**
     * @brief 図形の作成手順が完了したかどうか。
     */
    done : boolean = false;


    /**
     * @brief ツール初期化の拡張点。基底では処理しない。
     */
    async init(){
    }

    /**
     * @brief クリック処理の拡張点。基底では処理しない。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
    }

    /**
     * @brief 作成中の結果を確定し、ツールの終了処理を行う。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    async finish(view : View){
        throw new MyError();
    }

    /**
     * @brief 派生クラス向けのpointerdown処理の拡張点。現実装では処理しない。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
    }

    /**
     * @brief 派生クラス向けのpointermove処理の拡張点。現実装では処理しない。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
    }

    /**
     * @brief 派生クラス向けのpointerup処理の拡張点。現実装では処理しない。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    pointerup(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
    }

    /**
     * @brief 対象の現在位置を返す。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     * @return 現在の位置。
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
     * @brief 既存の点を再利用するか新しい点を作り、必要なら直線・円弧へ拘束してクリック記録へ結び付ける。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     * @return 対象の点。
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
     * @brief 作成途中の描画の拡張点。基底では処理しない。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view : View){
    }

    /**
     * @brief 直前操作に図形・関係履歴の位置を保存し、結果を確定してツール状態を初期化する。
     * @param shape 処理対象の図形。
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
        // 導出結果・関係・最後の操作の登録がそろった時点で、定理の主張を確認する。
        if (shape instanceof LengthEquality || shape instanceof AngleEquality) {
            this.env.theoremSave?.onProofCompleted(shape);
        }
    }

    /**
     * @brief 通常の図形一覧へまだ追加していない要素を返す。基底では空配列。
     * @return 処理対象の描画図形の配列。
     */
    pendingShapes() : Shape[] {
        return [];
    }
}

/**
 * @brief 図形の選択・移動と表示範囲の移動を行うツール。
 */
export class SelectionTool extends Builder {
    /**
     * @brief ドラッグ開始時のcanvas内のピクセル位置。
     */
    downOffset : Vec2 | undefined;

    /**
     * @brief 現在ドラッグ・編集する対象の図形。
     */
    selectedShape : Shape | undefined;
    /**
     * @brief ドラッグ開始時の表示範囲の下限。
     */
    minSave : Vec2 | undefined;
    /**
     * @brief ドラッグ開始時の表示範囲の上限。
     */
    maxSave : Vec2 | undefined;
    /**
     * @brief 移動前の点の位置。Motionの変更記録に使う。
     */
    oldPosition? : Vec2;

    /**
     * @brief 図形の選択・移動と表示範囲の移動を行うツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief ドラッグ開始位置・選択図形・表示範囲を保持し、図形へ押下を通知する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief ドラッグの差分で図形または表示範囲を動かし、属性表示を更新する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
                     * @brief 名前表示の位置更新の拡張点。
                     * @param x 図形の処理対象。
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
     * @brief 図形のドラッグを終了し、Motion作成中なら移動前後の位置を記録する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
 * @brief 矩形内の図形をまとめて選択する編集ツール。
 */
export class RangeTool extends Builder {
    /**
     * @brief 矩形内の対象として選ばれた図形。
     */
    selections : Shape[] = [];
    /**
     * @brief 矩形選択の開始位置。
     */
    downPosition? : Vec2;
    /**
     * @brief 矩形選択中の移動先。
     */
    movePosition? : Vec2;

    /**
     * @brief 矩形内の図形をまとめて選択する編集ツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        msg("range click");
    }

    /**
     * @brief 矩形選択の開始位置を保持し、前回の選択を解除する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        msg("range down");
        this.resetTool(undefined);
        this.downPosition = position;
        this.movePosition = undefined;
        this.selections = [];
    }

    /**
     * @brief 押下中の矩形を更新し、含まれる点や寸法記号などを選択する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief 矩形で選んだ対象の共通属性を表示する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    pointerup(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        msg("range up");
        if(this.selections.length != 0){

            propertyServices.showProperty(this.env, this.selections, 0);
        }
    }

    /**
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view: View): void {
        if(this.downPosition == undefined || this.movePosition == undefined){
            return;
        }

        this.env.view!.drawRect(undefined, this.downPosition, this.movePosition);
    }
}

/**
 * @brief クリックした位置へ点を作るツール。
 */
export class PointBuilder extends Builder {
    /**
     * @brief クリックした位置へ点を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
 * @brief 二点を選んで中点を作るツール。
 */
export class MidpointBuilder extends Builder {
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA : Point | undefined;

    /**
     * @brief 二点を選んで中点を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.pointA == undefined){

            if( isPoint(shape)){
                this.pointA = shape;
                this.pointA.setMode(ShapeMode.depend);
            }
        }
        else if( isPoint(shape)){
            const mid_point = new Midpoint(this.env,  { position:Vec2.zero(), pointA : this.pointA, pointB : shape  } );

            const lengthSymbolA = new LengthSymbol(this.env, {pointA : this.pointA, pointB : mid_point, lengthKind : 0});
            const lengthSymbolB = new LengthSymbol(this.env, {pointA : mid_point  , pointB : shape    , lengthKind : 0});

            const lengthEquality = new LengthEquality(this.env, {
                reason : LengthEqualityReason.midpoint,
                auxiliaryShapes : [ mid_point ],
                shapes : [ lengthSymbolA, lengthSymbolB ]
            });

            addShapeSetRelations(view, mid_point);
            addShapeSetRelations(view, lengthSymbolA);
            addShapeSetRelations(view, lengthSymbolB);
            addShapeSetRelations(view, lengthEquality);

            this.pointA      = undefined;
            this.resetTool(mid_point);
        }
    }
}

/**
 * @brief 中心と円周上の点を選んで円を作るツール。
 */
export class CircleByPointBuilder extends Builder {
    /**
     * @brief 円・円弧・楕円の中心点。
     */
    center? : Point;
    /**
     * @brief 対象の位置。
     */
    position? : Vec2;

    /**
     * @brief 中心と円周上の点を選んで円を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief 仮表示する円周上の位置を更新し、再描画を要求する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        this.position = position;
        this.env.view!.dirty = true;
    }

    /**
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view : View){
        if(this.center != undefined){

            const radius = this.position!.distance(this.center.position);
            this.env.view!.drawCircleRaw(this.center.position, radius, fgColor, defaultLineWidth);
        }
    }
}

/**
 * @brief 中心と寸法記号を使って半径を指定する円のツール。
 */
export class CircleByRadiusBuilder extends Builder {
    /**
     * @brief 円・円弧・楕円の中心点。
     */
    center?   : Point;
    /**
     * @brief 対象の位置。
     */
    position? : Vec2;

    /**
     * @brief 中心と寸法記号を使って半径を指定する円のツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief 中心が決まった後に、仮表示する半径の端を更新する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.center != undefined){

            this.position = this.getPosition(position, shape);
            this.env.view!.dirty = true;
        }
    }

    /**
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view : View){
        if(this.center != undefined){
            const radius = this.center.position.distance(this.position!);
            this.env.view!.drawCircleRaw(this.center.position, radius, fgColor, defaultLineWidth);
        }
    }
}

/**
 * @brief 中心・横軸点・縦半径を順に指定する楕円のツール。
 */
export class EllipseBuilder extends Builder {
    /**
     * @brief 円・円弧・楕円の中心点。
     */
    center : Point | undefined;
    /**
     * @brief 楕円の横軸を定める点。
     */
    xPoint : Point | undefined;
    /**
     * @brief 楕円の縦軸方向の半径。
     */
    radiusY = 0;

    /**
     * @brief 中心・横軸点・縦半径を順に指定する楕円のツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief 中心と横軸が決まった後に、移動位置から縦半径を計算する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.center != undefined && this.xPoint != undefined){
            this.radiusY = this.getRadiusY(position);
        }
    }

    /**
     * @brief 移動位置から横軸への射影点までの距離を縦半径として返す。
     * @param position 対象位置の二次元座標。
     * @return 計算または取得した数値。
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
 * @brief 中心と二つの端点を順に選ぶ円弧のツール。
 */
export class ArcByPointBuilder extends Builder {
    /**
     * @brief 円・円弧・楕円の中心点。
     */
    center : Point | undefined;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA : Point | undefined;
    /**
     * @brief 作成途中の図形を仮表示する直近の位置。
     */
    lastPosition : Vec2 | undefined;

    /**
     * @brief 中心と二つの端点を順に選ぶ円弧のツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief 仮の終了位置を更新し、円弧の再描画を要求する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        this.lastPosition = position;
        view.dirty = true;
    }

    /**
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view: View): void {
        [this.center, this.pointA].filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 1番目の比較・演算対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x != undefined).forEach(
            /**
             * @brief この図形の表示内容を作図ビューへ描画する。
             * @param x 点の処理対象。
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
 * @brief 円または寸法記号を半径の参照元にする円弧のツール。
 */
export class ArcByRadiusBuilder extends Builder {
    /**
     * @brief 円・円弧・楕円の中心点。
     */
    center?   : Point;
    /**
     * @brief 半径や長さの参照元となる寸法記号。
     */
    lengthSymbol? : LengthSymbol;
    /**
     * @brief 定義の参照元となる円。
     */
    circle? : CircleArc;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA? : Point;
    /**
     * @brief 対象の位置。
     */
    position? : Vec2;

    /**
     * @brief 円または寸法記号を半径の参照元にする円弧のツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief 開始点が決まった後に、仮の終了位置を更新する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.pointA != undefined){
             this.position = position;
            view.dirty = true;
       }
    }

    /**
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view: View): void {
        [this.center, this.lengthSymbol, this.circle, this.pointA].filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 1番目の比較・演算対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x != undefined).forEach(
            /**
             * @brief この図形の表示内容を作図ビューへ描画する。
             * @param x 1番目の比較・演算対象。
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
 * @brief 二点を選んで直線を作るツール。
 */
export class LineByPointsBuilder extends Builder {
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA? : Point;
    /**
     * @brief 対象の位置。
     */
    position? : Vec2;

    /**
     * @brief 二点を選んで直線を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief 既存の点または移動位置を仮の終点として保持する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view : View){
        if(this.pointA != undefined){

            this.pointA.draw();
            view.drawLineRaw(this.pointA.position, this.position!, fgColor, defaultLineWidth);
        }
    }
}

/**
 * @brief 二点を端点とする線分を作るツール。
 */
export class LineSegmentBuilder extends LineByPointsBuilder {
}

/**
 * @brief 頂点を順に指定して多角形を作るツール。
 */
export class PolygonBuilder extends Builder {
    /**
     * @brief 図形を構成する点の並び。
     */
    points : Point[] = [];
    /**
     * @brief 図形を構成する直線の並び。
     */
    lines  : AbstractLine[] = [];
    /**
     * @brief 作成途中の図形を仮表示する直近の位置。
     */
    lastPosition : Vec2 | undefined;

    /**
     * @brief 確定前の頂点を、選択・描画に使える図形として返す。
     * @return 処理対象の描画図形の配列。
     */
    pendingShapes() : Shape[] {
        return this.points;
    }

    /**
     * @brief 頂点を順に指定して多角形を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief 選択済みの頂点があれば、次の辺の仮の終点を更新する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.points.length != 0){

            this.lastPosition = position;
            this.env.view!.dirty = true;
        }
    }

    /**
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view: View): void {
        if(this.points.length != 0 && this.lastPosition != undefined){

            this.points.forEach(
                /**
                 * @brief この図形の表示内容を作図ビューへ描画する。
                 * @param x 点の処理対象。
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
 * @brief 参照直線と通過点を選んで平行線を作るツール。
 */
export class ParallelLineBuilder extends Builder {
    /**
     * @brief 定義の参照元となる直線。
     */
    line  : AbstractLine | undefined;
    /**
     * @brief 定義または操作の対象となる点。
     */
    point : Point | undefined;

    /**
     * @brief 参照直線と通過点を選んで平行線を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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

    /**
     * @brief 派生クラス向けのpointermove処理の拡張点。現実装では処理しない。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
    }
}

/**
 * @brief 参照直線と点を使う垂線の作成ツール。
 */
export class PerpendicularBuilder extends Builder {
    /**
     * @brief 定義または操作の対象となる点。
     */
    point : Point | undefined;
    /**
     * @brief 定義の参照元となる直線。
     */
    line  : AbstractLine | undefined;

    /**
     * @brief 参照直線と点を使う垂線の作成ツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.point == undefined &&  isPoint(shape)){
            this.point  = this.makePointOnClick(view, position, shape);
            this.point.setMode(ShapeMode.depend);
        }
        else if( isAbstractLine(shape)){
            this.line = shape;
        }

        if(this.point != undefined && this.line != undefined){

            const foot  = Point__fromArgs(this.env, Vec2.nan());
            const perpendicular = new FootOfPerpendicular(this.env, { lineKind : 3, pointA : this.point, line : this.line, foot });
            addShapeSetRelations(view, perpendicular);

            this.point = undefined;
            this.line  = undefined;

            this.resetTool(perpendicular);
    }
    }
}

/**
 * @brief 参照直線に垂直で指定点を通る直線を作るツール。
 */
export class PerpendicularLineBuilder extends Builder {
    /**
     * @brief 定義の参照元となる直線。
     */
    line   : AbstractLine | undefined;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA : Point | undefined;

    /**
     * @brief 参照直線に垂直で指定点を通る直線を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
 * @brief 選択した直線・円弧の組から交点を作るツール。
 */
export class IntersectionBuilder extends Builder {
    /**
     * @brief 交点作成で最初に選んだ直線または円弧。
     */
    shape1 : AbstractLine | CircleArc | undefined;

    /**
     * @brief 選択した直線・円弧の組から交点を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
 * @brief 円と点を選び、接線を作るツール。
 */
export class CirclePointTangentBuilder extends Builder {
    /**
     * @brief 定義の参照元となる円。
     */
    circle : Circle | undefined;
    /**
     * @brief 定義または操作の対象となる点。
     */
    point  : Point  | undefined;

    /**
     * @brief 円と点を選び、接線を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape instanceof Circle){

            this.circle = shape;
        }

        if(shape instanceof Point){
            this.point = this.makePointOnClick(view, position, shape);
        }

        if(this.circle != undefined && this.point != undefined){

            const tangent = new CirclePointTangent(this.env,  { circle : this.circle, point : this.point });
            addShapeSetRelations(view, tangent);

            this.circle = undefined;
            this.point  = undefined;
            this.resetTool(tangent);
        }
    }
}

/**
 * @brief 二円を選び、共通接線を作るツール。
 */
export class CircleCircleTangentBuilder extends Builder {
    /**
     * @brief 定義の参照元となる円。
     */
    circle : Circle | undefined;

    /**
     * @brief 二円を選び、共通接線を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape instanceof Circle){

            if(this.circle == undefined){
                this.circle = shape;
            }
            else{
                const tangent = new CircleCircleTangent(this.env,  { circle1 : this.circle, circle2 : shape });
                addShapeSetRelations(view, tangent);

                this.circle = undefined;
                this.resetTool(tangent);
            }
        }
    }
}

/**
 * @brief 二直線と選択位置から角の向きを決めるツールの基底。
 */
abstract class AbstractAngleBuilder extends Builder {
    /**
     * @brief 角を定めるために最初に選んだ直線。
     */
    line1 : AbstractLine | undefined;
    /**
     * @brief 最初の直線で向きを指定した位置。
     */
    pos1  : Vec2 | undefined;

    /**
     * @brief 二直線と選択位置から角の向きを決めるツールの基底として、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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

                let target : Angle | AngleBisector;

                if(this instanceof AngleBuilder){

                    let angleMark = 1;
                    if(isPerpendicular(this.env, lineA, lineB)){
                        angleMark = NotationState.Angle__RightAngleMark;
                    }

                    target = new Angle(this.env, { angleMark, lineA, directionA, lineB, directionB });
                    target.calc();

                    addShapeSetRelations(view, target);
                }
                else{

                    target = new AngleBisector(this.env, { lineKind : 0, lineA, directionA, lineB, directionB });

                    addShapeSetRelations(view, target);

                    const angleA = new Angle(this.env, { angleMark : 1, lineA, directionA, lineB : target, directionB : 1 });
                    const angleB = new Angle(this.env, { angleMark : 1, lineA : target, directionA : 1, lineB, directionB });

                    const angleEquality = makeAngleEqualityByAngleBisector(this.env, angleA, angleB, target);

                    addShapeSetRelations(view, angleA);
                    addShapeSetRelations(view, angleB);
                    addShapeSetRelations(view, angleEquality);
                }

                this.line1 = undefined;
                this.resetTool(target);
            }
        }
    }
}

/**
 * @brief 二直線の角を表示する記号を作るツール。
 */
export class AngleBuilder extends AbstractAngleBuilder {
}

/**
 * @brief 指定した角の二等分線を作るツール。
 */
export class AngleBisectorBuilder extends AbstractAngleBuilder {
}

/**
 * @brief 二点を選び、ずらす量を指定して寸法線を作るツール。
 */
export class DimensionLineBuilder extends Builder {
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA : Point | undefined;
    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB : Point | undefined;
    /**
     * @brief 端点を確定し、ずらす量を調整中の寸法線。
     */
    dimLine : DimensionLine | undefined;

    /**
     * @brief 二点を選び、ずらす量を指定して寸法線を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief 寸法線が作成中なら、線分の法線方向への移動量を反映する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.dimLine != undefined){

            const normal = this.pointB!.sub(this.pointA!).rot90().unit();
            const shift  = position.sub(this.pointB!.position).dot(normal);
            this.dimLine.setShift( shift );
        }
    }

    /**
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view: View): void {
        if(this.dimLine != undefined){
            this.dimLine.draw();
        }
    }
}

/**
 * @brief 二点間の長さを示す寸法記号を作るツール。
 */
export class LengthSymbolBuilder extends LineByPointsBuilder {

    /**
     * @brief 二点間の長さを示す寸法記号を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
 * @brief 入力した文字を作図へ配置するツール。
 */
export class TextBlockBuilder extends Builder {
    /**
     * @brief 入力した文字を作図へ配置するツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        const text_block = new TextBlock(this.env, { text : "Text", isTex : false, offset : position });
        text_block.updateTextPosition();

        addShapeSetRelations(view, text_block);
        this.resetTool(text_block);
    }
}

/**
 * @brief 入力した等式を仮定として追加するツール。
 */
export class AssumptionBuilder extends Builder {
    /**
     * @brief 等式の入力を求め、取り消されなければ解析して仮定を生成する。
     */
    async init(){
        const view = this.env.view!;

        const mathText = inputTextPrompt(this.env, TT("Enter a mathematical expression."));
        if(mathText == null){
            Builder__cancelTool(this.env);
        }
        else{
            const equation = parseMath(mathText) as App;

            let assumption : Assumption;
            assumption = new Assumption(this.env, {equation});
            addShapeSetRelations(view, assumption);
        }
    }
}

/**
 * @brief 既存命題の対象図形を指定するツール。
 */
export class StatementBuilder extends Builder {
    /**
     * @brief 図形の指定を編集する対象の命題。
     */
    statement : Statement;
    /**
     * @brief Ctrl操作などで明示的に指定した補助図形。
     */
    specifiedShapes : Shape[] = [];

    /**
     * @brief StatementBuilderの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param statement 処理対象の命題または導出結果。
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
     * @brief Ctrl選択した補助図形やクリック対象を命題の選択へ反映する。
     * @param event 操作位置や入力内容を持つイベント。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
                             * @brief 選択・依存・対象などの表示モードを設定する。
                             * @param x 図形の処理対象。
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
 * @brief 二つの三角形を選んで合同・相似を判定する共通ツール。
 */
abstract class TriangleCongruenceSimilarityBuilder extends Builder {
    /**
     * @brief 合同・相似の対応を指定する二三角形の選択器。
     */
    trianglePairSelector = new TrianglePairSelector(this.env);

    /**
     * @brief 二つの三角形を選んで合同・相似を判定する共通ツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view : View){
        this.trianglePairSelector.drawTool(view);
    }

    /**
     * @brief 選択した二三角形から合同または相似を作る派生クラスの契約。
     * @param A 一つ目の三角形。
     * @param B 二つ目の三角形。
     * @return 図形の関係を表す命題。取得・生成できない場合はundefined。
     */
    abstract makeTriangleCongruenceSimilarity(A : Triangle, B : Triangle) : Statement | undefined;
}

/**
 * @brief 二つの三角形を選んで合同条件を調べるツール。
 */
export class TriangleCongruenceBuilder extends TriangleCongruenceSimilarityBuilder {
    /**
     * @brief TriangleCongruenceBuilderの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param triangleCongruence 三角形の合同を示す導出結果。
     */
    constructor(env: Env, triangleCongruence? : TriangleCongruence){
        super(env);
    }

    /**
     * @brief 選択した二三角形の合同条件を判定する。
     * @param A 一つ目の三角形。
     * @param B 二つ目の三角形。
     * @return 図形の関係を表す命題。取得・生成できない場合はundefined。
     */
    makeTriangleCongruenceSimilarity(A : Triangle, B : Triangle) : Statement | undefined {
        return makeTriangleCongruence(this.env, A, B);
    }
}

/**
 * @brief 二つの三角形を選んで相似条件を調べるツール。
 */
export class TriangleSimilarityBuilder extends TriangleCongruenceSimilarityBuilder {
    /**
     * @brief TriangleSimilarityBuilderの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param triangleSimilarity 三角形の相似を示す導出結果。
     */
    constructor(env: Env, triangleSimilarity? : TriangleSimilarity){
        super(env);
    }

    /**
     * @brief 選択した二三角形の相似条件を判定する。
     * @param A 一つ目の三角形。
     * @param B 二つ目の三角形。
     * @return 図形の関係を表す命題。取得・生成できない場合はundefined。
     */
    makeTriangleCongruenceSimilarity(A : Triangle, B : Triangle) : Statement | undefined {
        return makeTriangleSimilarity(this.env, A, B);
    }
}

/**
 * @brief 理由と寸法記号を選んで等長を導くツール。
 */
export class LengthEqualityBuilder extends Builder {
    /**
     * @brief 一つ目の寸法記号。
     */
    lengthSymbolA? : LengthSymbol;
    /**
     * @brief 二つ目の寸法記号。
     */
    lengthSymbolB? : LengthSymbol;
    /**
     * @brief 等長を導くために選択した理由。
     */
    lengthEqualityReason : LengthEqualityReason | undefined;

    /**
     * @brief 合同・相似の対応を指定する二三角形の選択器。
     */
    trianglePairSelector : TrianglePairSelector | undefined;

    /**
     * @brief LengthEqualityBuilderの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param lengthEquality 等長を示す導出結果。
     */
    constructor(env: Env, lengthEquality? : LengthEquality){
        super(env);
    }

    /**
     * @brief 等長を導く理由をメニューから選ぶ。
     */
    async init(){
        this.lengthEqualityReason = await showMenu(this.env, LengthEqualityReason);
    }

    /**
     * @brief 二つの寸法記号と選択理由を初期化する。
     */
    clear(){
        this.lengthSymbolA = undefined;
        this.lengthSymbolB = undefined;
        this.lengthEqualityReason = LengthEqualityReason.none;
    }

    /**
     * @brief 理由と寸法記号を選んで等長を導くツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
                    showPrompt(this.env, TT("click the common circle."));
                    break;
                case LengthEqualityReason.parallel_lines_distance:
                    this.env.linesSelector_2.clear();
                    showPrompt(this.env, TT("click two parallel lines."));
                    break;
                case LengthEqualityReason.congruent_triangles:
                    lengthEquality = makeEqualLengthByCongruentTriangles(this.env, this.lengthSymbolA, this.lengthSymbolB);
                    break;
                case LengthEqualityReason.parallelogram_opposite_sides:
                    lengthEquality = makeEqualLengthByParallelogramOppositeSides(this.env, this.lengthSymbolA, this.lengthSymbolB);
                    break;
                case LengthEqualityReason.parallelogram_diagonal_bisection:
                    lengthEquality = makeEqualLengthByParallelogramDiagonalBisection(this.env, this.lengthSymbolA, this.lengthSymbolB);
                    break;
                case LengthEqualityReason.equivalence_class:
                    lengthEquality = makeEqualLengthByEquivalenceClass(this.env, this.lengthSymbolA, this.lengthSymbolB);
                    break;

                case LengthEqualityReason.not_used:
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
            case LengthEqualityReason.parallel_lines_distance:
                this.env.linesSelector_2.click(view, position, shape);
                if(this.env.linesSelector_2.done()){
                    lengthEquality = makeEqualLengthByParallelLines(this.env, this.lengthSymbolA, this.lengthSymbolB, this.env.linesSelector_2.shapes as AbstractLine[]);
                    this.env.linesSelector_2.clear();
                }
                break;
            // case LengthEqualityReason.circle_by_radius:
            case LengthEqualityReason.congruent_triangles:
                break;
            case LengthEqualityReason.parallelogram_opposite_sides:
                break;
            case LengthEqualityReason.parallelogram_diagonal_bisection:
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

    /**
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view : View){
        if(this.trianglePairSelector != undefined){

            this.trianglePairSelector.drawTool(view);
        }
    }
}

/**
 * @brief 理由と角を選んで等角を導くツール。
 */
export class AngleEqualityBuilder extends Builder {
    /**
     * @brief 一つ目に選択した角。
     */
    angleA? : Angle;
    /**
     * @brief 二つ目に選択した角。
     */
    angleB? : Angle;
    /**
     * @brief 等角を導くために選択した理由。
     */
    angleEqualityReason : AngleEqualityReason = AngleEqualityReason.none;

    /**
     * @brief 合同・相似の対応を指定する二三角形の選択器。
     */
    trianglePairSelector : TrianglePairSelector | undefined;

    /**
     * @brief AngleEqualityBuilderの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param angleEquality 等角を示す導出結果。
     */
    constructor(env: Env, angleEquality? : AngleEquality){
        super(env);
    }

    /**
     * @brief 等角を導く理由をメニューから選ぶ。
     */
    async init(){
        this.angleEqualityReason = await showMenu(this.env, AngleEqualityReason);
    }

    /**
     * @brief 二角・理由・補助の三角形選択を初期化する。
     */
    clear(){
        this.angleA = undefined;
        this.angleB = undefined;
        this.angleEqualityReason = AngleEqualityReason.none;
        this.trianglePairSelector = undefined;
    }

    /**
     * @brief 理由と角を選んで等角を導くツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
                    case AngleEqualityReason.vertical_angles:
                        angleEquality = makeAngleEqualityByVertical_angles(this.env, this.angleA, this.angleB);
                        break;
                    case AngleEqualityReason.parallel_line_angles:
                        angleEquality = makeAngleEqualityByParallelLines(this.env, this.angleA, this.angleB);
                        break;
                    case AngleEqualityReason.angle_bisector:
                        break;
                    case AngleEqualityReason.congruent_triangles:
                        angleEquality = makeAngleEqualityByCongruentTriangles(this.env, this.angleA, this.angleB);
                        break;
                    case AngleEqualityReason.parallelogram_opposite_angles:
                        this.env.quadrilateralSelector.clear();
                        break;
                    case AngleEqualityReason.similar_triangles:
                        angleEquality = makeAngleEqualityBySimilarTriangles(this.env, this.angleA, this.angleB);
                        break;
                    case AngleEqualityReason.isosceles_triangle_base_angles:
                        angleEquality = makeAngleEqualityByIsoscelesTriangleBaseAngles(this.env, this.angleA, this.angleB);
                        break;
                    default:
                        throw new MyError();
                    }
                }
            }
        }
        else{

            switch(this.angleEqualityReason){
            case AngleEqualityReason.vertical_angles:
                break;

            case AngleEqualityReason.parallel_line_angles:
                break;

            case AngleEqualityReason.angle_bisector:
                break;

            case AngleEqualityReason.congruent_triangles:
                break;

            case AngleEqualityReason.parallelogram_opposite_angles:
                this.env.quadrilateralSelector.click(view, position, shape);
                if(this.env.quadrilateralSelector.done()){
                    const parallelogram = this.env.quadrilateralSelector.polygon as Quadrilateral;
                    angleEquality = makeAngleEqualityByParallelogramOppositeAngles(this.env, this.angleA, this.angleB, parallelogram);
                }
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

    /**
     * @brief 選択中の図形と作成途中の補助表示を描画する。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    drawTool(view : View){
        if(this.trianglePairSelector != undefined){

            this.trianglePairSelector.drawTool(view);
        }
    }
}

/**
 * @brief 理由と対象を選んで二直線の平行を導くツール。
 */
export class ParallelDetectorBuilder extends Builder {
    /**
     * @brief 平行を導くために選択した理由。
     */
    parallelReason? : ParallelReason;
    /**
     * @brief 定義に用いる一つ目の直線。
     */
    lineA? : AbstractLine;
    /**
     * @brief 平行の判定理由に使う選択済みの角。
     */
    angles : Angle[] = [];

    /**
     * @brief 平行を導く理由をメニューから選ぶ。
     */
    async init(){
        this.parallelReason = await showMenu(this.env, ParallelReason);
    }

    /**
     * @brief 選択直線と角の入力を初期化する。
     */
    clear(){
        this.lineA = undefined;
        this.angles = [];
    }

    /**
     * @brief 理由と対象を選んで二直線の平行を導くツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        let detector : ParallelDetector | undefined;

        switch(this.parallelReason){
        case ParallelReason.parallelogram:
            if(shape instanceof AbstractLine){
                if(this.lineA == undefined){
                    this.lineA = shape;
                    shape.setMode(ShapeMode.depend);
                }
                else{
                    shape.setMode(ShapeMode.depend);

                    detector = makeParallelDetectorByParallelogram(this.env, this.lineA, shape);
                }
            }
            break;

        case ParallelReason.corresponding_angles_or_alternate_angles_are_equal:
        case ParallelReason.supplementary_angles:
            if(shape instanceof Angle){
                this.angles.push(shape);
                shape.setMode(ShapeMode.depend);

                if(this.angles.length == 2){

                    if(this.parallelReason == ParallelReason.corresponding_angles_or_alternate_angles_are_equal){
                        detector = makeParallelDetectorByCorrespondingAlternateAnglesEqual(this.env, this.angles[0], this.angles[1]);
                    }
                    else{
                        detector = makeParallelDetectorBySupplementaryAngles(this.env, this.angles[0], this.angles[1]);
                    }
                }
            }
            break;

        default:
            throw new MyError();
        }

        if(detector != undefined){
            addShapeSetRelations(view, detector);
            this.resetTool(detector);
            this.clear();
        }
    }
}

/**
 * @brief 選択した寸法または角へ等しさの拘束を作るツール。
 */
export class EqualityConstraintBuilder extends Builder {
    /**
     * @brief 一つ目の寸法記号。
     */
    lengthSymbolA? : LengthSymbol;
    /**
     * @brief 一つ目に選択した角。
     */
    angleA? : Angle;

    /**
     * @brief 選択した寸法または角へ等しさの拘束を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
 * @brief 二直線を選び、平行・垂直の拘束を作る共通ツール。
 */
abstract class ParallelPerpendicularLineBuilder extends Builder {
    /**
     * @brief 定義の参照元となる直線。
     */
    line  : AbstractLine | undefined;

    /**
     * @brief 二直線を選び、平行・垂直の拘束を作る共通ツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
 * @brief 二直線へ平行の拘束を作るツール。
 */
export class ParallelConstraintBuilder extends ParallelPerpendicularLineBuilder {
}

/**
 * @brief 二直線へ垂直の拘束を作るツール。
 */
export class PerpendicularConstraintBuilder extends ParallelPerpendicularLineBuilder {
}

/**
 * @brief 図形の種類を判定するツールの基底。
 */
abstract class ClassifierBuilder extends Builder {
}

/**
 * @brief 図形の種類・理由・頂点を選んで判定命題を作るツール。
 */
export class QuadrilateralClassifierBuilder extends ClassifierBuilder {
    /**
     * @brief 判定対象として選択した図形の種類。
     */
    shapeType! : ShapeType;
    /**
     * @brief 成立根拠を表す理由番号。
     */
    reason : ParallelogramReason | RhombusReason | IsoscelesTriangleReason | undefined;
    /**
     * @brief 図形を構成する点の並び。
     */
    points : Point[] = [];

    /**
     * @brief 判定する図形の種類を選び、その種類に対応する理由を選ぶ。
     */
    async init(){
        this.shapeType = await showMenu(this.env, ShapeType);

        switch(this.shapeType){
        case ShapeType.parallelogram:
            this.reason = await showMenu(this.env, ParallelogramReason);
            break;

        case ShapeType.rhombus:
            this.reason = await showMenu(this.env, RhombusReason);
            break;

        case ShapeType.isosceles_triangle:
            this.reason = await showMenu(this.env, IsoscelesTriangleReason);
            break;

        default:
            throw new MyError();
        }
    }

    /**
     * @brief 図形の種類・理由・頂点を選んで判定命題を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape instanceof Point){
            this.points.push(shape);
            shape.setMode(ShapeMode.depend);
            const num_points = (this.shapeType == ShapeType.isosceles_triangle ? 3 : 4);
            if(this.points.length == num_points){

                // msg(`reason:[${reason}]`);

                const points = toClockwisePoints(this.points);

                let detector : TriangleQuadrilateralDetector | undefined;
                if(this.shapeType == ShapeType.isosceles_triangle){

                    detector = makeIsoscelesTriangleDetector(this.env, points, this.reason as IsoscelesTriangleReason);
                }
                else{

                    detector = makeQuadrilateralClassifier(this.env, points, this.reason as ParallelogramReason | RhombusReason);
                }

                if(detector != undefined){

                    addShapeSetRelations(view, detector);
                    this.resetTool(detector);
                }

                this.points = [];
            }
        }
    }
}

/**
 * @brief 等式の一方がπ、他方が二角の和なら補角関係を登録する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param root 探索または変形を開始する数式のルート。
 */
function checkSupplementaryAngles(env: Env, root : App){
    if(root.isRootEq()){
        for(const [side1, side2] of permutation(root.args)){
            if(side1 instanceof RefVar && side1.name == "pi"){
                if(side2.isAdd()){
                    const add = side2 as App;
                    if(add.args.length == 2 && add.args.every(
                        /**
                         * @brief 各要素が共通条件を満たすかを判定する。
                         * @param x 数式の項の処理対象。
                         * @return 各要素が共通条件を満たすかを表す真偽値。
                         */
                        x => x instanceof RefVar)){
                        const all_angles = env.view!.allRealShapes().filter(
                            /**
                             * @brief 抽出条件を満たす要素を判定する。
                             * @param x 図形の処理対象。
                             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                             */
                            x => isAngle(x)) as Angle[];
                        const refs = add.args as RefVar[];

                        const angles = refs.map(
                            /**
                             * @brief 各要素を対応する値へ変換する。
                             * @param x 1番目の比較・演算対象。
                             * @return 対象の角。取得・生成できない場合はundefined。
                             */
                            x => all_angles.find(
                            /**
                             * @brief 検索条件に一致する要素を判定する。
                             * @param y 角の処理対象。
                             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                             */
                            y => y.name == x.name));
                        if(angles.every(
                            /**
                             * @brief 各要素が共通条件を満たすかを判定する。
                             * @param x 1番目の比較・演算対象。
                             * @return 各要素が共通条件を満たすかを表す真偽値。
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
 * @brief 数式を読み上げ付きで整理し、表示と対応する補角関係を更新する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param eqText 処理対象の数式表示。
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
 * @brief 理由と図形を選んで図形に関する等式を作るツール。
 */
export class ShapeEquationBuilder extends Builder {
    /**
     * @brief 成立根拠を表す理由番号。
     */
    reason : ShapeEquationReason = ShapeEquationReason.none;
    /**
     * @brief 処理・関係の対象となる図形の並び。
     */
    shapes : Shape[] = [];

    /**
     * @brief 図形の等式を導く理由をメニューから選ぶ。
     */
    async init(){
        this.reason  = await showMenu(this.env, ShapeEquationReason);
    }

    /**
     * @brief 理由と図形を選んで図形に関する等式を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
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
     * @brief 作成中の結果を確定し、ツールの終了処理を行う。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    async finish(view : View){
        // msg(`finish shapes ${this.shapes.length}`);

        const shapeEquation = await makeShapeEquation(this.env, this.reason, this.shapes);
        if(shapeEquation != undefined){
            addShapeSetRelations(view, shapeEquation);
            this.resetTool(shapeEquation);

            await simplifyEquationTextBlock(this.env, shapeEquation);
            this.env.theoremSave?.onProofCompleted(shapeEquation);
        }

        this.shapes = [];
    }
}

/**
 * @brief 数式内の項と理由を選んで変形を実行するツール。
 */
export class ExprTransformBuilder extends Builder {
    /**
     * @brief 成立根拠を表す理由番号。
     */
    reason : ExprTransformReason = ExprTransformReason.none;
    /**
     * @brief 選択または変形の対象となる数式の項。
     */
    terms : Term[] = [];
    /**
     * @brief 数式変形で選択した項に対応する文字ブロック。
     */
    textBlocks : TextBlock[] = [];
    /**
     * @brief 関係を説明する数式文字列。
     */
    mathText : string | null = null;
    /**
     * @brief 処理の起点となるルート。
     */
    root : App | undefined;
    /**
     * @brief 基準からずらす量。
     */
    shift : number = 0;

    /**
     * @brief 実行する数式変形をメニューから選ぶ。
     */
    async init(){
        this.reason  = await showMenu(this.env, ExprTransformReason);
    }

    /**
     * @brief 数式内の項と理由を選んで変形を実行するツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        // msg(`click eq ${this.terms.length}`);
    }

    /**
     * @brief 数式変形ツールのダブルクリックを診断出力する。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async dblclick(view : View, position : Vec2, shape : Shape | undefined){
        msg(`dblclick eq ${this.terms.length}`);
    }

    /**
     * @brief 選択項と文字ブロックを重複なしで保持し、変形種別ごとの入力を進める。
     * @param term 処理対象の数式の項。
     * @param textBlock 処理対象の文字・数式表示。
     */
    async termClick(term : Term, textBlock : TextBlock){
        // msg(`term click ${this.terms.length}`);

        if(! this.terms.includes(term)){
            this.terms.push(term);
            this.textBlocks.push(textBlock);

            if(this.reason == ExprTransformReason.dividing_equation){
                assert(term.isRootEq());
                this.root = term as App;

                this.mathText = inputTextPrompt(this.env, TT("Enter a mathematical expression."));
                if(this.mathText == null){
                    Builder__cancelTool(this.env);
                }
                else{
                    await this.finish(this.env.view!);
                }
            }
            else if(this.reason == ExprTransformReason.arg_shift){
                term.colorName = "blue";
                renderKatexSub(textBlock.div, term.getRoot().tex());
            }
        }
    }

    /**
     * @brief 変形種別に応じて、選択する項を含む辺または対象項の矩形を返す。
     * @param termRects 各項の表示位置と矩形の並び。
     * @param srcTermRect 移動元の項の表示領域。
     * @return 変形種別に応じて、選択する項を含む辺または対象項の矩形。
     */
    getDstTermRect(termRects : TermRect[], srcTermRect : TermRect) : TermRect {
        if(this.reason == ExprTransformReason.add_equation){
            for(let term = srcTermRect.term; term.parent != null; term = term.parent){
                if(term.parent.isEq()){

                    const dstTermRect = termRects.find(
                        /**
                         * @brief 検索条件に一致する要素を判定する。
                         * @param x 1番目の比較・演算対象。
                         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                         */
                        x => x.term == term);
                    if(dstTermRect == undefined){
                        throw new MyError();
                    }

                    dstTermRect.span.style.backgroundColor = "blue";

                    return dstTermRect;
                }
            }

            throw new MyError();
        }
        else if(this.reason == ExprTransformReason.dividing_equation){
            const root = srcTermRect.term.getRoot();
            const dstTermRect = termRects.find(
                /**
                 * @brief 検索条件に一致する要素を判定する。
                 * @param x 1番目の比較・演算対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x.term == root);
            if(dstTermRect == undefined){
                throw new MyError();
            }
            dstTermRect.span.style.backgroundColor = "blue";

            return dstTermRect;
        }
        else if(this.reason == ExprTransformReason.substitution){
            let dstTermRect : TermRect | undefined;

            if(this.terms.length == 0){
                const side = srcTermRect.term.getEqSide();
                if(side != null){

                    dstTermRect = termRects.find(
                        /**
                         * @brief 検索条件に一致する要素を判定する。
                         * @param x 1番目の比較・演算対象。
                         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                         */
                        x => x.term == side);
                }
            }
            else{
                const src_term = this.terms[0];
                initHashTerm();
                setHashTerm([], src_term);
                for(let dst_term : Term = srcTermRect.term; dst_term.parent != null; dst_term = dst_term.parent){
                    setHashTerm([], dst_term);
                    if(src_term.hash == dst_term.hash){

                        dstTermRect = termRects.find(
                            /**
                             * @brief 検索条件に一致する要素を判定する。
                             * @param x 1番目の比較・演算対象。
                             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                             */
                            x => x.term == dst_term);
                        if(dstTermRect != undefined){
                            break;
                        }
                    }
                }
            }

            if(dstTermRect != undefined){
                dstTermRect.span.style.backgroundColor = "blue";

                return dstTermRect;
            }

            throw new MyError();
        }
        else{
            srcTermRect.span.style.backgroundColor = "blue";
            return srcTermRect;
        }
    }

    /**
     * @brief 作成中の結果を確定し、ツールの終了処理を行う。
     * @param view 図形の表示・座標変換を担当するビュー。
     */
    async finish(view : View){
        // msg(`finish terms ${this.terms.length}`);

        const speech = this.env.createSpeech();
        let exprTransform : ExprTransform | undefined;

        msg(`expr:${enumToImgName.get(this.reason)}`)
        this.terms.forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param x 数式の項の処理対象。
             */
            x => msg(`${x.getRoot().str()}[${x.str()}]`));
        switch(this.reason){
        case ExprTransformReason.transposition:
            // msg("Expr-Transform-Reason.transposition");
            if(this.terms.length == 1){
                exprTransform = await makeExprTransformByTransposition(this.env, this.terms[0], this.textBlocks[0], speech);
            }
            else{
                throw new MyError(`terms length != 1`);
            }
            break;

        case ExprTransformReason.equality:
            // msg("Expr-Transform-Reason.equality");
            if(2 <= this.terms.length){
                exprTransform = await makeExprTransformByEquality(this.env, this.terms, this.textBlocks, speech);
            }
            else{
                throw new MyError(`terms length < 2`);
            }
            break;

        case ExprTransformReason.add_equation:
            // msg("Expr-Transform-Reason.add-equation");
            exprTransform = await makeExprTransformByAddEquation(this.env, this.terms, this.textBlocks, speech);
            break;

        case ExprTransformReason.substitution:
            // msg("Expr-Transform-Reason.substitution");
            exprTransform = await makeExprTransformBySubstitution(this.env, this.terms, this.textBlocks, speech);
            break;

        case ExprTransformReason.dividing_equation:
            // msg("Expr-Transform-Reason.dividing-equation");
            assert(this.textBlocks.length == 1);
            exprTransform = await makeExprTransformByDividingEquation(this.env, this.root!, this.mathText!, this.textBlocks[0], speech);
            break;

        case ExprTransformReason.arg_shift:
            // msg("ExprTransformReason.arg_shift");
            throw new MyError();
        }

        if(exprTransform != undefined){
            msg(`result:${exprTransform.equation.str()}`);

            addShapeSetRelations(view, exprTransform);
            this.resetTool(exprTransform);

            await simplifyEquationTextBlock(this.env, exprTransform);
            this.env.theoremSave?.onProofCompleted(exprTransform);
        }
    }
}

/**
 * @brief 理由と図形を選んで主張を作るツール。
 */
export class PropositionBuilder extends Builder {
    /**
     * @brief 成立根拠を表す理由番号。
     */
    reason : PropositionReason = PropositionReason.none;
    /**
     * @brief 処理・関係の対象となる図形の並び。
     */
    shapes : (Angle | LengthSymbol)[] = [];

    /**
     * @brief 作成する主張の理由をメニューから選ぶ。
     */
    async init(){
        this.reason  = await showMenu(this.env, PropositionReason);
    }

    /**
     * @brief 理由と図形を選んで主張を作るツールとして、クリック位置と図形から選択・生成の手順を進める。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param position 対象位置の二次元座標。
     * @param shape 処理対象の図形。
     */
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape == undefined || this.shapes.includes(shape as any)){
            return;
        }

        switch(this.reason){
        case PropositionReason.angle_equality:
        case PropositionReason.length_equality:
            if( this.reason == PropositionReason.angle_equality  && shape instanceof Angle ||
                this.reason == PropositionReason.length_equality && shape instanceof LengthSymbol){

                this.shapes.push(shape);
                shape.setMode(ShapeMode.depend);

                if(this.shapes.length == 2){
                    const proposition = makeShapeProposition(this.env, this.reason, this.shapes);
                    addShapeSetRelations(view, proposition);
                    this.resetTool(proposition);
                }
            }
            break;

        case PropositionReason.equation:{
                const mathText = inputTextPrompt(this.env, TT("Enter a mathematical expression."));
                if(mathText == null){
                    Builder__cancelTool(this.env);
                }
                else{
                    const proposition = makeEquationProposition(this.env, this.reason, mathText);
                    if(proposition != undefined){
                        addShapeSetRelations(view, proposition);
                        this.resetTool(proposition);

                        await simplifyEquationTextBlock(this.env, proposition);
                        return;
                    }
                }

                Builder__cancelTool(this.env);
            }
            throw new MyError();

        default:
            throw new MyError();
        }
    }
}

/**
 * @brief 点を移動した前後の値をアニメーションへ記録するツール。
 */
export class MotionBuilder extends SelectionTool {
    /**
     * @brief 点の移動を属性変更として記録するMotion。
     */
    animation : Motion;

    /**
     * @brief MotionBuilderの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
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
 * @brief 直前のツール選択まで未確定操作を戻し、ツールを初期状態へ切り替える。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param view 図形の表示・座標変換を担当するビュー。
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
         * @brief 列挙した各要素に処理を適用する。
         * @param x 1番目の比較・演算対象。
         */
        x => msg(x.dump()));

    env.tool.Builder__tool!.resetTool(undefined);

    await Builder__setToolByName(env, env.tool.Builder__toolName!, false);
}

/**
 * @brief 直前のツール選択より後に記録した未確定操作を取り除く。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 */
export function Builder__cancelTool(env: Env){
    const view = env.view!;
    while(view.operations.length != 0){
        const last_operation = lastItem(view.operations);
        if( isToolSelection(last_operation)){
            msg(`cancel tool:${last_operation.toolName}`);
            break;
        }
        view.operations.pop();
    }
}

/**
 * @brief 定理の一時操作を終了し、名前でツールを生成して必要なら選択を記録する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param tool_name 選択するツールの名前。
 * @param record_operation 操作履歴へ記録するかどうか。
 */
export async function Builder__setToolByName(env: Env, tool_name : string, record_operation : boolean){
    env.theoremCorrespondence?.controller.closePreview();
    env.theoremStart?.cancel();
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
             * @brief 操作の記録内容を診断用の文字列で返す。
             * @param x 1番目の比較・演算対象。
             * @return 生成または取得した文字列。
             */
            x => x.dump()).join("\n")}`);
    }
}

/**
 * @brief 命題の型に対応したツールを取り付け、既存の対象から編集を始める。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param shape 処理対象の図形。
 */
export function Builder__setToolByShape(env: Env, shape : Statement) : void {
    env.theoremCorrespondence?.controller.closePreview();
    env.theoremStart?.cancel();
    if( isTriangleCongruence(shape)){

        msg("set Triangle Congruence Builder");
        env.tool.Builder__tool = new TriangleCongruenceBuilder(env, shape);
    }
    else if( isLengthEquality(shape)){

        msg("set Equal Length Builder");
        env.tool.Builder__tool = new LengthEqualityBuilder(env, shape);
    }
    else{

        msg("set Statement Builder");
        env.tool.Builder__tool = new StatementBuilder(env, shape);
    }
}

/**
 * @brief 通常の作図で使うツール・画像名・説明・対応クラスの一覧。
 */
const tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][] = [
    [ SelectionTool             , "selection"          , TT("selection")          , [  ] ],
    [ PointBuilder              , "point"              , TT("point")              , [ Point ] ],
    [ MidpointBuilder           , "mid_point"          , TT("mid point")          , [ Midpoint ] ],
    [ IntersectionBuilder       , "intersection"       , TT("intersection")       , [ LineLineIntersection, LineArcIntersection, ArcArcIntersection ] ],
    [ LineSegmentBuilder        , "line_segment"       , TT("line segment")       , [ LineByPoints ] ],
    [ PolygonBuilder            , "polygon"            , TT("polygon")            , [ Polygon ] ],
    [ PerpendicularBuilder      , "perpendicular"      , TT("perpendicular")      , [ FootOfPerpendicular ] ],
    [ PerpendicularLineBuilder  , "perpendicular_line" , TT("perpendicular")      , [ PerpendicularLine ] ],
    [ ParallelLineBuilder       , "parallel_line"      , TT("parallel line")      , [ ParallelLine ] ],
    [ AngleBisectorBuilder      , "angle_bisector"     , TT("angle bisector")     , [ AngleBisector ]],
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
    [ ParallelDetectorBuilder   , "parallel_detector"  , TT("parallel detector")  , [ ParallelDetector ] ],
    [ EqualityConstraintBuilder , "equality_constraint", TT("equality constraint"), [ LengthEqualityConstraint, AngleEqualityConstraint ] ],
    [ AssumptionBuilder         , "assumption"         , TT("assumption")         , [ Assumption ] ],
    [ ParallelConstraintBuilder , "parallel_constraint", TT("parallel constraint"), [ ParallelConstraint ]],
    [ PerpendicularConstraintBuilder , "perpendicular_constraint" , TT("perpendicular constraint"), [ PerpendicularConstraint ]],
    [ QuadrilateralClassifierBuilder, "quadrilateral_classifier", TT("quadrilateral classifier"), [ ParallelogramClassifier, RhombusClassifier, TriangleDetector ]],
    [ ShapeEquationBuilder      , "shape_equation"     , TT("shape equation")     , [ ShapeEquation ] ],
    [ ExprTransformBuilder      , "expr_transform"     , TT("expression transformation"), [ ExprTransform ] ],
    [ PropositionBuilder        , "proposition"        , TT("proposition")        , [ Proposition ] ],
    [ TextBlockBuilder          , "text"               , TT("text")               , [ TextBlock ] ],
];

/**
 * @brief 編集モードだけに追加するツールの一覧。
 */
const edit_tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][] = [
    [ RangeTool                 , "range"              , TT("range")              , [  ] ],
    [ EllipseBuilder            , "ellipse"            , TT("ellipse")            , [ Ellipse ] ],
    [ CirclePointTangentBuilder , "tangent_point"      , TT("tangent point")      , [ CirclePointTangent ] ],
    [ CircleCircleTangentBuilder, "tangent_circles"    , TT("tangent circles")    , [ CircleCircleTangent ] ],
    [ DimensionLineBuilder      , "dimension_line"     , TT("dimension line")     , [ DimensionLine ] ],
    [ StatementBuilder          , "statement"          , TT("statement")          , [ Statement ] ],
    [ MotionBuilder             , "animation"          , TT("animation")          , [ Motion ] ],
];

/**
 * @brief ツール一覧の登録は、画面を生成する前に一度行う。
 */
export function initializeToolCatalog(): void {
    setToolList(tool_list, edit_tool_list);
}
