/**
 * @file src/ts/interaction/tool_base.ts
 * @brief 作図ツール共通基底クラスToolと図形生成用基底クラスBuilderを定義する。
 */
import type { Env } from "../core/env";
import type { MathEntity } from "../core/entity_base";
import { last, SakuzuError, Vec2 } from "@i18n";
import { isCircleArc } from "../entities/circle";
import { isAbstractLine } from "../entities/line";
import { createPointAt, isPoint, Point, Shape } from "../entities/shape";
import type { View } from "../ui/view";
import { isClickShape } from "./operation";

/**
 * @brief 作図ツールの入力と完了通知の共通部分を表す。
 */
export abstract class Tool {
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
    async click(view : View, position : Vec2, shape : MathEntity | undefined){
    }

    /**
     * @brief 現在の入力から結果を生成して完了させる。
     * @param view 描画・入力・履歴を管理する表示。
     */
    async finish(view : View){
        throw new SakuzuError();
    }

    /**
     * @brief ポインター押下時の作図入力を開始するための拡張点を提供する。既定では何もしない。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : MathEntity | undefined){
    }

    /**
     * @brief ポインター移動を入力中の座標とプレビューへ反映するための拡張点を提供する。既定では何もしない。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointermove(event : PointerEvent, view : View, position : Vec2, shape : MathEntity | undefined){
    }

    /**
     * @brief ポインター解放時の作図入力を確定するための拡張点を提供する。既定では何もしない。
     * @param event 通知された入力イベント。
     * @param view 描画・入力・履歴を管理する表示。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     */
    pointerup(event : PointerEvent, view : View, position : Vec2, shape : MathEntity | undefined){
    }

    /**
     * @brief 対象の配置位置を取得する。
     * @param position 位置を表す二次元座標。
     * @param shape 操作する作図要素。
     * @return 取得・生成した二次元ベクトル。
     */
    getPosition(position : Vec2, shape : MathEntity | undefined) : Vec2 {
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
    makePointOnClick(view : View, position : Vec2, shape : MathEntity | undefined) : Point {
        if( isPoint(shape)){
            return shape;
        }
        else{
            const point = createPointAt(this.env, position);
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
        void shape;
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
 * @brief 図形・制約・推論を生成する作図ビルダーの基底クラスを表す。
 */
export class Builder extends Tool {
}
