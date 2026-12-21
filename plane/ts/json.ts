import type { Env } from "./env";
import { transpose } from "@algebra";
import type { AbstractSpeech, Readable } from "@i18n";
import { assert, msg, MyError, Reading, Vec2 } from "@i18n";
import type { Highlightable, Term } from "@parser";
import { App, isGreek, operator, renderKatexSub } from "@parser";
import { fromXPixScale, fromYPixScale, toXPix, toYPix } from "./canvas_coordinates";
import { ShapeMode } from "./enums";
import { textBlockServices } from "./text_block_context";
function getTermFromPointerEvent(ev : PointerEvent, app : App) : Term | undefined {
    const terms = app.allTerms();

    let ele : HTMLElement | null = ev.target as HTMLElement;
    for(; ele != null; ele = ele.parentElement){
        if(ele.id.startsWith("tex-term-")){

            const id_offset = "tex-term-".length;
            const id = parseInt(ele.id.substring(id_offset));
            const term = terms.find(x => x.id == id)!;
            if(term == undefined){
                msg(`get-Term-From-Pointer-Event:no term id:[${id}]`)
                return undefined;
            }

            return term;
        }
    }

    throw new MyError();
}

export abstract class Widget {
    id : string;
    order : number = NaN;

    constructor(readonly env: Env, obj : any){
        if (env.disposed) throw new MyError("This drawing environment is closed.");
        if(obj.id != undefined){

            this.id = `${obj.id}`;
            env.entity.Widget__maxId = Math.max(env.entity.Widget__maxId, obj.id);

        }
        else{
            this.id = `${++env.entity.Widget__maxId}`;
        }
        assert(!env.idMap.has(this.id));
        env.idMap.set(this.id, this);
    }

    getProperties(){
        return [ "id", "order" ];
    }


}

export abstract class MathEntity extends Widget implements Readable, Highlightable {
    setRelationsCount : number = 0;
    visible : boolean = true;
    mode : ShapeMode = ShapeMode.none;
    isOver : boolean = false;
    mute : boolean = false;
    interval : number = 1;

    constructor(env: Env, obj : any){
        super(env, obj);

        if(obj.visible != undefined && !obj.visible){
            this.visible = false;
        }

        if(obj.mute != undefined){
            this.mute = obj.mute;
        }

        if(obj.interval != undefined){
            this.interval = obj.interval;
        }

        if(env.view != undefined){

            env.view!.dirty = true;
        }
    }


    getProperties(){
        return super.getProperties().concat([
            "mute", "visible", "interval"
        ]);
    }

    abstract reading() : Reading;

    textReading(text : string) : Reading {
        return new Reading(this, text, []);
    }

    highlight(on : boolean) : void {
        if(on){
            this.setMode(ShapeMode.target);
        }
        else{
            this.setMode(ShapeMode.none);
        }
    }

    getAllShapes(shapes : MathEntity[]){
        shapes.push(this);
    }

    dependencies() : MathEntity[] {
        return [];
    }

    setOrder(){
        if(this.env.entity.MathEntity__orderSet.has(this)){
            assert(!isNaN(this.order));
            return;
        }
        for(const dep of this.dependencies()){
            dep.setOrder();
        }

        assert(!this.env.entity.MathEntity__orderSet.has(this));
        this.order = this.env.entity.MathEntity__orderSet.size;
        this.env.entity.MathEntity__orderSet.add(this);
    }

    setMode(mode : ShapeMode){
        this.mode = mode;
        this.env.view!.dirty = true;
    }

    delete(deleted : Set<string>){
        if(deleted.has(this.id)){
            return;
        }
        deleted.add(this.id);

        for(const val of Object.values(this)){
            if(val instanceof MathEntity){
                val.delete(deleted);
            }
        }
    }

    async play(speech : AbstractSpeech){
    }

    show(){
    }

    hide(){
    }

    setRelations(){
        this.setRelationsCount++;
    }
}

export class TextBlockEvent {
    constructor(readonly env: Env) {}

    startTerm : Term | undefined;
    term : Term | undefined;
    textBlock : TextBlock | undefined;
    downTime : number = NaN;

