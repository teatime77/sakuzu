/**
 * @file plane/ts/dimension_symbol.ts
 * @brief 角・長さ・寸法の表示記号を定義し、記号の表示と幾何関係を更新する。
 */
import type { Env } from "./env";
import { MyError, Reading, TT, Vec2, assert, permutation, range } from "@i18n";
import { drawLine, fromXPixScale, fromYPixScale } from "./canvas_coordinates";
import { Angle__numMarks, Angle__outerAngleScale, NotationState } from "./display_settings";
import { inRange, toDegree } from "./geometry_math";
import type { MathEntity, TextBlock } from "./json";
import { Mylist, angleKey, getCommonLineOfPoints, getCommonPointOfLines } from "./relations";
import type { AbstractLine, ArcByRadius, CircleByRadius, Point } from "./shape";
import { Shape, pairKey } from "./shape";
/**
 * @brief 二線の向きと共通点で定義する角記号を表す。
 */
export class Angle extends Shape {
    /**
     * @brief 角印の種類。
     */
    angleMark!  : number;
    /**
     * @brief 一方の線。
     */
    lineA       : AbstractLine;
    /**
     * @brief 線Aをたどる向き。正逆を1と-1で表す。
     */
    directionA  : number;
    /**
     * @brief 線Aの向きを反映した方向ベクトル。
     */
    eA          : Vec2;

    /**
     * @brief 他方の線。
     */
    lineB       : AbstractLine;
    /**
     * @brief 線Bをたどる向き。正逆を1と-1で表す。
     */
    directionB  : number;
    /**
     * @brief 線Bの向きを反映した方向ベクトル。
     */
    eB          : Vec2;

    /**
     * @brief 二線の共通頂点。
     */
    intersection! : Point;

    /**
     * @brief 外側の角印として扱う指定。
     */
    outerAngle : boolean = false;

    /**
     * @brief 二線の向きと共通点で定義する角記号を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 角印の種類。
         */
        angleMark : number,
        /**
         * @brief 一方の線。
         */
        lineA : AbstractLine,
        /**
         * @brief 線Aをたどる向き。正逆を1と-1で表す。
         */
        directionA : number,
        /**
         * @brief 他方の線。
         */
        lineB : AbstractLine,
        /**
         * @brief 線Bをたどる向き。正逆を1と-1で表す。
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
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return 取得・生成した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "angleMark"
        ]);
    }

    /**
     * @brief 名称を更新し、付随する文字表示へ反映する。
     * @param name 対象の名前。
     */
    setName(name : string){
        super.setName(name);
        this.setCaptionPosition();
    }

    /**
     * @brief 角記号の印の種類を変更する。
     * @param angle_mark 角印の種類。
     */
    setAngleMark(angle_mark : number){
        this.angleMark = angle_mark;
        if(angle_mark == NotationState.Angle__RightAngleMark){
            this.env.relations.rightAngles.add(this);
        }
    }

    /**
     * @brief 角記号が直角の印か調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isRightAngle() : boolean {
        return this.angleMark == NotationState.Angle__RightAngleMark;
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return [ this.lineA, this.lineB ];
    }

    /**
     * @brief 二つの向きから表示する角度範囲を求める。
     * @return 宣言した順に結果を並べた組。
     */
    startEndAngle() : [number, number] {
        const e1 = this.lineA.e.mul(this.directionA);
        const e2 = this.lineB.e.mul(this.directionB);

        const start = Math.atan2(e1.y, e1.x);
        const end   = Math.atan2(e2.y, e2.x);

        return [start, end];
    }

    /**
     * @brief 同じ側に重なる角記号の表示半径の追加分を求める。
     * @return 取得・生成した数値。
     */
    radiusPlus(){
        return this.outerAngle ? Angle__outerAngleScale * this.env.angleRadius! : 0;
    }

