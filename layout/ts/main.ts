/**
 * @file layout/ts/main.ts
 * @brief 属性からDOM部品を生成し、グリッド配置・選択・ダイアログを管理する。
 */

import { assert, MyError, Vec2, msg, $div, AbstractUI, pixUI, initGrid, setMinSizeGrid, layoutGrid } from "@i18n";

import type { AbstractUIAttr, IGrid } from "@i18n";

import { renderKatexSub } from "@parser";

import { setImgFile } from "./layout_util";


/**
 * @brief 呼出側から渡す処理の入出力を定める。
 * @param ev ブラウザーから届いたイベント。
 */
type MouseEventCallback = (ev : MouseEvent)=>Promise<void>;
/**
 * @brief 呼出側から渡す処理の入出力を定める。
 * @param ev ブラウザーから届いたイベント。
 */
type EventCallback = (ev : Event)=>Promise<void>;

/**
 * @brief UIの既定の文字色。
 */
export const fgColor = "white";
/**
 * @brief UIの既定の背景色。
 */
export const bgColor = "#003000";
// export const bgColor = "black";

/**
 * @brief 共通のモーダルダイアログ。
 */
export let modalDlg : HTMLDivElement;

/**
 * @brief 利用できる幅まで文字領域を広げる指定値。
 */
const TextSizeFill = 8;
/**
 * @brief 入力部品の内側余白。
 */
const inputPadding = 4;

/**
 * @brief 部品一覧の配置方向を表す。
 */
enum Orientation {
    /**
     * @brief 横方向へ並べる。
     */
    horizontal,
    /**
     * @brief 縦方向へ並べる。
     */
    vertical,
}

/**
 * @brief DOM部品の生成に使う共通属性を表す。
 */
export interface Attr extends AbstractUIAttr {
    /**
     * @brief 対象を識別するID。
     */
    id? : string;
    /**
     * @brief DOMに設定するCSSクラス名。
     */
    className? : string;
    /**
     * @brief 所属する親要素。
     */
    parent? : Block;
    /**
     * @brief 部品と関連付ける任意の値。
     */
    obj? : any;
    /**
     * @brief 対象の名前。
     */
    name? : string;
    /**
     * @brief 位置を表す二次元座標。
     */
    position? : string;
    /**
     * @brief 部品の外側の余白。
     */
    margin? : string;
    /**
     * @brief 描画または文字の色。
     */
    color? : string;
    /**
     * @brief 背景色。
     */
    backgroundColor? : string;
    /**
     * @brief 枠線のCSSスタイル。
     */
    borderStyle? : string;
    /**
     * @brief 内容の縦方向の整列指定。
     */
    verticalAlign? : string;
    /**
     * @brief 内容の横方向の整列指定。
     */
    horizontalAlign? : string;
    /**
     * @brief 文字の横方向の整列指定。
     */
    textAlign? : string;
    /**
     * @brief 文字の大きさ。
     */
    fontSize? : string;
    /**
     * @brief 幅の指定。
     */
    width? : string;
    /**
     * @brief 高さの指定。
     */
    height? : string;
    /**
     * @brief 入力や操作を無効にする指定。
     */
    disabled? : boolean;
    /**
     * @brief 要素の可視性。
     */
    visibility? : string;
}

/**
 * @brief DOM部品と配置の共通部分を表す。
 */
export abstract class UI extends AbstractUI {
    /**
     * @brief 部品の採番に使う通し番号。
     */
    static count : number = 0;

    /**
     * @brief 対象の添字。
     */
    idx : number;
    /**
     * @brief 対象を識別するID。
     */
    id? : string;
    /**
     * @brief DOMに設定するCSSクラス名。
     */
    className? : string;
    /**
     * @brief 所属する親要素。
     */
    parent? : Block;
    /**
     * @brief 部品と関連付ける任意の値。
     */
    obj? : any;
    /**
     * @brief 対象の名前。
     */
    name? : string;
    /**
     * @brief 位置を表す二次元座標。
     */
    position? : string;
    /**
     * @brief 部品の外側の余白。
     */
    margin? : string;
    /**
     * @brief 背景色。
     */
    backgroundColor? : string;
    /**
     * @brief 枠線のCSSスタイル。
     */
    borderStyle? : string;
    /**
     * @brief 内容の縦方向の整列指定。
     */
    verticalAlign? : string;
    /**
     * @brief 内容の横方向の整列指定。
     */
    horizontalAlign? : string;
    /**
     * @brief 文字の横方向の整列指定。
     */
    textAlign? : string;
    /**
     * @brief 文字の大きさ。
     */
    fontSize? : string;
    /**
     * @brief 要素の可視性。
     */
    visibility? : string;

    /**
     * @brief DOM部品と配置の共通部分を初期化する。
     * @param data 渡す初期値または処理対象の値。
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
     * @brief 横幅の固定寸法が設定されているか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    hasFixedSizeX() : boolean {
        return this.fixedSize != undefined && !isNaN(this.fixedSize.x);
    }

    /**
     * @brief 高さの固定寸法が設定されているか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    hasFixedSizeY() : boolean {
        return this.fixedSize != undefined && !isNaN(this.fixedSize.y);
    }

    /**
     * @brief 対象の配置位置を取得する。
     */
    getPosition() : Vec2 {
        throw new MyError();
    }

