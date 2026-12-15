/**
 * 数式の構文木と演算・比較・変数参照を表すモデル、および再帰下降パーサー。
 */

import { TokenType, isLetter, isLetterOrAt, Token, lexicalAnalysis, TokenSubType, isUnicodeLetter } from "./lex.js";

import { assert, MyError, msg, range } from "./parser_util.js";


/**
 * 証明向けの構文処理を選ぶ共通フラグ。
 */
export let isProof : boolean = false;
/**
 * KaTeXのHTMLデータから数式の項を引くID対応表。
 */
export let termDic : { [id : number] : Term } = {};

/**
 * 式内のパスで引数番号を区切る文字。
 */
export const pathSep = ":";
/**
 * 宣言された変数の登録先。
 */
export let variables : Variable[] = [];
/**
 * 数式表示で係数を付けるかどうかの共通設定。
 */
let attachFactor : boolean = true;

/**
 * 比較・所属・包含を表す演算子かを判定する。
 */
export function isRelationToken(text : string){
    return [ "==", "=", "!=", "<", ">", "<=", ">=", "in", "notin", "subset" ].includes(text);
}

/**
 * 集合の和・共通部分の演算子かを判定する。
 */
function isArithmeticToken(text : string){
    return ["cup", "cap"].includes(text);
}

/**
 * 入力全体を数式として解析し、親参照を設定した項を返す。未消費トークンはエラー。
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
 * TeXでギリシャ文字として扱う名前かを判定する。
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
 * 比較記号や関数名をTeXの表記へ変換する。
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
 * 新しい数式の項へ割り当てる次のID。
 */
let termId : number = 0;

/**
 * 式の係数を分子・分母で保持する有理数。演算メソッドはこの値を更新する。
 */
export class Rational{
    /**
     * 有理数の分子。
     */
    numerator : number = 1;
    /**
     * 有理数の分母。
     */
    denominator : number = 1;
    /**
     * この対象を含む親への参照。
     */
    parent : Term | null = null;

    /**
     * 係数1の有理数を生成する。
     */
    static one() : Rational {
        return new Rational(1);
    }

    /**
     * Rationalの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(numerator : number, denominator : number = 1){
        this.numerator = numerator;
        this.denominator = denominator;
    }

    /**
     * 分子と分母がそれぞれ一致するかを判定する。約分による比較は行わない。
     */
    eq(r : Rational) : boolean {
        return(this.numerator == r.numerator && this.denominator == r.denominator);
    }

    /**
     * 分子と分母が指定値と一致するかを返す。
     */
    is(numerator : number, denominator : number = 1) : boolean{
        return(this.numerator == numerator && this.denominator == denominator);
    }

    /**
     * 分子と分母を指定値へ置き換える。
     */
    set(numerator : number, denominator : number = 1){
        this.numerator   = numerator;
        this.denominator = denominator;
    }

    /**
     * 指定した対象の値をこのインスタンスへコピーする。
     */
    copyFrom(r:Rational){
        this.numerator   = r.numerator;
        this.denominator = r.denominator;
    }

    /**
     * この対象の独立した複製を返す。
     */
    clone() : Rational {
        return new Rational(this.numerator, this.denominator);
    }

    /**
     * 対象を文字列で表現する。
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
     * この式のTeX表現を返す。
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
     * 通分して指定値を加え、浮動小数点値の差を確認する。
     */
    addRational(r : Rational){
        const old_fval = this.fval();

        this.numerator = this.numerator * r.denominator + r.numerator * this.denominator;
        this.denominator *= r.denominator;

        assert(Math.abs(old_fval + r.fval() - this.fval()) < 0.00000001);
    }

    /**
     * 指定した有理数を順に掛けて自身を更新する。
     */
    setmul(... rs : Rational[]){
        this.numerator   *= rs.reduce((acc, cur) => acc * cur.numerator,   1);
        this.denominator *= rs.reduce((acc, cur) => acc * cur.denominator, 1);
    }

    /**
     * 指定した有理数で自身を割り、分子と分母を更新する。
     */
    setdiv(r : Rational){
        this.numerator   *= r.denominator;
        this.denominator *= r.numerator;
    }

