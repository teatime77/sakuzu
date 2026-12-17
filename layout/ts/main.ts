/**
 * @file layout/ts/main.ts
 * @brief HTML部品とグリッド配置を組み合わせるUI部品群。寸法計算はi18n/ts/ui.tsを使う。
 */

import { assert, MyError, Vec2, msg, $div, AbstractUI, pixUI, initGrid, setMinSizeGrid, layoutGrid } from "@i18n";

import type { AbstractUIAttr, IGrid } from "@i18n";

import { renderKatexSub } from "@parser";

import { setImgFile } from "./layout_util";
import { makeControlIcon, setButtonIcon } from "./icon_button";
import { runUIAction } from "./ui_action";


/**
 * @brief マウス操作を受け取り、非同期処理の完了を返す関数。
 * @param ev この処理を起動したイベント。
 */
type MouseEventCallback = (ev : MouseEvent)=>Promise<void>;
/**
 * @brief DOMイベントを受け取り、非同期処理の完了を返す関数。
 * @param ev この処理を起動したイベント。
 */
type EventCallback = (ev : Event)=>Promise<void>;

/**
 * @brief 画面で使う標準の文字色。
 */
export const fgColor = "white";
/**
 * @brief 画面で使う標準の背景色。
 */
export const bgColor = "#003000";
// export const bgColor = "black";

/**
 * @brief 共通モーダルダイアログの表示先。
 */
export let modalDlg : HTMLDivElement;

/**
 * @brief 文字計測の寸法に加える余裕。
 */
const TextSizeFill = 8;
/**
 * @brief 入力要素に設定する内側の余白。
 */
const inputPadding = 4;

/**
 * @brief 部品を並べる方向。
 */
enum Orientation {
    /**
     * @brief 横方向に並べる指定。
     */
    horizontal,
    /**
     * @brief 縦方向に並べる指定。
     */
    vertical,
}

/**
 * @brief HTML部品の表示属性と配置・イベント設定。
 */
export interface Attr extends AbstractUIAttr {
    /**
     * @brief ボタン画像の番号。
     */
    icon? : number;
    /**
     * @brief 操作や表示対象を説明する文字列。
     */
    title? : string;
    /**
     * @brief 参照や識別に用いるID。
     */
    id? : string;
    /**
     * @brief 部品へ設定するCSSクラス名。
     */
    className? : string;
    /**
     * @brief この対象を含む親への参照。
     */
    parent? : Block;
    /**
     * @brief このUI部品に対応付ける任意のモデル値。
     */
    obj? : any;
    /**
     * @brief 対象を識別・表示する名前。
     */
    name? : string;
    /**
     * @brief 部品の配置に使うCSSのposition指定。
     */
    position? : string;
    /**
     * @brief 部品の外側の余白のCSS指定。
     */
    margin? : string;
    /**
     * @brief 描画に用いる色。
     */
    color? : string;
    /**
     * @brief 部品の背景色のCSS指定。
     */
    backgroundColor? : string;
    /**
     * @brief 部品の枠線のCSS指定。
     */
    borderStyle? : string;
    /**
     * @brief 部品の縦方向の揃え方。
     */
    verticalAlign? : string;
    /**
     * @brief 部品の横方向の揃え方。
     */
    horizontalAlign? : string;
    /**
     * @brief 部品内の文字の揃え方。
     */
    textAlign? : string;
    /**
     * @brief 部品の文字サイズのCSS指定。
     */
    fontSize? : string;
    /**
     * @brief 表示領域の横幅。
     */
    width? : string;
    /**
     * @brief 表示領域の高さ。
     */
    height? : string;
    /**
     * @brief 操作を無効にするかどうか。
     */
    disabled? : boolean;
    /**
     * @brief 部品の可視状態のCSS指定。
     */
    visibility? : string;
}

/**
 * @brief HTML部品の属性・寸法・配置を共通に扱う基底クラス。
 */
export abstract class UI extends AbstractUI {
    /**
     * @brief 部品の識別番号を割り当てる共通カウンター。
     */
    static count : number = 0;

    /**
     * @brief 生成時に割り当てる部品の識別番号。
     */
    idx : number;
    /**
     * @brief 参照や識別に用いるID。
     */
    id? : string;
    /**
     * @brief 部品へ設定するCSSクラス名。
     */
    className? : string;
    /**
     * @brief この対象を含む親への参照。
     */
    parent? : Block;
    /**
     * @brief このUI部品に対応付ける任意のモデル値。
     */
    obj? : any;
    /**
     * @brief 対象を識別・表示する名前。
     */
    name? : string;
    /**
     * @brief 部品の配置に使うCSSのposition指定。
     */
    position? : string;
    /**
     * @brief 部品の外側の余白のCSS指定。
     */
    margin? : string;
    /**
     * @brief 部品の背景色のCSS指定。
     */
    backgroundColor? : string;
    /**
     * @brief 部品の枠線のCSS指定。
     */
    borderStyle? : string;
    /**
     * @brief 部品の縦方向の揃え方。
     */
    verticalAlign? : string;
    /**
     * @brief 部品の横方向の揃え方。
     */
    horizontalAlign? : string;
    /**
     * @brief 部品内の文字の揃え方。
     */
    textAlign? : string;
    /**
     * @brief 部品の文字サイズのCSS指定。
     */
    fontSize? : string;
    /**
     * @brief 部品の可視状態のCSS指定。
     */
    visibility? : string;

    /**
     * @brief UIの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr){
        super();

        if(data.width != undefined || data.height != undefined){
            this.fixedSize = Vec2.fromXY(NaN, NaN);
            if(data.width != undefined){
                this.fixedSize.x = pixUI(data.width);
                data.width = undefined;
            }
            if(data.height != undefined){
                this.fixedSize.y = pixUI(data.height);
                data.height = undefined;
            }
        }

        assert((data.width ?? "px").endsWith("px"));
        assert((data.height ?? "px").endsWith("px"));
        this.minSize = Vec2.fromXY(NaN, NaN);

        if(data.padding == undefined && (this instanceof InputText || this instanceof InputNumberRange)){
            data.padding = inputPadding;
        }

        Object.assign(this, data);
        super.copyFromUIAttr(data);
        this.idx = ++UI.count;
    }

    /**
     * @brief 横幅が固定指定されているかを返す。
     * @return 横幅が固定指定されているかを表す真偽値。
     */
    hasFixedSizeX() : boolean {
        return this.fixedSize != undefined && !isNaN(this.fixedSize.x);
    }

    /**
     * @brief 高さが固定指定されているかを返す。
     * @return 高さが固定指定されているかを表す真偽値。
     */
    hasFixedSizeY() : boolean {
        return this.fixedSize != undefined && !isNaN(this.fixedSize.y);
    }

    /**
     * @brief 基底UIでは位置の直接取得・設定に対応しないため例外を送出する。
     */
    getPosition() : Vec2 {
        throw new MyError();
    }

    /**
     * @brief 基底UIでは位置の直接取得・設定に対応しないため例外を送出する。
     * @param position 対象位置の二次元座標。
     */
    setPosition(position : Vec2) : void {
        throw new MyError();
    }

