/**
 * 文字ブロックのモデルに、数式の選択と名前のドラッグ操作を接続する。
 */
import type { Env } from "./env";
/** 文字・数式の編集イベントと、親要素からの表示内容の取得。 */
import type { App } from "@parser";
import { isAngleEqualityConstraint } from "./constraint";
import { isExprTransform } from "./deduction/expr_transform";
import { isShapeEquation } from "./deduction/shape_equation";
import { EquationProposition } from "./deduction/proposition";
import type { EquationTextBlockClass } from "./equation_text";
import type { MathEntity, TextBlock } from "./json";
import { makeClickTerm } from "./operation";
import { showProperty } from "./property";
import { isShape } from "./shape";
import { isAssumption } from "./statement";
import { isExprTransformBuilder } from "./tool";
/**
 * 名前の文字ブロックへドラッグ操作のイベントを登録する。
 */
export function setCaptionEvent(env: Env, caption : TextBlock) : void {
    caption.div.addEventListener("pointerdown", caption.captionPointerdown.bind(caption));
    caption.div.addEventListener("pointermove", caption.captionPointermove.bind(caption));
    caption.div.addEventListener("pointerup", caption.captionPointerup.bind(caption));
    caption.div.addEventListener("click", (ev : MouseEvent)=>{
        showProperty(env, caption, 0);
    });

    caption.div.addEventListener("dblclick", (ev : MouseEvent)=>{
        caption.div.contentEditable = "true";
        caption.div.style.cursor = "text";
        caption.div.focus();

    });

    caption.div.addEventListener("blur", (ev : FocusEvent)=>{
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
 * 文字ブロック付き数式に対応する型かを判定する。
 */
export function isEquationTextBlock(x : MathEntity | undefined) : boolean {
    if(x == undefined){
        return false;
    }

    if (x instanceof EquationProposition) {
        return true;
    }
    const guards = [isAngleEqualityConstraint , isAssumption , isExprTransform , isShapeEquation];
    return guards.some(c => c(x));
}

/**
 * 文字ブロックの親が対応する数式要素なら、その式を返す。
 */
export function getEquationOfTextBlock(self : TextBlock) : App | undefined {
    if(isEquationTextBlock(self.parent)){
        return (self.parent as EquationTextBlockClass).equation;
    }

    return undefined;
}

/**
 * クリックした数式項をツールへ渡し、必要な強調表示を反映する。
 */
export async function texClickOfTextBlock(env: Env, self : TextBlock, ev : MouseEvent) : Promise<void> {
    if(isExprTransformBuilder(env.tool.Builder__tool)){
        const srcTermRect = self.getClickedTermRect(ev.clientX, ev.clientY);

        const dstTermRect = env.tool.Builder__tool.getDstTermRect(self.termRects, srcTermRect);
        const dstTerm = dstTermRect.term;

        if(!env.playback.View__isPlayBack){
            const path = dstTerm.getPath();

            const operation = makeClickTerm(env, self.id, path.indexes);

            env.view!.addOperation(operation);
        }

        await env.tool.Builder__tool.termClick(dstTerm, self);
    }
}

/**
 * 表示文字列を返す。空なら親図形の名前を使う。
 */
export function getTextOfTextBlock(self : TextBlock) : string {
    let text = self.text;
    if(text == "" && isShape(self.parent)){
        text = self.parent.name;
    }
    return text;
}
