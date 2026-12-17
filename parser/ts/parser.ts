/**
 * @file parser/ts/parser.ts
 * @brief 数式の構文木と演算・比較・変数参照を表すモデル、および再帰下降パーサー。
 */

import { TokenType, isLetter, isLetterOrAt, Token, lexicalAnalysis, TokenSubType, isUnicodeLetter } from "./lex.js";

import { assert, MyError, msg, range } from "./parser_util.js";


/**
 * @brief 証明向けの構文処理を選ぶ共通フラグ。
 */
export let isProof : boolean = false;
/**
 * @brief KaTeXのHTMLデータから数式の項を引くID対応表。
 */
export let termDic : { [id : number] : Term } = {};

/**
 * @brief 式内のパスで引数番号を区切る文字。
 */
export const pathSep = ":";
/**
 * @brief 宣言された変数の登録先。
 */
export let variables : Variable[] = [];
/**
 * @brief 数式表示で係数を付けるかどうかの共通設定。
 */
let attachFactor : boolean = true;

/**
 * @brief 比較・所属・包含を表す演算子かを判定する。
 * @param text 処理対象の文字列。
 * @return 比較・所属・包含を表す演算子かを表す真偽値。
 */
export function isRelationToken(text : string){
    return [ "==", "=", "!=", "<", ">", "<=", ">=", "in", "notin", "subset" ].includes(text);
}

/**
 * @brief 集合の和・共通部分の演算子かを判定する。
 * @param text 処理対象の文字列。
 * @return 集合の和・共通部分の演算子かを表す真偽値。
 */
function isArithmeticToken(text : string){
    return ["cup", "cap"].includes(text);
}

/**
 * @brief 入力全体を数式として解析し、親参照を設定した項を返す。未消費トークンはエラー。
 * @param text 処理対象の文字列。
 * @return 親参照を設定した項。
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
 * @brief TeXでギリシャ文字として扱う名前かを判定する。
 * @param text 処理対象の文字列。
 * @return TeXでギリシャ文字として扱う名前かを表す真偽値。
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
 * @brief 比較記号や関数名をTeXの表記へ変換する。
 * @param text 処理対象の文字列。
 * @return 生成または取得した文字列。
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
 * @brief 新しい数式の項へ割り当てる次のID。
 */
let termId : number = 0;

/**
 * @brief 式の係数を分子・分母で保持する有理数。演算メソッドはこの値を更新する。
 */
export class Rational{
    /**
     * @brief 有理数の分子。
     */
    numerator : number = 1;
    /**
     * @brief 有理数の分母。
     */
    denominator : number = 1;
    /**
     * @brief この対象を含む親への参照。
     */
    parent : Term | null = null;

    /**
     * @brief 係数1の有理数を生成する。
     * @return 演算または生成した有理数。
     */
    static one() : Rational {
        return new Rational(1);
    }

    /**
     * @brief Rationalの初期状態を、定義に必要な引数と参照から設定する。
     * @param numerator 有理数の分子。
     * @param denominator 有理数の分母。
     */
    constructor(numerator : number, denominator : number = 1){
        this.numerator = numerator;
        this.denominator = denominator;
    }

    /**
     * @brief 分子と分母がそれぞれ一致するかを判定する。約分による比較は行わない。
     * @param r 演算対象の有理数。
     * @return 分子と分母がそれぞれ一致するかを表す真偽値。
     */
    eq(r : Rational) : boolean {
        return(this.numerator == r.numerator && this.denominator == r.denominator);
    }

    /**
     * @brief 分子と分母が指定値と一致するかを返す。
     * @param numerator 有理数の分子。
     * @param denominator 有理数の分母。
     * @return 分子と分母が指定値と一致するかを表す真偽値。
     */
    is(numerator : number, denominator : number = 1) : boolean{
        return(this.numerator == numerator && this.denominator == denominator);
    }

    /**
     * @brief 分子と分母を指定値へ置き換える。
     * @param numerator 有理数の分子。
     * @param denominator 有理数の分母。
     */
    set(numerator : number, denominator : number = 1){
        this.numerator   = numerator;
        this.denominator = denominator;
    }

    /**
     * @brief 指定した対象の値をこのインスタンスへコピーする。
     * @param r 演算対象の有理数。
     */
    copyFrom(r:Rational){
        this.numerator   = r.numerator;
        this.denominator = r.denominator;
    }

    /**
     * @brief この対象の独立した複製を返す。
     * @return この対象の独立した複製。
     */
    clone() : Rational {
        return new Rational(this.numerator, this.denominator);
    }

    /**
     * @brief 対象を文字列で表現する。
     * @return 生成または取得した文字列。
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
     * @brief この式のTeX表現を返す。
     * @return この式のTeX表現。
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
     * @brief 通分して指定値を加え、浮動小数点値の差を確認する。
     * @param r 演算対象の有理数。
     */
    addRational(r : Rational){
        const old_fval = this.fval();

        this.numerator = this.numerator * r.denominator + r.numerator * this.denominator;
        this.denominator *= r.denominator;

        assert(Math.abs(old_fval + r.fval() - this.fval()) < 0.00000001);
    }

    /**
     * @brief 指定した有理数を順に掛けて自身を更新する。
     * @param rs 演算対象の有理数の並び。
     */
    setmul(... rs : Rational[]){
        this.numerator   *= rs.reduce(
            /**
             * @brief 前の集計値へ現在の要素を取り込む。
             * @param acc 処理対象の数値または添字。
             * @param cur コールバックに渡された対象の要素。
             * @return 計算または取得した数値。
             */
            (acc, cur) => acc * cur.numerator,   1);
        this.denominator *= rs.reduce(
            /**
             * @brief 前の集計値へ現在の要素を取り込む。
             * @param acc 処理対象の数値または添字。
             * @param cur コールバックに渡された対象の要素。
             * @return 計算または取得した数値。
             */
            (acc, cur) => acc * cur.denominator, 1);
    }

    /**
     * @brief 指定した有理数で自身を割り、分子と分母を更新する。
     * @param r 演算対象の有理数。
     */
    setdiv(r : Rational){
        this.numerator   *= r.denominator;
        this.denominator *= r.numerator;
    }