    /**
     * @brief 指定属性を表示要素のスタイルへ反映し、この部品を返す。
     * @return この部品。
     */
    setStyle() : UI {
        const ele = this.html();

        if(this.id != undefined){
            ele.id = this.id;
        }

        if(this.className != undefined){
            ele.className = this.className;
        }

        if(this.position != undefined){
            ele.style.position = this.position;
        }
        else if(!(ele instanceof Dialog) ){
            ele.style.position = "absolute";
        }

        if(this.margin != undefined){
            ele.style.margin = this.margin;
        }

        if(this.borderWidth != undefined){
            ele.style.borderWidth = `${this.borderWidth}`;
        }

        if(this.borderStyle != undefined){
            ele.style.borderStyle = this.borderStyle;
        }

        if(this.textAlign != undefined){
            ele.style.textAlign = this.textAlign;
        }

        if(this.fontSize != undefined){
            ele.style.fontSize = this.fontSize;
        }

        if(this.color != undefined){
            ele.style.color = this.color;
        }

        if(this.backgroundColor != undefined){
            ele.style.backgroundColor = this.backgroundColor;
        }
        else{
            ele.style.backgroundColor = bgColor;
        }

        if(this.hasFixedSizeX()){
            ele.style.width = `${this.fixedSize!.x}px`;
        }

        if(this.hasFixedSizeY()){
            ele.style.height = `${this.fixedSize!.y}px`;
        }

        if(this.visibility != undefined){
            ele.style.visibility = this.visibility;
        }

        return this;
    }

    /**
     * @brief この部品を表示するHTML要素を返す。
     * @return この部品を表示するHTML要素。
     */
    abstract html() : HTMLElement;

    /**
     * @brief 横方向の枠と余白の合計を返す。
     * @return 横方向の枠と余白の合計。
     */
    borderWidthPadding() : number {
        let n : number = 0;

        if(this.borderWidth != undefined){
            n += 2 * this.borderWidth;
        }

        if(this.padding != undefined){
            n += this.padding.width();
        }

        return n;
    }

    /**
     * @brief 固定寸法またはHTML要素の寸法から最小寸法を設定する。
     */
    setMinSize() : void {
        let width : number | undefined;
        let height : number | undefined;

        if(this.hasFixedSizeX()){
            width = this.fixedSize!.x + this.borderWidthPadding();
        }

        if(this.hasFixedSizeY()){
            height = this.fixedSize!.y + this.borderWidthPadding();
        }

        if(width == undefined || height == undefined){

            let size : Vec2;

            if(this instanceof AbstractText && !(this instanceof LaTeXBox)){
                size = this.getTextSize();
            }
            else{
                const rect = this.html().getBoundingClientRect();
                size = new Vec2(rect.width, rect.height);
            }

            if(width == undefined){
                width = size.x;
            }
            if(height == undefined){
                height = size.y;
            }
        }

        this.minSize = new Vec2(width, height);
        assert(! this.minSize.isNaN());
        this.netSize.copyFrom(this.minSize);
    }

    /**
     * @brief 配置に必要な最小寸法を返す。
     * @return 配置に必要な最小寸法。
     */
    getMinSize() : Vec2 {
        if(this.minSize.isNaN()){
            this.setMinSize();
        }

        return this.minSize;
    }

    /**
     * @brief 指定した横・縦の値を位置へ反映する。
     * @param x 横方向の座標成分。
     * @param y 縦方向の座標成分。
     */
    setXY(x : number, y : number){
        const html = this.html();

        if(this.position != "static"){
            html.style.left = `${x}px`;
            html.style.top  = `${y}px`;
        }
    }

    /**
     * @brief 最小寸法と固定寸法を考慮し、HTML要素へ割当寸法を設定する。
     * @param size 横幅と高さ。
     */
    setSize(size : Vec2){
        if(size == undefined){
            throw new MyError();
        }
        const html = this.html();

        const borderWidthPadding = this.borderWidthPadding();

        if(this.minSize.isNaN()){
            throw new MyError();
        }

        let contentX : number;
        let contentY : number;

        if(this.hasFixedSizeX()){
            contentX  = this.minSize.x;
        }
        else{
            contentX  = size.x - borderWidthPadding;
        }

        if(this.hasFixedSizeY()){
            contentY = this.minSize.y;
        }
        else{
            contentY = size.y - borderWidthPadding;
        }

        html.style.width  = `${contentX}px`;
        html.style.height = `${contentY}px`;
    }

    /**
     * @brief 選択状態を表示する派生部品向けの拡張点。基底では処理しない。
     * @param selected 選択状態にするかどうか。
     */
    selectUI(selected : boolean){
    }

    /**
     * @brief 割当寸法を設定し、横方向の中央揃えを考慮してHTML要素を配置する。
     * @param pos 対象位置の二次元座標。
     * @param size 横幅と高さ。
     * @param nest 再帰処理または表示のネストの深さ。
     */
    layout(pos : Vec2, size : Vec2, nest : number){
        this.setSize(size);
        if(this.horizontalAlign == "center"){
            pos.x += 0.5 * (size.x - this.netSize.x);
        }
        this.setXY(pos.x, pos.y);
    }
}

/**
 * @brief 文字列と文字の描画寸法を扱う部品の基底クラス。
 */
export abstract class AbstractText extends UI {
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text : string;

    /**
     * @brief AbstractTextの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示または処理の対象となる文字列。
         */
        text : string }){
        super(data);
        this.text = data.text;
    }

    /**
     * @brief 保持する文字列を更新する。DOMの描画は派生クラスが行う。
     * @param text 処理対象の文字列。
     */
    setText(text : string){
        this.text = text;
    }

    /**
     * @brief 現在のフォントで文字列を描いた場合の寸法をcanvasで測る。
     * @return 現在のフォントで測定した文字列の幅と高さ。単位はピクセル。
     */
    getTextSize() : Vec2 {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d')!;

        const style = window.getComputedStyle(this.html());
        const font_info = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        ctx.font = font_info;

        const metrics = ctx.measureText(this.text);

        const actualHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;

        // msg(`font :[${font_info}]  w:[${metrics.width}] h:[${actualHeight}] id:[${this.id}] [${this.text}]`);

        const width  = metrics.width + this.borderWidthPadding() + TextSizeFill;
        const height = actualHeight  + this.borderWidthPadding() + TextSizeFill;
        return new Vec2(width, height);
    }
}

/**
 * @brief 文字列をspanへ表示するラベル。
 */
export class Label extends AbstractText {
    /**
     * @brief 文字や子要素をまとめるspan要素。
     */
    span : HTMLSpanElement;

    /**
     * @brief Labelの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示または処理の対象となる文字列。
         */
        text : string }){
        super(data);

        this.span = document.createElement("span");
        this.span.innerText = this.text;
        // this.span.style.justifyContent = "center";
        // this.span.style.textAlign = "center";
    }

    /**
     * @brief ラベルのspan要素を返す。
     * @return ラベルのspan要素。
     */
    html() : HTMLElement {
        return this.span;
    }
}

/**
 * @brief divへ文字を表示する部品の基底クラス。
 */
