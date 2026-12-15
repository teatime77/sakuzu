import type { MathEntityJSON } from "../shape_json";
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { TT, assert, isSubSet, permutation } from "@i18n";
import type { Angle } from "../dimension_symbol";
import { ParallelReason } from "../enums";
import { addParallelLines, isEqualAngle } from "../relations";
import { AbstractLine } from "../shape";
import { Statement } from "../statement";

export class ParallelDetector extends Statement {
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("ParallelDetector"),
            className: "ParallelDetector",
            reason: this.reason,
            shapes: this.selectedShapes.map(x => x.id),
            auxiliaryShapes: this.auxiliaryShapes.map(x => x.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
        };
    }

    reading(): Reading {
        return this.textReading(TT("these two lines are parallel."));
    }

    setRelations(){
        super.setRelations();
        assert(this.selectedShapes.length == 2 && this.selectedShapes.every(x => x instanceof AbstractLine));
        const [ lineA, lineB ] = this.selectedShapes as AbstractLine[];
        addParallelLines(this.env, lineA, lineB);
    }
}

console.log(`Loaded: parallel-detector`);

export function makeParallelDetectorByParallelogram(env: Env, lineA : AbstractLine, lineB : AbstractLine) : ParallelDetector | undefined {
    const lines = [lineA, lineB];

    for(const classifier of env.relations.parallelogramClassifiers){
        const parallelogram = classifier.quadrilateral();
        if(isSubSet(lines, parallelogram.lines)){

            // msg(`Parallel-Detector-By-Parallelogram`);
            return new ParallelDetector(env, {
                reason : ParallelReason.parallelogram,
                auxiliaryShapes : [parallelogram],
                shapes : [lineA, lineB]
            });
        }
    }

    return undefined;
}

export function makeParallelDetectorByCorrespondingAlternateAnglesEqual(env: Env, angleA : Angle, angleB : Angle) : ParallelDetector | undefined {
    if(angleA.intersection != angleB.intersection && isEqualAngle(env, angleA, angleB)){
        let lineA : AbstractLine;
        let lineB : AbstractLine;

        if(angleA.lineA == angleB.lineA){
            lineA = angleA.lineB;
            lineB = angleB.lineB;
        }
        else if(angleA.lineB == angleB.lineB){
            lineA = angleA.lineA;
            lineB = angleB.lineA;
        }
        else{
            return undefined;
        }

        // msg(`Parallel-Detector-By-Corresponding-Alternate-Angles-Equal`);
        return new ParallelDetector(env, {
            reason : ParallelReason.corresponding_angles_or_alternate_angles_are_equal,
            auxiliaryShapes : [angleA, angleB],
            shapes : [lineA, lineB]
        });
    }

    return undefined;
}

export function makeParallelDetectorBySupplementaryAngles(env: Env, angleA : Angle, angleB : Angle) : ParallelDetector | undefined {
    for(const [angle1, angle2] of permutation([angleA, angleB])){
        if(angle1.lineB == angle2.lineA && angle1.directionB == - angle2.directionA){
            const lines = [angle1.lineA, angle2.lineB];

            // msg(`Parallel-Detector-By-Supplementary-Angles`);
            return new ParallelDetector(env, {
                reason : ParallelReason.supplementary_angles,
                auxiliaryShapes : [angle1, angle2],
                shapes : lines
            });
        }
    }

    return undefined;
}