    /**
     * @brief 分子を分母で割った数値を返す。
     * @return 分子を分母で割った数値。
     */
    fval() : number {
        return this.numerator / this.denominator;
    }

    /**
     * @brief 有理数の浮動小数点値の絶対値を返す。
     * @return 有理数の浮動小数点値の絶対値。
     */
    abs() : number {
        return Math.abs(this.fval());
    }

    /**
     * @brief 分子と分母をそれぞれ絶対値へ更新する。
     */
    setAbs() {
        this.numerator   = Math.abs(this.numerator);
        this.denominator = Math.abs(this.denominator);
    }

    /**
     * @brief 分母が1かを返す。
     * @return 分母が1かを表す真偽値。
     */
    isInt() : boolean {
        return this.denominator == 1;
    }

    /**
     * @brief 指定した有理数を自身で割った値が整数かを判定する。
     * @param r 演算対象の有理数。
     * @return 指定した有理数を自身で割った値が整数かを表す真偽値。
     */
    isDivisor(r : Rational) : boolean {
        const numerator   = r.numerator * this.denominator;
        const denominator = r.denominator * this.numerator;

        return numerator % denominator == 0;
    }

    /**
     * @brief 分母が1であることを確認し、分子を整数値として返す。
     * @return 計算または取得した数値。
     */
    int() : number {
        assert(this.denominator == 1);
        return this.numerator;
    }

    /**
     * @brief 有理数の値の符号を返す。
     * @return 有理数の値の符号。
     */
    sign() : number {
        return Math.sign(this.fval());
    }

    /**
     * @brief 分子の符号を反転する。
     */
    changeSign(){
        this.numerator *= -1;
    }
}

/**
 * @brief 係数・親参照・表示情報を持つ数式の項の基底クラス。
 */
export abstract class Term {
    /**
     * @brief 数式内の表示番号を割り当てるカウンター。
     */
    static tabIdxCnt : number = 0;
    /**
     * @brief 参照や識別に用いるID。
     */
    id : number;
    /**
     * @brief 数式内の表示・選択に用いる番号。
     */
    tabIdx : number = 0;
    /**
     * @brief この対象を含む親への参照。
     */
    parent : App | null = null;
    /**
     * @brief この項の複製元への参照。
     */
    cloneFrom : Term | undefined;

    // 係数
    /**
     * @brief 対象が保持する値。
     */
    value : Rational = new Rational(1);

    /**
     * @brief 数式を取消線付きで表示するかどうか。
     */
    canceled : boolean = false;
    /**
     * @brief 数式の強調色。未指定なら通常表示。
     */
    colorName  : string | undefined;
    /**
     * @brief 構造の比較に使う項のハッシュ値。
     */
    hash : bigint = 0n;
    /**
     * @brief 項の文字列表現のキャッシュ。
     */
    cachedString : string = "";

    /**
     * @brief Termを既定の状態で生成する。
     */
    constructor(){
        this.id = termId++;
        this.value.parent = this;
    }

    /**
     * @brief 係数を除くTeX表現を返す派生クラスの契約。
     * @return 係数を除くTeX表現。
     */
    abstract tex2() : string;
    /**
     * @brief この対象の独立した複製を返す。
     * @return この対象の独立した複製。
     */
    abstract clone() : Term;
    /**
     * @brief 式の構造を比較するための文字列表現を返す。
     * @return 式の構造を比較するための文字列表現。
     */
    abstract strid() : string;

    /**
     * @brief 参照情報を保つ複製の拡張点。基底では通常のcloneを使う。
     * @return 処理後の数式の項。
     */
    clone2() : Term {
        return this.clone();
    }

    /**
     * @brief 数式の色指定を解除する。
     */
    uncolor(){
        this.colorName = undefined;
    }

    /**
     * @brief 数式の色指定を赤にする。
     */
    red(){
        this.colorName = "red";
    }

    /**
     * @brief 数式の色指定を青にする。
     */
    blue(){
        this.colorName = "blue";
    }

    /**
     * @brief 数式の色指定があるかを返す。
     * @return 数式の色指定があるかを表す真偽値。
     */
    colored(){
        return this.colorName != undefined;
    }

    /**
     * @brief 式の文字列表現が一致するかを判定する。
     * @param trm 処理対象の数式の項。
     * @return 式の文字列表現が一致するかを表す真偽値。
     */
    eq(trm : Term) : boolean {
        return this.str() == trm.str();
    }

    /**
     * @brief 項の係数を比較する。構造の比較は派生クラスが追加する。
     * @param trm 処理対象の数式の項。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    equal(trm : Term) : boolean {
        return this.value.eq(trm.value);
    }

    /**
     * @brief 複製先へ係数・表示情報・複製元の参照をコピーする。
     * @param dst 変形先または比較先の項。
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
     * @brief この項の係数の符号を反転する。
     */
    changeSign(){
        this.value.changeSign();
    }

    /**
     * @brief コピーしたルートと、thisと同じ位置の項を返す。
     * @return コピーしたルートと、thisと同じ位置の項を返す。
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
     * @brief 親をたどり、ルートから自身へ至る引数番号の列を返す。
     * @param path 参照先のパス。
     * @return 親をたどり、ルートから自身へ至る引数番号の列。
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
     * @brief 親をたどってルートのAppを返す。単独の末端項は対象外。
     * @return 親をたどってルートのApp。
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
     * @brief ルート等式のどちらの辺に属するかを引数番号で返す。
     * @return 計算または取得した数値。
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
     * @brief ルート等式で自身を含む辺を返す。属する辺がなければnull。
     * @return ルート等式で自身を含む辺。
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
     * @brief 親参照を設定し、係数の所属先をこの項にする。
     * @param parent 対象を所有する親オブジェクト。
     */
    setParent(parent : App | null){
        this.parent = parent;
        this.value.parent = this;
    }

    /**
     * @brief 数式表示で使う通し番号を割り当てる。
     */
    setTabIdx(){
        this.tabIdx = ++Term.tabIdxCnt;
    }