export abstract class TextDiv extends AbstractText {
    /**
     * @brief 表示に用いるdiv要素。
     */
    div : HTMLDivElement;

    /**
     * @brief TextDivの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示または処理の対象となる文字列。
         */
        text : string }){
        super(data);
        this.div = document.createElement("div");
        // this.div.style.borderStyle = "ridge";
        // this.div.style.borderWidth = "3px";
        // this.div.style.borderColor = "transparent";
    }

    /**
     * @brief この部品を表示するHTML要素を返す。
     * @return この部品を表示するHTML要素。
     */
    html() : HTMLElement {
        return this.div;
    }

    /**
     * @brief 対象を画面に表示する。
     */
    show(){
        this.div.style.display = "";
    }

    /**
     * @brief 対象を画面から非表示にする。
     */
    hide(){
        this.div.style.display = "none";
    }

    /**
     * @brief 表示要素の枠線色を更新する。
     * @param color 描画に使用する色。
     */
    setBorderColor(color : string){
        this.div.style.borderColor = color;
    }
}

/**
 * @brief HTML文字列を表示するテキスト部品。
 */
export class TextBox extends TextDiv {
    /**
     * @brief TextBoxの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示または処理の対象となる文字列。
         */
        text : string }){
        super(data);
        this.div.innerHTML = data.text;
    }

    /**
     * @brief 保持する文字列とdivのHTML内容を更新する。
     * @param text 処理対象の文字列。
     */
    setText(text : string){
        super.setText(text);
        this.div.innerHTML = text;
    }

    /**
     * @brief 表示文字列を空にする。
     */
    clearText(){
        this.setText("");
    }
}

/**
 * @brief KaTeXで数式を描画する文字部品。
 */
export class LaTeXBox extends TextDiv {
    /**
     * @brief クリック時に呼び出す処理。
     */
    click? : MouseEventCallback;

    /**
     * @brief LaTeXBoxの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示または処理の対象となる文字列。
         */
        text : string,
        /**
         * @brief クリック時に呼び出す処理。
         */
        click? : MouseEventCallback }){
        super(data);
        this.div.innerHTML = data.text;
        this.click = data.click;

        this.div.addEventListener("click",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             * @param ev この処理を起動したイベント。
             */
            async (ev:MouseEvent)=>{
            if(this.click != undefined){
                await runUIAction(() => this.click!(ev));
            }
        });
    }

    /**
     * @brief 指定属性を表示要素のスタイルへ反映し、この部品を返す。
     * @return この部品。
     */
    setStyle() : UI {
        super.setStyle();

        renderKatexSub(this.div, this.text);

        return this;
    }

    /**
     * @brief 保持する文字列を更新し、KaTeXで描画し直す。
     * @param text 処理対象の文字列。
     */
    setText(text : string){
        super.setText(text);
        renderKatexSub(this.div, this.text);
    }
}

/**
 * @brief 入力要素と変更通知を共通に扱う基底クラス。
 */
abstract class AbstractInput extends UI {
    /**
     * @brief 値を入力するinput要素。
     */
    input : HTMLInputElement;
    /**
     * @brief 入力が変わったときに呼び出す処理。
     * @param ev この処理を起動したイベント。
     */
    change? : (ev : Event)=>Promise<void>;

    /**
     * @brief AbstractInputの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 入力が変わったときに呼び出す処理。
         */
        change? : EventCallback }){
        super(data);
        this.change = data.change;

        this.input = document.createElement("input");
        this.input.style.color = fgColor;

        if(this instanceof InputText){

            this.input.addEventListener("input",
                /**
                 * @brief 通知されたイベントに応じて画面または状態を更新する。
                 * @param ev この処理を起動したイベント。
                 */
                async (ev : Event)=>{
                msg("input event");
                if(this.change != undefined){
                    await runUIAction(() => this.change!(ev));
                }
            });
        }
        else{

            this.input.addEventListener("change",
                /**
                 * @brief 通知されたイベントに応じて画面または状態を更新する。
                 * @param ev この処理を起動したイベント。
                 */
                async (ev : Event)=>{
                msg("change event");
                if(this.change != undefined){
                    await runUIAction(() => this.change!(ev));
                }
            });
        }
    }

    /**
     * @brief この部品を表示するHTML要素を返す。
     * @return この部品を表示するHTML要素。
     */
    html() : HTMLElement {
        return this.input;
    }
}

/**
 * @brief 文字入力を受け付ける部品。
 */
export class InputText extends AbstractInput {

    /**
     * @brief InputTextの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示または処理の対象となる文字列。
         */
        text : string,
        /**
         * @brief 入力が変わったときに呼び出す処理。
         */
        change? : EventCallback }){
        super(data);
        this.input.type = "text";
        this.input.value = data.text;
    }
}


/**
 * @brief 色を選択する入力部品。
 */
export class InputColor extends AbstractInput {
    /**
     * @brief InputColorの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示または処理の対象となる文字列。
         */
        text : string,
        /**
         * @brief 入力が変わったときに呼び出す処理。
         */
        change? : EventCallback }){
        super(data);
        this.input.type = "color";
    }
}

/**
 * @brief 数値入力と範囲入力に共通する値・上限設定。
 */
class InputNumberRange extends AbstractInput {
    /**
     * @brief InputNumberRangeの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 対象が保持する値。
         */
        value? : number,
        /**
         * @brief 数値入力で増減させる刻み幅。
         */
        step? : number,
        /**
         * @brief maxとは独立に保持する表示範囲の下限。
         */
        min? : number,
        /**
         * @brief minとは独立に保持する表示範囲の上限。
         */
        max? : number,
        /**
         * @brief 入力が変わったときに呼び出す処理。
         */
        change? : EventCallback }){
        super(data);

        if(data.width == undefined){
            data.width = "50px";
        }

        if(this instanceof InputNumber){

            this.input.type = "number";
        }
        else{

            this.input.type = "range";
        }

        if(data.value != undefined){
            this.input.value = `${data.value}`;
        }
        if(data.step != undefined){
            this.input.step = `${data.step}`;
        }
        if(data.min != undefined){
            this.input.min = `${data.min}`;
        }
        if(data.max != undefined){
            this.input.max = `${data.max}`;
        }
    }

    /**
     * @brief 入力部品の現在値を更新する。
     * @param value 判定・変換・設定の対象となる値。
     */
    setValue(value : number){
        this.input.value = `${value}`;
    }

    /**
     * @brief 入力部品の現在値を返す。
     * @return 入力部品の現在値。
     */
    getValue() : number {
        return parseFloat(this.input.value);
    }

    /**
     * @brief 数値入力の上限を更新する。
     * @param max_value 値の上限。
     */
    setMax(max_value : number){
        this.input.max = `${max_value}`;
    }
}

/**
 * @brief 数値を直接入力する部品。
 */
export class InputNumber extends InputNumberRange {
}

/**
 * @brief オン・オフを選択するチェックボックス。
 */
export class CheckBox extends AbstractInput {
    /**
     * @brief 文字や子要素をまとめるspan要素。
     */
    span  : HTMLSpanElement;

