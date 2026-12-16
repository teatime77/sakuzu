/**
 * Envに属する数学的要素と文字表示の基底モデル。文字の編集処理はtext_block.tsへ接続する。
 */
import type { Env } from "./env";
import { transpose } from "@algebra";
import type { AbstractSpeech, Readable } from "@i18n";
import { assert, msg, MyError, Reading, Vec2 } from "@i18n";
import type { Highlightable, Term } from "@parser";
import { App, isGreek, operator, RefVar, renderKatexSub } from "@parser";
import { fromXPixScale, fromYPixScale, toXPix, toYPix } from "./canvas_coordinates";
import { ShapeMode } from "./enums";
import { textBlockServices } from "./text_block_context";
import type { EntityJSONProperties, MathEntityJSON } from "./shape_json";
import type { MathGraphWriter } from "./math_storage";
/**
 * クリックしたHTML要素から項IDを探し、対応する数式の項を返す。
 */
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

/**
 * 作図環境に所属し、IDで参照できる表示・編集対象。
 */
export abstract class Widget {
    /**
     * 参照や識別に用いるID。
     */
    id : string;
    /**
     * 図形の依存順序を表す番号。
     */
    order : number = NaN;

    /**
     * Widgetの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** この対象が所属する作図環境。 */ readonly env: Env, obj : any){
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

    /**
     * 属性画面で扱うプロパティ名を返す。
     */
    getProperties(){
        return [ "id", "order" ];
    }


}

/**
 * 作図の数学的要素の基底。表示状態・依存関係・操作順序を持つ。
 */
export abstract class MathEntity extends Widget implements Readable, Highlightable {
    /**
     * この要素の幾何関係を登録した回数。
     */
    setRelationsCount : number = 0;
    /**
     * 画面に表示するかどうか。
     */
    visible : boolean = true;
    /**
     * 現在の選択・強調表示のモード。
     */
    mode : ShapeMode = ShapeMode.none;
    /**
     * ポインターがこの要素に重なっているかどうか。
     */
    isOver : boolean = false;
    /**
     * 再生時の読み上げを省くかどうか。
     */
    mute : boolean = false;
    /**
     * 再生時の表示間隔に掛ける倍率。
     */
    interval : number = 1;

    /**
     * MathEntityの初期状態を、定義に必要な引数と参照から設定する。
     */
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


    /**
     * 属性画面で扱うプロパティ名を返す。
     */
    getProperties(){
        return super.getProperties().concat([
            "mute", "visible", "interval"
        ]);
    }

    /** 対応していない派生クラスを、基底クラスの図形として保存しない。 */
    protected jsonProperties(className: string): EntityJSONProperties {
        if (this.constructor.name !== className) {
            throw new MyError(`図形JSONは未対応です: ${this.constructor.name} (id=${this.id})`);
        }
        return {
            id: this.id,
            ...(Number.isFinite(this.order) ? {order: this.order} : {}),
            ...(!this.visible ? {visible: false} : {}),
            ...(this.mute ? {mute: true} : {}),
            ...(this.interval !== 1 ? {interval: this.interval} : {}),
        };
    }

    /**
     * 未対応の要素を誤って保存しないよう、基底では保存不可の例外を送出する。
     * 数式を含む派生クラスには、getShapeDocumentから文書共通の数式保存器を渡す。
     */
    toJson(_math?: MathGraphWriter): MathEntityJSON {
        throw new MyError(`図形JSONは未対応です: ${this.constructor.name} (id=${this.id})`);
    }

    /**
     * 読み上げに用いる構造を返す。
     */
    abstract reading() : Reading;

    /**
     * この対象と指定文を結び付けた読み上げ構造を生成する。
     */
    textReading(text : string) : Reading {
        return new Reading(this, text, []);
    }

    /**
     * 対象の強調表示を指定した状態へ切り替える。
     */
    highlight(on : boolean) : void {
        if(on){
            this.setMode(ShapeMode.target);
        }
        else{
            this.setMode(ShapeMode.none);
        }
    }

