/** 開始時の前提と通知された導出結果から、定理の主張を確認する。 */
import { App, ConstNum, parseMath, RefVar } from "@parser";
import type { Term } from "@parser";
import { AngleEquality } from "../deduction/angle_equality";
import { ExprTransform } from "../deduction/expr_transform";
import { LengthEquality } from "../deduction/length_equality";
import { ShapeEquation } from "../deduction/shape_equation";
import { Angle, LengthSymbol } from "../dimension_symbol";
import { NotationState } from "../display_settings";
import type { Env } from "../env";
import type { MathEntity } from "../json";
import type { TheoremClaimCheckResult, TheoremClaimStatus, TheoremProofResult } from "./theorem_document";
import { parseTheoremClaimFormula } from "./theorem_formula";
import type { TheoremStartData } from "./theorem_start";

/** 証明結果として通知できる既存クラスかを調べる。 */
export function isTheoremProofResult(shape: MathEntity): shape is TheoremProofResult {
    return shape instanceof LengthEquality || shape instanceof AngleEquality || shape instanceof ShapeEquation || shape instanceof ExprTransform;
}

/** 等式の向きと推移律を扱う。図形の座標や現在の拘束集合は参照しない。 */
class EqualityFacts {
    private readonly parents = new Map<string, string>();
    private root(key: string): string {
        const parent = this.parents.get(key);
        if (parent === undefined || parent === key) return key;
        const root = this.root(parent);
        this.parents.set(key, root);
        return root;
    }
    add(a: string, b: string): void { this.parents.set(this.root(a), this.root(b)); }
    equal(a: string, b: string): boolean { return this.root(a) === this.root(b); }
}

/** 数式の構造を比較する。数値定数と、idを名前とするRefVarは別のキーになる。 */
function termKey(term: Term): string | undefined {
    const value = [term.value.numerator, term.value.denominator];
    if (term instanceof ConstNum) return JSON.stringify(["number", value]);
    if (term instanceof RefVar) return JSON.stringify(["variable", term.name, value]);
    if (!(term instanceof App) || !(term.fnc instanceof RefVar)) return undefined;
    const args = term.args.map(termKey);
    if (args.some(arg => arg === undefined)) return undefined;
    if (term.fncName === "+" || term.fncName === "*") args.sort();
    return JSON.stringify(["app", term.fncName === "==" ? "=" : term.fncName, args, value]);
}

/** 判定結果の表示用文字列。保存している元の論理式は変更しない。 */
function formulaText(term: Term): string {
    const copy = term.clone();
    for (const item of copy.allTerms()) {
        if (item instanceof RefVar && /^\d+$/.test(item.name)) item.name = `[${item.name}]`;
    }
    return copy.str();
}

/** 名前が重複する角・寸法記号は、名前からidへ推測して結び付けない。 */
function nameMap(shapes: readonly { id: string; name?: string }[]): Map<string, string | undefined> {
    const names = new Map<string, string | undefined>();
    for (const shape of shapes) {
        if (shape.name) names.set(shape.name, names.has(shape.name) ? undefined : shape.id);
    }
    return names;
}

/**
 * 等式・論理積・論理和と、既知の数式を判定する。未対応の論理演算は成立扱いにしない。
 * 開始後の拘束を含むenv.relations全体を根拠にはせず、開始データと正式な導出結果だけを使う。
 */
export class TheoremClaimChecker {
    private readonly formula: Term;
    /** 名前変更や後の数式編集から独立した、通知時点の根拠。Undo時は作図への所属で除外する。 */
    private readonly proofResults = new Map<TheoremProofResult, readonly Term[]>();
    private equalities = new EqualityFacts();
    private readonly knownFormulas = new Set<string>();

    constructor(readonly env: Env, readonly start: TheoremStartData) {
        this.formula = parseTheoremClaimFormula(env, start.claim.formula);
    }

    addProof(proof: TheoremProofResult): void {
        if (proof.env !== this.env || this.env.idMap.get(proof.id) !== proof || !this.env.view.shapes.includes(proof) || proof.setRelationsCount === 0) {
            throw new Error("作図と関係に登録済みの証明結果を指定してください。");
        }
        if (!isTheoremProofResult(proof)) throw new Error("拘束や仮定は証明完了の通知には使えません。");
        if (this.proofResults.has(proof)) return;
        if (proof instanceof LengthEquality || proof instanceof AngleEquality) {
            this.proofResults.set(proof, [new App(new RefVar("="), proof.selectedShapes.map(shape => new RefVar(shape.id)))]);
        }
        else {
            const names = nameMap(this.env.view.allRealShapes().filter(shape => shape instanceof Angle || shape instanceof LengthSymbol));
            this.proofResults.set(proof, this.equationFacts(proof.equation, names));
        }
    }

