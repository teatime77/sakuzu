import { addEquations, divideEquation, substitute, transpose } from "@algebra";
import type { AbstractSpeech, Speech } from "@i18n";
import { Reading, sleep } from "@i18n";
import type { App, Term } from "@parser";
import { parseMath, RefVar, renderKatexSub } from "@parser";
import { ExprTransformReason } from "../enums";
import type { EquationTextBlock } from "../equation_text";
import { makeEquationTextBlock } from "../equation_text";
import type { TextBlock } from "../json";
import { MathEntity } from "../json";
import { setEqualShapes } from "../relations";
import { reasonMsg } from "./reasons";

export class ExprTransform extends MathEntity implements EquationTextBlock {
    reason : ExprTransformReason;
    equation : App;
    terms : Term[];
    textBlock : TextBlock;

    constructor(obj : { reason : ExprTransformReason, equation : App, terms : Term[]} ){
        super(obj);
        this.reason   = obj.reason;
        this.equation = obj.equation;
        this.terms    = obj.terms;
        this.textBlock = makeEquationTextBlock(this, this.equation);
    }

    getProperties(){
        return super.getProperties().concat([
            "reason", "equation", "terms"
        ]);
    }

    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.textBlock);
    }

    reading() : Reading {
        // msg(`empty reading:${this.constructor.name}`);
        return new Reading(this, "", []);
    }

    async speakExprTransform(speech : AbstractSpeech){
        const text = reasonMsg(this.reason);

        await speech.speak(text);
    }

    show(){
        this.textBlock.show();
    }

    hide(){
        this.textBlock.hide();
    }
}

console.log(`Loaded: expr-transform`);

export function isExprTransform(obj : any) : obj is ExprTransform {
    return obj instanceof ExprTransform;
}

export async function makeExprTransformByTransposition(term : Term, textBlock : TextBlock, speech : Speech) : Promise<ExprTransform>{
    const [equation, term_cp] = term.cloneRoot();
    await transpose(equation, term_cp, textBlock.div, speech);

    const exprTransform = new ExprTransform({
        reason   : ExprTransformReason.transposition,
        equation : equation,
        terms : [term_cp]
    });

    return exprTransform;
}

/*
    a = e , b = e ⇒ a = b
*/
export async function makeExprTransformByEquality(terms : Term[], textBlocks : TextBlock[], speech : Speech) : Promise<ExprTransform | undefined> {
    const refvars : RefVar[] = [];
    let   eq_expr : Term | undefined;
    let   roots : App[] = [];

    for(const term of terms){
        const [equation, term_cp] = term.cloneRoot();
        if(!(term_cp instanceof RefVar)){
            return undefined;
        }

        if(!equation.isEq() || equation.args.length != 2){
            return undefined;
        }

        const term_idx = equation.args.indexOf(term_cp);
        if(term_idx == -1){
            return undefined;
        }

        const expr = equation.args[1 - term_idx];
        if(eq_expr == undefined){
            eq_expr = expr;
        }
        else{
            if(!eq_expr.equal(expr)){
                return undefined;
            }
        }

        refvars.push(term_cp);
        roots.push(term.getRoot());
    }

    for(const [idx, term] of terms.entries()){
        term.colorName = "blue";
        renderKatexSub(textBlocks[idx].div, roots[idx].tex());
    }
    await sleep(1000);
    refvars.forEach(x => x.colorName = undefined);

    const text = refvars.map(x => x.name).join(" = ");
    const equation = parseMath(text) as App;

    setEqualShapes(refvars);

    const exprTransform = new ExprTransform({
        reason   : ExprTransformReason.equality,
        equation : equation,
        terms : refvars
    });

    return exprTransform;
}

export async function makeExprTransformByAddEquation(terms : Term[], textBlocks : TextBlock[], speech : Speech) : Promise<ExprTransform | undefined> {
    const divs = textBlocks.map(x => x.div);
    const equation = await addEquations(terms, divs, speech);

    const exprTransform = new ExprTransform({
        reason   : ExprTransformReason.add_equation,
        equation : equation,
        terms
    });

    return exprTransform;
}

export async function makeExprTransformBySubstitution(terms : Term[], textBlocks : TextBlock[], speech : Speech) : Promise<ExprTransform | undefined> {
    const equation = await substitute(terms[0], terms[1], textBlocks[0].div, textBlocks[1].div, speech);

    const exprTransform = new ExprTransform({
        reason   : ExprTransformReason.substitution,
        equation : equation,
        terms
    });

    return exprTransform;
}

export async function makeExprTransformByDividingEquation(root : App, mathText : string, textBlock : TextBlock, speech : Speech) : Promise<ExprTransform | undefined> {
    const term = parseMath(mathText);
    const equation = await divideEquation(root, term, textBlock.div, speech);

    const exprTransform = new ExprTransform({
        reason   : ExprTransformReason.dividing_equation,
        equation,
        terms    : [root, term]
    });

    return exprTransform;
}

export async function makeExprTransformByArgShift(term : Term, shift : number, textBlock : TextBlock, speech : Speech) : Promise<ExprTransform | undefined> {
    const equation = term.getRoot();

    const exprTransform = new ExprTransform({
        reason   : ExprTransformReason.arg_shift,
        equation : equation,
        terms    : [term]
    });

    return exprTransform;
}
