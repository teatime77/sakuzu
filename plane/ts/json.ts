/**
 * @file plane/ts/json.ts
 * @brief 作図要素の識別子・共通属性と、文字表示・数式の直接操作を管理する。
 */
import type { Env } from "./env";
import { transpose } from "@algebra";
import type { AbstractSpeech, Readable } from "@i18n";
import { assert, msg, MyError, Reading, Vec2 } from "@i18n";
import type { Highlightable, Term } from "@parser";
import { App, isGreek, operator, renderKatexSub } from "@parser";
import type { AngleEqualityConstraint } from "./constraint";
import type { ShapeEquation } from "./deduction/shape_equation";
import { ShapeMode } from "./enums";

/**
 * @brief 文字表示から画面機能を呼ぶ接続契約を表す。
 * @details TextBlockから画面操作へ接続する。実装は起動時に登録する。
 */
export interface TextBlockServices {
    /**
     * @brief 文字の選択・編集・ドラッグ入力を接続する。
     * @param env 状態と表示を所有する作図環境。
     * @param caption 図形名などを表示する文字要素。
     */
    setCaptionEvent(env: Env, caption: TextBlock): void;
    /**
     * @brief 文字要素の親が持つ数式木を取得する。
     * @param self 数式表示を所有する要素。
     * @return 取得・生成した演算・関数適用の数式ノード。
     */
    getEquationOfTextBlock(self: TextBlock): App | undefined;
    /**
     * @brief 文字要素の明示文または親図形の名前を取得する。
     * @param self 数式表示を所有する要素。
     * @return 取得・生成した文字列。
     */
    getTextOfTextBlock(self: TextBlock): string;
}

/**
 * @brief bootstrap.tsが接続する文字表示からの画面操作。
 */
export let textBlockServices: TextBlockServices;

/**
 * @brief 文字表示から画面機能を呼ぶ接続口を登録する。
 * @param services 上位モジュールから接続する呼出先。
 */
export function setTextBlockServices(services: TextBlockServices): void {
    textBlockServices = services;
}
/**
 * @brief DOMの項IDをたどって数式木内の選択項を取得する。
 * @param ev ブラウザーから届いたイベント。
 * @param app 演算・関数適用の数式ノード。
 * @return 取得・生成した数式の項。
 */
