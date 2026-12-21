/**
 * @file parser/ts/parser.ts
 * @brief 数式の構文解析と、係数・親子参照を持つ数式木の操作を担当する。
 */

import { TokenType, isLetter, isLetterOrAt, Token, lexicalAnalysis, TokenSubType, isUnicodeLetter } from "./lex.js";

import { assert, MyError, msg, range } from "./parser_util.js";


/**
 * @brief 証明用の式表示を選ぶ指定。
 */
export let isProof : boolean = false;
/**
 * @brief 名前から共有の数式ノードへの対応。
 */
export let termDic : {
    /**
     * @brief キーに対応する値の型を定める。
     * @param id 対象の識別子。
     * @return 取得・生成した数式の項。
     */
    [id : number] : Term } = {};

/**
 * @brief 数式木の経路表示で使う区切り。
 */
export const pathSep = ":";
/**
 * @brief 現在参照できる変数宣言。
 */
export let variables : Variable[] = [];
/**
 * @brief 係数を項へ付けて表示する指定。
 */
let attachFactor : boolean = true;

/**
 * @brief 字句が関係演算子に該当するか調べる。
 * @param text 表示・解析・読み上げに使う文字列。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isRelationToken(text : string){
    return [ "==", "=", "!=", "<", ">", "<=", ">=", "in", "notin", "subset" ].includes(text);
}

/**
 * @brief 字句が算術演算子に該当するか調べる。
 * @param text 表示・解析・読み上げに使う文字列。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
function isArithmeticToken(text : string){
    return ["cup", "cap"].includes(text);
}

/**
 * @brief 文字列全体を解析し、親参照を設定した数式木を返す。
 * @param text 表示・解析・読み上げに使う文字列。
 * @return 取得・生成した数式の項。
 */
export function parseMath(text: string) : Term {
    // msg(`parse-Math:[${text}]`);
    const parser = new Parser(text);
    const trm = parser.RootExpression();
    if(parser.token.typeTkn != TokenType.eot){
        throw new MyError();
    }

    trm.setParent(null);

    return trm;
}

/**
 * @brief 名前が対応するギリシャ文字の表記か調べる。
 * @param text 表示・解析・読み上げに使う文字列。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isGreek(text : string) : boolean {
    assert(typeof text == "string");
    if(text.length == 0){
        return false;
    }

    const greeks = [
        "alpha", "beta", "gamma", "delta", "epsilon", "varepsilon", "zeta", "eta", "theta", 
        "vartheta", "iota", "kappa", "lambda", "mu", "nu", "xi", "pi", "varpi", "rho", "varrho", 
        "sigma", "varsigma", "tau", "upsilon", "phi", "varphi", "chi", "psi", "omega"
    ];

    if(greeks.includes(text)){
        return true;
    }

    const lower_case = text[0].toLowerCase() + text.substring(1);    
    if(greeks.includes(lower_case)){
        return true;
    }

    return false;
}

/**
 * @brief 演算子名や文字名をTeX表記へ変換する。
 * @param text 表示・解析・読み上げに使う文字列。
 * @return 取得・生成した文字列。
 */
export function texName(text : string){
    switch(text){
    case "=="     : return "=";
    case "!="     : return "\\ne";
    case "<"      : return "\\lt";
    case ">"      : return "\\gt";
    case "<="     : return "\\le";
    case ">="     : return "\\ge";
    case "*"      : return "\\cdot";
    case "=>"     : return "\\implies";
    case "&&"     : return "\\land";
    case "||"     : return "\\lor";
    case "hbar"   : return "\\hbar";
    case "nabla"  : return "\\nabla";
    case "nabla2" : return "\\nabla^2";
    case "subset" : return "\\subseteq";
    case "infty"  : return "\\infty";
    case "cup":
    case "cap":
    case "sin":
    case "cos":
    case "tan":
    case "in"   :
    case "notin":
        return `\\${text}`;
    }

    if(isGreek(text)){
        return `\\${text}`;
    }

    return text;
}

/**
 * @brief 数式ノードの採番値。
 */
let termId : number = 0;

/**
 * @brief 有理数係数を表す。
 */
export class Rational{
    /**
     * @brief 係数の分子。
     */
    numerator : number = 1;
    /**
     * @brief 係数の分母。
     */
    denominator : number = 1;
    /**
     * @brief この係数が属する数式の項。
     */
    parent : Term | null = null;

    /**
     * @brief 値1を表す新しい値を生成する。
     * @return 取得・生成した有理数係数。
     */
    static one() : Rational {
        return new Rational(1);
    }

    /**
     * @brief 有理数係数を初期化する。
     * @param numerator 有理数係数の分子。
     * @param denominator 有理数係数の分母。
     */
    constructor(numerator : number, denominator : number = 1){
        this.numerator = numerator;
        this.denominator = denominator;
    }

    /**
     * @brief 分子・分母がともに一致するか調べる。
     * @param r 比較または演算する有理数係数。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     * @details 約分などの同値変換はせず、分子と分母をそのまま比較する。
     */
    eq(r : Rational) : boolean {
        return(this.numerator == r.numerator && this.denominator == r.denominator);
    }

    /**
     * @brief 分子と分母が指定値に一致するか調べる。
     * @param numerator 有理数係数の分子。
     * @param denominator 有理数係数の分母。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    is(numerator : number, denominator : number = 1) : boolean{
        return(this.numerator == numerator && this.denominator == denominator);
    }

    /**
     * @brief 分子と分母を更新する。
     * @param numerator 有理数係数の分子。
     * @param denominator 有理数係数の分母。
     */
    set(numerator : number, denominator : number = 1){
        this.numerator   = numerator;
        this.denominator = denominator;
    }

    /**
     * @brief 指定値の成分をこの値へコピーする。
     * @param r 比較または演算する有理数係数。
     */
    copyFrom(r:Rational){
        this.numerator   = r.numerator;
        this.denominator = r.denominator;
    }

    /**
     * @brief 表示属性や係数を含む対象の複製を作る。
     * @return 取得・生成した有理数係数。
     */
    clone() : Rational {
        return new Rational(this.numerator, this.denominator);
    }

    /**
     * @brief function toString() { [native code] }
     * @return function toString() { [native code] }
     */
    toString() : string {
        if(this.denominator == 1){

            return `${this.numerator}`;
        }
        else{

            return `${this.numerator} / ${this.denominator}`;
        }
    }

    /**
     * @brief 対象の係数と構造をTeXへ変換する。
     * @return 取得・生成した文字列。
     */
    tex() : string {
        if(this.denominator == 1){

            return `${this.numerator}`;
        }
        else{

            return `\\frac{${this.numerator}}{${this.denominator}}`;
        }
    }

    /**
     * @brief 有理数を加え、分子と分母を更新する。
     * @param r 比較または演算する有理数係数。
     */
    addRational(r : Rational){
        const old_fval = this.fval();

        this.numerator = this.numerator * r.denominator + r.numerator * this.denominator;
        this.denominator *= r.denominator;

        assert(Math.abs(old_fval + r.fval() - this.fval()) < 0.00000001);
    }

    /**
     * @brief 指定した有理数を係数へ掛ける。
     * @param rs 処理対象の有理数係数の配列。可変長引数として受け取る。
     */
    setmul(... rs : Rational[]){
        this.numerator   *= rs.reduce(
            /**
             * @brief 現在の要素をここまでの集約値へ反映する。
             * @param acc ここまでに集約した値。
             * @param cur 現在集約している値。
             * @return 取得・生成した数値。
             */
            (acc, cur) => acc * cur.numerator,   1);
        this.denominator *= rs.reduce(
            /**
             * @brief 現在の要素をここまでの集約値へ反映する。
             * @param acc ここまでに集約した値。
             * @param cur 現在集約している値。
             * @return 取得・生成した数値。
             */
            (acc, cur) => acc * cur.denominator, 1);
    }

    /**
     * @brief 指定した有理数で係数を割る。
     * @param r 比較または演算する有理数係数。
     */
    setdiv(r : Rational){
        this.numerator   *= r.denominator;
        this.denominator *= r.numerator;
    }

    /**
     * @brief 分子を分母で割った数値を求める。
     * @return 取得・生成した数値。
     */
    fval() : number {
        return this.numerator / this.denominator;
    }

    /**
     * @brief 数値の絶対値を求める。
     * @return 取得・生成した数値。
     */
    abs() : number {
        return Math.abs(this.fval());
    }

