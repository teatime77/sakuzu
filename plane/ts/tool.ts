import type { Env } from "./env";
/** 作図ツール、選択・解除・リセットと、使用するクラスの一覧。 */
import { simplify } from "@algebra";
import { last, msg, MyError, permutation, TT, Vec2 } from "@i18n";
import { fgColor, Grid } from "@layout";
import type { App } from "@parser";
import { RefVar } from "@parser";
import { lastItem } from "./collections";
import type { Constraint, ParallelPerpendicularConstraint } from "./constraint";
import { AngleEqualityConstraint, LengthEqualityConstraint, ParallelConstraint, PerpendicularConstraint } from "./constraint";
import { AngleEquality, makeAngleEqualityByCongruentTriangles, makeAngleEqualityBySimilarTriangles } from "./deduction/angle_equality";
import { isLengthEquality, LengthEquality, makeEqualLengthByCommonCircle, makeEqualLengthByCongruentTriangles, makeEqualLengthByEquivalenceClass, makeEqualLengthByRadiiEqual } from "./deduction/length_equality";
import { makeShapeEquation, ShapeEquation } from "./deduction/shape_equation";
import { isTriangleCongruence, makeTriangleCongruence, TriangleCongruence } from "./deduction/triangle_congruence";
import { makeTriangleSimilarity, TriangleSimilarity } from "./deduction/triangle_similarity";
import { Angle, DimensionLine, isAngle, isLengthSymbol, LengthSymbol } from "./dimension_symbol";
import { defaultLineWidth, dependColor, NotationState } from "./display_settings";
import { showPrompt } from "./dom";
import { AngleEqualityReason, LengthEqualityReason, LineKind, ShapeEquationReason, ShapeMode } from "./enums";
import type { EquationTextBlock } from "./equation_text";
import { ArcArcIntersection, LineArcIntersection, LineLineIntersection, Motion, PerpendicularLine } from "./geometry";
import { calcFootFrom2Pos, calcLineLineIntersection, MinMaxXY } from "./geometry_math";
import type { MathEntity } from "./json";
import { TextBlock } from "./json";
import { isClickShape, isToolSelection, ToolSelection } from "./operation";
import { propertyServices } from "./property_context";
import { addShapeSetRelations, addSupplementaryAngles, getCommonLineOfPoints, getCommonPointOfLines, isPerpendicular } from "./relations";
import { showMenu } from "./selection_dialog";
import { AbstractLine, Arc__getAngles, ArcByCircle, ArcByLengthSymbol, ArcByPoint, CircleArc, CircleByPoint, CircleByRadius, Ellipse, isAbstractLine, isCircle, isCircleArc, isPoint, LineByPoints, makeLineSegment, makeRay, ParallelLine, Point, Point__fromArgs, Polygon, Shape, Triangle } from "./shape";
import { makeShapeButton } from "./shape_history";
import { sortShape } from "./shape_order";
import { Statement } from "./statement";
import { makeToolByType, setToolList } from "./tool_context";
import type { View } from "./view";
export function isShapeEquationBuilder(obj : any) : obj is ShapeEquationBuilder {
    return obj instanceof ShapeEquationBuilder;
}

export function isMotionBuilder(obj : any) : obj is MotionBuilder {
    return obj instanceof MotionBuilder;
}

class TriangleSelector {
    points  : Point[] = [];
    triangle? : Triangle;

    constructor(readonly env: Env) {}

    clear(){
        this.points    = [];
        this.triangle = undefined;
    }

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if( isPoint(shape)){
            shape.setMode(ShapeMode.depend);

            this.points.push(shape);
            if(this.points.length == 3){
                this.triangle = new Triangle(this.env, { points: this.points, lines: [] });
            }
        }
    }

    drawTool(view : View){
        this.env.view!.drawPartialPolygon(this.points, ShapeMode.depend);
    }

    done() : boolean {
        return this.triangle != undefined;
    }
}

export class TrianglePairSelector {
    selector: TriangleSelector;
    triangleA? : Triangle;
    triangleB? : Triangle;

    constructor(readonly env: Env){
        this.selector = new TriangleSelector(env);
    }

    clear(){
        this.selector.clear();
        this.triangleA = undefined;
        this.triangleB = undefined;
    }

    async click(view : View, position : Vec2, shape : Shape | undefined){
        this.selector.click(view, position, shape);
        if(this.selector.done()){
            this.selector.triangle!.setMode(ShapeMode.depend);
            if(this.triangleA == undefined){
                this.triangleA = this.selector.triangle;
            }
            else{

                this.triangleB = this.selector.triangle;
            }

            this.selector.clear();
        }
    }

    done() : boolean {
        return this.triangleA != undefined && this.triangleB != undefined;
    }

    drawTool(view : View){
        this.selector.drawTool(view);
        [this.triangleA, this.triangleB].filter(x => x != undefined).forEach(x => x.draw());
    }

}

export class Builder {
    constructor(readonly env: Env) {}


    done : boolean = false;


    async init(){
    }

    async click(view : View, position : Vec2, shape : Shape | undefined){
    }

