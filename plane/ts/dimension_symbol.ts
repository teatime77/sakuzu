/**
 * 角・寸法線・寸法記号のモデルと描画。等角・等長の登録はrelations.tsと連携する。
 */
import type { MathEntityJSON } from "./shape_json";
import type { Env } from "./env";
import { MyError, Reading, TT, Vec2, areSetsEqual, assert, permutation, range } from "@i18n";
import { drawLine, fromXPixScale, fromYPixScale } from "./canvas_coordinates";
import { Angle__numMarks, Angle__outerAngleScale, NotationState } from "./display_settings";
import { Midpoint } from "./geometry";
import { inRange, toDegree } from "./geometry_math";
import type { MathEntity, TextBlock } from "./json";
import { Mylist, addEqualLengths, angleKey, getCommonLineOfPoints, getCommonPointOfLines } from "./relations";
import type { AbstractLine, ArcByRadius, CircleByRadius, Point } from "./shape";
import { Shape, pairKey } from "./shape";
/**
 * 二直線の向きと交点で定まる角の表示記号。
 */
export class Angle extends Shape {
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("Angle"),
            className: "Angle",
            lineA: this.lineA.id,
            directionA: this.directionA,
            lineB: this.lineB.id,
            directionB: this.directionB,
            intersection: this.intersection.id,
            angleMark: this.angleMark,
            outerAngle: this.outerAngle,
        };
    }

    /**
     * 等角の区別に用いる表示記号番号。
     */
    angleMark!  : number;
    /**
     * 定義に用いる一つ目の直線。
     */
    lineA       : AbstractLine;
    /**
     * 一つ目の直線について選択した向き。
     */
    directionA  : number;
    /**
     * 一つ目の辺に対応する方向ベクトル。
     */
    eA          : Vec2;

    /**
     * 定義に用いる二つ目の直線。
     */
    lineB       : AbstractLine;
    /**
     * 二つ目の直線について選択した向き。
     */
    directionB  : number;
    /**
     * 二つ目の辺に対応する方向ベクトル。
     */
    eB          : Vec2;

    /**
     * 角の頂点となる交点。
     */
    intersection! : Point;

    /**
     * 外角を表示するかどうか。
     */
    outerAngle : boolean = false;

    /**
     * Angleの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 等角の区別に用いる表示記号番号。
         */
        angleMark : number,
        /**
         * 定義に用いる一つ目の直線。
         */
        lineA : AbstractLine,
        /**
         * 一つ目の直線について選択した向き。
         */
        directionA : number,
        /**
         * 定義に用いる二つ目の直線。
         */
        lineB : AbstractLine,
        /**
         * 二つ目の直線について選択した向き。
         */
        directionB : number }){
        super(env, obj);

        assert(obj.angleMark != undefined);
        this.setAngleMark(obj.angleMark);

        this.lineA       = obj.lineA;
        this.directionA  = obj.directionA;

        this.lineB       = obj.lineB;
        this.directionB  = obj.directionB;

        this.eA          = this.lineA.e.mul(this.directionA);
        this.eB          = this.lineB.e.mul(this.directionB);

        this.intersection = getCommonPointOfLines(env, this.lineA, this.lineB)!;
        if(this.intersection == undefined){
            throw new MyError();
        }
    }


    /**
     * 属性画面で扱うプロパティ名を返す。
     */
    getProperties(){
        return super.getProperties().concat([
            "angleMark"
        ]);
    }

    /**
     * 名前を更新し、名前を表示する文字ブロックへ反映する。
     */
    setName(name : string){
        super.setName(name);
        this.setCaptionPosition();
    }

    /**
     * 角記号の番号を設定し、直角記号なら直角の関係を登録する。
     */
    setAngleMark(angle_mark : number){
        this.angleMark = angle_mark;
        if(angle_mark == NotationState.Angle__RightAngleMark){
            this.env.relations.rightAngles.add(this);
        }
    }

    /**
     * 直角記号を持つ角かを判定する。
     */
    isRightAngle() : boolean {
        return this.angleMark == NotationState.Angle__RightAngleMark;
    }

    /**
     * 再計算や順序設定で先に処理する依存先を返す。
     */
    dependencies() : MathEntity[] {
        return [ this.lineA, this.lineB ];
    }

    /**
     * 指定した二直線の向きから開始角・終了角をラジアンで返す。
     */
    startEndAngle() : [number, number] {
        const e1 = this.lineA.e.mul(this.directionA);
        const e2 = this.lineB.e.mul(this.directionB);

        const start = Math.atan2(e1.y, e1.x);
        const end   = Math.atan2(e2.y, e2.x);

        return [start, end];
    }

    /**
     * 外角の表示に加える半径の増分を返す。
     */
    radiusPlus(){
        return this.outerAngle ? Angle__outerAngleScale * this.env.angleRadius! : 0;
    }

    /**
     * 指定した作図座標が、この図形を選択できる近傍かを判定する。
     */
    isNear(position : Vec2) : boolean {
        const distance = this.intersection.position.distance(position);

        let radius = this.env.angleRadius! * 1.2;

        let near_radius;
        if(this.outerAngle){
            const outer_radius = radius + this.radiusPlus();
            near_radius = (radius <= distance && distance < outer_radius);
        }
        else{
            near_radius = distance <= radius;
        }

        if(near_radius){

            const [start, end] = this.startEndAngle();

            // the vector from the intersection to position.
            const v = position.sub(this.intersection.position);

            const theta = Math.atan2(v.y, v.x);
            return inRange(start, theta, end);
        }

        return false;
    }

    /**
     * 定義元の現在値から図形の計算値を更新する。
     */
    calc(){
        const idx = this.env.view!.shapes.indexOf(this);
        let shapes = (idx == -1 ? this.env.view!.shapes : this.env.view!.shapes.slice(0, idx));

        this.outerAngle = shapes.some(x => x instanceof Angle && this.intersection == x.intersection && (this.commonLineAA(x) || this.commonLineBB(x)) );

        this.setCaptionPosition();
    }

    /**
     * この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        assert(this.angleMark < Angle__numMarks);

        const [start, end] = this.startEndAngle();

        const center = this.intersection.position;

        if(this.isRightAngle()){

            const vx = (new Vec2(this.env.angleRadius!, 0)).rot(start);
            const vy = (new Vec2(this.env.angleRadius!, 0)).rot(end);
            const positions : Vec2[] = [
                center, center.add(vx), center.add(vx).add(vy), center.add(vy)
            ];
            this.env.view!.drawPolygon(this, positions);
        }
        else{

            const scales = [ 1, 0.6, 1.4, 2.0, 2.5, 3.0];

            for(const i of range(this.angleMark)){
                assert(i < scales.length);
                const radius = this.env.angleRadius! * scales[i] + this.radiusPlus();
                this.env.view!.drawArc(this, center, radius, start, end);
            }
        }
    }

    /**
     * 角の両辺の中間方向へ名前の表示を配置する。
     */
    setCaptionPosition(){
        if(this.caption == undefined){
            return;
        }

        let [start, end] = this.startEndAngle();
        if(start > end){
            end += 2 * Math.PI;
        }
        const mid_angle = (start + end) / 2;
        const center = this.intersection.position;

        const radius = this.env.angleRadius! * 2 + this.radiusPlus();

        const dx = radius * Math.cos(mid_angle);
        const dy = radius * Math.sin(mid_angle);
        const caption_center = center.add(new Vec2(dx, dy));
        const caption_center_pix = this.env.view!.toPixPosition(caption_center);

        const rect = this.caption.div.getBoundingClientRect();
        const x = caption_center_pix.x - 0.5 * rect.width;
        const y = caption_center_pix.y - 0.5 * rect.height;

        this.caption.div.style.left = `${x}px`;
        this.caption.div.style.top  = `${y}px`;
    }

    /**
     * 読み上げに用いる構造を返す。
     */
    reading() : Reading {
        return new Reading(this, TT('Draw an angle.'), []);
    }

    /**
     * この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();

        const key = angleKey(this.lineA, this.directionA, this.lineB, this.directionB, this.intersection);
        this.env.relations.angleMap.set(key, this);
    }

    /**
     * 角を構成する二つの直線を返す。
     */
    lines() : [AbstractLine, AbstractLine] {
        return [this.lineA, this.lineB];
    }

    /**
     * 双方の一つ目の直線と向きが一致するかを判定する。
     */
    commonLineAA(angle : Angle) : boolean {
        return this.lineA == angle.lineA && this.directionA == angle.directionA;
    }

    /**
     * 自身の二つ目と相手の一つ目の直線・向きが一致するかを判定する。
     */
    commonLineBA(angle : Angle) : boolean {
        return this.lineB == angle.lineA && this.directionB == angle.directionA;
    }

    /**
     * 双方の二つ目の直線と向きが一致するかを判定する。
     */
    commonLineBB(angle : Angle) : boolean {
        return this.lineB == angle.lineB && this.directionB == angle.directionB;
    }
}

