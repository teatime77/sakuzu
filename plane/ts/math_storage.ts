/**
 * @file plane/ts/math_storage.ts
 * @brief 図形JSONで数式のノード・部分式・変数の共有参照を保存し、同じ構造へ復元する。
 */
import { App, Binding, ConstNum, Path, RefVar, Term, Variable } from "@parser";
import { Str } from "../../parser/ts/parser";

/**
 * @brief 保存する数式ノード。参照番号はこの文書内のterms配列の添字で、画面のTerm.idとは別。
 */
export interface MathTermJSON {
    /**
     * @brief ノードの具体的なクラス。
     */
    kind: "App" | "Binding" | "ConstNum" | "RefVar" | "Str" | "Path";
    /**
     * @brief 有理数係数の分子と分母。
     */
    value: [number, number];
    /**
     * @brief 取消線の表示状態。
     */
    canceled: boolean;
    /**
     * @brief 強調色。
     */
    colorName?: string;
    /**
     * @brief 親ノードの参照番号。
     */
    parent?: number;
    /**
     * @brief 複製元の参照番号。
     */
    cloneFrom?: number;
    /**
     * @brief 変数または演算子の名前。
     */
    name?: string;
    /**
     * @brief 数値の元表記または文字列。
     */
    text?: string;
    /**
     * @brief Pathが保持する引数番号列。
     */
    indexes?: number[];
    /**
     * @brief 関数部分の参照番号。
     */
    fnc?: number;
    /**
     * @brief 引数の参照番号列。
     */
    args?: number[];
    /**
     * @brief 括弧の表示状態。
     */
    remParentheses?: boolean;
    /**
     * @brief Bindingが束縛する変数の参照番号列。
     */
    vars?: number[];
    /**
     * @brief RefVarが解決済みの場合の変数の参照番号。
     */
    refVar?: number;
}

/**
 * @brief 変数の共有と自己参照を、数式ノードとは別の表で保持する。
 */
export interface MathVariableJSON {
    /**
     * @brief 変数名。
     */
    name: string;
    /**
     * @brief 型を表す数式の参照番号。
     */
    type?: number;
    /**
     * @brief 初期式の参照番号。
     */
    init?: number;
    /**
     * @brief 評価式の参照番号。
     */
    expr?: number;
}

/**
 * @brief 数式を持つ全図形が共有する参照表。DOM・数式表示ID・キャッシュは含めない。
 */
export interface MathGraphJSON {
    /**
     * @brief 数式ノードの参照表。
     */
    terms: MathTermJSON[];
    /**
     * @brief 変数の参照表。
     */
    variables: MathVariableJSON[];
}

/**
 * @brief 図形のtoJsonへ渡す、文書全体で共有する数式の保存器。
 */
export class MathGraphWriter {
    /**
     * @brief 保存するノードと変数。
     */
    readonly data: MathGraphJSON = {terms: [], variables: []};
    /**
     * @brief 同じ部分式を二重保存しないための対応表。
     */
    private readonly terms = new Map<Term, number>();
    /**
     * @brief 同じ変数を二重保存しないための対応表。
     */
    private readonly variables = new Map<Variable, number>();

    /**
     * @brief 参照番号を先に割り当ててから辺を保存し、親参照や複製元の循環にも対応する。
     * @param term 処理対象の数式の項。
     * @return 計算または取得した数値。
     */
    reference(term: Term): number {
        const existing = this.terms.get(term);
        if (existing !== undefined) {
            return existing;
        }
        const kind = term.constructor.name as MathTermJSON["kind"];
        if (!["App", "Binding", "ConstNum", "RefVar", "Str", "Path"].includes(kind)) {
            throw new Error(`図形JSON: 未対応の数式ノードです: ${kind}`);
        }
        const id = this.data.terms.length;
        const record: MathTermJSON = {kind, value: [term.value.numerator, term.value.denominator], canceled: term.canceled};
        this.terms.set(term, id);
        this.data.terms.push(record);
        if (term.colorName !== undefined) {
            record.colorName = term.colorName;
        }
        if (term instanceof App) {
            record.fnc = this.reference(term.fnc);
            record.args = term.args.map(
                /**
                 * @brief 参照番号を先に割り当ててから辺を保存し、親参照や複製元の循環にも対応する。
                 * @param arg 処理対象の数式の項。
                 * @return 計算または取得した数値。
                 */
                arg => this.reference(arg));
            record.remParentheses = term.remParentheses;
        }
        if (term instanceof Binding) {
            record.vars = term.vars.map(
                /**
                 * @brief 変数の式を保存する。
                 * @param variable 保存または登録する数式変数。
                 * @return 計算または取得した数値。
                 */
                variable => this.variable(variable));
        }
        if (term instanceof RefVar) {
            record.name = term.name;
            if (term.refVar) {
                record.refVar = this.variable(term.refVar);
            }
        }
        if (term instanceof ConstNum || term instanceof Str) {
            record.text = term.text;
        }
        if (term instanceof Path) {
            record.indexes = term.indexes.slice();
        }
        if (term.parent) {
            record.parent = this.reference(term.parent);
        }
        if (term.cloneFrom) {
            record.cloneFrom = this.reference(term.cloneFrom);
        }
        return id;
    }

