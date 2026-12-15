import type { MathEntityJSON } from "../shape_json";
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { MyError, TT, areSetsEqual, msg } from "@i18n";
import type { LengthSymbol } from "../dimension_symbol";
import { LengthSymbol__setEqualLengthKinds } from "../dimension_symbol";
import { LengthEqualityReason } from "../enums";
import { toClockwisePoints } from "../geometry_order";
import type { MathEntity } from "../json";
import { addEqualLengths, areEqualCircleArcs, findTrianglePairByLengthSymbols, getCommonPoint, getParallelogramClassifier, getParallelogramsByDiagonalLengthSymbols, isParallel } from "../relations";
import type { AbstractLine, Circle, CircleArc } from "../shape";
import { Quadrilateral } from "../shape";
import { Statement } from "../statement";
import { reasonMsg } from "./reasons";

export class LengthEquality extends Statement {
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("LengthEquality"),
            className: "LengthEquality",
            reason: this.reason,
            shapes: this.selectedShapes.map(x => x.id),
            auxiliaryShapes: this.auxiliaryShapes.map(x => x.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
        };
    }

    constructor(env: Env, obj : { reason? : number, auxiliaryShapes? : MathEntity[], shapes : MathEntity[], mathText? : string }){
        super(env, obj);

        LengthSymbol__setEqualLengthKinds(env, this.selectedShapes as LengthSymbol[]);
    }

    reading(): Reading {
        return this.textReading(TT("the two length symbols are of equal length."));
    }

    setRelations(): void {
        super.setRelations();

        const [ lengthSymbolA, lengthSymbolB ] = this.selectedShapes as LengthSymbol[];
        addEqualLengths(this.env, lengthSymbolA, lengthSymbolB);
    }

    verify() : LengthEquality | undefined {
        let lengthEquality : LengthEquality | undefined;
        switch(this.reason){
        case LengthEqualityReason.radii_equal:{
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];

                lengthEquality = makeEqualLengthByRadiiEqual(this.env, lengthSymbolA, lengthSymbolB);
            }
            break;

        case LengthEqualityReason.common_circle:{
                const circle = this.auxiliaryShapes[0] as Circle;
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByCommonCircle(this.env, lengthSymbolA, lengthSymbolB, circle);
                if(lengthEquality == undefined){
                    lengthEquality = makeEqualLengthByCommonCircle(this.env, lengthSymbolA, lengthSymbolB, circle);
                }
            }
            break;

        case LengthEqualityReason.parallel_lines_distance:{
                const parallel_lines = this.auxiliaryShapes as AbstractLine[];
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByParallelLines(this.env, lengthSymbolA, lengthSymbolB, parallel_lines);
                this.env.ilinesSelector_2.clear();
            }
            break;

        case LengthEqualityReason.congruent_triangles:{
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByCongruentTriangles(this.env, lengthSymbolA, lengthSymbolB);
            }
            break;

        case LengthEqualityReason.parallelogram_opposite_sides:{
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByParallelogramOppositeSides(this.env, lengthSymbolA, lengthSymbolB);
            }
            break;

        case LengthEqualityReason.parallelogram_diagonal_bisection:{
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByParallelogramDiagonalBisection(this.env, lengthSymbolA, lengthSymbolB);
            }
            break;

        case LengthEqualityReason.equivalence_class:{
                const [lengthSymbolA, lengthSymbolB] = this.selectedShapes as LengthSymbol[];
                lengthEquality = makeEqualLengthByEquivalenceClass(this.env, lengthSymbolA, lengthSymbolB);
            }
            break;

        case LengthEqualityReason.midpoint:

        case LengthEqualityReason.not_used:
        default:
            throw new MyError();
        }

        const reason_str = reasonMsg(this.reason);
        if(lengthEquality == undefined){
            throw new MyError(`can not make Length-Equality: ${reason_str}`)
        }
        else{

            msg(`make Length-Equality OK: ${reason_str}`)
        }

        return lengthEquality;
    }
}

console.log(`Loaded: length-equality`);

export function isLengthEquality(obj : any) : obj is LengthEquality {
    return obj instanceof LengthEquality;
}