/**
 * 二点間の寸法を、ずらした補助線と名前で表示する図形。
 */
export class DimensionLine extends Shape {
    /**
     * 端点・ずらす量・専用ラベルを保存し、計算済みの法線と中心は保存しない。
     */
    override toJson(): MathEntityJSON {
        if (!this.caption) {
            throw new MyError(`図形JSON: 寸法線のラベルがありません (id=${this.id})`);
        }
        return {
            ...this.jsonProperties("DimensionLine"),
            className: "DimensionLine",
            pointA: this.pointA.id,
            pointB: this.pointB.id,
            shift: this.shift,
            text: this.text,
            caption: this.caption.id,
        };
    }
    /**
     * 定義に用いる一つ目の点。
     */
    pointA : Point;
    /**
     * 定義に用いる二つ目の点。
     */
    pointB : Point;
    /**
     * 基準からずらす量。
     */
    shift  : number;

    /**
     * 二つの端点を結ぶ線分の単位法線ベクトル。
     */
    normal! : Vec2;
    /**
     * 寸法線を法線方向へずらす変位。
     */
    shiftVec! : Vec2;
    /**
     * ずらす量を反映した寸法線の中心位置。
     */
    center! : Vec2;
    /**
     * 表示または処理の対象となる文字列。
     */
    text : string = "";

