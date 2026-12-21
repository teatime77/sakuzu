/**
 * @file parser/ts/lex.ts
 * @brief 数式文字列を字句列へ分解し、元の文字位置と字句の種類を保持する。
 */

import { isProof, pathSep } from "./parser.js";

import { assert } from "./parser_util.js";


/**
 * @brief 字句の種別を表す。
 */
export enum TokenType{
    /**
     * @brief 未分類の字句。
     */
    unknown,

    // 識別子
    /**
     * @brief 識別子。
     */
    identifier,

    // クラス
    /**
     * @brief クラス名の字句。
     */
    Class,

    // 数値
    /**
     * @brief 数値の字句。
     */
    Number,

    // 記号
    /**
     * @brief 記号。
     */
    symbol,

    // 予約語
    /**
     * @brief 予約語。
     */
    reservedWord,

    // #n.m
    /**
     * @brief 経路の字句。
     */
    path,

    // End Of Text
    /**
     * @brief 入力の終端。
     */
    eot,

    // 指定なし
    /**
     * @brief 任意の字句。
     */
    any,

    // 行コメント
    /**
     * @brief 行コメント。
     */
    lineComment,

    // ブロックコメント
    /**
     * @brief ブロックコメント。
     */
    blockComment,

    // 改行
    /**
     * @brief 改行。
     */
    newLine,

    // 文字列
    /**
     * @brief 文字列。
     */
    String,

    // 文字
    /**
     * @brief 文字。
     */
    character,

    // 不正
    /**
     * @brief 不正な字句。
     */
    illegal
}


/**
 * @brief 複数字句で構成する記号の字句定義。
 */
var SymbolTable : Array<string> = new  Array<string> (
    ",",
    ";",
    "(",
    ")",
    "[",
    "]",
    "{",
    "}",
    "+",
    "-",
    "*",
    "/",
    "^",
    "%",
    "=",
    ":",
    "<",
    ">",
    "$",

    "==",
    "!=",
    "<=",
    ">=",

    "$$",
    "&&",
    "||",
    "=>",
    "⇔",

    "+=",
    "-=",
    "*=",
    "/=",
    "%=",

    "++",
    "--",

    "..",

    "!",
    "&",
    "|",
    "?",

    "→"
);
    
/**
 * @brief 予約語から字句種別への対応。
 */
var KeywordMap : Set<string> = new  Set<string> ([
    "let"
]
);

/**
 * @brief 識別子として扱う文字の一覧。
 */
var IdList : Array<string> = new  Array<string> (
);

/**
 * @brief 指定文字がUnicodeの文字に該当するか調べる。
 * @param s 入力文字列または演算のスカラー値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isUnicodeLetter(s : string) : boolean {
    return /^\p{L}$/u.test(s);
}

/**
 * @brief 指定文字が文字として扱われるか調べる。
 * @param s 入力文字列または演算のスカラー値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isLetter(s : string) : boolean {
    const symbols = ["∞", "∠"];
    return s.length === 1 && (/^\p{L}$/u.test(s) || s == "_" || symbols.includes(s) );
}

/**
 * @brief 指定文字が数字か調べる。
 * @param s 入力文字列または演算のスカラー値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
function isDigit(s : string) : boolean {
    return s.length == 1 && "0123456789".indexOf(s) != -1;
}

/**
 * @brief 指定文字を識別子の一部として使えるか調べる。
 * @param s 入力文字列または演算のスカラー値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
function isIdLetter(s : string) : boolean {
    return isLetter(s) || isDigit(s);
}

/**
 * @brief 指定文字が文字またはアットマークか調べる。
 * @param s 入力文字列または演算のスカラー値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isLetterOrAt(s : string) : boolean {
    return isLetter(s[0]) || 2 <= s.length && s[0] == "@" && isLetter(s[1]);
}
    
/**
 * @brief 数値などの字句の細分類を表す。
 */
export enum TokenSubType {
    /**
     * @brief 未分類の字句。
     */
    unknown,
    /**
     * @brief 整数値。
     */
    integer,
    /**
     * @brief 単精度浮動小数点数。
     */
    float,
    /**
     * @brief 倍精度浮動小数点数。
     */
    double
}

/**
 * @brief 字句と元の文字位置を表す。
 */
export class Token{
    /**
     * @brief 字句の主分類。
     */
    typeTkn:TokenType;
    /**
     * @brief 字句の細分類。
     */
    subType:TokenSubType;
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text:string;
    /**
     * @brief 元の入力文字列における開始位置。
     */
    charPos:number;

