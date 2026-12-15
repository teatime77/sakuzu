/** 定理の主張用の[id]参照を、既存の数式・論理式パーサーへ接続する。 */
import { App, Parser, RefVar } from "@parser";
import type { Term } from "@parser";
import { Token, TokenSubType, TokenType } from "../../../parser/ts/lex";
import { isRelationToken } from "../../../parser/ts/parser";
import { Angle, LengthSymbol } from "../dimension_symbol";
import type { Env } from "../env";

/** 括弧内にも論理積などの論理式を許可する。その他の構文は既存Parserを使う。 */
class TheoremFormulaParser extends Parser {
    /**
     * 括弧内に論理式を受け付け、直後の括弧があれば関数適用として読む。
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

/** 単なる数値・算術式を除き、関係式または関係式を結合した論理式かを調べる。 */
function isFormula(term: Term): boolean {
    if (!(term instanceof App) || !term.value.is(1)) return false;
    if (["&&", "||", "=>", "⇔", "→"].includes(term.fncName)) {
        return term.args.length >= 2 && term.args.every(isFormula);
    }
    return isRelationToken(term.fncName) && term.args.length >= 2
        && term.args.every(arg => !isFormula(arg));
}

/**
 * [id]をAngleまたはLengthSymbolの変数参照として解釈する。返すRefVar.nameはidそのもの。
 * 保存には[id]表記を残した元のformulaを使う。Term.str()は保存形式には使わない。
 * 論理積は既存のApp(operator("&&"), ...)として表現し、関係の登録・証明は行わない。
 */
export function parseTheoremClaimFormula(env: Env, formula: string): Term {
    if (env.disposed) throw new Error("この作図は閉じられています。");
    return parseTheoremFormulaReferences(formula, id => {
        const target = env.idMap.get(id);
        return (target instanceof Angle || target instanceof LengthSymbol) && target.env === env;
    });
}

/** JSON検証でも同じ構文を使えるよう、図形IDの存在確認だけを呼出元から受け取る。 */
export function parseTheoremFormulaReferences(formula: string, hasReference: (id: string) => boolean): Term {
    if (!formula.trim()) throw new Error("主張の論理式を入力してください。");
    const parser = new TheoremFormulaParser(formula.replace(/\s/g, " "));
    // 入力中の通常の変数名と衝突しない一時名で既存パーサーへ渡す。
    let prefix = "__theorem_id_";
    while (formula.includes(prefix)) prefix += "_";
    const references = new Map<string, string>();
    const tokens: Token[] = [];
    const source = parser.tokens_cp;
    for (let i = 0; i < source.length; i++) {
        const token = source[i];
        if (token.text !== "[") {
            if (token.text === "]") throw new Error("図形の参照は[id]で指定してください。");
            tokens.push(token);
            continue;
        }
        const id = source[i + 1]?.text;
        if (!id || !/^(0|[1-9]\d*)$/.test(id) || source[i + 2]?.text !== "]") {
            throw new Error("図形の参照は[id]で指定してください。");
        }
        if (!hasReference(id)) {
            throw new Error(`[${id}]に対応する角または寸法記号がありません。`);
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
        if (parser.token.typeTkn !== TokenType.eot || !isFormula(term)) throw new Error();
    }
    catch {
        throw new Error("等式などの関係式を入力してください。複数の主張は&&で結合できます。");
    }
    term.setParent(null);
    for (const item of term.allTerms()) {
        if (!(item instanceof RefVar)) continue;
        const id = references.get(item.name);
        if (id === undefined) continue;
        if (item.parent instanceof App && item.parent.fnc === item) {
            throw new Error("[id]は関数名には使えません。");
        }
        item.name = id;
    }
    term.setString();
    return term;
}