    /**
     * DimensionLineの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 図形に添える名前・説明の表示。
         */
        caption : TextBlock,
        /**
         * 定義に用いる一つ目の点。
         */
        pointA : Point,
        /**
         * 定義に用いる二つ目の点。
         */
        pointB : Point,
        /**
         * 基準からずらす量。
         */
        shift : number,
        /**
         * 保存した文字属性。省略時は通常作図の既定値を使う。
         */
        text?: string }){
        super(env, obj);
        this.pointA    = obj.pointA;
        this.pointB    = obj.pointB;
        this.shift     = obj.shift;
        this.text = obj.text ?? "";
        this.caption!.parent = this;

        this.calc();
    }


    /**
     * 寸法線をずらす量を更新し、位置を再計算して再描画を要求する。
     */
    setShift(shift : number){
        this.shift = shift;
        this.calc();
        this.env.view!.dirty = true;
    }

    /**
     * 属性画面で扱うプロパティ名を返す。
     */
    getProperties(){
        return super.getProperties().concat([
            "text"
        ])
    }

    /**
     * 再計算や順序設定で先に処理する依存先を返す。
     */
    dependencies() : MathEntity[] {
        return [ this.pointA, this.pointB ];
    }

    /**
     * 定義元の現在値から図形の計算値を更新する。
     */
    calc(){
        const A = this.pointA.position;
        const B = this.pointB.position;
        const AB = B.sub(A);

        this.normal = AB.rot90().unit();
        this.shiftVec = this.normal.mul(this.shift);
        this.center = A.add(B).mul(0.5).add(this.shiftVec);

        this.updateCaption();
    }

    /**
     * 寸法文字の大きさを測り、寸法線の中心へ名前を配置する。
     */
    updateCaption(){
        const [text_width, text_height] = this.caption!.getSize();
        const x = this.center.x - fromXPixScale(this.env, 0.5 * text_width);
        const y = this.center.y + fromYPixScale(this.env, 0.5 * text_height);

        this.caption!.setTextPosition(x, y);
    }

    /**
     * この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        if(this.caption == undefined){
            throw new MyError();
        }

        const AB = this.pointB.position.sub(this.pointA.position);
        const degree = toDegree(Math.atan2(-AB.y, AB.x));
        this.caption.setRotation(degree);
        for (const [start, end] of this.drawingSegments()) {
            this.env.view!.drawLine(this, start, end);
        }
    }

    /**
     * 寸法線と補助線の四線分を返す。描画と平行記号の占有領域計算で共有する。
     * ずらし量0では補助線を延長せず、0除算による非有限な座標を作らない。
     */
    drawingSegments(): [Vec2, Vec2][] {
        const A = this.pointA.position;
        const B = this.pointB.position;
        const AB = B.sub(A);

        const A_shift = A.add(this.shiftVec);
        const B_shift = B.add(this.shiftVec);

        const shift_pix_len = this.env.view!.toXPixScale(Math.abs(this.shift));
        const ratio = shift_pix_len > 0 ? (shift_pix_len + 5) / shift_pix_len : 1;
        const shift_plus = this.shiftVec.mul(ratio);
        const A_shift_plus = A.add(shift_plus);
        const B_shift_plus = B.add(shift_plus);

        const A_shift_inside = A_shift.add(AB.mul( 1/3));
        const B_shift_inside = B_shift.add(AB.mul(-1/3));

        return [[A, A_shift_plus], [B, B_shift_plus], [A_shift, A_shift_inside], [B_shift, B_shift_inside]];
    }
}

