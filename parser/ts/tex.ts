/**
 * @file parser/ts/tex.ts
 * @brief 数式木からTeXと読み上げの流れを生成し、発話に合わせて項を強調する。
 */

import { AbstractSpeech, sleep } from '@i18n';

import { isLetterOrAt } from "./lex.js";

import { isGreek, App, Term, ConstNum, RefVar, texName } from "./parser.js";

import { msg, MyError, assert, renderKatexSub } from "./parser_util.js";



/**
 * @brief 強調表示できる対象の契約を表す。
 */
export interface Highlightable {
    /**
     * @brief 指定した文字位置または選択状態に対応する表示を強調する。
     * @param highlighted 強調対象に含める指定。
     */
    highlight(highlighted : boolean) : void;
}

/**
 * @brief TeX記号を読み上げ用の語へ変換する。
 * @param symbol 解析する記号。
 * @return 取得・生成した文字列。
 */
function symbol2words(symbol: string) : string {
    const tbl: {
        /**
         * @brief キーに対応する値の型を定める。
         * @param symbol 解析する記号。
         * @return 取得・生成した文字列。
         */
        [symbol: string]: string } = {
        "sin" : "sine",
        "cos" : "cosine",
        "tan" : "tangent",
        "sec" : "secant",
        "cosec" : "cosecant",
        "cot" : "cotangent",
        "=" : "equals",
        "==" : "equals",
        "!=" : "not equal to",
        "<" : "is less than",
        ">" : "is greater than",
        "<=" : "is less than or equal to",
        ">=" : "is greater than or equal to",
        "+" : "plus",
        "-" : "minus",
        "*" : "times"
    };

    const text = tbl[symbol];
    if(text != undefined){
        return text;
    }
    else{
        return symbol;
    }
}

/**
 * @brief TeX記号から読み上げ語への対応。
 */
const tex2words : {
    /**
     * @brief キーに対応する値の型を定める。
     * @param key 辞書のキー。
     * @return 取得・生成した文字列。
     */
    [key:string]:string} = {
    "dif"   : "diff",
    "Delta" : "delta",
    "lim"   :  "limit",
    "sqrt"  : "square root",
    "ne"    : "not equals",
    "lt"    : "is less than",
    "gt"    : "is greater than",
    "le"    : "is less than or equals",
    "ge"    : "is greater than or equals",
    "hbar"  : "h bar",
};

/**
 * @brief 読み上げで演算子として扱う記号。
 */
const oprs = new Set<string>();

/**
 * @brief 指定文字が文字として扱われるか調べる。
 * @param str 対象の文字列。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
function isLetter(str : string) : boolean {
    return /^\p{Letter}+$/u.test(str);
}

/**
 * @brief 指定文字が数字か調べる。
 * @param str 対象の文字列。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
function isDigit(str : string) {
    return /^\d+$/.test(str);
}

/**
 * @brief TeXノードに発音する語を対応付ける。
 * @param tex_node 処理するTeX表示ノード。
 * @param word 読み上げに使う語。
 * @return 取得・生成した発話とTeX表示の対応区間。
 */
function pronunciationF(tex_node : TexNode, word : string) : Phrase | undefined {
    if(word.endsWith("{")){
        word = word.substring(0, word.length - 1);
    }
    if(word.endsWith("_")){
        word = word.substring(0, word.length - 1);
    }
    if(word.startsWith("\\")){
        word = word.substring(1);
        const text = tex2words[word];
        if(text != undefined){
            return new Phrase(tex_node, text.split(" "));
        }
    }
    else{
        const text = symbol2words(word);
        if(text != word){

            return new Phrase(tex_node, text.split(" "));
        }
    }

    if(isLetter(word)){
        if(isGreek(word)){
            const char0 = word.charAt(0)
            if(char0.toUpperCase() == char0){
                
                return new Phrase(tex_node, [ "large", word.toLowerCase()]);
            }
        }
        return new Phrase(tex_node, [word]);
    }

    if(isDigit(word)){
        return new Phrase(tex_node, [word]);
    }

    if(! oprs.has(word)){
        oprs.add(word);
        // msg(`operators : [${word}]`);
    }

    return undefined;
}


/**
 * @brief 発話とTeX表示の対応区間を表す。
 */
