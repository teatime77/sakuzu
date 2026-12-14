/** 属性の編集部品、属性表示、編集ダイアログ。 */
import { AbstractSpeech, appMode, AppMode, assert, msg, MyError, range, remove, TT, unique, Vec2 } from "@i18n";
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
import { movePointerAndHighlight, movePointerToElement, PlaybackState, typeIntoInput } from "./playback_context";
import { PropertyState, setProperty } from "./property_context";
import { waitForClick } from "./selection_dialog";
import type { AbstractLine, Shape } from "./shape";
import { makeShapeButton } from "./shape_history";
import { isMotionBuilder } from "./tool";
import { ToolState } from "./tool_context";
import { ViewState } from "./view_state";

export abstract class Property {
    widgets : Widget[];
    name   : string;

    constructor(widgets : Widget[], name : string){
        this.widgets = widgets;
        this.name   = name;
    }

    setValue(newValue : any){
        msg(`set value:${this.name} ${newValue}`);

        for(const widget of this.widgets){

            const obj = widget as any;
            const oldValue = obj[this.name];
            setProperty(widget, this.name, newValue);

            if(isMotionBuilder(ToolState.Builder__tool) && !(widget instanceof Motion)){
                ToolState.Builder__tool.animation.addPropertyChange(widget, this.name, oldValue, newValue);
            }
        }

        ViewState.View__current!.dirty = true;
    }

    abstract ui() : UI;
}

export class TextAreaProperty extends Property {
    textArea : TextArea;

    constructor(widgets : Widget[], name : string, value : string){
        super(widgets, name);
        this.textArea = $textarea({
            id   : "text-block-text-area",
            cols : 20,
            rows : name == "mathText" ? 6 : 10,
            value : value,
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

    ui() : UI {
        return this.textArea;
    }
}

export abstract class InputProperty extends Property {
    abstract getInput()  : HTMLInputElement;

    constructor(widgets : Widget[], name : string, input_type : string){
        super(widgets, name);
    }

    valueChanged(widget_id : string, name : string, new_value : string | number) : void {
        this.setValue(new_value);

        const operation = ViewState.View__current!.operations.find(x => x instanceof PropertySetting && x.id == widget_id && x.name == name) as PropertySetting;
        if(operation != undefined){
            operation.value = new_value;
        }
        else{
            ViewState.View__current!.addOperation( new PropertySetting(widget_id, name, new_value) );
        }
    }
}

export class StringProperty extends InputProperty {
    input : InputText;
    value : string = "";

    constructor(widgets : Widget[], name : string, value : string){
        super(widgets, name, "text");
        this.value = value;
        this.input = $input_text({
            text : value,
            change : async (ev : Event)=>{
                const new_value = this.input.input.value;
                msg(`change:${this.value}=>${new_value}`)

                this.valueChanged(widgets[0].id, name, new_value);
            }
        });
    }

    getInput()  : HTMLInputElement {
        return this.input.input;
    }

    ui() : UI {
        return this.input;
    }
}

export class NumberProperty extends InputProperty {
    input : InputNumber;

    constructor(widgets : Widget[], name : string, value : number, step : number, min : number, max : number){
        super(widgets, name, "number");
        this.input = $input_number({
            step : step,
            value : value,
            min : min,
            max : max,
            change : async (ev : Event)=>{
                const new_value = this.input.getValue();
                this.valueChanged(widgets[0].id, name, new_value);
            }
        })
    }

    getInput()  : HTMLInputElement {
        return this.input.input;
    }

    ui() : UI {
        return this.input;
    }
}

export class SelectProperty extends Property {
    select : HTMLSelectElement;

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

        this.select.addEventListener("change", (ev : Event)=>{
            const idx = this.select.selectedIndex;
            this.setValue(idx);
            msg(`select ${idx} ${option_texts[idx]}`);
        });
    }

    ui() : UI {
        throw new MyError();
    }
}

export class BooleanProperty extends InputProperty {
    input : CheckBox;

    constructor(widgets : Widget[], name : string, value : boolean){
        super(widgets, name, "checkbox");
        this.input = $checkbox({
            text : name,
            change : async (ev : Event)=>{
                this.BooleanValueChanged();
            }
        });

        this.input.input.checked = value;
    }

    getInput()  : HTMLInputElement {
        return this.input.input;
    }

    BooleanValueChanged() : void {
        this.setValue(this.input.input.checked);
    }

    ui() : UI {
        return this.input;
    }
}

export class ColorProperty extends InputProperty {
    input : InputColor;

    constructor(widgets : Widget[], name : string, value : string){
        super(widgets, name, "color");
        this.input = $input_color({
            text : value
        });
    }

    getInput()  : HTMLInputElement {
        return this.input.input;
    }

    ui() : UI {
        return this.input;
    }
}

export class ImgSelectionProperty extends Property {
    selectionList : SelectionList;

    constructor(widgets : Widget[], name : string, value : number, img_names : string[]){
        super(widgets, name);

        const img_urls = img_names.map(x => `${urlBase}/../plane/images/${x}.png`) as string[];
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
            selectionChanged : (index : number)=>{
                this.setValue(index);
            }
        });
    }

    ui() : UI {
        return this.selectionList;
    }
}