/**
 * 二点間の長さと等長の表示記号を結び付ける図形。
 */
export class LengthSymbol extends Shape {
    /**
     * この要素の保存用属性を返す。図形への参照はIDとして記録する。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("LengthSymbol"),
            className: "LengthSymbol",
            pointA: this.pointA.id,
            pointB: this.pointB.id,
            lengthKind: this.lengthKind,
        };
    }


    /**
     * 定義に用いる一つ目の点。
     */
    pointA : Point;
    /**
     * 定義に用いる二つ目の点。
     */
    pointB : Point;
    /**
     * 寸法記号の表示種類。
     */
    lengthKind : number;
    /**
     * 定義の参照元となる直線。
     */
    line? : AbstractLine;
    /**
     * 定義の参照元となる円。
     */
    circle? : CircleByRadius | ArcByRadius;

    /**
     * LengthSymbolの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(env: Env, obj : {
        /**
         * 定義に用いる一つ目の点。
         */
        pointA : Point,
        /**
         * 定義に用いる二つ目の点。
         */
        pointB : Point,
        /**
         * 寸法記号の表示種類。
         */
        lengthKind : number }){
        super(env, obj);

        if(obj.lengthKind == undefined){
            throw new MyError("length kind is undefined.")
        }

        this.pointA = obj.pointA;
        this.pointB = obj.pointB;
        this.lengthKind = obj.lengthKind;
    }


    /**
     * 属性画面で扱うプロパティ名を返す。
     */
    getProperties(){
        return super.getProperties().concat([
            "lengthKind",
            "line"
        ])
    }

    /**
     * 再計算や順序設定で先に処理する依存先を返す。
     */
    dependencies() : MathEntity[] {
        return [ this.pointA, this.pointB ];
    }

    /**
     * 自身と所有する数学的要素を指定配列へ追加する。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointA, this.pointB);
    }

    /**
     * 二つの端点の中間位置を返す。
     */
    center() : Vec2 {
        const A = this.pointA.position;
        const B = this.pointB.position;

        return A.add(B).mul(0.5);
    }

    /**
     * 指定した作図座標が、この図形を選択できる近傍かを判定する。
     */
    isNear(position : Vec2) : boolean {
        const center = this.center();
        const real_distance = center.distance(position);
        return this.env.view!.isNear(real_distance);
    }

    /**
     * 二つの定義点の距離を返す。
     */
    length() : number {
        const A = this.pointA.position;
        const B = this.pointB.position;

        return A.distance(B);
    }

    /**
     * 登録済みの等長集合に相手の寸法記号が含まれるかを判定する。
     */
    isEqual(lengthSymbol : LengthSymbol) : boolean {
        const equal_length_set = this.env.relations.equalLengths.find(x => x.has(this));
        if(equal_length_set != undefined){
            return equal_length_set.has(lengthSymbol);
        }

        return false;
    }

    /**
     * この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        this.env.view!.drawLine(this, this.pointA.position, this.pointB.position);

        for (const [start, end] of this.markSegments()) {
            drawLine(this.env, this, start, end);
        }
    }

    /**
     * 寸法記号の印を構成する線分を返す。支持する線分自体は含めない。
     * 描画とparallel_marks.tsの重なり判定で同じ座標を使い、寸法記号の配置は変更しない。
     */
    markSegments(): [Vec2, Vec2][] {
        const tick_half_length = fromXPixScale(this.env, 10);

        const A = this.pointA.position;
        const B = this.pointB.position;
        const AB = B.sub(A);

        const e = AB.unit();
        const center = this.center();

        if(this.lengthKind == 0){

            const e45 = e.rot45();

            const tick_1 = center.add( e45.mul(- tick_half_length) );
            const tick_2 = center.add( e45.mul(  tick_half_length) );

            return [[tick_1, tick_2]];
        }

        const normal = e.rot90();
        const normal_minus = normal.mul(- tick_half_length);
        const normal_plus  = normal.mul(  tick_half_length);

        let shifts : number[];
        if(this.lengthKind % 2 == 1){

            shifts = [ 0, 1, -1, 2, -2 ];
        }
        else{
            shifts = [ 0.5, -0.5, 1.5, -1.5, 2.5, -2.5 ];
        }
        assert(this.lengthKind < shifts.length);

        const segments: [Vec2, Vec2][] = [];
        for(const idx of range(this.lengthKind)){
            const shift = shifts[idx];
            const pos = center.add(e.mul(shift * tick_half_length));

            const tick_1 = pos.add( normal_minus );
            const tick_2 = pos.add( normal_plus );

            segments.push([tick_1, tick_2]);
        }
        return segments;
    }

    /**
     * 同一直線上の寸法記号から、中点を共有する等長の候補を探す。
     */
    findEqualLengthByMidPoint(){
        const all_shapes = this.env.view!.allShapes();

        const length_symbols = all_shapes.filter(x => x instanceof LengthSymbol && x != this && x.line == this.line) as LengthSymbol[];
        if(length_symbols.length == 0){
            // msg(`no length-symbol:${this.id}`);

            // (all_shapes.filter(x => x instanceof LengthSymbol) as LengthSymbol[]).forEach(x => msg(`${x.id} line:${x.line!.id}`))
            return;
        }

        for(const length_symbol of length_symbols){
            // msg(`length-symbol on line: ${this.id} ${length_symbol.id}`);

            const points = this.points().concat(length_symbol.points());

            const mid_points = all_shapes.filter(x => x instanceof Midpoint && areSetsEqual([x, x.pointA, x.pointB], points)) as Midpoint[];
            for(const mid_point of mid_points){
                if(this.points().includes(mid_point) && length_symbol.points().includes(mid_point)){
                    addEqualLengths(this.env, this, length_symbol);
                    // msg(`equal-length-by-midpoint:${this.id} mid:${mid_point.id} ${length_symbol.id}`);
                    return;
                }
            }
        }
    }

    /**
     * 読み上げに用いる構造を返す。
     */
    reading(): Reading {
        return this.textReading(TT("Draw a length symbol."));
    }

    /**
     * この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();

        this.pointA.setRelations();
        this.pointB.setRelations();

        const key = pairKey(this.pointA, this.pointB);
        this.env.relations.pointsToLengthSymbol.set(key, this);

        this.line = getCommonLineOfPoints(this.env, this.pointA, this.pointB);

        this.circle = undefined;

        for(const [center, point] of [[this.pointA, this.pointB], [this.pointB, this.pointA]]){
            const circles = Mylist(this.env.relations.centerOfCircleArcs.get(center));
            if(circles.length != 0){

                this.circle = circles.find(x => x.includesPoint(point)) as CircleByRadius | ArcByRadius;
                if(this.circle != undefined){
                    break;
                }
            }
        }

        this.findEqualLengthByMidPoint();
    }

    /**
     * 寸法を定義する二つの端点を返す。
     */
    points() : [Point, Point] {
        return [this.pointA, this.pointB];
    }

}

