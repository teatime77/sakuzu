/**
 * @file plane/ts/property.ts
 * @brief 作図要素の属性を編集する部品と、再生中の属性入力を表示する。
 */
import type { Env } from "./env";
import { appMode, AppMode, assert, msg, MyError, range, TT, unique, Vec2 } from "@i18n";
import type { CheckBox, Grid, InputColor, InputNumber, InputText, RadioButton, SelectionList, TextArea, UI } from "@layout";
import { $checkbox, $dialog, $grid, $input_color, $input_number, $input_text, $label, $latex, $radio, $selection, $textarea, bgColor, fgColor, Layout } from "@layout";
import { App, Term } from "@parser";
import { reasonMsg } from "./deduction/reasons";
import type { Angle } from "./dimension_symbol";
import { isAngle } from "./dimension_symbol";
import { Angle__numMarks } from "./display_settings";
import { Motion } from "./geometry";
import type { MathEntity, Widget } from "./json";
import { isMathEntity, isTextBlock, isWidget, TextBlock } from "./json";
import { isPropertySetting, PropertySetting } from "./operation";
import { urlBase } from "./plane_environment";
import { movePointerAndHighlight, movePointerToElement, typeIntoInput } from "./playback_context";
import { setProperty } from "./property_context";
import { waitForClick } from "./selection_dialog";
import type { AbstractLine, Shape } from "./shape";
import { makeShapeButton } from "./shape_history";
import { isMotionBuilder } from "./tool";
/**
 * @brief 複数要素に共通する属性編集を表す。
 */
export abstract class Property {
    /**
     * @brief 対象が所属する作図環境を取得する。
     * @return 取得・生成した一つの作図の状態と資源。
     */
    get env(): Env { return this.widgets[0].env; }

    /**
     * @brief 同じ属性をまとめて編集する対象。
     */
    widgets : Widget[];
    /**
     * @brief 対象の名前。
     */
    name   : string;

    /**
     * @brief 複数要素に共通する属性編集を初期化する。
     * @param widgets 属性をまとめて変更する対象。
     * @param name 対象の名前。
     */
    constructor(widgets : Widget[], name : string){
        this.widgets = widgets;
        this.name   = name;
    }

    /**
     * @brief 入力部品または編集対象の属性値を更新する。
     * @param newValue 変更後の値。
     */
    setValue(newValue : any){
        msg(`set value:${this.name} ${newValue}`);

        for(const widget of this.widgets){

            const obj = widget as any;
            const oldValue = obj[this.name];
            setProperty(widget, this.name, newValue);

            if(isMotionBuilder(this.env.tool.Builder__tool) && !(widget instanceof Motion)){
                this.env.tool.Builder__tool.animation.addPropertyChange(widget, this.name, oldValue, newValue);
            }
        }

        this.env.view!.dirty = true;
    }

    /**
     * @brief 属性編集に使用する部品を取得する。
     * @return 取得・生成したDOM部品と配置の共通部分。
     */
    abstract ui() : UI;
}

/**
 * @brief 文章属性の入力を表す。
 */
export class TextAreaProperty extends Property {
    /**
     * @brief 複数行の文章を入力する要素。
     */
    textArea : TextArea;

    /**
     * @brief 文章属性の入力を初期化する。
     * @param widgets 属性をまとめて変更する対象。
     * @param name 対象の名前。
     * @param value 設定または比較する値。
     */
    constructor(widgets : Widget[], name : string, value : string){
        super(widgets, name);
        this.textArea = $textarea({
            id   : this.env.domId("text-block-text-area"),
            cols : 20,
            rows : name == "mathText" ? 6 : 10,
            value : value,
            /**
             * @brief 入力値の変更を表示設定または対象の属性へ反映する。
             * @param ev ブラウザーから届いたイベント。
             */
            change : async (ev : Event)=>{
                this.setValue(this.textArea.getValue());
                for(const widget of this.widgets){

                    if(widget instanceof TextBlock && !widget.isTex){

                        widget.div.innerText = this.textArea.getValue();
                    }
                }
            }
        });
    }

    /**
     * @brief 属性編集に使用する部品を取得する。
     * @return 取得・生成したDOM部品と配置の共通部分。
     */
    ui() : UI {
        return this.textArea;
    }
}

/**
 * @brief 入力要素による属性編集を表す。
 */