    /**
     * @brief 係数の符号を正にそろえる。
     */
    setAbs() {
        this.numerator   = Math.abs(this.numerator);
        this.denominator = Math.abs(this.denominator);
    }

    /**
     * @brief 分母が1かどうか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isInt() : boolean {
        return this.denominator == 1;
    }

    /**
     * @brief 指定値との整除条件を調べる。
     * @param r 比較または演算する有理数係数。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isDivisor(r : Rational) : boolean {
        const numerator   = r.numerator * this.denominator;
        const denominator = r.denominator * this.numerator;

        return numerator % denominator == 0;
    }

    /**
     * @brief 整数として扱う数値を取得する。
     * @return 取得・生成した数値。
     */
    int() : number {
        assert(this.denominator == 1);
        return this.numerator;
    }

    /**
     * @brief 係数の符号を求める。
     * @return 取得・生成した数値。
     */
    sign() : number {
        return Math.sign(this.fval());
    }

    /**
     * @brief 係数の符号を反転する。
     */
    changeSign(){
        this.numerator *= -1;
    }
}

/**
 * @brief 数式の項を表す。
 */
export abstract class Term {
    /**
     * @brief 数式表示に付けるタブ識別子の採番値。
     */
    static tabIdxCnt : number = 0;
    /**
     * @brief 数式ノードの通し番号。
     */
    id : number;
    /**
     * @brief この数式表示のタブ識別子。
     */
    tabIdx : number = 0;
    /**
     * @brief この項を引数または関数として含む親ノード。
     */
    parent : App | null = null;
    /**
     * @brief 複製元の項。
     */
    cloneFrom : Term | undefined;

    // 係数
    /**
     * @brief この項に掛かる有理数係数。
     */
    value : Rational = new Rational(1);

    /**
     * @brief 簡約の途中で打消し表示する状態。
     */
    canceled : boolean = false;
    /**
     * @brief 数式の強調表示に使う色名。
     */
    colorName  : string | undefined;
    /**
     * @brief 同類項の構造照合に使う識別値。
     */
    hash : bigint = 0n;
    /**
     * @brief 生成済みの数式文字列のキャッシュ。
     */
    cachedString : string = "";

    /**
     * @brief 数式の項を初期化する。
     */
    constructor(){
        this.id = termId++;
        this.value.parent = this;
    }

    /**
     * @brief 係数を外側で処理するためのTeX本体を生成する。
     * @return 取得・生成した文字列。
     */
    abstract tex2() : string;
    /**
     * @brief 表示属性や係数を含む対象の複製を作る。
     * @return 取得・生成した数式の項。
     */
    abstract clone() : Term;
    /**
     * @brief 構造の照合に用いる識別文字列を生成する。
     * @return 取得・生成した文字列。
     */
    abstract strid() : string;

    /**
     * @brief 派生型の複製処理を呼び出す。
     * @return 取得・生成した数式の項。
     */
    clone2() : Term {
        return this.clone();
    }

    /**
     * @brief 数式の強調色を解除する。
     */
    uncolor(){
        this.colorName = undefined;
    }

    /**
     * @brief 数式の強調色を赤にする。
     */
    red(){
        this.colorName = "red";
    }

    /**
     * @brief 数式の強調色を青にする。
     */
    blue(){
        this.colorName = "blue";
    }

    /**
     * @brief 数式に強調色が設定されているか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    colored(){
        return this.colorName != undefined;
    }

    /**
     * @brief 文字列表現によって二項が一致するか調べる。
     * @param trm 対象の数式の項。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    eq(trm : Term) : boolean {
        return this.str() == trm.str();
    }

    /**
     * @brief 項に掛かる係数が一致するか調べる。
     * @param trm 対象の数式の項。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    equal(trm : Term) : boolean {
        return this.value.eq(trm.value);
    }

    /**
     * @brief 指定先へ係数・強調状態・複製元をコピーする。
     * @param dst 置換・挿入・移動先。
     */
    copy(dst : Term){
        dst.cloneFrom = this;
        dst.value  = this.value.clone();
        dst.value.parent = dst;

        dst.canceled = this.canceled;
        dst.colorName  = this.colorName;

        dst.cachedString = this.cachedString;
    }


    /**
     * @brief 係数の符号を反転する。
     */
    changeSign(){
        this.value.changeSign();
    }

    /**
     * @brief ルートを複製し、元の項と同じ経路にある複製項を得る。
     * @return 複製した根と、元の項に対応する複製先の項。
     * @details 根から木を複製し、この項への経路を複製先でたどる。元の項が木の根なら複製先の根もこの項の複製になる。
     */
    cloneRoot() : [ App, Term] {
        // ルートからthisに至るパスを得る。
        const path = this.getPath();

        // ルートを得る。
        const root = this.getRoot();
        assert(path.getTerm(root) == this);

        // ルートをコピーする。
        const root_cp = root.clone2();

        // コピーしたルートから同じパスを辿って項を得る。
        const this_cp = path.getTerm(root_cp);

        const [this_cp_str, this_str] = [this_cp.str(), this.str()];
        if(this_cp_str != this_str){
            msg(`clone-root:[${this_cp_str}][${this_str}]`);
            assert(false);
        }

        // コピーしたルートと、thisと同じ位置の項を返す。
        return [root_cp, this_cp];
    }

    /**
     * @brief ルートからこの項までの添字経路を求める。
     * @param path 数式木内での経路。
     * @return 取得・生成した数式木の添字経路。
     */
    getPath(path : Path = new Path([])) : Path {
        if(this.parent == null){

            return path;
        }
        let idx : number;
        if(this.parent.fnc == this){
            idx = -1;
        }
        else{

            idx = this.argIdx();
        }

        path.indexes.unshift(idx);
        return this.parent.getPath(path);
    }

    /**
     * @brief 親参照をたどって根の演算ノードを取得する。
     * @return 取得・生成した演算・関数適用の数式ノード。
     */
    getRoot() : App {
        if(this.parent == null){
            if(this instanceof App){
                return this;
            }
            assert(false);
        }

        return this.parent!.getRoot();
    }

    /**
     * @brief この項を含む根の等式の辺番号を求める。
     * @return 取得・生成した数値。
     */
    getRootEqSideIdx() : number {
        for(let term : Term = this; term.parent != null; term = term.parent){
            if(term.parent.isRootEq()){
                return term.argIdx();
            }
        }

        throw new MyError();
    }

    /**
     * @brief この項を含む根の等式の直接の辺を取得する。
     * @return この項が属する等式の辺。等式に属さなければnull。
     */
    getEqSide() : Term | null {
        for(let term : Term = this; term.parent != null; term = term.parent!){
            if(term.parent.isRootEq()){
                return term;
            }
        }

        return null;
    }

    /**
     * @brief 数式木の親参照を更新する。
     * @param parent 所属する親要素。
     */
    setParent(parent : App | null){
        this.parent = parent;
        this.value.parent = this;
    }

    /**
     * @brief 数式ノードへ表示順の番号を割り当てる。
     */
    setTabIdx(){
        this.tabIdx = ++Term.tabIdxCnt;
    }

    /**
     * @brief 数式木の親参照が指定した親と整合するか検査する。
     * @param parent 所属する親要素。
     */
    verifyParent(parent : App | null){
        assert(this.parent == parent);
        assert(this.value.parent == this)
    }

    /**
     * @brief 根から数式木の親参照の整合を検査する。
     */
    verifyParent2(){
        this.verifyParent(this.parent);
    }

