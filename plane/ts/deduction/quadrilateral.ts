/**
 * 平行四辺形・ひし形を扱う。登録済みの幾何関係と選択された対象を使う。
 */
import type { MathEntityJSON } from "../shape_json";
import type { Env } from "../env";
import type { Reading } from "@i18n";
import { assert, msg, MyError, range, TT } from "@i18n";
import type { Angle } from "../dimension_symbol";
import { LengthSymbol } from "../dimension_symbol";
import { ParallelogramReason, RhombusReason, ShapeMode, TriangleQuadrilateralClass } from "../enums";
import type { MathEntity } from "../json";
import { findEqualAnglesBy3pointsPair, findEqualLengthsByPointsPair, getCommonLineOfPoints, getCommonPointOfLines, getParallelLinesByPointsPair, isEqualLength } from "../relations";
import type { Point, Shape } from "../shape";
import { AbstractLine, Quadrilateral } from "../shape";
import { Statement } from "../statement";
/**
 * 三角形・四角形の種類を判定した命題の基底。
 */
export abstract class TriangleQuadrilateralDetector extends Statement {
    /**
     * 判定した図形の種類。
     */
    shapeClass! : TriangleQuadrilateralClass;
}

/**
 * 選択した四角形の種類を表す判定の基底。
 */
abstract class QuadrilateralClassifier extends TriangleQuadrilateralDetector {
    /**
     * 判定対象として選択された四角形を返す。
     */
    quadrilateral() : Quadrilateral {
        assert(this.selectedShapes.length == 1 && this.selectedShapes[0] instanceof Quadrilateral);
        return this.selectedShapes[0] as Quadrilateral;
    }

    /**
     * 登録済みの関係で平行四辺形に該当するかを判定する。
     */
    isParallelogram() : boolean {
        return this.shapeClass == TriangleQuadrilateralClass.parallelogram || this.shapeClass == TriangleQuadrilateralClass.rhombus;
    }

    /**
     * この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();

        this.env.relations.parallelogramClassifiers.add(this);
    }

    /**
     * この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        assert(this.selectedShapes.length == 1 && this.selectedShapes[0] instanceof Quadrilateral);
        const quadrilateral = this.selectedShapes[0] as Quadrilateral;

        const shapes = this.auxiliaryShapes.filter(x => x.mode != ShapeMode.none) as Shape[];
        for(const shape of shapes){
            let p1 : Point;
            let p2 : Point;

            if(shape instanceof LengthSymbol){

                [p1, p2] = [ shape.pointA, shape.pointB ];
            }
            else if(shape instanceof AbstractLine){
                const line = shape;

                const idx = quadrilateral.lines.indexOf(line);
                if(idx == -1){
                    msg(`Quadrilateral-Classifier error:${this.id} shape:${shape.id}:${shape.constructor.name}`);
                    continue;
                }
                assert(idx != -1);
                [p1, p2] = [quadrilateral.points[idx], quadrilateral.points[(idx + 1) % quadrilateral.points.length]];
            }
            else{
                shape.draw();
                continue;
            }

            const color = shape.modeColor();
            const line_width = shape.modeLineWidth();
            this.env.view!.drawLineRaw(p1.position, p2.position, color, line_width);
        }
    }
}

/**
 * 四角形が平行四辺形であることを表す命題。
 */
export class ParallelogramClassifier extends QuadrilateralClassifier {
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("ParallelogramClassifier"),
            className: "ParallelogramClassifier",
            reason: this.reason,
            shapes: this.selectedShapes.map(x => x.id),
            auxiliaryShapes: this.auxiliaryShapes.map(x => x.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
            ...(Number.isFinite(this.shapeClass) ? {shapeClass: this.shapeClass} : {}),
        };
    }

    /**
     * 読み上げに用いる構造を返す。
     */
    reading(): Reading {
        return this.textReading(TT("this is a parallelogram."));
    }
}

/**
 * 四角形がひし形であることを表す命題。
 */
export class RhombusClassifier extends ParallelogramClassifier {
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("RhombusClassifier"),
            className: "RhombusClassifier",
            reason: this.reason,
            shapes: this.selectedShapes.map(x => x.id),
            auxiliaryShapes: this.auxiliaryShapes.map(x => x.id),
            ...(this.mathText ? {mathText: this.mathText} : {}),
            ...(Number.isFinite(this.shapeClass) ? {shapeClass: this.shapeClass} : {}),
        };
    }

    /**
     * 読み上げに用いる構造を返す。
     */
    reading(): Reading {
        return this.textReading(TT("this is a rhombus."));
    }
}

console.log(`Loaded: quadrilateral`);

/**
 * 指定理由に必要な等長・平行・等角の登録を調べ、四角形の判定を生成する。
 */