    /**
     * @brief 指定された位置を対象の座標へ設定する。
     * @param position 位置を表す二次元座標。
     */
    setPosition(position : Vec2) : void {
        throw new MyError();
    }

    /**
     * @brief 保持する属性をDOMのスタイルへ反映する。
     * @return 取得・生成したDOM部品と配置の共通部分。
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
     * @brief 部品に対応するDOM要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    abstract html() : HTMLElement;

    /**
     * @brief 枠と余白を合わせた配置上の寸法を求める。
     * @return 取得・生成した数値。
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
     * @brief 子部品と属性から必要な最小寸法を設定する。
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
     * @brief 部品が必要とする最小寸法を取得する。
     * @return 取得・生成した二次元ベクトル。
     */
    getMinSize() : Vec2 {
        if(this.minSize.isNaN()){
            this.setMinSize();
        }

        return this.minSize;
    }

    /**
     * @brief 部品の左上位置を指定する。
     * @param x X成分または演算の入力値。
     * @param y Y成分または演算の入力値。
     */
    setXY(x : number, y : number){
        const html = this.html();

        if(this.position != "static"){
            html.style.left = `${x}px`;
            html.style.top  = `${y}px`;
        }
    }

    /**
     * @brief 部品の表示寸法を更新する。
     * @param size 幅と高さを表す二次元の寸法。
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
     * @brief 部品の選択状態と表示を更新するための拡張点を提供する。既定では何もしない。
     * @param selected 選択済みにする指定。
     */
    selectUI(selected : boolean){
    }

    /**
     * @brief 指定領域内で部品の位置と寸法を決める。
     * @param pos 判定または変換する位置。
     * @param size 幅と高さを表す二次元の寸法。
     * @param nest 診断表示の階層の深さ。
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
 * @brief 文字を表示する部品の共通部分を表す。
 */
export abstract class AbstractText extends UI {
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text : string;

    /**
     * @brief 文字を表示する部品の共通部分を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示・解析・読み上げに使う文字列。
         */
        text : string }){
        super(data);
        this.text = data.text;
    }

    /**
     * @brief 部品へ文字列を設定する。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    setText(text : string){
        this.text = text;
    }

    /**
     * @brief 文字表示に必要な寸法を測定する。
     * @return 取得・生成した二次元ベクトル。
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
 * @brief 短い文字ラベルを表す。
 */
export class Label extends AbstractText {
    /**
     * @brief 文字を配置するspan要素。
     */
    span : HTMLSpanElement;

    /**
     * @brief 短い文字ラベルを初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示・解析・読み上げに使う文字列。
         */
        text : string }){
        super(data);

        this.span = document.createElement("span");
        this.span.innerText = this.text;
        // this.span.style.justifyContent = "center";
        // this.span.style.textAlign = "center";
    }

    /**
     * @brief 部品に対応するDOM要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    html() : HTMLElement {
        return this.span;
    }
}

/**
 * @brief divによる文字表示を表す。
 */
export abstract class TextDiv extends AbstractText {
    /**
     * @brief 部品の外枠となるdiv要素。
     */
    div : HTMLDivElement;

    /**
     * @brief divによる文字表示を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示・解析・読み上げに使う文字列。
         */
        text : string }){
        super(data);
        this.div = document.createElement("div");
        // this.div.style.borderStyle = "ridge";
        // this.div.style.borderWidth = "3px";
        // this.div.style.borderColor = "transparent";
    }

    /**
     * @brief 部品に対応するDOM要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    html() : HTMLElement {
        return this.div;
    }

    /**
     * @brief この要素に対応する表示を見える状態にする。
     */
    show(){
        this.div.style.display = "";
    }

    /**
     * @brief この要素に対応する表示を隠す。
     */
    hide(){
        this.div.style.display = "none";
    }

    /**
     * @brief 表示部品の枠色を変更する。
     * @param color 設定または描画する色。
     */
    setBorderColor(color : string){
        this.div.style.borderColor = color;
    }
}

/**
 * @brief 枠付きの文字表示を表す。
 */
export class TextBox extends TextDiv {
    /**
     * @brief 枠付きの文字表示を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示・解析・読み上げに使う文字列。
         */
        text : string }){
        super(data);
        this.div.innerHTML = data.text;
    }

    /**
     * @brief 部品へ文字列を設定する。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    setText(text : string){
        super.setText(text);
        this.div.innerHTML = text;
    }

    /**
     * @brief 文字入力を空にする。
     */
    clearText(){
        this.setText("");
    }
}

/**
 * @brief TeXを描画する文字部品を表す。
 */
export class LaTeXBox extends TextDiv {
    /**
     * @brief クリック時に呼ぶ処理。
     */
    click? : MouseEventCallback;