    /**
     * @brief 親の子参照を指定項へ置き換える。
     * @param target 照合または変更の対象。
     */
    replaceTerm(target : Term){
        const app : App = this.parent!;
        assert(app != null, "replace");

        if(app.fnc == this){
            app.fnc = target;
        }
        else{
            const idx = app.args.findIndex(
                /**
                 * @brief 位置を求める対象が条件を満たすか調べる。
                 * @param x X成分または演算の入力値。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x == this);
            assert(idx != -1, "replace idx");
            app.args[idx] = target;
        }

        target.parent = app;
    }

    /**
     * @brief 親の引数列内での位置を求める。
     * @return 取得・生成した数値。
     */
    argIdx() : number {
        if(this.parent == null){
            throw new MyError();
        }

        const idx = this.parent.args.indexOf(this);
        assert(idx != -1, "arg idx");

        return idx;
    }

    /**
     * @brief 親の引数列内で項を指定方向へ移動する。
     * @param diff 変化量。
     */
    argShift(diff : number){
        const idx = this.argIdx();
        const parent = this.parent as App;
        parent.args.splice(idx, 1);
        parent.args.splice(idx + diff, 0, this);
    }

    /**
     * @brief 親の引数列からこの項を除く。
     */
    remArg() {
        if(this.parent == null){
            throw new MyError();
        }

        const idx = this.argIdx();
        this.parent.args.splice(idx, 1);

        if(this.parent.args.length == 1){
            // this.parent.oneArg();
        }
    }

    /**
     * @brief 数式本体へ係数を付けた表記を生成する。
     * @param text 表示・解析・読み上げに使う文字列。
     * @param in_tex TeX用の表現を作る場合はtrue。
     * @return 取得・生成した文字列。
     */
    putValue(text : string, in_tex : boolean) : string {
        let val : string;

        if(this instanceof ConstNum){

            val = text;
        }
        else{

            assert(this.value instanceof Rational);
            if(this.value.fval() == 1){
                val = text;
            }
            else if(this.value.fval() == -1){
                if(this.isAdd()){

                    val = `- (${text})`;
                }
                else{

                    val = `- ${text}`;
                }
            }
            else if(this.value.denominator == 1){

                const opr = (in_tex ? "\\cdot" : "*");
                if(this.isAdd()){
                    val = `${this.value.numerator} ${opr} (${text})`
                }
                else{
                    val = `${this.value.numerator} ${opr} ${text}`
                }
            }
            else{
                throw new MyError();
            }
        }

        if(in_tex){

            if(this.colored()){
                return `{\\color{${this.colorName}} ${val}}`;
            }

            if(this.canceled){
                return `\\cancel{${val}}`
            }
        }

        return val;
    }

    /**
     * @brief 係数を外側で扱うための数式本体の文字列を生成する。
     * @return 取得・生成した文字列。
     */
    str2() : string {
        assert(false, "str2");
        return "";
    }

    /**
     * @brief 係数を含む数式の文字列表現を生成する。
     * @return 取得・生成した文字列。
     */
    str() : string {
        const text = this.str2();
        return this.putValue(text, false);
    }

    /**
     * @brief 対象をログ表示用の文字列へ変換する。
     * @return function toString() { [native code] }
     */
    toString() : string {
        return this.str();
    }


    /**
     * @brief 項の識別子と強調状態をTeXの属性へ埋め込む。
     * @param text 表示・解析・読み上げに使う文字列。
     * @return 取得・生成した文字列。
     */
    htmldata(text : string) : string {
        termDic[this.id] = this;
        return `\\htmlData{id=${this.id}, tabidx=${this.tabIdx}}{${text}}`;
    }
    
    /**
     * @brief 対象の係数と構造をTeXへ変換する。
     * @return 取得・生成した文字列。
     */
    tex() : string {
        let text = this.tex2();

        if(this.colored()){

            text = `{\\color{${this.colorName}} ${this.putValue(text, true)}}`;
            // return this.htmldata(this.putValue(text, true));
        }
        else{

            text = this.putValue(text, true);
        }

        if(this instanceof ConstNum || this instanceof RefVar || this instanceof App){
            text = `\\htmlId{tex-term-${this.id}}{${text}}`;
        }

        return text;
    }

    /**
     * @brief 指定名の演算・関数適用ノードか調べる。
     * @param fnc_name 関数または演算子の名前。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isApp(fnc_name : string) : boolean {
        return this instanceof App && this.fncName == fnc_name;
    }

    /**
     * @brief 演算子として扱う項か調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isOperator() : boolean {
        return this instanceof App && this.precedence() != -1;
    }

    /**
     * @brief 名前付き関数として扱う項か調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isNamedFnc() : boolean {
        return this instanceof RefVar && isLetter(this.name[0]);
    }

    /**
     * @brief 演算子を関数部に持つ適用か調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isOprFnc() : boolean {
        return this instanceof RefVar && ! isLetter(this.name[0]);
    }

    /**
     * @brief 等式ノードか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isEq() : boolean {
        return this instanceof App && (this.fncName == "==" || this.fncName == "=");
    }

    /**
     * @brief 親を持たない等式ノードか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isRootEq() : boolean {
        return this.isEq() && this.parent == null;
    }

    /**
     * @brief リストのノードか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isList() : boolean {
        return this instanceof App && this.fncName == "[]";
    }

    /**
     * @brief 加算ノードか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isAdd() : boolean {
        return this instanceof App && this.fncName == "+";
    }

    /**
     * @brief 減算ノードか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isSub() : boolean {
        return this instanceof App && this.fncName == "-";
    }

    /**
     * @brief 乗算ノードか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isMul() : boolean {
        return this instanceof App && this.fncName == "*";
    }

    /**
     * @brief 除算ノードか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isDiv() : boolean {
        return this instanceof App && this.fncName == "/";
    }

    /**
     * @brief ドット演算のノードか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isDot() : boolean {
        return this instanceof App && this.fncName == ".";
    }

    /**
     * @brief 平方根のノードか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isSqrt() : boolean {
        return this instanceof App && this.fncName == "sqrt";
    }

    /**
     * @brief 数値としてゼロを表す項か調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isZero() : boolean {
        return this.value.numerator == 0;
    }

    /**
     * @brief 指定した数値を表す項か調べる。
     * @param n 要素数または演算の入力値。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isValue(n : number) : boolean {
        return this instanceof ConstNum && this.value.fval() == n;
    }

    /**
     * @brief 数値1の定数か調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isOne() : boolean {
        return this.isValue(1);
    }

    /**
     * @brief 項の係数が1か調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isValueOne() : boolean {
        return this.value.is(1);
    }

    /**
     * @brief 整数として表せるか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isInt() : boolean {
        return this instanceof ConstNum && this.value.isInt();
    }

    /**
     * @brief 自然対数の底の記号か調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isE() : boolean {
        return this instanceof RefVar && this.name == "e";
    }

    /**
     * @brief 虚数単位の記号か調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isI() : boolean {
        return this instanceof RefVar && this.name == "i";
    }

    /**
     * @brief 微分として扱うノードか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isDiff() : boolean {
        return this instanceof App && (this.fncName == "diff" || this.fncName == "pdiff");
    }

    /**
     * @brief 極限として扱うノードか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isLim() : boolean {
        return this instanceof App && this.fncName == "lim";
    }

    /**
     * @brief 等式の左辺を取得する。
     * @return 取得・生成した数式の項。
     */
    leftSide() : Term {
        assert(this.isEq());
        return (this as unknown as App).args[0];
    }

    /**
     * @brief 等式の右辺を取得する。
     * @return 取得・生成した数式の項。
     */
    rightSide() : Term {
        assert(this.isEq());
        return (this as unknown as App).args[1];
    }

    /**
     * @brief 除算の分子側を取得する。
     * @return 取得・生成した数式の項。
     */
    dividend() : Term {
        assert(this.isDiv());
        return (this as any as App).args[0];
    }

    /**
     * @brief 除算の分母側を取得する。
     * @return 取得・生成した数式の項。
     */
    divisor() : Term {
        assert(this.isDiv());
        return (this as any as App).args[1];
    }

    /**
     * @brief 整数として扱う数値を取得する。
     */
    int() : number {
        throw new MyError();
    }


    /**
     * @brief 指定した変数への依存を数式木から調べる。
     * @param dvar 微分の対象とする変数。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    depend(dvar : RefVar) : boolean {
        return allTerms(this).some(
            /**
             * @brief 条件を満たす要素があるか調べるための判定を行う。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => dvar.eq(x));
    }

    /**
     * @brief 対応している定数・変数・平方根の式を数値評価する。
     * @return 取得・生成した数値。
     */
    calc() : number {
        if(this instanceof Rational){
            return this.fval();
        }
        else if(this instanceof ConstNum){
            return this.value.fval();
        }
        else if(this instanceof RefVar){
            const data = this.refVar!.expr;
            if(data instanceof Term){
                return data.calc();
            }
            else{
                throw new MyError("unimplemented");
            }
        }
        else if(this instanceof App){
            const app = this;
            if(app.isApp("sqrt")){
                assert(app.args.length == 1);
                return Math.sqrt(app.args[0].calc());
            }
            else{
                throw new MyError("unimplemented");
            }
        }
        throw new MyError("unimplemented");
    }

    /**
     * @brief 別の数値定数の係数をコピーする。
     * @param cns 数値定数の項。
     */
    copyValue(cns : ConstNum){
        assert(this instanceof ConstNum);
        this.value.set(cns.value.numerator, cns.value.denominator);
    }

    /**
     * @brief 数式木を階層付きでログへ出力する。
     * @param nest 診断表示の階層の深さ。
     */
    dmpTerm(nest : string){
        if(this instanceof App){

            msg(`${nest}${this.id}`);
            this.fnc.dmpTerm(nest + "\t");
            this.args.forEach(
                /**
                 * @brief 各要素へ表示・状態の更新を適用する。
                 * @param x X成分または演算の入力値。
                 */
                x => x.dmpTerm(nest + "\t"));
        }
        else{

            msg(`${nest}${this.id}:${this.str()}`);
        }
    }

    /**
     * @brief 数式木内の項を列挙する。
     * @return 取得・生成した数式の項の配列。
     */
    allTerms() : Term[] {
        return [this];
    }

    /**
     * @brief 数式木内の項を指定配列へ追加する。
     * @param terms 対象の項の配列。
     */
    getAllTerms(terms : Term[]){
        terms.push(this);
        if(this instanceof App){
            this.fnc.getAllTerms(terms);
            this.args.forEach(
                /**
                 * @brief 各要素へ表示・状態の更新を適用する。
                 * @param x X成分または演算の入力値。
                 */
                x => x.getAllTerms(terms));
        }
    }

    /**
     * @brief 数式木内の識別子参照を列挙する。
     * @return 取得・生成した変数参照の項の配列。
     */
    allIdRefs() : RefVar[] {
        return this.allTerms().filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof RefVar && isUnicodeLetter(x.name[0])) as RefVar[];
    }

    /**
     * @brief 現在の数式の文字列をキャッシュする。
     */
    setString(){
        this.allTerms().forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した文字列。
             */
            x => x.cachedString = `${x}`);
    }

    /**
     * @brief 指定項がこの数式木に含まれるか調べる。
     * @param term 対象となる数式の項。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    includesTerm(term : Term) : boolean {
        if(this instanceof App){
            return this.allTerms().includes(term);
        }
        else{
            return this == term;
        }
    }
}

/**
 * @brief 数式木の添字経路を表す。
 * @details 数式木を子の添字でたどる。-1は通常の引数ではなく関数適用のfncを指す。
 */
export class Path extends Term {
    /**
     * @brief 親から子をたどる添字の列。
     */
    indexes : number[] = [];

    /**
     * @brief 数式木の添字経路を初期化する。
     * @param indexes 子をたどる添字の列。
     */
    constructor(indexes : number[]){
        super();
        this.indexes = indexes.slice();
    }

    /**
     * @brief 係数と派生型が扱う構造の一致を調べる。
     * @param trm 対象の数式の項。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    equal(trm : Term) : boolean {
        return super.equal(trm) && trm instanceof Path && range(this.indexes.length).every(
            /**
             * @brief すべての要素に要求する条件を判定する。
             * @param i 対象の添字。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            i => this.indexes[i] == trm.indexes[i]);
    }

    /**
     * @brief 構造の照合に用いる識別文字列を生成する。
     */
    strid() : string{
        throw new MyError();
    }

    /**
     * @brief 係数を含む数式の文字列表現を生成する。
     * @return 取得・生成した文字列。
     */
    str() : string {
        return `#${this.indexes.join(pathSep)}`;
    }

    /**
     * @brief 係数を外側で処理するためのTeX本体を生成する。
     * @return 取得・生成した文字列。
     */
    tex2() : string {
        assert(false, "path:tex2");
        return "";
    }

    /**
     * @brief 表示属性や係数を含む対象の複製を作る。
     * @return 取得・生成した数式の項。
     */
    clone() : Term {
        const path = new Path(this.indexes);
        this.copy(path);

        return path;
    }

    /**
     * @brief 記録した添字経路に従って数式木内の項を取得する。
     * @param root 操作する数式木の根。
     * @param get_parent 経路の親を取得する場合はtrue。
     * @return 取得・生成した数式の項。
     */
    getTerm(root : App, get_parent : boolean = false) : Term {
        if(this.indexes.length == 0){
            return root;
        }
    
        let app = root;

        const last_i = (get_parent ? this.indexes.length - 2 : this.indexes.length - 1);

        for(const [i, idx] of this.indexes.entries()){
            if(i == last_i){
    
                return (idx == -1 ? app.fnc : app.args[idx]);
            }
            else{
                app = (idx == -1 ? app.fnc : app.args[idx]) as App;
                assert(app instanceof App, "pass:get term");
            }
        }
        throw new MyError("get term");
    }
}


/**
 * @brief 宣言された変数を表す。
 */
export class Variable {
    /**
     * @brief 対象の名前。
     */
    name : string;
    /**
     * @brief 変数に指定した型を表す数式。
     */
    type : Term | undefined;
    /**
     * @brief 変数の初期値を表す項。
     */
    init : Term | undefined;
    /**
     * @brief 変数に対応する式。
     */
    expr : Term | undefined;

    /**
     * @brief 宣言された変数を初期化する。
     * @param name 対象の名前。
     * @param type 作成または判定する種類。
     * @param init 変数の初期値を表す項。
     */
    constructor(name : string, type : Term | undefined, init : Term | undefined){
        variables.push(this);
        this.name = name;
        if(type != undefined){

            this.type = type.clone();
        }

        if(init != undefined){

            this.init = init.clone();
        }
    }

    /**
     * @brief 表示属性や係数を含む対象の複製を作る。
     * @return 取得・生成した宣言された変数。
     */
    clone() : Variable {
        const type = this.type != undefined ? this.type.clone() : undefined;
        const init = this.init != undefined ? this.init.clone() : undefined;

        const va = new Variable(this.name, type, init);
        va.expr = this.expr != undefined ? this.expr.clone() : undefined;
        
        return va;
    }

    /**
     * @brief 対象をログ表示用の文字列へ変換する。
     * @return function toString() { [native code] }
     */
    toString() : string {
        let s = this.name;
        if(this.type != undefined){
            s += ` : ${this.type}`;
        }
        if(this.init != undefined){
            s += ` = ${this.init}`;
        }

        return s;
    }
}

/**
 * @brief 変数参照の項を表す。
 */
export class RefVar extends Term{
    /**
     * @brief 対象の名前。
     */
    name: string;
    /**
     * @brief 参照先となる変数宣言。
     */
    refVar! : Variable | undefined;

    /**
     * @brief 変数参照の項を初期化する。
     * @param name 対象の名前。
     */
    constructor(name: string){
        super();
        this.name = name;
    }

    /**
     * @brief 係数と派生型が扱う構造の一致を調べる。
     * @param trm 対象の数式の項。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    equal(trm : Term) : boolean {
        return super.equal(trm) && trm instanceof RefVar && this.name == trm.name;
    }

    /**
     * @brief 構造の照合に用いる識別文字列を生成する。
     * @return 取得・生成した文字列。
     */
    strid() : string{
        if(this.value.is(1)){

            return `${this.name}`;
        }
        else{

            return `${this.value} ${this.name}`;
        }
    }

    /**
     * @brief 表示属性や係数を含む対象の複製を作る。
     * @return 取得・生成した変数参照の項。
     */
    clone() : RefVar {
        const ref = new RefVar(this.name);
        this.copy(ref);

        return ref;
    }

    /**
     * @brief 派生型の複製処理を呼び出す。
     * @return 取得・生成した数式の項。
     */
    clone2() : Term {
        const term = this.clone();
        term.refVar = this.refVar;

        return term;
    }

    /**
     * @brief 係数を外側で扱うための数式本体の文字列を生成する。
     * @return 取得・生成した文字列。
     */
    str2() : string {
        return this.name;
    }

    /**
     * @brief 係数を外側で処理するためのTeX本体を生成する。
     * @return 取得・生成した文字列。
     */
    tex2() : string {
        return texName(this.name);
    }
}


/**
 * @brief 数値定数の項を表す。
 */
export class ConstNum extends Term{
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text : string;
    /**
     * @brief 原点を表すゼロベクトルを生成する。
     * @return 取得・生成した数値定数の項。
     */
    static zero() : ConstNum {
        return new ConstNum(0);
    }

    /**
     * @brief 値1を表す新しい値を生成する。
     * @return 取得・生成した数値定数の項。
     */
    static one() : ConstNum {
        return new ConstNum(1);
    }

    /**
     * @brief 数値定数の項を初期化する。
     * @param numerator 有理数係数の分子。
     * @param denominator 有理数係数の分母。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    constructor(numerator : number, denominator : number = 1, text : string = ""){
        super();
        this.value = new Rational(numerator, denominator);
        if(text != ""){

            this.text = text;
        }
        else{
            if(denominator == 1){
                this.text = `${numerator}`;
            }
            else{
                this.text = `${numerator} / ${denominator}`;
            }
        }
    }

    /**
     * @brief 係数と派生型が扱う構造の一致を調べる。
     * @param trm 対象の数式の項。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    equal(trm : Term) : boolean {
        return super.equal(trm);
    }

    /**
     * @brief 構造の照合に用いる識別文字列を生成する。
     * @return 取得・生成した文字列。
     */
    strid() : string{
        return `${this.value}`;
    }

    /**
     * @brief 有理数係数から数値定数の項を生成する。
     * @param r 演算する有理数係数。
     * @return 取得・生成した数値定数の項。
     */
    static fromRational(r : Rational) : ConstNum {
        return new ConstNum(r.numerator, r.denominator);
    }

    /**
     * @brief 表示属性や係数を含む対象の複製を作る。
     * @return 取得・生成した数値定数の項。
     */
    clone() : ConstNum {
        const cns = new ConstNum(this.value.numerator, this.value.denominator);
        this.copy(cns);

        return cns;
    }

    /**
     * @brief 係数を含む数式の文字列表現を生成する。
     * @return 取得・生成した文字列。
     */
    str() : string {
        return this.value.toString();        
    }

    /**
     * @brief 係数を外側で処理するためのTeX本体を生成する。
     * @return 取得・生成した文字列。
     */
    tex2() : string {
        return this.value.tex();
    }

    /**
     * @brief 整数として表せるか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isInt() : boolean {
        return this.value.isInt();
    }

    /**
     * @brief 整数として扱う数値を取得する。
     * @return 取得・生成した数値。
     */
    int() : number {
        return this.value.int();
    }
}


/**
 * @brief 文字列の項を表す。
 */
export class Str extends Term{
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text : string;

    /**
     * @brief 文字列の項を初期化する。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    constructor(text : string){
        super();
        this.text = text;
    }

    /**
     * @brief 係数と派生型が扱う構造の一致を調べる。
     * @param trm 対象の数式の項。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    equal(trm : Term) : boolean {
        return trm instanceof Str && trm.text == this.text;
    }

    /**
     * @brief 構造の照合に用いる識別文字列を生成する。
     * @return 取得・生成した文字列。
     */
    strid() : string{
        return `"${this.text}"`;
    }

    /**
     * @brief 表示属性や係数を含む対象の複製を作る。
     * @return 取得・生成した文字列の項。
     */
    clone() : Str {
        return new Str(this.text);
    }

    /**
     * @brief 係数を含む数式の文字列表現を生成する。
     * @return 取得・生成した文字列。
     */
    str() : string {
        return this.strid();        
    }

    /**
     * @brief 係数を外側で処理するためのTeX本体を生成する。
     * @return 取得・生成した文字列。
     */
    tex2() : string {
        return this.strid();
    }
}

/**
 * @brief 演算・関数適用の数式ノードを表す。
 */
export class App extends Term{
    /**
     * @brief 適用する関数または演算子の項。
     */
    fnc : Term;
    /**
     * @brief 引数として渡された項または読み上げ対象。
     */
    args: Term[];
    /**
     * @brief 表示時に括弧を省く指定。
     */
    remParentheses : boolean = false;

    /**
     * @brief 入力内の開始位置と終了位置。
     */
    static startEnd : {
        /**
         * @brief キーに対応する値の型を定める。
         * @param start 範囲の開始位置。
         * @return 取得・生成した文字列。
         */
        [start : string] : string } = {
        "(" : ")",
        "[" : "]",
        "{" : "}",
    }

    /**
     * @brief 関数部を変数参照として取得する。
     * @return 関数が変数参照ならその項、それ以外はnull。
     */
    get refVar() : RefVar | null {
        if(this.fnc != null && this.fnc instanceof RefVar){
            return this.fnc;
        }
        else{
            return null;
        }
    }

    /**
     * @brief 関数部の名前を取得する。
     * @return 取得・生成した文字列。
     */
    get fncName() : string {
        if(this.fnc instanceof RefVar){
            return this.fnc.name;
        }
        else{
            return `no-fnc-name`;
        }
    }


    /**
     * @brief 演算・関数適用の数式ノードを初期化する。
     * @param fnc 適用する関数・演算子、または通知先。
     * @param args 引数として渡す値の列。
     */
    constructor(fnc: Term, args: Term[]){
        super();
        this.fnc    = fnc;
        this.fnc.parent = this;

        this.args   = args.slice();

        this.args.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             * @return 更新後のこのインスタンス。
             */
            x => x.parent = this);
    }

    /**
     * @brief 係数と派生型が扱う構造の一致を調べる。
     * @param trm 対象の数式の項。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    equal(trm : Term) : boolean {
        if(super.equal(trm) && trm instanceof App){
            if(this.fnc.equal(trm.fnc)){
                if(this.args.length == trm.args.length){
                    return range(this.args.length).every(
                        /**
                         * @brief すべての要素に要求する条件を判定する。
                         * @param i 対象の添字。
                         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                         */
                        i => this.args[i].equal(trm.args[i]));
                }
            }
        }

        return false;
    }


    /**
     * @brief 構造の照合に用いる識別文字列を生成する。
     * @return 取得・生成した文字列。
     */
    strid() : string{
        let s : string;
        if(this.fnc.isOprFnc()){
            s = "(" + this.args.map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param x X成分または演算の入力値。
                 * @return 取得・生成した文字列。
                 */
                x => x.strid()).join(this.fncName) + ")";
        }
        else{
            s = `${this.fncName}(${this.args.map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param x X成分または演算の入力値。
                 * @return 取得・生成した文字列。
                 */
                x => x.strid()).join(", ")})`;

        }
        if(this.value.is(1)){

            return s;
        }
        else{

            return `${this.value} ${s}`;
        }
    }

    /**
     * @brief 表示属性や係数を含む対象の複製を作る。
     * @return 取得・生成した演算・関数適用の数式ノード。
     */
    clone() : App {
        const app = new App(this.fnc.clone(), this.args.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した数式の項。
             */
            x => x.clone()));

        this.copy(app);

        return app;
    }

    /**
     * @brief 派生型の複製処理を呼び出す。
     * @return 取得・生成した演算・関数適用の数式ノード。
     */
    clone2() : App {
        const app = new App(this.fnc.clone2(), this.args.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した数式の項。
             */
            x => x.clone2()));

        this.copy(app);

        return app;
    }

    /**
     * @brief 数式木の親参照を更新する。
     * @param parent 所属する親要素。
     */
    setParent(parent : App | null){
        super.setParent(parent);

        this.fnc.setParent(this);

        this.args.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.setParent(this));
    }

    /**
     * @brief 数式ノードへ表示順の番号を割り当てる。
     */
    setTabIdx(){
        super.setTabIdx();
        this.fnc.setTabIdx();
        this.args.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.setTabIdx());
    }


    /**
     * @brief 数式木の親参照が指定した親と整合するか検査する。
     * @param parent 所属する親要素。
     */
    verifyParent(parent : App | null){
        super.verifyParent(parent);

        this.fnc.verifyParent(this);

        this.args.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.verifyParent(this));
    }

    /**
     * @brief 係数を外側で扱うための数式本体の文字列を生成する。
     * @return 取得・生成した文字列。
     */
    str2() : string {
        const args = this.args.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した文字列。
             */
            x => x.str());
        
        let text : string;
        if(this.fnc instanceof App){
            const args_s = args.join(", ");
            text = `(${this.fnc.str()})(${args_s})`;
        }
        else if(isLetterOrAt(this.fncName)){
            const args_s = args.join(", ");
            text = `${this.fncName}(${args_s})`;
        }
        else{
            if(this.fncName == "+"){
                text = "";
                for(const [i, arg] of this.args.entries()){
                    if(i == 0){
                        text = args[0];
                    }
                    else{

                        if(arg.value.fval() < 0){

                            text += ` ${args[i]}`;
                        }
                        else{

                            text += ` + ${args[i]}`;
                        }
                    }
                }
            }
            else{

                text = args.join(` ${this.fncName} `);
            }

        }

        if(this.isOperator() && this.parent != null && this.parent.isOperator()){
            if(this.parent.precedence() <= this.precedence()){
                return `(${text})`;
            }            
        }

        return text;
    }

    /**
     * @brief 係数を外側で処理するためのTeX本体を生成する。
     * @return 取得・生成した文字列。
     */
    tex2() : string {
        const args = this.args.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した文字列。
             */
            x => x.tex());

        let text : string;
        if(this.fnc instanceof App){

            const args_s = args.join(", ");
            text = `(${this.fnc.tex()})(${args_s})`;
        }
        else if(this.fncName == "lim"){
            switch(args.length){
            case 1:
                text = `\\lim ${args[0]}`;
                break;
            case 3:
                text = `\\lim_{${args[1]} \\to ${args[2]}} ${args[0]}`;
                break;
            default:
                throw new MyError();
            }
        }
        else if(this.fncName == "sum"){
            switch(args.length){
            case 1:
                text = `\\sum ${args[0]}`;
                break;
            case 3:
                text = `\\sum_{${args[1]}}^{${args[2]}} ${args[0]}`;
                break;
            case 4:
                text = `\\sum_{${args[1]}=${args[2]}}^{${args[3]}} ${args[0]}`;
                break;
            default:
                throw new MyError();
            }
        }
        else if(this.fncName == "log"){
            if(args.length == 1){
                text = `\\log ${args[0]}`;
            }
            else if(args.length == 2){
                text = `\\log_{${args[1]}} ${args[0]}`;
            }
            else{
                throw new MyError();
            }
        }
        else if(this.fncName == "{|}"){
            text = `\\{${args[0]} \\mid ${args[1]} \\}`;
        }
        else if(this.fncName == "in"){
            let ids : string;
            if(this.args[0].isApp(",")){

                ids = (this.args[0] as App).args.map(
                    /**
                     * @brief 各要素を出力用の値へ変換する。
                     * @param x X成分または演算の入力値。
                     * @return 取得・生成した文字列。
                     */
                    x => x.tex()).join(" , ");
            }
            else{
                ids = args[0];
            }
            text = `${ids} \\in ${args[1]}`;
        }
        else if(this.fncName == "complement"){
            text = `{ ${args[0]} }^c`;
        }
        else if(this.isDiff()){
            const n = (this.args.length == 3 ? `^{${args[2]}}`:``);

            const d = (this.fncName == "diff" ? "d" : "\\partial");

            if(this.args.length == 1){
                text = `(${args[0]})'`;
            }
            else if(args[0].indexOf("\\frac") == -1){

                text = `\\frac{ ${d} ${n} ${args[0]}}{ ${d}  ${args[1]}${n}}`;
            }
            else{

                text = `\\frac{ ${d} ${n} }{ ${d}  ${args[1]}${n}} (${args[0]})`;
            }
        }
        else if(isLetterOrAt(this.fncName)){
            if(["sin", "cos", "tan"].includes(this.fncName) && ! (this.args[0] instanceof App)){

                text = `${texName(this.fncName)} ${args[0]}`;
            }
            else if(this.fncName == "abs"){
                assert(args.length == 1, "tex2");
                text = `\\lvert ${args[0]} \\rvert`;
            }
            else if(this.fncName == "sqrt"){
                assert(args.length == 1, "tex2");
                text = `\\sqrt{${args[0]}}`;
            }
            else if(this.fncName == "nth_root"){
                assert(args.length == 2, "tex2");
                text = `\\sqrt[${args[1]}]{${args[0]}}`;
            }
            else if(isArithmeticToken(this.fncName) ){
                text = `${args[0]} ${texName(this.fncName)} ${args[1]}`;
            }

            else if(isRelationToken(this.fncName) || isArithmeticToken(this.fncName) ){
                text = `${args[0]} ${texName(this.fncName)} ${args[1]}`;
            }
            else{

                const args_s = args.join(", ");
                text = `${texName(this.fncName)}(${args_s})`;
            }
        }
        else{

            switch(this.fncName){
            case "+":
                switch(args.length){
                case 0: return " +[] ";
                case 1: return ` +[${args[0]}] `;
                }
                text = args.join(` `);
                break

            case "/":
                if(this.args.length != 2){
                    throw new MyError();
                }
                text = `\\frac{${args[0]}}{${args[1]}}`;
                break

            case "^":
                if(this.args[0] instanceof App && ["sin","cos","tan"].includes(this.args[0].fncName)){

                    const app = this.args[0];
                    text = `${texName(app.fncName)}^{${args[1]}} ${app.args[0].tex()}`;
                }
                else{

                    text = `${args[0]}^{${args[1]}}`;
                }
                break

            default:
                if(args.length == 1){
                    text = `${texName(this.fncName)} ${args[0]}`;
                }
                else{
                    text = args.join(` ${texName(this.fncName)} `);
                }
                break
            }
        }

        if(this.parent != null){

            if(this.remParentheses){
                return `\\textbf{ {\\color{red} (} } ${text} \\textbf{ {\\color{red} )} }`;
            }
            else if((this.isAdd() || this.isMul()) && this.parent.fncName == "lim"){

                return `(${text})`;
            }
            else if(this.isOperator() && this.parent.isOperator() && !this.parent.isDiv()){
                if(this.parent.fncName == "^" && this.parent.args[1] == this){
                    return text;
                }

                if(this.parent.precedence() <= this.precedence()){
                    return `(${text})`;
                }            
            }

        }

        return text;
    }

    /**
     * @brief 演算子の表示上の優先順位を求める。
     * @return 取得・生成した数値。
     */
    precedence() : number {
        switch(this.fncName){
        case "^": 
            return 0;

        case "/": 
            return 1;

        case "*": 
            return 2;

        case "+": 
        case "-": 
            return 3;

        case "..":
            return 4;
        }

        return -1;
    }

    /**
     * @brief 指定位置の引数を取得する。
     * @param idx 対象の添字。
     * @return 取得・生成した数式の項。
     */
    getArg(idx : number){
        assert(0 <= idx && idx < this.args.length);
        return this.args[idx];
    }

    /**
     * @brief 指定位置の引数を置き換える。
     * @param trm 対象の数式の項。
     * @param idx 対象の添字。
     */
    setArg(trm : Term, idx : number){
        this.args[idx] = trm;
        trm.parent = this;
    }
    
    /**
     * @brief 引数を末尾へ追加する。
     * @param trm 対象の数式の項。
     */
    addArg(trm : Term){
        this.args.push(trm);
        trm.parent = this;
    }

    /**
     * @brief 引数列を空にする。
     */
    clearArgs(){
        this.args = [];
    }

    /**
     * @brief 複数の引数を末尾へ追加する。
     * @param trms 演算に渡す項の配列。
     */
    addArgs(trms : Term[]){
        this.args.push(... trms);
        trms.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             * @return 更新後のこのインスタンス。
             */
            x => x.parent = this);
    }

    /**
     * @brief 指定位置に引数を挿入する。
     * @param trm 対象の数式の項。
     * @param idx 対象の添字。
     */
    insArg(trm : Term, idx : number){
        this.args.splice(idx, 0, trm);
        trm.parent = this;
    }

    /**
     * @brief 指定位置に複数の引数を挿入する。
     * @param args 引数として渡す値の列。
     * @param idx 対象の添字。
     */
    insArgs(args : Term[], idx : number){
        assert(idx != -1, "ins parent mul 1");

        const args_cp = args.slice();
        while(args_cp.length != 0){
            const trm = args_cp.pop()!;
            this.insArg(trm, idx);
        }
    }

    /**
     * @brief 唯一の引数を取得する。
     * @details 引数が1個だけの加算や乗算を、唯一の引数で置き換える。
     */
    oneArg() {
        assert(this.args.length == 1, "one arg");

        // 唯一の引数
        const arg1 = this.args[0];

        // 加算や乗算を唯一の引数で置き換える。
        this.replaceTerm(arg1);

        // 唯一の引数の係数に、加算や乗算の係数をかける。
        arg1.value.setmul(this.value);
    }

    /**
     * @brief 数式木内の項を列挙する。
     * @return 取得・生成した数式の項の配列。
     */
    allTerms() : Term[] {
        const terms : Term[] = [];
        this.getAllTerms(terms);

        return terms;
    }

    /**
     * @brief 数式木内の強調表示を解除する。
     */
    clearHighlight(){
        const all_terms = this.allTerms();
        for(const term of all_terms){
            term.canceled = false;
            term.colorName = undefined;
        }
    }

    /**
     * @brief 識別子に対応する数式ノードを検索する。
     * @param id 対象の識別子。
     * @return 取得・生成した数式の項。
     */
    findTermById(id : number) : Term | undefined {
        return this.allTerms().find(
            /**
             * @brief 検索対象の要素が条件を満たすか調べる。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.id == id);
    }
}

/**
 * @brief 束縛変数を持つ数式ノードを表す。
 */
export class Binding extends App {
    /**
     * @brief 束縛する変数の配列。
     */
    vars : Variable[] = [];

    /**
     * @brief 束縛変数を持つ数式ノードを初期化する。
     * @param fnc 適用する関数・演算子、または通知先。
     * @param args 引数として渡す値の列。
     * @param vars 束縛する変数の配列。
     */
    constructor(fnc: Term, args: Term[], vars : Variable[]){
        super(fnc, args);
        this.vars = vars.slice();
    }

    /**
     * @brief 係数を外側で処理するためのTeX本体を生成する。
     */
    tex2() : string {
        throw new MyError();
    }

    /**
     * @brief 表示属性や係数を含む対象の複製を作る。
     * @return 取得・生成した束縛変数を持つ数式ノード。
     */
    clone() : Binding {
        const bnd = new Binding(this.fnc.clone(), this.args.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した数式の項。
             */
            x => x.clone()), this.vars.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した宣言された変数。
             */
            x => x.clone()));

        this.copy(bnd);

        return bnd;
    }

    /**
     * @brief 構造の照合に用いる識別文字列を生成する。
     * @return 取得・生成した文字列。
     */
    strid() : string {
        const strid = super.strid();
        const vars = this.vars.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した文字列。
             */
            x => `${x}`).join(", ");

        return `[${vars}:${strid}]`;
    }
}

