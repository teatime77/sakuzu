import type { MathEntityJSON } from "../shape_json";
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { assert, MyError, range, TT } from "@i18n";
import { IsoscelesTriangleReason } from "../enums";
import type { MathEntity } from "../json";
import type { Point } from "../shape";
import { Triangle, Triangle__fromPoints } from "../shape";
import { TriangleQuadrilateralDetector } from "./quadrilateral";

export class TriangleDetector extends TriangleQuadrilateralDetector {
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("TriangleDetector"),
            className: "TriangleDetector",
            reason: this.reason,
            shapes: this.selectedShapes.map(x => x.id),
            auxiliaryShapes: this.auxiliaryShapes.map(x => x.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
            ...(Number.isFinite(this.shapeClass) ? {shapeClass: this.shapeClass} : {}),
        };
    }

    constructor(env: Env, obj : { reason? : number, shapes : MathEntity[], auxiliaryShapes? : MathEntity[], mathText? : string }){
        super(env, obj);
        const triangle = this.selectedShapes[0] as Triangle;
        assert(triangle instanceof Triangle);
        if(this.reason == IsoscelesTriangleReason.two_sides_are_equal){
            env.relations.isoscelesTriangle.push(triangle);
        }
    }

    reading(): Reading {
        switch(this.reason){
        case IsoscelesTriangleReason.two_sides_are_equal:
            return this.textReading(TT("The triangle is an isosceles triangle."));
        }

        throw new MyError();
    }

}

console.log(`Loaded: triangle-detector`);

export function makeIsoscelesTriangleDetector(env: Env, points : Point[], reason : IsoscelesTriangleReason ) : TriangleDetector | undefined {
    switch(reason){
    case IsoscelesTriangleReason.two_sides_are_equal:
        for(const length_symbol_set of env.relations.equalLengths){
            const length_symbols = Array.from(length_symbol_set).filter(x => points.includes(x.pointA) && points.includes(x.pointB));
            if(length_symbols.length == 3){
                const triangle = Triangle__fromPoints(env, points);

                return new TriangleDetector(env, {
                    reason : reason,
                    auxiliaryShapes : length_symbols,
                    shapes : [ triangle ]
                });
            }
            else if(length_symbols.length == 2){
                const points_list = length_symbols.map(x => [x.pointA, x.pointB]);

                const vertex_idx = range(3).find(i => points_list.every(pts => pts.includes(points[i])))!;
                assert(vertex_idx != undefined);
                const points2 = [points[vertex_idx], points[(vertex_idx + 1) % 3], points[(vertex_idx + 2) % 3]]
                const triangle = Triangle__fromPoints(env, points2);

                return new TriangleDetector(env, {
                    reason : reason,
                    auxiliaryShapes : length_symbols,
                    shapes : [ triangle ]
                });
            }
        }
        break;

    default:
        throw new MyError();
    }


    return undefined;
}
