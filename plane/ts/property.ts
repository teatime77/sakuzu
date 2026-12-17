/**
 * @file plane/ts/property.ts
 * @brief 図形の属性に応じた入力部品と属性画面を生成し、変更を操作記録へ反映する。
 */
import type { Env } from "./env";
/**
 * @brief 属性の編集部品、属性表示、編集ダイアログ。
 */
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
import { isStatement } from "./statement";
import { isMotionBuilder } from "./tool";
/**
 * @brief 複数の対象に共通する属性を編集する部品の基底。
 */
export abstract class Property {
    /**
     * @brief この対象が属する作図環境を返す。
     * @return この対象が属する作図環境。
     */
    get env(): Env { return this.widgets[0].env; }

    /**
     * @brief 共通属性の編集対象となる要素の並び。
     */
    widgets : Widget[];
    /**
     * @brief 対象を識別・表示する名前。
     */
    name   : string;

    /**
     * @brief Propertyの初期状態を、定義に必要な引数と参照から設定する。
     * @param widgets 処理対象の要素の並び。
     * @param name 対象を識別する名前。
     */
    constructor(widgets : Widget[], name : string){
        this.widgets = widgets;
        this.name   = name;
    }

    /**
     * @brief 入力部品の現在値を更新する。
     * @param newValue 変更後の属性値。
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
     * @brief 属性を編集・表示するUI部品を返す。
     * @return 属性を編集・表示するUI部品。
     */
    abstract ui() : UI;
}

/**
 * @brief 複数行の文字列を編集する属性部品。
 */
export class TextAreaProperty extends Property {
    /**
     * @brief 複数行文字列の表示・入力部品。
     */
    textArea : TextArea;

