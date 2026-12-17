/**
 * @file plane/ts/theorem/theorem_formula.ts
 * @brief 定理の主張用の[id]参照を、既存の数式・論理式パーサーへ接続する。
 */
import { App, Parser, RefVar } from "@parser";
import type { Term } from "@parser";
import { Token, TokenSubType, TokenType } from "../../../parser/ts/lex";
import { isRelationToken } from "../../../parser/ts/parser";
import { Angle, LengthSymbol } from "../dimension_symbol";
import type { Env } from "../env";
import { AbstractLine } from "../shape";
import type { MathEntityJSON } from "../shape_json";

/**
 * @brief 主張の[id]で参照できる図形の種類。
 */
export type TheoremFormulaReferenceKind = "line" | "angle" | "length";

/**
 * @brief 保存済み図形のクラス名から、主張での参照種別を返す。
 * theorem_library.tsは実体を生成せず、この対応で直線・角・寸法記号を検証する。
 * @param className 図形の種類を識別するクラス名。
 * @return 参照先の図形に対応する数式上の種別。取得・生成できない場合はundefined。
 */
export function getTheoremFormulaReferenceKind(className: MathEntityJSON["className"]): TheoremFormulaReferenceKind | undefined {
    switch (className) {
        case "LineByPoints":
        case "ParallelLine":
        case "PerpendicularLine":
        case "FootOfPerpendicular":
        case "AngleBisector":
            return "line";
        case "Angle":
            return "angle";
        case "LengthSymbol":
            return "length";
        default:
            return undefined;
    }
}

/**
 * @brief 括弧内にも論理積などの論理式を許可する。その他の構文は既存Parserを使う。
 */
class TheoremFormulaParser extends Parser {
    /**
     * @brief 括弧内に論理式を受け付け、直後の括弧があれば関数適用として読む。
     * @return 処理後の数式の項。
     */
    override PrimaryExpression(): Term {
        if (this.current() !== "(") return super.PrimaryExpression();
        this.nextToken("(");
        const term = this.LogicalExpression();
        this.nextToken(")");
        if (this.current() !== "(") return term;
        const app = new App(term, []);
        this.readArgs("(", ")", app);
        return app;
    }
}

/**
 * @brief 主張が関係式・平行や垂直の述語・それらを結合した論理式かを調べる。
 * 平行・垂直は係数1の異なる二直線のIDだけを引数に取り、算術式には埋め込まない。
 * 直線のIDは数値や角度ではないため、等式・不等式などの項としては使えない。
 * @param term 処理対象の数式の項。
 * @param getReferenceKind 図形IDに対応する数式上の参照種別を返す処理。
 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
 */
function isFormula(term: Term, getReferenceKind:
    /**
     * @brief 呼出元から値を受け取る関数の型を定義する。
     * @param id 対象を識別するID。
     * @return 参照先の図形に対応する数式上の種別。取得・生成できない場合はundefined。
     */
    (id: string) => TheoremFormulaReferenceKind | undefined): boolean {
    if (!(term instanceof App) || !term.value.is(1)) {
        return false;
    }
    if (["&&", "||", "=>", "⇔", "→"].includes(term.fncName)) {
        return term.args.length >= 2 && term.args.every(
            /**
             * @brief 主張が関係式・平行や垂直の述語・それらを結合した論理式かを調べる。
             * @param arg 処理対象の数式の項。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            arg => isFormula(arg, getReferenceKind));
    }
    if (term.fncName === "parallel" || term.fncName === "perpendicular") {
        return term.args.length === 2 && term.args.every(
            /**
             * @brief 各要素が共通条件を満たすかを判定する。
             * @param arg 処理対象の数式の項。
             * @return 各要素が共通条件を満たすかを表す真偽値。
             */
            arg => arg instanceof RefVar
            && arg.isValueOne() && getReferenceKind(arg.name) === "line")
            && (term.args[0] as RefVar).name !== (term.args[1] as RefVar).name;
    }

    return isRelationToken(term.fncName) && term.args.length >= 2
        && term.args.every(
            /**
             * @brief 各要素が共通条件を満たすかを判定する。
             * @param arg 処理対象の数式の項。
             * @return 各要素が共通条件を満たすかを表す真偽値。
             */
            arg => !isFormula(arg, getReferenceKind) && arg.allTerms().every(
            /**
             * @brief 各要素が共通条件を満たすかを判定する。
             * @param item 対象の集合要素。
             * @return 各要素が共通条件を満たすかを表す真偽値。
             */
            item => {
            if (item instanceof RefVar && getReferenceKind(item.name) === "line") {
                return false;
            }
            return !(item instanceof App && (item.fncName === "parallel" || item.fncName === "perpendicular"));
        }));
}