    /**
     * 分子を分母で割った数値を返す。
     */
    fval() : number {
        return this.numerator / this.denominator;
    }

    /**
     * 有理数の浮動小数点値の絶対値を返す。
     */
    abs() : number {
        return Math.abs(this.fval());
    }

    /**
     * 分子と分母をそれぞれ絶対値へ更新する。
     */
    setAbs() {
        this.numerator   = Math.abs(this.numerator);
        this.denominator = Math.abs(this.denominator);
    }

    /**
     * 分母が1かを返す。
     */
    isInt() : boolean {
        return this.denominator == 1;
    }

    /**
     * 指定した有理数を自身で割った値が整数かを判定する。
     */
    isDivisor(r : Rational) : boolean {
        const numerator   = r.numerator * this.denominator;
        const denominator = r.denominator * this.numerator;

        return numerator % denominator == 0;
    }

    /**
     * 分母が1であることを確認し、分子を整数値として返す。
     */
    int() : number {
        assert(this.denominator == 1);
        return this.numerator;
    }

    /**
     * 有理数の値の符号を返す。
     */
    sign() : number {
        return Math.sign(this.fval());
    }

    /**
     * 分子の符号を反転する。
     */
    changeSign(){
        this.numerator *= -1;
    }
}

/**
 * 係数・親参照・表示情報を持つ数式の項の基底クラス。
 */
export abstract class Term {
    /**
     * 数式内の表示番号を割り当てるカウンター。
     */
    static tabIdxCnt : number = 0;
    /**
     * 参照や識別に用いるID。
     */
    id : number;
    /**
     * 数式内の表示・選択に用いる番号。
     */
    tabIdx : number = 0;
    /**
     * この対象を含む親への参照。
     */
    parent : App | null = null;
    /**
     * この項の複製元への参照。
     */
    cloneFrom : Term | undefined;

    // 係数
    /**
     * 対象が保持する値。
     */
    value : Rational = new Rational(1);

    /**
     * 数式を取消線付きで表示するかどうか。
     */
    canceled : boolean = false;
    /**
     * 数式の強調色。未指定なら通常表示。
     */
    colorName  : string | undefined;
    /**
     * 構造の比較に使う項のハッシュ値。
     */
    hash : bigint = 0n;
    /**
     * 項の文字列表現のキャッシュ。
     */
    cachedString : string = "";

    /**
     * Termを既定の状態で生成する。
     */
    constructor(){
        this.id = termId++;
        this.value.parent = this;
    }

    /**
     * 係数を除くTeX表現を返す派生クラスの契約。
     */
    abstract tex2() : string;
    /**
     * この対象の独立した複製を返す。
     */
    abstract clone() : Term;
    /**
     * 式の構造を比較するための文字列表現を返す。
     */
    abstract strid() : string;

    /**
     * 参照情報を保つ複製の拡張点。基底では通常のcloneを使う。
     */
    clone2() : Term {
        return this.clone();
    }

    /**
     * 数式の色指定を解除する。
     */
    uncolor(){
        this.colorName = undefined;
    }

    /**
     * 数式の色指定を赤にする。
     */
    red(){
        this.colorName = "red";
    }

    /**
     * 数式の色指定を青にする。
     */
    blue(){
        this.colorName = "blue";
    }

    /**
     * 数式の色指定があるかを返す。
     */
    colored(){
        return this.colorName != undefined;
    }

    /**
     * 式の文字列表現が一致するかを判定する。
     */
    eq(trm : Term) : boolean {
        return this.str() == trm.str();
    }

    /**
     * 項の係数を比較する。構造の比較は派生クラスが追加する。
     */
    equal(trm : Term) : boolean {
        return this.value.eq(trm.value);
    }

    /**
     * 複製先へ係数・表示情報・複製元の参照をコピーする。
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
     * この項の係数の符号を反転する。
     */
    changeSign(){
        this.value.changeSign();
    }

