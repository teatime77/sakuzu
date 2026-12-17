/**
 * @file parser/ts/lex.ts
 * @brief 数式文字列を、構文解析で使うトークン列へ分解する。
 */

import { isProof, pathSep } from "./parser.js";

import { assert } from "./parser_util.js";


/**
 * @brief 字句解析で識別するトークンの大分類。
 */
export enum TokenType{
    /**
     * @brief 種類を確定できないトークン。
     */
    unknown,

    // 識別子
    /**
     * @brief 識別子のトークン。
     */
    identifier,

    // クラス
    /**
     * @brief クラス名のトークン分類。
     */
    Class,

    // 数値
    /**
     * @brief 数値のトークン。
     */
    Number,

    // 記号
    /**
     * @brief 演算子や区切り記号のトークン。
     */
    symbol,

    // 予約語
    /**
     * @brief 予約語のトークン。
     */
    reservedWord,

    // #n.m
    /**
     * @brief 式の位置を表すパストークン。
     */
    path,

    // End Of Text
    /**
     * @brief 入力の末尾を表すトークン。
     */
    eot,

    // 指定なし
    /**
     * @brief 種類を指定しないトークン分類。
     */
    any,

    // 行コメント
    /**
     * @brief 行コメントのトークン分類。
     */
    lineComment,

    // ブロックコメント
    /**
     * @brief ブロックコメントのトークン分類。
     */
    blockComment,

    // 改行
    /**
     * @brief 改行のトークン。
     */
    newLine,

    // 文字列
    /**
     * @brief 文字列のトークン。
     */
    String,

    // 文字
    /**
     * @brief 文字のトークン分類。
     */
    character,

    // 不正
    /**
     * @brief 不正な字句のトークン分類。
     */
    illegal
}


/**
 * @brief 字句解析で照合する演算子・区切り記号の一覧。二文字の記号を一文字より先に判定する。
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
 * @brief 識別子と区別する予約語の集合。
 */
var KeywordMap : Set<string> = new  Set<string> ([
    "let"
]
);

/**
 * @brief 字句解析で使う識別子名の一覧。
 */
var IdList : Array<string> = new  Array<string> (
);

/**
 * @brief 一文字のUnicode文字かを判定する。
 * @param s 処理対象の文字列。
 * @return 一文字のUnicode文字かを表す真偽値。
 */
export function isUnicodeLetter(s : string) : boolean {
    return /^\p{L}$/u.test(s);
}

/**
 * @brief 識別子の先頭に使える文字・下線・対応する図形記号かを判定する。
 * @param s 処理対象の文字列。
 * @return 識別子の先頭に使える文字・下線・対応する図形記号かを表す真偽値。
 */
export function isLetter(s : string) : boolean {
    const symbols = ["∞", "∠"];
    return s.length === 1 && (/^\p{L}$/u.test(s) || s == "_" || symbols.includes(s) );
}

/**
 * @brief 一文字の十進数字かを判定する。
 * @param s 処理対象の文字列。
 * @return 一文字の十進数字かを表す真偽値。
 */
function isDigit(s : string) : boolean {
    return s.length == 1 && "0123456789".indexOf(s) != -1;
}

/**
 * @brief 識別子の続きに使える文字または数字かを判定する。
 * @param s 処理対象の文字列。
 * @return 識別子の続きに使える文字または数字かを表す真偽値。
 */
function isIdLetter(s : string) : boolean {
    return isLetter(s) || isDigit(s);
}

/**
 * @brief 文字で始まる名前、または@の直後に文字が続く名前かを判定する。
 * @param s 処理対象の文字列。
 * @return 文字で始まる名前、または@の直後に文字が続く名前かを表す真偽値。
 */
export function isLetterOrAt(s : string) : boolean {
    return isLetter(s[0]) || 2 <= s.length && s[0] == "@" && isLetter(s[1]);
}

/**
 * @brief 数値トークンなどの細分類。
 */
export enum TokenSubType {
    /**
     * @brief 種類を確定できないトークン。
     */
    unknown,
    /**
     * @brief 整数として読む数値トークン。
     */
    integer,
    /**
     * @brief 単精度数値の細分類。
     */
    float,
    /**
     * @brief 倍精度数値の細分類。
     */
    double
}

/**
 * @brief 字句の種類・原文・入力内の文字位置。
 */
export class Token{
    /**
     * @brief トークンの大分類。
     */
    typeTkn:TokenType;
    /**
     * @brief トークンの細分類。
     */
    subType:TokenSubType;
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text:string;
    /**
     * @brief 対応する原文内の文字位置。
     */
    charPos:number;

    /**
     * @brief Tokenの初期状態を、定義に必要な引数と参照から設定する。
     * @param type トークンの大分類。
     * @param sub_type トークンの詳細な種類。
     * @param text 処理対象の文字列。
     * @param char_pos 原文中の文字位置。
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
 * @brief 空白を読み飛ばし、識別子・数値・記号・文字列などを文字位置付きで列挙する。
 * @param text 処理対象の文字列。
 * @return 解析位置の字句トークンの配列。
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