    async finish(view : View){
        throw new MyError();
    }

    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
    }

    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
    }

    pointerup(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
    }

    getPosition(position : Vec2, shape : Shape | undefined) : Vec2 {
        if( isPoint(shape)){
            return shape.position;
        }
        else{
            return position;
        }
    }

    makePointOnClick(view : View, position : Vec2, shape : Shape | undefined) : Point {
        if( isPoint(shape)){
            return shape;
        }
        else{
            const point = Point__fromArgs(this.env, position);
            if( isAbstractLine(shape) ||  isCircleArc(shape)){

                point.setBound(shape);
            }

            if(view.operations.length != 0){
                const last_operation = last(view.operations);
                if( isClickShape(last_operation) && last_operation.position === position){
                    last_operation.createdPoint = point;
                    // msg(`point is created.`);
                }
            }
            return point;
        }
    }

    drawTool(view : View){
    }

    resetTool(shape : MathEntity | undefined){
        if(this.env.view!.operations.length != 0){
            const last_operation = last(this.env.view!.operations);
            last_operation.shapesLength = this.env.view!.shapes.length;
            last_operation.relationLogsLength = this.env.view!.relationLogs.length;
        }
        this.env.view!.resetMode();

        if(shape != undefined){

            propertyServices.showProperty(this.env, shape, 0);
        }

        this.done = true;
    }

    pendingShapes() : Shape[] {
        return [];
    }
}

export class SelectionTool extends Builder {
    downOffset : Vec2 | undefined;

    selectedShape : Shape | undefined;
    minSave : Vec2 | undefined;
    maxSave : Vec2 | undefined;
    oldPosition? : Vec2;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        msg(`selection click:${position}`);
        this.resetTool(undefined);
        if(shape != undefined){

            shape.setMode(ShapeMode.target);
            propertyServices.showProperty(this.env, shape, 0);
        }
    }

    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        msg(`selection pointerdown:${position}`);
        this.downOffset = new Vec2(event.offsetX, event.offsetY);

        this.selectedShape = shape;
        this.minSave = view.min.copy();
        this.maxSave = view.max.copy();

        if(shape != undefined){

            shape.shapePointerdown(position);

            if( isPoint(shape)){
                this.oldPosition = shape.position;
            }
        }
    }

    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){

        if(this.downOffset != undefined){
            const offset = new Vec2(event.offsetX, event.offsetY);
            const diff   = view.fromPixScale(offset.sub(this.downOffset));

            diff.y *= -1;

            if(this.selectedShape == undefined){

                view.min = this.minSave!.sub(diff);
                view.max = this.maxSave!.sub(diff);

                view.allRealShapes().forEach(x => x.updateCaption());
            }
            else{

                view.changed.clear();

                this.selectedShape.shapePointermove(position, diff);

                view.updateShapes();
            }

            view.dirty = true;
        }
    }

    pointerup(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        msg(`selection pointerup:${position}`);
        if(this instanceof MotionBuilder &&  isPoint(this.selectedShape) && !this.selectedShape.position.equals(this.oldPosition!)){
            msg(`position changed:`)
            this.animation.addPropertyChange(this.selectedShape, "position", this.oldPosition, this.selectedShape.position);
        }

        this.downOffset    = undefined;
        this.selectedShape = undefined;
        this.minSave = undefined;
        this.maxSave = undefined;
    }
}

export class RangeTool extends Builder {
    selections : Shape[] = [];
    downPosition? : Vec2;
    movePosition? : Vec2;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        msg("range click");
    }

    pointerdown(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        msg("range down");
        this.resetTool(undefined);
        this.downPosition = position;
        this.movePosition = undefined;
        this.selections = [];
    }

    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        msg(`move ${event.buttons}`)
        if(this.downPosition == undefined || event.buttons != 1){
            return;
        }

        this.movePosition = position;

        const [ min_x, min_y, max_x, max_y ] = MinMaxXY(this.downPosition, this.movePosition);
        this.selections = [];
        for(const shape of this.env.view!.allShapes()){
            if( isPoint(shape)){
                const pos = shape.position;
                if(min_x <= pos.x && pos.x <= max_x && min_y <= pos.y && pos.y <= max_y){
                    this.selections.push(shape);
                    shape.setMode(ShapeMode.depend);
                }
            }
        }

        view.dirty = true;
    }

    pointerup(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        msg("range up");
        if(this.selections.length != 0){

            propertyServices.showProperty(this.env, this.selections, 0);
        }
    }

    drawTool(view: View): void {
        if(this.downPosition == undefined || this.movePosition == undefined){
            return;
        }

        this.env.view!.drawRect(undefined, this.downPosition, this.movePosition);
    }
}

export class PointBuilder extends Builder {
    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape == undefined ||  isAbstractLine(shape) ||  isCircle(shape)){

            const new_point = this.makePointOnClick(view, position, shape);
            if(shape != undefined){
                new_point.setBound(shape);
            }
            new_point.updateCaption();

            addShapeSetRelations(view, new_point);

            this.resetTool(new_point);
        }
    }
}

export class CircleByPointBuilder extends Builder {
    center? : Point;
    position? : Vec2;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.center == undefined){

            this.center = this.makePointOnClick(view, position, shape);
            this.center.setMode(ShapeMode.depend);

            this.position = position;
        }
        else{
            const point = this.makePointOnClick(view, position, shape);

            const circle = new CircleByPoint(this.env, { center : this.center, point });

            addShapeSetRelations(view, circle);

            this.resetTool(circle);
            this.center = undefined;
        }
    }

    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        this.position = position;
        this.env.view!.dirty = true;
    }

    drawTool(view : View){
        if(this.center != undefined){

            const radius = this.position!.distance(this.center.position);
            this.env.view!.drawCircleRaw(this.center.position, radius, fgColor, defaultLineWidth);
        }
    }
}