    /**
     * @brief TeXを描画する文字部品を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示・解析・読み上げに使う文字列。
         */
        text : string,
        /**
         * @brief クリック時に呼ぶ処理。
         */
        click? : MouseEventCallback }){
        super(data);
        this.div.innerHTML = data.text;
        this.click = data.click;

        this.div.addEventListener("click",
            /**
             * @brief clickイベントを受け取り、対応する状態・表示を更新する。
             * @param ev ブラウザーから届いたイベント。
             */
            async (ev:MouseEvent)=>{
            if(this.click != undefined){
                await this.click(ev);
            }
        });
    }

    /**
     * @brief 保持する属性をDOMのスタイルへ反映する。
     * @return 取得・生成したDOM部品と配置の共通部分。
     */
    setStyle() : UI {
        super.setStyle();

        renderKatexSub(this.div, this.text);

        return this;
    }

    /**
     * @brief 部品へ文字列を設定する。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    setText(text : string){
        super.setText(text);
        renderKatexSub(this.div, this.text);
    }
}

/**
 * @brief 入力要素の共通部分を表す。
 */
abstract class AbstractInput extends UI {
    /**
     * @brief 値を編集するinput要素。
     */
    input : HTMLInputElement;
    /**
     * @brief 値の変更時に呼ぶ処理。
     */
    change? :
        /**
         * @brief 呼出側から渡す処理の入出力を定める。
         * @param ev ブラウザーから届いたイベント。
         */
        (ev : Event)=>Promise<void>;

    /**
     * @brief 入力要素の共通部分を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 値の変更時に呼ぶ処理。
         */
        change? : EventCallback }){
        super(data);
        this.change = data.change;

        this.input = document.createElement("input");
        this.input.style.color = fgColor;

        if(this instanceof InputText){

            this.input.addEventListener("input",
                /**
                 * @brief inputイベントを受け取り、対応する状態・表示を更新する。
                 * @param ev ブラウザーから届いたイベント。
                 */
                async (ev : Event)=>{
                msg("input event");
                if(this.change != undefined){
                    await this.change(ev);
                }
            });
        }
        else{

            this.input.addEventListener("change",
                /**
                 * @brief changeイベントを受け取り、対応する状態・表示を更新する。
                 * @param ev ブラウザーから届いたイベント。
                 */
                async (ev : Event)=>{
                msg("change event");
                if(this.change != undefined){
                    await this.change(ev);
                }
            });
        }
    }

    /**
     * @brief 部品に対応するDOM要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    html() : HTMLElement {
        return this.input;
    }
}

/**
 * @brief 一行の文字入力を表す。
 */
export class InputText extends AbstractInput {
    
    /**
     * @brief 一行の文字入力を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示・解析・読み上げに使う文字列。
         */
        text : string,
        /**
         * @brief 値の変更時に呼ぶ処理。
         */
        change? : EventCallback }){
        super(data);
        this.input.type = "text";
        this.input.value = data.text;
    }
}


/**
 * @brief 色の入力を表す。
 */
export class InputColor extends AbstractInput {
    /**
     * @brief 色の入力を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示・解析・読み上げに使う文字列。
         */
        text : string,
        /**
         * @brief 値の変更時に呼ぶ処理。
         */
        change? : EventCallback }){
        super(data);
        this.input.type = "color";
    }
}

/**
 * @brief 数値と範囲の入力を表す。
 */
class InputNumberRange extends AbstractInput {
    /**
     * @brief 数値と範囲の入力を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 保持または設定する値。
         */
        value? : number,
        /**
         * @brief 数値入力の刻み幅。
         */
        step? : number,
        /**
         * @brief 値または表示範囲の下限。
         */
        min? : number,
        /**
         * @brief 値または表示範囲の上限。
         */
        max? : number,
        /**
         * @brief 値の変更時に呼ぶ処理。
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
     * @brief 入力部品または編集対象の属性値を更新する。
     * @param value 設定または比較する値。
     */
    setValue(value : number){
        this.input.value = `${value}`;
    }

    /**
     * @brief 入力部品の現在値を取得する。
     * @return 取得・生成した数値。
     */
    getValue() : number {
        return parseFloat(this.input.value);
    }

    /**
     * @brief 数値入力の上限を変更する。
     * @param max_value 値の上限。
     */
    setMax(max_value : number){
        this.input.max = `${max_value}`;        
    }
}

/**
 * @brief 数値入力部品の型を表す。
 */
export class InputNumber extends InputNumberRange {
}

/**
 * @brief チェック入力を表す。
 */
export class CheckBox extends AbstractInput {
    /**
     * @brief 文字を配置するspan要素。
     */
    span  : HTMLSpanElement;