export class Phrase {
    /**
     * @brief 項に対応するTeX表示ノード。
     */
    texNode : TexNode;
    /**
     * @brief 発話に使う語の配列。
     */
    words   : string[];
    /**
     * @brief 文字列または範囲の開始位置。
     */
    start!  : number;
    /**
     * @brief 文字列または範囲の終了位置。
     */
    end!    : number;

    /**
     * @brief 発話とTeX表示の対応区間を初期化する。
     * @param tex_node 処理するTeX表示ノード。
     * @param words 読み上げ語の配列。
     */
    constructor(tex_node : TexNode, words : string[]){
        this.texNode = tex_node;
        this.words   = words;
        for(const word of words){
            if(! oprs.has(word)){
                oprs.add(word);
                // msg(`word : ${word}`);
            }        
        }
    }
}

/**
 * @brief 発話断片を連結し、文字位置を設定する。
 * @param phrases 発話と表示の対応区間。
 * @return 取得・生成した文字列。
 */
export function makeTextFromPhrases(phrases : Phrase[]) : string {
    let text = "";
    for(const phrase of phrases){
        phrase.start = text.length;
        for(const word of phrase.words){
            if(word != ""){
                if(text != ""){
                    text += " ";
                }
                text += word;
            }
        }
        phrase.end = text.length;
    }
    // msg(`phrases [${text}]`)

    return text;
}

/**
 * @brief TeXと発話を対応付けるノードを表す。
 */
abstract class TexNode {
    /**
     * @brief 数式の読み方の指定。
     */
    diction : string | undefined;
    /**
     * @brief 元の項と表示との対応。
     */
    termTex : App | undefined;

    /**
     * @brief このTeXノードの読み上げ断片を追加する。
     * @param phrases 発話と表示の対応区間。
     */
    abstract makeSpeech(phrases : Phrase[]) : void;

    /**
     * @brief TeX表示に対応する数式ノードを取得する。
     * @return 取得・生成した数式の項。
     */
    term() : Term | undefined {
        return this.termTex;
    }

    /**
     * @brief 初期の表示文字列を生成する。
     * @return 取得・生成した文字列。
     */
    initString() : string {
        return "";
    }

    /**
     * @brief 発話の進行に合わせたTeX断片を順に生成する。
     * @param speech 説明の読み上げに使う音声。
     * @param highlightables 文字位置に応じて強調する対象。
     */
    async *genTex(speech : AbstractSpeech | null, highlightables? : Map<string, Highlightable>) : AsyncGenerator<string, void, unknown> {
        yield "";
    }

    /**
     * @brief このノードの発話表現を指定する。
     * @param text 表示・解析・読み上げに使う文字列。
     * @return 取得・生成したTeXと発話を対応付けるノード。
     */
    say(text : string) : TexNode {
        this.diction = text;
        return this;
    }

    /**
     * @brief TeXノードの構造をログへ出力する。
     * @param nest 診断表示の階層の深さ。
     */
    dmpNode(nest : string){
        const term = this.term();
        const id = (term == undefined ? "" : `${term.id}`);
        if(this instanceof TexLeaf){

            msg(`${nest}${id}:${this.texText()}`);
        }
        else if(this instanceof TexBlock){

            msg(`${nest}${id}`);
            this.nodes.forEach(
                /**
                 * @brief 各要素へ表示・状態の更新を適用する。
                 * @param x X成分または演算の入力値。
                 */
                x => x.dmpNode(nest + "\t"));
        }
        else{
            throw new MyError();
        }
    }
}

/**
 * @brief 複数のTeXノードのまとまりを表す。
 */
abstract class TexBlock extends TexNode {
    /**
     * @brief 子のTeX表示ノード。
     */
    nodes : TexNode[];

    /**
     * @brief 複数のTeXノードのまとまりを初期化する。
     * @param nodes 子のTeX表示ノード。
     */
    constructor(nodes : TexNode[]){
        super();
        this.nodes = nodes;
    }

    /**
     * @brief このTeXノードの読み上げ断片を追加する。
     * @param phrases 発話と表示の対応区間。
     */
    makeSpeech(phrases : Phrase[]) : void {
        this.nodes.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.makeSpeech(phrases));
    }
}