    /**
     * @brief CheckBoxの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示または処理の対象となる文字列。
         */
        text : string,
        /**
         * @brief 入力が変わったときに呼び出す処理。
         */
        change? : EventCallback }){
        // 56pxのボタンと次の部品までの4pxを、既存Layoutの一枠に収める。
        super(data.icon === undefined ? data : { ...data, width: "60px", height: "60px" });

        this.input.type = "checkbox";
        this.input.id = `layout.ts-checkbox-${this.idx}`;

        const label = document.createElement("label");
        label.htmlFor = this.input.id;
        label.textContent = data.text;
        label.style.color = fgColor;

        this.span = document.createElement("span");
        this.span.append(this.input);
        this.span.append(label);
        if (data.icon !== undefined) {
            this.span.classList.add("icon-checkbox");
            label.classList.add("icon-button");
            label.title = data.title ?? data.text;
            this.span.title = label.title;
            label.replaceChildren(makeControlIcon(data.icon));
            this.input.setAttribute("aria-label", label.title);
        }
    }

    /**
     * @brief この部品を表示するHTML要素を返す。
     * @return この部品を表示するHTML要素。
     */
    html() : HTMLElement {
        return this.span;
    }

    /**
     * @brief チェックボックスがオンかどうかを返す。
     * @return チェックボックスがオンかどうかを表す真偽値。
     */
    checked() : boolean {
        return this.input.checked;
    }
}

/**
 * @brief 複数行の文字列を入力する部品。
 */
export class TextArea extends UI {
    /**
     * @brief 複数行文字列の表示・入力部品。
     */
    textArea : HTMLTextAreaElement;
    /**
     * @brief 入力が変わったときに呼び出す処理。
     */
    change? : EventCallback;

    /**
     * @brief TextAreaの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 対象が保持する値。
         */
        value? : string,
        /**
         * @brief 複数行入力欄の表示列数。
         */
        cols? : number,
        /**
         * @brief 各行の高さ指定。px・%・内容に応じる*を使う。
         */
        rows? : number,
        /**
         * @brief 未入力時に表示する入力例。
         */
        placeholder? : string,
        /**
         * @brief 入力が変わったときに呼び出す処理。
         */
        change? : EventCallback }){
        super(data);
        this.change = data.change;
        this.textArea = document.createElement("textarea");
        if(data.value != undefined){
            this.textArea.value = data.value;
        }

        if(data.cols != undefined){
            this.textArea.cols = data.cols;
        }

        if(data.rows != undefined){
            this.textArea.rows = data.rows;
        }

        this.textArea.style.color = fgColor;

        if(data.placeholder != undefined){
            this.textArea.placeholder = data.placeholder;
        }

        this.textArea.addEventListener("input",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             * @param ev この処理を起動したイベント。
             */
            async (ev : Event)=>{
            if(this.change != undefined){
                await runUIAction(() => this.change!(ev));
            }
        });
    }

    /**
     * @brief この部品を表示するHTML要素を返す。
     * @return この部品を表示するHTML要素。
     */
    html() : HTMLElement {
        return this.textArea;
    }

    /**
     * @brief 入力部品の現在値を返す。
     * @return 入力部品の現在値。
     */
    getValue() : string {
        return this.textArea.value;
    }

    /**
     * @brief 入力部品の現在値を更新する。
     * @param text 処理対象の文字列。
     */
    setValue(text : string){
        this.textArea.value = text;
    }
}

/**
 * @brief URLまたはローカルFileから画像を表示する部品。
 */
export class Img extends UI {
    /**
     * @brief 画像の参照URL。
     */
    imgUrl : string;
    /**
     * @brief 画像を表示するimg要素。
     */
    img : HTMLImageElement;
    /**
     * @brief クリック時に呼び出す処理。
     */
    click? : MouseEventCallback;

    /**
     * @brief Imgの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 画像の参照URL。
         */
        imgUrl : string,
        /**
         * @brief 画像データの読込元となるローカルファイル。
         */
        file? : File,
        /**
         * @brief クリック時に呼び出す処理。
         */
        click? : MouseEventCallback }){
        super(data);
        this.imgUrl = data.imgUrl;
        this.img = document.createElement("img");
        this.img.style.objectFit = "contain";
        if(data.file != undefined){

            setImgFile(this.img, data.file);
        }
        else{

            this.img.src = this.imgUrl;
            // msg(`img url 1:${this.img.src}`);
        }

        if(data.click != undefined){
            this.click = data.click;

            this.img.addEventListener("click",
                /**
                 * @brief 通知されたイベントに応じて画面または状態を更新する。
                 * @param ev この処理を起動したイベント。
                 */
                async (ev:MouseEvent)=>{
                if(this.click != undefined){
                    await runUIAction(() => this.click!(ev));
                }
            });
        }
    }

    /**
     * @brief この部品を表示するHTML要素を返す。
     * @return この部品を表示するHTML要素。
     */
    html() : HTMLElement {
        return this.img;
    }

    /**
     * @brief 表示画像の参照URLを更新する。
     * @param url 参照するURL。
     */
    setImgUrl(url : string){
        this.img.src = url;
        msg(`img url 2:${this.img.src}`);
        this.imgUrl  = url;
    }
}

/**
 * @brief 文字・画像・アイコンを持つボタンの基底クラス。
 */
abstract class AbstractButton extends UI {
    /**
     * @brief ボタン内の画像の周囲へ置く余白。
     */
    static imgMargin = 2;

    /**
     * @brief 対象が保持する値。
     */
    value?  : string;
    /**
     * @brief 操作を受け付けるbutton要素。
     */
    button : HTMLButtonElement;
    /**
     * @brief 画像を表示するimg要素。
     */
    img? : HTMLImageElement;

    /**
     * @brief AbstractButtonの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 参照や識別に用いるID。
         */
        id? : string,
        /**
         * @brief 対象が保持する値。
         */
        value? : string,
        /**
         * @brief 表示または処理の対象となる文字列。
         */
        text? : string,
        /**
         * @brief リンクまたは表示画像の参照先。
         */
        url? : string }){
        super(data.icon === undefined ? data : { ...data, width: "60px", height: "60px" });
        this.value = data.value;
        this.button = document.createElement("button");
        this.button.style.padding = "1px";
        this.button.style.color = fgColor;

        if(data.disabled != undefined && data.disabled){
            this.button.disabled = true;
        }

        if(data.text != undefined){
            this.button.innerText = data.text;
        }

        if(data.url != undefined){
            this.img = document.createElement("img");
            this.img.src = data.url;
            // msg(`img url 3:${this.img.src}`);

            this.img.style.width   = "100%";
            this.img.style.height  = "100%";
            this.img.style.objectFit = "contain";

            this.button.append(this.img);
        }
        if (data.icon !== undefined) {
            this.img = setButtonIcon(this.button, data.icon, data.title ?? data.text ?? "");
        }
    }

    /**
     * @brief 表示画像の参照URLを更新する。
     * @param url 参照するURL。
     */
    setImgUrl(url : string){
        this.img!.src = url;
    }
}

/**
 * @brief クリック処理を呼び出すボタン。
 */
export class Button extends AbstractButton {
    /**
     * @brief クリック時に呼び出す処理。
     */
    click? : MouseEventCallback;