    /**
     *
     * @returns コピーしたルートと、thisと同じ位置の項を返す。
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
     * 親をたどり、ルートから自身へ至る引数番号の列を返す。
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
     * 親をたどってルートのAppを返す。単独の末端項は対象外。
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
     * ルート等式のどちらの辺に属するかを引数番号で返す。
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
     * ルート等式で自身を含む辺を返す。属する辺がなければnull。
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
     * 親参照を設定し、係数の所属先をこの項にする。
     */
    setParent(parent : App | null){
        this.parent = parent;
        this.value.parent = this;
    }

    /**
     * 数式表示で使う通し番号を割り当てる。
     */
    setTabIdx(){
        this.tabIdx = ++Term.tabIdxCnt;
    }

    /**
     * 指定した親と係数の所属先が一致することを確認する。
     */
    verifyParent(parent : App | null){
        assert(this.parent == parent);
        assert(this.value.parent == this)
    }

    /**
     * 現在の親を前提として親参照の整合性を確認する。
     */
    verifyParent2(){
        this.verifyParent(this.parent);
    }

    /**
     * 親の関数部分または引数を、指定した項へ置き換える。
     */
    replaceTerm(target : Term){
        const app : App = this.parent!;
        assert(app != null, "replace");

        if(app.fnc == this){
            app.fnc = target;
        }
        else{
            const idx = app.args.findIndex(x => x == this);
            assert(idx != -1, "replace idx");
            app.args[idx] = target;
        }

        target.parent = app;
    }

    /**
     * 親の引数列における自身の位置を返す。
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
     * 親の引数列の中で自身を指定数だけ移動する。
     */
    argShift(diff : number){
        const idx = this.argIdx();
        const parent = this.parent as App;
        parent.args.splice(idx, 1);
        parent.args.splice(idx + diff, 0, this);
    }

    /**
     * 親の引数列から自身を削除する。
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
     * 項の表現に係数と必要な括弧を付ける。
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
     * 係数を除く文字列表現の拡張点。基底では前提違反とする。
     */
    str2() : string {
        assert(false, "str2");
        return "";
    }

    /**
     * 項の文字列表現へ係数を付けて返す。
     */
    str() : string {
        const text = this.str2();
        return this.putValue(text, false);
    }

    /**
     * 対象を文字列で表現する。
     */
    toString() : string {
        return this.str();
    }


    /**
     * 項をID対応表へ登録し、KaTeXのHTMLデータ付き表現を返す。
     */
    htmldata(text : string) : string {
        termDic[this.id] = this;
        return `\\htmlData{id=${this.id}, tabidx=${this.tabIdx}}{${text}}`;
    }

    /**
     * この式のTeX表現を返す。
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
     * 指定名の関数適用かを判定する。
     */
    isApp(fnc_name : string) : boolean {
        return this instanceof App && this.fncName == fnc_name;
    }

    /**
     * 演算子の優先順位が定義された関数適用かを判定する。
     */
    isOperator() : boolean {
        return this instanceof App && this.precedence() != -1;
    }

    /**
     * 文字で始まる名前の変数参照かを判定する。
     */
    isNamedFnc() : boolean {
        return this instanceof RefVar && isLetter(this.name[0]);
    }

    /**
     * 文字以外で始まる名前の変数参照かを判定する。
     */
    isOprFnc() : boolean {
        return this instanceof RefVar && ! isLetter(this.name[0]);
    }

    /**
     * 等式を表す関数適用かを判定する。
     */
    isEq() : boolean {
        return this instanceof App && (this.fncName == "==" || this.fncName == "=");
    }

    /**
     * 親を持たない等式かを判定する。
     */
    isRootEq() : boolean {
        return this.isEq() && this.parent == null;
    }

    /**
     * 角括弧のリスト式かを判定する。
     */
    isList() : boolean {
        return this instanceof App && this.fncName == "[]";
    }

    /**
     * 加算式かを判定する。
     */
    isAdd() : boolean {
        return this instanceof App && this.fncName == "+";
    }

    /**
     * 減算式かを判定する。
     */
    isSub() : boolean {
        return this instanceof App && this.fncName == "-";
    }

    /**
     * 乗算式かを判定する。
     */
    isMul() : boolean {
        return this instanceof App && this.fncName == "*";
    }

    /**
     * 除算式かを判定する。
     */
    isDiv() : boolean {
        return this instanceof App && this.fncName == "/";
    }