    /**
     * 自身と所有する数学的要素を指定配列へ追加する。
     */
    getAllShapes(shapes : MathEntity[]){
        shapes.push(this);
    }

    /**
     * 再計算や順序設定で先に処理する依存先を返す。
     */
    dependencies() : MathEntity[] {
        return [];
    }

    /**
     * 依存する図形を基に処理順序を設定する。
     */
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

    /**
     * 選択・依存・対象などの表示モードを設定する。
     */
    setMode(mode : ShapeMode){
        this.mode = mode;
        this.env.view!.dirty = true;
    }

    /**
     * 削除済みIDを共有しながら、関連する要素の削除処理を進める。
     */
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

    /**
     * 再生の拡張点。基底では処理しない。
     */
    async play(speech : AbstractSpeech){
    }

    /**
     * 表示切替の拡張点。基底では処理しない。
     */
    show(){
    }

    /**
     * 表示切替の拡張点。基底では処理しない。
     */
    hide(){
    }

    /**
     * この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(){
        this.setRelationsCount++;
    }
}

/**
 * 描画した数式の項と、そのHTML要素・表示矩形の対応。
 */
export class TermRect {
    /**
     * 表示矩形に対応する数式の項。
     */
    term : Term;
    /**
     * 文字や子要素をまとめるspan要素。
     */
    span : HTMLSpanElement;
    /**
     * 数式項の画面上の表示矩形。
     */
    rect : DOMRect;

    /**
     * TermRectの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(term : Term, span : HTMLSpanElement){
        this.term = term;
        this.span = span;
        this.rect = span.getBoundingClientRect();
    }
}

/**
 * 文字ブロック内の項の選択・ドラッグ・キー操作の状態を管理する。
 */
export class TextBlockEvent {
    /**
     * TextBlockEventの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** この対象が所属する作図環境。 */ readonly env: Env) {}

    /**
     * 数式ドラッグの開始時に選んだ項。
     */
    startTerm : Term | undefined;
    /**
     * 現在選択・操作している数式の項。
     */
    term : Term | undefined;
    /**
     * 説明や数式を表示する文字ブロック。
     */
    textBlock : TextBlock | undefined;
    /**
     * ポインターの押下時刻。
     */
    downTime : number = NaN;

    /**
     * 文字ブロックの選択・ドラッグ開始状態を解除する。
     */
    clear(): void {
        this.startTerm = undefined;
        this.term = undefined;
        this.textBlock = undefined;
        this.downTime = NaN;
    }

    /**
     * 数式の項を選択・ドラッグするポインターイベントを登録する。
     */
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

    /**
     * 選択中の項に対する取消・削除などのキー操作を処理する。
     */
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
                    await transpose(root, this.term, div, this.env.createSpeech(), true, false);
                    renderKatexSub(div, root.tex());
                }
            }
            else if(new_idx < parent.args.length){

                this.term.argShift(diff);
                renderKatexSub(div, root.tex());
            }
            else if(new_idx == parent.args.length){
                if(parent.isAdd() && parent.parent != null && parent.parent.isEq() && parent.argIdx() == 0){
                    await transpose(root, this.term, div, this.env.createSpeech(), false, false);
                    renderKatexSub(div, root.tex());
                }
            }
            else{
                msg("can not move.");
            }
        }
    }
}

/**
 * 数式または文字列をDOM上へ表示する数学的要素。
 */
