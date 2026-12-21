/**
 * @file plane/ts/equation_text.ts
 * @brief 数式を持つ要素の共通型と、数式を表示する文字要素の生成を担当する。
 */
import type { Env } from "./env";
import { Vec2 } from "@i18n";
import type { App } from "@parser";
import type { AngleEqualityConstraint } from "./constraint";
import type { ShapeEquation } from "./deduction/shape_equation";
import { TextBlock } from "./json";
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