/**
 * @brief 順に表示するTeXノード列を表す。
 */
class TexSeq extends TexBlock {
    /**
     * @brief 順に表示するTeXノード列を初期化する。
     * @param nodes 子のTeX表示ノード。
     */
    constructor(nodes : TexNode[]){
        super(nodes);
    }

    /**
     * @brief 発話の進行に合わせたTeX断片を順に生成する。
     * @param speech 説明の読み上げに使う音声。
     * @param highlightables 文字位置に応じて強調する対象。
     */
    async *genTex(speech : AbstractSpeech | null, highlightables? : Map<string, Highlightable>) : AsyncGenerator<string, void, unknown> {
        const arg_strs = this.nodes.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した文字列。
             */
            x => x.initString());

        for(let [idx, node] of this.nodes.entries()){
            for await(const s of node.genTex(speech, highlightables)){
                arg_strs[idx] = s;

                yield `${arg_strs.join(" ")}`;
            }
        }

        yield `${arg_strs.join(" ")}`;
    }
}

/**
 * @brief TeX表現の末端ノードを表す。
 */
abstract class TexLeaf extends TexNode {
    /**
     * @brief 元の入力文字列における開始位置。
     */
    charPos! : number;
    /**
     * @brief 表示と対応付ける発話区間。
     */
    phrase : Phrase | undefined;

    /**
     * @brief TeX表現の末端ノードを初期化する。
     */
    constructor(){
        super();
    }

    /**
     * @brief このノードのTeX文字列を取得する。
     * @return 取得・生成した文字列。
     */
    abstract texText() : string;
    
    /**
     * @brief このノードの発話文字列を取得する。
     * @return 取得・生成した文字列。
     */
    speechText() : string {
        return this.texText();
    }

    /**
     * @brief このTeXノードの読み上げ断片を追加する。
     * @param phrases 発話と表示の対応区間。
     */
    makeSpeech(phrases : Phrase[]) : void {
        let text : string;
        if(this.diction != undefined){
            text = this.diction;
        }
        else{
            text = this.speechText();
        }
        this.phrase = pronunciationF(this, text);
        if(this.phrase != undefined){
            phrases.push(this.phrase);
        }
    }

    /**
     * @brief 発話の進行に合わせたTeX断片を順に生成する。
     * @param speech 説明の読み上げに使う音声。
     * @param highlightables 文字位置に応じて強調する対象。
     */
    async *genTex(speech : AbstractSpeech | null, highlightables? : Map<string, Highlightable>) : AsyncGenerator<string, void, unknown> {
        const tex_text = this.texText()

        if(speech != null && this.phrase != undefined){
            while(speech.speaking && speech.prevCharIndex < this.phrase.start){
                msg(`await tex-leaf.gen-tex: prev-Char-Index:${speech.prevCharIndex} phrase-start:${this.phrase.start}`)
                await sleep(100);
                yield tex_text;
            }
        }

        yield tex_text;
    }
}

/**
 * @brief 数値のTeX表現を表す。
 */
class TexNum extends TexLeaf {
    /**
     * @brief 表示対象の数値定数。
     */
    num : ConstNum;

    /**
     * @brief 数値のTeX表現を初期化する。
     * @param num 表示対象の数値定数。
     */
    constructor(num : ConstNum){
        super();
        this.num = num;
    }

    /**
     * @brief TeX表示に対応する数式ノードを取得する。
     * @return 取得・生成した数式の項。
     */
    term() : Term | undefined {
        return this.num;
    }

    /**
     * @brief このノードのTeX文字列を取得する。
     * @return 取得・生成した文字列。
     */
    texText() : string {
        return this.num.value.toString();
    }
}

/**
 * @brief 変数参照のTeX表現を表す。
 */
class TexRef extends TexLeaf {
    /**
     * @brief 表示対象の変数参照。
     */
    ref : RefVar;

    /**
     * @brief 変数参照のTeX表現を初期化する。
     * @param ref 表示対象の変数参照。
     */
    constructor(ref : RefVar){
        super();
        this.ref = ref;
    }

    /**
     * @brief TeX表示に対応する数式ノードを取得する。
     * @return 取得・生成した数式の項。
     */
    term() : Term | undefined {
        return this.ref;
    }