    /**
     * @brief 字句と元の文字位置を初期化する。
     * @param type 作成または判定する種類。
     * @param sub_type 字句の細分類。
     * @param text 表示・解析・読み上げに使う文字列。
     * @param char_pos 元の文字列内の位置。
     */
    public constructor(type : TokenType, sub_type : TokenSubType, text : string, char_pos : number){
        //console.log("" + TokenType[type] + " " + TokenSubType[sub_type] + " " + text + " " + char_pos);
        this.typeTkn = type;
        this.subType = sub_type;
        this.text = text;
        this.charPos = char_pos;
    }
}    

/**
 * @brief 入力文字列を位置情報付きの字句列へ分解する。
 * @param text 表示・解析・読み上げに使う文字列。
 * @return 取得・生成した字句と元の文字位置の配列。
 */
export function lexicalAnalysis(text : string) : Token[] {
    const tokens : Token[] = [];

    // 現在の文字位置
    let pos : number = 0;

    while(pos < text.length){
        
        // 改行以外の空白をスキップします。
        for ( ; pos < text.length && (text[pos] == ' ' || text[pos] == '\t' || text[pos] == '\r'); pos++);

        if (text.length <= pos) {
            // テキストの終わりの場合

            break;
        }

        const start_pos = pos;

        var token_type = TokenType.unknown;
        var sub_type : TokenSubType = TokenSubType.unknown;

        // 現在位置の文字
        var ch1 : string = text[pos];

        // 次の文字の位置。行末の場合は'\0'
        var ch2 : string;

        if (pos + 1 < text.length) {
            // 行末でない場合

            ch2 = text[pos + 1];
        }
        else {
            // 行末の場合

            ch2 = '\0';
        }

        if(ch1 == '\n'){

            token_type = TokenType.newLine;
            pos++;
        }
        else if(isProof && ch1 == "#"){
            for (pos++; pos < text.length && text[pos] != "," && text[pos].trim() != ""; pos++);
            token_type = TokenType.identifier;
        }
        else if (isLetterOrAt(ch1 + ch2)){
            // 識別子の最初の文字の場合

            // 識別子の文字の最後を探します。識別子の文字はユニコードカテゴリーの文字か数字か'_'。
            for (pos++; pos < text.length && isIdLetter(text[pos]); pos++);

            // 識別子の文字列
            var name : string = text.substring(start_pos, pos);

            if (KeywordMap.has(name)) {
                // 名前がキーワード辞書にある場合

                token_type = TokenType.reservedWord;
            }
            else {
                // 名前がキーワード辞書にない場合

                if (IdList.indexOf(name) == -1) {

                    IdList.push(name);
                }
                token_type = TokenType.identifier;
            }
        }
        else if (isDigit(ch1)) {
            // 数字の場合

            token_type = TokenType.Number;

            // 10進数の終わりを探します。
            for (; pos < text.length && isDigit(text[pos]); pos++);

            if (pos < text.length && text[pos] == '.') {
                // 小数点の場合

                pos++;

                // 10進数の終わりを探します。
                for (; pos < text.length && isDigit(text[pos]); pos++);

                sub_type = TokenSubType.float;
            }
            else {

                sub_type = TokenSubType.integer;
            }
        }
        else if(ch1 == "#"){

            token_type = TokenType.path;

            for (pos++; pos < text.length && (isDigit(text[pos]) || text[pos] == '-' || text[pos] == pathSep); pos++);
        }
        else if(ch1 == '"'){
            token_type = TokenType.String;
            pos = text.indexOf('"', pos + 1);
            assert(pos != -1);
            pos++;
        }
        else if (SymbolTable.indexOf("" + ch1 + ch2) != -1) {
            // 2文字の記号の表にある場合

            token_type = TokenType.symbol;
            pos += 2;
        }
        else if (SymbolTable.indexOf("" + ch1) != -1) {
            // 1文字の記号の表にある場合

            token_type = TokenType.symbol;
            pos++;
        }
        else {
            // 不明の文字の場合

            token_type = TokenType.unknown;
            pos++;
            console.log("不明 {0}", text.substring(start_pos, pos), "");
        }

        // 字句の文字列を得ます。
        var word : string;
        if(token_type == TokenType.String){
            word = text.substring(start_pos + 1, pos - 1);
        }
        else{
            word = text.substring(start_pos, pos);
        }

        const token = new Token(token_type, sub_type, word, start_pos);

        // msg(`${token.charPos} [${token.text}] ${token.typeTkn} ${token.subType}`);

        tokens.push(token);
    }

    return tokens;
}