    /**
     * @brief TextAreaPropertyの初期状態を、定義に必要な引数と参照から設定する。
     * @param widgets 処理対象の要素の並び。
     * @param name 対象を識別する名前。
     * @param value 判定・変換・設定の対象となる値。
     */
    constructor(widgets : Widget[], name : string, value : string){
        super(widgets, name);
        this.textArea = $textarea({
            id   : this.env.domId("text-block-text-area"),
            cols : 20,
            rows : name == "mathText" ? 6 : 10,
            value : value,
            /**
             * @brief 入力値の変更を対応する属性または表示状態へ反映する。
             * @param ev この処理を起動したイベント。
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
     * @brief 属性を編集・表示するUI部品を返す。
     * @return 属性を編集・表示するUI部品。
     */
    ui() : UI {
        return this.textArea;
    }
}

/**
 * @brief input要素を使って属性を変更する部品の基底。
 */
export abstract class InputProperty extends Property {
    /**
     * @brief 属性編集に使うHTMLInputElementを返す。
     * @return 属性編集に使うHTMLInputElement。
     */
    abstract getInput()  : HTMLInputElement;

    /**
     * @brief InputPropertyの初期状態を、定義に必要な引数と参照から設定する。
     * @param widgets 処理対象の要素の並び。
     * @param name 対象を識別する名前。
     * @param input_type HTML入力欄のtype属性。
     */
    constructor(widgets : Widget[], name : string, input_type : string){
        super(widgets, name);
    }

    /**
     * @brief 属性へ新しい値を設定し、対応する操作記録も更新する。
     * @param widget_id 属性変更対象の要素ID。
     * @param name 対象を識別する名前。
     * @param new_value 変更後の属性値。
     */
    valueChanged(widget_id : string, name : string, new_value : string | number) : void {
        this.setValue(new_value);

        const operation = this.env.view!.operations.find(
            /**
             * @brief 検索条件に一致する要素を判定する。
             * @param x 1番目の比較・演算対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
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
 * @brief 文字列属性を編集する部品。
 */
export class StringProperty extends InputProperty {
    /**
     * @brief 属性値の編集に使う入力部品。
     */
    input : InputText;
    /**
     * @brief 対象が保持する値。
     */
    value : string = "";

    /**
     * @brief StringPropertyの初期状態を、定義に必要な引数と参照から設定する。
     * @param widgets 処理対象の要素の並び。
     * @param name 対象を識別する名前。
     * @param value 判定・変換・設定の対象となる値。
     */
    constructor(widgets : Widget[], name : string, value : string){
        super(widgets, name, "text");
        this.value = value;
        this.input = $input_text({
            text : value,
            /**
             * @brief 入力値の変更を対応する属性または表示状態へ反映する。
             * @param ev この処理を起動したイベント。
             */
            change : async (ev : Event)=>{
                const new_value = this.input.input.value;
                msg(`change:${this.value}=>${new_value}`)

                this.valueChanged(widgets[0].id, name, new_value);
            }
        });
    }

    /**
     * @brief 属性編集に使うHTMLInputElementを返す。
     * @return 属性編集に使うHTMLInputElement。
     */
    getInput()  : HTMLInputElement {
        return this.input.input;
    }

    /**
     * @brief 属性を編集・表示するUI部品を返す。
     * @return 属性を編集・表示するUI部品。
     */
    ui() : UI {
        return this.input;
    }
}

/**
 * @brief 数値属性を編集する部品。
 */
export class NumberProperty extends InputProperty {
    /**
     * @brief 属性値の編集に使う入力部品。
     */
    input : InputNumber;

    /**
     * @brief NumberPropertyの初期状態を、定義に必要な引数と参照から設定する。
     * @param widgets 処理対象の要素の並び。
     * @param name 対象を識別する名前。
     * @param value 判定・変換・設定の対象となる値。
     * @param step 数値入力の増減幅。
     * @param min 対象範囲の下限。
     * @param max 対象範囲の上限。
     */
    constructor(widgets : Widget[], name : string, value : number, step : number, min : number, max : number){
        super(widgets, name, "number");
        this.input = $input_number({
            step : step,
            value : value,
            min : min,
            max : max,
            /**
             * @brief 入力値の変更を対応する属性または表示状態へ反映する。
             * @param ev この処理を起動したイベント。
             */
            change : async (ev : Event)=>{
                const new_value = this.input.getValue();
                this.valueChanged(widgets[0].id, name, new_value);
            }
        })
    }

    /**
     * @brief 属性編集に使うHTMLInputElementを返す。
     * @return 属性編集に使うHTMLInputElement。
     */
    getInput()  : HTMLInputElement {
        return this.input.input;
    }

    /**
     * @brief 属性を編集・表示するUI部品を返す。
     * @return 属性を編集・表示するUI部品。
     */
    ui() : UI {
        return this.input;
    }
}

/**
 * @brief 選択肢を持つ属性部品。
 */
export class SelectProperty extends Property {
    /**
     * @brief 属性値の選択に用いるselect要素。
     */
    select : HTMLSelectElement;

    /**
     * @brief SelectPropertyの初期状態を、定義に必要な引数と参照から設定する。
     * @param widgets 処理対象の要素の並び。
     * @param name 対象を識別する名前。
     * @param value 判定・変換・設定の対象となる値。
     * @param option_texts 選択肢として表示する文字列の並び。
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
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             * @param ev この処理を起動したイベント。
             */
            (ev : Event)=>{
            const idx = this.select.selectedIndex;
            this.setValue(idx);
            msg(`select ${idx} ${option_texts[idx]}`);
        });
    }

    /**
     * @brief この選択属性の共通UI変換は未対応のため例外を送出する。
     */
    ui() : UI {
        throw new MyError();
    }
}

/**
 * @brief 真偽値属性をチェックボックスで編集する部品。
 */
export class BooleanProperty extends InputProperty {
    /**
     * @brief 属性値の編集に使う入力部品。
     */
    input : CheckBox;

    /**
     * @brief BooleanPropertyの初期状態を、定義に必要な引数と参照から設定する。
     * @param widgets 処理対象の要素の並び。
     * @param name 対象を識別する名前。
     * @param value 判定・変換・設定の対象となる値。
     */
    constructor(widgets : Widget[], name : string, value : boolean){
        super(widgets, name, "checkbox");
        this.input = $checkbox({
            text : name,
            ...({
                mute: { icon: 15, title: "この対象の再生時の説明・読み上げを省略する" },
                visible: { icon: 16, title: "この対象の表示を切り替える" },
                isTex: { icon: 17, title: "文字を数式として表示する" },
            } as Record<string, {
                /**
                 * @brief ボタン画像の番号。
                 */
                icon: number;
                /**
                 * @brief 操作や表示対象を説明する文字列。
                 */
                title: string }>)[name],
            /**
             * @brief 入力値の変更を対応する属性または表示状態へ反映する。
             * @param ev この処理を起動したイベント。
             */
            change : async (ev : Event)=>{
                this.BooleanValueChanged();
            }
        });

        this.input.input.checked = value;
    }

    /**
     * @brief 属性編集に使うHTMLInputElementを返す。
     * @return 属性編集に使うHTMLInputElement。
     */
    getInput()  : HTMLInputElement {
        return this.input.input;
    }

    /**
     * @brief チェック状態を対象の真偽値属性へ反映する。
     */
    BooleanValueChanged() : void {
        this.setValue(this.input.input.checked);
    }

    /**
     * @brief 属性を編集・表示するUI部品を返す。
     * @return 属性を編集・表示するUI部品。
     */
    ui() : UI {
        return this.input;
    }
}

/**
 * @brief 色属性を選択する部品。
 */
export class ColorProperty extends InputProperty {
    /**
     * @brief 属性値の編集に使う入力部品。
     */
    input : InputColor;

    /**
     * @brief ColorPropertyの初期状態を、定義に必要な引数と参照から設定する。
     * @param widgets 処理対象の要素の並び。
     * @param name 対象を識別する名前。
     * @param value 判定・変換・設定の対象となる値。
     */
    constructor(widgets : Widget[], name : string, value : string){
        super(widgets, name, "color");
        this.input = $input_color({
            text : value
        });
    }

    /**
     * @brief 属性編集に使うHTMLInputElementを返す。
     * @return 属性編集に使うHTMLInputElement。
     */
    getInput()  : HTMLInputElement {
        return this.input.input;
    }

    /**
     * @brief 属性を編集・表示するUI部品を返す。
     * @return 属性を編集・表示するUI部品。
     */
    ui() : UI {
        return this.input;
    }
}

/**
 * @brief 画像付きの選択肢で属性値を選ぶ部品。
 */
export class ImgSelectionProperty extends Property {
    /**
     * @brief 画像や種類を選ぶ選択部品。
     */
    selectionList : SelectionList;

    /**
     * @brief ImgSelectionPropertyの初期状態を、定義に必要な引数と参照から設定する。
     * @param widgets 処理対象の要素の並び。
     * @param name 対象を識別する名前。
     * @param value 判定・変換・設定の対象となる値。
     * @param img_names 選択肢に表示する画像名の並び。
     */
    constructor(widgets : Widget[], name : string, value : number, img_names : string[]){
        super(widgets, name);

        const img_urls = img_names.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param x 1番目の比較・演算対象。
             * @return 生成または取得した文字列。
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
             * @brief 選択した図形の属性を表示する。
             * @param index 対象要素の添字。
             */
            selectionChanged : (index : number)=>{
                this.setValue(index);
            }
        });
    }

    /**
     * @brief 属性を編集・表示するUI部品を返す。
     * @return 属性を編集・表示するUI部品。
     */
    ui() : UI {
        return this.selectionList;
    }
}

/**
 * @brief 参照する図形を選ぶ属性部品。
 */
export class ShapesProperty extends Property {

    /**
     * @brief 参照する図形を選ぶボタンのまとまり。
     */
    buttonsUI : UI;

    /**
     * @brief ShapesPropertyの初期状態を、定義に必要な引数と参照から設定する。
     * @param widgets 処理対象の要素の並び。
     * @param name 対象を識別する名前。
     * @param value 判定・変換・設定の対象となる値。
     */
    constructor(widgets : Widget[], name : string, value : MathEntity[]){
        super(widgets, name);

        if(name == "selectedShapes"){

            this.env.property.ShapesProperty__one = this;
        }

        const buttons = value.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param x 図形要素の処理対象。
             * @return 生成または取得したボタン部品。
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
                     * @brief 各要素を対応する値へ変換する。
                     * @param x 1番目の比較・演算対象。
                     * @return 生成または取得した文字列。
                     */
                    x => "auto").join(" "),
                children : buttons
            });
        }
    }

    /**
     * @brief 属性を編集・表示するUI部品を返す。
     * @return 属性を編集・表示するUI部品。
     */
    ui() : UI {
        return this.buttonsUI;
    }
}