    /**
     * @brief Buttonの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 対象が保持する値。
         */
        value? : string,
        /**
         * @brief 表示または処理の対象となる文字列。
         */
        text? : string,
        /**
         * @brief リンクまたは表示画像の参照先。
         */
        url? : string,
        /**
         * @brief クリック時に呼び出す処理。
         */
        click? : MouseEventCallback }){
        super(data);
        this.click = data.click;

        this.button.addEventListener("click",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             * @param ev この処理を起動したイベント。
             */
            async (ev:MouseEvent)=>{
            if(this.click != undefined){
                await runUIAction(() => this.click!(ev));
            }
        });
    }

    /**
     * @brief この部品を表示するHTML要素を返す。
     * @return この部品を表示するHTML要素。
     */
    html() : HTMLElement {
        return this.button;
    }
}

/**
 * @brief リンクとファイルダウンロードに使う部品。
 */
export class Anchor extends UI {
    /**
     * @brief リンクやダウンロードに用いるa要素。
     */
    anchor : HTMLAnchorElement;

    /**
     * @brief Anchorの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示または処理の対象となる文字列。
         */
        text? : string,
        /**
         * @brief リンクまたは表示画像の参照先。
         */
        url? : string }){
        super(data);

        this.anchor = document.createElement("a");
    }

    /**
     * @brief この部品を表示するHTML要素を返す。
     * @return この部品を表示するHTML要素。
     */
    html() : HTMLElement {
        return this.anchor;
    }
}

/**
 * @brief 親の部品内で一つを選択するボタン。
 */
export class RadioButton extends AbstractButton {
    /**
     * @brief RadioButtonの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 参照や識別に用いるID。
         */
        id? : string,
        /**
         * @brief 対象が保持する値。
         */
        value : string,
        /**
         * @brief 操作や表示対象を説明する文字列。
         */
        title? : string,
        /**
         * @brief 表示または処理の対象となる文字列。
         */
        text? : string,
        /**
         * @brief リンクまたは表示画像の参照先。
         */
        url? : string }){
        super(data);

        this.button.value = data.value;
        if(data.title != undefined){
            this.button.title = data.title;
        }
        this.button.style.borderWidth = "3px";
        this.button.style.borderStyle = "outset";
    }

    /**
     * @brief この部品を表示するHTML要素を返す。
     * @return この部品を表示するHTML要素。
     */
    html() : HTMLElement {
        return this.button;
    }

    /**
     * @brief 親の選択を解除して選択状態を更新し、枠線と変更通知を反映する。
     * @param selected 選択状態にするかどうか。
     */
    selectUI(selected : boolean){
        if(this.parent == undefined){
            throw new MyError();
        }

        if(this.parent.selectedUI != undefined){
            const old_selected = this.parent.selectedUI;
            this.parent.selectedUI = undefined;
            old_selected.selectUI(false);
        }

        const html = this.html();
        if(selected){

            html.style.borderStyle = "inset";

            if(this.parent.selectedUI != this){

                this.parent.selectedUI = this;
                if(this.parent.onChange != undefined){
                    void runUIAction(() => this.parent!.onChange!(this));
                }
            }
        }
        else{

            html.style.borderStyle = "outset";
        }
    }
}

/**
 * @brief 子部品の所属とHTML要素をまとめるコンテナー。
 */
export class Block extends UI {
    /**
     * @brief 表示に用いるdiv要素。
     */
    div : HTMLDivElement;
    /**
     * @brief この対象に含まれる子要素。
     */
    children : UI[];
    /**
     * @brief このコンテナー内で選択中の部品。
     */
    selectedUI? : UI;

    /**
     * @brief 子部品の選択変更を通知する処理。
     * @param ui 操作対象の画面部品。
     */
    onChange? : (ui:UI)=>void;

