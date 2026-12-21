import { getPlayMode } from "./play_mode";
import type { Env } from "./env";
import type { AbstractSpeech } from "@i18n";
import { MyError, PlayMode, Reading, TT, Vec2, msg, sleep } from "@i18n";
import type { ShapeMode } from "./enums";
import { calcFootOfPerpendicular, calcLineLineIntersection } from "./geometry_math";
import type { Widget } from "./json";
import { MathEntity } from "./json";
import { setProperty } from "./property_context";
import { addPerpendicularPairs, addPointOnCircleArcs, addPointOnLines } from "./relations";
import type { CircleArc } from "./shape";
import { AbstractLine, Arc, Circle, Point, Shape } from "./shape";
export class PerpendicularLine extends AbstractLine {
    line: AbstractLine;

    constructor(env: Env, obj : { lineKind : number, pointA : Point, line : AbstractLine }){
        super(env, obj);

        this.line = obj.line;
        this.calc();
    }


    setRelations(): void {
        super.setRelations();
        addPerpendicularPairs(this.env, this, this.line);
    }

    calc(){
        this.e = this.line.e.rot90().unit();
    }

    reading() : Reading {
        return new Reading(this, TT('Draw a perpendicular line.'), []);
    }
}

export class LineLineIntersection extends Point {
    lineA : AbstractLine;
    lineB : AbstractLine;

    constructor(env: Env, obj : { position : Vec2, lineA:AbstractLine, lineB:AbstractLine }) {
        super(env, obj)
        this.lineA = obj.lineA;
        this.lineB = obj.lineB;

        this.calc();
    }


    dependencies() : MathEntity[] {
        return [ this.lineA, this.lineB ];
    }

    calc(){
        const position = calcLineLineIntersection(this.lineA, this.lineB);

        this.setPosition(position);
    }

    reading(): Reading {
        return new Reading(this, TT('There is one intersection between the two lines.'), []);
    }

    setRelations(): void {
        super.setRelations();
        addPointOnLines(this.env, this, this.lineA);
        addPointOnLines(this.env, this, this.lineB);
    }
}

export class LineArcIntersection extends Shape {
    line : AbstractLine;
    arc  : CircleArc;
    pointA : Point;
    pointB : Point;

    constructor(env: Env, obj : { line:AbstractLine, arc:CircleArc, pointA : Point, pointB : Point }){
        super(env, obj);

        this.line   = obj.line;
        this.arc    = obj.arc;
        this.pointA = obj.pointA;
        this.pointB = obj.pointB;

        this.calc();
    }


    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointA, this.pointB);
    }

    dependencies() : MathEntity[] {
        return [ this.line, this.arc ];
    }

    setMode(mode : ShapeMode){
        this.pointA.setMode(mode);
        this.pointB.setMode(mode);
    }

    calc(){

        // 円/弧の中心
        const center = this.arc.center;

        // 円/弧の中心から線分に垂線をおろして、その足をfootとする。
        const foot = calcFootOfPerpendicular(center.position, this.line);

        // 円/弧の中心から垂線の足までの距離。
        const h = foot.sub(center.position).len();

        // 円/弧の半径
        let r = this.arc.radius();

        if(r < h ){
            // 半径が垂線の足までの距離より小さい場合

            throw new MyError();
        }

        // 垂線の足から交点までの距離
        let t = Math.sqrt(r*r - h * h);

        // 線分の単位方向ベクトル
        this.line.calc();
        let e = this.line.e;

        // 交点の座標
        let positionA = foot.add(e.mul(t));
        let positionB = foot.add(e.mul(-t));

        this.pointA.setPosition(positionA);
        this.pointB.setPosition(positionB);
    }

    draw() : void {
    }

    reading(): Reading {
        if(this.arc instanceof Circle){

            return new Reading(this, TT('Find the intersection of the circle and the line.'), []);
        }
        else if(this.arc instanceof Arc){

            return new Reading(this, TT('Find the intersection of the arc and the line.'), []);
        }
        else{
            throw new MyError();
        }
    }

    setRelations(): void {
        super.setRelations();

        addPointOnLines(this.env, this.pointA, this.line);
        addPointOnLines(this.env, this.pointB, this.line);

        addPointOnCircleArcs(this.env, this.pointA, this.arc);
        addPointOnCircleArcs(this.env, this.pointB, this.arc);
    }
}

export class ArcArcIntersection extends Shape {
    arc1 : CircleArc;
    arc2 : CircleArc;
    pointA : Point;
    pointB : Point;

