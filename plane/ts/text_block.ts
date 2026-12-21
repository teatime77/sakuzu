/**
 * @file plane/ts/text_block.ts
 * @brief 文字編集イベントを接続し、親要素から数式と表示内容を取得する。
 */
import type { Env } from "./env";
import type { App } from "@parser";
import { isAngleEqualityConstraint } from "./constraint";
import { isShapeEquation } from "./deduction/shape_equation";
import type { EquationTextBlockClass, MathEntity, TextBlock } from "./json";
import { showProperty } from "./property";
import { isShape } from "./shape";
/**
 * @brief 文字の選択・編集・ドラッグ入力を接続する。
 * @param env 状態と表示を所有する作図環境。
 * @param caption 図形名などを表示する文字要素。
 */
export function setCaptionEvent(env: Env, caption : TextBlock) : void {
    caption.div.addEventListener("pointerdown", caption.captionPointerdown.bind(caption));
    caption.div.addEventListener("pointermove", caption.captionPointermove.bind(caption));
    caption.div.addEventListener("pointerup", caption.captionPointerup.bind(caption));
    caption.div.addEventListener("click",
        /**
         * @brief clickイベントを受け取り、対応する状態・表示を更新する。
         * @param ev ブラウザーから届いたイベント。
         */
        (ev : MouseEvent)=>{
        showProperty(env, caption, 0);
    });

    caption.div.addEventListener("dblclick",
        /**
         * @brief dblclickイベントを受け取り、対応する状態・表示を更新する。
         * @param ev ブラウザーから届いたイベント。
         */
        (ev : MouseEvent)=>{
        caption.div.contentEditable = "true";
        caption.div.style.cursor = "text";
        caption.div.focus();

    });

    caption.div.addEventListener("blur",
        /**
         * @brief blurイベントを受け取り、対応する状態・表示を更新する。
         * @param ev ブラウザーから届いたイベント。
         */
        (ev : FocusEvent)=>{
        caption.div.contentEditable = "false";
        caption.div.style.cursor = "move";
        caption.text = caption.div.innerText;

        const text_area = env.plane.property_block.div.querySelector<HTMLTextAreaElement>(`[id="${env.domId("text-block-text-area")}"]`);
        if(text_area != null){
            text_area.value = caption.text;
        }
    });
}

/**
 * @brief 親が数式木を持つ種類の要素か調べる。
 * @param x X成分または演算の入力値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isEquationTextBlock(x : MathEntity | undefined) : boolean {
    if(x == undefined){
        return false;
    }

    const guards = [isAngleEqualityConstraint , isShapeEquation];
    return guards.some(
        /**
         * @brief 条件を満たす要素があるか調べるための判定を行う。
         * @param c 変換または判定する値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        c => c(x));
}

/**
 * @brief 文字要素の親が持つ数式木を取得する。
 * @param self 数式表示を所有する要素。
 * @return 取得・生成した演算・関数適用の数式ノード。
 */
export function getEquationOfTextBlock(self : TextBlock) : App | undefined {
    if(isEquationTextBlock(self.parent)){
        return (self.parent as EquationTextBlockClass).equation;
    }

    return undefined;
}

/**
 * @brief 文字要素の明示文または親図形の名前を取得する。
 * @param self 数式表示を所有する要素。
 * @return 取得・生成した文字列。
 */
export function getTextOfTextBlock(self : TextBlock) : string {
    let text = self.text;
    if(text == "" && isShape(self.parent)){
        text = self.parent.name;
    }
    return text;
}

/**
 * @brief 文字・数式表示の共通CSSを一度だけ生成する。
 */
export function makeCssClass(){
    if (document.getElementById("plane-text-styles")) return;
    const styles = [
`.tex_div {
    position: absolute;
    display: inline-block;
    background-color: transparent;
    cursor: move;
    user-select: none;
}`
    ,
`.selectable_tex {
    position: absolute;
    display: inline-block;
    background-color: transparent;
    cursor: pointer;
    user-select: none;
}`
    ];

    const element = document.createElement("style");
    element.id = "plane-text-styles";
    element.textContent = styles.join("\n");
    document.head.append(element);
}

/**
 * @brief 所属画面内の文字・数式表示のDOMを取り除く。
 * @param env 状態と表示を所有する作図環境。
 */
export function removeDiv(env: Env){
    for(const class_name of [ "tex_div", "selectable_tex" ]){
        const tex_divs = Array.from(env.plane.canvas_block.div.getElementsByClassName(class_name)) as HTMLDivElement[];
        tex_divs.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.remove());
    }
}