export class CircleByRadiusBuilder extends Builder {
    center?   : Point;
    position? : Vec2;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.center == undefined){

            this.center = this.makePointOnClick(view, position, shape);
            this.center.setMode(ShapeMode.depend);

            this.position = this.center.position;
        }
        else{
            if( isLengthSymbol(shape)){

                const circle = new CircleByRadius(this.env, { center : this.center , lengthSymbol : shape });
                addShapeSetRelations(view, circle);

                this.center = undefined;
                this.position = undefined;

                this.resetTool(circle);
            }
        }
    }

    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.center != undefined){

            this.position = this.getPosition(position, shape);
            this.env.view!.dirty = true;
        }
    }

    drawTool(view : View){
        if(this.center != undefined){
            const radius = this.center.position.distance(this.position!);
            this.env.view!.drawCircleRaw(this.center.position, radius, fgColor, defaultLineWidth);
        }
    }
}

export class EllipseBuilder extends Builder {
    center : Point | undefined;
    xPoint : Point | undefined;
    radiusY = 0;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.center == undefined){

            this.center = this.makePointOnClick(view, position, shape);
            this.center.setMode(ShapeMode.depend);
        }
        else if(this.xPoint == undefined){
            this.xPoint = this.makePointOnClick(view, position, shape);
            this.xPoint.setMode(ShapeMode.depend);

        }
        else{
            this.radiusY = this.getRadiusY(position);
            const ellipse = new Ellipse(this.env, { center : this.center, xPoint : this.xPoint, radiusY : this.radiusY });
            addShapeSetRelations(view, ellipse);


            this.resetTool(ellipse);
            this.center = undefined;
            this.xPoint = undefined;
        }
    }

    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.center != undefined && this.xPoint != undefined){
            this.radiusY = this.getRadiusY(position);
        }
    }

    getRadiusY(position : Vec2) : number {
        if(this.center == undefined || this.xPoint == undefined){
            throw new MyError();
        }

        const foot = calcFootFrom2Pos(position, this.center.position, this.xPoint.position);
        const radius_y = foot.distance(position);

        return radius_y;
    }
}

export class ArcByPointBuilder extends Builder {
    center : Point | undefined;
    pointA : Point | undefined;
    lastPosition : Vec2 | undefined;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.center == undefined){

            this.center = this.makePointOnClick(view, position, shape);
            this.center.setMode(ShapeMode.depend);
        }
        else if(this.pointA == undefined){
            this.pointA = this.makePointOnClick(view, position, shape);
            this.pointA.setMode(ShapeMode.depend);

            this.lastPosition = position;
        }
        else{

            const pointB = this.makePointOnClick(view, position, shape);

            const arc = new ArcByPoint(this.env, { center : this.center, pointA : this.pointA, pointB });

            addShapeSetRelations(view, arc);

            this.resetTool(arc);

            this.center = undefined;
            this.pointA = undefined;
        }
    }

    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        this.lastPosition = position;
        view.dirty = true;
    }

    drawTool(view: View): void {
        [this.center, this.pointA].filter(x => x != undefined).forEach(x => x.draw());
        if(this.pointA != undefined){

            const radius = this.center!.position.distance(this.pointA.position)
            const [startAngle, endAngle] = Arc__getAngles(this.center!, this.pointA, this.lastPosition!);
            this.env.view!.drawArcRaw(this.center!.position, radius, startAngle, endAngle, fgColor, defaultLineWidth);

        }
    }
}

export class ArcByRadiusBuilder extends Builder {
    center?   : Point;
    lengthSymbol? : LengthSymbol;
    circle? : CircleArc;
    pointA? : Point;
    position? : Vec2;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if( isLengthSymbol(shape)){
            this.lengthSymbol = shape;
            shape.setMode(ShapeMode.depend);

            this.circle = undefined;
        }
        else if( isCircleArc(shape)){
            this.circle = shape;
            shape.setMode(ShapeMode.depend);

            this.lengthSymbol = undefined;
        }
        else if(this.center == undefined){

            this.center = this.makePointOnClick(view, position, shape);
            this.center.setMode(ShapeMode.depend);
        }
        else if((this.lengthSymbol != undefined || this.circle != undefined) && this.center != undefined){
            this.position = position;

            if(this.pointA == undefined){
                this.pointA = this.makePointOnClick(view, position, shape);
                this.pointA.setMode(ShapeMode.depend);
            }
            else{

                const [startAngle, endAngle] = Arc__getAngles(this.center!, this.pointA, position);

                let arc : ArcByLengthSymbol | ArcByCircle;
                if(this.lengthSymbol != undefined){

                    arc = new ArcByLengthSymbol(this.env, { center : this.center , lengthSymbol : this.lengthSymbol, startAngle, endAngle });
                }
                else{

                    arc = new ArcByCircle(this.env, { center : this.center , circle : this.circle!, startAngle, endAngle });
                }

                addShapeSetRelations(view, arc);

                this.center = undefined;
                this.lengthSymbol = undefined;
                this.circle = undefined;
                this.pointA = undefined;

                this.resetTool(arc);
            }
        }
    }

    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.pointA != undefined){
             this.position = position;
            view.dirty = true;
       }
    }

    drawTool(view: View): void {
        [this.center, this.lengthSymbol, this.circle, this.pointA].filter(x => x != undefined).forEach(x => x.draw());

        if((this.lengthSymbol != undefined || this.circle != undefined) && this.center != undefined && this.pointA != undefined){
            const radius = (this.lengthSymbol != undefined ? this.lengthSymbol.length(): this.circle!.radius());
            const [startAngle, endAngle] = Arc__getAngles(this.center!, this.pointA, this.position!);
            this.env.view!.drawArcRaw(this.center.position, radius, startAngle, endAngle, fgColor, defaultLineWidth);
        }
    }
}