    /**
     * @brief 指定した親と係数の所属先が一致することを確認する。
     * @param parent 対象を所有する親オブジェクト。
     */
    verifyParent(parent : App | null){
        assert(this.parent == parent);
        assert(this.value.parent == this)
    }

    /**
     * @brief 現在の親を前提として親参照の整合性を確認する。
     */
    verifyParent2(){
        this.verifyParent(this.parent);
    }

    /**
     * @brief 親の関数部分または引数を、指定した項へ置き換える。
     * @param target 検索・変形・対応付けの対象。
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
                 * @brief 検索対象の位置を決める条件を判定する。
                 * @param x 数式の項の処理対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x == this);
            assert(idx != -1, "replace idx");
            app.args[idx] = target;
        }

        target.parent = app;
    }

    /**
     * @brief 親の引数列における自身の位置を返す。
     * @return 親の引数列における自身の位置。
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
     * @brief 親の引数列の中で自身を指定数だけ移動する。
     * @param diff 値を増減させる差分。
     */
    argShift(diff : number){
        const idx = this.argIdx();
        const parent = this.parent as App;
        parent.args.splice(idx, 1);
        parent.args.splice(idx + diff, 0, this);
    }

    /**
     * @brief 親の引数列から自身を削除する。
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
     * @brief 項の表現に係数と必要な括弧を付ける。
     * @param text 処理対象の文字列。
     * @param in_tex TeX内の表記として出力するかどうか。
     * @return 生成または取得した文字列。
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
     * @brief 係数を除く文字列表現の拡張点。基底では前提違反とする。
     * @return 生成または取得した文字列。
     */
    str2() : string {
        assert(false, "str2");
        return "";
    }

    /**
     * @brief 項の文字列表現へ係数を付けて返す。
     * @return 生成または取得した文字列。
     */
    str() : string {
        const text = this.str2();
        return this.putValue(text, false);
    }

    /**
     * @brief 対象を文字列で表現する。
     * @return 生成または取得した文字列。
     */
    toString() : string {
        return this.str();
    }


    /**
     * @brief 項をID対応表へ登録し、KaTeXのHTMLデータ付き表現を返す。
     * @param text 処理対象の文字列。
     * @return KaTeXのHTMLデータ付き表現。
     */
    htmldata(text : string) : string {
        termDic[this.id] = this;
        return `\\htmlData{id=${this.id}, tabidx=${this.tabIdx}}{${text}}`;
    }

    /**
     * @brief この式のTeX表現を返す。
     * @return この式のTeX表現。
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
     * @brief 指定名の関数適用かを判定する。
     * @param fnc_name 関数または演算子の名前。
     * @return 指定名の関数適用かを表す真偽値。
     */
    isApp(fnc_name : string) : boolean {
        return this instanceof App && this.fncName == fnc_name;
    }

    /**
     * @brief 演算子の優先順位が定義された関数適用かを判定する。
     * @return 演算子の優先順位が定義された関数適用かを表す真偽値。
     */
    isOperator() : boolean {
        return this instanceof App && this.precedence() != -1;
    }

    /**
     * @brief 文字で始まる名前の変数参照かを判定する。
     * @return 文字で始まる名前の変数参照かを表す真偽値。
     */
    isNamedFnc() : boolean {
        return this instanceof RefVar && isLetter(this.name[0]);
    }

    /**
     * @brief 文字以外で始まる名前の変数参照かを判定する。
     * @return 文字以外で始まる名前の変数参照かを表す真偽値。
     */
    isOprFnc() : boolean {
        return this instanceof RefVar && ! isLetter(this.name[0]);
    }

    /**
     * @brief 等式を表す関数適用かを判定する。
     * @return 等式を表す関数適用かを表す真偽値。
     */
    isEq() : boolean {
        return this instanceof App && (this.fncName == "==" || this.fncName == "=");
    }

    /**
     * @brief 親を持たない等式かを判定する。
     * @return 親を持たない等式かを表す真偽値。
     */
    isRootEq() : boolean {
        return this.isEq() && this.parent == null;
    }

    /**
     * @brief 角括弧のリスト式かを判定する。
     * @return 角括弧のリスト式かを表す真偽値。
     */
    isList() : boolean {
        return this instanceof App && this.fncName == "[]";
    }

    /**
     * @brief 加算式かを判定する。
     * @return 加算式かを表す真偽値。
     */
    isAdd() : boolean {
        return this instanceof App && this.fncName == "+";
    }

    /**
     * @brief 減算式かを判定する。
     * @return 減算式かを表す真偽値。
     */
    isSub() : boolean {
        return this instanceof App && this.fncName == "-";
    }

    /**
     * @brief 乗算式かを判定する。
     * @return 乗算式かを表す真偽値。
     */
    isMul() : boolean {
        return this instanceof App && this.fncName == "*";
    }

    /**
     * @brief 除算式かを判定する。
     * @return 除算式かを表す真偽値。
     */
    isDiv() : boolean {
        return this instanceof App && this.fncName == "/";
    }

    /**
     * @brief ドット演算の式かを判定する。
     * @return ドット演算の式かを表す真偽値。
     */
    isDot() : boolean {
        return this instanceof App && this.fncName == ".";
    }

    /**
     * @brief 平方根の式かを判定する。
     * @return 平方根の式かを表す真偽値。
     */
    isSqrt() : boolean {
        return this instanceof App && this.fncName == "sqrt";
    }

    /**
     * @brief 係数の分子が0かを返す。
     * @return 係数の分子が0かを表す真偽値。
     */
    isZero() : boolean {
        return this.value.numerator == 0;
    }

    /**
     * @brief 指定した数値に等しい数値定数かを判定する。
     * @param n 個数または範囲の大きさ。
     * @return 指定した数値に等しい数値定数かを表す真偽値。
     */
    isValue(n : number) : boolean {
        return this instanceof ConstNum && this.value.fval() == n;
    }

    /**
     * @brief 値1の数値定数かを判定する。
     * @return 値1の数値定数かを表す真偽値。
     */
    isOne() : boolean {
        return this.isValue(1);
    }

