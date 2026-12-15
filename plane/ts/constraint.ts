import type { MathEntityJSON } from "./shape_json";
import type { Env } from "./env";
import type { Vec2 } from "@i18n";
import { MyError, Reading, TT, assert } from "@i18n";
import type { App } from "@parser";
import { parseMath } from "@parser";
import type { LengthSymbol } from "./dimension_symbol";
import { Angle, Angle__setEqualAngleMarks, LengthSymbol__setEqualLengthKinds } from "./dimension_symbol";
import { makeEquationTextBlock } from "./equation_text";
import type { MathEntity, TextBlock } from "./json";
import { addEqualAngles, addEqualLengths, addParallelLines, addPerpendicularPairs } from "./relations";
import type { AbstractLine, LineByPoints, Point, Shape } from "./shape";
import { lastShape } from "./shape_order";
import { Statement } from "./statement";

export abstract class Constraint extends Statement {
    textBlock : TextBlock | undefined;

    constructor(env: Env, obj : {shapes : MathEntity[]}){
        super(env, obj);
    }

    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        if(this.textBlock != undefined){
            shapes.push(this.textBlock);
        }
    }

    applyConstraint(shape : Shape){
    }

    draw(): void {
    }
}

export class LengthEqualityConstraint extends Constraint {
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("LengthEqualityConstraint"),
            className: "LengthEqualityConstraint",
            lengthSymbolA: this.lengthSymbolA.id,
            lengthSymbolB: this.lengthSymbolB.id,
        };
    }

    point : Point;
    lengthSymbolA : LengthSymbol;
    lengthSymbolB : LengthSymbol;

    constructor(env: Env, obj : { lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol }){
        const data = obj as any;
        data.shapes = [ obj.lengthSymbolA, obj.lengthSymbolB ];
        super(env, data);
        let points = [ obj.lengthSymbolA, obj.lengthSymbolB ].map(x => [x.pointA, x.pointB]).flat();
        this.point = lastShape(points);
        this.point.addConstraint(this);

        this.lengthSymbolA = obj.lengthSymbolA;
        this.lengthSymbolB = obj.lengthSymbolB;

        this.calc();

        LengthSymbol__setEqualLengthKinds(env, this.selectedShapes as LengthSymbol[]);
    }


    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.lengthSymbolA ]);
    }

    calc(): void {
        this.point.calc();
    }

    applyConstraint(shape : Shape){
        if(shape != this.point){
            throw new MyError();
        }

        const length = this.lengthSymbolA.length();
        const anchor = this.getAnchor();
        if(anchor == undefined){
            // msg(`no anchor for length-Symbol-B:${this.lengthSymbolB.id}`)
            return;
        }

        const dir = this.point.position.sub(anchor.position).unit();
        const adjusted_position = anchor.position.add(dir.mul(length));
        this.point.setPosition(adjusted_position);
    }

    getAnchor() : Point | undefined {
        if(this.lengthSymbolB.pointA == this.point){
            return this.lengthSymbolB.pointB;
        }
        else if(this.lengthSymbolB.pointB == this.point){
            return this.lengthSymbolB.pointA;
        }
        else{
            return undefined;
        }
    }

    reading(): Reading {
        return this.textReading(TT("Make the two line segments equal in length."));
    }

    setRelations(): void {
        super.setRelations();
        addEqualLengths(this.env, this.lengthSymbolA, this.lengthSymbolB);
    }
}

export class AngleEqualityConstraint extends Constraint {
    override toJson(): MathEntityJSON {
        if (this.equation && (this.equation.args.length !== 2 || this.equation.args.some((x, i) => x.str() !== (this.selectedShapes[i] as Angle).name))) {
            throw new MyError(`生成後に角の名前を変更した等角拘束はJSON保存未対応です (id=${this.id})`);
        }
        return {
            ...this.jsonProperties("AngleEqualityConstraint"),
            className: "AngleEqualityConstraint",
            shapes: this.selectedShapes.map(x => x.id),
            ...(this.textBlock ? {textBlock: this.textBlock.id} : {}),
        };
    }

    equation : App | undefined;

    constructor(env: Env, obj : {shapes : MathEntity[]}){
        super(env, obj);

        const angles = this.selectedShapes as Angle[];
        if(angles.every(x => x.name != "")){
            assert(angles.length == 2);
            const text = `${angles[0].name} == ${angles[1].name}`;
            this.equation = parseMath(text) as App;

            this.textBlock = makeEquationTextBlock(env, this, this.equation);
        }
        else{

            Angle__setEqualAngleMarks(env, angles);
        }
    }

    setRelations(): void {
        super.setRelations();
        assert(this.selectedShapes.length == 2 && this.selectedShapes.every(x => x instanceof Angle));
        const [angleA, angleB] = this.selectedShapes as Angle[];

        addEqualAngles(this.env, angleA, angleB);
    }

    reading() : Reading {
        // msg(`empty reading:${this.constructor.name}`);
        return new Reading(this, "", []);
    }
}

abstract class LineConstraint extends Constraint {
    lineA : AbstractLine;
    lineB : LineByPoints;

    constructor(env: Env, obj : { lineA : AbstractLine, lineB : LineByPoints }){
        const data = obj as any;
        data.shapes = [ obj.lineA, obj.lineB ];
        super(env, data);
        assert(obj.lineA.order < obj.lineB.order);
        this.lineA = obj.lineA;
        this.lineB = obj.lineB;
    }
}

export abstract class ParallelPerpendicularConstraint extends LineConstraint {
    constructor(env: Env, obj : { lineA : AbstractLine, lineB : LineByPoints }){
        super(env, obj);

        this.lineB.pointB.addConstraint(this);
        this.calc();
    }


    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.lineA, this.lineB.pointA ]);
    }

    calc(): void {
        this.lineB.pointB.calc();
    }

    applyConstraint(shape : Shape){
        assert(shape == this.lineB.pointB);
        const AB = this.lineB.pointB.sub(this.lineB.pointA);
        let newAB : Vec2;
        if(this instanceof ParallelConstraint){
            newAB = this.lineA.e.project(AB);
        }
        else{
            newAB = this.lineA.e.rot90().project(AB);
        }

        const positionB = this.lineB.pointA.position.add( newAB );
        this.lineB.pointB.setPosition(positionB);
    }
}

export class ParallelConstraint extends ParallelPerpendicularConstraint {
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("ParallelConstraint"),
            className: "ParallelConstraint",
            lineA: this.lineA.id,
            lineB: this.lineB.id,
        };
    }

    setRelations(){
        super.setRelations();
        addParallelLines(this.env, this.lineA, this.lineB);
    }
}

export class PerpendicularConstraint extends ParallelPerpendicularConstraint {
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("PerpendicularConstraint"),
            className: "PerpendicularConstraint",
            lineA: this.lineA.id,
            lineB: this.lineB.id,
        };
    }

    setRelations(){
        super.setRelations();
        addPerpendicularPairs(this.env, this.lineA, this.lineB);
    }
}

console.log(`Loaded: constraint`);

export function isAngleEqualityConstraint(obj : any) : obj is AngleEqualityConstraint {
    return obj instanceof AngleEqualityConstraint;
}
