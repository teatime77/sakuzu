/** 文字・数式の編集イベントと、親要素からの表示内容の取得。 */
import type { App } from "@parser";
import { isAngleEqualityConstraint } from "./constraint";
import { isExprTransform } from "./deduction/expr_transform";
import { isShapeEquation } from "./deduction/shape_equation";
import type { EquationTextBlockClass } from "./equation_text";
import type { MathEntity, TextBlock } from "./json";
import { makeClickTerm } from "./operation";
import { PlaybackState } from "./playback_state";
import { showProperty } from "./property_panel";
import { isShape } from "./shape";
import { isAssumption } from "./statement";
import { isExprTransformBuilder } from "./tool";
import { ToolState } from "./tool_state";
import { ViewState } from "./view_state";

export function setCaptionEvent(caption : TextBlock) : void {
    caption.div.addEventListener("pointerdown", caption.captionPointerdown.bind(caption));
    caption.div.addEventListener("pointermove", caption.captionPointermove.bind(caption));
    caption.div.addEventListener("pointerup", caption.captionPointerup.bind(caption));
    caption.div.addEventListener("click", (ev : MouseEvent)=>{
        showProperty(caption, 0);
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

        const text_area = document.getElementById("text-block-text-area") as HTMLTextAreaElement;
        if(text_area != null){
            text_area.value = caption.text;
        }
    });
}

export function isEquationTextBlock(x : MathEntity | undefined) : boolean {
    if(x == undefined){
        return false;
    }

    const guards = [isAngleEqualityConstraint , isAssumption , isExprTransform , isShapeEquation];
    return guards.some(c => c(x));
}

export function getEquationOfTextBlock(self : TextBlock) : App | undefined {
    if(isEquationTextBlock(self.parent)){
        return (self.parent as EquationTextBlockClass).equation;
    }

    return undefined;
}

export async function texClickOfTextBlock(self : TextBlock, ev : MouseEvent) : Promise<void> {
    if(isExprTransformBuilder(ToolState.Builder__tool)){
        const srcTermRect = self.getClickedTermRect(ev.clientX, ev.clientY);

        const dstTermRect = ToolState.Builder__tool.getDstTermRect(self.termRects, srcTermRect);
        const dstTerm = dstTermRect.term;

        if(!PlaybackState.View__isPlayBack){
            const path = dstTerm.getPath();

            const operation = makeClickTerm(self.id, path.indexes);

            ViewState.View__current!.addOperation(operation);
        }

        await ToolState.Builder__tool.termClick(dstTerm, self);
    }
}

export function getTextOfTextBlock(self : TextBlock) : string {
    let text = self.text;
    if(text == "" && isShape(self.parent)){
        text = self.parent.name;
    }
    return text;
}