    /**
     * @brief 係数の分子・分母がともに1かを判定する。
     * @return 係数の分子・分母がともに1かを表す真偽値。
     */
    isValueOne() : boolean {
        return this.value.is(1);
    }

    /**
     * @brief 分母1の数値定数かを判定する。
     * @return 分母1の数値定数かを表す真偽値。
     */
    isInt() : boolean {
        return this instanceof ConstNum && this.value.isInt();
    }

    /**
     * @brief 自然対数の底eの参照かを判定する。
     * @return 自然対数の底eの参照かを表す真偽値。
     */
    isE() : boolean {
        return this instanceof RefVar && this.name == "e";
    }

    /**
     * @brief 虚数単位iの参照かを判定する。
     * @return 虚数単位iの参照かを表す真偽値。
     */
    isI() : boolean {
        return this instanceof RefVar && this.name == "i";
    }

    /**
     * @brief 微分または偏微分の式かを判定する。
     * @return 微分または偏微分の式かを表す真偽値。
     */
    isDiff() : boolean {
        return this instanceof App && (this.fncName == "diff" || this.fncName == "pdiff");
    }

    /**
     * @brief 極限の式かを判定する。
     * @return 極限の式かを表す真偽値。
     */
    isLim() : boolean {
        return this instanceof App && this.fncName == "lim";
    }

    /**
     * @brief 等式の左辺を返す。
     * @return 等式の左辺。
     */
    leftSide() : Term {
        assert(this.isEq());
        return (this as unknown as App).args[0];
    }

    /**
     * @brief 等式の右辺を返す。
     * @return 等式の右辺。
     */
    rightSide() : Term {
        assert(this.isEq());
        return (this as unknown as App).args[1];
    }

    /**
     * @brief 除算式の被除数を返す。
     * @return 除算式の被除数。
     */
    dividend() : Term {
        assert(this.isDiv());
        return (this as any as App).args[0];
    }

    /**
     * @brief 除算式の除数を返す。
     * @return 除算式の除数。
     */
    divisor() : Term {
        assert(this.isDiv());
        return (this as any as App).args[1];
    }

    /**
     * @brief 整数取得の拡張点。基底の項からの整数取得は例外とする。
     */
    int() : number {
        throw new MyError();
    }


    /**
     * @brief 式内に指定した変数と同じ表現の項があるかを判定する。
     * @param dvar 微分する変数の参照。
     * @return 式内に指定した変数と同じ表現の項があるかを表す真偽値。
     */
    depend(dvar : RefVar) : boolean {
        return allTerms(this).some(
            /**
             * @brief 式の文字列表現が一致するかを判定する。
             * @param x 数式の項の処理対象。
             * @return 式の文字列表現が一致するかを表す真偽値。
             */
            x => dvar.eq(x));
    }

    /**
     * @brief 数値定数・参照先・対応する演算を評価して数値を返す。
     * @return 数値定数・参照先・対応する演算を評価して数値。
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
     * @brief 数値定数の分子・分母を指定した定数からコピーする。
     * @param cns 変換対象の数値定数。
     */
    copyValue(cns : ConstNum){
        assert(this instanceof ConstNum);
        this.value.set(cns.value.numerator, cns.value.denominator);
    }

    /**
     * @brief 式の構造を字下げ付きで診断出力する。
     * @param nest 再帰処理または表示のネストの深さ。
     */
    dmpTerm(nest : string){
        if(this instanceof App){

            msg(`${nest}${this.id}`);
            this.fnc.dmpTerm(nest + "\t");
            this.args.forEach(
                /**
                 * @brief 式の構造を字下げ付きで診断出力する。
                 * @param x 数式の項の処理対象。
                 */
                x => x.dmpTerm(nest + "\t"));
        }
        else{

            msg(`${nest}${this.id}:${this.str()}`);
        }
    }

    /**
     * @brief 自身を含む項の一覧を返す。子の列挙はAppが拡張する。
     * @return 処理後の数式の項の配列。
     */
    allTerms() : Term[] {
        return [this];
    }

    /**
     * @brief 自身と関数部分・引数の項を指定配列へ追加する。
     * @param terms 処理対象の数式の項の並び。
     */
    getAllTerms(terms : Term[]){
        terms.push(this);
        if(this instanceof App){
            this.fnc.getAllTerms(terms);
            this.args.forEach(
                /**
                 * @brief 自身と関数部分・引数の項を指定配列へ追加する。
                 * @param x 数式の項の処理対象。
                 */
                x => x.getAllTerms(terms));
        }
    }

    /**
     * @brief 式内からUnicodeの文字で始まる変数参照を集める。
     * @return 変数または演算子を参照する項の配列。
     */
    allIdRefs() : RefVar[] {
        return this.allTerms().filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 数式の項の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof RefVar && isUnicodeLetter(x.name[0])) as RefVar[];
    }

    /**
     * @brief 式内の各項の文字列表現をキャッシュする。
     */
    setString(){
        this.allTerms().forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param x 数式の項の処理対象。
             * @return 生成または取得した文字列。
             */
            x => x.cachedString = `${x}`);
    }

    /**
     * @brief 自身または子孫に指定した項のインスタンスが含まれるかを判定する。
     * @param term 処理対象の数式の項。
     * @return 自身または子孫に指定した項のインスタンスが含まれるかを表す真偽値。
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
 * @brief 式のルートから項へ至る引数番号の列。関数部分は-1で表す。
 */
export class Path extends Term {
    /**
     * @brief ルートから選択項へ至る引数番号の列。
     */
    indexes : number[] = [];

    /**
     * @brief Pathの初期状態を、定義に必要な引数と参照から設定する。
     * @param indexes 数式のルートから対象項までの引数番号の列。
     */
    constructor(indexes : number[]){
        super();
        this.indexes = indexes.slice();
    }