    /**
     * ドット演算の式かを判定する。
     */
    isDot() : boolean {
        return this instanceof App && this.fncName == ".";
    }

    /**
     * 平方根の式かを判定する。
     */
    isSqrt() : boolean {
        return this instanceof App && this.fncName == "sqrt";
    }

    /**
     * 係数の分子が0かを返す。
     */
    isZero() : boolean {
        return this.value.numerator == 0;
    }

    /**
     * 指定した数値に等しい数値定数かを判定する。
     */
    isValue(n : number) : boolean {
        return this instanceof ConstNum && this.value.fval() == n;
    }

    /**
     * 値1の数値定数かを判定する。
     */
    isOne() : boolean {
        return this.isValue(1);
    }

    /**
     * 係数の分子・分母がともに1かを判定する。
     */
    isValueOne() : boolean {
        return this.value.is(1);
    }

    /**
     * 分母1の数値定数かを判定する。
     */
    isInt() : boolean {
        return this instanceof ConstNum && this.value.isInt();
    }

    /**
     * 自然対数の底eの参照かを判定する。
     */
    isE() : boolean {
        return this instanceof RefVar && this.name == "e";
    }

    /**
     * 虚数単位iの参照かを判定する。
     */
    isI() : boolean {
        return this instanceof RefVar && this.name == "i";
    }

    /**
     * 微分または偏微分の式かを判定する。
     */
    isDiff() : boolean {
        return this instanceof App && (this.fncName == "diff" || this.fncName == "pdiff");
    }

    /**
     * 極限の式かを判定する。
     */
    isLim() : boolean {
        return this instanceof App && this.fncName == "lim";
    }

    /**
     * 等式の左辺を返す。
     */
    leftSide() : Term {
        assert(this.isEq());
        return (this as unknown as App).args[0];
    }

    /**
     * 等式の右辺を返す。
     */
    rightSide() : Term {
        assert(this.isEq());
        return (this as unknown as App).args[1];
    }

    /**
     * 除算式の被除数を返す。
     */
    dividend() : Term {
        assert(this.isDiv());
        return (this as any as App).args[0];
    }

    /**
     * 除算式の除数を返す。
     */
    divisor() : Term {
        assert(this.isDiv());
        return (this as any as App).args[1];
    }

    /**
     * 整数取得の拡張点。基底の項からの整数取得は例外とする。
     */
    int() : number {
        throw new MyError();
    }


    /**
     * 式内に指定した変数と同じ表現の項があるかを判定する。
     */
    depend(dvar : RefVar) : boolean {
        return allTerms(this).some(x => dvar.eq(x));
    }

    /**
     * 数値定数・参照先・対応する演算を評価して数値を返す。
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
     * 数値定数の分子・分母を指定した定数からコピーする。
     */
    copyValue(cns : ConstNum){
        assert(this instanceof ConstNum);
        this.value.set(cns.value.numerator, cns.value.denominator);
    }

    /**
     * 式の構造を字下げ付きで診断出力する。
     */
    dmpTerm(nest : string){
        if(this instanceof App){

            msg(`${nest}${this.id}`);
            this.fnc.dmpTerm(nest + "\t");
            this.args.forEach(x => x.dmpTerm(nest + "\t"));
        }
        else{

            msg(`${nest}${this.id}:${this.str()}`);
        }
    }

    /**
     * 自身を含む項の一覧を返す。子の列挙はAppが拡張する。
     */
    allTerms() : Term[] {
        return [this];
    }

    /**
     * 自身と関数部分・引数の項を指定配列へ追加する。
     */
    getAllTerms(terms : Term[]){
        terms.push(this);
        if(this instanceof App){
            this.fnc.getAllTerms(terms);
            this.args.forEach(x => x.getAllTerms(terms));
        }
    }

    /**
     * 式内からUnicodeの文字で始まる変数参照を集める。
     */
    allIdRefs() : RefVar[] {
        return this.allTerms().filter(x => x instanceof RefVar && isUnicodeLetter(x.name[0])) as RefVar[];
    }

    /**
     * 式内の各項の文字列表現をキャッシュする。
     */
    setString(){
        this.allTerms().forEach(x => x.cachedString = `${x}`);
    }