export class LineByPointsBuilder extends Builder {
    pointA? : Point;
    position? : Vec2;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.pointA == undefined){

            this.pointA = this.makePointOnClick(view, position, shape);
            this.pointA.setMode(ShapeMode.depend);

            this.position = position;
        }
        else{
            const pointB = this.makePointOnClick(view, position, shape);

            let line : LineByPoints;

            if(this instanceof LineSegmentBuilder){

                line = makeLineSegment(this.env, this.pointA, pointB);
            }
            else{

                line = makeRay(this.env, this.pointA, pointB);
            }

            addShapeSetRelations(view, line);

            this.pointA   = undefined;
            this.position = undefined;

            this.resetTool(line);
        }
    }

    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.pointA != undefined){
            if( isPoint(shape)){

                this.position = shape.position;
            }
            else{

                this.position = position;
            }

            view.dirty = true;
        }
    }

    drawTool(view : View){
        if(this.pointA != undefined){

            this.pointA.draw();
            view.drawLineRaw(this.pointA.position, this.position!, fgColor, defaultLineWidth);
        }
    }
}

export class LineSegmentBuilder extends LineByPointsBuilder {
}

export class PolygonBuilder extends Builder {
    points : Point[] = [];
    lines  : AbstractLine[] = [];
    lastPosition : Vec2 | undefined;

    pendingShapes() : Shape[] {
        return this.points;
    }

    async click(view : View, position : Vec2, shape : Shape | undefined){

        const point = this.makePointOnClick(view, position, shape);

        if(this.points.length != 0){

            const pointA = last(this.points);
            let line = getCommonLineOfPoints(this.env, pointA, point);
            if(line == undefined){

                line = makeLineSegment(this.env, pointA, point);
            }

            this.lines.push(line);
        }

        if(3 <= this.points.length && this.points[0] == point){

            const polygon = new Polygon(this.env, { points : this.points, lines : this.lines });
            addShapeSetRelations(view, polygon);

            this.resetTool(polygon);
            this.points = [];
            this.lines  = [];
        }
        else{
            point.setMode(ShapeMode.depend);

            this.points.push(point);
        }
    }

    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.points.length != 0){

            this.lastPosition = position;
            this.env.view!.dirty = true;
        }
    }

    drawTool(view: View): void {
        if(this.points.length != 0 && this.lastPosition != undefined){

            this.points.forEach(x => x.draw());

            for(const [idx, point] of this.points.entries()){
                let position : Vec2;

                if(idx + 1 < this.points.length){
                    position = this.points[idx + 1].position;
                }
                else{
                    position = this.lastPosition;
                }

                view.drawLineRaw(point.position, position, dependColor, defaultLineWidth);
            }
        }
    }
}

export class ParallelLineBuilder extends Builder {
    line  : AbstractLine | undefined;
    point : Point | undefined;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if( isPoint(shape)){

            this.point  = this.makePointOnClick(view, position, shape);
            this.point.setMode(ShapeMode.depend);
        }
        else if( isAbstractLine(shape)){
            this.line = shape;
            this.line.setMode(ShapeMode.depend);
        }

        if(this.line != undefined && this.point != undefined){

            const parallel_line = new ParallelLine(this.env,  { lineKind : LineKind.line, pointA : this.point, line : this.line } );
            addShapeSetRelations(view, parallel_line);

            this.line  = undefined;
            this.point = undefined;

            this.resetTool(parallel_line);
        }
    }
}

export class PerpendicularLineBuilder extends Builder {
    line   : AbstractLine | undefined;
    pointA : Point | undefined;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if( isAbstractLine(shape)){
            this.line = shape;
        }
        else if( isPoint(shape)){

            this.pointA = shape;
        }

        if(this.line != undefined && this.pointA != undefined){

            if(this.line.includesPoint(this.pointA)){

                const line = new PerpendicularLine(this.env, { lineKind : LineKind.line, line : this.line, pointA : this.pointA });
                addShapeSetRelations(view, line);

                this.line  = undefined;
                this.pointA = undefined;

                this.resetTool(line);
            }
            else{

                msg("The point is not on the line.");
            }
        }
    }
}

export class IntersectionBuilder extends Builder {
    shape1 : AbstractLine | CircleArc | undefined;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if( isAbstractLine(shape) ||  isCircleArc(shape)){
            if(this.shape1 == undefined){
                this.shape1 = shape;
                this.shape1.setMode(ShapeMode.depend);
            }
            else{
                this.shape1.setMode(ShapeMode.none);

                let new_shape : Shape;
                if( isAbstractLine(this.shape1) && isAbstractLine(shape)){

                    const [ lineA, lineB ] = [ this.shape1, shape ];
                    const position = calcLineLineIntersection(lineA, lineB);

                    new_shape = new LineLineIntersection(this.env, { lineA, lineB, position });
                }
                else if( isCircleArc(this.shape1) &&  isCircleArc(shape)){
                    const pointA = Point__fromArgs(this.env, Vec2.zero())
                    const pointB = Point__fromArgs(this.env, Vec2.zero())
                    new_shape = new ArcArcIntersection(this.env, { arc1 : this.shape1, arc2 : shape, pointA, pointB });
                }
                else{
                    let line : AbstractLine;
                    let circle : CircleArc;

                    if(this.shape1 instanceof AbstractLine){
                        line = this.shape1;
                        circle = shape as CircleArc;
                    }
                    else{
                        circle = this.shape1;
                        line = shape as AbstractLine;
                    }

                    const pointA = Point__fromArgs(this.env, Vec2.zero());
                    const pointB = Point__fromArgs(this.env, Vec2.zero());
                    new_shape = new LineArcIntersection(this.env,  { line, arc : circle, pointA, pointB });
                }

                addShapeSetRelations(view, new_shape);

                this.shape1 = undefined;
                this.resetTool(new_shape);
            }
        }
    }
}