function getTermFromPointerEvent(ev : PointerEvent, app : App) : Term | undefined {
    const terms = app.allTerms();

    let ele : HTMLElement | null = ev.target as HTMLElement;
    for(; ele != null; ele = ele.parentElement){
        if(ele.id.startsWith("tex-term-")){

            const id_offset = "tex-term-".length;
            const id = parseInt(ele.id.substring(id_offset));
            const term = terms.find(
                /**
                 * @brief 検索対象の要素が条件を満たすか調べる。
                 * @param x X成分または演算の入力値。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x.id == id)!;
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
 * @brief 所属Envと識別子を持つ要素を表す。
 */
export abstract class Widget {
    /**
     * @brief 対象を識別するID。
     */
    id : string;
    /**
     * @brief 依存先より後に再計算するための順序番号。
     */
    order : number = NaN;

    /**
     * @brief 所属Envと識別子を持つ要素を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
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

    /**
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return 取得・生成した文字列の配列。
     */
    getProperties(){
        return [ "id", "order" ];
    }


}

/**
 * @brief 表示と再計算の対象となる作図要素を表す。
 */
export abstract class MathEntity extends Widget implements Readable, Highlightable {
    /**
     * @brief 関係登録を実行した回数。
     */
    setRelationsCount : number = 0;
    /**
     * @brief 表示対象であればtrue。
     */
    visible : boolean = true;
    /**
     * @brief 通常表示または強調表示の状態。
     */
    mode : ShapeMode = ShapeMode.none;
    /**
     * @brief 現在ポインターが近くにある状態。
     */
    isOver : boolean = false;
    /**
     * @brief この要素の説明を発話しない指定。
     */
    mute : boolean = false;
    /**
     * @brief 再生時にこの要素の後で待つ時間。単位は秒。
     */
    interval : number = 1;

    /**
     * @brief 表示と再計算の対象となる作図要素を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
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
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return 取得・生成した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "mute", "visible", "interval"
        ]);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    abstract reading() : Reading;

    /**
     * @brief 指定文をこの要素に対応付けた読み上げ文にする。
     * @param text 表示・解析・読み上げに使う文字列。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    textReading(text : string) : Reading {
        return new Reading(this, text, []);
    }

    /**
     * @brief 指定した文字位置または選択状態に対応する表示を強調する。
     * @param on 強調または機能を有効にする指定。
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
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        shapes.push(this);
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return [];
    }

    /**
     * @brief 依存先より後になる再計算順序を割り当てる。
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
     * @brief 表示上の強調状態を変更する。
     * @param mode 設定または実行するモード。
     */
    setMode(mode : ShapeMode){
        this.mode = mode;
        this.env.view!.dirty = true;
    }

    /**
     * @brief 既に処理した識別子の集合を使い、要素と関連表示を除去する。
     * @param deleted 消去した要素を記録する集合。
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
     * @brief 派生要素が再生時の動作を実装するための既定処理ための拡張点を提供する。既定では何もしない。
     * @param speech 説明の読み上げに使う音声。
     */
    async play(speech : AbstractSpeech){
    }

    /**
     * @brief この要素に対応する表示を見える状態にするための拡張点を提供する。既定では何もしない。
     */
    show(){
    }

    /**
     * @brief この要素に対応する表示を隠すための拡張点を提供する。既定では何もしない。
     */
    hide(){
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(){
        this.setRelationsCount++;
    }
}

/**
 * @brief 数式の直接選択と項移動の入力状態を表す。
 */
export class TextBlockEvent {
    /**
     * @brief 数式の直接選択と項移動の入力状態を初期化する。
     * @param env 状態と表示を所有する作図環境。
     */
    constructor(readonly env: Env) {}

    /**
     * @brief 直接操作を開始した項。
     */
    startTerm : Term | undefined;
    /**
     * @brief 現在選択されている数式の項。
     */
    term : Term | undefined;
    /**
     * @brief 数式または文章を表示する文字要素。
     */
    textBlock : TextBlock | undefined;
    /**
     * @brief ポインターを押した時刻。
     */
    downTime : number = NaN;

    /**
     * @brief 保持する要素または入力途中の状態を空にする。
     */
    clear(): void {
        this.startTerm = undefined;
        this.term = undefined;
        this.textBlock = undefined;
        this.downTime = NaN;
    }

    /**
     * @brief 数式の短押し・長押し・コンテキストメニューの入力を接続する。
     * @param textBlock 対象の文字・数式表示。
     */
    setTextBlockEvent(textBlock : TextBlock){
        textBlock.div.addEventListener("pointerdown",
            /**
             * @brief pointerdownイベントを受け取り、対応する状態・表示を更新する。
             * @param ev ブラウザーから届いたイベント。
             */
            (ev : PointerEvent)=>{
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

        textBlock.div.addEventListener("pointerup",
            /**
             * @brief pointerupイベントを受け取り、対応する状態・表示を更新する。
             * @param ev ブラウザーから届いたイベント。
             */
            (ev : PointerEvent)=>{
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

        textBlock.div.addEventListener("contextmenu",
            /**
             * @brief contextmenuイベントを受け取り、対応する状態・表示を更新する。
             * @param ev ブラウザーから届いたイベント。
             */
            (ev : MouseEvent)=>{
            msg("text-Block-context-menu");
            ev.stopPropagation();
            ev.preventDefault();
        });
    }

    /**
     * @brief 選択中の項に対して解除・左右移動・端での移項を行う。
     * @param ev ブラウザーから届いたイベント。
     */
    async keyDown(ev : KeyboardEvent){
        if(this.term == undefined || this.textBlock == undefined){
            return;
        }
        const div = this.textBlock.div;

        if (ev.key === "Escape"){
            const root = this.term.getRoot();
            root.allTerms().forEach(
                /**
                 * @brief 各要素へ表示・状態の更新を適用する。
                 * @param x X成分または演算の入力値。
                 */
                x => x.colorName = undefined);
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

/**
 * @brief DOM上の文字・数式表示を表す。
 */
export class TextBlock extends MathEntity {
    /**
     * @brief 所属する親要素。
     */
    parent : MathEntity | undefined;
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text  : string;
    /**
     * @brief 文字列をTeXとして描画する指定。
     */
    isTex : boolean;
    /**
     * @brief 部品の外枠となるdiv要素。
     */
    div   : HTMLDivElement;

    /**
     * @brief 基準位置からの表示のずれ。
     */
    offset : Vec2 = new Vec2(0, 0);

    /**
     * @brief DOM上の文字・数式表示を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 所属する親要素。
         */
        parent? : MathEntity,
        /**
         * @brief 表示・解析・読み上げに使う文字列。
         */
        text : string,
        /**
         * @brief 文字列をTeXとして描画する指定。
         */
        isTex : boolean,
        /**
         * @brief 基準位置からの表示のずれ。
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
            this.div.addEventListener("click",
                /**
                 * @brief clickイベントを受け取り、対応する状態・表示を更新する。
                 * @param ev ブラウザーから届いたイベント。
                 */
                ev => ev.stopPropagation());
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
     * @brief 親要素が持つ数式木を取得する。
     * @return 取得・生成した演算・関数適用の数式ノード。
     */
    getEquation() : App | undefined {
        return textBlockServices.getEquationOfTextBlock(this);
    }


    /**
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return 取得・生成した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "text", "isTex", "offset"
        ]);
    }

    /**
     * @brief 現在の文字内容とTeX指定をDOMへ反映する。
     */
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

    /**
     * @brief 表示属性と編集状態に従ってDOMの表示方法を更新する。
     * @param visible 表示する場合はtrue。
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
     * @brief TeX表示の有効・無効を切り替える。
     * @param is_tex TeXとして描画する場合はtrue。
     */
    setIsTex(is_tex : boolean){
        this.isTex = is_tex;
        this.updateTextDiv();
    }

    /**
     * @brief 文字表示の配置座標を指定する。
     * @param x X成分または演算の入力値。
     * @param y Y成分または演算の入力値。
     */
    setTextPosition(x : number, y : number){
        this.div.style.left = `${this.env.view!.canvas.offsetLeft + this.env.view!.toXPix(x + this.offset.x)}px`;
        this.div.style.top  = `${this.env.view!.canvas.offsetTop  + this.env.view!.toYPix(y + this.offset.y)}px`;
    }

    /**
     * @brief 作図座標の位置を文字DOMの表示位置へ反映する。
     */
    updateTextPosition(){
        this.div.style.left = `${this.env.view!.canvas.offsetLeft + this.env.view!.toXPix(this.offset.x)}px`;
        this.div.style.top  = `${this.env.view!.canvas.offsetTop  + this.env.view!.toYPix(this.offset.y)}px`;
    }

    /**
     * @brief 文字DOMの回転角を設定する。
     * @param degree 回転角。単位は度。
     */
    setRotation(degree : number){
        this.div.style.transform = `rotate(${degree}deg)`;
    }

    /**
     * @brief DOMの表示寸法を取得する。
     * @return 宣言した順に結果を並べた組。
     */
    getSize() : [number, number] {
        return [ this.div.offsetWidth, this.div.offsetHeight ];
    }

    /**
     * @brief 付随文字のドラッグ開始位置を保持する。
     * @param event 通知された入力イベント。
     */
    captionPointerdown(event : PointerEvent){
        this.div.setPointerCapture(event.pointerId);
        setCapturedShape(this.env, this);
    }

    /**
     * @brief ドラッグ変位を付随文字の配置へ反映する。
     * @param event 通知された入力イベント。
     */
    captionPointermove(event : PointerEvent){
        if(this.env.capturedShape != this){
            return;
        }

        this.offset.x += this.env.view!.fromXPixScale(event.movementX);
        this.offset.y -= this.env.view!.fromYPixScale(event.movementY);

        this.div.style.left = `${this.div.offsetLeft + event.movementX}px`;
        this.div.style.top  = `${this.div.offsetTop  + event.movementY}px`;
    }

    /**
     * @brief 付随文字のドラッグ状態とポインター捕捉を解除する。
     * @param event 通知された入力イベント。
     */
    captionPointerup(event : PointerEvent){
        this.div.releasePointerCapture(event.pointerId);
        setCapturedShape(this.env, undefined);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading() : Reading {
        // msg(`empty reading:${this.constructor.name}`);
        return new Reading(this, "", []);
    }

    /**
     * @brief 既に処理した識別子の集合を使い、要素と関連表示を除去する。
     * @param deleted 消去した要素を記録する集合。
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
 * @brief 対象がDOM上の文字・数式表示かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isTextBlock(obj : any) : obj is TextBlock {
    return obj instanceof TextBlock;
}

/**
 * @brief 対象が所属Envと識別子を持つ要素かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isWidget(obj : any) : obj is Widget {
    return obj instanceof Widget;
}

/**
 * @brief 対象が表示と再計算の対象となる作図要素かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isMathEntity(obj : any) : obj is MathEntity {
    return obj instanceof MathEntity;
}

/**
 * @brief ドラッグ中の作図要素を所属Envへ設定する。
 * @param env 状態と表示を所有する作図環境。
 * @param captured_shape 再生ポインターが追う対象。
 */
export function setCapturedShape(env: Env, captured_shape : MathEntity | undefined){
    env.capturedShape = captured_shape;
}

/**
 * @brief 数式表示の親となる要素の型を表す。
 */
export type EquationTextBlockClass = AngleEqualityConstraint | ShapeEquation;

/**
 * @brief 数式と文字表示を持つ要素の契約を表す。
 */
export interface EquationTextBlock {
    /**
     * @brief 図形に対応する等式の数式木。
     */
    equation  : App;
    /**
     * @brief 数式または文章を表示する文字要素。
     */
    textBlock : TextBlock;
}

/**
 * @brief 数式のTeX文字表示を生成し、所属Viewの次の配置位置を進める。
 * @param env 状態と表示を所有する作図環境。
 * @param parent 所属する親要素。
 * @param equation 図形に対応する等式の数式木。
 * @return 取得・生成したDOM上の文字・数式表示。
 */
export function makeEquationTextBlock(env: Env, parent : EquationTextBlockClass, equation : App) : TextBlock {
    const view = env.view!;

    const text_block = new TextBlock(env,  {
        parent,
        text : equation.tex(),
        isTex : true,
        offset : Vec2.zero(),
    });

    text_block.setTextPosition(view.textBase.x, view.textBase.y);
    text_block.updateTextDiv();

    const rect = text_block.div.children[0].getBoundingClientRect();
    view.textBase.y -= view.fromYPixScale(rect.height + 10);

    return text_block;
}