export class TextBlock extends MathEntity {
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
     */
    override toJson(math?: MathGraphWriter): MathEntityJSON {
        const view = this.env.view;
        const equation = this.getEquation();
        const equationDisplay = equation !== undefined && this.text === equation.tex();
        // 個別編集したTeXも、表示用Term.idではなく文書内の数式参照へ置き換えて持ち出す。
        let text = this.text;
        if (equation && !equationDisplay && math) {
            const terms = equation.allTerms();
            text = text.replace(/\\htmlId\{tex-term-(\d+)\}/g, (_, id: string) => {
                const term = terms.find(item => item.id === Number(id));
                if (!term) {
                    throw new MyError(`図形JSON: 文字表示に現在の数式にない項が含まれています (id=${this.id})`);
                }
                return `\\htmlId{tex-term-ref-${math.reference(term)}}`;
            });
        }
        const left = Number.parseFloat(this.div.style.left) - view.canvas.offsetLeft;
        const top = Number.parseFloat(this.div.style.top) - view.canvas.offsetTop;
        const rotation = /^rotate\(([-+\d.eE]+)deg\)$/.exec(this.div.style.transform);
        return {
            ...this.jsonProperties("TextBlock"),
            className: "TextBlock",
            text: equationDisplay ? "" : text,
            ...(equation ? {equationDisplay} : {}),
            isTex: this.isTex,
            offset: {x: this.offset.x, y: this.offset.y},
            position: {x: view.min.x + view.fromXPixScale(left) - this.offset.x, y: view.max.y - view.fromYPixScale(top) - this.offset.y},
            ...(this.parent ? {parent: this.parent.id} : {}),
            ...(rotation ? {rotation: Number(rotation[1])} : {}),
        };
    }

    /**
     * この対象を含む親への参照。
     */
    parent : MathEntity | undefined;
    /**
     * 表示または処理の対象となる文字列。
     */
    text  : string;
    /**
     * 文字列をTeXとして描画するかどうか。
     */
    isTex : boolean;
    /**
     * 表示に用いるdiv要素。
     */
    div   : HTMLDivElement;

    /**
     * 基準位置からの相対変位。
     */
    offset : Vec2 = new Vec2(0, 0);
    /**
     * 数式の各項と表示矩形の対応一覧。
     */
    termRects : TermRect[] = [];