    /**
     * @brief このノードのTeX文字列を取得する。
     * @return 取得・生成した文字列。
     */
    texText() : string {
        if(isGreek(this.ref.name)){

            return `\\${this.ref.name}`;
        }
        else{

            return this.ref.name;
        }
        // return this.ref.tex();
    }

    /**
     * @brief 発話の進行に合わせたTeX断片を順に生成する。
     * @param speech 説明の読み上げに使う音声。
     * @param highlightables 文字位置に応じて強調する対象。
     */
    async *genTex(speech : AbstractSpeech | null, highlightables? : Map<string, Highlightable>) : AsyncGenerator<string, void, unknown> {
        if(highlightables != undefined){

            const highlightable = highlightables.get(this.ref.name);
            if(highlightable != undefined){
                highlightable.highlight(true);
            }
        }

        const tex_text = this.texText()

        if(speech != null && this.phrase != undefined){
            while(speech.speaking && speech.prevCharIndex < this.phrase.start){
                msg(`await tex-ref.gen-tex: prev-Char-Index:${speech.prevCharIndex} phrase-start:${this.phrase.start}`)
                await sleep(100);
                yield tex_text;
            }
        }

        yield tex_text;
    }
}

/**
 * @brief 文字列のTeX表現を表す。
 */
class TexStr extends TexLeaf {
    /**
     * @brief 表示対象の文字列。
     */
    str : string;

    /**
     * @brief 文字列のTeX表現を初期化する。
     * @param str 対象の文字列。
     */
    constructor(str : string){
        super();
        this.str = str;
    }

    /**
     * @brief このノードの発話文字列を取得する。
     * @return 取得・生成した文字列。
     */
    speechText() : string {
        if(this.str == "\\lim_{"){
            msg("speech-Text:lim");
        }
        const list = [
            "{", "}", "(", ")", "}{", "}^{", "\\frac{"
        ];
        if(list.includes(this.str)){
            return "";
        }
        return symbol2words(this.str);
    }
    
    /**
     * @brief このノードのTeX文字列を取得する。
     * @return 取得・生成した文字列。
     */
    texText() : string {
        return texName(this.str);
    }

    /**
     * @brief 初期の表示文字列を生成する。
     * @return 取得・生成した文字列。
     */
    initString() : string {
        const list = [
            "{", "}", "(", ")", "}{", "}^{","^{"
        ];
        if(list.includes(this.str)){
            return this.str;
        }
        if(this.str.startsWith("\\") && this.str.endsWith("}")){
            return this.str;
        }
        return "";
    }
}

/**
 * @brief 表示を伴わない発話ノードを表す。
 */
class TexSpeech extends TexStr {
    /**
     * @brief 表示を伴わない発話ノードを初期化する。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    constructor(text : string){
        super(text);
    }

    /**
     * @brief 発話の進行に合わせたTeX断片を順に生成する。
     * @param speech 説明の読み上げに使う音声。
     * @param highlightables 文字位置に応じて強調する対象。
     */
    async *genTex(speech : AbstractSpeech | null, highlightables? : Map<string, Highlightable>) : AsyncGenerator<string, void, unknown> {
        yield "";
    }
}

/**
 * @brief 表示を伴わない発話ノードを生成する。
 * @param text 表示・解析・読み上げに使う文字列。
 * @return 取得・生成した表示を伴わない発話ノード。
 */
function spc(text : string) : TexSpeech {
    return new TexSpeech(text);
}

/**
 * @brief 指定ノードを順に処理する列を作る。
 * @param params URLや描画に渡す引数。可変長引数として受け取る。
 * @return 取得・生成した順に表示するTeXノード列。
 */
function seq(...params:any[]) : TexSeq {
    return new TexSeq(params.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成したTeXと発話を対応付けるノード。
         */
        x => makeFlow(x)));
}

/**
 * @brief 項のTeX表現を区切りノードを挟んで連結する。
 * @param trms 演算に渡す項の配列。
 * @param delimiter 項目を区切る文字列。
 * @return 取得・生成したTeXと発話を対応付けるノード。
 */