    /**
     * @brief 指定距離または位置が選択のしきい値内か調べる。
     * @param position 位置を表す二次元座標。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
     * @brief 保持する入力から計算値を更新する。
     */
    calc(){
        const idx = this.env.view!.shapes.indexOf(this);
        let shapes = (idx == -1 ? this.env.view!.shapes : this.env.view!.shapes.slice(0, idx));

        this.outerAngle = shapes.some(
            /**
             * @brief 条件を満たす要素があるか調べるための判定を行う。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof Angle && this.intersection == x.intersection && (this.commonLineAA(x) || this.commonLineBB(x)) );

        this.setCaptionPosition();
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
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
     * @brief 角の向きに合わせて名称表示の位置を設定する。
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
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading() : Reading {
        return new Reading(this, TT('Draw an angle.'), []);
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();

        const key = angleKey(this.lineA, this.directionA, this.lineB, this.directionB, this.intersection);
        this.env.relations.angleMap.set(key, this);
    }

    /**
     * @brief 角記号を構成する二線を取得する。
     * @return 宣言した順に結果を並べた組。
     */
    lines() : [AbstractLine, AbstractLine] {
        return [this.lineA, this.lineB];
    }

    /**
     * @brief 二角の始まり側の線と向きが一致するか調べる。
     * @param angle 対象の角。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    commonLineAA(angle : Angle) : boolean {
        return this.lineA == angle.lineA && this.directionA == angle.directionA;
    }

    /**
     * @brief この角の終わり側と他の角の始まり側が連結するか調べる。
     * @param angle 対象の角。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    commonLineBA(angle : Angle) : boolean {
        return this.lineB == angle.lineA && this.directionB == angle.directionA;
    }

    /**
     * @brief 二角の終わり側の線と向きが一致するか調べる。
     * @param angle 対象の角。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    commonLineBB(angle : Angle) : boolean {
        return this.lineB == angle.lineB && this.directionB == angle.directionB;
    }
}

/**
 * @brief 基準線から離して表示する寸法線を表す。
 */
export class DimensionLine extends Shape {
    /**
     * @brief 基準となる端点。
     */
    pointA : Point;
    /**
     * @brief もう一方の端点。
     */
    pointB : Point;
    /**
     * @brief 寸法線を基準線から離す量。
     */
    shift  : number;

    /**
     * @brief 基準線に垂直な単位方向。
     */
    normal! : Vec2;
    /**
     * @brief 寸法線の離れ量を表すベクトル。
     */
    shiftVec! : Vec2;
    /**
     * @brief 中心点または中央の座標。
     */
    center! : Vec2;
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text : string = "";

    /**
     * @brief 基準線から離して表示する寸法線を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 図形名や値を表示する文字要素。
         */
        caption : TextBlock,
        /**
         * @brief 基準となる端点。
         */
        pointA : Point,
        /**
         * @brief もう一方の端点。
         */
        pointB : Point,
        /**
         * @brief 寸法線を基準線から離す量。
         */
        shift : number }){
        super(env, obj);
        this.pointA    = obj.pointA;
        this.pointB    = obj.pointB;
        this.shift     = obj.shift;

        this.calc();
    }


    /**
     * @brief 寸法線の離れ量を更新して配置を計算し直す。
     * @param shift 基準線から寸法線を離す量。
     */
    setShift(shift : number){
        this.shift = shift;
        this.calc();
        this.env.view!.dirty = true;
    }

    /**
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return 取得・生成した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "text"
        ])
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return [ this.pointA, this.pointB ];
    }

    /**
     * @brief 保持する入力から計算値を更新する。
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
     * @brief 図形の現在位置に合わせて付随する名称・寸法文字を移動する。
     */
    updateCaption(){
        const [text_width, text_height] = this.caption!.getSize();
        const x = this.center.x - fromXPixScale(this.env, 0.5 * text_width);
        const y = this.center.y + fromYPixScale(this.env, 0.5 * text_height);

        this.caption!.setTextPosition(x, y);
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw() : void {
        if(this.caption == undefined){
            throw new MyError();
        }

        const A = this.pointA.position;
        const B = this.pointB.position;
        const AB = B.sub(A);

        const A_shift = A.add(this.shiftVec);
        const B_shift = B.add(this.shiftVec);

        const shift_pix_len = this.env.view!.toXPixScale(Math.abs(this.shift));
        const ratio = (shift_pix_len + 5) / shift_pix_len;
        const shift_plus = this.shiftVec.mul(ratio);
        const A_shift_plus = A.add(shift_plus);
        const B_shift_plus = B.add(shift_plus);

        const A_shift_inside = A_shift.add(AB.mul( 1/3));
        const B_shift_inside = B_shift.add(AB.mul(-1/3));

        const degree = toDegree( Math.atan2(-AB.y, AB.x) );
        this.caption.setRotation(degree);

        this.env.view!.drawLine(this, A, A_shift_plus);
        this.env.view!.drawLine(this, B, B_shift_plus);

        this.env.view!.drawLine(this, A_shift, A_shift_inside);
        this.env.view!.drawLine(this, B_shift, B_shift_inside);
    }
}

/**
 * @brief 二点間の長さ記号を表す。
 */
export class LengthSymbol extends Shape {

    /**
     * @brief 基準となる端点。
     */
    pointA : Point;
    /**
     * @brief もう一方の端点。
     */
    pointB : Point;
    /**
     * @brief 長さ記号の印の種類。
     */
    lengthKind : number;
    /**
     * @brief 参照する線。
     */
    line? : AbstractLine;
    /**
     * @brief 参照する円または円弧。
     */
    circle? : CircleByRadius | ArcByRadius;

    /**
     * @brief 二点間の長さ記号を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 基準となる端点。
         */
        pointA : Point,
        /**
         * @brief もう一方の端点。
         */
        pointB : Point,
        /**
         * @brief 長さ記号の印の種類。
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
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return 取得・生成した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "lengthKind",
            "line"
        ])
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return [ this.pointA, this.pointB ];
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointA, this.pointB);
    }

    /**
     * @brief 二端点の中点を求める。
     * @return 取得・生成した二次元ベクトル。
     */
    center() : Vec2 {
        const A = this.pointA.position;
        const B = this.pointB.position;

        return A.add(B).mul(0.5);
    }

    /**
     * @brief 指定距離または位置が選択のしきい値内か調べる。
     * @param position 位置を表す二次元座標。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        const center = this.center();
        const real_distance = center.distance(position);
        return this.env.view!.isNear(real_distance);
    }

    /**
     * @brief 二端点間の距離を求める。
     * @return 取得・生成した数値。
     */
    length() : number {
        const A = this.pointA.position;
        const B = this.pointB.position;

        return A.distance(B);
    }

    /**
     * @brief 頂点集合または対象が等しいか調べる。
     * @param lengthSymbol 対象の長さ記号。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isEqual(lengthSymbol : LengthSymbol) : boolean {
        const equal_length_set = this.env.relations.equalLengths.find(
            /**
             * @brief 検索対象の要素が条件を満たすか調べる。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.has(this));
        if(equal_length_set != undefined){
            return equal_length_set.has(lengthSymbol);
        }

        return false;
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw() : void {
        this.env.view!.drawLine(this, this.pointA.position, this.pointB.position);

        const tick_half_length = fromXPixScale(this.env, 10);

        const A = this.pointA.position;
        const B = this.pointB.position;
        const AB = B.sub(A);

        const e = AB.unit()
        const center = this.center();

        if(this.lengthKind == 0){

            const e45 = e.rot45();

            const tick_1 = center.add( e45.mul(- tick_half_length) );
            const tick_2 = center.add( e45.mul(  tick_half_length) );

            drawLine(this.env, this, tick_1, tick_2);
            return;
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

        for(const idx of range(this.lengthKind)){
            const shift = shifts[idx];
            const pos = center.add(e.mul(shift * tick_half_length));

            const tick_1 = pos.add( normal_minus );
            const tick_2 = pos.add( normal_plus );

            drawLine(this.env, this, tick_1, tick_2);
        }
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        return this.textReading(TT("Draw a length symbol."));
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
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

                this.circle = circles.find(
                    /**
                     * @brief 検索対象の要素が条件を満たすか調べる。
                     * @param x X成分または演算の入力値。
                     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                     */
                    x => x.includesPoint(point)) as CircleByRadius | ArcByRadius;
                if(this.circle != undefined){
                    break;
                }
            }
        }
    }

    /**
     * @brief 記号の二端点を取得する。
     * @return 宣言した順に結果を並べた組。
     */
    points() : [Point, Point] {
        return [this.pointA, this.pointB];
    }

}