    /**
     * TextBlockの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * この対象を含む親への参照。
         */
        parent? : MathEntity,
        /**
         * 表示または処理の対象となる文字列。
         */
        text : string,
        /**
         * 文字列をTeXとして描画するかどうか。
         */
        isTex : boolean,
        /**
         * 基準位置からの相対変位。
         */
        offset : Vec2 }){
        super(env, obj);
        this.parent = obj.parent;
        this.text  = obj.text;
        this.isTex = obj.isTex;
        this.offset = obj.offset;

        this.div   = document.createElement("div");
        if(this.getEquation() != undefined){

            this.div.className = "selectable_tex";
            this.div.addEventListener("click", this.texClick.bind(this));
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

    /**
     * 接続済みの文字サービスから表示元の数式を取得する。
     */
    getEquation() : App | undefined {
        return textBlockServices.getEquationOfTextBlock(this);
    }


    /**
     * 属性画面で扱うプロパティ名を返す。
     */
    getProperties(){
        return super.getProperties().concat([
            "text", "isTex", "offset"
        ]);
    }

    /**
     * クリック位置を含む変数参照の表示矩形を探す。
     */
    getClickedTermRect(x : number, y : number) : TermRect {
        this.termRects.forEach(x => x.span.style.backgroundColor = "transparent");

        const refvar_rects = this.termRects.filter(x => x.term instanceof RefVar);
        for(const term_rect of refvar_rects){
            const rect = term_rect.rect;

            if(rect.left <= x && x < rect.right && rect.top <= y && y < rect.bottom){
                return term_rect;
            }
        }

        throw new MyError();
    }

    /**
     * イベントの伝播を止め、文字サービスへ数式クリックを渡す。
     */
    async texClick(ev : MouseEvent) : Promise<void> {
        ev.stopPropagation();

        textBlockServices.texClickOfTextBlock(this.env, this, ev);
    }

    /**
     * 文字列またはTeXを描画し直し、項とHTML要素の対応を更新する。
     */
    updateTextDiv(){
        let text = textBlockServices.getTextOfTextBlock(this);

        if(this.isTex){

            if(isGreek(text)){
                text = `\\${text}`;
            }

            renderKatexSub(this.div, text);

            if(this.getEquation() != undefined){
                const terms = this.getEquation()!.allTerms();
                const tex_spans = Array.from(this.div.getElementsByClassName("enclosing")) as HTMLSpanElement[];
                this.termRects = [];

                const id_offset = "tex-term-".length;
                for(const span of tex_spans){
                    const id = parseInt(span.id.substring(id_offset));
                    const term = terms.find(x => x.id == id)!;
                    assert(term != undefined);
                    this.termRects.push(new TermRect(term, span));
                }
            }
        }
        else{

            this.div.innerText = text;
        }
    }

    /**
     * 可視状態を反映する。編集モードでは不可視の文字を灰色で表示する。
     */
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

    /**
     * 対象を画面に表示する。
     */
    show(){
        this.div.style.display = "";
    }

    /**
     * 対象を画面から非表示にする。
     */
    hide(){
        this.div.style.display = "none";
    }

    /**
     * TeX描画を使うかを変更し、表示内容を更新する。
     */
    setIsTex(is_tex : boolean){
        this.isTex = is_tex;
        this.updateTextDiv();
    }

    /**
     * 指定した作図座標とオフセットからDOM上の位置を設定する。
     */
    setTextPosition(x : number, y : number){
        this.div.style.left = `${this.env.view!.canvas.offsetLeft + toXPix(this.env, x + this.offset.x)}px`;
        this.div.style.top  = `${this.env.view!.canvas.offsetTop  + toYPix(this.env, y + this.offset.y)}px`;
    }

    /**
     * 保持するオフセットを作図座標としてDOM上の位置へ反映する。
     */
    updateTextPosition(){
        this.div.style.left = `${this.env.view!.canvas.offsetLeft + toXPix(this.env, this.offset.x)}px`;
        this.div.style.top  = `${this.env.view!.canvas.offsetTop  + toYPix(this.env, this.offset.y)}px`;
    }

    /**
     * 文字ブロックのCSS回転を度単位で設定する。
     */
    setRotation(degree : number){
        this.div.style.transform = `rotate(${degree}deg)`;
    }

    /**
     * 表示要素の幅と高さをピクセルで返す。
     */
    getSize() : [number, number] {
        return [ this.div.offsetWidth, this.div.offsetHeight ];
    }

    /**
     * ポインターを捕捉し、この文字ブロックのドラッグを開始する。
     */
    captionPointerdown(event : PointerEvent){
        this.div.setPointerCapture(event.pointerId);
        setCapturedShape(this.env, this);
    }

    /**
     * 捕捉中だけ相対移動をオフセットとDOMの位置へ反映する。
     */
    captionPointermove(event : PointerEvent){
        if(this.env.capturedShape != this){
            return;
        }

        this.offset.x += fromXPixScale(this.env, event.movementX);
        this.offset.y -= fromYPixScale(this.env, event.movementY);

        this.div.style.left = `${this.div.offsetLeft + event.movementX}px`;
        this.div.style.top  = `${this.div.offsetTop  + event.movementY}px`;
    }

    /**
     * ポインター捕捉を解除してドラッグを終了する。
     */
    captionPointerup(event : PointerEvent){
        this.div.releasePointerCapture(event.pointerId);
        setCapturedShape(this.env, undefined);
    }

    /**
     * 読み上げに用いる構造を返す。
     */
    reading() : Reading {
        // msg(`empty reading:${this.constructor.name}`);
        return new Reading(this, "", []);
    }

    /**
     * 削除済みIDを共有しながら、関連する要素の削除処理を進める。
     */
    delete(deleted : Set<string>){
        if(deleted.has(this.id)){
            return;
        }
        super.delete(deleted);

        this.div.remove();
    }
}

console.log(`Loaded: json`);

/**
 * 対象がTextBlockのインスタンスかを判定する。
 */
export function isTextBlock(obj : any) : obj is TextBlock {
    return obj instanceof TextBlock;
}

/**
 * 対象がWidgetのインスタンスかを判定する。
 */
export function isWidget(obj : any) : obj is Widget {
    return obj instanceof Widget;
}

/**
 * 対象がMathEntityのインスタンスかを判定する。
 */
export function isMathEntity(obj : any) : obj is MathEntity {
    return obj instanceof MathEntity;
}

/**
 * この作図でドラッグ中の要素を設定・解除する。
 */
export function setCapturedShape(env: Env, captured_shape : MathEntity | undefined){
    env.capturedShape = captured_shape;
}
