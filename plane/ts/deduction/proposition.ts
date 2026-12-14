import { assert } from "@i18n";
import type { App } from "@parser";
import { parseMath } from "@parser";
import type { Angle, LengthSymbol } from "../dimension_symbol";
import type { PropositionReason } from "../enums";
import type { EquationTextBlock } from "../equation_text";
import type { MathEntity } from "../json";
import { TextBlock } from "../json";
import { propositions } from "../relations";
import { Statement } from "../statement";

export abstract class Proposition extends Statement {
    constructor(obj : { reason? : number, auxiliaryShapes? : MathEntity[], shapes : MathEntity[] }){
        super(obj);

        propositions.push(this);
    }
}

export class ShapeProposition extends Statement {
    constructor(obj : { reason? : number, auxiliaryShapes? : MathEntity[], shapes : MathEntity[] }){
        super(obj);
    }
}

export class EquationProposition extends Statement implements EquationTextBlock {
    equation  : App;
    textBlock : TextBlock;

    constructor(obj : { reason? : number, auxiliaryShapes? : MathEntity[], shapes : MathEntity[], equation : App }){
        super(obj);

        this.equation = obj.equation;

        assert(this.selectedShapes.length == 1 && this.selectedShapes[0] instanceof TextBlock);
        this.textBlock = this.selectedShapes[0] as TextBlock;
    }
}

console.log(`Loaded: proposition`);

export function isShapeProposition(obj : any) : obj is ShapeProposition {
    return obj instanceof ShapeProposition;
}

export function makeShapeProposition(reason : PropositionReason, shapes: (Angle | LengthSymbol)[]) : ShapeProposition {
    return new ShapeProposition({
        reason,
        auxiliaryShapes : [],
        shapes,
    });
}

export function makeEquationProposition(reason : PropositionReason, mathText : string) : EquationProposition | undefined {
    const equation = parseMath(mathText) as App;
    assert(equation.isRootEq());

    return new EquationProposition({
        reason,
        auxiliaryShapes : [],
        shapes : [],
        equation
    });
}