    /**
     * 自身または子孫に指定した項のインスタンスが含まれるかを判定する。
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
 * 式のルートから項へ至る引数番号の列。関数部分は-1で表す。
 */
export class Path extends Term {
    /**
     * ルートから選択項へ至る引数番号の列。
     */
    indexes : number[] = [];

    /**
     * Pathの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(indexes : number[]){
        super();
        this.indexes = indexes.slice();
    }

    /**
     * 係数とパスの各引数番号が一致するかを判定する。
     */
    equal(trm : Term) : boolean {
        return super.equal(trm) && trm instanceof Path && range(this.indexes.length).every(i => this.indexes[i] == trm.indexes[i]);
    }

    /**
     * パスの構造ID表現は未対応のため例外を送出する。
     */
    strid() : string{
        throw new MyError();
    }

    /**
     * #と区切り文字でパスの引数番号を表現する。
     */
    str() : string {
        return `#${this.indexes.join(pathSep)}`;
    }

    /**
     * パスのTeX表現は未対応のため前提違反とする。
     */
    tex2() : string {
        assert(false, "path:tex2");
        return "";
    }

    /**
     * この対象の独立した複製を返す。
     */
    clone() : Term {
        const path = new Path(this.indexes);
        this.copy(path);

        return path;
    }

    /**
     * 引数番号を順にたどり、ルート内の項またはその親を返す。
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
 * 変数名と、型・初期式・評価に使う式を保持する。
 */
export class Variable {
    /**
     * 対象を識別・表示する名前。
     */
    name : string;
    /**
     * 変数の宣言された型を表す式。
     */
    type : Term | undefined;
    /**
     * 変数の初期値を表す式。
     */
    init : Term | undefined;
    /**
     * 変数の評価に用いる式。
     */
    expr : Term | undefined;

    /**
     * Variableの初期状態を、定義に必要な引数と参照から設定する。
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
     * この対象の独立した複製を返す。
     */
    clone() : Variable {
        const type = this.type != undefined ? this.type.clone() : undefined;
        const init = this.init != undefined ? this.init.clone() : undefined;

        const va = new Variable(this.name, type, init);
        va.expr = this.expr != undefined ? this.expr.clone() : undefined;

        return va;
    }

    /**
     * 対象を文字列で表現する。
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
 * 変数名または演算子名を表す数式の項。
 */
export class RefVar extends Term{
    /**
     * 対象を識別・表示する名前。
     */
    name: string;
    /**
     * 名前解決済みの変数への参照。
     */
    refVar! : Variable | undefined;

    /**
     * RefVarの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(name: string){
        super();
        this.name = name;
    }

    /**
     * 係数・種類・参照名が一致するかを判定する。
     */
    equal(trm : Term) : boolean {
        return super.equal(trm) && trm instanceof RefVar && this.name == trm.name;
    }

    /**
     * 式の構造を比較するための文字列表現を返す。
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
     * この対象の独立した複製を返す。
     */
    clone() : RefVar {
        const ref = new RefVar(this.name);
        this.copy(ref);

        return ref;
    }

    /**
     * 通常の複製に加えて解決済み変数への参照を引き継ぐ。
     */
    clone2() : Term {
        const term = this.clone();
        term.refVar = this.refVar;

        return term;
    }

    /**
     * 参照する変数名を返す。
     */
    str2() : string {
        return this.name;
    }

    /**
     * 参照名をTeXで使う記号へ変換する。
     */
    tex2() : string {
        return texName(this.name);
    }
}


/**
 * 有理数で保持する数値定数の項。
 */
export class ConstNum extends Term{
    /**
     * 表示または処理の対象となる文字列。
     */
    text : string;
    /**
     * 数値定数0を生成する。
     */
    static zero() : ConstNum {
        return new ConstNum(0);
    }

    /**
     * 数値定数1を生成する。
     */
    static one() : ConstNum {
        return new ConstNum(1);
    }

    /**
     * ConstNumの初期状態を、定義に必要な引数と参照から設定する。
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
     * 数値定数の係数を比較する。
     */
    equal(trm : Term) : boolean {
        return super.equal(trm);
    }

