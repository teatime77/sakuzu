/**
 * @file plane/ts/text_block.ts
 * @brief 文字ブロックのモデルに、数式の選択と名前のドラッグ操作を接続する。
 */
import type { Env } from "./env";
/**
 * @brief 文字・数式の編集イベントと、親要素からの表示内容の取得。
 */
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
 * @brief 名前の文字ブロックへドラッグ操作のイベントを登録する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param caption 名前や説明を表示する文字ブロック。
 */
export function setCaptionEvent(env: Env, caption : TextBlock) : void {
    caption.div.addEventListener("pointerdown", caption.captionPointerdown.bind(caption));
    caption.div.addEventListener("pointermove", caption.captionPointermove.bind(caption));
    caption.div.addEventListener("pointerup", caption.captionPointerup.bind(caption));
    caption.div.addEventListener("click",
        /**
         * @brief 通知されたイベントに応じて画面または状態を更新する。
         * @param ev この処理を起動したイベント。
         */
        (ev : MouseEvent)=>{
        showProperty(env, caption, 0);
    });

    caption.div.addEventListener("dblclick",
        /**
         * @brief 通知されたイベントに応じて画面または状態を更新する。
         * @param ev この処理を起動したイベント。
         */
        (ev : MouseEvent)=>{
        caption.div.contentEditable = "true";
        caption.div.style.cursor = "text";
        caption.div.focus();

    });

    caption.div.addEventListener("blur",
        /**
         * @brief 通知されたイベントに応じて画面または状態を更新する。
         * @param ev この処理を起動したイベント。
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
 * @brief 文字ブロック付き数式に対応する型かを判定する。
 * @param x 演算対象の行列。
 * @return 文字ブロック付き数式に対応する型かを表す真偽値。
 */
export function isEquationTextBlock(x : MathEntity | undefined) : boolean {
    if(x == undefined){
        return false;
    }

    if (x instanceof EquationProposition) {
        return true;
    }
    const guards = [isAngleEqualityConstraint , isAssumption , isExprTransform , isShapeEquation];
    return guards.some(
        /**
         * @brief 条件に一致する要素があるかを判定する。
         * @param c コールバックに渡された対象の要素。
         * @return 条件に一致する要素があるかを表す真偽値。
         */
        c => c(x));
}

/**
 * @brief 文字ブロックの親が対応する数式要素なら、その式を返す。
 * @param self 処理対象の文字ブロック。
 * @return 関数または演算子の適用を表す数式。取得・生成できない場合はundefined。
 */
export function getEquationOfTextBlock(self : TextBlock) : App | undefined {
    if(isEquationTextBlock(self.parent)){
        return (self.parent as EquationTextBlockClass).equation;
    }

    return undefined;
}

/**
 * @brief クリックした数式項をツールへ渡し、必要な強調表示を反映する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param self 処理対象の文字ブロック。
 * @param ev この処理を起動したイベント。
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
 * @brief 表示文字列を返す。空なら親図形の名前を使う。
 * @param self 処理対象の文字ブロック。
 * @return 表示文字列。
 */
export function getTextOfTextBlock(self : TextBlock) : string {
    let text = self.text;
    if(text == "" && isShape(self.parent)){
        text = self.parent.name;
    }
    return text;
}