    /** 判定のたびに、取り消されていない証明結果から根拠を組み直す。 */
    check(): TheoremClaimCheckResult {
        // Undoなどで開始時の前提図形が消えた場合、保存済みの前提だけで成立扱いにしない。
        if (this.start.drawing.roots.some(id => !this.env.view.shapes.some(shape => shape.id === id && this.env.idMap.get(id) === shape))) {
            return { status: "unproved", unprovedFormulas: [this.start.claim.formula], unsupportedFormulas: [] };
        }
        this.equalities = new EqualityFacts();
        this.knownFormulas.clear();
        const records = this.start.drawing.entities;
        const symbols = records.filter(record => record.className === "Angle" || record.className === "LengthSymbol");
        const names = nameMap(symbols);
        const rightAngles: string[] = [];
        for (const record of records) {
            if (record.className === "LengthEqualityConstraint") this.addIds([record.lengthSymbolA, record.lengthSymbolB]);
            else if (record.className === "AngleEqualityConstraint" || record.className === "LengthEquality" || record.className === "AngleEquality") this.addIds(record.shapes);
            else if (record.className === "Angle" && record.angleMark === NotationState.Angle__RightAngleMark) rightAngles.push(record.id);
            else if (record.className === "Assumption" || record.className === "ShapeEquation") this.addEquation(parseMath(record.equation), names);
        }
        this.addIds(rightAngles);
        for (const [proof, facts] of this.proofResults) {
            if (!this.env.view.shapes.includes(proof) || this.env.idMap.get(proof.id) !== proof) continue;
            facts.forEach(fact => this.addFact(fact));
        }
        const unprovedFormulas: string[] = [];
        const unsupportedFormulas: string[] = [];
        const collect = (formula: Term): void => {
            if (formula instanceof App && formula.fncName === "&&") { formula.args.forEach(collect); return; }
            const status = this.checkFormula(formula);
            if (status === "unproved") unprovedFormulas.push(formulaText(formula));
            if (status === "unsupported") unsupportedFormulas.push(formulaText(formula));
        };
        collect(this.formula);
        return { status: this.checkFormula(this.formula), unprovedFormulas, unsupportedFormulas };
    }

    private addIds(ids: readonly string[]): void {
        for (let i = 1; i < ids.length; i++) this.equalities.add(termKey(new RefVar(ids[0]))!, termKey(new RefVar(ids[i]))!);
    }

    /** 元の変数の式と、名前が一意な図形をidへ結び付けた式を両方登録する。 */
    private addEquation(equation: Term, names: Map<string, string | undefined>): void {
        this.equationFacts(equation, names).forEach(fact => this.addFact(fact));
    }

    private equationFacts(equation: Term, names: Map<string, string | undefined>): Term[] {
        const facts = [equation.clone()];
        const copy = equation.clone();
        let changed = false;
        for (const item of copy.allTerms()) {
            if (!(item instanceof RefVar) || item.parent?.fnc === item || !names.has(item.name)) continue;
            const id = names.get(item.name);
            if (id === undefined) return facts;
            item.name = id;
            changed = true;
        }
        if (changed) facts.push(copy);
        return facts;
    }

    private addFact(formula: Term): void {
        if (!(formula instanceof App)) return;
        if (formula.fncName === "&&") { formula.args.forEach(arg => this.addFact(arg)); return; }
        const key = termKey(formula);
        if (key) this.knownFormulas.add(key);
        if (!formula.isEq()) return;
        const keys = formula.args.map(termKey);
        if (keys.some(item => item === undefined)) return;
        for (let i = 1; i < keys.length; i++) this.equalities.add(keys[0]!, keys[i]!);
    }

    private checkFormula(formula: Term): TheoremClaimStatus {
        if (!(formula instanceof App)) return "unsupported";
        const key = termKey(formula);
        if (key && this.knownFormulas.has(key)) return "proved";
        if (formula.fncName === "&&" || formula.fncName === "||") {
            const statuses = formula.args.map(arg => this.checkFormula(arg));
            if (formula.fncName === "&&" && statuses.every(status => status === "proved")) return "proved";
            if (formula.fncName === "||" && statuses.some(status => status === "proved")) return "proved";
            return statuses.includes("unsupported") ? "unsupported" : "unproved";
        }
        if (!formula.isEq() || formula.args.length < 2) return "unsupported";
        const keys = formula.args.map(termKey);
        if (keys.some(item => item === undefined)) return "unsupported";
        return keys.slice(1).every(item => this.equalities.equal(keys[0]!, item!)) ? "proved" : "unproved";
    }
}