console.log(`Loaded: property`);

/**
 * @brief 属性名と値の編集部品をグリッドへ追加する。
 * @param grid 対象の行・列と配置領域を持つグリッド。
 * @param nest 再帰処理または表示のネストの深さ。
 * @param name 対象を識別する名前。
 * @param value 判定・変換・設定の対象となる値。
 */
export function appendRow(grid : Grid, nest : number, name : string, value : UI){
    const label = $label({
        text : name
    });

    grid.addChild(label);
    grid.addChild(value);
}

/**
 * @brief 属性名と編集できない文字列の組をグリッドへ追加する。
 * @param grid 対象の行・列と配置領域を持つグリッド。
 * @param nest 再帰処理または表示のネストの深さ。
 * @param name 対象を識別する名前。
 * @param text 処理対象の文字列。
 */
export function makeConstantProperty(grid : Grid, nest : number, name : string, text : string){
    grid.addChild($label({ text : name }));
    grid.addChild($label({ text : text }));
}

/**
 * @brief 属性名とTeX表示の組をグリッドへ追加する。
 * @param grid 対象の行・列と配置領域を持つグリッド。
 * @param nest 再帰処理または表示のネストの深さ。
 * @param name 対象を識別する名前。
 * @param text 処理対象の文字列。
 */
