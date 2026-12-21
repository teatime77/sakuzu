/**
 * @file parser/ts/parser_util.ts
 * @brief 数式処理の例外・検査・TeX描画を共通化する。
 */

import katex from "katex";


/**
 * @brief 処理の不成立を示す例外を表す。
 */
export class MyError extends Error {
    /**
     * @brief 処理の不成立を示す例外を初期化する。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    constructor(text : string = ""){
        super(text);
    }
}

/**
 * @brief 構文エラーを表す。
 */
export class SyntaxError extends MyError{
    /**
     * @brief 構文エラーを初期化する。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    constructor(text : string = ""){
        super(text);
    }
}

/**
 * @brief 条件が成立しない場合に例外を送出する。
 * @param b 他方の値。
 * @param msg 条件不成立時の説明。
 */
export function assert(b : boolean, msg : string = ""){
    if(!b){
        throw new MyError(msg);
    }
}    

/**
 * @brief 診断用の値をコンソールへ出力する。
 * @param txt 表示または取得した文字列。
 */
export function msg(txt : string){
    console.log(txt);
}

/**
 * @brief 0以上n未満の連続する整数を配列にする。
 * @param n 要素数または演算の入力値。
 * @return 取得・生成した数値の配列。
 */
export function range(n: number) : number[]{
    return [...Array(n).keys()];
}

/**
 * @brief TeX描画で利用するユーザー定義マクロを取得する。
 * @return 描画用のマクロ定義。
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
 * @brief 指定要素へKaTeXの数式表示を生成する。
 * @param ele 操作するDOM要素。
 * @param tex_text 解析または表示するTeX文字列。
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