export class ShapesProperty extends Property {

    buttonsUI : UI;

    constructor(widgets : Widget[], name : string, value : MathEntity[]){
        super(widgets, name);

        if(name == "selectedShapes"){

            PropertyState.ShapesProperty__one = this;
        }

        const buttons = value.map(x => makeShapeButton(x, false));
        for(const button of buttons){
            button.button.style.position = "";
        }

        if(buttons.length == 0){
            this.buttonsUI = $label({ text : "" });
        }
        else{
            this.buttonsUI = $grid({
                columns : buttons.map(x => "auto").join(" "),
                children : buttons
            });
        }
    }

    ui() : UI {
        return this.buttonsUI;
    }
}

console.log(`Loaded: property`);

export function deleteShapeEvent(shape : MathEntity, button : HTMLButtonElement){
    button.addEventListener("click", (ev : MouseEvent)=>{
        const ok = confirm("Are you sure to delete this shape?");
        if(ok){
            const idx = ViewState.View__current!.shapes.indexOf(shape);
            if(idx == -1){
                throw new MyError();
            }
            const button = ViewState.Plane__one!.shapes_block.children[idx];
            ViewState.Plane__one!.shapes_block.removeChild(button);

            remove(ViewState.View__current!.shapes, shape);
            shape.delete(new Set<string>());
            ViewState.View__current!.dirty = true;
        }
    });
}

export function appendRow(grid : Grid, nest : number, name : string, value : UI){
    const label = $label({
        text : name
    });

    grid.addChild(label);
    grid.addChild(value);
}

export function makeConstantProperty(grid : Grid, nest : number, name : string, text : string){
    grid.addChild($label({ text : name }));
    grid.addChild($label({ text : text }));
}

export function makeTexProperty(grid : Grid, nest : number, name : string, text : string){
    grid.addChild($label({ text : name }));
    grid.addChild($latex({ text : text }));
}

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

function appendDelete(tbl : HTMLTableElement, shape : MathEntity){
    const all_dependencies = ViewState.View__current!.allShapes().map(x => x.dependencies()).flat();

    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 2;

    const button = document.createElement("button");
    button.innerText = "delete";
    button.style.color = fgColor;
    button.style.backgroundColor = bgColor;

    if(all_dependencies.includes(shape as Shape)){
        button.disabled = true;
    }
    else{

        deleteShapeEvent(shape, button);
    }

    cell.append(button);
    row.append(cell);

    tbl.append(row);
}

export let usedPropertyNames : Set<string>;

export function setUsed_property_names(used_property_names : Set<string>){
    usedPropertyNames = used_property_names;
}

export const lineKindImgNames = [ "line", "half_line_1", "half_line_2", "line_segment" ];

export const propertySettingText = new Map<string, string>([
    [ "angleMark", TT("Set the angle mark.")],
    [ "lineKind" , TT("Set the line kind.")],
    [ "name"     , TT("Set the name.")],
])

export function showProperty(widget : Widget | Widget[], nest : number) : void {
    if(nest == 0){
        setUsed_property_names(new Set<string>());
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
            properties = properties.filter(x => names.includes(x));
        }
    }

    const grid = ViewState.Plane__one!.property_block;
    if(nest == 0){
        grid.clear();
    }

    const constructor_names = unique(widgets.map(x => x.constructor.name));
    for(const constructor_name of constructor_names){
        appendTitle(grid, nest, constructor_name);
    }


    for(const property_name of properties){
        assert(typeof property_name == "string");

        if(usedPropertyNames.has(property_name)){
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

            const angles = widgets.filter(x => isAngle(x)) as Angle[];

            const img_names = range(Angle__numMarks).map(i => `angle_${i}`);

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
            assert(terms.every(x => x instanceof Term));

            const text = terms.map(x => x.tex()).join("\\quad , \\quad");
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
                    showProperty(value, nest + 1);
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

        usedPropertyNames.add(property_name);
    }

    if(appMode == AppMode.play){
        return;
    }

    if(nest == 0 &&  isMathEntity(widget)){
//++++++++++        appendDelete(tbl, widget);
    }

    Layout.root.updateRootLayout();
}

export async function showPropertyDlg(widget : Widget, operation :PropertySetting | undefined) : Promise<void>{
    const basic_names = [ "name", "lineKind", "angleMark"  ]
    const names = widget.getProperties().filter(x => basic_names.includes(x));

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
                const img_names = range(Angle__numMarks).map(i => `angle_${i}`);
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
        content : grid
    });

    dlg.showModal();

    if(PlaybackState.View__isPlayBack){
        if( isPropertySetting(operation)){
            // View.current.addOperation(operation);

            const text = propertySettingText.get(operation.name)!;
            assert(text != undefined);

            const speech = AbstractSpeech.one;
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
                    const buttons = all_buttons.filter(x => x.dataset.property_name == operation.name);
                    item  = buttons.find(x => x.dataset.operation_value == `${operation.value}`)!;
                    assert(item != undefined);
                    await movePointerAndHighlight(item);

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

                    await movePointerToElement(input);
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

        await waitForClick(dlg.html());

        // View.current.addOperation(new EnumSelection(value));
    }

    dlg.close();
}
