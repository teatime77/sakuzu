import type { Env } from "../env";
import type { Reading } from "@i18n";
import { MyError, TT, msg } from "@i18n";
import type { Angle } from "../dimension_symbol";
import { Angle__setEqualAngleMarks } from "../dimension_symbol";
import { AngleEqualityReason } from "../enums";
import type { MathEntity } from "../json";
import { addEqualAngles, findTrianglePairByAngles } from "../relations";
import { Statement } from "../statement";
import { reasonMsg } from "./reasons";

export class AngleEquality extends Statement {
    constructor(env: Env, obj : { reason? : number, auxiliaryShapes? : MathEntity[], shapes : MathEntity[], mathText? : string }){
        super(env, obj);

        const angles = this.selectedShapes as Angle[];
        Angle__setEqualAngleMarks(env, angles);
    }

    reading(): Reading {
        return this.textReading(TT("the two angles are equal."));
    }

    setRelations(): void {
        super.setRelations();

        const [angleA, angleB] = this.selectedShapes as Angle[];
        addEqualAngles(this.env, angleA, angleB);
    }

    verify() : AngleEquality | undefined {
        let angleEquality : AngleEquality | undefined;

        const [angleA, angleB] = this.selectedShapes as Angle[];

        const reason_str = reasonMsg(this.reason);
        switch(this.reason){
        case AngleEqualityReason.congruent_triangles:
            angleEquality = makeAngleEqualityByCongruentTriangles(this.env, angleA, angleB);
            break;

        case AngleEqualityReason.similar_triangles:
            angleEquality = makeAngleEqualityBySimilarTriangles(this.env, angleA, angleB);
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

export function makeAngleEqualityByCongruentTriangles(env: Env, angleA : Angle, angleB : Angle) : AngleEquality | undefined {
    const triangleAB = findTrianglePairByAngles(angleA, angleB, env.relations.congruentTriangles);
    if(triangleAB != undefined){
        const [triangleA, triangleB] = triangleAB;

        // msg(`equal angle:congruent triangles`);
        return new AngleEquality(env, {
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

export function makeAngleEqualityBySimilarTriangles(env: Env, angleA : Angle, angleB : Angle) : AngleEquality | undefined {
    const triangleAB = findTrianglePairByAngles(angleA, angleB, env.relations.similarTriangles);
    if(triangleAB != undefined){
        const [triangleA, triangleB] = triangleAB;
        return new AngleEquality(env, {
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