    /**
     * @brief チェック入力を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示・解析・読み上げに使う文字列。
         */
        text : string,
        /**
         * @brief 値の変更時に呼ぶ処理。
         */
        change? : EventCallback }){
        super(data);

        this.input.type = "checkbox";
        this.input.id = `layout.ts-checkbox-${this.idx}`;
    
        const label = document.createElement("label");
        label.htmlFor = this.input.id;
        label.textContent = data.text;    
        label.style.color = fgColor;

        this.span = document.createElement("span");
        this.span.append(this.input);
        this.span.append(label);
    }

    /**
     * @brief 部品に対応するDOM要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    html() : HTMLElement {
        return this.span;
    }

    /**
     * @brief チェックが入っているか取得する。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    checked() : boolean {
        return this.input.checked;
    }
}

/**
 * @brief 複数行の文字入力を表す。
 */
export class TextArea extends UI {
    /**
     * @brief 複数行の文章を入力する要素。
     */
    textArea : HTMLTextAreaElement;
    /**
     * @brief 値の変更時に呼ぶ処理。
     */
    change? : EventCallback;

    /**
     * @brief 複数行の文字入力を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 保持または設定する値。
         */
        value? : string,
        /**
         * @brief テキスト入力の列数。
         */
        cols? : number,
        /**
         * @brief 行の高さ指定、またはテキスト入力の行数。
         */
        rows? : number,
        /**
         * @brief 未入力時に表示する案内。
         */
        placeholder? : string,
        /**
         * @brief 値の変更時に呼ぶ処理。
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
             * @brief inputイベントを受け取り、対応する状態・表示を更新する。
             * @param ev ブラウザーから届いたイベント。
             */
            async (ev : Event)=>{
            if(this.change != undefined){
                await this.change(ev);
            }
        });
    }

    /**
     * @brief 部品に対応するDOM要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    html() : HTMLElement {
        return this.textArea;
    }

    /**
     * @brief 入力部品の現在値を取得する。
     * @return 取得・生成した文字列。
     */
    getValue() : string {
        return this.textArea.value;
    }

    /**
     * @brief 入力部品または編集対象の属性値を更新する。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    setValue(text : string){
        this.textArea.value = text;
    }
}

/**
 * @brief 画像表示部品を表す。
 */
export class Img extends UI {
    /**
     * @brief 画像の参照URL。
     */
    imgUrl : string;
    /**
     * @brief 表示する画像要素。
     */
    img : HTMLImageElement;
    /**
     * @brief クリック時に呼ぶ処理。
     */
    click? : MouseEventCallback;

    /**
     * @brief 画像表示部品を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 画像の参照URL。
         */
        imgUrl : string,
        /**
         * @brief 画像などの参照ファイル。
         */
        file? : File,
        /**
         * @brief クリック時に呼ぶ処理。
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
                 * @brief clickイベントを受け取り、対応する状態・表示を更新する。
                 * @param ev ブラウザーから届いたイベント。
                 */
                async (ev:MouseEvent)=>{
                if(this.click != undefined){
                    await this.click(ev);
                }
            });
        }
    }

    /**
     * @brief 部品に対応するDOM要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    html() : HTMLElement {
        return this.img;
    }

    /**
     * @brief 画像の参照先URLを変更する。
     * @param url 取得元または接続先のURL。
     */
    setImgUrl(url : string){
        this.img.src = url;
        msg(`img url 2:${this.img.src}`);
        this.imgUrl  = url;
    }
}

/**
 * @brief 画像・文字ボタンの共通部分を表す。
 */
abstract class AbstractButton extends UI {
    /**
     * @brief 画像と周辺の余白。
     */
    static imgMargin = 2;

    /**
     * @brief 保持または設定する値。
     */
    value?  : string;
    /**
     * @brief 操作を受け付けるbutton要素。
     */
    button : HTMLButtonElement;
    /**
     * @brief 表示する画像要素。
     */
    img? : HTMLImageElement;

    /**
     * @brief 画像・文字ボタンの共通部分を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 対象を識別するID。
         */
        id? : string,
        /**
         * @brief 保持または設定する値。
         */
        value? : string,
        /**
         * @brief 表示・解析・読み上げに使う文字列。
         */
        text? : string,
        /**
         * @brief リンク先または取得元のURL。
         */
        url? : string }){
        super(data);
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
    }

    /**
     * @brief 画像の参照先URLを変更する。
     * @param url 取得元または接続先のURL。
     */
    setImgUrl(url : string){
        this.img!.src = url;
    }
}

/**
 * @brief クリックボタンを表す。
 */
export class Button extends AbstractButton {
    /**
     * @brief クリック時に呼ぶ処理。
     */
    click? : MouseEventCallback;

    /**
     * @brief クリックボタンを初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 保持または設定する値。
         */
        value? : string,
        /**
         * @brief 表示・解析・読み上げに使う文字列。
         */
        text? : string,
        /**
         * @brief リンク先または取得元のURL。
         */
        url? : string,
        /**
         * @brief クリック時に呼ぶ処理。
         */
        click? : MouseEventCallback }){
        super(data);
        this.click = data.click;

        this.button.addEventListener("click",
            /**
             * @brief clickイベントを受け取り、対応する状態・表示を更新する。
             * @param ev ブラウザーから届いたイベント。
             */
            async (ev:MouseEvent)=>{
            if(this.click != undefined){
                await this.click(ev);
            }
        });
    }

    /**
     * @brief 部品に対応するDOM要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    html() : HTMLElement {
        return this.button;
    }
}

/**
 * @brief リンク部品を表す。
 */
