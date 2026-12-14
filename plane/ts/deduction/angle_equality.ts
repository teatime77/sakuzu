import type { Reading } from "@i18n";
import { MyError, TT, areSetsEqual, assert, msg, permutation, unique } from "@i18n";
import type { Angle } from "../dimension_symbol";
import { Angle__setEqualAngleMarks } from "../dimension_symbol";
import { AngleEqualityReason } from "../enums";
import type { AngleBisector } from "../geometry";
import { toClockwisePoints } from "../geometry_order";
import type { MathEntity } from "../json";
import { addEqualAngles, congruentTriangles, findTrianglePairByAngles, getAngleUnitVectors, getCommonPointOfLines, isParallel, isoscelesTriangle, similarTriangles } from "../relations";
import type { Point, Quadrilateral } from "../shape";
import { Statement } from "../statement";
import { reasonMsg } from "./reasons";

export class AngleEquality extends Statement {
    constructor(obj : { reason? : number, auxiliaryShapes? : MathEntity[], shapes : MathEntity[], mathText? : string }){
        super(obj);

        const angles = this.selectedShapes as Angle[];
        Angle__setEqualAngleMarks(angles);
    }

    reading(): Reading {
        return this.textReading(TT("the two angles are equal."));
    }

    setRelations(): void {
        super.setRelations();

        const [angleA, angleB] = this.selectedShapes as Angle[];
        addEqualAngles(angleA, angleB);
    }

    verify() : AngleEquality | undefined {
        let angleEquality : AngleEquality | undefined;

        const [angleA, angleB] = this.selectedShapes as Angle[];

        const reason_str = reasonMsg(this.reason);
        switch(this.reason){
        case AngleEqualityReason.vertical_angles:
            angleEquality = makeAngleEqualityByVertical_angles(angleA, angleB);
            break;

        case AngleEqualityReason.parallel_line_angles:{
                angleEquality = makeAngleEqualityByParallelLines(angleA, angleB);
            }
            break;

        case AngleEqualityReason.angle_bisector:{

                const angle_bisector = this.auxiliaryShapes[2] as AngleBisector;
                angleEquality = makeAngleEqualityByAngleBisector(angleA, angleB, angle_bisector);
            }
            break;

        case AngleEqualityReason.congruent_triangles:
            angleEquality = makeAngleEqualityByCongruentTriangles(angleA, angleB);
            break;

        case AngleEqualityReason.parallelogram_opposite_angles:{
                const parallelogram = this.auxiliaryShapes[0] as Quadrilateral;
                angleEquality = makeAngleEqualityByParallelogramOppositeAngles(angleA, angleB, parallelogram);
            }
            break;

        case AngleEqualityReason.similar_triangles:
            angleEquality = makeAngleEqualityBySimilarTriangles(angleA, angleB);
            break;

        default:
            throw new MyError(`unknown Angle-Equality reason: ${this.reason} ${reason_str}`);
        }

        if(angleEquality == undefined){
            throw new MyError(`can not make Angle-Equality: ${reason_str}`)
        }
        else{

            msg(`make Angle-Equality OK: ${reason_str}`)
        }

        return angleEquality;
    }
}

console.log(`Loaded: angle-equality`);

export function makeAngleEqualityByCongruentTriangles(angleA : Angle, angleB : Angle) : AngleEquality | undefined {
    const triangleAB = findTrianglePairByAngles(angleA, angleB, congruentTriangles);
    if(triangleAB != undefined){
        const [triangleA, triangleB] = triangleAB;

        // msg(`equal angle:congruent triangles`);
        return new AngleEquality({
            reason : AngleEqualityReason.congruent_triangles,
            auxiliaryShapes : [
                triangleA, triangleB
            ],
            shapes : [
                angleA, angleB
            ]
        });
    }
    else{

        msg(`can not find congruent triangles`);

        return undefined;
    }
}

export function makeAngleEqualityBySimilarTriangles(angleA : Angle, angleB : Angle) : AngleEquality | undefined {
    const triangleAB = findTrianglePairByAngles(angleA, angleB, similarTriangles);
    if(triangleAB != undefined){
        const [triangleA, triangleB] = triangleAB;
        return new AngleEquality({
            reason : AngleEqualityReason.similar_triangles,
            auxiliaryShapes : [ triangleA, triangleB ],
            shapes : [ angleA, angleB ]
        });
    }
    else{

        msg(`can not find similar triangles`);

        return undefined;
    }
}

export function makeAngleEqualityByIsoscelesTriangleBaseAngles(angleA : Angle, angleB : Angle) : AngleEquality | undefined {
    for(const [angle1, angle2] of permutation([angleA, angleB])){
        if(angle1.lineA == angle2.lineB && angle1.directionA == - angle2.directionB){
            const triangle = isoscelesTriangle.find(x => x.points[1] == angle1.intersection && x.points[2] == angle2.intersection);
            if(triangle == undefined){
                return undefined;
            }

            const vertex = getCommonPointOfLines(angle1.lineB, angle2.lineA);
            if(vertex != triangle.points[0]){
                return undefined;
            }

            return new AngleEquality({
                reason : AngleEqualityReason.isosceles_triangle_base_angles,
                auxiliaryShapes : [ triangle ],
                shapes : [ angleA, angleB ]
            });
        }
    }

    return undefined;
}