export class AngleBuilder extends Builder {
    line1 : AbstractLine | undefined;
    pos1  : Vec2 | undefined;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape instanceof AbstractLine){
            if(this.line1 == undefined){

                this.line1 = shape;
                this.line1.setMode(ShapeMode.depend);

                this.pos1  = position;
            }
            else{
                const [lineA, pos1, lineB, pos2] = [this.line1, this.pos1!, shape, position];
                lineB.setMode(ShapeMode.depend);

                lineA.calc();
                lineB.calc();

                const common_point = getCommonPointOfLines(this.env, lineA, lineB);
                if(common_point == undefined){
                    throw new MyError();
                }

                const directionA = Math.sign(pos1.sub(common_point.position).dot(lineA.e));
                const directionB = Math.sign(pos2.sub(common_point.position).dot(lineB.e));

                let angleMark = 1;
                if(isPerpendicular(this.env, lineA, lineB)){
                    angleMark = NotationState.Angle__RightAngleMark;
                }

                const target = new Angle(this.env, { angleMark, lineA, directionA, lineB, directionB });
                target.calc();
                addShapeSetRelations(view, target);

                this.line1 = undefined;
                this.resetTool(target);
            }
        }
    }
}

export class DimensionLineBuilder extends Builder {
    pointA : Point | undefined;
    pointB : Point | undefined;
    dimLine : DimensionLine | undefined;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(this.dimLine == undefined){
            if(shape instanceof Point){

                if(this.pointA == undefined){
                    this.pointA = this.makePointOnClick(view, position, shape);
                    this.pointA.setMode(ShapeMode.depend);
                }
                else{
                    this.pointB = this.makePointOnClick(view, position, shape);
                    this.pointB.setMode(ShapeMode.depend);

                    const caption = new TextBlock(this.env, { text : "\\int \\frac{1}{2}", isTex : true, offset : Vec2.zero() });

                    this.dimLine = new DimensionLine(this.env, { caption, pointA: this.pointA, pointB: this.pointB, shift : 0 });
                }

                this.env.view!.dirty = true;
            }
        }
        else{

            addShapeSetRelations(view, this.dimLine);
            this.resetTool(this.dimLine);

            this.pointA  = undefined;
            this.pointB  = undefined;
            this.dimLine = undefined;
        }
    }

    pointermove(event : PointerEvent, view : View, position : Vec2, shape : Shape | undefined){
        if(this.dimLine != undefined){

            const normal = this.pointB!.sub(this.pointA!).rot90().unit();
            const shift  = position.sub(this.pointB!.position).dot(normal);
            this.dimLine.setShift( shift );
        }
    }

    drawTool(view: View): void {
        if(this.dimLine != undefined){
            this.dimLine.draw();
        }
    }
}

export class LengthSymbolBuilder extends LineByPointsBuilder {

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape instanceof LineByPoints){
            const symbol = new LengthSymbol(this.env, {pointA : shape.pointA, pointB : shape.pointB, lengthKind : 0});
            addShapeSetRelations(view, symbol);
        }
        else{
            if(this.pointA == undefined){
                this.pointA = this.makePointOnClick(view, position, shape);
                this.position = position;
            }
            else{
                const clicked_point = this.makePointOnClick(view, position, shape);
                const [pointA, pointB] = sortShape<Point>([ this.pointA, clicked_point ]);

                let line = getCommonLineOfPoints(this.env, pointA, pointB);
                if(line == undefined){

                    line = makeLineSegment(this.env, pointA, pointB);
                    // msg(`make line:${pointA.id} - ${line.id} - ${pointB.id}`);
                    addShapeSetRelations(view, line);
                }

                const symbol = new LengthSymbol(this.env, { pointA, pointB, lengthKind : 0});
                addShapeSetRelations(view, symbol);

                this.pointA   = undefined;
                this.position = undefined;

                this.resetTool(symbol);
            }
        }
    }
}

export class TextBlockBuilder extends Builder {
    async click(view : View, position : Vec2, shape : Shape | undefined){
        const text_block = new TextBlock(this.env, { text : "Text", isTex : false, offset : position });
        text_block.updateTextPosition();

        addShapeSetRelations(view, text_block);
        this.resetTool(text_block);
    }
}

export class StatementBuilder extends Builder {
    statement : Statement;
    specifiedShapes : Shape[] = [];

    constructor(env: Env, statement? : Statement){
        super(env);

        if(statement == undefined){

            this.statement = new Statement(env, { shapes : [] });

            env.view!.addShape(this.statement);
        }
        else{
            this.statement = statement;
        }

        propertyServices.showProperty(env, this.statement, 0);
    }

    async clickWithMouseEvent(event : MouseEvent, view : View, position : Vec2, shape : MathEntity | undefined){
        if(shape != undefined){
            let selected_shape = shape;

            if(event.ctrlKey){

                if(shape instanceof Shape){
                    shape.setMode(ShapeMode.depend);
                    this.specifiedShapes.push(shape);
                }

                return;
            }
            else{

                if(this.specifiedShapes.length != 0){

                    if(shape instanceof Shape){

                        this.specifiedShapes.push(shape);

                        this.statement.selectedShapes.push(... this.specifiedShapes);

                        this.specifiedShapes.forEach(x => x.setMode(ShapeMode.none));
                        this.specifiedShapes = [];
                    }
                    else{
                        return;
                    }
                }
                else{

                    this.statement.selectedShapes.push(shape);
                }
            }

            const button = makeShapeButton(this.env, selected_shape, false);
            button.button.style.position = "";

            if(this.env.property.ShapesProperty__one!.buttonsUI instanceof Grid){
                this.env.property.ShapesProperty__one!.buttonsUI.addChild(button);
            }
            else{
                throw new MyError();
            }
        }
    }
}

