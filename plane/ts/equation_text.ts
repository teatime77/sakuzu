/**
 * @file plane/ts/equation_text.ts
 * @brief 数式と文字ブロックを併せ持つ対象を判定する。
 */
import type { Env } from "./env";
/**
 * @brief 数式を持つ要素の共通型と、その数式を表示する文字の生成。
 */
import { Vec2 } from "@i18n";
import type { App } from "@parser";
import type { AngleEqualityConstraint } from "./constraint";
import type { ExprTransform } from "./deduction/expr_transform";
import type { ShapeEquation } from "./deduction/shape_equation";
import type { EquationProposition } from "./deduction/proposition";
import { TextBlock } from "./json";
import type { Assumption } from "./statement";
/**
 * @brief 数式とその文字表示を所有する対応済みクラスの共用体。
 */
export type EquationTextBlockClass = AngleEqualityConstraint | Assumption | ExprTransform | ShapeEquation | EquationProposition;

/**
 * @brief 数式とその表示用文字ブロックを持つ対象の契約。
 */
export interface EquationTextBlock {
    /**
     * @brief 対象の関係を表す数式。
     */
    equation  : App;
    /**
     * @brief 説明や数式を表示する文字ブロック。
     */
    textBlock : TextBlock;
}

/**
 * @brief 数式のTeXを表示する文字ブロックを生成し、現在の本文位置へ配置する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param parent 対象を所有する親オブジェクト。
 * @param equation 処理対象の数式。
 * @return 文字または数式を表示するブロック。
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