export function makeEqualLengthByCongruentTriangles(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : LengthEquality | undefined {
    const triangleAB = findTrianglePairByLengthSymbols(lengthSymbolA, lengthSymbolB, env.relations.congruentTriangles);
    if(triangleAB != undefined){
        const [triangleA, triangleB] = triangleAB;

        // msg(`equal length:congruent triangles`);
        return new LengthEquality(env, {
            reason          : LengthEqualityReason.congruent_triangles,
            auxiliaryShapes : [ triangleA, triangleB ],
            shapes          : [ lengthSymbolA, lengthSymbolB ]
        });
    }
    else{

        msg(`can not find congruent triangles`);

        return undefined;
    }
}

export function makeEqualLengthByRadiiEqual(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : LengthEquality | undefined {
    if(lengthSymbolA.circle != undefined && lengthSymbolB.circle != undefined && areEqualCircleArcs(env, lengthSymbolA.circle, lengthSymbolB.circle)){
        // msg(`radii-equal`);
        return new LengthEquality(env, {
            reason : LengthEqualityReason.radii_equal,
            auxiliaryShapes : [ lengthSymbolA.circle, lengthSymbolB.circle ],
            shapes : [ lengthSymbolA, lengthSymbolB ]
        });
    }

    return undefined;
}

export function makeEqualLengthByCommonCircle(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol, circle : CircleArc) : LengthEquality | undefined {
    const ABC = getCommonPoint(lengthSymbolA, lengthSymbolB);
    if(ABC != undefined){
        const [A, B, C] = ABC;

        if(circle.center == A && circle.includesPoint(B) && circle.includesPoint(C)){

            // msg(`common-circle`);
            return new LengthEquality(env, {
                reason : LengthEqualityReason.common_circle,
                auxiliaryShapes : [ circle ],
                shapes : [ lengthSymbolA, lengthSymbolB ]
            });
        }
    }

    return undefined;
}

export function makeEqualLengthByParallelLines(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol, parallel_lines : AbstractLine[]) : LengthEquality | undefined {
    if(!isParallel(env, parallel_lines[0], parallel_lines[1])){
        return undefined;
    }

    if(lengthSymbolA.line != undefined && lengthSymbolB.line != undefined && isParallel(env, lengthSymbolA.line, lengthSymbolB.line)){
    }
    else{
        return undefined;
    }

    const [line1, line2] = parallel_lines;
    for(const lengthSymbol of [lengthSymbolA, lengthSymbolB] ){
        const [A, B] = [ lengthSymbol.pointA, lengthSymbol.pointB ];
        if(line1.includesPoint(A) && line2.includesPoint(B) || line1.includesPoint(B) && line2.includesPoint(A)){
            continue;
        }

        return undefined;
    }

    msg(`parallel-lines`);
    return new LengthEquality(env, {
        reason : LengthEqualityReason.parallel_lines_distance,
        auxiliaryShapes : parallel_lines,
        shapes : [ lengthSymbolA, lengthSymbolB ]
    });
}

export function makeEqualLengthByParallelogramOppositeSides(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : LengthEquality | undefined {
    let points = [ lengthSymbolA.pointA, lengthSymbolA.pointB, lengthSymbolB.pointA, lengthSymbolB.pointB];
    points = toClockwisePoints(points);

    const parallelogramClassifier =  getParallelogramClassifier(env, points);
    if(parallelogramClassifier == undefined){
        msg(`no parallelogram`);
        return undefined;
    }

    const parallelogram = new Quadrilateral(env, {
        points,
        lines : []
    });

    // msg(`parallelogram-sides`);
    return new LengthEquality(env, {
        reason : LengthEqualityReason.parallelogram_opposite_sides,
        auxiliaryShapes : [parallelogram],
        shapes : [ lengthSymbolA, lengthSymbolB ]
    });
}

export function makeEqualLengthByParallelogramDiagonalBisection(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : LengthEquality | undefined {
    const parallelograms = getParallelogramsByDiagonalLengthSymbols(env, lengthSymbolA, lengthSymbolB);
    for(const parallelogram of parallelograms){
        const diagonal_intersection = parallelogram.diagonalIntersection();
        if(diagonal_intersection != undefined){
            let lengthSymbol_points_pair = [lengthSymbolA.points(), lengthSymbolB.points()];
            if(lengthSymbol_points_pair.every(x => x.includes(diagonal_intersection))){

                let lengthSymbol_vertices = lengthSymbol_points_pair.map(x=> x[0] == diagonal_intersection ? x[1] : x[0]);

                if(areSetsEqual(lengthSymbol_vertices, [parallelogram.points[0], parallelogram.points[2]]) ||
                   areSetsEqual(lengthSymbol_vertices, [parallelogram.points[1], parallelogram.points[3]]) ){

                    // msg(`parallelogram-diagonal-bisection`);
                    return new LengthEquality(env, {
                        reason : LengthEqualityReason.parallelogram_diagonal_bisection,
                        auxiliaryShapes : [parallelogram],
                        shapes : [ lengthSymbolA, lengthSymbolB ]
                    });
                }
            }
        }
    }

    return undefined;
}

export function makeEqualLengthByEquivalenceClass(env: Env, lengthSymbolA : LengthSymbol, lengthSymbolB : LengthSymbol) : LengthEquality | undefined {
    if(lengthSymbolA.isEqual(lengthSymbolB)){
        return new LengthEquality(env, {
            reason : LengthEqualityReason.equivalence_class,
            shapes : [ lengthSymbolA, lengthSymbolB ]
        });
    }

    return undefined;
}