    /**
     * @brief 係数とパスの各引数番号が一致するかを判定する。
     * @param trm 処理対象の数式の項。
     * @return 係数とパスの各引数番号が一致するかを表す真偽値。
     */
    equal(trm : Term) : boolean {
        return super.equal(trm) && trm instanceof Path && range(this.indexes.length).every(
            /**
             * @brief 各要素が共通条件を満たすかを判定する。
             * @param i 処理対象の数値または添字。
             * @return 各要素が共通条件を満たすかを表す真偽値。
             */
            i => this.indexes[i] == trm.indexes[i]);
    }

    /**
     * @brief パスの構造ID表現は未対応のため例外を送出する。
     */
    strid() : string{
        throw new MyError();
    }

    /**
     * @brief #と区切り文字でパスの引数番号を表現する。
     * @return 生成または取得した文字列。
     */
    str() : string {
        return `#${this.indexes.join(pathSep)}`;
    }

    /**
     * @brief パスのTeX表現は未対応のため前提違反とする。
     * @return 生成または取得した文字列。
     */
    tex2() : string {
        assert(false, "path:tex2");
        return "";
    }

    /**
     * @brief この対象の独立した複製を返す。
     * @return この対象の独立した複製。
     */
    clone() : Term {
        const path = new Path(this.indexes);
        this.copy(path);

        return path;
    }

    /**
     * @brief 引数番号を順にたどり、ルート内の項またはその親を返す。
     * @param root 探索または変形を開始する数式のルート。
     * @param get_parent 対象項の親を取得するかどうか。
     * @return 引数番号を順にたどり、ルート内の項またはその親。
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
 * @brief 変数名と、型・初期式・評価に使う式を保持する。
 */
export class Variable {
    /**
     * @brief 対象を識別・表示する名前。
     */
    name : string;
    /**
     * @brief 変数の宣言された型を表す式。
     */
    type : Term | undefined;
    /**
     * @brief 変数の初期値を表す式。
     */
    init : Term | undefined;
    /**
     * @brief 変数の評価に用いる式。
     */
    expr : Term | undefined;

    /**
     * @brief Variableの初期状態を、定義に必要な引数と参照から設定する。
     * @param name 対象を識別する名前。
     * @param type 型情報として使う数式。
     * @param init 初期値として設定する数式。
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
     * @brief この対象の独立した複製を返す。
     * @return この対象の独立した複製。
     */
    clone() : Variable {
        const type = this.type != undefined ? this.type.clone() : undefined;
        const init = this.init != undefined ? this.init.clone() : undefined;

        const va = new Variable(this.name, type, init);
        va.expr = this.expr != undefined ? this.expr.clone() : undefined;

        return va;
    }

    /**
     * @brief 対象を文字列で表現する。
     * @return 生成または取得した文字列。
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
 * @brief 変数名または演算子名を表す数式の項。
 */
export class RefVar extends Term{
    /**
     * @brief 対象を識別・表示する名前。
     */
    name: string;
    /**
     * @brief 名前解決済みの変数への参照。
     */
    refVar! : Variable | undefined;

    /**
     * @brief RefVarの初期状態を、定義に必要な引数と参照から設定する。
     * @param name 対象を識別する名前。
     */
    constructor(name: string){
        super();
        this.name = name;
    }

    /**
     * @brief 係数・種類・参照名が一致するかを判定する。
     * @param trm 処理対象の数式の項。
     * @return 係数・種類・参照名が一致するかを表す真偽値。
     */
    equal(trm : Term) : boolean {
        return super.equal(trm) && trm instanceof RefVar && this.name == trm.name;
    }

    /**
     * @brief 式の構造を比較するための文字列表現を返す。
     * @return 式の構造を比較するための文字列表現。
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
     * @brief この対象の独立した複製を返す。
     * @return この対象の独立した複製。
     */
    clone() : RefVar {
        const ref = new RefVar(this.name);
        this.copy(ref);

        return ref;
    }

    /**
     * @brief 通常の複製に加えて解決済み変数への参照を引き継ぐ。
     * @return 処理後の数式の項。
     */
    clone2() : Term {
        const term = this.clone();
        term.refVar = this.refVar;

        return term;
    }

    /**
     * @brief 参照する変数名を返す。
     * @return 参照する変数名。
     */
    str2() : string {
        return this.name;
    }

    /**
     * @brief 参照名をTeXで使う記号へ変換する。
     * @return 生成または取得した文字列。
     */
    tex2() : string {
        return texName(this.name);
    }
}


/**
 * @brief 有理数で保持する数値定数の項。
 */
export class ConstNum extends Term{
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text : string;
    /**
     * @brief 数値定数0を生成する。
     * @return 生成した数値定数。
     */
    static zero() : ConstNum {
        return new ConstNum(0);
    }

    /**
     * @brief 数値定数1を生成する。
     * @return 生成した数値定数。
     */
    static one() : ConstNum {
        return new ConstNum(1);
    }

    /**
     * @brief ConstNumの初期状態を、定義に必要な引数と参照から設定する。
     * @param numerator 有理数の分子。
     * @param denominator 有理数の分母。
     * @param text 処理対象の文字列。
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
     * @brief 数値定数の係数を比較する。
     * @param trm 処理対象の数式の項。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    equal(trm : Term) : boolean {
        return super.equal(trm);
    }

    /**
     * @brief 式の構造を比較するための文字列表現を返す。
     * @return 式の構造を比較するための文字列表現。
     */
    strid() : string{
        return `${this.value}`;
    }

    /**
     * @brief 有理数の分子・分母から数値定数を生成する。
     * @param r 演算対象の有理数。
     * @return 生成した数値定数。
     */
    static fromRational(r : Rational) : ConstNum {
        return new ConstNum(r.numerator, r.denominator);
    }

    /**
     * @brief この対象の独立した複製を返す。
     * @return この対象の独立した複製。
     */
    clone() : ConstNum {
        const cns = new ConstNum(this.value.numerator, this.value.denominator);
        this.copy(cns);

        return cns;
    }

    /**
     * @brief 保持する有理数を文字列で返す。
     * @return 生成または取得した文字列。
     */
    str() : string {
        return this.value.toString();
    }