export function makeQuadrilateralClassifier(env: Env, points : Point[], reason : ParallelogramReason | RhombusReason ) : ParallelogramClassifier | RhombusClassifier | undefined{
    let equalSideLengthSymbolsA : LengthSymbol[] | undefined;
    let equalSideLengthSymbolsB : LengthSymbol[] | undefined;

    let parallelLinesA : AbstractLine[] | undefined;
    let parallelLinesB : AbstractLine[] | undefined;

    let equalAnglesA : Angle[] | undefined;
    let equalAnglesB : Angle[] | undefined;

    let diagonalBisectionLengthSymbolsA : LengthSymbol[] | undefined;
    let diagonalBisectionLengthSymbolsB : LengthSymbol[] | undefined;

    equalSideLengthSymbolsA = findEqualLengthsByPointsPair(env, [points[0], points[1]], [points[2], points[3]]);
    equalSideLengthSymbolsB = findEqualLengthsByPointsPair(env, [points[1], points[2]], [points[3], points[0]]);

    parallelLinesA = getParallelLinesByPointsPair(env, [points[0], points[1]], [points[2], points[3]]);
    parallelLinesB = getParallelLinesByPointsPair(env, [points[1], points[2]], [points[3], points[0]]);

    equalAnglesA = findEqualAnglesBy3pointsPair(env, [points[0], points[1], points[2]], [points[2], points[3], points[0]]);
    equalAnglesB = findEqualAnglesBy3pointsPair(env, [points[1], points[2], points[3]], [points[3], points[0], points[1]]);

    diagonalBisectionLengthSymbolsA = undefined;
    diagonalBisectionLengthSymbolsB = undefined;

    const diagonalA = getCommonLineOfPoints(env, points[0], points[2]);
    const diagonalB = getCommonLineOfPoints(env, points[1], points[3]);
    if(diagonalA != undefined && diagonalB != undefined){
        const intersection = getCommonPointOfLines(env, diagonalA, diagonalB);
        if(intersection != undefined){
            diagonalBisectionLengthSymbolsA = findEqualLengthsByPointsPair(env, [points[0], intersection], [points[2], intersection]);
            diagonalBisectionLengthSymbolsB = findEqualLengthsByPointsPair(env, [points[1], intersection], [points[3], intersection]);
        }
    }

    const lines = range(4).map(i => getCommonLineOfPoints(env, points[i], points[(i + 1) % 4])) as AbstractLine[];
    if(lines.some(x => x == undefined)){
        throw new MyError();
    }

    const quadrilateral = new Quadrilateral(env, {points, lines});

    switch(reason){
    case ParallelogramReason.each_opposite_sides_are_equal:
        if(equalSideLengthSymbolsA != undefined && equalSideLengthSymbolsB != undefined){
            return new ParallelogramClassifier(env, {
                reason : reason,
                auxiliaryShapes : equalSideLengthSymbolsA.concat(equalSideLengthSymbolsB),
                shapes : [ quadrilateral ]
            });
        }
        break;

    case ParallelogramReason.each_opposite_sides_are_parallel:
        if(parallelLinesA != undefined && parallelLinesB != undefined){
            return new ParallelogramClassifier(env, {
                reason : reason,
                auxiliaryShapes : parallelLinesA.concat(parallelLinesB),
                shapes : [ quadrilateral ]
            });
        }
        break;

    case ParallelogramReason.each_opposite_angles_are_equal:
        if(equalAnglesA != undefined && equalAnglesB != undefined){

            return new ParallelogramClassifier(env, {
                reason : reason,
                auxiliaryShapes : equalAnglesA.concat(equalAnglesB),
                shapes : [ quadrilateral ]
            });
        }

    case ParallelogramReason.one_opposite_sides_are_parallel_and_equal:{
            let auxiliaryShapes : MathEntity[];

            if(parallelLinesA != undefined && equalSideLengthSymbolsA != undefined){
                assert(range(2).every(i => parallelLinesA[i] == equalSideLengthSymbolsA[i].line));

                auxiliaryShapes = equalSideLengthSymbolsA;
            }
            else if(parallelLinesB != undefined && equalSideLengthSymbolsB != undefined){
                assert(range(2).every(i => parallelLinesB[i] == equalSideLengthSymbolsB[i].line));

                auxiliaryShapes = equalSideLengthSymbolsB;
            }
            else{
                break;
            }
            return new ParallelogramClassifier(env, {
                reason,
                auxiliaryShapes,
                shapes : [ quadrilateral ]
            });
        }

    case ParallelogramReason.each_diagonal_bisections:
        if(diagonalBisectionLengthSymbolsA != undefined && diagonalBisectionLengthSymbolsB != undefined){
            return new ParallelogramClassifier(env, {
                reason,
                auxiliaryShapes : diagonalBisectionLengthSymbolsA.concat(diagonalBisectionLengthSymbolsB),
                shapes : [ quadrilateral ]
            });
        }
        break;

    case RhombusReason.all_sides_are_equal:
        if(equalSideLengthSymbolsA != undefined && equalSideLengthSymbolsB != undefined){
            if(isEqualLength(env, equalSideLengthSymbolsA[0], equalSideLengthSymbolsB[0])){
                return new RhombusClassifier(env, {
                    reason : reason,
                    auxiliaryShapes : equalSideLengthSymbolsA.concat(equalSideLengthSymbolsB),
                    shapes : [ quadrilateral ]
                });
            }
        }
        break;

    }

    return undefined;
}