export function makeAngleEqualityByVertical_angles(angleA : Angle, angleB : Angle) : AngleEquality | undefined {
    if(angleA.intersection == angleB.intersection){
        // msg("intersectionA == intersectionB");
        if(angleA.lineA == angleB.lineA && angleA.lineB == angleB.lineB){
            // msg("lineAA == lineBB & lineAB == lineBB");

            const [ e_AA, e_AB, e_BA, e_BB ] = getAngleUnitVectors(angleA, angleB);
            if(Math.sign(e_AA.dot(e_BA)) == -1 && Math.sign(e_AB.dot(e_BB)) == -1){
                // msg(`equal angle:vertical angle`);
                return new AngleEquality({
                    reason : AngleEqualityReason.vertical_angles,
                    auxiliaryShapes : [
                        angleA.lineA, angleA.lineB
                    ],
                    shapes : [
                        angleA, angleB
                    ]
                });
            }
            else{
                msg(`AA.BA = ${(e_AA.dot(e_BA)).toFixed(1)} : AB.BB = ${(e_AB.dot(e_BB)).toFixed(1)}`)
            }
        }
        return undefined;
    }

    return undefined;
}

export function makeAngleEqualityByParallelLines(angleA : Angle, angleB : Angle) : AngleEquality | undefined {

    let angle_lines = unique([ angleA.lineA, angleA.lineB, angleB.lineA, angleB.lineB  ]);
    if(angle_lines.length != 3){
        msg("no cross line.");
        return undefined;
    }

    const cross_line = angle_lines.find(x => [ angleA.lineA, angleA.lineB ].includes(x) && [angleB.lineA, angleB.lineB].includes(x));
    assert(cross_line != undefined);

    const parallel_lines = angle_lines.filter(x => x != cross_line);
    assert(parallel_lines.length == 2);

    if(! isParallel(parallel_lines[0], parallel_lines[1])){
        msg("not parallel");
        return undefined;
    }

    let cross_sign : number;
    let parallel_sign : number;

    const [ e_AA, e_AB, e_BA, e_BB ] = getAngleUnitVectors(angleA, angleB);

    if(angleA.lineA == angleB.lineA && angleA.lineA == cross_line && areSetsEqual(parallel_lines, [angleA.lineB, angleB.lineB])){
        // msg("lineA == lineA");

        cross_sign    = Math.sign(e_AA.dot(e_BA));
        parallel_sign = Math.sign(e_AB.dot(e_BB));
    }
    else if(angleA.lineB == angleB.lineB && angleA.lineB == cross_line && areSetsEqual(parallel_lines, [angleA.lineA, angleB.lineA])){
        // msg("lineB == lineB");

        cross_sign    = Math.sign(e_AB.dot(e_BB));
        parallel_sign = Math.sign(e_AA.dot(e_BA));
    }
    else{
        msg("illegal angle");
        return undefined;
    }

    if(cross_sign * parallel_sign == 1){
        // msg(`equal angle:parallel lines`);
        return new AngleEquality({
            reason : AngleEqualityReason.parallel_line_angles,
            auxiliaryShapes : parallel_lines.concat(cross_line),
            shapes : [
                angleA, angleB
            ]
        });
    }
    else{
        msg("make-Equal-Angle:cross_sign * parallel_sign != 1");
        return undefined;
    }
}

export function makeAngleEqualityByAngleBisector(angleA : Angle, angleB : Angle, angle_bisector : AngleBisector) : AngleEquality {
    const [ lineA, lineB ] = [ angleA.lineA, angleB.lineB ];

    return new AngleEquality({
        reason          : AngleEqualityReason.angle_bisector,
        auxiliaryShapes : [ lineA, lineB, angle_bisector ],
        shapes          : [ angleA, angleB ]
    });
}

export function makeAngleEqualityByParallelogramOppositeAngles(angleA : Angle, angleB : Angle, parallelogram : Quadrilateral) : AngleEquality | undefined {
    if(! parallelogram.isParallelogram()){
        return undefined;
    }

    const intersections = [angleA.intersection, angleB.intersection];
    const [pt0, pt1, pt2, pt3] = parallelogram.points;

    if( areSetsEqual([pt0, pt2], intersections) || areSetsEqual([pt1, pt3], intersections ) ){

        const points = toClockwisePoints(parallelogram.points);
        let triad_pair : Point[][];
        if(intersections.includes(points[0])){
            triad_pair = [[points[3], points[0], points[1]], [points[1], points[2], points[3]]]
        }
        else{
            triad_pair = [[points[0], points[1], points[2]], [points[2], points[3], points[0]]]
        }

        const angles = [angleA, angleB];
        if(triad_pair[0][1] == angleB.intersection){
            triad_pair.reverse();
        }
        for(const [idx, triad] of triad_pair.entries()){
            const angle = angles[idx];
            assert(triad[1] == angle.intersection);
            if(angle.lineA.includesPoint(triad[2]) && angle.lineB.includesPoint(triad[0])){
                // msg(`equal angle:parallelogram`);
                return new AngleEquality({
                    reason : AngleEqualityReason.parallelogram_opposite_angles,
                    auxiliaryShapes : [parallelogram],
                    shapes : [
                        angleA, angleB
                    ]
                });
            }
        }
    }

    return undefined;
}