    /**
     * @brief 保持する有理数のTeX表現を返す。
     * @return 保持する有理数のTeX表現。
     */
    tex2() : string {
        return this.value.tex();
    }

    /**
     * @brief 保持する有理数の分母が1かを返す。
     * @return 保持する有理数の分母が1かを表す真偽値。
     */
    isInt() : boolean {
        return this.value.isInt();
    }

    /**
     * @brief 保持する有理数を分母1の整数として返す。
     * @return 計算または取得した数値。
     */
    int() : number {
        return this.value.int();
    }
}


/**
 * @brief 引用符付き文字列を表す数式の項。
 */
export class Str extends Term{
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text : string;

    /**
     * @brief Strの初期状態を、定義に必要な引数と参照から設定する。
     * @param text 処理対象の文字列。
     */
    constructor(text : string){
        super();
        this.text = text;
    }

    /**
     * @brief 文字列の項どうしで内容が一致するかを判定する。
     * @param trm 処理対象の数式の項。
     * @return 文字列の項どうしで内容が一致するかを表す真偽値。
     */
    equal(trm : Term) : boolean {
        return trm instanceof Str && trm.text == this.text;
    }

    /**
     * @brief 式の構造を比較するための文字列表現を返す。
     * @return 式の構造を比較するための文字列表現。
     */
    strid() : string{
        return `"${this.text}"`;
    }

    /**
     * @brief この対象の独立した複製を返す。
     * @return この対象の独立した複製。
     */
    clone() : Str {
        return new Str(this.text);
    }

    /**
     * @brief 引用符付きの文字列表現を返す。
     * @return 引用符付きの文字列表現。
     */
    str() : string {
        return this.strid();
    }

    /**
     * @brief 文字列の引用符付き表現を返す。
     * @return 文字列の引用符付き表現。
     */
    tex2() : string {
        return this.strid();
    }
}

/**
 * @brief 関数または演算子と引数列からなる式。子の親参照を管理する。
 */
export class App extends Term{
    /**
     * @brief 適用する関数または演算子を表す項。
     */
    fnc : Term;
    /**
     * @brief 処理対象となる引数の並び。
     */
    args: Term[];
    /**
     * @brief 数式表示で括弧を取り除くかどうか。
     */
    remParentheses : boolean = false;

    /**
     * @brief 開き括弧から対応する閉じ括弧への表。
     */
    static startEnd : { [start : string] : string } = {
        "(" : ")",
        "[" : "]",
        "{" : "}",
    }

    /**
     * @brief 関数部分が変数参照ならその参照を返す。
     * @return 関数部分が変数参照ならその参照。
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
     * @brief 関数部分の参照名を返す。参照でなければ代替文字列を返す。
     * @return 関数部分の参照名。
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
     * @brief Appの初期状態を、定義に必要な引数と参照から設定する。
     * @param fnc 関数または演算子を表す項。
     * @param args 関数または演算子に渡す引数の並び。
     */
    constructor(fnc: Term, args: Term[]){
        super();
        this.fnc    = fnc;
        this.fnc.parent = this;

        this.args   = args.slice();

        this.args.forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param x 数式の項の処理対象。
             * @return 列挙した各要素に処理を適用した結果。
             */
            x => x.parent = this);
    }

