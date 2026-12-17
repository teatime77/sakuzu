/**
 * @file parser/ts/parser_util.ts
 * @brief 数式処理の例外・前提確認と、KaTeX描画設定を提供する。
 */

import katex from "katex";


/**
 * @brief 処理の前提違反や実行時の失敗を知らせる例外。
 */
export class MyError extends Error {
    /**
     * @brief MyErrorの初期状態を、定義に必要な引数と参照から設定する。
     * @param text 処理対象の文字列。
     */
    constructor(text : string = ""){
        super(text);
    }
}

/**
 * @brief 数式の構文が受理できないことを知らせる例外。
 */
export class SyntaxError extends MyError{
    /**
     * @brief SyntaxErrorの初期状態を、定義に必要な引数と参照から設定する。
     * @param text 処理対象の文字列。
     */
    constructor(text : string = ""){
        super(text);
    }
}

/**
 * @brief 条件を満たさないときにMyErrorを送出する。
 * @param b 設定する真偽値。
 * @param msg 表示するメッセージ。
 */
export function assert(b : boolean, msg : string = ""){
    if(!b){
        throw new MyError(msg);
    }
}

/**
 * @brief 診断用の文字列をコンソールへ出力する。
 * @param txt 処理対象の文字列。
 */
export function msg(txt : string){
    console.log(txt);
}

/**
 * @brief 0以上n未満の連続する整数を配列で返す。
 * @param n 個数または範囲の大きさ。
 * @return 計算または取得した数値の配列。
 */
export function range(n: number) : number[]{
    return [...Array(n).keys()];
}

/**
 * @brief 数式描画で共通に使う微分・太字のKaTeXマクロを返す。
 * @return 数式描画で共通に使う微分・太字のKaTeXマクロ。
 */
export function getUserMacros(){
    return {
        "\\dif" : "\\frac{d #1}{d #2}",
        "\\pdiff" : "\\frac{\\partial #1}{\\partial #2}",
        "\\pddif" : "\\frac{\\partial^2 #1}{\\partial {#2}^2}",
        "\\b" : "\\boldsymbol{#1}"
    };
}

/**
 * @brief 対象要素を空にし、共通マクロと表示設定でTeXを描画する。
 * @param ele 操作対象のHTML要素。
 * @param tex_text 解析するTeX文字列。
 */
export function renderKatexSub(ele: HTMLElement, tex_text: string){
    assert(katex != undefined);
    ele.innerHTML = "";

    katex.render(tex_text, ele, {
        throwOnError: false,
        displayMode : true,
        trust : true,
        strict : false, // "ignore", // false, // handler,
        // newLineInDisplayMode : "ignore",
        macros : getUserMacros()
    });
}