abstract class TriangleCongruenceSimilarityBuilder extends Builder {
    trianglePairSelector = new TrianglePairSelector(this.env);

    async click(view : View, position : Vec2, shape : Shape | undefined){
        this.trianglePairSelector.click(view, position, shape);
        if(this.trianglePairSelector.done()){

            const triangle_statement = this.makeTriangleCongruenceSimilarity(this.trianglePairSelector.triangleA!, this.trianglePairSelector.triangleB!);
            if(triangle_statement != undefined){

                addShapeSetRelations(view, triangle_statement);

                this.resetTool(triangle_statement);
            }
            else{

                this.resetTool(undefined);
            }

            this.trianglePairSelector.clear();
        }
    }

    drawTool(view : View){
        this.trianglePairSelector.drawTool(view);
    }

    abstract makeTriangleCongruenceSimilarity(A : Triangle, B : Triangle) : Statement | undefined;
}

export class TriangleCongruenceBuilder extends TriangleCongruenceSimilarityBuilder {

    makeTriangleCongruenceSimilarity(A : Triangle, B : Triangle) : Statement | undefined {
        return makeTriangleCongruence(this.env, A, B);
    }
}

export class TriangleSimilarityBuilder extends TriangleCongruenceSimilarityBuilder {

    makeTriangleCongruenceSimilarity(A : Triangle, B : Triangle) : Statement | undefined {
        return makeTriangleSimilarity(this.env, A, B);
    }
}

export class LengthEqualityBuilder extends Builder {
    lengthSymbolA? : LengthSymbol;
    lengthSymbolB? : LengthSymbol;
    lengthEqualityReason : LengthEqualityReason | undefined;

    async init(){
        this.lengthEqualityReason = await showMenu(this.env, LengthEqualityReason);
    }

    clear(){
        this.lengthSymbolA = undefined;
        this.lengthSymbolB = undefined;
        this.lengthEqualityReason = LengthEqualityReason.none;
    }

    async click(view : View, position : Vec2, shape : Shape | undefined){
        let lengthEquality : LengthEquality | undefined;

        if(shape instanceof LengthSymbol){
            if(this.lengthSymbolA == undefined){
                this.lengthSymbolA = shape;
                shape.setMode(ShapeMode.depend);
            }
            else if(this.lengthSymbolB == undefined){
                this.lengthSymbolB = shape;
                shape.setMode(ShapeMode.depend);

                switch(this.lengthEqualityReason!){
                case LengthEqualityReason.radii_equal:
                    lengthEquality = makeEqualLengthByRadiiEqual(this.env, this.lengthSymbolA, this.lengthSymbolB);
                    break;
                case LengthEqualityReason.common_circle:
                    showPrompt(this.env, TT("click the common circle."));
                    break;
                case LengthEqualityReason.congruent_triangles:
                    lengthEquality = makeEqualLengthByCongruentTriangles(this.env, this.lengthSymbolA, this.lengthSymbolB);
                    break;
                case LengthEqualityReason.equivalence_class:
                    lengthEquality = makeEqualLengthByEquivalenceClass(this.env, this.lengthSymbolA, this.lengthSymbolB);
                    break;

                default:
                    throw new MyError();
                }
            }
        }
        else{
            if(this.lengthSymbolA == undefined || this.lengthSymbolB == undefined){
                throw new MyError();
            }

            switch(this.lengthEqualityReason){
            // case LengthEqualityReason.radii_equal:
            case LengthEqualityReason.common_circle:
                if(shape instanceof CircleArc){
                    lengthEquality = makeEqualLengthByCommonCircle(this.env, this.lengthSymbolA, this.lengthSymbolB, shape);
                }
                break;
            case LengthEqualityReason.congruent_triangles:
                break;
            default:
                throw new MyError();
            }
        }

        if(lengthEquality != undefined){
            addShapeSetRelations(view, lengthEquality);
            this.resetTool(lengthEquality);
            this.clear();
        }
    }
}

export class AngleEqualityBuilder extends Builder {
    angleA? : Angle;
    angleB? : Angle;
    angleEqualityReason : AngleEqualityReason = AngleEqualityReason.none;

    async init(){
        this.angleEqualityReason = await showMenu(this.env, AngleEqualityReason);
    }

    clear(){
        this.angleA = undefined;
        this.angleB = undefined;
        this.angleEqualityReason = AngleEqualityReason.none;
    }

    async click(view : View, position : Vec2, shape : Shape | undefined){
        let angleEquality : AngleEquality | undefined;

        if(this.angleA == undefined || this.angleB == undefined){

            if(shape instanceof Angle){
                if(this.angleA == undefined){
                    this.angleA = shape;
                    shape.setMode(ShapeMode.depend);
                }
                else if(this.angleB == undefined){
                    this.angleB = shape;
                    shape.setMode(ShapeMode.depend);

                    switch(this.angleEqualityReason){
                    case AngleEqualityReason.congruent_triangles:
                        angleEquality = makeAngleEqualityByCongruentTriangles(this.env, this.angleA, this.angleB);
                        break;
                    case AngleEqualityReason.similar_triangles:
                        angleEquality = makeAngleEqualityBySimilarTriangles(this.env, this.angleA, this.angleB);
                        break;
                    default:
                        throw new MyError();
                    }
                }
            }
        }
        else{

            switch(this.angleEqualityReason){
            case AngleEqualityReason.congruent_triangles:
                break;

            case AngleEqualityReason.similar_triangles:
                break;

            default:
                throw new MyError();
            }
        }

        if(angleEquality != undefined){

            addShapeSetRelations(view, angleEquality);
            this.resetTool(angleEquality);

            this.clear();
        }
    }
}

