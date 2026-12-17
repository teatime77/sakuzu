/**
 * @file plane/ts/deduction/parallel_detector.ts
 * @brief 直線の平行を扱う。登録済みの幾何関係と選択された対象を使う。
 */
import type { MathEntityJSON } from "../shape_json";
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { TT, assert, isSubSet, permutation } from "@i18n";
import type { Angle } from "../dimension_symbol";
import { ParallelReason } from "../enums";
import { addParallelLines, isEqualAngle } from "../relations";
import { AbstractLine } from "../shape";
import { Statement } from "../statement";

/**
 * @brief 二直線の平行を、理由と補助図形とともに表す命題。
 */
export class ParallelDetector extends Statement {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("ParallelDetector"),
            className: "ParallelDetector",
            reason: this.reason,
            shapes: this.selectedShapes.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param x 図形要素の処理対象。
                 * @return 生成または取得した文字列。
                 */
                x => x.id),
            auxiliaryShapes: this.auxiliaryShapes.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param x 図形要素の処理対象。
                 * @return 生成または取得した文字列。
                 */
                x => x.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
        };
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        return this.textReading(TT("these two lines are parallel."));
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(){
        super.setRelations();
        assert(this.selectedShapes.length == 2 && this.selectedShapes.every(
            /**
             * @brief 各要素が共通条件を満たすかを判定する。
             * @param x 図形要素の処理対象。
             * @return 各要素が共通条件を満たすかを表す真偽値。
             */
            x => x instanceof AbstractLine));
        const [ lineA, lineB ] = this.selectedShapes as AbstractLine[];
        addParallelLines(this.env, lineA, lineB);
    }
}

console.log(`Loaded: parallel-detector`);

/**
 * @brief 選択した直線が登録済みの平行四辺形に対応すれば平行の命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param lineA 一つ目の直線。
 * @param lineB 二つ目の直線。
 * @return 平行を示す導出結果。取得・生成できない場合はundefined。
 */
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

/**
 * @brief 交点が異なる等角の組から、対応する二直線が平行という命題を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param angleA 一つ目の角。
 * @param angleB 二つ目の角。
 * @return 平行を示す導出結果。取得・生成できない場合はundefined。
 */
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

/**
 * @brief 選択角の共有直線と向きから平行の命題を生成する。補角の登録自体は検査しない。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param angleA 一つ目の角。
 * @param angleB 二つ目の角。
 * @return 平行を示す導出結果。取得・生成できない場合はundefined。
 */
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
