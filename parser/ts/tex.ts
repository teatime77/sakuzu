/**
 * 数式の構文木を、読み上げ句と段階的に表示するTeXノードへ変換する。
 */

import { AbstractSpeech, sleep } from '@i18n';

import { isLetterOrAt } from "./lex.js";

import { isGreek, App, Term, ConstNum, RefVar, texName } from "./parser.js";

import { msg, MyError, assert, renderKatexSub } from "./parser_util.js";



/**
 * 数式表示から強調状態を切り替えられる対象。
 */
export interface Highlightable {
    /**
     * 対象の強調表示を指定した状態へ切り替える。
     */
    highlight(highlighted : boolean) : void;
}

/**
 * 数式の記号や関数名を読み上げ用の英語表現へ変換する。
 */
function symbol2words(symbol: string) : string {
    const tbl: { [symbol: string]: string } = {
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
 * TeXコマンドから読み上げ語への対応表。
 */
const tex2words : {[key:string]:string} = {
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
 * 読み上げ句に現れた単語の登録先。
 */
const oprs = new Set<string>();

/**
 * 文字列全体がUnicodeの文字からなるかを判定する。
 */
function isLetter(str : string) : boolean {
    return /^\p{Letter}+$/u.test(str);
}

/**
 * 文字列全体が十進数字からなるかを判定する。
 */
function isDigit(str : string) {
    return /^\d+$/.test(str);
}

/**
 * TeXの構文記号を取り除き、対応する読み上げ句を生成する。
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
 * TeXノードに対応する読み上げ語と結合後の文字区間。
 */
export class Phrase {
    /**
     * 読み上げ句に対応するTeX表示ノード。
     */
    texNode : TexNode;
    /**
     * この句で読み上げる単語の並び。
     */
    words   : string[];
    /**
     * 対象区間の開始位置。
     */
    start!  : number;
    /**
     * 対象区間の終了位置。
     */
    end!    : number;

    /**
     * Phraseの初期状態を、定義に必要な引数と参照から設定する。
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
 * 句を空白で結合し、各句の開始・終了文字位置を設定する。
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
 * 数式の段階表示と読み上げに共通するノード。
 */
abstract class TexNode {
    /**
     * 既定の読み方を置き換える専用の読み上げ文字列。
     */
    diction : string | undefined;
    /**
     * 表示ノードに対応付ける関数適用の式。
     */
    termTex : App | undefined;

    /**
     * このノードの読み上げ句を指定の配列へ追加する。
     */
    abstract makeSpeech(phrases : Phrase[]) : void;

    /**
     * この表示ノードに対応する数式の項を返す。
     */
    term() : Term | undefined {
        return this.termTex;
    }

    /**
     * 逐次表示を始める前のTeX文字列を返す。
     */
    initString() : string {
        return "";
    }

    /**
     * 読み上げの進行に合わせたTeX文字列を順に生成する。
     */
    async *genTex(speech : AbstractSpeech | null, highlightables? : Map<string, Highlightable>) : AsyncGenerator<string, void, unknown> {
        yield "";
    }

    /**
     * このノード専用の読み上げ文字列を設定し、自身を返す。
     */
    say(text : string) : TexNode {
        this.diction = text;
        return this;
    }

    /**
     * 対応する項のIDとTeXノードの構造を診断出力する。
     */
    dmpNode(nest : string){
        const term = this.term();
        const id = (term == undefined ? "" : `${term.id}`);
        if(this instanceof TexLeaf){

            msg(`${nest}${id}:${this.texText()}`);
        }
        else if(this instanceof TexBlock){

            msg(`${nest}${id}`);
            this.nodes.forEach(x => x.dmpNode(nest + "\t"));
        }
        else{
            throw new MyError();
        }
    }
}

/**
 * 子ノードの読み上げを連結する複合ノード。
 */
abstract class TexBlock extends TexNode {
    /**
     * 順に表示・読み上げする子ノード。
     */
    nodes : TexNode[];

    /**
     * TexBlockの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(nodes : TexNode[]){
        super();
        this.nodes = nodes;
    }

    /**
     * このノードの読み上げ句を指定の配列へ追加する。
     */
    makeSpeech(phrases : Phrase[]) : void {
        this.nodes.forEach(x => x.makeSpeech(phrases));
    }
}


/**
 * 子ノードを順に表示するTeX列。
 */
class TexSeq extends TexBlock {
    /**
     * TexSeqの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(nodes : TexNode[]){
        super(nodes);
    }

    /**
     * 読み上げの進行に合わせたTeX文字列を順に生成する。
     */
    async *genTex(speech : AbstractSpeech | null, highlightables? : Map<string, Highlightable>) : AsyncGenerator<string, void, unknown> {
        const arg_strs = this.nodes.map(x => x.initString());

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
 * 単独のTeX表記と読み上げ句を対応付ける末端ノード。
 */
abstract class TexLeaf extends TexNode {
    /**
     * 対応する原文内の文字位置。
     */
    charPos! : number;
    /**
     * この末端ノードに対応する読み上げ句。
     */
    phrase : Phrase | undefined;

    /**
     * TexLeafを既定の状態で生成する。
     */
    constructor(){
        super();
    }

    /**
     * このノードのTeX表現を返す。
     */
    abstract texText() : string;

    /**
     * このノードの読み上げ用文字列を返す。
     */
    speechText() : string {
        return this.texText();
    }

    /**
     * このノードの読み上げ句を指定の配列へ追加する。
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
     * 読み上げの進行に合わせたTeX文字列を順に生成する。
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
 * 数値定数を表示するTeXノード。
 */
class TexNum extends TexLeaf {
    /**
     * 表示対象の数値定数。
     */
    num : ConstNum;

    /**
     * TexNumの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(num : ConstNum){
        super();
        this.num = num;
    }

    /**
     * この表示ノードに対応する数式の項を返す。
     */
    term() : Term | undefined {
        return this.num;
    }

    /**
     * このノードのTeX表現を返す。
     */
    texText() : string {
        return this.num.value.toString();
    }
}

/**
 * 変数参照を表示し、対応する図形を強調するノード。
 */
class TexRef extends TexLeaf {
    /**
     * 表示対象の変数参照。
     */
    ref : RefVar;

    /**
     * TexRefの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(ref : RefVar){
        super();
        this.ref = ref;
    }

    /**
     * この表示ノードに対応する数式の項を返す。
     */
    term() : Term | undefined {
        return this.ref;
    }

    /**
     * このノードのTeX表現を返す。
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
     * 読み上げの進行に合わせたTeX文字列を順に生成する。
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
 * TeX記号文字列と読み上げ文字列を対応付けるノード。
 */
class TexStr extends TexLeaf {
    /**
     * 表示・読み上げの元になるTeX文字列。
     */
    str : string;

    /**
     * TexStrの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(str : string){
        super();
        this.str = str;
    }

    /**
     * このノードの読み上げ用文字列を返す。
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
     * このノードのTeX表現を返す。
     */
    texText() : string {
        return texName(this.str);
    }

    /**
     * 逐次表示を始める前のTeX文字列を返す。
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
 * 数式には表示せず、読み上げだけに使うノード。
 */
class TexSpeech extends TexStr {
    /**
     * TexSpeechの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(text : string){
        super(text);
    }

    /**
     * 読み上げの進行に合わせたTeX文字列を順に生成する。
     */
    async *genTex(speech : AbstractSpeech | null, highlightables? : Map<string, Highlightable>) : AsyncGenerator<string, void, unknown> {
        yield "";
    }
}

/**
 * 表示を持たない読み上げ専用のノードを生成する。
 */
function spc(text : string) : TexSpeech {
    return new TexSpeech(text);
}

/**
 * 項・文字列・ノードを変換して一つのTeX列にまとめる。
 */
function seq(...params:any[]) : TexSeq {
    return new TexSeq(params.map(x => makeFlow(x)));
}

/**
 * 式の列の間へ区切り文字を挿入したTeXノードを生成する。
 */
function join(trms:Term[], delimiter : string) : TexNode {
    const nodes = trms.map(x => makeTermFlow(x));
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
 * 項の係数と必要な括弧を表示ノードへ付ける。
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
 * 項・文字列・既存ノードをTeXノードへ統一する。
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
 * 数式の種類と演算子に応じてTeX表示の構造へ変換する。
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
 * 親参照と表示番号を整え、TeXノードと読み上げ全文を返す。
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
 * 式を読み上げながらTeXを段階表示し、最後に式全体を描画する。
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