export class EqualityConstraintBuilder extends Builder {
    lengthSymbolA? : LengthSymbol;
    angleA? : Angle;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        let constraint : Constraint | undefined;

        if(shape instanceof LengthSymbol){
            if(this.lengthSymbolA == undefined){
                this.lengthSymbolA = shape;
                shape.setMode(ShapeMode.depend);
            }
            else{

                constraint = new LengthEqualityConstraint(this.env, {
                    lengthSymbolA : this.lengthSymbolA,
                    lengthSymbolB : shape
                });
            }
        }
        else if(shape instanceof Angle){
            if(this.angleA == undefined){
                this.angleA = shape;
                shape.setMode(ShapeMode.depend);
            }
            else{

                constraint = new AngleEqualityConstraint(this.env, {
                    shapes : [ this.angleA, shape ]
                });
            }
        }

        if(constraint != undefined){

            addShapeSetRelations(view, constraint);
            this.resetTool(constraint);

            this.lengthSymbolA = undefined;
            this.angleA = undefined;
        }
    }
}

abstract class ParallelPerpendicularLineBuilder extends Builder {
    line  : AbstractLine | undefined;

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape instanceof AbstractLine){
            if(this.line == undefined){

                this.line = shape;
                this.line.setMode(ShapeMode.depend);
            }
            else{
                const [lineA, lineB] = sortShape<AbstractLine>([this.line, shape]);
                if(lineB instanceof LineByPoints){

                    let constraint : ParallelPerpendicularConstraint;

                    if(this instanceof ParallelConstraintBuilder){

                        constraint = new ParallelConstraint(this.env, { lineA, lineB });
                    }
                    else{
                        constraint = new PerpendicularConstraint(this.env, { lineA, lineB });
                    }

                    addShapeSetRelations(view, constraint);

                    this.line  = undefined;

                    this.resetTool(constraint);
                }
                else{
                    this.line.setMode(ShapeMode.none);
                    this.line = undefined;
                }

            }
        }
    }
}

export class ParallelConstraintBuilder extends ParallelPerpendicularLineBuilder {
}

export class PerpendicularConstraintBuilder extends ParallelPerpendicularLineBuilder {
}

function checkSupplementaryAngles(env: Env, root : App){
    if(root.isRootEq()){
        for(const [side1, side2] of permutation(root.args)){
            if(side1 instanceof RefVar && side1.name == "pi"){
                if(side2.isAdd()){
                    const add = side2 as App;
                    if(add.args.length == 2 && add.args.every(x => x instanceof RefVar)){
                        const all_angles = env.view!.allRealShapes().filter(x => isAngle(x)) as Angle[];
                        const refs = add.args as RefVar[];

                        const angles = refs.map(x => all_angles.find(y => y.name == x.name));
                        if(angles.every(x => x != undefined)){
                            // msg(`check-Supplementary-Angles ${angles[0].name} ${angles[1].name}`);
                            addSupplementaryAngles(env, angles[0], angles[1]);
                        }
                    }
                }
            }
        }
    }
}

async function simplifyEquationTextBlock(env: Env, eqText : EquationTextBlock){
    const textBlock = eqText.textBlock;
    const speech = env.createSpeech()
    eqText.equation = await simplify(speech, textBlock.div, eqText.equation) as App;

    textBlock.text = eqText.equation.tex();
    textBlock.updateTextDiv();

    checkSupplementaryAngles(env, eqText.equation);
}

export class ShapeEquationBuilder extends Builder {
    reason : ShapeEquationReason = ShapeEquationReason.none;
    shapes : Shape[] = [];

    async init(){
        this.reason  = await showMenu(this.env, ShapeEquationReason);
    }

    async click(view : View, position : Vec2, shape : Shape | undefined){
        if(shape == undefined || this.shapes.includes(shape)){
            return;
        }

        switch(this.reason){
        case ShapeEquationReason.sum_of_angles_is_pi:
        case ShapeEquationReason.sum_of_angles_is_equal:
        case ShapeEquationReason.exterior_angle_theorem:
            if(shape instanceof Angle){
                if(shape.name == ""){
                    msg(TT("The name of the shape is blank."))
                    return;
                }

                this.shapes.push(shape);
                shape.setMode(ShapeMode.depend);
                // msg(`click eq ${this.shapes.length}`);

                if(this.reason == ShapeEquationReason.exterior_angle_theorem && this.shapes.length == 3){
                    await this.finish(view);
                }
            }
            break;

        case ShapeEquationReason.sum_of_lengths_is_equal:
            throw new MyError();

        case ShapeEquationReason.sum_of_interior_angles_of_triangle_is_pi:
        case ShapeEquationReason.sum_of_interior_angles_of_quadrilateral_is_2pi:
            if(shape instanceof Point){

                this.shapes.push(shape);
                shape.setMode(ShapeMode.depend);

                const num_vertices = (this.reason == ShapeEquationReason.sum_of_interior_angles_of_triangle_is_pi ? 3 : 4);

                if(this.shapes.length == num_vertices){
                    await this.finish(view);
                }
            }
            break;

        default:
            throw new MyError();
        }
    }