console.log(`Loaded: dimension-symbol`);

/**
 * 対象がAngleのインスタンスかを判定する。
 */
export function isAngle(obj : any) : obj is Angle {
    return obj instanceof Angle;
}

/**
 * 対象がLengthSymbolのインスタンスかを判定する。
 */
export function isLengthSymbol(obj : any) : obj is LengthSymbol {
    return obj instanceof LengthSymbol;
}

/**
 * 既存の名前や記号に合わせて二角の等角記号を統一する。
 */
export function Angle__setEqualAngleMarks(env: Env, angles : Angle[]){
    assert(angles.length == 2 && angles.every(x => isAngle(x)));

    const named_angle = angles.find(x => x.name != "");
    if(named_angle != undefined){
        for(const angle of angles){
            if(angle != named_angle){
                angle.setAngleMark(NotationState.Angle__DefaultAngleMark);
                angle.setName(named_angle.name);
            }
        }

        return;
    }

    for(const [angle1, angle2] of permutation([angles[0], angles[1]])){
        if(angle1.intersection == angle2.intersection){
            if(angle1.lineA == angle2.lineB && angle1.lineB == angle2.lineA){

                // msg("Angle Equality:Since the two angles bisect the line, they are right angles.");
                angles.forEach(x => x.setAngleMark(NotationState.Angle__RightAngleMark));
                return;
            }
        }
    }

    if(angles.some(x => x.isRightAngle())){
        // msg("Angle Equality:Since one angle is a right angle, the other angle is also a right angle.");
        angles.forEach(x => x.setAngleMark(NotationState.Angle__RightAngleMark));
    }
    else{

        const max_angleMark = Math.max(... angles.map(x => x.angleMark));
        if(max_angleMark != NotationState.Angle__DefaultAngleMark){
            angles.forEach(x => x.angleMark = max_angleMark);
        }
        else{
            const all_angles = env.view!.allShapes().filter(x => isAngle(x));
            if(all_angles.length == 0){

                angles.forEach(x => x.angleMark = NotationState.Angle__DefaultAngleMark + 1);
            }
            else{

                const max_all_angleMark = Math.max(... all_angles.map(x => x.angleMark));
                angles.forEach(x => x.angleMark = max_all_angleMark + 1);
            }
        }
    }
}

/**
 * 既存の表示種類に合わせて寸法記号の等長表示を統一する。
 */
export function LengthSymbol__setEqualLengthKinds(env: Env, lengthSymbols : LengthSymbol[]){
    assert(lengthSymbols.every(x => isLengthSymbol(x)));

    const max_lengthKind = Math.max(... lengthSymbols.map(x => x.lengthKind));
    if(max_lengthKind != NotationState.LengthSymbol__DefaultLengthKind){
        lengthSymbols.forEach(x => x.lengthKind = max_lengthKind);
    }
    else{
        const all_lengthSymbols = env.view!.allShapes().filter(x => isLengthSymbol(x));
        if(all_lengthSymbols.length == 0){

            lengthSymbols.forEach(x => x.lengthKind = NotationState.LengthSymbol__DefaultLengthKind + 1);
        }
        else{

            const max_all_lengthKind = Math.max(... all_lengthSymbols.map(x => x.lengthKind));
            lengthSymbols.forEach(x => x.lengthKind = max_all_lengthKind + 1);
        }
    }
}