console.log(`Loaded: dimension-symbol`);

/**
 * @brief 対象が二線の向きと共通点で定義する角記号かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isAngle(obj : any) : obj is Angle {
    return obj instanceof Angle;
}

/**
 * @brief 対象が二点間の長さ記号かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isLengthSymbol(obj : any) : obj is LengthSymbol {
    return obj instanceof LengthSymbol;
}

/**
 * @brief 等角とする二記号の名称と印を現在の規則でそろえる。
 * @param env 状態と表示を所有する作図環境。
 * @param angles 対象の角の配列。
 */
export function Angle__setEqualAngleMarks(env: Env, angles : Angle[]){
    assert(angles.length == 2 && angles.every(
        /**
         * @brief すべての要素に要求する条件を判定する。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => isAngle(x)));

    const named_angle = angles.find(
        /**
         * @brief 検索対象の要素が条件を満たすか調べる。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.name != "");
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
                angles.forEach(
                    /**
                     * @brief 各要素へ表示・状態の更新を適用する。
                     * @param x X成分または演算の入力値。
                     */
                    x => x.setAngleMark(NotationState.Angle__RightAngleMark));
                return;
            }
        }
    }

    if(angles.some(
        /**
         * @brief 条件を満たす要素があるか調べるための判定を行う。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.isRightAngle())){
        // msg("Angle Equality:Since one angle is a right angle, the other angle is also a right angle.");
        angles.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.setAngleMark(NotationState.Angle__RightAngleMark));
    }
    else{

        const max_angleMark = Math.max(... angles.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した数値。
             */
            x => x.angleMark));
        if(max_angleMark != NotationState.Angle__DefaultAngleMark){
            angles.forEach(
                /**
                 * @brief 各要素へ表示・状態の更新を適用する。
                 * @param x X成分または演算の入力値。
                 * @return 取得・生成した数値。
                 */
                x => x.angleMark = max_angleMark);
        }
        else{
            const all_angles = env.view!.allShapes().filter(
                /**
                 * @brief 条件を満たす要素を残す。
                 * @param x X成分または演算の入力値。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => isAngle(x));
            if(all_angles.length == 0){

                angles.forEach(
                    /**
                     * @brief 各要素へ表示・状態の更新を適用する。
                     * @param x X成分または演算の入力値。
                     * @return 取得・生成した数値。
                     */
                    x => x.angleMark = NotationState.Angle__DefaultAngleMark + 1);
            }
            else{

                const max_all_angleMark = Math.max(... all_angles.map(
                    /**
                     * @brief 各要素を出力用の値へ変換する。
                     * @param x X成分または演算の入力値。
                     * @return 取得・生成した数値。
                     */
                    x => x.angleMark));
                angles.forEach(
                    /**
                     * @brief 各要素へ表示・状態の更新を適用する。
                     * @param x X成分または演算の入力値。
                     * @return 取得・生成した数値。
                     */
                    x => x.angleMark = max_all_angleMark + 1);
            }
        }
    }
}