    async finish(view : View){
        // msg(`finish shapes ${this.shapes.length}`);

        const shapeEquation = await makeShapeEquation(this.env, this.reason, this.shapes);
        if(shapeEquation != undefined){
            addShapeSetRelations(view, shapeEquation);
            this.resetTool(shapeEquation);

            await simplifyEquationTextBlock(this.env, shapeEquation);
        }

        this.shapes = [];
    }
}

export class MotionBuilder extends SelectionTool {
    animation : Motion;

    constructor(env: Env){
        super(env);

        this.animation = new Motion(env, { propertyChanges : [] });
        env.view!.addShape(this.animation);

        propertyServices.showProperty(env, this.animation, 0);
    }
}

console.log(`Loaded: tool`);

export async function Builder__builderResetTool(env: Env, view : View){
    while(view.operations.length != 0){
        if( isToolSelection(lastItem(view.operations))){
            break;
        }
        view.operations.pop();
    }
    view.operations.forEach(x => msg(x.dump()));

    env.tool.Builder__tool!.resetTool(undefined);

    await Builder__setToolByName(env, env.tool.Builder__toolName!, false);
}

export async function Builder__setToolByName(env: Env, tool_name : string, record_operation : boolean){
    env.tool.Builder__toolName = tool_name;
    env.tool.Builder__tool = makeToolByType(env, tool_name);

    if(record_operation){
        if(tool_name != "SelectionTool" && tool_name != "RangeTool"){
            env.view!.addOperation(new ToolSelection(env, tool_name))
        }
    }

    await env.tool.Builder__tool.init();
    if(tool_name == "RangeTool"){
        msg(`dump:\n${env.view!.operations.map(x => x.dump()).join("\n")}`);
    }
}

export function Builder__setToolByShape(env: Env, shape : Statement) : void {
    if( isTriangleCongruence(shape)){

        msg("set Triangle Congruence Builder");
        env.tool.Builder__tool = new TriangleCongruenceBuilder(env);
    }
    else if( isLengthEquality(shape)){

        msg("set Equal Length Builder");
        env.tool.Builder__tool = new LengthEqualityBuilder(env);
    }
    else{

        msg("set Statement Builder");
        env.tool.Builder__tool = new StatementBuilder(env, shape);
    }
}

const tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][] = [
    [ SelectionTool             , "selection"          , TT("selection")          , [  ] ],
    [ PointBuilder              , "point"              , TT("point")              , [ Point ] ],
    [ IntersectionBuilder       , "intersection"       , TT("intersection")       , [ LineLineIntersection, LineArcIntersection, ArcArcIntersection ] ],
    [ LineSegmentBuilder        , "line_segment"       , TT("line segment")       , [ LineByPoints ] ],
    [ PolygonBuilder            , "polygon"            , TT("polygon")            , [ Polygon ] ],
    [ PerpendicularLineBuilder  , "perpendicular_line" , TT("perpendicular")      , [ PerpendicularLine ] ],
    [ ParallelLineBuilder       , "parallel_line"      , TT("parallel line")      , [ ParallelLine ] ],
    [ CircleByPointBuilder      , "circle_by_point"    , TT("circle by point")    , [ CircleByPoint ] ],
    [ CircleByRadiusBuilder     , "circle_by_radius"   , TT("circle by radius")   , [ CircleByRadius ] ],
    [ ArcByPointBuilder         , "arc_by_point"       , TT("arc by point")       , [ ArcByPoint ] ],
    [ ArcByRadiusBuilder        , "arc_by_radius"      , TT("arc by radius")      , [ ArcByLengthSymbol, ArcByCircle ] ],
    [ AngleBuilder              , "angle"              , TT("angle")              , [ Angle ] ],
    [ LengthSymbolBuilder       , "length_symbol"      , TT("length symbol")      , [ LengthSymbol ] ],
    [ TriangleCongruenceBuilder , "triangle_congruence", TT("triangle congruence"), [ TriangleCongruence ] ],
    [ TriangleSimilarityBuilder , "triangle_similarity", TT("triangle similarity"), [ TriangleSimilarity ] ],
    [ LengthEqualityBuilder     , "equal_length"       , TT("equal length")       , [ LengthEquality ] ],
    [ AngleEqualityBuilder      , "equal_angle"        , TT("equal angle")        , [ AngleEquality ] ],
    [ EqualityConstraintBuilder , "equality_constraint", TT("equality constraint"), [ LengthEqualityConstraint, AngleEqualityConstraint ] ],
    [ ParallelConstraintBuilder , "parallel_constraint", TT("parallel constraint"), [ ParallelConstraint ]],
    [ PerpendicularConstraintBuilder , "perpendicular_constraint" , TT("perpendicular constraint"), [ PerpendicularConstraint ]],
    [ ShapeEquationBuilder      , "shape_equation"     , TT("shape equation")     , [ ShapeEquation ] ],
    [ TextBlockBuilder          , "text"               , TT("text")               , [ TextBlock ] ],
];

const edit_tool_list : [typeof Builder, string, string, (typeof MathEntity)[]][] = [
    [ RangeTool                 , "range"              , TT("range")              , [  ] ],
    [ EllipseBuilder            , "ellipse"            , TT("ellipse")            , [ Ellipse ] ],
    [ DimensionLineBuilder      , "dimension_line"     , TT("dimension line")     , [ DimensionLine ] ],
    [ StatementBuilder          , "statement"          , TT("statement")          , [ Statement ] ],
    [ MotionBuilder             , "animation"          , TT("animation")          , [ Motion ] ],
];

/** ツール一覧の登録は、画面を生成する前に一度行う。 */
export function initializeToolCatalog(): void {
    setToolList(tool_list, edit_tool_list);
}
