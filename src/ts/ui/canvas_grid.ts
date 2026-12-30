/**
 * @file src/ts/ui/canvas_grid.ts
 * @brief 作図キャンバスの座標軸・目盛り格子線・格子吸着位置を描画および計算する。
 */
import type { Env } from "../core/env";
import { Vec2 } from "@i18n";
import { fgColor } from "../core/display_settings";
import { linear } from "../core/geometry_math";
import type { View } from "./view";

/**
 * @brief 目盛り・座標値・吸着位置の表示を表す。
 */
export class CanvasGrid {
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