export function makeTexProperty(grid : Grid, nest : number, name : string, text : string){
    grid.addChild($label({ text : name }));
    grid.addChild($latex({ text : text }));
}

/**
 * @brief 属性グループの見出しと空欄をグリッドへ追加する。
 * @param grid 対象の行・列と配置領域を持つグリッド。
 * @param nest 再帰処理または表示のネストの深さ。
 * @param title 画面または部品の見出し。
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
 * @brief 重複表示を避けるため、この環境で表示済みの属性名を更新する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param used_property_names 属性表示の重複を避けるための使用済み属性名。
 */
export function setUsed_property_names(env: Env, used_property_names : Set<string>){
    env.usedPropertyNames = used_property_names;
}

/**
 * @brief 直線・二方向の半直線・線分の順の画像名。
 */
export const lineKindImgNames = [ "line", "half_line_1", "half_line_2", "line_segment" ];

/**
 * @brief 再生時に属性変更の目的を説明する文の対応表。
 */
export const propertySettingText = new Map<string, string>([
    [ "angleMark", TT("Set the angle mark.")],
    [ "lineKind" , TT("Set the line kind.")],
    [ "name"     , TT("Set the name.")],
])

/**
 * @brief 対象の属性を列挙し、種類に応じた編集部品を属性画面へ配置する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param widget 処理対象の表示要素。
 * @param nest 再帰処理または表示のネストの深さ。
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
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param x 1番目の比較・演算対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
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
         * @brief 各要素を対応する値へ変換する。
         * @param x 1番目の比較・演算対象。
         * @return 生成または取得した文字列。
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
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param x 1番目の比較・演算対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => isAngle(x)) as Angle[];

            const img_names = range(Angle__numMarks).map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param i 処理対象の数値または添字。
                 * @return 生成または取得した文字列。
                 */
                i => `angle_${i}`);

            property = new ImgSelectionProperty(angles, name, value, img_names);
        }
        else if(name == "reason"){

            // 保存済み定理による導出は、従来の理由番号の説明表を参照せず定理名を示す。
            const theoremNames = unique(widgets.filter(isStatement).flatMap(
                /**
                 * @brief 各要素から得た配列を一つの列へまとめる。
                 * @param statement 処理対象の命題または導出結果。
                 * @return 生成または取得した文字列の配列。
                 */
                statement => statement.theorem ? [statement.theorem.name] : []));
            const text = theoremNames.length > 0 ? theoremNames.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param name 対象を識別する名前。
                 * @return 生成または取得した文字列。
                 */
                name => `定理「${name}」`).join("、") : reasonMsg(value);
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
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param x 数式の項の処理対象。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                x => x instanceof Term));

            const text = terms.map(
                /**
                 * @brief この式のTeX表現を返す。
                 * @param x 数式の項の処理対象。
                 * @return この式のTeX表現。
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
 * @brief 基本属性の編集画面を表示し、指定操作があれば再生時の値を反映する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param widget 処理対象の表示要素。
 * @param operation 実行または記録する操作。
 */
export async function showPropertyDlg(env: Env, widget : Widget, operation :PropertySetting | undefined) : Promise<void>{
    const basic_names = [ "name", "lineKind", "angleMark"  ]
    const names = widget.getProperties().filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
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
                     * @brief 各要素を対応する値へ変換する。
                     * @param i 処理対象の数値または添字。
                     * @return 生成または取得した文字列。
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
                         * @brief 抽出条件を満たす要素を判定する。
                         * @param x 1番目の比較・演算対象。
                         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                         */
                        x => x.dataset.property_name == operation.name);
                    item  = buttons.find(
                        /**
                         * @brief 検索条件に一致する要素を判定する。
                         * @param x 1番目の比較・演算対象。
                         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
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