    clear(): void {
        this.startTerm = undefined;
        this.term = undefined;
        this.textBlock = undefined;
        this.downTime = NaN;
    }

    setTextBlockEvent(textBlock : TextBlock){
        textBlock.div.addEventListener("pointerdown", (ev : PointerEvent)=>{
            if(this.textBlock != textBlock){

                this.textBlock = textBlock;
            }

            if(textBlock.getEquation() == undefined){
                msg(`pointer-down:no app`);
                return;
            }

            this.term = getTermFromPointerEvent(ev, textBlock.getEquation()!);
            if(this.term == undefined){

                msg(`pointer-down: no term`);
            }
            else{

                this.downTime = Date.now();
                msg(`pointer-down:${this.term.str()}`);
            }
        });

        textBlock.div.addEventListener("pointerup", (ev : PointerEvent)=>{
            if(this.term != undefined && this.textBlock == textBlock){
                const elapsed_time = Date.now() - this.downTime;
                msg(`pointer-up:${elapsed_time} ${this.term.str()}`);

                if(this.startTerm == this.term){
                    this.startTerm = undefined;
                }

                this.term.colorName = (elapsed_time < 500 ? "blue" : "red");
                const root = this.term.getRoot();

                if(elapsed_time < 500){

                    if(this.startTerm != undefined){
                        const parent = this.startTerm.parent as App;
                        if(parent != null && this.term.parent == parent && (parent.isAdd() || parent.isMul())){
                            let idx1 = this.startTerm.argIdx();
                            let idx2 = this.term.argIdx();
                            if(idx2 < idx1){
                                [idx1, idx2] = [idx2, idx1];
                            }

                            const args = parent.args.slice(idx1, idx2 + 1);
                            const app = new App(operator(parent.fncName), args);
                            app.colorName = "red";
                            parent.args.splice(idx1, (idx2 + 1 - idx1));
                            parent.insArg(app, idx1);

                            this.term = app;
                        }
                    }
                }
                else{

                    this.startTerm = this.term;
                    this.term = undefined;
                }

                renderKatexSub(this.textBlock.div, root.tex());
            }
        });

        textBlock.div.addEventListener("contextmenu", (ev : MouseEvent)=>{
            msg("text-Block-context-menu");
            ev.stopPropagation();
            ev.preventDefault();
        });
    }

    async keyDown(ev : KeyboardEvent){
        if(this.term == undefined || this.textBlock == undefined){
            return;
        }
        const div = this.textBlock.div;

        if (ev.key === "Escape"){
            const root = this.term.getRoot();
            root.allTerms().forEach(x => x.colorName = undefined);
            renderKatexSub(div, root.tex());

            this.startTerm = undefined;
            this.term = undefined;
            this.textBlock = undefined;
            return;
        }

        const parent = this.term.parent;
        if(parent != null && (parent.isAdd() || parent.isMul())){
            msg(`key-down:${ev.key}`);

            let diff : number;
            if(ev.key == "ArrowRight"){
                diff = 1;
            }
            else if(ev.key == "ArrowLeft"){
                diff = -1;
            }
            else{
                return;
            }

            const new_idx = this.term.argIdx() + diff;
            const root = this.term.getRoot();
            if(new_idx == -1){
                if(parent.isAdd() && parent.parent != null && parent.parent.isEq() && 0 < parent.argIdx()){
                    await transpose(root, this.term, true);
                    renderKatexSub(div, root.tex());
                }
            }
            else if(new_idx < parent.args.length){

                this.term.argShift(diff);
                renderKatexSub(div, root.tex());
            }
            else if(new_idx == parent.args.length){
                if(parent.isAdd() && parent.parent != null && parent.parent.isEq() && parent.argIdx() == 0){
                    await transpose(root, this.term, false);
                    renderKatexSub(div, root.tex());
                }
            }
            else{
                msg("can not move.");
            }
        }
    }
}

export class TextBlock extends MathEntity {
    parent : MathEntity | undefined;
    text  : string;
    isTex : boolean;
    div   : HTMLDivElement;

    offset : Vec2 = new Vec2(0, 0);

