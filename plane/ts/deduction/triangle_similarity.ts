import type { MathEntityJSON } from "../shape_json";
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { TT, range } from "@i18n";
import type { Angle } from "../dimension_symbol";
import { TriangleSimilarityReason } from "../enums";
import type { MathEntity } from "../json";
import { addSimilarTriangles, findAngle, isEqualAngle } from "../relations";
import type { Triangle } from "../shape";
import { Statement } from "../statement";

export class TriangleSimilarity extends Statement {
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("TriangleSimilarity"),
            className: "TriangleSimilarity",
            reason: this.reason,
            shapes: this.selectedShapes.map(x => x.id),
            auxiliaryShapes: this.auxiliaryShapes.map(x => x.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
        };
    }

    constructor(env: Env, obj : { reason? : number, shapes : MathEntity[], auxiliaryShapes? : MathEntity[] }){
        super(env, obj);
    }

    reading(): Reading {
        return this.textReading(TT("the two triangles are similar."));
    }

    setRelations(): void {
        super.setRelations();
        const triangles = this.selectedShapes as Triangle[];
        addSimilarTriangles(this.env, triangles[0], triangles[1]);
    }
}

console.log(`Loaded: triangle-similarity`);

export function makeTriangleSimilarity(env: Env, A : Triangle, B : Triangle) : TriangleSimilarity | undefined {

    const equal_angle_pairs : Angle[] = [];

    for(const idx of range(3)){

        const angle_pointsA = [ A.points[idx], A.points[(idx + 1) % 3], A.points[(idx + 2) % 3] ];
        const angle_pointsB = [ B.points[idx], B.points[(idx + 1) % 3], B.points[(idx + 2) % 3] ];

        const angleA = findAngle(env, angle_pointsA);
        if(angleA != undefined){
            const angleB = findAngle(env, angle_pointsB);
            if(angleB != undefined){

                if(isEqualAngle(env, angleA, angleB)){
                    equal_angle_pairs.push(angleA, angleB);
                }
            }
        }
    }

    if(equal_angle_pairs.length == 4){

        return new TriangleSimilarity(env, {
            reason : TriangleSimilarityReason.two_equal_angle_pairs,
            shapes : [A, B],
            auxiliaryShapes : equal_angle_pairs
        })
    }

    return undefined;
}