export class Anchor extends UI {
    /**
     * @brief リンクを表すa要素。
     */
    anchor : HTMLAnchorElement;

    /**
     * @brief リンク部品を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 表示・解析・読み上げに使う文字列。
         */
        text? : string,
        /**
         * @brief リンク先または取得元のURL。
         */
        url? : string }){
        super(data);

        this.anchor = document.createElement("a");
    }

    /**
     * @brief 部品に対応するDOM要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    html() : HTMLElement {
        return this.anchor;
    }
}

/**
 * @brief 選択状態を持つボタンを表す。
 */
export class RadioButton extends AbstractButton {
    /**
     * @brief 選択状態を持つボタンを初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 対象を識別するID。
         */
        id? : string,
        /**
         * @brief 保持または設定する値。
         */
        value : string,
        /**
         * @brief 見出しまたは補足表示の文字列。
         */
        title? : string,
        /**
         * @brief 表示・解析・読み上げに使う文字列。
         */
        text? : string,
        /**
         * @brief リンク先または取得元のURL。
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
     * @brief 部品に対応するDOM要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    html() : HTMLElement {
        return this.button;
    }

    /**
     * @brief 部品の選択状態と表示を更新する。
     * @param selected 選択済みにする指定。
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
                    this.parent.onChange(this);
                }
            }
        }
        else{

            html.style.borderStyle = "outset";
        }
    }
}

/**
 * @brief 子部品をまとめる領域を表す。
 */
export class Block extends UI {
    /**
     * @brief 部品の外枠となるdiv要素。
     */
    div : HTMLDivElement;
    /**
     * @brief 所属する子要素の配列。
     */
    children : UI[];
    /**
     * @brief 現在選択中の子部品。
     */
    selectedUI? : UI;

    /**
     * @brief 選択変更を通知する処理。
     */
    onChange? :
        /**
         * @brief 呼出側から渡す処理の入出力を定める。
         * @param ui 対象のUI部品。
         */
        (ui:UI)=>void;