    constructor(env: Env, obj : { parent? : MathEntity, text : string, isTex : boolean, offset : Vec2 }){
        super(env, obj);
        this.parent = obj.parent;
        this.text  = obj.text;
        this.isTex = obj.isTex;
        this.offset = obj.offset;

        this.div   = document.createElement("div");
        if(this.getEquation() != undefined){

            this.div.className = "selectable_tex";
            this.div.addEventListener("click", ev => ev.stopPropagation());
        }
        else{

            this.div.className = "tex_div";
        }
        this.div.style.fontSize = "x-large";

        this.setVisible(this.visible);

        env.view!.canvas.parentElement!.append(this.div);

        if(this.getEquation() == undefined){

            textBlockServices.setCaptionEvent(env, this);
        }

        this.updateTextPosition();

        env.textBlockEvent.setTextBlockEvent(this);
    }

    getEquation() : App | undefined {
        return textBlockServices.getEquationOfTextBlock(this);
    }


    getProperties(){
        return super.getProperties().concat([
            "text", "isTex", "offset"
        ]);
    }

    updateTextDiv(){
        let text = textBlockServices.getTextOfTextBlock(this);

        if(this.isTex){

            if(isGreek(text)){
                text = `\\${text}`;
            }

            renderKatexSub(this.div, text);
        }
        else{

            this.div.innerText = text;
        }
    }

    setVisible(visible : boolean){
        this.visible = visible;

        if(this.visible){
            this.div.style.color = "";
            this.div.style.display = "";
        }
        else{
            if(this.env.plane!.editMode){

                this.div.style.color = "gray";
            }
            else{
                this.div.style.display = "none";
            }
        }
    }

    show(){
        this.div.style.display = "";
    }

    hide(){
        this.div.style.display = "none";
    }

    setIsTex(is_tex : boolean){
        this.isTex = is_tex;
        this.updateTextDiv();
    }

    setTextPosition(x : number, y : number){
        this.div.style.left = `${this.env.view!.canvas.offsetLeft + toXPix(this.env, x + this.offset.x)}px`;
        this.div.style.top  = `${this.env.view!.canvas.offsetTop  + toYPix(this.env, y + this.offset.y)}px`;
    }

    updateTextPosition(){
        this.div.style.left = `${this.env.view!.canvas.offsetLeft + toXPix(this.env, this.offset.x)}px`;
        this.div.style.top  = `${this.env.view!.canvas.offsetTop  + toYPix(this.env, this.offset.y)}px`;
    }

    setRotation(degree : number){
        this.div.style.transform = `rotate(${degree}deg)`;
    }

    getSize() : [number, number] {
        return [ this.div.offsetWidth, this.div.offsetHeight ];
    }

    captionPointerdown(event : PointerEvent){
        this.div.setPointerCapture(event.pointerId);
        setCapturedShape(this.env, this);
    }

    captionPointermove(event : PointerEvent){
        if(this.env.capturedShape != this){
            return;
        }

        this.offset.x += fromXPixScale(this.env, event.movementX);
        this.offset.y -= fromYPixScale(this.env, event.movementY);

        this.div.style.left = `${this.div.offsetLeft + event.movementX}px`;
        this.div.style.top  = `${this.div.offsetTop  + event.movementY}px`;
    }

    captionPointerup(event : PointerEvent){
        this.div.releasePointerCapture(event.pointerId);
        setCapturedShape(this.env, undefined);
    }

    reading() : Reading {
        // msg(`empty reading:${this.constructor.name}`);
        return new Reading(this, "", []);
    }

    delete(deleted : Set<string>){
        if(deleted.has(this.id)){
            return;
        }
        super.delete(deleted);

        this.div.remove();
    }
}

console.log(`Loaded: json`);

export function isTextBlock(obj : any) : obj is TextBlock {
    return obj instanceof TextBlock;
}

export function isWidget(obj : any) : obj is Widget {
    return obj instanceof Widget;
}

export function isMathEntity(obj : any) : obj is MathEntity {
    return obj instanceof MathEntity;
}

export function setCapturedShape(env: Env, captured_shape : MathEntity | undefined){
    env.capturedShape = captured_shape;
}