/**
 * @brief 数式の構文解析器を表す。
 */
export class Parser {
    /**
     * @brief 未消費の字句の列。
     */
    tokens: Token[];
    /**
     * @brief 解析開始時の字句列の控え。
     */
    tokens_cp: Token[];
    /**
     * @brief 現在処理中の字句。
     */
    token!: Token;

    /**
     * @brief 数式の構文解析器を初期化する。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    constructor(text: string){
        this.tokens = lexicalAnalysis(text);
        if(this.tokens.length == 0){
            
        }
        this.tokens_cp = this.tokens.slice();

        this.next();
    }

    /**
     * @brief 読み取り位置を次の要素へ進める。
     */
    next(){
        if(this.tokens.length == 0){

            this.token = new Token(TokenType.eot, TokenSubType.unknown, "", 0);
        }
        else{

            this.token = this.tokens.shift()!;
        }
    }

    /**
     * @brief 現在の字句位置を含む構文エラーを通知する。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    showError(text : string){
        const i = this.tokens_cp.length - this.tokens.length;
        const words = this.tokens_cp.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した文字列。
             */
            x => x.text);

        words.splice(i, 0, `<<${text}>>`);
        msg(`token err:${words.join(" ")}`);
    }

    /**
     * @brief 指定の字句を確認して次の字句へ進む。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    nextToken(text : string){
        if(this.token.text != text){
            this.showError(text);
            throw new MyError();
        }

        this.next();
    }

    /**
     * @brief 現在の字句を取得する。
     * @return 取得・生成した文字列。
     */
    current(){
        return this.token.text;
    }

    /**
     * @brief 次の要素を消費せずに参照する。
     * @return 先読みした字句。対応する字句がなければnull。
     */
    peek() : Token | null {
        return this.tokens.length == 0 ? null : this.tokens[0];
    }

    /**
     * @brief 区切り記号に従って項の並びを読み取る。
     * @param terms 対象の項の配列。
     */
    readList(terms:Term[]) : void {
        while(true){
            const trm = this.LogicalExpression();
            terms.push(trm);

            if(this.token.text == ","){
                this.nextToken(",");
            }
            else{
                break;
            }
        }
    }

    /**
     * @brief 括弧で囲まれた引数列を読み取る。
     * @param start 範囲の開始位置。
     * @param end 範囲の終了位置。
     * @param app 演算・関数適用の数式ノード。
     */
    readArgs(start: string, end : string, app : App){
        this.nextToken(start);

        this.readList(app.args);
        app.args.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した演算・関数適用の数式ノード。
             */
            x => x.parent = app);

        this.nextToken(end);
    }

    /**
     * @brief 定数・識別子・括弧などの一次式を解析する。
     * @return 取得・生成した数式の項。
     */
    PrimaryExpression() : Term {
        let trm : Term;

        if(this.token.typeTkn == TokenType.identifier){
            let refVar = new RefVar(this.token.text);
            this.next();

            if(this.token.text == '('){

                if(["limit", "diff", "integrate"].includes(refVar.name) ){
                    this.nextToken("(");

                    const terms : Term[] = [];
                    this.readList(terms);

                    this.nextToken(")");

                    let bnd : Binding;
                    if(refVar.name == "limit"){
                        assert(terms.length == 3 && terms[1] instanceof RefVar);
                        const va = new Variable((terms[1] as RefVar).name, undefined, undefined);
                        terms.splice(1, 1);
                        bnd = new Binding(refVar, terms, [va]);
                    }
                    else if(refVar.name == "diff"){
                        assert(terms.length == 2 && terms[1] instanceof RefVar);
                        const va = new Variable((terms[1] as RefVar).name, undefined, undefined);
                        terms.splice(1, 1);
                        bnd = new Binding(refVar, terms, [va]);
                        
                    }
                    else if(refVar.name == "integrate"){
                        assert(terms.length == 4 && terms[1] instanceof RefVar);
                        const va = new Variable((terms[1] as RefVar).name, undefined, undefined);
                        terms.splice(1, 1);
                        bnd = new Binding(refVar, terms, [va]);                        
                    }
                    else{
                        throw new MyError();
                    }

                    return bnd;
                }
                else{

                    let app = new App(refVar, []);
                    this.readArgs("(", ")", app);

                    return app;
                }
            }
            else if(this.token.text == '['){

                let list = this.readBracketList();
                let app = new App(refVar, [list]);

                return app;
            }
            else if(this.token.text == "."){
                let app = new App(operator("."), [refVar]);

                do {
                    this.nextToken(".");

                    if(this.token.typeTkn == TokenType.identifier){
                    }
                    else if(isProof && this.token.typeTkn == TokenType.Number && this.token.subType == TokenSubType.integer){
                    }
                    else{
                        throw new MyError();
                    }

                    app.addArg(new RefVar(this.token.text));

                    this.next();
                
                } while(this.token.text == ".");

                return app;
            }
            else{

                return refVar;
            }
        }
        else if(this.token.typeTkn == TokenType.Number){
            let n = parseFloat(this.token.text);
            if(isNaN(n)){
                throw new MyError();
            }

            trm = new ConstNum(n, 1, this.token.text);
            this.next();
        }
        else if(this.token.typeTkn == TokenType.String){
            trm = new Str(this.token.text);
            this.next();
        }
        else if(this.token.typeTkn == TokenType.path){
            assert(this.token.text[0] == "#", "parse path");
            if(this.token.text == "#"){

                trm = new Path([]);
            }
            else{

                const indexes = this.token.text.substring(1).split(pathSep).map(
                    /**
                     * @brief 各要素を出力用の値へ変換する。
                     * @param x X成分または演算の入力値。
                     * @return 取得・生成した数値。
                     */
                    x => parseFloat(x));
                trm = new Path(indexes);
            }

            this.next();
        }
        else if(this.token.text == '('){

            this.next();
            trm = this.RelationalExpression();

            if(this.current() != ')'){
                throw new MyError();
            }
            this.next();

            if(this.token.text == '('){

                let app = new App(trm, []);
                this.readArgs("(", ")", app);

                return app;
            }

            return trm;
        }
        else if(this.token.text == '{'){

            this.next();
            const element = this.RelationalExpression();

            this.nextToken('|');

            const logic = this.LogicalExpression();

            this.nextToken('}');

            trm = new App(operator("{|}"), [element, logic]);
            return trm;
        }
        else{
            throw new MyError();
        }

        return trm;
    }

    /**
     * @brief べき乗を含む式を解析する。
     * @return 取得・生成した数式の項。
     */
    PowerExpression() : Term {
        const trm1 = this.PrimaryExpression();
        if(this.token.text == "^"){

            this.nextToken("^");

            const trm2 = this.PowerExpression();

            return new App(operator("^"), [trm1, trm2]);
        }

        return trm1;
    }

    /**
     * @brief 前置演算子を含む式を解析する。
     * @return 取得・生成した数式の項。
     */
    UnaryExpression() : Term {
        if (this.token.text == "-") {
            // 負号の場合

            this.nextToken("-");

            // 基本の式を読みます。
            const t1 = this.PowerExpression();

            // 符号を反転します。
            t1.value.numerator *= -1;

            return t1;
        }
        else {

            // 基本の式を読みます。
            return this.PowerExpression();
        }
    }

    
    /**
     * @brief 除算で結ばれた式を解析する。
     * @return 取得・生成した数式の項。
     */
    DivExpression() : Term {
        let trm1 = this.UnaryExpression();
        while(this.token.text == "/" || this.token.text == "%"){
            let app = new App(operator(this.token.text), [trm1]);
            this.next();

            while(true){
                let trm2 = this.UnaryExpression();
                app.addArg(trm2);
                
                if(this.token.text == app.fncName){
                    this.next();
                }
                else{
                    trm1 = app;
                    break;
                }
            }
        }
    
        return trm1;
    }

    
    /**
     * @brief 乗算を含む式を解析する。
     * @return 取得・生成した数式の項。
     */
    MultiplicativeExpression() : Term {
        let trm1 = this.DivExpression();
        if(this.current() != "*"){
            return trm1;
        }

        while(this.current() == "*"){
            let app = new App(operator(this.token.text), [trm1]);
            this.next();

            while(true){
                let trm2 = this.DivExpression();
                app.addArg(trm2);
                
                if(this.token.text == app.fncName){
                    this.next();
                }
                else{
                    trm1 = app;
                    break;
                }
            }
        }

        if(attachFactor && trm1 instanceof App && trm1.args[0] instanceof ConstNum && !(trm1.args[1] instanceof ConstNum)){
            const num = trm1.args[0];
            trm1.value.setmul(num.value);
            num.remArg();
            return trm1;
        }
    
        return trm1;
    }
    
    /**
     * @brief 加減算を含む式を解析する。
     * @return 取得・生成した数式の項。
     */
    AdditiveExpression() : Term {
        let nagative : boolean = false;
        if(this.token.text == "-"){
            nagative = true;
            this.next();
        }

        const trm1 = this.MultiplicativeExpression();
        if(nagative){
            trm1.value.numerator *= -1;
        }

        if(this.token.text == "+" || this.token.text == "-"){
            let app = new App(operator("+"), [trm1]);

            while(this.token.text == "+" || this.token.text == "-"){
                const opr = this.token.text;
                this.next();

                const trm2 = this.MultiplicativeExpression();
                if(opr == "-"){
                    trm2.value.numerator *= -1;
                }

                app.addArg(trm2);
            }

            return app;
        }

        return trm1;
    }

    /**
     * @brief 区間表記を含む式を解析する。
     * @return 取得・生成した数式の項。
     */
    IntervalExpression() : Term {
        const trm1 = this.AdditiveExpression();
        if(this.token.text == ".."){

            this.nextToken("..");

            const trm2 = this.AdditiveExpression();

            return new App(operator(".."), [trm1, trm2]);
        }

        return trm1;
    }

    /**
     * @brief 算術式を解析する。
     * @return 取得・生成した数式の項。
     */
    ArithmeticExpression() : Term {
        const trm1 = this.IntervalExpression();

        if(! isArithmeticToken(this.current())){
            return trm1;
        }

        const app = new App(operator(this.current()), [trm1]);
        while( isArithmeticToken(this.current()) ){
            this.next();

            const trm2 = this.IntervalExpression();
            app.addArg(trm2);
        }

        return app;
    }

    /**
     * @brief 識別子の並びを変数参照として読み取る。
     * @return 取得・生成した変数参照の項の配列。
     */
    readIds() : RefVar[]{
        const ref_vars : RefVar[] = [];

        while(true){
            const id = this.token;
            assert(id.typeTkn == TokenType.identifier);

            this.next();

            ref_vars.push(new RefVar(id.text));

            if(this.token.text == ","){
                this.nextToken(",");
            }
            else{
                break;
            }
        }

        return ref_vars;
    }

    /**
     * @brief 変数の宣言を数式ノードとして読み取る。
     * @return 取得・生成した演算・関数適用の数式ノード。
     */
    VariableDeclaration() : App {
        const ref_vars = this.readIds();
        
        const id_list = new App(operator(","), ref_vars);

        this.nextToken("in");

        const set = this.ArithmeticExpression();

        return new App(operator("in"), [id_list, set]);
    }

    /**
     * @brief 角括弧のリストを読み取る。
     * @return 取得・生成した演算・関数適用の数式ノード。
     */
    readBracketList() : App {
        const ref = new RefVar("[]");
        const app = new App(ref, []);
        this.readArgs("[", "]", app as App);

        return app;
    }

    /**
     * @brief 比較演算子で結ばれた式を解析する。
     * @param in_and 論理積の内側で解析する場合はtrue。
     * @return 取得・生成した数式の項。
     */
    RelationalExpression(in_and : boolean = false) : Term {
        const next_token = this.peek();
        if(! isProof){

            if(in_and && this.token.typeTkn == TokenType.identifier && next_token != null && next_token.text == ","){
                return this.VariableDeclaration();
            }
        }

        let trm1 : Term;
        if(this.token.text == "["){
            trm1 = this.readBracketList();
        }
        else{

            trm1 = this.ArithmeticExpression();
        }

        while(isRelationToken(this.token.text)){
            let app = new App(operator(this.token.text), [trm1]);
            this.next();

            while(true){
                let trm2 = this.ArithmeticExpression();
                app.addArg(trm2);
                
                if(this.token.text == app.fncName){
                    this.next();
                }
                else{
                    trm1 = app;
                    break;
                }
            }
        }

        return trm1;
    }

    /**
     * @brief 論理積で結ばれた式を解析する。
     * @return 取得・生成した数式の項。
     */
    AndExpression() : Term {
        const trm1 = this.RelationalExpression(true);

        if(! [";", "&&"].includes(this.token.text)){

            return trm1;
        }

        const app = new App(operator("&&"), [trm1]);

        while( [";", "&&"].includes(this.token.text) ){
            this.next();

            const trm2 = this.RelationalExpression(true);
            app.addArg(trm2);
        }

        return app;
    }

    /**
     * @brief 論理和で結ばれた式を解析する。
     * @return 取得・生成した数式の項。
     */
    OrExpression() : Term {
        const trm1 = this.AndExpression();

        if(this.current() != "||"){

            return trm1;
        }

        const app = new App(operator("||"), [trm1]);

        while( this.current() == "||" ){
            this.next();

            const trm2 = this.AndExpression();
            app.addArg(trm2);
        }

        return app;
    }

    /**
     * @brief 論理式を解析する。
     * @return 取得・生成した数式の項。
     */
    LogicalExpression(){
        const trm1 = this.OrExpression();

        if([ "=>", "⇔", "→" ].includes(this.token.text)){
            const opr = this.token.text;

            this.next();

            let trm2 = this.OrExpression();
            return new App(operator(opr), [trm1, trm2]);    
        }
        else{
            
            return trm1;
        }
    }

    /**
     * @brief 入力全体を一つの数式として解析する。
     * @return 取得・生成した数式の項。
     */
    RootExpression() : Term {
        let ret : Term;

        if(this.token.text == "let"){
            this.next();

            const app = this.VariableDeclaration();
            if(this.token.text as any != ","){
                ret = app;
            }
            else{

                const and = new App(operator("&&"), [app]);
                while(this.token.text as any == ","){
                    this.next();

                    const app2 = this.VariableDeclaration();
                    and.addArg(app2);
                }

                ret = and;
            }
        }
        else if(isRelationToken(this.token.text)){
            let app = new App(operator(this.token.text), []);
            this.next();

            let trm = this.ArithmeticExpression();
            app.addArg(trm);

            ret = app;
        }
        else{
    
            ret = this.LogicalExpression();
        }
    
        ret.setString();
        return ret;
    }
}

/**
 * @brief 演算子名を持つ変数参照を生成する。
 * @param opr 処理する演算子。
 * @return 取得・生成した変数参照の項。
 */
export function operator(opr : string) : RefVar {
    return new RefVar(opr);
}

/**
 * @brief 数式木内の項を指定配列へ追加する。
 * @param t 補間率または対象の項。
 * @param terms 対象の項の配列。
 */
export function getAllTerms(t : Term, terms: Term[]){
    terms.push(t);

    if(t instanceof App){
        assert(t.fnc != null, "get all terms");
        getAllTerms(t.fnc, terms);

        t.args.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => getAllTerms(x, terms));
    }
}

/**
 * @brief 数式木内の項を列挙する。
 * @param trm 対象の数式の項。
 * @return 取得・生成した数式の項の配列。
 */
export function allTerms(trm : Term) : Term[] {
    const terms : Term[] = [];
    getAllTerms(trm, terms);

    return terms;
}