    /**
     * @brief Blockの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief この対象に含まれる子要素。
         */
        children : UI[] }){
        super(data);
        this.div = document.createElement("div");

        this.children = [];
        data.children.forEach(
            /**
             * @brief 親への参照と子配列を登録し、子のHTML要素を取り付ける。
             * @param x 1番目の比較・演算対象。
             */
            x => this.addChild(x));

        if(this.children.length != 0 && this.children[0] instanceof RadioButton){
            this.children[0].selectUI(true);
        }

        this.children.forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param x 1番目の比較・演算対象。
             */
            x => this.div.append(x.html()));
    }

    /**
     * @brief この部品を表示するHTML要素を返す。
     * @return この部品を表示するHTML要素。
     */
    html() : HTMLElement {
        return this.div;
    }

    /**
     * @brief 親への参照と子配列を登録し、子のHTML要素を取り付ける。
     * @param child 追加または削除する子部品。
     */
    addChild(child : UI){
        child.parent = this;
        this.children.push(child);

        this.div.append(child.html());

        if(child instanceof RadioButton){

            child.button.addEventListener("click",
                /**
                 * @brief 通知されたイベントに応じて画面または状態を更新する。
                 * @param ev この処理を起動したイベント。
                 */
                (ev:MouseEvent)=>{
                child.selectUI(true);
            });
        }
    }

    /**
     * @brief 末尾の子を配列とDOMから外して返す。空ならundefined。
     * @return 対象の画面部品。取得・生成できない場合はundefined。
     */
    popChild() : UI | undefined {
        if(this.children.length == 0){
            return undefined;
        }

        const child = this.children.pop()!;
        child.parent = undefined;

        this.div.removeChild(child.html());

        return child;
    }

    /**
     * @brief 登録済みの子を配列とDOMから外す。
     * @param child 追加または削除する子部品。
     */
    removeChild(child : UI){
        const idx = this.children.indexOf(child);
        if(idx == -1){
            throw new MyError();
        }

        this.children.splice(idx, 1);
        this.div.removeChild(child.html());
    }

    /**
     * @brief 自身と子孫のUI部品を配列で返す。
     * @return 対象の画面部品の配列。
     */
    getAllUI() : UI[] {
        let uis : UI[] = [ this ];
        for(const child of this.children){
            if(child instanceof Block){
                uis = uis.concat(child.getAllUI());
            }
            else{
                uis.push(child);
            }
        }

        return uis;
    }

    /**
     * @brief 自身と子孫のHTML要素を配列で返す。
     * @return 対象のHTML要素の配列。
     */
    getAllHtml() : HTMLElement[] {
        const uis = this.getAllUI();
        return uis.map(
            /**
             * @brief この部品を表示するHTML要素を返す。
             * @param x 1番目の比較・演算対象。
             * @return この部品を表示するHTML要素。
             */
            x => x.html());
    }

    /**
     * @brief 自身と子孫から指定IDのHTML要素を探す。
     * @param id 対象を識別するID。
     * @return 対象のHTML要素。取得・生成できない場合はundefined。
     */
    getElementById(id : string) : HTMLElement | undefined {
        return this.getAllHtml().find(
            /**
             * @brief 検索条件に一致する要素を判定する。
             * @param x 1番目の比較・演算対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.id == id);
    }

    /**
     * @brief 子孫を含めて指定IDのUI部品を探す。
     * @param id 対象を識別するID。
     * @return 対象の画面部品。取得・生成できない場合はundefined。
     */
    $(id : string){
        return this.getUIById(id);
    }

    /**
     * @brief 自身と子孫から指定IDのUI部品を探す。
     * @param id 対象を識別するID。
     * @return 対象の画面部品。取得・生成できない場合はundefined。
     */
    getUIById(id : string) : UI | undefined {
        const uis = this.getAllUI();
        return uis.find(
            /**
             * @brief 検索条件に一致する要素を判定する。
             * @param x 1番目の比較・演算対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.id == id);
    }

    /**
     * @brief 子部品の配列と表示内容を空にする。
     */
    clear(){
        this.children = [];
        this.div.innerHTML = "";
    }
}

/**
 * @brief レイアウト指定のautoを内部表現の*へ置き換える。
 * @param s 処理対象の文字列。
 * @return 生成または取得した文字列。取得・生成できない場合はundefined。
 */
function autoToAst(s : string | undefined) : string | undefined {
    return s == undefined ? s : s.replaceAll("auto", "*");
}

/**
 * @brief 行列指定に従って子部品を配置するコンテナー。
 */
export class Grid extends Block implements IGrid {
    /**
     * @brief 各列の幅指定。px・%・内容に応じる*を使う。
     */
    columns! : string[];
    /**
     * @brief 各行の高さ指定。px・%・内容に応じる*を使う。
     */
    rows! : string[];

    /**
     * @brief 列ごとの最小幅の保持領域。
     */
    minWidths : number[] = [];
    /**
     * @brief 行ごとの高さの保持領域。
     */
    heights! : number[];

    /**
     * @brief グリッドの列数。
     */
    numCols : number = NaN;
    /**
     * @brief グリッドの行数。
     */
    numRows : number = NaN;
    /**
     * @brief 各列へ割り当てる固定幅。
     */
    columnsPix : number[] = [];
    /**
     * @brief 各行へ割り当てる固定高さ。
     */
    rowsPix    : number[] = [];

    /**
     * @brief Gridの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 各列の幅指定。px・%・内容に応じる*を使う。
         */
        columns?: string,
        /**
         * @brief 各行の高さ指定。px・%・内容に応じる*を使う。
         */
        rows? : string,
        /**
         * @brief この対象に含まれる子要素。
         */
        children : UI[] }){
        super(data);
        data.columns = autoToAst(data.columns);
        data.rows    = autoToAst(data.rows);
        initGrid(this, data.columns, data.rows);
    }

    /**
     * @brief レイアウト計算の対象となる子部品を返す。
     * @return 対象の配置要素の配列。
     */
    absChildren() : AbstractUI[] {
        return this.children;
    }

    /**
     * @brief 共通のグリッド計算で子部品を含む最小寸法を更新する。
     */
    setMinSize() : void {
        setMinSizeGrid(this);
    }

    /**
     * @brief 配置に必要な最小寸法を返す。
     * @return 配置に必要な最小寸法。
     */
    getMinSize() : Vec2 {
        this.setMinSize();
        return this.minSize;
    }

    /**
     * @brief 自身の寸法・位置を設定してから子部品をグリッドへ配置する。
     * @param pos 対象位置の二次元座標。
     * @param size 横幅と高さ。
     * @param nest 再帰処理または表示のネストの深さ。
     */
    layout(pos : Vec2, size : Vec2, nest : number){
        super.layout(pos, size, nest);
        layoutGrid(this, pos, size)
    }

    /**
     * @brief 最小寸法を再計算し、画面寸法に合わせてルートを配置し直す。
     */
    updateRootLayout(){
        this.getAllUI().forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param x 1番目の比較・演算対象。
             * @return 計算または生成した二次元ベクトル。
             */
            x => x.minSize = Vec2.fromXY(NaN, NaN));
        const size = this.getMinSize();

        let x : number;
        let y : number;

        if(this.columns != undefined && this.columns.some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param x 1番目の比較・演算対象。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            x => x.endsWith("%"))){

            size.x = window.innerWidth;
            x = 0;
        }
        else{

            x = Math.max(0, 0.5 * (window.innerWidth  - size.x));
        }

        if(this.rows != undefined && this.rows.some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param x 1番目の比較・演算対象。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            x => x.endsWith("%"))){

            size.y = window.innerHeight;
            y = 0;
        }
        else{

            y = Math.max(0, 0.5 * (window.innerHeight - size.y));
        }

        this.layout(Vec2.fromXY(x, y), size, 0);
    }
}

/**
 * @brief 横または縦一列に子部品を配置するグリッド。
 */
export class Flex extends Grid {
    /**
     * @brief 一列配置のコンテナーに与える初期幅。
     */
    static initialWidth = "300px";
    /**
     * @brief 内容と外枠の間の余白。
     */
    static padding = 2;

    /**
     * @brief 子部品を並べる方向。省略時は横方向。
     */
    private readonly direction : string;
    /**
     * @brief 並べる方向と直交する軸の寸法指定。再配置時も呼出元の指定を保つ。
     */
    private readonly crossAxisSize : string | undefined;

    /**
     * @brief Flexの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 子部品を並べる方向。rowは横一列、columnは縦一列。
         */
        direction?: string,
        /**
         * @brief 各列の幅指定。px・%・内容に応じる*を使う。
         */
        columns?: string,
        /**
         * @brief 各行の高さ指定。px・%・内容に応じる*を使う。
         */
        rows? : string,
        /**
         * @brief この対象に含まれる子要素。
         */
        children : UI[] }){
        const direction = data.direction ?? "row";
        const crossAxisSize = direction == "row" ? data.rows : data.columns;
        if(direction == "row"){
            data.columns = Array(Math.max(1, data.children.length)).fill("*").join(" ");
        }
        else{
            data.rows = undefined;
        }
        super(data);
        this.direction = direction;
        this.crossAxisSize = crossAxisSize;

        this.div.style.width = Flex.initialWidth;
        this.children.forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param x 1番目の比較・演算対象。
             */
            x => this.div.append(x.html()));
    }

    /**
     * @brief 現在の子部品から行・列番号と行列数を作り直して最小寸法を求める。
     * 作図履歴の追加・Undo・Redo・クリアでも一列の配置を保つ。
     * 空の縦一列は0行とし、空文字の高さ指定を作らない。
     */
    setMinSize() : void {
        if(this.direction == "row"){
            const columns = Array(Math.max(1, this.children.length)).fill("*").join(" ");
            initGrid(this, columns, this.crossAxisSize);
        }
        else{
            initGrid(this, this.crossAxisSize, undefined);
        }
        super.setMinSize();
    }
}

/**
 * @brief ラジオボタンの並びと選択変更通知を扱う。
 */
export class SelectionList extends Grid {
    /**
     * @brief 現在選択中の項目の添字。
     */
    selectedIndex : number = NaN;
    /**
     * @brief 選択した項目の添字を通知する処理。
     * @param index 対象要素の添字。
     */
    selectionChanged? : (index:number)=>void;