export abstract class InputProperty extends Property {
    /**
     * @brief 属性編集に使用するinput要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    abstract getInput()  : HTMLInputElement;

    /**
     * @brief 入力要素による属性編集を初期化する。
     * @param widgets 属性をまとめて変更する対象。
     * @param name 対象の名前。
     * @param input_type 生成するinputの種類。
     */
    constructor(widgets : Widget[], name : string, input_type : string){
        super(widgets, name);
    }

    /**
     * @brief 入力された値を対象属性と操作記録へ反映する。
     * @param widget_id 変更対象の要素ID。
     * @param name 対象の名前。
     * @param new_value 設定する属性値。
     */
    valueChanged(widget_id : string, name : string, new_value : string | number) : void {
        this.setValue(new_value);

        const operation = this.env.view!.operations.find(
            /**
             * @brief 検索対象の要素が条件を満たすか調べる。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof PropertySetting && x.id == widget_id && x.name == name) as PropertySetting;
        if(operation != undefined){
            operation.value = new_value;
        }
        else{
            this.env.view!.addOperation( new PropertySetting(this.env, widget_id, name, new_value) );
        }
    }
}

/**
 * @brief 文字列属性の入力を表す。
 */
export class StringProperty extends InputProperty {
    /**
     * @brief 値を編集するinput要素。
     */
    input : InputText;
    /**
     * @brief 保持または設定する値。
     */
    value : string = "";

    /**
     * @brief 文字列属性の入力を初期化する。
     * @param widgets 属性をまとめて変更する対象。
     * @param name 対象の名前。
     * @param value 設定または比較する値。
     */
    constructor(widgets : Widget[], name : string, value : string){
        super(widgets, name, "text");
        this.value = value;
        this.input = $input_text({
            text : value,
            /**
             * @brief 入力値の変更を表示設定または対象の属性へ反映する。
             * @param ev ブラウザーから届いたイベント。
             */
            change : async (ev : Event)=>{
                const new_value = this.input.input.value;
                msg(`change:${this.value}=>${new_value}`)

                this.valueChanged(widgets[0].id, name, new_value);
            }
        });
    }

    /**
     * @brief 属性編集に使用するinput要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    getInput()  : HTMLInputElement {
        return this.input.input;
    }

    /**
     * @brief 属性編集に使用する部品を取得する。
     * @return 取得・生成したDOM部品と配置の共通部分。
     */
    ui() : UI {
        return this.input;
    }
}

/**
 * @brief 数値属性の入力を表す。
 */
export class NumberProperty extends InputProperty {
    /**
     * @brief 値を編集するinput要素。
     */
    input : InputNumber;

    /**
     * @brief 数値属性の入力を初期化する。
     * @param widgets 属性をまとめて変更する対象。
     * @param name 対象の名前。
     * @param value 設定または比較する値。
     * @param step 数値入力の刻み幅。
     * @param min 入力値または表示範囲の下限。
     * @param max 入力値または表示範囲の上限。
     */
    constructor(widgets : Widget[], name : string, value : number, step : number, min : number, max : number){
        super(widgets, name, "number");
        this.input = $input_number({
            step : step,
            value : value,
            min : min,
            max : max,
            /**
             * @brief 入力値の変更を表示設定または対象の属性へ反映する。
             * @param ev ブラウザーから届いたイベント。
             */
            change : async (ev : Event)=>{
                const new_value = this.input.getValue();
                this.valueChanged(widgets[0].id, name, new_value);
            }
        })
    }

    /**
     * @brief 属性編集に使用するinput要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    getInput()  : HTMLInputElement {
        return this.input.input;
    }

    /**
     * @brief 属性編集に使用する部品を取得する。
     * @return 取得・生成したDOM部品と配置の共通部分。
     */
    ui() : UI {
        return this.input;
    }
}

/**
 * @brief 選択肢からの属性入力を表す。
 */
export class SelectProperty extends Property {
    /**
     * @brief 選択値を入力するselect要素。
     */
    select : HTMLSelectElement;

    /**
     * @brief 選択肢からの属性入力を初期化する。
     * @param widgets 属性をまとめて変更する対象。
     * @param name 対象の名前。
     * @param value 設定または比較する値。
     * @param option_texts 選択肢として表示する文字列。
     */
    constructor(widgets : Widget[], name : string, value : number, option_texts:string[]){
        super(widgets, name);
        this.select = document.createElement("select");
        this.select.style.color = fgColor;
        this.select.style.backgroundColor = bgColor;

        for(const text of option_texts){
            const option = document.createElement("option");
            option.innerText = text;
            option.style.color = fgColor;
            option.style.backgroundColor = bgColor;

            this.select.append(option);
        }

        assert(0 <= value && value < option_texts.length);
        this.select.selectedIndex = value;

        this.select.addEventListener("change",
            /**
             * @brief changeイベントを受け取り、対応する状態・表示を更新する。
             * @param ev ブラウザーから届いたイベント。
             */
            (ev : Event)=>{
            const idx = this.select.selectedIndex;
            this.setValue(idx);
            msg(`select ${idx} ${option_texts[idx]}`);
        });
    }

    /**
     * @brief 属性編集に使用する部品を取得する。
     */
    ui() : UI {
        throw new MyError();
    }
}

/**
 * @brief 真偽値属性の入力を表す。
 */
export class BooleanProperty extends InputProperty {
    /**
     * @brief 値を編集するinput要素。
     */
    input : CheckBox;

    /**
     * @brief 真偽値属性の入力を初期化する。
     * @param widgets 属性をまとめて変更する対象。
     * @param name 対象の名前。
     * @param value 設定または比較する値。
     */
    constructor(widgets : Widget[], name : string, value : boolean){
        super(widgets, name, "checkbox");
        this.input = $checkbox({
            text : name,
            /**
             * @brief 入力値の変更を表示設定または対象の属性へ反映する。
             * @param ev ブラウザーから届いたイベント。
             */
            change : async (ev : Event)=>{
                this.BooleanValueChanged();
            }
        });

        this.input.input.checked = value;
    }

    /**
     * @brief 属性編集に使用するinput要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    getInput()  : HTMLInputElement {
        return this.input.input;
    }

    /**
     * @brief チェック入力の真偽値を編集対象へ反映する。
     */
    BooleanValueChanged() : void {
        this.setValue(this.input.input.checked);
    }

    /**
     * @brief 属性編集に使用する部品を取得する。
     * @return 取得・生成したDOM部品と配置の共通部分。
     */
    ui() : UI {
        return this.input;
    }
}

/**
 * @brief 色属性の入力を表す。
 */
export class ColorProperty extends InputProperty {
    /**
     * @brief 値を編集するinput要素。
     */
    input : InputColor;

    /**
     * @brief 色属性の入力を初期化する。
     * @param widgets 属性をまとめて変更する対象。
     * @param name 対象の名前。
     * @param value 設定または比較する値。
     */
    constructor(widgets : Widget[], name : string, value : string){
        super(widgets, name, "color");
        this.input = $input_color({
            text : value
        });
    }

    /**
     * @brief 属性編集に使用するinput要素を取得する。
     * @return 取得・生成したDOM要素。
     */
    getInput()  : HTMLInputElement {
        return this.input.input;
    }

    /**
     * @brief 属性編集に使用する部品を取得する。
     * @return 取得・生成したDOM部品と配置の共通部分。
     */
    ui() : UI {
        return this.input;
    }
}

/**
 * @brief 画像一覧からの属性選択を表す。
 */
export class ImgSelectionProperty extends Property {
    /**
     * @brief 画像や項目を選ぶ一覧部品。
     */
    selectionList : SelectionList;

    /**
     * @brief 画像一覧からの属性選択を初期化する。
     * @param widgets 属性をまとめて変更する対象。
     * @param name 対象の名前。
     * @param value 設定または比較する値。
     * @param img_names 選択肢として表示する画像名。
     */
    constructor(widgets : Widget[], name : string, value : number, img_names : string[]){
        super(widgets, name);

        const img_urls = img_names.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した文字列。
             */
            x => `${urlBase}/../plane/images/${x}.png`) as string[];
        const buttons : RadioButton[] = [];
        for(const [idx, url] of img_urls.entries()){
            const radio = $radio({
                value : `${idx}`,
                url,
                width  : "36px",
                height : "36px",
            });
            radio.html().dataset.operation_value = `${idx}`;
            radio.html().dataset.property_name   = name;

            buttons.push(radio);
        }

        this.selectionList = $selection({
            children : buttons,
            selectedIndex : value,
            /**
             * @brief 一覧で選んだ項目を対象へ反映する。
             * @param index 対象の添字。
             */
            selectionChanged : (index : number)=>{
                this.setValue(index);
            }
        });
    }

    /**
     * @brief 属性編集に使用する部品を取得する。
     * @return 取得・生成したDOM部品と配置の共通部分。
     */
    ui() : UI {
        return this.selectionList;
    }
}

/**
 * @brief 図形一覧を編集する属性部品を表す。
 */
export class ShapesProperty extends Property {

    /**
     * @brief 選択に使うボタンの一覧。
     */
    buttonsUI : UI;

    /**
     * @brief 図形一覧を編集する属性部品を初期化する。
     * @param widgets 属性をまとめて変更する対象。
     * @param name 対象の名前。
     * @param value 設定または比較する値。
     */
    constructor(widgets : Widget[], name : string, value : MathEntity[]){
        super(widgets, name);

        if(name == "selectedShapes"){

            this.env.property.ShapesProperty__one = this;
        }

        const buttons = value.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成したクリックボタン。
             */
            x => makeShapeButton(this.env, x, false));
        for(const button of buttons){
            button.button.style.position = "";
        }

        if(buttons.length == 0){
            this.buttonsUI = $label({ text : "" });
        }
        else{
            this.buttonsUI = $grid({
                columns : buttons.map(
                    /**
                     * @brief 各要素を出力用の値へ変換する。
                     * @param x X成分または演算の入力値。
                     * @return 取得・生成した文字列。
                     */
                    x => "auto").join(" "),
                children : buttons
            });
        }
    }

    /**
     * @brief 属性編集に使用する部品を取得する。
     * @return 取得・生成したDOM部品と配置の共通部分。
     */
    ui() : UI {
        return this.buttonsUI;
    }
}

console.log(`Loaded: property`);

/**
 * @brief 属性名と編集部品をグリッドへ追加する。
 * @param grid 配置先のグリッド。
 * @param nest 診断表示の階層の深さ。
 * @param name 対象の名前。
 * @param value 設定または比較する値。
 */
export function appendRow(grid : Grid, nest : number, name : string, value : UI){
    const label = $label({
        text : name
    });

    grid.addChild(label);
    grid.addChild(value);
}

/**
 * @brief 編集できない属性値をグリッドへ追加する。
 * @param grid 配置先のグリッド。
 * @param nest 診断表示の階層の深さ。
 * @param name 対象の名前。
 * @param text 表示・解析・読み上げに使う文字列。
 */
export function makeConstantProperty(grid : Grid, nest : number, name : string, text : string){
    grid.addChild($label({ text : name }));
    grid.addChild($label({ text : text }));
}

/**
 * @brief 数式の属性値をTeXとして表示する。
 * @param grid 配置先のグリッド。
 * @param nest 診断表示の階層の深さ。
 * @param name 対象の名前。
 * @param text 表示・解析・読み上げに使う文字列。
 */
export function makeTexProperty(grid : Grid, nest : number, name : string, text : string){
    grid.addChild($label({ text : name }));
    grid.addChild($latex({ text : text }));
}

/**
 * @brief 属性一覧へ見出しを追加する。
 * @param grid 配置先のグリッド。
 * @param nest 診断表示の階層の深さ。
 * @param title 部品に表示する名前。
 */
export function appendTitle(grid : Grid, nest : number, title : string){
    const label = $label({
        text : title
    });

    const filler = $label({
        text : ""
    });

    grid.addChild(label);
    grid.addChild(filler);
}

/**
 * @brief 現在の属性画面に表示した名前をEnvへ記録する。
 * @param env 状態と表示を所有する作図環境。
 * @param used_property_names 表示した属性名を記録する集合。
 */
export function setUsed_property_names(env: Env, used_property_names : Set<string>){
    env.usedPropertyNames = used_property_names;
}

/**
 * @brief 線種選択に使う画像名。
 */
export const lineKindImgNames = [ "line", "half_line_1", "half_line_2", "line_segment" ];

/**
 * @brief 属性設定を読み上げる文の対応。
 */
export const propertySettingText = new Map<string, string>([
    [ "angleMark", TT("Set the angle mark.")],
    [ "lineKind" , TT("Set the line kind.")],
    [ "name"     , TT("Set the name.")],
])

/**
 * @brief 対象の属性一覧と編集部品を所属画面へ表示する。
 * @param env 状態と表示を所有する作図環境。
 * @param widget 属性を変更する要素。
 * @param nest 診断表示の階層の深さ。
 */
export function showProperty(env: Env, widget : Widget | Widget[], nest : number) : void {
    if(nest == 0){
        setUsed_property_names(env, new Set<string>());
    }

    let widgets : Widget[];
    if( isWidget(widget)){
        widgets = [widget];
    }
    else{
        widgets = widget;
    }

    let properties : string[] = [];
    for(const [idx, w] of widgets.entries() ){
        const names = w.getProperties();
        if(idx == 0){
            properties = names;
        }
        else{
            properties = properties.filter(
                /**
                 * @brief 条件を満たす要素を残す。
                 * @param x X成分または演算の入力値。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => names.includes(x));
        }
    }

    const grid = env.plane!.property_block;
    if(nest == 0){
        grid.clear();
    }

    const constructor_names = unique(widgets.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した文字列。
         */
        x => x.constructor.name));
    for(const constructor_name of constructor_names){
        appendTitle(grid, nest, constructor_name);
    }


    for(const property_name of properties){
        assert(typeof property_name == "string");

        if(env.usedPropertyNames.has(property_name)){
            continue;
        }

        if(appMode == AppMode.play){
            if(![ "name", "reason", "selectedShapes", "auxiliaryShapes" ].includes(property_name)){
                continue;
            }
        }

        const name = property_name;
        const value = (widgets[0] as any)[name];
        if(value == undefined){
            continue;
        }

        let property : InputProperty | TextAreaProperty | SelectProperty | ImgSelectionProperty | ShapesProperty;

        if(name == "mathText" || name == "text" &&  isTextBlock(widget)){

            property = new TextAreaProperty(widgets, name, value as string);
        }
        else if(name == "angleMark"){

            const angles = widgets.filter(
                /**
                 * @brief 条件を満たす要素を残す。
                 * @param x X成分または演算の入力値。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => isAngle(x)) as Angle[];

            const img_names = range(Angle__numMarks).map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param i 対象の添字。
                 * @return 取得・生成した文字列。
                 */
                i => `angle_${i}`);

            property = new ImgSelectionProperty(angles, name, value, img_names);
        }
        else if(name == "reason"){

            const text = reasonMsg(value);
            makeConstantProperty(grid, nest + 1, name, text);
            continue;
        }
        else if(name == "equation"){
            assert(value instanceof App);
            makeTexProperty(grid, nest + 1, name, (value as App).tex());
            continue;
        }
        else if(name == "terms"){
            assert(Array.isArray(value));
            const terms = value as Term[];
            assert(terms.every(
                /**
                 * @brief すべての要素に要求する条件を判定する。
                 * @param x X成分または演算の入力値。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x instanceof Term));

            const text = terms.map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param x X成分または演算の入力値。
                 * @return 取得・生成した文字列。
                 */
                x => x.tex()).join("\\quad , \\quad");
            makeTexProperty(grid, nest + 1, name, text);
            continue;
        }
        else if(name == "selectedShapes" || name == "auxiliaryShapes"){

            property = new ShapesProperty(widgets, name, value);
        }
        else if(name == "line"){

            property = new ShapesProperty(widgets, name, [value]);
        }
        else{
            switch(typeof value){
            case "string":
                if(name == "color"){

                    property = new ColorProperty(widgets, name, value);
                }
                else{

                    property = new StringProperty(widgets, name, value);
                }
                break;

            case "number":
                if(name == "interval"){
                    property = new NumberProperty(widgets, name, value, 0.1, 0, 10000);
                }
                else if(name == "lineKind"){
                    property = new ImgSelectionProperty(widgets, name, value, lineKindImgNames);
                }
                else if(name == "lengthKind"){
                    property = new NumberProperty(widgets, name, value, 1, 0, 3);
                }
                else if(name == "id" || name == "order"){
                    makeConstantProperty(grid, nest + 1, name, `${value}`);
                    continue;
                }
                else{
                    property = new NumberProperty(widgets, name, value, 0.1, -100, 100);
                }
                break;

            case "boolean":
                property = new BooleanProperty(widgets, name, value);
                break;

            case "object":
                if( isWidget(value)){
                    showProperty(env, value, nest + 1);
                }
                else if(value instanceof Vec2){
                    const text = `x:${value.x.toFixed(1)} y:${value.y.toFixed(1)}`;
                    makeConstantProperty(grid, nest + 1, name, text);
                }
                else{
                    msg(`unknown property:${value.constructor.name}`);
                }

                continue;

            default:
                throw new MyError();
            }
        }

        try{
            const ui = property.ui();
            appendRow(grid, nest + 1, property.name, ui);
        }
        catch(e){
            msg(`no property:${property.name}`);
        }

        env.usedPropertyNames.add(property_name);
    }

    if(appMode == AppMode.play){
        return;
    }

    if(nest == 0 &&  isMathEntity(widget)){
//++++++++++        appendDelete(tbl, widget);
    }

    Layout.root.updateRootLayout();
}

/**
 * @brief 線種や角印などの画像選択を表示し、選択値を適用する。
 * @param env 状態と表示を所有する作図環境。
 * @param widget 属性を変更する要素。
 * @param operation 読み込むか適用する操作。
 */
export async function showPropertyDlg(env: Env, widget : Widget, operation :PropertySetting | undefined) : Promise<void>{
    const basic_names = [ "name", "lineKind", "angleMark"  ]
    const names = widget.getProperties().filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => basic_names.includes(x));

    const grid = $grid({
        columns  : "50% 50%",
        children : [],
    });

    const propertyMap = new Map<string, Property>();

    for(const name of names){
        const value = (widget as any)[name];
        if(value == undefined){
            continue;
        }

        let property : InputProperty | TextAreaProperty | SelectProperty | ImgSelectionProperty | ShapesProperty;

        switch(name){
        case "name":
            property = new StringProperty([widget], name, value);
            break;

        case "lineKind":
            property = new ImgSelectionProperty([widget], name, value, lineKindImgNames);
            break;

        case "angleMark":{
                const img_names = range(Angle__numMarks).map(
                    /**
                     * @brief 各要素を出力用の値へ変換する。
                     * @param i 対象の添字。
                     * @return 取得・生成した文字列。
                     */
                    i => `angle_${i}`);
                property = new ImgSelectionProperty([widget], name, value, img_names);
            }
            break;

        default:
            continue;
        }

        propertyMap.set(name, property);

        const ui = property.ui();
        appendRow(grid, 1, property.name, ui);
    }

    const dlg = $dialog({
        host: env.modalHost,
        content : grid
    });

    env.propertyDialogs.add(dlg);
    env.activate();
    dlg.showModal();

    if(env.playback.View__isPlayBack){
        if( isPropertySetting(operation)){
            // View.current.addOperation(operation);

            const text = propertySettingText.get(operation.name)!;
            assert(text != undefined);

            const speech = env.speech!;
            await speech.speak(text);
            // msg(`opr ${operation.id} ${operation.toString()}`);

            const property = propertyMap.get(operation.name)!;
            assert(property != undefined);

            let item : HTMLElement;
            switch(operation.name){
            case "angleMark":
            case "lineKind":{
                    const value = operation.value as number;

                    const all_buttons = Array.from(dlg.html().getElementsByTagName("button")) as HTMLButtonElement[];
                    const buttons = all_buttons.filter(
                        /**
                         * @brief 条件を満たす要素を残す。
                         * @param x X成分または演算の入力値。
                         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                         */
                        x => x.dataset.property_name == operation.name);
                    item  = buttons.find(
                        /**
                         * @brief 検索対象の要素が条件を満たすか調べる。
                         * @param x X成分または演算の入力値。
                         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                         */
                        x => x.dataset.operation_value == `${operation.value}`)!;
                    assert(item != undefined);
                    await movePointerAndHighlight(env, item);

                    if(operation.name == "angleMark"){
                        (widget as Angle).setAngleMark(value);
                    }
                    else{
                        (widget as AbstractLine).lineKind = value;
                    }
                }

                break;

            case "name":{
                    const input = (property as StringProperty).input.html() as HTMLInputElement;

                    await movePointerToElement(env, input);
                    await typeIntoInput(input, operation.value as string);
                    (widget as Shape).setName(operation.value as string);
                }
                break;

            default:
                throw new MyError();
            }

            await speech.waitEnd();
        }
        else{
            throw new MyError();
        }
    }
    else{

        await waitForClick(dlg.html(), env.lifetime.signal);

        // View.current.addOperation(new EnumSelection(value));
    }

    dlg.close();
    env.propertyDialogs.delete(dlg);
}