    constructor(env: Env, obj : { arc1:CircleArc, arc2:CircleArc, pointA : Point, pointB : Point }){
        super(env, obj);

        this.arc1   = obj.arc1;
        this.arc2   = obj.arc2;
        this.pointA = obj.pointA;
        this.pointB = obj.pointB;

        this.calc();
    }


    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointA, this.pointB);
    }

    dependencies() : MathEntity[] {
        return [ this.arc1, this.arc2 ];
    }

    setMode(mode : ShapeMode){
        this.pointA.setMode(mode);
        this.pointB.setMode(mode);
    }

    calc(){
        // 円/弧の中心
        const c1 = this.arc1.center;
        const c2 = this.arc2.center;

        // 円/弧の半径
        const r1 = this.arc1.radius();
        const r2 = this.arc2.radius();

        // 円/弧の中心の距離
        const L = c1.position.distance(c2.position);

        // r1*r1 - t*t = r2*r2 - (L - t)*(L - t)
        //             = r2*r2 - L*L + 2Lt - t*t
        // r1*r1 = r2*r2 - L*L + 2Lt
        const t = (r1*r1 - r2*r2 + L*L)/ (2 * L);

        // 円/弧の交点から、円/弧の中心を結ぶ直線におろした垂線の長さの二乗
        const h2 = r1*r1 - t*t;
        if(h2 < 0){
            throw new MyError();
        }

        const h = Math.sqrt(h2);

        // c1→c2の単位ベクトル
        const e1 = c2.sub(c1).unit();

        // e1の法線ベクトル
        const e2 = new Vec2(- e1.y, e1.x);

        // 円/弧の交点から、円/弧の中心を結ぶ直線におろした垂線の足
        const foot = c1.position.add(e1.mul(t));

        // 交点の座標
        let positionA = foot.add(e2.mul(h));
        let positionB = foot.add(e2.mul(-h));

        this.pointA.setPosition(positionA);
        this.pointB.setPosition(positionB);
    }

    draw() : void {
    }

    reading(): Reading {
        if(this.arc1 instanceof Circle && this.arc2 instanceof Circle){
            return new Reading(this, TT('Find the intersection of two circles.'), []);
        }
        else if(this.arc1 instanceof Arc && this.arc2 instanceof Arc){
            return new Reading(this, TT('Find the intersection of two arcs.'), []);
        }
        else{
            return new Reading(this, TT('Find the intersection of the circle and the arc.'), []);
        }
    }

    setRelations(): void {
        super.setRelations();

        addPointOnCircleArcs(this.env, this.pointA, this.arc1);
        addPointOnCircleArcs(this.env, this.pointB, this.arc1);

        addPointOnCircleArcs(this.env, this.pointA, this.arc2);
        addPointOnCircleArcs(this.env, this.pointB, this.arc2);
    }
}

export class PropertyChange {
    widget : Widget;
    propertyName : string;
    oldValue : any;
    newValue : any;

    constructor(obj : { widget : Widget, propertyName : string, oldValue : any, newValue : any }){
        this.widget = obj.widget;
        this.propertyName = obj.propertyName;
        this.oldValue = obj.oldValue;
        this.newValue = obj.newValue;
    }


    restore(){
        setProperty(this.widget, this.propertyName, this.oldValue);
    }
}

export class Motion extends MathEntity {
    propertyChanges : PropertyChange[] = [];

    constructor(env: Env, obj : { propertyChanges : PropertyChange[] }){
        super(env, obj);
        this.propertyChanges = obj.propertyChanges;
    }


    addPropertyChange(widget : Widget, propertyName : string, oldValue : any, newValue : any){
        msg(`add Property Change ${propertyName} ${oldValue}=>${newValue}`);
        this.propertyChanges.push( new PropertyChange({ widget, propertyName, oldValue, newValue }) );
    }

    reading(): Reading {
        throw new MyError();
    }

    async animate(speech : AbstractSpeech){
        const startTime = Date.now();
        while(true){
            const endTime = Date.now();
            let rate = (endTime - startTime) / 3000;
            if(getPlayMode(this.env) == PlayMode.fastForward){
                rate *= 3;
            }
            if(1 < rate){
                break;
            }

            for(const property_change of this.propertyChanges){

                if(property_change.widget instanceof Point && property_change.propertyName == "position"){
                    const point = property_change.widget;

                    const midway_position = Vec2.interpolate(property_change.oldValue, property_change.newValue, rate);
                    point.setPosition(midway_position);
                }
            }

            this.env.view!.dirty = true;
            this.env.view!.updateShapes();
            await sleep(10);
        }
    }

    restorePropertyChanges(){
        this.propertyChanges.reverse().forEach(x => x.restore());
    }
}

console.log(`Loaded: geometry`);

export function isMotion(obj : any) : obj is Motion {
    return obj instanceof Motion;
}