    /**
     * 式の構造を比較するための文字列表現を返す。
     */
    strid() : string{
        return `${this.value}`;
    }

    /**
     * 有理数の分子・分母から数値定数を生成する。
     */
    static fromRational(r : Rational) : ConstNum {
        return new ConstNum(r.numerator, r.denominator);
    }

    /**
     * この対象の独立した複製を返す。
     */
    clone() : ConstNum {
        const cns = new ConstNum(this.value.numerator, this.value.denominator);
        this.copy(cns);

        return cns;
    }

    /**
     * 保持する有理数を文字列で返す。
     */
    str() : string {
        return this.value.toString();
    }

    /**
     * 保持する有理数のTeX表現を返す。
     */
    tex2() : string {
        return this.value.tex();
    }

    /**
     * 保持する有理数の分母が1かを返す。
     */
    isInt() : boolean {
        return this.value.isInt();
    }

    /**
     * 保持する有理数を分母1の整数として返す。
     */
    int() : number {
        return this.value.int();
    }
}


/**
 * 引用符付き文字列を表す数式の項。
 */
export class Str extends Term{
    /**
     * 表示または処理の対象となる文字列。
     */
    text : string;

    /**
     * Strの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(text : string){
        super();
        this.text = text;
    }

    /**
     * 文字列の項どうしで内容が一致するかを判定する。
     */
    equal(trm : Term) : boolean {
        return trm instanceof Str && trm.text == this.text;
    }

    /**
     * 式の構造を比較するための文字列表現を返す。
     */
    strid() : string{
        return `"${this.text}"`;
    }

    /**
     * この対象の独立した複製を返す。
     */
    clone() : Str {
        return new Str(this.text);
    }

    /**
     * 引用符付きの文字列表現を返す。
     */
    str() : string {
        return this.strid();
    }

    /**
     * 文字列の引用符付き表現を返す。
     */
    tex2() : string {
        return this.strid();
    }
}

/**
 * 関数または演算子と引数列からなる式。子の親参照を管理する。
 */
export class App extends Term{
    /**
     * 適用する関数または演算子を表す項。
     */
    fnc : Term;
    /**
     * 処理対象となる引数の並び。
     */
    args: Term[];
    /**
     * 数式表示で括弧を取り除くかどうか。
     */
    remParentheses : boolean = false;

    /**
     * 開き括弧から対応する閉じ括弧への表。
     */
    static startEnd : { [start : string] : string } = {
        "(" : ")",
        "[" : "]",
        "{" : "}",
    }

    /**
     * 関数部分が変数参照ならその参照を返す。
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
     * 関数部分の参照名を返す。参照でなければ代替文字列を返す。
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
     * Appの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(fnc: Term, args: Term[]){
        super();
        this.fnc    = fnc;
        this.fnc.parent = this;

        this.args   = args.slice();

        this.args.forEach(x => x.parent = this);
    }

    /**
     * 係数・関数部分・引数の構造が一致するかを再帰的に判定する。
     */
    equal(trm : Term) : boolean {
        if(super.equal(trm) && trm instanceof App){
            if(this.fnc.equal(trm.fnc)){
                if(this.args.length == trm.args.length){
                    return range(this.args.length).every(i => this.args[i].equal(trm.args[i]));
                }
            }
        }

        return false;
    }


    /**
     * 式の構造を比較するための文字列表現を返す。
     */
    strid() : string{
        let s : string;
        if(this.fnc.isOprFnc()){
            s = "(" + this.args.map(x => x.strid()).join(this.fncName) + ")";
        }
        else{
            s = `${this.fncName}(${this.args.map(x => x.strid()).join(", ")})`;

        }
        if(this.value.is(1)){

            return s;
        }
        else{

            return `${this.value} ${s}`;
        }
    }

    /**
     * この対象の独立した複製を返す。
     */
    clone() : App {
        const app = new App(this.fnc.clone(), this.args.map(x => x.clone()));

        this.copy(app);

        return app;
    }

    /**
     * 関数部分と引数を変数参照情報も含めて複製する。
     */
    clone2() : App {
        const app = new App(this.fnc.clone2(), this.args.map(x => x.clone2()));

        this.copy(app);

        return app;
    }