function join(trms:Term[], delimiter : string) : TexNode {
    const nodes = trms.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成したTeXと発話を対応付けるノード。
         */
        x => makeTermFlow(x));
    if(trms.length == 1){
        return makeTermFlow(trms[0]);
    }
    else{
        const nodes : TexNode[] = [];
        for(const [i, trm] of trms.entries()){
            if(i != 0){
                nodes.push(new TexStr(delimiter));
            }

            nodes.push(makeTermFlow(trm));
        }

        return new TexSeq(nodes);
    }
}

/**
 * @brief 係数を考慮したTeX表現を数式本体の前へ付ける。
 * @param trm 対象の数式の項。
 * @param node 処理対象のノード。
 * @return 取得・生成したTeXと発話を対応付けるノード。
 */
function prependValue(trm : Term, node : TexNode) : TexNode {
    const fval = trm.value.fval();
    if(fval != 1 && trm.isAdd()){
        node = seq("(", node, ")");
    }
    if(fval == -1){            
        node = seq("-", node);
    }
    else if(fval !=  1){
        assert(trm.value.denominator == 1);
        node = seq(trm.value.numerator.toFixed(), node);
    }

    if(trm instanceof App){
        node.termTex = trm;
    }

    return node;

}

/**
 * @brief 数式木をTeXと読み上げの流れへ変換する。
 * @param trm 対象の数式の項。
 * @return 取得・生成したTeXと発話を対応付けるノード。
 */
export function makeFlow(trm : TexNode | Term | string) : TexNode {
    if(trm instanceof TexNode){
        return trm;
    }
    else if(typeof trm === "string"){
        return new TexStr(trm);
    }
    else if(trm instanceof Term){
        return makeTermFlow(trm);
    }
    else{
        throw new MyError();
    }
}

/**
 * @brief 項の種類に応じてTeXと発話のノードを生成する。
 * @param trm 対象の数式の項。
 * @return 取得・生成したTeXと発話を対応付けるノード。
 */
