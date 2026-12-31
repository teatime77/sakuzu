/**
 * @file src/ts/interaction/selection_tools.ts
 * @brief 図形選択・ドラッグ移動・プレビュー回転・定理主張選択のツール群を定義する。
 */
import type { Env } from "../core/env";
import type { MathEntity } from "../core/entity_base";
import { msg, Vec2 } from "@i18n";
import { LineKind, ShapeMode } from "../core/enums";
import { AbstractLine } from "../entities/line";
import { Shape } from "../entities/shape";
import { PropertySetting } from "./operation";
import { Tool } from "./tool_base";
import type { View } from "../ui/view";

/**
 * @brief 選択・点の移動・表示範囲の移動を表す。
 */
export class SelectionTool extends Tool {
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
     * @brief クリックした図形と位置を入力途中の状態へ反映する。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    async click(view : View, position : Vec2, shape : MathEntity | undefined){
        msg(`selection click:${position}`);
        this.resetTool(undefined);
        if(shape != undefined){
            shape.setMode(ShapeMode.target);
        }
        if(shape instanceof AbstractLine){
            const targetLine = shape;
            this.env.plane?.setSelectedLineKind(targetLine.lineKind, (nextKind: number) => {
                targetLine.lineKind = nextKind as LineKind;
                view.addOperation(new PropertySetting(this.env, targetLine.id, "lineKind", nextKind));
                view.dirty = true;
            });
        }
        else{
            this.env.plane?.setSelectedLineKind(undefined);
        }
    }

    /**
     * @brief ポインター押下時の作図入力を開始する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : MathEntity | undefined){
        msg(`selection pointerdown:${position}`);
        this.downOffset = new Vec2(event.offsetX, event.offsetY);

        this.selectedShape = shape instanceof Shape ? shape : undefined;
        this.minSave = view.min.copy();
        this.maxSave = view.max.copy();

        if(this.selectedShape != undefined){
            this.selectedShape.shapePointerdown(position);
        }
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : MathEntity | undefined){

        if(this.downOffset != undefined){
            const offset = new Vec2(event.offsetX, event.offsetY);
            const diff   = view.fromPixScale(offset.sub(this.downOffset));

            diff.y *= -1;

            if(this.selectedShape == undefined){

                view.min = this.minSave!.sub(diff);
                view.max = this.maxSave!.sub(diff);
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
    pointerup(event : PointerEvent, view : View, position : Vec2, shape : MathEntity | undefined){
        msg(`selection pointerup:${position}`);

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
    async click(view : View, position : Vec2, shape : MathEntity | undefined){
        if(this.dragged){
            this.dragged = false;
            return;
        }

        view.resetMode();
        if(shape instanceof Shape){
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
    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : MathEntity | undefined){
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
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : MathEntity | undefined){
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

        view.dirty = true;
    }

    /**
     * @brief 移動または回転のドラッグ操作を終了する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerup(event : PointerEvent, view : View, position : Vec2, shape : MathEntity | undefined){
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
    env.tool.name = PreviewSelectionTool.name;
    env.tool.current = tool;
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
    async click(view : View, position : Vec2, shape : MathEntity | undefined){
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
    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : MathEntity | undefined){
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
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : MathEntity | undefined){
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

        view.dirty = true;
    }

    /**
     * @brief スクロール用ドラッグ操作を終了する。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerup(event : PointerEvent, view : View, position : Vec2, shape : MathEntity | undefined){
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
    env.tool.name = TheoremConclusionSelectionTool.name;
    env.tool.current = tool;
    env.view.resetMode();
    for(const shape of env.theorem.conclusionShapes){
        shape.setMode(ShapeMode.target);
    }
    env.view.dirty = true;
    return tool;
}