    /**
     * @brief 変数の式を保存する。先に登録することで再帰的な変数参照を維持する。
     * @param variable 保存または登録する数式変数。
     * @return 計算または取得した数値。
     */
    private variable(variable: Variable): number {
        const existing = this.variables.get(variable);
        if (existing !== undefined) {
            return existing;
        }
        const id = this.data.variables.length;
        const record: MathVariableJSON = {name: variable.name};
        this.variables.set(variable, id);
        this.data.variables.push(record);
        for (const field of ["type", "init", "expr"] as const) {
            const term = variable[field];
            if (term) {
                record[field] = this.reference(term);
            }
        }
        return id;
    }
}

/**
 * @brief 配列とnullを除くJSONオブジェクトかを判定する。
 * @param value 判定・変換・設定の対象となる値。
 * @return 配列とnullを除くJSONオブジェクトかを表す真偽値。
 */
function record(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * @brief 外部入力のノード種類・参照範囲・数式構造の循環を、図形を消す前に検査する。
 * @param value 判定・変換・設定の対象となる値。
 * @return 外部入力のノード種類・参照範囲・数式構造の循環を、図形を消す前に検査する。
 */
export function parseMathGraph(value: unknown): MathGraphJSON {
    if (!record(value) || !Array.isArray(value.terms) || !Array.isArray(value.variables)) {
        throw new Error("図形JSON: 数式参照表が不正です。");
    }
    const terms = value.terms;
    const variables = value.variables;
    /**
     * @brief 指定した表の有効な添字かを判定する。
     * @param id 対象を識別するID。
     * @param count 対象の個数。
     * @return 指定した表の有効な添字かを表す真偽値。
     */
    const index = (id: unknown, count: number): id is number => typeof id === "number" && Number.isSafeInteger(id) && id >= 0 && id < count;
    for (const node of terms) {
        if (!record(node) || !["App", "Binding", "ConstNum", "RefVar", "Str", "Path"].includes(node.kind as string)
            || !Array.isArray(node.value) || node.value.length !== 2 || !node.value.every(
                /**
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param x 1番目の比較・演算対象。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                x => typeof x === "number" && Number.isFinite(x))
            || node.value[1] === 0 || typeof node.canceled !== "boolean" || node.colorName !== undefined && typeof node.colorName !== "string") {
            throw new Error("図形JSON: 数式ノードの種類・係数・表示属性が不正です。");
        }
        for (const field of ["parent", "cloneFrom"] as const) {
            if (node[field] !== undefined && !index(node[field], terms.length)) {
                throw new Error("図形JSON: 数式ノードの参照先がありません。");
            }
        }
        if (node.parent !== undefined && !["App", "Binding"].includes(terms[node.parent as number]?.kind)) {
            throw new Error("図形JSON: 数式の親はAppである必要があります。");
        }
        if ((node.kind === "App" || node.kind === "Binding")
            && (!index(node.fnc, terms.length) || !Array.isArray(node.args) || !node.args.every(
                /**
                 * @brief 指定した表の有効な添字かを判定する。
                 * @param id 対象を識別するID。
                 * @return 指定した表の有効な添字かを表す真偽値。
                 */
                id => index(id, terms.length)) || typeof node.remParentheses !== "boolean")) {
            throw new Error("図形JSON: 数式の関数・引数が不正です。");
        }
        if (node.kind === "Binding" && (!Array.isArray(node.vars) || !node.vars.every(
            /**
             * @brief 指定した表の有効な添字かを判定する。
             * @param id 対象を識別するID。
             * @return 指定した表の有効な添字かを表す真偽値。
             */
            id => index(id, variables.length)))) {
            throw new Error("図形JSON: 束縛変数の参照が不正です。");
        }
        if (node.kind === "RefVar" && (typeof node.name !== "string" || node.refVar !== undefined && !index(node.refVar, variables.length))
            || (node.kind === "ConstNum" || node.kind === "Str") && typeof node.text !== "string"
            || node.kind === "Path" && (!Array.isArray(node.indexes) || !node.indexes.every(
                /**
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param x 1番目の比較・演算対象。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                x => Number.isSafeInteger(x) && Number(x) >= -1))) {
            throw new Error("図形JSON: 数式の名前・文字列・パスが不正です。");
        }
    }
    for (const variable of variables) {
        if (!record(variable) || typeof variable.name !== "string"
            || ["type", "init", "expr"].some(
                /**
                 * @brief 条件に一致する要素があるかを判定する。
                 * @param field 処理対象の文字列。
                 * @return 条件に一致する要素があるかを表す真偽値。
                 */
                field => variable[field] !== undefined && !index(variable[field], terms.length))) {
            throw new Error("図形JSON: 変数の定義が不正です。");
        }
    }
    const graph = value as unknown as MathGraphJSON;
    const visiting = new Set<number>();
    const visited = new Set<number>();
    /**
     * @brief 関数・引数の循環は有限の式にならないため拒否する。親や複製元の逆参照はたどらない。
     * @param id 対象を識別するID。
     */
    const visit = (id: number): void => {
        if (visited.has(id)) {
            return;
        }
        if (visiting.has(id)) {
            throw new Error("図形JSON: 数式の関数・引数が循環しています。");
        }
        visiting.add(id);
        const node = graph.terms[id];
        if (node.fnc !== undefined) {
            visit(node.fnc);
        }
        for (const arg of node.args ?? []) {
            visit(arg);
        }
        visiting.delete(id);
        visited.add(id);
    };
    graph.terms.forEach(
        /**
         * @brief 関数・引数の循環は有限の式にならないため拒否する。
         * @param _ コールバックに渡された対象の要素。
         * @param id 対象を識別するID。
         */
        (_, id) => visit(id));
    return graph;
}

/**
 * @brief 検証済みの表から先に全ノードを生成し、その後に辺を接続する。
 * Term.idは新規に割り当て、共有部分式・親・複製元・変数参照を文書内の番号で復元する。
 * 表示用ID、文字列キャッシュ、計算済みハッシュは復元しない。
 * @param graph 復元する数式グラフ。
 * @return 処理後の数式の項の配列。
 */
export function readMathGraph(graph: MathGraphJSON): Term[] {
    const variables = graph.variables.map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param variable 保存または登録する数式変数。
         * @return 生成または取得した数式変数。
         */
        variable => new Variable(variable.name, undefined, undefined));
    const terms: Term[] = graph.terms.map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param node 対象のTeX構文ノード。
         * @return 処理後の数式の項。
         */
        (node): Term => {
        switch (node.kind) {
            case "Binding":
                return new Binding(new RefVar(""), [], []);
            case "App":
                return new App(new RefVar(""), []);
            case "RefVar":
                return new RefVar(node.name!);
            case "ConstNum":
                return new ConstNum(0);
            case "Str":
                return new Str(node.text!);
            case "Path":
                return new Path(node.indexes!);
            default:
                throw new Error("図形JSON: 未対応の数式ノードです。");
        }
    });
    graph.terms.forEach(
        /**
         * @brief 列挙した各要素に処理を適用する。
         * @param node 対象のTeX構文ノード。
         * @param id 対象を識別するID。
         */
        (node, id) => {
        const term = terms[id];
        term.value.set(node.value[0], node.value[1]);
        term.value.parent = term;
        term.canceled = node.canceled;
        term.colorName = node.colorName;
        term.parent = node.parent === undefined ? null : terms[node.parent] as App;
        term.cloneFrom = node.cloneFrom === undefined ? undefined : terms[node.cloneFrom];
        if (term instanceof App) {
            term.fnc = terms[node.fnc!];
            term.args = node.args!.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param index 対象要素の添字。
                 * @return 処理後の数式の項。
                 */
                index => terms[index]);
            term.remParentheses = node.remParentheses!;
        }
        if (term instanceof Binding) {
            term.vars = node.vars!.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param index 対象要素の添字。
                 * @return 生成または取得した数式変数。
                 */
                index => variables[index]);
        }
        if (term instanceof RefVar && node.refVar !== undefined) {
            term.refVar = variables[node.refVar];
        }
        if (term instanceof ConstNum) {
            term.text = node.text!;
        }
    });
    graph.variables.forEach(
        /**
         * @brief 列挙した各要素に処理を適用する。
         * @param node 対象のTeX構文ノード。
         * @param id 対象を識別するID。
         */
        (node, id) => {
        for (const field of ["type", "init", "expr"] as const) {
            const reference = node[field];
            if (reference !== undefined) {
                variables[id][field] = terms[reference];
            }
        }
    });
    return terms;
}