function makeTermFlow(trm : Term) : TexNode {
    if(trm instanceof RefVar){
        const ref = trm;
        const node = new TexRef(ref)
        return prependValue(ref, node);
    }
    else if(trm instanceof ConstNum){
        const num = trm;
        return new TexNum(num);
    }
    else if(trm instanceof App){
        const app = trm;

        let node : TexNode;

        if(app.fnc instanceof App){

            if(app.fnc instanceof RefVar){

                node = seq( app.fnc, seq("(", join(app.args, ","), ")") );
            }
            else{

                node = seq( "(", app.fnc, ")", seq("(", join(app.args, ","), ")") );
            }
        }
        else if(app.fncName == "lim"){
            const arg0 = app.args[0];
            if(arg0.isAdd() || arg0.isMul()){
                node = seq( "\\lim_{", app.args[1], "\\to", app.args[2], "}", "(", app.args[0], ")" );

            }
            else{
                node = seq( "\\lim_{", app.args[1], "\\to", app.args[2], "}", app.args[0] );
            }
        }
        else if(app.fncName == "in"){
            const ids = join(app.args, " , ");
            node = seq( ids , "\\in" , app.args[1] );
        }
        else if(app.isDiff()){
            const n = (app.args.length == 3 ? seq("^{", app.args[2], "}") : ``);

            const d = (app.fncName == "diff" ? "d" : "\\partial");

            if(app.args[0].isDiv()){

                node = seq("\\frac{", d, n, "}{", spc("over"), d, app.args[1], n, "}", seq("(", app.args[0], ")"))
            }
            else{

                node = seq("\\frac{", d, n, app.args[0], "}{", spc("over"), d, app.args[1], n, "}")
            }
        }
        else if(isLetterOrAt(app.fncName)){
            if(["sin", "cos", "tan"].includes(app.fncName) && ! (app.args[0] instanceof App)){

                node = seq( app.fnc, app.args[0] )
            }
            else if(app.fncName == "sqrt"){

                assert(app.args.length == 1);
                node = seq("\\sqrt{", app.args[0], "}");
            }
            else if(app.fncName == "nth_root"){

                assert(app.args.length == 2);
                node = seq("\\sqrt[", app.args[1], "]{", app.args[0], "}");
            }
            else{

                node = seq( app.fnc, seq("(", join(app.args, ","), ")") )
            }
        }
        else{

            switch(app.fncName){
            case "+":
                switch(app.args.length){
                case 0:
                    throw new MyError();

                case 1:
                    node = makeTermFlow(app.args[0]);
                    break;

                default:
                    const nodes : TexNode[] = [];
                    for(const [i, arg] of app.args.entries()){
                        if(i != 0){
                            const coefficient = arg.value.fval();
                            if(0 <= coefficient){

                                nodes.push(new TexStr("+"));
                            }
                            else if(coefficient == -1){

                                nodes.push(new TexStr("-"));
                            }
                        }
            
                        const arg_node = makeTermFlow(arg);
                        if(app.isAdd() && arg.isMul()){

                            nodes.push(seq("(", arg_node, ")"));
                        }
                        else{

                            nodes.push(arg_node);
                        }
                    }
            
                    node = new TexSeq(nodes);
                    break;
                }
                break;

            case "*":
                switch(app.args.length){
                case 0:
                    throw new MyError();

                case 1:
                    node = makeTermFlow(app.args[0]);
                    break;

                default:
                    node = join(app.args, app.fncName);
                }
                break;
    
            case "/":
                if(app.args.length == 3){
                    // msg(`/ 3args [${app.args[0].str()}] [ ${app.args[1].str()}] [ ${app.args[2].str()}]`);
                }
                else if(app.args.length == 1){
                    // msg(`/ 1arg [${app.args[0].str()}]`);
                    return makeTermFlow(app.args[0]);
                }
                else{
                    assert(app.args.length == 2);
                }
                node = seq("\\frac{", app.args[0], "}{", spc("over"), app.args[1], "}");
                break;

            case "^":
                let exponent = makeTermFlow(app.args[1]);
                if(app.args[1].isValue(2)){
                    exponent.say("squared");
                }
                else if(app.args[1].isValue(3)){
                    exponent.say("cubed");
                }
                else{
                    exponent = seq("to the power of", exponent);
                }

                if(app.args[0] instanceof App && ["sin","cos","tan"].includes(app.args[0].fncName)){

                    const app2 = app.args[0];
                    node = seq("{", app2.fncName, `}^{`, exponent, "}", app2.args[0] )
                }
                else{

                    node = seq("{", app.args[0], "}^{", exponent, "}");
                }
                break

            default:
                if(app.args.length == 1){

                    node = seq(app.fncName, app.args[0]);
                }
                else{

                    node = join(app.args, app.fncName);
                }
                break
            }
        }

        // if(app.parent != null){

        //     if(app.isOperator() && app.parent.isOperator() && !app.parent.isDiv()){
        //         if(app.parent.fncName == "^" && app.parent.args[1] == app){
        //             ;
        //         }
        //         else if(app.parent.precedence() <= app.precedence()){
        //             node = seq("(", node, ")");
        //         }            
        //     }
        // }

        return prependValue(app, node);
    }
    else{
        throw new MyError();
    }
}

/**
 * @brief 数式からTeXノードと読み上げ全文を生成する。
 * @param root 操作する数式木の根。
 * @return 宣言した順に結果を並べた組。
 */
export function makeNodeTextByApp(root : Term) : [TexNode, string]{
    root.setParent(null);
    root.setTabIdx();

    const node = makeTermFlow(root);
    const phrases : Phrase[] = [];
    node.makeSpeech(phrases);

    const text = makeTextFromPhrases(phrases);

    return [node, text];
}

/**
 * @brief 数式の表示と発話を進め、対応する図形・項を強調する。
 * @param speech 説明の読み上げに使う音声。
 * @param root 操作する数式木の根。
 * @param div 表示先のdiv要素。
 * @param highlightables 文字位置に応じて強調する対象。
 */
export async function showFlow(speech : AbstractSpeech, root : Term, div : HTMLDivElement | HTMLSpanElement, highlightables? : Map<string, Highlightable>){
    div.innerHTML = "";

    const [node, text] = makeNodeTextByApp(root);

    await speech.speak(text);

    let prev_s = "";
    for await(const s of node.genTex(speech, highlightables)){
        if(prev_s != s){
            prev_s = s;

            // msg(`show flow:${s}`);
            renderKatexSub(div, s);
            await sleep(10);
        }
    }
    
    renderKatexSub(div, root.tex());

    await speech.waitEnd();
}