    /**
     * @brief 子部品をまとめる領域を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 所属する子要素の配列。
         */
        children : UI[] }){
        super(data);
        this.div = document.createElement("div");

        this.children = [];
        data.children.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => this.addChild(x));

        if(this.children.length != 0 && this.children[0] instanceof RadioButton){
            this.children[0].selectUI(true);
        }

        this.children.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => this.div.append(x.html()));
    }

    /**
     * @brief 部品に対応するDOM要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    html() : HTMLElement {
        return this.div;
    }

    /**
     * @brief 子部品を末尾へ追加してDOMへ接続する。
     * @param child 追加または削除する子部品。
     */
    addChild(child : UI){
        child.parent = this;
        this.children.push(child);

        this.div.append(child.html());

        if(child instanceof RadioButton){

            child.button.addEventListener("click",
                /**
                 * @brief clickイベントを受け取り、対応する状態・表示を更新する。
                 * @param ev ブラウザーから届いたイベント。
                 */
                (ev:MouseEvent)=>{
                child.selectUI(true);                
            });
        }
    }

    /**
     * @brief 末尾の子部品を取り外す。
     * @return 取得・生成したDOM部品と配置の共通部分。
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
     * @brief 指定した子部品を取り外す。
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
     * @brief 領域内の子部品を再帰的に列挙する。
     * @return 取得・生成したDOM部品と配置の共通部分の配列。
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
     * @brief 領域内の部品に対応するDOM要素を列挙する。
     * @return 取得・生成したDOM要素の配列。
     */
    getAllHtml() : HTMLElement[] {
        const uis = this.getAllUI();
        return uis.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成したDOM要素。
             */
            x => x.html());
    }

    /**
     * @brief 領域内で指定IDのDOM要素を検索する。
     * @param id 対象の識別子。
     * @return 取得・生成したDOM要素。
     */
    getElementById(id : string) : HTMLElement | undefined {
        return this.getAllHtml().find(
            /**
             * @brief 検索対象の要素が条件を満たすか調べる。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.id == id);
    }

    /**
     * @brief 指定IDに対応するDOM要素を取得する。
     * @param id 対象の識別子。
     * @return 取得・生成したDOM部品と配置の共通部分。
     */
    $(id : string){
        return this.getUIById(id);
    }

    /**
     * @brief 領域内で指定IDの部品を検索する。
     * @param id 対象の識別子。
     * @return 取得・生成したDOM部品と配置の共通部分。
     */
    getUIById(id : string) : UI | undefined {
        const uis = this.getAllUI();
        return uis.find(
            /**
             * @brief 検索対象の要素が条件を満たすか調べる。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.id == id);
    }

    /**
     * @brief 保持する要素または入力途中の状態を空にする。
     */
    clear(){
        this.children = [];
        this.div.innerHTML = "";
    }
}

/**
 * @brief 自動寸法の指定を比率指定へ変換する。
 * @param s 入力文字列または演算のスカラー値。
 * @return 取得・生成した文字列。
 */
function autoToAst(s : string | undefined) : string | undefined {
    return s == undefined ? s : s.replaceAll("auto", "*");
}

/**
 * @brief 行列に子部品を配置する領域を表す。
 */
export class Grid extends Block implements IGrid {
    /**
     * @brief 列の幅指定。px・%・*の表記を使う。
     */
    columns! : string[];
    /**
     * @brief 行の高さ指定、またはテキスト入力の行数。
     */
    rows! : string[];

    /**
     * @brief 列ごとに必要な最小幅。
     */
    minWidths : number[] = [];
    /**
     * @brief 行ごとの高さ。
     */
    heights! : number[];

    /**
     * @brief 列数。
     */
    numCols : number = NaN;
    /**
     * @brief 行数。
     */
    numRows : number = NaN;
    /**
     * @brief 計算後の列幅。単位はpx。
     */
    columnsPix : number[] = [];
    /**
     * @brief 計算後の行高。単位はpx。
     */
    rowsPix    : number[] = [];

    /**
     * @brief 行列に子部品を配置する領域を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 列の幅指定。px・%・*の表記を使う。
         */
        columns?: string,
        /**
         * @brief 行の高さ指定、またはテキスト入力の行数。
         */
        rows? : string,
        /**
         * @brief 所属する子要素の配列。
         */
        children : UI[] }){
        super(data);
        data.columns = autoToAst(data.columns);
        data.rows    = autoToAst(data.rows);
        initGrid(this, data.columns, data.rows);
    }

    /**
     * @brief 絶対配置の対象となる子部品を列挙する。
     * @return 取得・生成したUIの寸法・配置の共通部分の配列。
     */
    absChildren() : AbstractUI[] {
        return this.children;
    }

    /**
     * @brief 子部品と属性から必要な最小寸法を設定する。
     */
    setMinSize() : void {        
        setMinSizeGrid(this);
    }

    /**
     * @brief 部品が必要とする最小寸法を取得する。
     * @return 取得・生成した二次元ベクトル。
     */
    getMinSize() : Vec2 {
        this.setMinSize();
        return this.minSize;
    }

    /**
     * @brief 指定領域内で部品の位置と寸法を決める。
     * @param pos 判定または変換する位置。
     * @param size 幅と高さを表す二次元の寸法。
     * @param nest 診断表示の階層の深さ。
     */
    layout(pos : Vec2, size : Vec2, nest : number){
        super.layout(pos, size, nest);
        layoutGrid(this, pos, size)
    }

    /**
     * @brief ルートから部品の配置を計算し直す。
     */
    updateRootLayout(){
        this.getAllUI().forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した二次元ベクトル。
             */
            x => x.minSize = Vec2.fromXY(NaN, NaN));
        const size = this.getMinSize();

        let x : number;
        let y : number;

        if(this.columns != undefined && this.columns.some(
            /**
             * @brief 条件を満たす要素があるか調べるための判定を行う。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
             * @brief 条件を満たす要素があるか調べるための判定を行う。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
 * @brief 子部品をFlexで配置する領域を表す。
 */
export class Flex extends Grid {
    /**
     * @brief レイアウト開始時の幅。
     */
    static initialWidth = "300px";
    /**
     * @brief 内容領域の内側の余白。
     */
    static padding = 2;

    /**
     * @brief 子部品をFlexで配置する領域を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief Flexの並び方向。
         */
        direction?: string,
        /**
         * @brief 列の幅指定。px・%・*の表記を使う。
         */
        columns?: string,
        /**
         * @brief 行の高さ指定、またはテキスト入力の行数。
         */
        rows? : string,
        /**
         * @brief 所属する子要素の配列。
         */
        children : UI[] }){
        if((data.direction ?? "row") == "row"){
            data.columns = Array(data.children.length).fill("*").join(" ");
        }
        else{
            data.rows    = Array(data.children.length).fill("*").join(" ");
        }
        super(data);

        this.div.style.width = Flex.initialWidth;
        this.children.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => this.div.append(x.html()));
    }
}

/**
 * @brief 選択ボタンの一覧を表す。
 */
export class SelectionList extends Grid {
    /**
     * @brief 選択中の項目の添字。
     */
    selectedIndex : number = NaN;
    /**
     * @brief 項目選択の変更を通知する処理。
     */
    selectionChanged? :
        /**
         * @brief 呼出側から渡す処理の入出力を定める。
         * @param index 対象の添字。
         */
        (index:number)=>void;

    /**
     * @brief 選択ボタンの一覧を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief 部品を並べる縦横方向。
         */
        orientation? : Orientation,
        /**
         * @brief 所属する子要素の配列。
         */
        children : RadioButton[],
        /**
         * @brief 選択中の項目の添字。
         */
        selectedIndex? : number,
        /**
         * @brief 項目選択の変更を通知する処理。
         */
        selectionChanged? :
        /**
         * @brief 呼出側から渡す処理の入出力を定める。
         * @param index 対象の添字。
         */
        (index:number)=>void }){
        if(data.orientation == Orientation.vertical){
            (data as any).rows    = data.children.map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param _ この処理では使用しない引数。
                 * @return 取得・生成した文字列。
                 */
                _ => "auto").join(" ");
        }
        else{
            (data as any).columns = data.children.map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param _ この処理では使用しない引数。
                 * @return 取得・生成した文字列。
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
                 * @brief clickイベントを受け取り、対応する状態・表示を更新する。
                 * @param ev ブラウザーから届いたイベント。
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
     * @brief 保持する属性をDOMのスタイルへ反映する。
     * @return 取得・生成したDOM部品と配置の共通部分。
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
 * @brief モーダル表示する領域を表す。
 */
export class Dialog extends UI {
    /**
     * @brief 部品の外枠となるdiv要素。
     */
    div : HTMLDivElement;
    /**
     * @brief ダイアログ内に配置する部品。
     */
    content : UI;
    /**
     * @brief ダイアログを接続するDOM領域。
     */
    private readonly host?: HTMLElement;

    /**
     * @brief モーダル表示する領域を初期化する。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(data : Attr & {
        /**
         * @brief ダイアログ内に配置する部品。
         */
        content : UI,
        /**
         * @brief ダイアログを接続するDOM領域。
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
     * @brief 部品に対応するDOM要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    html() : HTMLElement {
        return this.div;
    }

    /**
     * @brief 部品の左上位置を指定する。
     * @param x X成分または演算の入力値。
     * @param y Y成分または演算の入力値。
     */
    setXY(x : number, y : number){
        this.div.style.marginLeft = `${x}px`;
        this.div.style.marginTop  = `${y}px`;
    }

    /**
     * @brief ページ座標を基準としてダイアログの位置を設定する。
     * @param pageX ページ上のX座標。単位はpx。
     * @param pageY ページ上のY座標。単位はpx。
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
     * @brief ダイアログが開いているか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    open() : boolean {
        return this.div.parentElement == (this.host ?? modalDlg);
    }

    /**
     * @brief ダイアログを閉じる。
     */
    close(){
        const host = this.host ?? modalDlg;
        this.div.remove();
        if (host.childElementCount === 0) host.style.display = "none";
    }

    /**
     * @brief ダイアログをモーダル表示する。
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
 * @brief ルートレイアウトとイベントの管理を表す。
 */
export class Layout {
    /**
     * @brief 配置や処理の起点となる要素。
     */
    static root : Grid;
    /**
     * @brief 解除対象として保持するイベント接続。
     */
    private static listeners?: AbortController;

    /**
     * @brief ルート領域を接続し、サイズ変更時の再配置を登録する。
     * @param root 操作する数式木の根。
     * @param parentElement 要素の接続先となるDOM。
     */
    static initLayout(root : Grid, parentElement : HTMLElement = document.body){
        Layout.listeners?.abort();
        Layout.listeners = new AbortController();
        Layout.root = root;

        parentElement.append(root.div);
        Layout.root.updateRootLayout();
    
        window.addEventListener("resize",
            /**
             * @brief resizeイベントを受け取り、対応する状態・表示を更新する。
             * @param ev ブラウザーから届いたイベント。
             */
            (ev : UIEvent)=>{
            Layout.root.updateRootLayout();
        }, { signal: Layout.listeners.signal });

        modalDlg = $div("modal_dlg");
    }

    /**
     * @brief 所有するイベント・表示更新・資源を終了する。
     */
    static dispose(): void {
        Layout.listeners?.abort();
        Layout.root?.div.remove();
    }
}

/**
 * @brief Blobをリンクに対応付け、指定名でダウンロードさせる。
 * @param anchor クリックするリンク要素。
 * @param name 対象の名前。
 * @param blob 保存するデータ本体。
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
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成した短い文字ラベル。
 */
export function $label(data : Attr & {
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text : string }) : Label {
    return new Label(data).setStyle() as Label;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成した一行の文字入力。
 */
export function $input_text(data : Attr & {
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text : string,
    /**
     * @brief 値の変更時に呼ぶ処理。
     */
    change? : EventCallback }) : InputText {
    return new InputText(data).setStyle() as InputText;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成した色の入力。
 */
export function $input_color(data : Attr & {
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text : string,
    /**
     * @brief 値の変更時に呼ぶ処理。
     */
    change? : EventCallback }) : InputColor {
    return new InputColor(data).setStyle() as InputColor;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成した数値入力部品の型。
 */
export function $input_number(data : Attr & {
    /**
     * @brief 保持または設定する値。
     */
    value? : number,
    /**
     * @brief 数値入力の刻み幅。
     */
    step? : number,
    /**
     * @brief 値または表示範囲の下限。
     */
    min? : number,
    /**
     * @brief 値または表示範囲の上限。
     */
    max? : number,
    /**
     * @brief 値の変更時に呼ぶ処理。
     */
    change? : EventCallback }) : InputNumber {
    return new InputNumber(data).setStyle() as InputNumber;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成したチェック入力。
 */
export function $checkbox(data : Attr & {
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text : string,
    /**
     * @brief 値の変更時に呼ぶ処理。
     */
    change? : EventCallback }) : CheckBox {
    return new CheckBox(data).setStyle() as CheckBox;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成した複数行の文字入力。
 */
export function $textarea(data : Attr & {
    /**
     * @brief 保持または設定する値。
     */
    value? : string,
    /**
     * @brief テキスト入力の列数。
     */
    cols? : number,
    /**
     * @brief 行の高さ指定、またはテキスト入力の行数。
     */
    rows? : number,
    /**
     * @brief 未入力時に表示する案内。
     */
    placeholder? : string,
    /**
     * @brief 値の変更時に呼ぶ処理。
     */
    change? : EventCallback }) : TextArea {
    return new TextArea(data).setStyle() as TextArea;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成した画像表示部品。
 */
export function $img(data : Attr & {
    /**
     * @brief 画像の参照URL。
     */
    imgUrl : string,
    /**
     * @brief 画像などの参照ファイル。
     */
    file? : File,
    /**
     * @brief クリック時に呼ぶ処理。
     */
    click? : MouseEventCallback }) : Img {
    return new Img(data).setStyle() as Img;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成したクリックボタン。
 */
export function $button(data : Attr & {
    /**
     * @brief 保持または設定する値。
     */
    value? : string,
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text? : string,
    /**
     * @brief リンク先または取得元のURL。
     */
    url? : string,
    /**
     * @brief クリック時に呼ぶ処理。
     */
    click? : MouseEventCallback }) : Button {
    return new Button(data).setStyle() as Button;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成したリンク部品。
 */
export function $anchor(data : Attr & {
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text? : string,
    /**
     * @brief リンク先または取得元のURL。
     */
    url? : string }) : Anchor {
    return new Anchor(data).setStyle() as Anchor;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成した選択状態を持つボタン。
 */
export function $radio(data : Attr & {
    /**
     * @brief 対象を識別するID。
     */
    id? : string,
    /**
     * @brief 保持または設定する値。
     */
    value : string,
    /**
     * @brief 見出しまたは補足表示の文字列。
     */
    title? : string,
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text? : string,
    /**
     * @brief リンク先または取得元のURL。
     */
    url? : string }) : RadioButton {
    return new RadioButton(data).setStyle() as RadioButton;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成した枠付きの文字表示。
 */
export function $textbox(data : Attr & {
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text : string }) : TextBox {
    return new TextBox(data).setStyle() as TextBox;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成したTeXを描画する文字部品。
 */
export function $latex(data : Attr & {
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text : string,
    /**
     * @brief クリック時に呼ぶ処理。
     */
    click? : MouseEventCallback }) : LaTeXBox {
    return new LaTeXBox(data).setStyle() as LaTeXBox;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成した子部品をまとめる領域。
 */
export function $block(data : Attr & {
    /**
     * @brief 所属する子要素の配列。
     */
    children : UI[] }) : Block {
    return new Block(data).setStyle() as Block;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成した行列に子部品を配置する領域。
 */
export function $grid(data : Attr & {
    /**
     * @brief 列の幅指定。px・%・*の表記を使う。
     */
    columns?: string,
    /**
     * @brief 行の高さ指定、またはテキスト入力の行数。
     */
    rows? : string,
    /**
     * @brief 所属する子要素の配列。
     */
    children : UI[] }) : Grid {
    return new Grid(data).setStyle() as Grid;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成した選択ボタンの一覧。
 */
export function $selection(data : Attr & {
    /**
     * @brief 部品を並べる縦横方向。
     */
    orientation? : Orientation,
    /**
     * @brief 所属する子要素の配列。
     */
    children : RadioButton[],
    /**
     * @brief 選択中の項目の添字。
     */
    selectedIndex? : number,
    /**
     * @brief 項目選択の変更を通知する処理。
     */
    selectionChanged? :
    /**
     * @brief 呼出側から渡す処理の入出力を定める。
     * @param index 対象の添字。
     */
    (index:number)=>void }) : SelectionList {
    return new SelectionList(data).setStyle() as SelectionList;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成した子部品をFlexで配置する領域。
 */
export function $flex(data : Attr & {
    /**
     * @brief Flexの並び方向。
     */
    direction?: string,
    /**
     * @brief 所属する子要素の配列。
     */
    children : UI[] }) : Flex {
    return new Flex(data).setStyle() as Flex;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param data 渡す初期値または処理対象の値。
 * @return 取得・生成したモーダル表示する領域。
 */
export function $dialog(data : Attr & {
    /**
     * @brief ダイアログ内に配置する部品。
     */
    content : UI,
    /**
     * @brief ダイアログを接続するDOM領域。
     */
    host?: HTMLElement,
    /**
     * @brief 確定ボタンが押された際の処理。
     */
    okClick? : MouseEventCallback }) : Dialog {
    return new Dialog(data).setStyle() as Dialog;
}