/**
 * @brief [id]を直線・角・寸法記号の変数参照として解釈する。返すRefVar.nameはidそのもの。
 * 保存には[id]表記を残した元のformulaを使う。Term.str()は保存形式には使わない。
 * 平行・垂直の述語を追加し、補角・余角は通常の和の等式として読む。
 * 既存の数式パーサーを使い、関係の登録・証明は行わない。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param formula 解析または検査する数式。
 * @return 処理後の数式の項。
 */
export function parseTheoremClaimFormula(env: Env, formula: string): Term {
    if (env.disposed) {
        throw new Error("この作図は閉じられています。");
    }
    return parseTheoremFormulaReferences(formula,
        /**
         * @brief 呼出先から渡された値に応じて処理を実行する。
         * @param id 対象を識別するID。
         * @return 呼出先から渡された値に応じて処理を実行した結果。
         */
        id => {
        const target = env.idMap.get(id);
        if (!target || target.env !== env) {
            return undefined;
        }
        if (target instanceof AbstractLine) {
            return "line";
        }
        if (target instanceof Angle) {
            return "angle";
        }
        return target instanceof LengthSymbol ? "length" : undefined;
    });
}

/**
 * @brief JSONの検証と適用先の検証でも同じ構文・型の規則を使う。
 * getReferenceKindはIDに対応する種類を返し、存在しないIDにはundefinedを返す。
 * 平行・垂直の引数を検証するため、存在確認だけのコールバックにはしない。
 * @param formula 解析または検査する数式。
 * @param getReferenceKind 図形IDに対応する数式上の参照種別を返す処理。
 * @return 処理後の数式の項。
 */
export function parseTheoremFormulaReferences(
    formula: string,
    getReferenceKind:
        /**
         * @brief 呼出元から値を受け取る関数の型を定義する。
         * @param id 対象を識別するID。
         * @return 参照先の図形に対応する数式上の種別。取得・生成できない場合はundefined。
         */
        (id: string) => TheoremFormulaReferenceKind | undefined
): Term {
    if (!formula.trim()) {
        throw new Error("主張の論理式を入力してください。");
    }
    const parser = new TheoremFormulaParser(formula.replace(/\s/g, " "));
    // 入力中の通常の変数名と衝突しない一時名で既存パーサーへ渡す。
    let prefix = "__theorem_id_";
    while (formula.includes(prefix)) {
        prefix += "_";
    }
    const references = new Map<string, string>();
    const tokens: Token[] = [];
    const source = parser.tokens_cp;
    for (let i = 0; i < source.length; i++) {
        const token = source[i];
        if (token.text !== "[") {
            if (token.text === "]") {
                throw new Error("図形の参照は[id]で指定してください。");
            }
            tokens.push(token);
            continue;
        }
        const id = source[i + 1]?.text;
        if (!id || !/^(0|[1-9]\d*)$/.test(id) || source[i + 2]?.text !== "]") {
            throw new Error("図形の参照は[id]で指定してください。");
        }
        if (getReferenceKind(id) === undefined) {
            throw new Error(`[${id}]に対応する直線・角・寸法記号がありません。`);
        }
        const name = prefix + id;
        references.set(name, id);
        tokens.push(new Token(TokenType.identifier, TokenSubType.unknown, name, token.charPos));
        i += 2;
    }
    parser.tokens_cp = tokens;
    parser.tokens = tokens.slice();
    parser.next();
    let term: Term;
    try {
        term = parser.RootExpression();
        if (parser.token.typeTkn !== TokenType.eot) {
            throw new Error();
        }
    }
    catch {
        throw new Error("等式などの関係式、またはparallel・perpendicularを入力してください。複数の主張は&&で結合できます。");
    }
    term.setParent(null);
    for (const item of term.allTerms()) {
        if (!(item instanceof RefVar)) {
            continue;
        }
        const id = references.get(item.name);
        if (id === undefined) {
            continue;
        }
        if (item.parent instanceof App && item.parent.fnc === item) {
            throw new Error("[id]は関数名には使えません。");
        }
        item.name = id;
    }
    if (!isFormula(term, getReferenceKind)) {
        throw new Error("主張は関係式で指定してください。parallel・perpendicularには異なる二直線の[id]を指定し、直線の[id]は算術式に使わないでください。");
    }
    term.setString();
    return term;
}