    /**
     * @brief 係数・関数部分・引数の構造が一致するかを再帰的に判定する。
     * @param trm 処理対象の数式の項。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    equal(trm : Term) : boolean {
        if(super.equal(trm) && trm instanceof App){
            if(this.fnc.equal(trm.fnc)){
                if(this.args.length == trm.args.length){
                    return range(this.args.length).every(
                        /**
                         * @brief 項の係数を比較する。
                         * @param i 処理対象の数値または添字。
                         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                         */
                        i => this.args[i].equal(trm.args[i]));
                }
            }
        }

        return false;
    }


    /**
     * @brief 式の構造を比較するための文字列表現を返す。
     * @return 式の構造を比較するための文字列表現。
     */
    strid() : string{
        let s : string;
        if(this.fnc.isOprFnc()){
            s = "(" + this.args.map(
                /**
                 * @brief 式の構造を比較するための文字列表現を返す。
                 * @param x 数式の項の処理対象。
                 * @return 式の構造を比較するための文字列表現。
                 */
                x => x.strid()).join(this.fncName) + ")";
        }
        else{
            s = `${this.fncName}(${this.args.map(
                /**
                 * @brief 式の構造を比較するための文字列表現を返す。
                 * @param x 数式の項の処理対象。
                 * @return 式の構造を比較するための文字列表現。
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
     * @brief この対象の独立した複製を返す。
     * @return この対象の独立した複製。
     */
    clone() : App {
        const app = new App(this.fnc.clone(), this.args.map(
            /**
             * @brief この対象の独立した複製を返す。
             * @param x 数式の項の処理対象。
             * @return この対象の独立した複製。
             */
            x => x.clone()));

        this.copy(app);

        return app;
    }

    /**
     * @brief 関数部分と引数を変数参照情報も含めて複製する。
     * @return 関数または演算子の適用を表す数式。
     */
    clone2() : App {
        const app = new App(this.fnc.clone2(), this.args.map(
            /**
             * @brief 参照情報を保つ複製の拡張点。
             * @param x 数式の項の処理対象。
             * @return 処理後の数式の項。
             */
            x => x.clone2()));

        this.copy(app);

        return app;
    }

    /**
     * @brief 自身・関数部分・全引数の親参照を再帰的に設定する。
     * @param parent 対象を所有する親オブジェクト。
     */
    setParent(parent : App | null){
        super.setParent(parent);

        this.fnc.setParent(this);

        this.args.forEach(
            /**
             * @brief 親参照を設定し、係数の所属先をこの項にする。
             * @param x 数式の項の処理対象。
             */
            x => x.setParent(this));
    }

    /**
     * @brief 自身・関数部分・全引数へ表示用の通し番号を割り当てる。
     */
    setTabIdx(){
        super.setTabIdx();
        this.fnc.setTabIdx();
        this.args.forEach(
            /**
             * @brief 数式表示で使う通し番号を割り当てる。
             * @param x 数式の項の処理対象。
             */
            x => x.setTabIdx());
    }


    /**
     * @brief 自身と子の親参照の整合性を再帰的に確認する。
     * @param parent 対象を所有する親オブジェクト。
     */
    verifyParent(parent : App | null){
        super.verifyParent(parent);

        this.fnc.verifyParent(this);

        this.args.forEach(
            /**
             * @brief 指定した親と係数の所属先が一致することを確認する。
             * @param x 数式の項の処理対象。
             */
            x => x.verifyParent(this));
    }

    /**
     * @brief 関数名・優先順位・引数に応じた文字列表現を組み立てる。
     * @return 生成または取得した文字列。
     */
    str2() : string {
        const args = this.args.map(
            /**
             * @brief 項の文字列表現へ係数を付けて返す。
             * @param x 数式の項の処理対象。
             * @return 生成または取得した文字列。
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
     * @brief 演算子・関数・優先順位に応じて、子のTeX表現を結合する。
     * @return 生成または取得した文字列。
     */
    tex2() : string {
        const args = this.args.map(
            /**
             * @brief この式のTeX表現を返す。
             * @param x 数式の項の処理対象。
             * @return この式のTeX表現。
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
                     * @brief この式のTeX表現を返す。
                     * @param x 数式の項の処理対象。
                     * @return この式のTeX表現。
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
     * @brief 演算子の優先順位番号を返す。定義されていない関数は-1。
     * @return 演算子の優先順位番号。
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
     * @brief 添字が範囲内かを確認し、その引数を返す。
     * @param idx 対象要素の添字。
     * @return その引数。
     */
    getArg(idx : number){
        assert(0 <= idx && idx < this.args.length);
        return this.args[idx];
    }

    /**
     * @brief 指定位置の引数を置き換え、その親をこの式にする。
     * @param trm 処理対象の数式の項。
     * @param idx 対象要素の添字。
     */
    setArg(trm : Term, idx : number){
        this.args[idx] = trm;
        trm.parent = this;
    }

    /**
     * @brief 引数を末尾へ追加し、その親をこの式にする。
     * @param trm 処理対象の数式の項。
     */
    addArg(trm : Term){
        this.args.push(trm);
        trm.parent = this;
    }

    /**
     * @brief 引数の配列を空にする。
     */
    clearArgs(){
        this.args = [];
    }

    /**
     * @brief 複数の引数を末尾へ追加し、それぞれの親をこの式にする。
     * @param trms 処理対象の数式の項の並び。
     */
    addArgs(trms : Term[]){
        this.args.push(... trms);
        trms.forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param x 数式の項の処理対象。
             * @return 列挙した各要素に処理を適用した結果。
             */
            x => x.parent = this);
    }

    /**
     * @brief 指定位置へ引数を挿入し、その親をこの式にする。
     * @param trm 処理対象の数式の項。
     * @param idx 対象要素の添字。
     */
    insArg(trm : Term, idx : number){
        this.args.splice(idx, 0, trm);
        trm.parent = this;
    }

    /**
     * @brief 指定位置へ引数列を並び順を保って挿入する。
     * @param args 関数または演算子に渡す引数の並び。
     * @param idx 対象要素の添字。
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
     * @brief 引数が1個だけの加算や乗算を、唯一の引数で置き換える。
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
     * @brief 自身と関数部分・引数を再帰的に集めて返す。
     * @return 処理後の数式の項の配列。
     */
    allTerms() : Term[] {
        const terms : Term[] = [];
        this.getAllTerms(terms);

        return terms;
    }

    /**
     * @brief 式内の取消表示と色指定をまとめて解除する。
     */
    clearHighlight(){
        const all_terms = this.allTerms();
        for(const term of all_terms){
            term.canceled = false;
            term.colorName = undefined;
        }
    }

    /**
     * @brief 式内から指定IDの項を探す。
     * @param id 対象を識別するID。
     * @return 処理後の数式の項。取得・生成できない場合はundefined。
     */
    findTermById(id : number) : Term | undefined {
        return this.allTerms().find(
            /**
             * @brief 検索条件に一致する要素を判定する。
             * @param x 数式の項の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.id == id);
    }
}

/**
 * @brief 束縛する変数の一覧を持つ関数適用。
 */
export class Binding extends App {
    /**
     * @brief この式で束縛する変数の並び。
     */
    vars : Variable[] = [];

    /**
     * @brief Bindingの初期状態を、定義に必要な引数と参照から設定する。
     * @param fnc 関数または演算子を表す項。
     * @param args 関数または演算子に渡す引数の並び。
     * @param vars 対象となる変数の並び。
     */
    constructor(fnc: Term, args: Term[], vars : Variable[]){
        super(fnc, args);
        this.vars = vars.slice();
    }

    /**
     * @brief 束縛式のTeX表示は未対応のため例外を送出する。
     */
    tex2() : string {
        throw new MyError();
    }

    /**
     * @brief この対象の独立した複製を返す。
     * @return この対象の独立した複製。
     */
    clone() : Binding {
        const bnd = new Binding(this.fnc.clone(), this.args.map(
            /**
             * @brief この対象の独立した複製を返す。
             * @param x 数式の項の処理対象。
             * @return この対象の独立した複製。
             */
            x => x.clone()), this.vars.map(
            /**
             * @brief この対象の独立した複製を返す。
             * @param x 1番目の比較・演算対象。
             * @return この対象の独立した複製。
             */
            x => x.clone()));

        this.copy(bnd);

        return bnd;
    }

    /**
     * @brief 式の構造を比較するための文字列表現を返す。
     * @return 式の構造を比較するための文字列表現。
     */
    strid() : string {
        const strid = super.strid();
        const vars = this.vars.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param x 1番目の比較・演算対象。
             * @return 生成または取得した文字列。
             */
            x => `${x}`).join(", ");

        return `[${vars}:${strid}]`;
    }
}

/**
 * @brief トークンを消費し、優先順位に従って数式の構文木を組み立てる。
 */
export class Parser {
    /**
     * @brief まだ消費していないトークンの列。
     */
    tokens: Token[];
    /**
     * @brief 構文エラーの表示に使う解析開始時のトークン列。
     */
    tokens_cp: Token[];
    /**
     * @brief 現在読み取っているトークン。
     */
    token!: Token;

    /**
     * @brief Parserの初期状態を、定義に必要な引数と参照から設定する。
     * @param text 処理対象の文字列。
     */
    constructor(text: string){
        this.tokens = lexicalAnalysis(text);
        if(this.tokens.length == 0){

        }
        this.tokens_cp = this.tokens.slice();

        this.next();
    }

    /**
     * @brief 次のトークンを取り出す。残りがなければ終端トークンにする。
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
     * @brief 原文のトークン列へエラー位置の印を付けて診断出力する。
     * @param text 処理対象の文字列。
     */
    showError(text : string){
        const i = this.tokens_cp.length - this.tokens.length;
        const words = this.tokens_cp.map(
            /**
             * @brief 表示または処理の対象となる文字列を取り出す。
             * @param x 1番目の比較・演算対象。
             * @return 生成または取得した文字列。
             */
            x => x.text);

        words.splice(i, 0, `<<${text}>>`);
        msg(`token err:${words.join(" ")}`);
    }

    /**
     * @brief 現在の字句が指定文字列と一致することを確認して次へ進む。
     * @param text 処理対象の文字列。
     */
    nextToken(text : string){
        if(this.token.text != text){
            this.showError(text);
            throw new MyError();
        }

        this.next();
    }

    /**
     * @brief 現在のトークンの文字列を返す。
     * @return 現在のトークンの文字列。
     */
    current(){
        return this.token.text;
    }

    /**
     * @brief 消費せずに次のトークンを返す。残りがなければnull。
     * @return 消費せずに次のトークン。
     */
    peek() : Token | null {
        return this.tokens.length == 0 ? null : this.tokens[0];
    }

    /**
     * @brief カンマ区切りの論理式を読み、指定配列へ追加する。
     * @param terms 処理対象の数式の項の並び。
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
     * @brief 開始・終了記号で囲まれた引数列を読み、親参照を設定する。
     * @param start 照合する文字列の開始部分。
     * @param end 照合する文字列の終了部分。
     * @param app 関数適用を表す数式ノード。
     */
    readArgs(start: string, end : string, app : App){
        this.nextToken(start);

        this.readList(app.args);
        app.args.forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param x 数式の項の処理対象。
             * @return 関数または演算子の適用を表す数式。
             */
            x => x.parent = app);

        this.nextToken(end);
    }

    /**
     * @brief 識別子・定数・括弧・関数呼出しなどの基本式を読む。
     * @return 処理後の数式の項。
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
                     * @brief 各要素を対応する値へ変換する。
                     * @param x 1番目の比較・演算対象。
                     * @return 計算または取得した数値。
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
     * @brief 右結合のべき乗式を読む。
     * @return 処理後の数式の項。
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
     * @brief 先頭の負号を読み、基本式の係数へ符号を反映する。
     * @return 処理後の数式の項。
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
     * @brief 除算・剰余の式を読む。
     * @return 処理後の数式の項。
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
     * @brief 除算式を項として乗算式を読む。
     * @return 処理後の数式の項。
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
     * @brief 加減算を読み、減算を係数の符号へ反映する。
     * @return 処理後の数式の項。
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
     * @brief 二つの式を..で結ぶ区間式を読む。
     * @return 処理後の数式の項。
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
     * @brief 区間式を項として集合の和・共通部分を読む。
     * @return 処理後の数式の項。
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
     * @brief カンマ区切りの識別子を変数参照の配列として読む。
     * @return 変数または演算子を参照する項の配列。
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
     * @brief 識別子の列とinで結んだ所属先の式を読む。
     * @return 関数または演算子の適用を表す数式。
     */
    VariableDeclaration() : App {
        const ref_vars = this.readIds();

        const id_list = new App(operator(","), ref_vars);

        this.nextToken("in");

        const set = this.ArithmeticExpression();

        return new App(operator("in"), [id_list, set]);
    }

    /**
     * @brief 角括弧で囲んだ式のリストを読む。
     * @return 関数または演算子の適用を表す数式。
     */
    readBracketList() : App {
        const ref = new RefVar("[]");
        const app = new App(ref, []);
        this.readArgs("[", "]", app as App);

        return app;
    }

    /**
     * @brief 算術式・リスト・所属宣言を含む関係式を読む。
     * @param in_and 論理積の中として表記するかどうか。
     * @return 処理後の数式の項。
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
     * @brief ;または&&で結んだ論理積を読む。
     * @return 処理後の数式の項。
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
     * @brief 論理積を項として||で結んだ論理和を読む。
     * @return 処理後の数式の項。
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
     * @brief 論理和の後に含意・同値の演算子があれば右辺を読む。
     * @return 処理後の数式の項。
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
     * @brief let宣言または論理式として入力の最上位の式を読む。
     * @return 処理後の数式の項。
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
 * @param opr 演算子の文字列。
 * @return 変数または演算子を参照する項。
 */
export function operator(opr : string) : RefVar {
    return new RefVar(opr);
}

/**
 * @brief 関数部分と引数を含む全項を指定配列へ追加する。
 * @param t 処理対象の数式の項。
 * @param terms 処理対象の数式の項の並び。
 */
export function getAllTerms(t : Term, terms: Term[]){
    terms.push(t);

    if(t instanceof App){
        assert(t.fnc != null, "get all terms");
        getAllTerms(t.fnc, terms);

        t.args.forEach(
            /**
             * @brief 関数部分と引数を含む全項を指定配列へ追加する。
             * @param x 数式の項の処理対象。
             */
            x => getAllTerms(x, terms));
    }
}

/**
 * @brief 関数部分と引数を含む全項を配列で返す。
 * @param trm 処理対象の数式の項。
 * @return 処理後の数式の項の配列。
 */
export function allTerms(trm : Term) : Term[] {
    const terms : Term[] = [];
    getAllTerms(trm, terms);

    return terms;
}