    /**
     * @brief SelectionListの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief 選択肢を横・縦のどちらへ並べるか。
         */
        orientation? : Orientation,
        /**
         * @brief この対象に含まれる子要素。
         */
        children : RadioButton[],
        /**
         * @brief 現在選択中の項目の添字。
         */
        selectedIndex? : number,
        /**
         * @brief 選択した項目の添字を通知する処理。
         * @param index 対象要素の添字。
         */
        selectionChanged? : (index:number)=>void }){
        if(data.orientation == Orientation.vertical){
            (data as any).rows    = data.children.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param _ コールバックに渡された対象の要素。
                 * @return 生成または取得した文字列。
                 */
                _ => "auto").join(" ");
        }
        else{
            (data as any).columns = data.children.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param _ コールバックに渡された対象の要素。
                 * @return 生成または取得した文字列。
                 */
                _ => "auto").join(" ");
        }
        super(data);

        if(data.selectedIndex != undefined){
            this.selectedIndex = data.selectedIndex;
        }

        if(data.selectionChanged != undefined){

            this.selectionChanged = data.selectionChanged;
        }

        for(const [idx, ui] of this.children.entries()){
            ui.html().addEventListener("click",
                /**
                 * @brief 通知されたイベントに応じて画面または状態を更新する。
                 * @param ev この処理を起動したイベント。
                 */
                (ev : MouseEvent)=>{
                msg(`selection-Changed[${idx}]`);
                this.selectedIndex = idx;
                if(this.selectionChanged != undefined){
                    this.selectionChanged(idx);
                }
            });
        }
    }

    /**
     * @brief 指定属性を表示要素のスタイルへ反映し、この部品を返す。
     * @return この部品。
     */
    setStyle() : UI {
        super.setStyle();

        // msg(`selected-Index : ${this.selectedIndex}`);
        if(!isNaN(this.selectedIndex)){
            this.children[this.selectedIndex].selectUI(true);
        }

        return this;
    }
}

/**
 * @brief 内容部品を指定ホストへ表示するモーダル画面。
 */
export class Dialog extends UI {
    /**
     * @brief 表示に用いるdiv要素。
     */
    div : HTMLDivElement;
    /**
     * @brief ダイアログの内容として表示するUI部品。
     */
    content : UI;
    /**
     * @brief ダイアログを取り付ける親要素。
     */
    private readonly host?: HTMLElement;

    /**
     * @brief Dialogの初期状態を、定義に必要な引数と参照から設定する。
     * @param data 生成する画面部品の属性とイベント処理。
     */
    constructor(data : Attr & {
        /**
         * @brief ダイアログの内容として表示するUI部品。
         */
        content : UI,
        /**
         * @brief ダイアログを取り付ける親要素。
         */
        host?: HTMLElement }){
        super(data);
        this.content = data.content;
        this.host = data.host;

        this.div = document.createElement("div");
        this.div.style.position = "fixed";
        this.div.style.zIndex  = "1";

        this.div.append(this.content.html());
    }

    /**
     * @brief この部品を表示するHTML要素を返す。
     * @return この部品を表示するHTML要素。
     */
    html() : HTMLElement {
        return this.div;
    }

    /**
     * @brief 指定した横・縦の値を位置へ反映する。
     * @param x 横方向の座標成分。
     * @param y 縦方向の座標成分。
     */
    setXY(x : number, y : number){
        this.div.style.marginLeft = `${x}px`;
        this.div.style.marginTop  = `${y}px`;
    }

    /**
     * @brief 内容を配置し、ダイアログの寸法と画面上の位置を設定する。
     * @param pageX ポインターのページ内x座標。
     * @param pageY ポインターのページ内y座標。
     */
    showStyle(pageX : 0, pageY : 0){
        const size = this.content.getMinSize();
        this.content.layout(Vec2.zero(), size, 0);

        // msg(`dlg: ${size.x} ${size.y} ${pageX} ${pageY}`);
        this.div.style.width  = `${size.x + 10}px`;
        this.div.style.height = `${size.y + 10}px`;

        this.div.style.marginLeft = `${pageX}px`;
        this.div.style.marginTop  = `${pageY}px`;
    }

    /**
     * @brief 指定ホストへ取り付けられているかを返す。
     * @return 指定ホストへ取り付けられているかを表す真偽値。
     */
    open() : boolean {
        return this.div.parentElement == (this.host ?? modalDlg);
    }

    /**
     * @brief ダイアログを外し、ホストに子がなければホストも非表示にする。
     */
    close(){
        const host = this.host ?? modalDlg;
        const wasOpen = this.open();
        this.div.remove();
        if (host.childElementCount === 0) host.style.display = "none";
        if (wasOpen) this.div.dispatchEvent(new Event("close"));
    }

    /**
     * @brief ホストへダイアログを取り付け、内容を配置して表示する。
     */
    showModal(){
    /*
        setTimeout(()=>{
            // getBoundingClientRect can be used after showModal

            this.showStyle(0, 0);
        });
    */
        const host = this.host ?? modalDlg;
        if(this.div.parentElement != host){
            host.append(this.div);
        }

        this.showStyle(0, 0);

        host.style.display = "block";
    }
}

/**
 * @brief ルートグリッドの取り付けとリサイズ時の再配置を管理する。
 */
export class Layout {
    /**
     * @brief 処理の起点となるルート。
     */
    static root : Grid;
    /**
     * @brief 登録したイベントの解除をまとめる制御器。
     */
    private static listeners?: AbortController;

    /**
     * @brief ルートを親要素へ取り付け、リサイズに応じて再配置する。
     * @param root 画面全体の配置を管理するルート部品。
     * @param parentElement 部品の取付先となる親要素。
     */
    static initLayout(root : Grid, parentElement : HTMLElement = document.body){
        Layout.listeners?.abort();
        Layout.listeners = new AbortController();
        Layout.root = root;

        parentElement.append(root.div);
        Layout.root.updateRootLayout();

        window.addEventListener("resize",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             * @param ev この処理を起動したイベント。
             */
            (ev : UIEvent)=>{
            Layout.root.updateRootLayout();
        }, { signal: Layout.listeners.signal });

        modalDlg = $div("modal_dlg");
    }

    /**
     * @brief リサイズイベントを解除し、ルート要素を画面から取り外す。
     */
    static dispose(): void {
        Layout.listeners?.abort();
        Layout.root?.div.remove();
    }
}

/**
 * @brief BlobのURLをリンクへ設定し、JSONファイルのダウンロードを開始する。
 * @param anchor ファイル保存に用いるリンク部品。
 * @param name 対象を識別する名前。
 * @param blob 保存するファイルのデータ。
 */
export function saveBlob(anchor : Anchor, name : string, blob : Blob){
    // a 要素の href 属性に Object URL をセット
    anchor.anchor.href = window.URL.createObjectURL(blob);

    // a 要素の download 属性にファイル名をセット
    anchor.anchor.download = `${name}.json`;

    // 疑似的に a 要素をクリックさせる
    anchor.anchor.click();

}

/**
 * @brief 文字列をspanへ表示するラベルを指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成したラベル。
 */
export function $label(data : Attr & {
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text : string }) : Label {
    return new Label(data).setStyle() as Label;
}

/**
 * @brief 文字入力を受け付ける部品を指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成した文字入力欄。
 */