    /**
     * 自身・関数部分・全引数の親参照を再帰的に設定する。
     */
    setParent(parent : App | null){
        super.setParent(parent);

        this.fnc.setParent(this);

        this.args.forEach(x => x.setParent(this));
    }

    /**
     * 自身・関数部分・全引数へ表示用の通し番号を割り当てる。
     */
    setTabIdx(){
        super.setTabIdx();
        this.fnc.setTabIdx();
        this.args.forEach(x => x.setTabIdx());
    }


    /**
     * 自身と子の親参照の整合性を再帰的に確認する。
     */
    verifyParent(parent : App | null){
        super.verifyParent(parent);

        this.fnc.verifyParent(this);

        this.args.forEach(x => x.verifyParent(this));
    }

    /**
     * 関数名・優先順位・引数に応じた文字列表現を組み立てる。
     */
    str2() : string {
        const args = this.args.map(x => x.str());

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
     * 演算子・関数・優先順位に応じて、子のTeX表現を結合する。
     */
    tex2() : string {
        const args = this.args.map(x => x.tex());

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

                ids = (this.args[0] as App).args.map(x => x.tex()).join(" , ");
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
     * 演算子の優先順位番号を返す。定義されていない関数は-1。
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
     * 添字が範囲内かを確認し、その引数を返す。
     */
    getArg(idx : number){
        assert(0 <= idx && idx < this.args.length);
        return this.args[idx];
    }

    /**
     * 指定位置の引数を置き換え、その親をこの式にする。
     */
    setArg(trm : Term, idx : number){
        this.args[idx] = trm;
        trm.parent = this;
    }

    /**
     * 引数を末尾へ追加し、その親をこの式にする。
     */
    addArg(trm : Term){
        this.args.push(trm);
        trm.parent = this;
    }

    /**
     * 引数の配列を空にする。
     */
    clearArgs(){
        this.args = [];
    }

    /**
     * 複数の引数を末尾へ追加し、それぞれの親をこの式にする。
     */
    addArgs(trms : Term[]){
        this.args.push(... trms);
        trms.forEach(x => x.parent = this);
    }

    /**
     * 指定位置へ引数を挿入し、その親をこの式にする。
     */
    insArg(trm : Term, idx : number){
        this.args.splice(idx, 0, trm);
        trm.parent = this;
    }

    /**
     * 指定位置へ引数列を並び順を保って挿入する。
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
     *
     * @description 引数が1個だけの加算や乗算を、唯一の引数で置き換える。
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
     * 自身と関数部分・引数を再帰的に集めて返す。
     */
    allTerms() : Term[] {
        const terms : Term[] = [];
        this.getAllTerms(terms);

        return terms;
    }

    /**
     * 式内の取消表示と色指定をまとめて解除する。
     */
    clearHighlight(){
        const all_terms = this.allTerms();
        for(const term of all_terms){
            term.canceled = false;
            term.colorName = undefined;
        }
    }

    /**
     * 式内から指定IDの項を探す。
     */
    findTermById(id : number) : Term | undefined {
        return this.allTerms().find(x => x.id == id);
    }
}

/**
 * 束縛する変数の一覧を持つ関数適用。
 */
export class Binding extends App {
    /**
     * この式で束縛する変数の並び。
     */
    vars : Variable[] = [];

    /**
     * Bindingの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(fnc: Term, args: Term[], vars : Variable[]){
        super(fnc, args);
        this.vars = vars.slice();
    }

    /**
     * 束縛式のTeX表示は未対応のため例外を送出する。
     */
    tex2() : string {
        throw new MyError();
    }

    /**
     * この対象の独立した複製を返す。
     */
    clone() : Binding {
        const bnd = new Binding(this.fnc.clone(), this.args.map(x => x.clone()), this.vars.map(x => x.clone()));

        this.copy(bnd);

        return bnd;
    }

    /**
     * 式の構造を比較するための文字列表現を返す。
     */
    strid() : string {
        const strid = super.strid();
        const vars = this.vars.map(x => `${x}`).join(", ");

        return `[${vars}:${strid}]`;
    }
}

/**
 * トークンを消費し、優先順位に従って数式の構文木を組み立てる。
 */
export class Parser {
    /**
     * まだ消費していないトークンの列。
     */
    tokens: Token[];
    /**
     * 構文エラーの表示に使う解析開始時のトークン列。
     */
    tokens_cp: Token[];
    /**
     * 現在読み取っているトークン。
     */
    token!: Token;

    /**
     * Parserの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(text: string){
        this.tokens = lexicalAnalysis(text);
        if(this.tokens.length == 0){

        }
        this.tokens_cp = this.tokens.slice();

        this.next();
    }

    /**
     * 次のトークンを取り出す。残りがなければ終端トークンにする。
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
     * 原文のトークン列へエラー位置の印を付けて診断出力する。
     */
    showError(text : string){
        const i = this.tokens_cp.length - this.tokens.length;
        const words = this.tokens_cp.map(x => x.text);

        words.splice(i, 0, `<<${text}>>`);
        msg(`token err:${words.join(" ")}`);
    }

    /**
     * 現在の字句が指定文字列と一致することを確認して次へ進む。
     */
    nextToken(text : string){
        if(this.token.text != text){
            this.showError(text);
            throw new MyError();
        }

        this.next();
    }

    /**
     * 現在のトークンの文字列を返す。
     */
    current(){
        return this.token.text;
    }

    /**
     * 消費せずに次のトークンを返す。残りがなければnull。
     */
    peek() : Token | null {
        return this.tokens.length == 0 ? null : this.tokens[0];
    }

    /**
     * カンマ区切りの論理式を読み、指定配列へ追加する。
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
     * 開始・終了記号で囲まれた引数列を読み、親参照を設定する。
     */
    readArgs(start: string, end : string, app : App){
        this.nextToken(start);

        this.readList(app.args);
        app.args.forEach(x => x.parent = app);

        this.nextToken(end);
    }

    /**
     * 識別子・定数・括弧・関数呼出しなどの基本式を読む。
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

                const indexes = this.token.text.substring(1).split(pathSep).map(x => parseFloat(x));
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
     * 右結合のべき乗式を読む。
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
     * 先頭の負号を読み、基本式の係数へ符号を反映する。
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
     * 除算・剰余の式を読む。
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
     * 除算式を項として乗算式を読む。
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
     * 加減算を読み、減算を係数の符号へ反映する。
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
     * 二つの式を..で結ぶ区間式を読む。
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
     * 区間式を項として集合の和・共通部分を読む。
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
     * カンマ区切りの識別子を変数参照の配列として読む。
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
     * 識別子の列とinで結んだ所属先の式を読む。
     */
    VariableDeclaration() : App {
        const ref_vars = this.readIds();

        const id_list = new App(operator(","), ref_vars);

        this.nextToken("in");

        const set = this.ArithmeticExpression();

        return new App(operator("in"), [id_list, set]);
    }

    /**
     * 角括弧で囲んだ式のリストを読む。
     */
    readBracketList() : App {
        const ref = new RefVar("[]");
        const app = new App(ref, []);
        this.readArgs("[", "]", app as App);

        return app;
    }

    /**
     * 算術式・リスト・所属宣言を含む関係式を読む。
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
     * ;または&&で結んだ論理積を読む。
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
     * 論理積を項として||で結んだ論理和を読む。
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
     * 論理和の後に含意・同値の演算子があれば右辺を読む。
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
     * let宣言または論理式として入力の最上位の式を読む。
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
 * 演算子名を持つ変数参照を生成する。
 */
export function operator(opr : string) : RefVar {
    return new RefVar(opr);
}

/**
 * 関数部分と引数を含む全項を指定配列へ追加する。
 */
export function getAllTerms(t : Term, terms: Term[]){
    terms.push(t);

    if(t instanceof App){
        assert(t.fnc != null, "get all terms");
        getAllTerms(t.fnc, terms);

        t.args.forEach(x => getAllTerms(x, terms));
    }
}

/**
 * 関数部分と引数を含む全項を配列で返す。
 */
export function allTerms(trm : Term) : Term[] {
    const terms : Term[] = [];
    getAllTerms(trm, terms);

    return terms;
}