/**
 * @brief 等長とする二記号の印を既存の種類に合わせる。
 * @param env 状態と表示を所有する作図環境。
 * @param lengthSymbols 対象の長さ記号の配列。
 */
export function LengthSymbol__setEqualLengthKinds(env: Env, lengthSymbols : LengthSymbol[]){
    assert(lengthSymbols.every(
        /**
         * @brief すべての要素に要求する条件を判定する。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => isLengthSymbol(x)));

    const max_lengthKind = Math.max(... lengthSymbols.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した数値。
         */
        x => x.lengthKind));
    if(max_lengthKind != NotationState.LengthSymbol__DefaultLengthKind){
        lengthSymbols.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した数値。
             */
            x => x.lengthKind = max_lengthKind);
    }
    else{
        const all_lengthSymbols = env.view!.allShapes().filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => isLengthSymbol(x));
        if(all_lengthSymbols.length == 0){

            lengthSymbols.forEach(
                /**
                 * @brief 各要素へ表示・状態の更新を適用する。
                 * @param x X成分または演算の入力値。
                 * @return 取得・生成した数値。
                 */
                x => x.lengthKind = NotationState.LengthSymbol__DefaultLengthKind + 1);
        }
        else{

            const max_all_lengthKind = Math.max(... all_lengthSymbols.map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param x X成分または演算の入力値。
                 * @return 取得・生成した数値。
                 */
                x => x.lengthKind));
            lengthSymbols.forEach(
                /**
                 * @brief 各要素へ表示・状態の更新を適用する。
                 * @param x X成分または演算の入力値。
                 * @return 取得・生成した数値。
                 */
                x => x.lengthKind = max_all_lengthKind + 1);
        }
    }
}
