/** 数式を持つ要素の共通型と、その数式を表示する文字の生成。 */
import { Vec2 } from "@i18n";
import type { App } from "@parser";
import type { AngleEqualityConstraint } from "./constraint";
import type { ExprTransform } from "./deduction/expr_transform";
import type { ShapeEquation } from "./deduction/shape_equation";
import { TextBlock } from "./json";
import type { Assumption } from "./statement";
import { ViewState } from "./view_state";

export type EquationTextBlockClass = AngleEqualityConstraint | Assumption | ExprTransform | ShapeEquation;

export interface EquationTextBlock {
    equation  : App;
    textBlock : TextBlock;
}

export function makeEquationTextBlock(parent : EquationTextBlockClass, equation : App) : TextBlock {
    const view = ViewState.View__current!;

    const text_block = new TextBlock( {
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