export function $input_text(data : Attr & {
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text : string,
    /**
     * @brief 入力が変わったときに呼び出す処理。
     */
    change? : EventCallback }) : InputText {
    return new InputText(data).setStyle() as InputText;
}

/**
 * @brief 色を選択する入力部品を指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成した色入力欄。
 */
export function $input_color(data : Attr & {
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text : string,
    /**
     * @brief 入力が変わったときに呼び出す処理。
     */
    change? : EventCallback }) : InputColor {
    return new InputColor(data).setStyle() as InputColor;
}

/**
 * @brief 数値を直接入力する部品を指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成した数値入力欄。
 */
export function $input_number(data : Attr & {
    /**
     * @brief 対象が保持する値。
     */
    value? : number,
    /**
     * @brief 数値入力で増減させる刻み幅。
     */
    step? : number,
    /**
     * @brief maxとは独立に保持する表示範囲の下限。
     */
    min? : number,
    /**
     * @brief minとは独立に保持する表示範囲の上限。
     */
    max? : number,
    /**
     * @brief 入力が変わったときに呼び出す処理。
     */
    change? : EventCallback }) : InputNumber {
    return new InputNumber(data).setStyle() as InputNumber;
}

/**
 * @brief オン・オフを選択するチェックボックスを指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成したチェックボックス。
 */
export function $checkbox(data : Attr & {
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text : string,
    /**
     * @brief 入力が変わったときに呼び出す処理。
     */
    change? : EventCallback }) : CheckBox {
    return new CheckBox(data).setStyle() as CheckBox;
}

/**
 * @brief 複数行の文字列を入力する部品を指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成した複数行入力欄。
 */
export function $textarea(data : Attr & {
    /**
     * @brief 対象が保持する値。
     */
    value? : string,
    /**
     * @brief 複数行入力欄の表示列数。
     */
    cols? : number,
    /**
     * @brief 各行の高さ指定。px・%・内容に応じる*を使う。
     */
    rows? : number,
    /**
     * @brief 未入力時に表示する入力例。
     */
    placeholder? : string,
    /**
     * @brief 入力が変わったときに呼び出す処理。
     */
    change? : EventCallback }) : TextArea {
    return new TextArea(data).setStyle() as TextArea;
}

/**
 * @brief URLまたはローカルFileから画像を表示する部品を指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成した画像部品。
 */
export function $img(data : Attr & {
    /**
     * @brief 画像の参照URL。
     */
    imgUrl : string,
    /**
     * @brief 画像データの読込元となるローカルファイル。
     */
    file? : File,
    /**
     * @brief クリック時に呼び出す処理。
     */
    click? : MouseEventCallback }) : Img {
    return new Img(data).setStyle() as Img;
}

/**
 * @brief クリック処理を呼び出すボタンを指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成または取得したボタン部品。
 */
export function $button(data : Attr & {
    /**
     * @brief 対象が保持する値。
     */
    value? : string,
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text? : string,
    /**
     * @brief リンクまたは表示画像の参照先。
     */
    url? : string,
    /**
     * @brief クリック時に呼び出す処理。
     */
    click? : MouseEventCallback }) : Button {
    return new Button(data).setStyle() as Button;
}

/**
 * @brief リンクとファイルダウンロードに使う部品を指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成したリンク部品。
 */
export function $anchor(data : Attr & {
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text? : string,
    /**
     * @brief リンクまたは表示画像の参照先。
     */
    url? : string }) : Anchor {
    return new Anchor(data).setStyle() as Anchor;
}

/**
 * @brief 親の部品内で一つを選択するボタンを指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成した選択ボタン。
 */
export function $radio(data : Attr & {
    /**
     * @brief 参照や識別に用いるID。
     */
    id? : string,
    /**
     * @brief 対象が保持する値。
     */
    value : string,
    /**
     * @brief 操作や表示対象を説明する文字列。
     */
    title? : string,
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text? : string,
    /**
     * @brief リンクまたは表示画像の参照先。
     */
    url? : string }) : RadioButton {
    return new RadioButton(data).setStyle() as RadioButton;
}

/**
 * @brief HTML文字列を表示するテキスト部品を指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成した文字表示部品。
 */
export function $textbox(data : Attr & {
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text : string }) : TextBox {
    return new TextBox(data).setStyle() as TextBox;
}

/**
 * @brief KaTeXで数式を描画する文字部品を指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 数式表示部品。
 */
export function $latex(data : Attr & {
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text : string,
    /**
     * @brief クリック時に呼び出す処理。
     */
    click? : MouseEventCallback }) : LaTeXBox {
    return new LaTeXBox(data).setStyle() as LaTeXBox;
}

/**
 * @brief 子部品の所属とHTML要素をまとめるコンテナーを指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成した表示ブロック。
 */
export function $block(data : Attr & {
    /**
     * @brief この対象に含まれる子要素。
     */
    children : UI[] }) : Block {
    return new Block(data).setStyle() as Block;
}

/**
 * @brief 行列指定に従って子部品を配置するコンテナーを指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成したグリッド部品。
 */
export function $grid(data : Attr & {
    /**
     * @brief 各列の幅指定。px・%・内容に応じる*を使う。
     */
    columns?: string,
    /**
     * @brief 各行の高さ指定。px・%・内容に応じる*を使う。
     */
    rows? : string,
    /**
     * @brief この対象に含まれる子要素。
     */
    children : UI[] }) : Grid {
    return new Grid(data).setStyle() as Grid;
}

/**
 * @brief ラジオボタンの並びと選択変更通知を扱うを指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成した選択リスト。
 */
export function $selection(data : Attr & {
    /**
     * @brief 選択肢を横・縦のどちらへ並べるか。
     */
    orientation? : Orientation,
    /**
     * @brief この対象に含まれる子要素。
     */
    children : RadioButton[],
    /**
     * @brief 現在選択中の項目の添字。
     */
    selectedIndex? : number,
    /**
     * @brief 選択した項目の添字を通知する処理。
     * @param index 対象要素の添字。
     */
    selectionChanged? : (index:number)=>void }) : SelectionList {
    return new SelectionList(data).setStyle() as SelectionList;
}

/**
 * @brief 横または縦一列に子部品を配置するグリッドを指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成したフレックス配置部品。
 */
export function $flex(data : Attr & {
    /**
     * @brief 直線の向きを表すベクトル。
     */
    direction?: string,
    /**
     * @brief この対象に含まれる子要素。
     */
    children : UI[] }) : Flex {
    return new Flex(data).setStyle() as Flex;
}

/**
 * @brief 内容部品を指定ホストへ表示するモーダル画面を指定属性で生成し、スタイルを適用して返す。
 * @param data 生成する画面部品の属性とイベント処理。
 * @return 生成したダイアログ。
 */
export function $dialog(data : Attr & {
    /**
     * @brief ダイアログの内容として表示するUI部品。
     */
    content : UI,
    /**
     * @brief ダイアログを取り付ける親要素。
     */
    host?: HTMLElement,
    /**
     * @brief 確定操作のクリック処理。
     */
    okClick? : MouseEventCallback }) : Dialog {
    return new Dialog(data).setStyle() as Dialog;
}
