/**
 * @file plane/ts/shape.ts
 * @brief 点・直線・円弧・多角形のモデル。定義元への依存と図形JSONへの変換を各図形が持つ。
 */
import type { Env } from "./env";
import { areSetsEqual, MyError, range, Reading, token, TT, Vec2 } from "@i18n";
import { fgColor } from "@layout";
import { fromXPixScale, fromYPixScale } from "./canvas_coordinates";
import type { Constraint } from "./constraint";
import type { LengthSymbol } from "./dimension_symbol";
import { defaultLineWidth, getModeColor, modePointRadius, OverLineWidth } from "./display_settings";
import { LineKind, ShapeMode } from "./enums";
import { calcFootOfPerpendicular, distanceFromLine, isBetweenAngles } from "./geometry_math";
import type { Widget } from "./json";
import type { EntityJSONProperties, MathEntityJSON } from "./shape_json";
import { MathEntity, TextBlock } from "./json";
import { addCenterOfCircleArcs, addEqualCircleArcs, addParallelLines, addPointOnCircleArcs, addPointOnLines, getCircleArcsByPoint, getCommonLineOfPoints, getCommonPointOfLines, getLinesByPoint, getPointsFromLine, isParallelogramPoints } from "./relations";
/**
 * @brief 対象がTriangleのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がTriangleのインスタンスかを表す真偽値。
 */
export function isTriangle(obj : any) : obj is Triangle {
    return obj instanceof Triangle;
}

/**
 * @brief 対象がPointのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がPointのインスタンスかを表す真偽値。
 */
export function isPoint(obj : any) : obj is Point {
    return obj instanceof Point;
}

/**
 * @brief 対象がPolygonのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がPolygonのインスタンスかを表す真偽値。
 */
export function isPolygon(obj : any) : obj is Polygon {
    return obj instanceof Polygon;
}

/**
 * @brief 対象がShapeのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がShapeのインスタンスかを表す真偽値。
 */
export function isShape(obj : any) : obj is Shape {
    return obj instanceof Shape;
}

/**
 * @brief 対象がAbstractLineのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がAbstractLineのインスタンスかを表す真偽値。
 */
export function isAbstractLine(obj : any) : obj is AbstractLine {
    return obj instanceof AbstractLine;
}

/**
 * @brief 対象がCircleArcのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がCircleArcのインスタンスかを表す真偽値。
 */
export function isCircleArc(obj : any) : obj is CircleArc {
    return obj instanceof CircleArc;
}

/**
 * @brief 対象がCircleのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がCircleのインスタンスかを表す真偽値。
 */
export function isCircle(obj : any) : obj is Circle {
    return obj instanceof Circle;
}

/**
 * @brief 二つの要素IDを小さい順に並べ、順序に依存しない組のキーを返す。
 * @param a 一つ目の表示要素。
 * @param b 二つ目の表示要素。
 * @return 二つの要素IDを小さい順に並べ、順序に依存しない組のキー。
 */
export function pairKey(a : Widget, b : Widget) : string {
    return a.id <= b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
}

/**
 * @brief 原点に新しい点を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @return 対象の点。
 */
export function Point__zero(env: Env) : Point {
    return Point__fromArgs(env, Vec2.zero());
}

/**
 * @brief 中心から二つの点へ向かう角度を求め、円弧に使う順序へ調整する。
 * @param center 円または回転の中心。
 * @param pointA 一つ目の点。
 * @param pointB 二つ目の点。
 * @return 円弧の開始角と終了角。単位はラジアン。
 */
export function Arc__getAngles(center : Point | Vec2, pointA : Point | Vec2, pointB : Point | Vec2) : [number, number] {
    const center_pos = ( isPoint(center) ? center.position : center);
    const pointA_pos = ( isPoint(pointA) ? pointA.position : pointA);
    const pointB_pos = ( isPoint(pointB) ? pointB.position : pointB);

    return [pointA_pos, pointB_pos].map(
        /**
         * @brief 成分ごとの差を新しいベクトルで返す。
         * @param p 1番目の比較・演算対象。
         * @return 計算または生成した二次元ベクトル。
         */
        p => p.sub(center_pos)).map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param v 演算または変換の対象となる値の並び。
         * @return 計算または取得した数値。
         */
        v => Math.atan2(v.y, v.x)) as [number, number];
}

/**
 * @brief 色・名前・拘束と、canvasへの描画を持つ図形の基底。
 */
export abstract class Shape extends MathEntity {
    /**
     * @brief 対象を識別・表示する名前。
     */
    name      : string = "";
    /**
     * @brief 描画に用いる色。
     */
    color     : string = fgColor;
    /**
     * @brief 描画する線の太さ。
     */
    lineWidth : number = defaultLineWidth;
    /**
     * @brief 図形に添える名前・説明の表示。
     */
    caption   : TextBlock | undefined;
    /**
     * @brief 図形の移動・再計算へ適用する拘束。
     */
    constraints : Constraint[] = [];

    /**
     * @brief この図形の表示内容を作図ビューへ描画する。
     */
    abstract draw() : void;

    /**
     * @brief このクラスで保存できる共通属性を組み立てる。
     * @param className 図形の種類を識別するクラス名。
     * @return 保存する図形の共通属性。
     */
    protected override jsonProperties(className: string): EntityJSONProperties {
        return {
            ...super.jsonProperties(className),
            ...(this.name !== "" ? {name: this.name} : {}),
            ...(this.color !== fgColor ? {color: this.color} : {}),
            ...(this.lineWidth !== defaultLineWidth ? {lineWidth: this.lineWidth} : {}),
            ...(this.caption ? {caption: this.caption.id} : {}),
        };
    }

    /**
     * @brief Shapeの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : any){
        super(env, obj);
        if(obj.name != undefined){
            this.name = obj.name;
        }

        if(obj.color != undefined){
            this.color = obj.color;
        }

        if(obj.lineWidth != undefined){
            this.lineWidth = obj.lineWidth;
        }

        this.caption = obj.caption;

        if(this.caption == undefined && this.name != ""){
            this.caption = this.makeCaption(this);
        }

        if(this.caption != undefined){
            this.caption.parent = this;
            this.caption.updateTextDiv();
        }
    }


    /**
     * @brief 図形名を表示する文字ブロックを、既定の相対位置で生成する。
     * @param parent 対象を所有する親オブジェクト。
     * @return 文字または数式を表示するブロック。
     */
    makeCaption(parent : MathEntity) : TextBlock {
        const x = fromXPixScale(this.env, 10);
        const y = fromYPixScale(this.env, 20);
        return new TextBlock(this.env,  { parent, text : "", isTex : false, offset : new Vec2(x, y) });
    }

    /**
     * @brief 名前を更新し、文字ブロックの内容と親図形に対する表示位置へ反映する。
     * @param name 対象を識別する名前。
     */
    setName(name : string){
        this.name = name;

        if(this.name == ""){

            if(this.caption != undefined){
                this.caption.delete(new Set<string>());
                this.caption = undefined;
            }
        }
        else{

            if(this.name != "" && this.caption == undefined){
                this.caption = this.makeCaption(this);
            }

            this.caption!.updateTextDiv();
            // 新しいラベルの初期位置は原点なので、点などの親図形に合わせて配置し直す。
            this.updateCaption();
        }

        this.env.view!.dirty = true;
    }

    /**
     * @brief 属性画面で扱うプロパティ名を返す。
     * @return 生成または取得した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "name", "color", "lineWidth", "caption"
        ]);
    }

    /**
     * @brief 近傍判定の拡張点。基底の図形は選択候補としない。
     * @param position 対象位置の二次元座標。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        return false;
    }

    /**
     * @brief 現在の表示モードを反映した描画色を返す。
     * @return 現在の表示モードを反映した描画色。
     */
    modeColor() : string {
        if(this.mode == ShapeMode.none){
            return this.color;
        }
        else{
            return getModeColor(this.mode);
        }
    }

    /**
     * @brief ポインターの重なりを考慮した描画線幅を返す。
     * @return ポインターの重なりを考慮した描画線幅。
     */
    modeLineWidth() : number {
        return (this.isOver ? OverLineWidth : this.lineWidth);
    }

    /**
     * @brief 定義元の現在値から図形の計算値を更新する。
     */
    calc(){
        this.constraints.forEach(
            /**
             * @brief 位置補正の拡張点。
             * @param x 1番目の比較・演算対象。
             */
            x => x.applyConstraint(this));
    }

    /**
     * @brief 名前表示の位置更新の拡張点。基底では処理しない。
     */
    updateCaption(){
    }

    /**
     * @brief 図形をドラッグする派生クラス向けの拡張点。基底では処理しない。
     * @param position 対象位置の二次元座標。
     */
    shapePointerdown(position : Vec2){
    }

    /**
     * @brief 図形をドラッグする派生クラス向けの拡張点。基底では処理しない。
     * @param position 対象位置の二次元座標。
     * @param diff 変更前後の座標差。
     */
    shapePointermove(position : Vec2, diff : Vec2){
    }

    /**
     * @brief 図形をドラッグする派生クラス向けの拡張点。基底では処理しない。
     * @param position 対象位置の二次元座標。
     */
    shapePointerup(position : Vec2){
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading() : Reading {
        const name = (this.name != "" ? this.name : this.constructor.name);
        return new Reading(this, token(name), []);
    }

    /**
     * @brief 対象を画面に表示する。
     */
    show(){
        if(this.caption != undefined){
            this.caption.show()
        }
    }

    /**
     * @brief 対象を画面から非表示にする。
     */
    hide(){
        if(this.caption != undefined){
            this.caption.hide()
        }
    }

    /**
     * @brief 削除済みIDを共有しながら、関連する要素の削除処理を進める。
     * @param deleted 削除した図形のID集合。
     */
    delete(deleted : Set<string>){
        if(deleted.has(this.id)){
            return;
        }

        super.delete(deleted);
        if(this.caption != undefined){
            this.caption.delete(deleted);
        }
    }

    /**
     * @brief 同じ拘束を重複させずに登録する。
     * @param constraint 適用する拘束。
     */
    addConstraint(constraint : Constraint){
        if(! this.constraints.includes(constraint)){
            this.constraints.push(constraint);
        }
    }
}

/**
 * @brief 位置を持つ点。直線や円弧への所属で移動を制限できる。
 */
export class Point extends Shape {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("Point"),
            className: "Point",
            position: {x: this.position.x, y: this.position.y},
            ...(this.bound ? {bound: this.bound.id} : {}),
        };
    }


    /**
     * @brief 対象の位置。
     */
    position! : Vec2;
    /**
     * @brief ドラッグ開始時に保存した位置。
     */
    positionSave : Vec2 | undefined;
    /**
     * @brief 点の移動先を制限する直線または円弧。
     */
    bound : AbstractLine | CircleArc | undefined;

    /**
     * @brief 直線の定義で参照する原点。
     */
    origin : Point | undefined;

    /**
     * @brief Pointの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 対象の位置。
         */
        position : Vec2,
        /**
         * @brief 点の移動先を制限する直線または円弧。
         */
        bound? : AbstractLine | CircleArc }){
        super(env, obj);

        this.position = obj.position;

        if(this.name != "" && this.caption == undefined){
            this.caption = this.makeCaption(this);
        }

        if(obj.bound != undefined){
            this.setBound(obj.bound);
        }
        else{
            this.setPosition(obj.position);
        }

        env.tempPoints.push(this);
    }


    /**
     * @brief 点の位置と名前表示を更新し、依存図形の再計算と再描画を要求する。
     * @param position 対象位置の二次元座標。
     */
    setPosition(position : Vec2){
        this.position = position;

        this.updateCaption();

        this.env.view!.changed.add(this);
        this.env.view!.dirty = true;
    }

    /**
     * @brief 自身より先に作られた所属直線・円弧を移動の制約として返す。
     * @return 処理対象の要素を並べた配列。
     */
    getBounds() : (AbstractLine | CircleArc)[] {
        const lines   = getLinesByPoint(this.env, this) as (AbstractLine | CircleArc)[];
        const circles = getCircleArcsByPoint(this.env, this);

        return lines.concat(circles).filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param x 1番目の比較・演算対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.order < this.order);
    }

    /**
     * @brief 移動先の制約を設定し、その図形上へ位置を補正して関係を登録する。
     * @param bound 点の移動先を制限する直線または円弧。
     */
    setBound(bound : AbstractLine | CircleArc){
        this.bound = bound;

        this.bound.adjustPosition(this, this.position);

        this.setRelations();
    }

    /**
     * @brief 点の名前表示と、その表示位置を更新する。
     */
    updateCaption(){
        if(this.caption != undefined){
            this.caption.updateTextDiv();
            this.caption.setTextPosition(this.position.x, this.position.y);
        }
    }

    /**
     * @brief 新しく付けた点名を、接続する線の間の最も広い空きへ配置する。
     * @details 手動移動や復元で既にオフセットがあるラベルは配置し直さない。
     *          空き角度が同じ場合は下側を優先し、底辺上の中点名を底辺の下へ置く。
     * @param name 点に表示する名前。
     */
    override setName(name: string): void {
        const isNewCaption = this.caption === undefined && name !== "";
        super.setName(name);
        if (!isNewCaption || !this.caption) return;

        const angles: number[] = [];
        for (const line of getLinesByPoint(this.env, this)) {
            for (const point of getPointsFromLine(this.env, line)) {
                if (point === this) continue;
                const delta = point.position.sub(this.position);
                if (delta.len2() < 1e-16) continue;
                const angle = (Math.atan2(delta.y, delta.x) + Math.PI * 2) % (Math.PI * 2);
                if (!angles.some(existing => Math.abs(existing - angle) < 1e-8)) angles.push(angle);
            }
        }
        angles.sort((a, b) => a - b);
        let direction = -Math.PI / 2;
        let widest = -1;
        for (let index = 0; index < angles.length; index++) {
            const start = angles[index];
            const end = index + 1 < angles.length ? angles[index + 1] : angles[0] + Math.PI * 2;
            const gap = end - start;
            const candidate = (start + end) / 2;
            if (gap > widest + 1e-8 || Math.abs(gap - widest) <= 1e-8 && Math.sin(candidate) < Math.sin(direction)) {
                widest = gap;
                direction = candidate;
            }
        }
        const [width, height] = this.caption.getSize();
        const distance = 12 + Math.hypot(width, height) / 2;
        this.caption.offset = new Vec2(
            fromXPixScale(this.env, distance * Math.cos(direction) - width / 2),
            fromYPixScale(this.env, distance * Math.sin(direction) + height / 2));
        this.updateCaption();
    }

    /**
     * @brief 属性画面で扱うプロパティ名を返す。
     * @return 生成または取得した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "position"
        ]);
    }

    /**
     * @brief 指定した作図座標が、この図形を選択できる近傍かを判定する。
     * @param position 対象位置の二次元座標。
     * @return 指定した作図座標が、この図形を選択できる近傍かを表す真偽値。
     */
    isNear(position : Vec2) : boolean {
        return this.env.view!.isNear(position.distance(this.position));
    }

    /**
     * @brief この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        const color = this.modeColor();

        const radius = modePointRadius(this.env, this.mode);
        if(this.visible){

            this.env.view!.drawCircleRaw(this.position, radius, color);
        }
        else{

            this.env.view!.drawCircleRaw(this.position, radius, color, defaultLineWidth);
        }

        if(this.isOver){

            this.env.view!.drawCircleRaw(this.position, 3 * this.env.pointRadius!, "gray", defaultLineWidth);
        }
    }

    /**
     * @brief 二点の位置ベクトルの和を返す。
     * @param point 対象の点。
     * @return 二点の位置ベクトルの和。
     */
    add(point : Point) : Vec2 {
        return this.position.add(point.position);
    }

    /**
     * @brief 相手の点から自身への変位ベクトルを返す。
     * @param point 対象の点。
     * @return 相手の点から自身への変位ベクトル。
     */
    sub(point : Point) : Vec2 {
        return this.position.sub(point.position);
    }

    /**
     * @brief 二点の位置ベクトルの内積を返す。
     * @param point 対象の点。
     * @return 二点の位置ベクトルの内積。
     */
    dot(point : Point) : number {
        return this.position.dot(point.position);
    }

    /**
     * @brief 指定した位置からの距離を返す。
     * @param p 演算対象の二次元座標またはベクトル。
     * @return 指定した位置からの距離。
     */
    distance(p : Point | Vec2) : number {
        if(p instanceof Point){
            return this.position.distance(p.position);
        }
        else{
            return this.position.distance(p);
        }
    }

    /**
     * @brief ドラッグ開始時の点の位置を保存する。
     * @param position 対象位置の二次元座標。
     */
    shapePointerdown(position : Vec2){
        this.positionSave = this.position.copy();
    }

    /**
     * @brief 所属する直線・円弧と拘束を考慮してドラッグ先を反映する。
     * @param position 対象位置の二次元座標。
     * @param diff 変更前後の座標差。
     */
    shapePointermove(position : Vec2, diff : Vec2){
        const bounds = this.getBounds();

        if(2 <= bounds.length){
            return;
        }
        else if(bounds.length == 1){

            const bound = bounds[0];
            if(bound instanceof AbstractLine){

                this.setPosition(calcFootOfPerpendicular(position, bound));
            }
            else if(bound instanceof CircleArc){
                bound.adjustPosition(this, position);
            }
            else{
                throw new MyError();
            }
        }
        else{

            if(this.positionSave != undefined){

                this.setPosition(this.positionSave.add(diff));
            }
            else{
                this.setPosition(position);
            }
        }

        this.calc();
    }

    /**
     * @brief ドラッグ開始位置の一時保存を解除する。
     * @param position 対象位置の二次元座標。
     */
    shapePointerup(position : Vec2){
        this.positionSave = undefined;
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        if(this.bound instanceof AbstractLine){
            return this.textReading(TT("Draw a point on the line."));

        }
        else if(this.bound instanceof Circle){
            return this.textReading(TT("Draw a point on the circle."));
        }
        else if(this.bound instanceof Arc){
            return this.textReading(TT("Draw a point on the arc."));
        }
        else{
            return this.textReading(TT("Draw a point."));
        }
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();

        if(this.bound instanceof AbstractLine){
            addPointOnLines(this.env, this, this.bound);
        }
        else if(this.bound instanceof CircleArc){
            addPointOnCircleArcs(this.env, this, this.bound);
        }
        else if(this.bound != undefined){
            throw new MyError();
        }
    }
}

/**
 * @brief 基準点と方向ベクトルで定義する直線の基底。
 */
export abstract class AbstractLine extends Shape {
    /**
     * @brief 直線・半直線・線分を区別する種類。
     */
    lineKind : number;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA : Point;
    /**
     * @brief 直線の正方向を表すベクトル。
     */
    e!     : Vec2;

    /**
     * @brief AbstractLineの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 直線・半直線・線分を区別する種類。
         */
        lineKind : number,
        /**
         * @brief 定義に用いる一つ目の点。
         */
        pointA: Point }){
        super(env, obj);
        if(obj.lineKind == undefined){
            throw new MyError("line kind is undefined.")
        }
        this.lineKind = obj.lineKind;
        this.pointA = obj.pointA;
    }


    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.pointA ]);
    }

    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointA);
    }

    /**
     * @brief 属性画面で扱うプロパティ名を返す。
     * @return 生成または取得した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "lineKind"
        ]);
    }

    /**
     * @brief 直線の方向ベクトルを90度回転した法線を返す。
     * @return 直線の方向ベクトルを90度回転した法線。
     */
    normal() : Vec2 {
        return this.e.rot90();
    }

    /**
     * @brief 指定した作図座標が、この図形を選択できる近傍かを判定する。
     * @param position 対象位置の二次元座標。
     * @return 指定した作図座標が、この図形を選択できる近傍かを表す真偽値。
     */
    isNear(position : Vec2) : boolean {
        const distance = distanceFromLine(this.normal(), this.pointA.position, position);
        return this.env.view!.isNear(distance);
    }

    /**
     * @brief この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        const l = this.env.view!.max.distance(this.env.view!.min);
        const p_minus = this.pointA.position.add(this.e.mul(-l));
        const p_plus  = this.pointA.position.add(this.e.mul( l));

        switch(this.lineKind){
        case LineKind.line_segment:
        case LineKind.line:
            this.env.view!.drawLine(this, p_minus, p_plus);
            break;

        case LineKind.ray:
            this.env.view!.drawLine(this, this.pointA.position, p_plus);
            break;

        case LineKind.ray_reverse:
            this.env.view!.drawLine(this, this.pointA.position, p_minus);
            break;
        }
    }

    /**
     * @brief 指定位置を直線へ射影し、対象の点を移動する。
     * @param point 対象の点。
     * @param position 対象位置の二次元座標。
     */
    adjustPosition(point : Point, position : Vec2){
        const foot = calcFootOfPerpendicular(point.position, this);
        point.setPosition(foot);
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        this.pointA.setRelations();
        addPointOnLines(this.env, this.pointA, this);
    }

    /**
     * @brief 所属環境の登録済み関係で、この図形上の点かを判定する。
     * @param point 対象の点。
     * @return 所属環境の登録済み関係で、この図形上の点かを表す真偽値。
     */
    includesPoint(point : Point) : boolean {
        let line_set = this.env.relations.pointOnLines.get(point);

        if(line_set != undefined){
            return line_set.has(this);
        }
        else{
            return false;
        }
    }
}

/**
 * @brief 二点で定まる直線・半直線・線分。
 */
export class LineByPoints extends AbstractLine {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("LineByPoints"),
            className: "LineByPoints",
            lineKind: this.lineKind,
            pointA: this.pointA.id,
            pointB: this.pointB.id,
        };
    }

    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB   : Point;

    /**
     * @brief LineByPointsの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 直線・半直線・線分を区別する種類。
         */
        lineKind : number,
        /**
         * @brief 定義に用いる一つ目の点。
         */
        pointA: Point,
        /**
         * @brief 定義に用いる二つ目の点。
         */
        pointB: Point }){
        super(env, obj);
        this.pointB = obj.pointB;

        this.calc();
    }


    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.pointB ]);
    }

    /**
     * @brief 定義元の現在値から図形の計算値を更新する。
     */
    calc(){
        this.e = this.pointB.sub(this.pointA).unit();
    }

    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointB);
    }

    /**
     * @brief 二つの定義点の距離を返す。
     * @return 二つの定義点の距離。
     */
    length() : number {
        return this.pointA.distance(this.pointB);
    }

    /**
     * @brief 指定した作図座標が、この図形を選択できる近傍かを判定する。
     * @param position 対象位置の二次元座標。
     * @return 指定した作図座標が、この図形を選択できる近傍かを表す真偽値。
     */
    isNear(position : Vec2) : boolean {
        if(!super.isNear(position)){
            return false;
        }

        if(this.lineKind == LineKind.line){
            return true;
        }

        let n : number;

        if(this.lineKind == LineKind.ray || this.lineKind == LineKind.line_segment){
            n = this.e.dot(position.sub(this.pointA.position));
        }
        else if(this.lineKind == LineKind.ray_reverse){
            n = - this.e.dot(position.sub(this.pointB.position));
        }
        else{
            throw new MyError();
        }

        switch(this.lineKind){
        case LineKind.ray:
        case LineKind.ray_reverse:
            return 0 <= n;

        case LineKind.line_segment:{
                const AB = this.pointA.distance(this.pointB);

                return 0 <= n && n <= AB;
            }
        }
    }

    /**
     * @brief この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        this.env.view!.drawLineWith2Points(this, this.pointB);
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        return this.textReading(TT('Draw a line.'));
/*
        switch(this.lineKind){
        case LineKind.line:
            return new Reading(this, TT('Draw a line through two points.'), []);
        case LineKind.ray:
        case LineKind.ray_reverse:
            return new Reading(this, TT('Draw a half-line through two points.'), []);
        case LineKind.line_segment:
            return new Reading(this, TT('Draw a line segment through two points.'), []);
        default:
            throw new MyError();
        }
*/
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        this.pointB.setRelations();
        addPointOnLines(this.env, this.pointB, this);
    }
}

/**
 * @brief 指定した点を通り、参照直線と平行な直線。
 */
export class ParallelLine extends AbstractLine {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("ParallelLine"),
            className: "ParallelLine",
            lineKind: this.lineKind,
            pointA: this.pointA.id,
            line: this.line.id,
        };
    }

    /**
     * @brief 定義の参照元となる直線。
     */
    line : AbstractLine;

    /**
     * @brief ParallelLineの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 直線・半直線・線分を区別する種類。
         */
        lineKind : number,
        /**
         * @brief 定義に用いる一つ目の点。
         */
        pointA: Point,
        /**
         * @brief 定義の参照元となる直線。
         */
        line: AbstractLine }){
        super(env, obj);

        this.line = obj.line;

        this.calc();
    }


    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.line ]);
    }

    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.line);
    }

    /**
     * @brief 定義元の現在値から図形の計算値を更新する。
     */
    calc(){
        this.e = this.line.e.copy();
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        return new Reading(this, TT('Draw a line through a point that is parallel to another line.'), []);
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        addParallelLines(this.env, this, this.line);
    }
}

/**
 * @brief 中心点を持つ円・円弧・楕円の基底。
 */
export abstract class CircleArcEllipse extends Shape {
    /**
     * @brief 円・円弧・楕円の中心点。
     */
    center : Point;

    /**
     * @brief CircleArcEllipseの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 円・円弧・楕円の中心点。
         */
        center : Point }){
        super(env, obj);
        this.center = obj.center;
    }


    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.center);
    }

    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return [ this.center ];
    }
}

/**
 * @brief 半径と円周上の点の所属を扱う円・円弧の基底。
 */
export abstract class CircleArc extends CircleArcEllipse {
    /**
     * @brief 参照する図形や定義点から半径を返す。
     * @return 参照する図形や定義点から半径。
     */
    abstract radius() : number;

    /**
     * @brief 中心から指定位置へ向かう方向の円周上に点を移動する。
     * @param point 対象の点。
     * @param position 対象位置の二次元座標。
     */
    adjustPosition(point : Point, position : Vec2){
        const v = position.sub(this.center.position);
        const theta = Math.atan2(v.y, v.x);
        const x = this.radius() * Math.cos(theta);
        const y = this.radius() * Math.sin(theta);

        const new_pos = this.center.position.add( new Vec2(x, y) );
        point.setPosition(new_pos);
    }

    /**
     * @brief 所属環境の登録済み関係で、この図形上の点かを判定する。
     * @param point 対象の点。
     * @return 所属環境の登録済み関係で、この図形上の点かを表す真偽値。
     */
    includesPoint(point : Point) : boolean {
        let circle_arc_set = this.env.relations.pointOnCircleArcs.get(point);

        if(circle_arc_set != undefined){
            return circle_arc_set.has(this);
        }
        else{
            return false;
        }
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        addCenterOfCircleArcs(this.env, this.center, this);
    }
}

/**
 * @brief 一周全体を描画する円の基底。
 */
export abstract class Circle extends CircleArc {
    /**
     * @brief Circleの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 円・円弧・楕円の中心点。
         */
        center : Point }){
        super(env, obj);
    }

    /**
     * @brief 指定した作図座標が、この図形を選択できる近傍かを判定する。
     * @param position 対象位置の二次元座標。
     * @return 指定した作図座標が、この図形を選択できる近傍かを表す真偽値。
     */
    isNear(position : Vec2) : boolean {
        const r = position.distance(this.center.position);
        return this.env.view!.isNear( Math.abs(r - this.radius()) );
    }

    /**
     * @brief この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        this.env.view!.drawCircle(this, this.center.position, this.radius());
    }
}

/**
 * @brief 中心点と円周上の点で定まる円。
 */
export class CircleByPoint extends Circle {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("CircleByPoint"),
            className: "CircleByPoint",
            center: this.center.id,
            point: this.point.id,
        };
    }

    /**
     * @brief 定義または操作の対象となる点。
     */
    point : Point;

    /**
     * @brief CircleByPointの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 円・円弧・楕円の中心点。
         */
        center : Point,
        /**
         * @brief 定義または操作の対象となる点。
         */
        point : Point }){
        super(env, obj);
        this.point = obj.point;
    }


    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.point);
    }

    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.point ]);
    }

    /**
     * @brief 半径は必要時に二点間の距離から取得するため、保存する計算値の更新は行わない。
     */
    calc(){
    }

    /**
     * @brief 参照する図形や定義点から半径を返す。
     * @return 参照する図形や定義点から半径。
     */
    radius() : number {
        return this.center.position.distance(this.point.position);
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        return new Reading(this, TT('Draw a circle.'), []);
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();

        addPointOnCircleArcs(this.env, this.point, this);
    }
}

/**
 * @brief 中心点と寸法記号の長さで定まる円。
 */
export class CircleByRadius extends Circle {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("CircleByRadius"),
            className: "CircleByRadius",
            center: this.center.id,
            lengthSymbol: this.lengthSymbol.id,
        };
    }

    /**
     * @brief 半径や長さの参照元となる寸法記号。
     */
    lengthSymbol : LengthSymbol;

    /**
     * @brief CircleByRadiusの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 円・円弧・楕円の中心点。
         */
        center : Point,
        /**
         * @brief 半径や長さの参照元となる寸法記号。
         */
        lengthSymbol : LengthSymbol }){
        super(env, obj);
        this.lengthSymbol = obj.lengthSymbol;
    }


    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        this.lengthSymbol.getAllShapes(shapes);
    }

    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.lengthSymbol ]);
    }

    /**
     * @brief 参照する図形や定義点から半径を返す。
     * @return 参照する図形や定義点から半径。
     */
    radius() : number {
        return this.lengthSymbol.length();
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();

        if(this.lengthSymbol.circle != undefined){
            addEqualCircleArcs(this.env, this, this.lengthSymbol.circle);
        }
    }
}

/**
 * @brief 中心・横軸を定める点・縦半径で定まる楕円。
 */
export class Ellipse extends CircleArcEllipse {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("Ellipse"),
            className: "Ellipse",
            center: this.center.id,
            xPoint: this.xPoint.id,
            radiusY: this.radiusY,
        };
    }

    /**
     * @brief 楕円の横軸を定める点。
     */
    xPoint  : Point;
    /**
     * @brief 楕円の縦軸方向の半径。
     */
    radiusY : number;

    /**
     * @brief Ellipseの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 円・円弧・楕円の中心点。
         */
        center : Point,
        /**
         * @brief 楕円の横軸を定める点。
         */
        xPoint : Point,
        /**
         * @brief 楕円の縦軸方向の半径。
         */
        radiusY : number }){
        super(env, obj);
        this.xPoint  = obj.xPoint;
        this.radiusY = obj.radiusY;
    }


    /**
     * @brief 楕円の縦半径を変更して再描画を要求する。
     * @param radiusY 楕円の縦軸方向の半径。
     */
    setRadiusY(radiusY : number){
        this.radiusY = radiusY;
        this.env.view!.dirty = true;
    }

    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.xPoint);
    }

    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.center, this.xPoint ]);
    }

    /**
     * @brief この図形の表示内容を作図ビューへ描画する。
     */
    draw() : void {
        const radius_x = this.xPoint.position.distance(this.center.position);

        const center_to_x = this.xPoint.sub(this.center)
        const rotation = Math.atan2(- center_to_x.y, center_to_x.x);

        const color = this.modeColor();
        const line_width = (this.isOver || this.mode != ShapeMode.none ? 3 : 1);

        this.env.view!.drawEllipse(this.center.position, radius_x, this.radiusY, rotation, color, line_width);
    }
}

/**
 * @brief 開始点・終了点を持つ円弧の基底。
 */
export abstract class Arc extends CircleArc {
}

/**
 * @brief 中心と二つの端点で定まる円弧。
 */
export class ArcByPoint extends Arc {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("ArcByPoint"),
            className: "ArcByPoint",
            center: this.center.id,
            pointA: this.pointA.id,
            pointB: this.pointB.id,
        };
    }

    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA : Point;
    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB : Point;

    /**
     * @brief ArcByPointの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 円・円弧・楕円の中心点。
         */
        center : Point,
        /**
         * @brief 定義に用いる一つ目の点。
         */
        pointA : Point,
        /**
         * @brief 定義に用いる二つ目の点。
         */
        pointB : Point }){
        super(env, obj);
        this.pointA = obj.pointA;
        this.pointB = obj.pointB;
    }


    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointA, this.pointB);
    }

    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.pointA, this.pointB ]);
    }

    /**
     * @brief 定義元の現在値から図形の計算値を更新する。
     */
    calc(){
        this.adjustPosition(this.pointB, this.pointB.position);
    }

    /**
     * @brief 指定した作図座標が、この図形を選択できる近傍かを判定する。
     * @param position 対象位置の二次元座標。
     * @return 指定した作図座標が、この図形を選択できる近傍かを表す真偽値。
     */
    isNear(position : Vec2) : boolean {
        const r = position.distance(this.center.position);
        if(this.env.view!.isNear( Math.abs(r - this.radius()) )){

            const v = position.sub(this.center.position);
            let theta = Math.atan2(v.y, v.x);

            const [startAngle, endAngle] = Arc__getAngles(this.center, this.pointA, this.pointB);

            return isBetweenAngles(startAngle, theta, endAngle);
        }

        return false;
    }

    /**
     * @brief この図形の表示内容を作図ビューへ描画する。
     */
    draw(): void {
        const [startAngle, endAngle] = Arc__getAngles(this.center, this.pointA, this.pointB);
        this.env.view!.drawArc(this, this.center.position, this.radius(), startAngle, endAngle);
    }

    /**
     * @brief 参照する図形や定義点から半径を返す。
     * @return 参照する図形や定義点から半径。
     */
    radius() : number {
        return this.center.position.distance(this.pointA.position);
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        return new Reading(this, TT('Draw an arc.'), [ ]);
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();

        addPointOnCircleArcs(this.env, this.pointA, this);
        addPointOnCircleArcs(this.env, this.pointB, this);
    }
}

/**
 * @brief 別の図形から半径を得て、端点の角度を保持する円弧の基底。
 */
export abstract class ArcByRadius extends Arc {
    /**
     * @brief 円弧の開始角。単位はラジアン。
     */
    startAngle : number;
    /**
     * @brief 円弧の終了角。単位はラジアン。
     */
    endAngle : number;
    /**
     * @brief 定義に用いる一つ目の点。
     */
    pointA : Point;
    /**
     * @brief 定義に用いる二つ目の点。
     */
    pointB : Point;

    /**
     * @brief ArcByRadiusの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 円・円弧・楕円の中心点。
         */
        center : Point,
        /**
         * @brief 円弧の開始角。単位はラジアン。
         */
        startAngle : number,
        /**
         * @brief 円弧の終了角。単位はラジアン。
         */
        endAngle : number,
        /**
         * @brief 定義に用いる一つ目の点。
         */
        pointA? : Point,
        /**
         * @brief 定義に用いる二つ目の点。
         */
        pointB? : Point }){
        super(env, obj);
        this.startAngle   = obj.startAngle;
        this.endAngle     = obj.endAngle;

        this.pointA = obj.pointA ?? Point__zero(env);
        this.pointB = obj.pointB ?? Point__zero(env);

        // 指定された端点の表示属性は維持し、自動生成した端点だけを非表示にする。
        if(obj.pointA == undefined){
            this.pointA.visible = false;
        }
        if(obj.pointB == undefined){
            this.pointB.visible = false;
        }
    }


    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(this.pointA, this.pointB);
    }


    /**
     * @brief 依存する図形を基に処理順序を設定する。
     */
    setOrder(){
        if(this.env.entity.MathEntity__orderSet.has(this)){
            return;
        }

        this.order = this.env.entity.MathEntity__orderSet.size;
        this.env.entity.MathEntity__orderSet.add(this);

        this.pointA.setOrder();
        this.pointB.setOrder();
    }


    /**
     * @brief 中心と半径から、指定ラジアン角の円周上の位置を返す。
     * @param theta 判定または正規化する角度。単位はラジアン。
     * @return 中心と半径から、指定ラジアン角の円周上の位置。
     */
    positionFromAngle(theta : number) : Vec2 {
        const length = this.radius();

        const x = this.center.position.x + length * Math.cos(theta);
        const y = this.center.position.y + length * Math.sin(theta);

        return new Vec2(x, y);
    }

    /**
     * @brief 対象の端点の角度を更新し、保持する半径上へ点を移動する。
     * @param point 対象の点。
     * @param position 対象位置の二次元座標。
     */
    adjustPosition(point : Point, position : Vec2){
        const v = position.sub(this.center.position);
        const theta = Math.atan2(v.y, v.x);

        if(point == this.pointA){
            this.startAngle = theta;
        }
        else{
            this.endAngle   = theta;
        }

        const new_pos = this.positionFromAngle(theta);
        point.setPosition(new_pos);
    }

    /**
     * @brief 定義元の現在値から図形の計算値を更新する。
     */
    calc(){
        this.pointA.setPosition( this.positionFromAngle(this.startAngle) )
        this.pointB.setPosition( this.positionFromAngle(this.endAngle) )
    }

    /**
     * @brief 指定した作図座標が、この図形を選択できる近傍かを判定する。
     * @param position 対象位置の二次元座標。
     * @return 指定した作図座標が、この図形を選択できる近傍かを表す真偽値。
     */
    isNear(position : Vec2) : boolean {
        const r = position.distance(this.center.position);
        if(this.env.view!.isNear( Math.abs(r - this.radius()) )){

            const v = position.sub(this.center.position);
            const th = Math.atan2(v.y, v.x);

            return this.startAngle <= th && th <= this.endAngle;
        }

        return false;
    }

    /**
     * @brief 中心から両端点へ向かう角度をラジアンで返す。
     * @return 中心から両端点へ向かう開始角と終了角。単位はラジアン。
     */
    angles() : [number, number] {
        const v1 = this.pointA.sub(this.center);
        const th1 = Math.atan2(v1.y, v1.x);

        const v2 = this.pointB.sub(this.center);
        const th2 = Math.atan2(v2.y, v2.x);

        return [th1, th2];
    }

    /**
     * @brief この図形の表示内容を作図ビューへ描画する。
     */
    draw(): void {
        this.env.view!.drawArc(this, this.center.position, this.radius(), this.startAngle, this.endAngle);
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        return new Reading(this, TT("Draw an arc with the same radius."), [ ]);
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();

        addPointOnCircleArcs(this.env, this.pointA, this);
        addPointOnCircleArcs(this.env, this.pointB, this);
    }
}

/**
 * @brief 寸法記号の長さを半径とする円弧。
 */
export class ArcByLengthSymbol extends ArcByRadius {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("ArcByLengthSymbol"),
            className: "ArcByLengthSymbol",
            center: this.center.id,
            lengthSymbol: this.lengthSymbol.id,
            pointA: this.pointA.id,
            pointB: this.pointB.id,
            startAngle: this.startAngle,
            endAngle: this.endAngle,
        };
    }

    /**
     * @brief 半径や長さの参照元となる寸法記号。
     */
    lengthSymbol : LengthSymbol;

    /**
     * @brief ArcByLengthSymbolの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 円・円弧・楕円の中心点。
         */
        center : Point,
        /**
         * @brief 半径や長さの参照元となる寸法記号。
         */
        lengthSymbol : LengthSymbol,
        /**
         * @brief 円弧の開始角。単位はラジアン。
         */
        startAngle : number,
        /**
         * @brief 円弧の終了角。単位はラジアン。
         */
        endAngle : number,
        /**
         * @brief 定義に用いる一つ目の点。
         */
        pointA? : Point,
        /**
         * @brief 定義に用いる二つ目の点。
         */
        pointB? : Point }){
        super(env, obj);
        this.lengthSymbol = obj.lengthSymbol;

        this.calc();
    }


    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        this.lengthSymbol.getAllShapes(shapes);
    }

    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.lengthSymbol ]);
    }

    /**
     * @brief 参照する図形や定義点から半径を返す。
     * @return 参照する図形や定義点から半径。
     */
    radius() : number {
        return this.lengthSymbol.length();
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();

        if(this.lengthSymbol.circle != undefined){
            addEqualCircleArcs(this.env, this, this.lengthSymbol.circle);
        }
    }
}

/**
 * @brief 参照円と同じ半径を持つ円弧。
 */
export class ArcByCircle extends ArcByRadius {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("ArcByCircle"),
            className: "ArcByCircle",
            center: this.center.id,
            circle: this.circle.id,
            pointA: this.pointA.id,
            pointB: this.pointB.id,
            startAngle: this.startAngle,
            endAngle: this.endAngle,
        };
    }

    /**
     * @brief 定義の参照元となる円。
     */
    circle : CircleArc;

    /**
     * @brief ArcByCircleの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 円・円弧・楕円の中心点。
         */
        center : Point,
        /**
         * @brief 定義の参照元となる円。
         */
        circle : CircleArc,
        /**
         * @brief 円弧の開始角。単位はラジアン。
         */
        startAngle : number,
        /**
         * @brief 円弧の終了角。単位はラジアン。
         */
        endAngle : number,
        /**
         * @brief 定義に用いる一つ目の点。
         */
        pointA? : Point,
        /**
         * @brief 定義に用いる二つ目の点。
         */
        pointB? : Point }){
        super(env, obj);
        this.circle = obj.circle;

        this.calc();
    }


    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        this.circle.getAllShapes(shapes);
    }

    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat([ this.circle ]);
    }

    /**
     * @brief 参照する図形や定義点から半径を返す。
     * @return 参照する図形や定義点から半径。
     */
    radius() : number {
        return this.circle.radius();
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        addEqualCircleArcs(this.env, this, this.circle);
    }
}

/**
 * @brief 頂点と辺の直線で定まる多角形。
 */
export class Polygon extends Shape {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("Polygon"),
            className: "Polygon",
            points: this.points.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param x 点の処理対象。
                 * @return 生成または取得した文字列。
                 */
                x => x.id),
            lines: this.lines.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param x 直線の処理対象。
                 * @return 生成または取得した文字列。
                 */
                x => x.id),
        };
    }

    /**
     * @brief 図形を構成する点の並び。
     */
    points : Point[];
    /**
     * @brief 図形を構成する直線の並び。
     */
    lines  : AbstractLine[];

    /**
     * @brief Polygonの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param obj 生成するオブジェクトの属性と参照。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 図形を構成する点の並び。
         */
        points : Point[],
        /**
         * @brief 図形を構成する直線の並び。
         */
        lines : AbstractLine[] }){
        super(env, obj);
        this.points = obj.points;
        this.lines  = obj.lines;
    }


    /**
     * @brief 再計算や順序設定で先に処理する依存先を返す。
     * @return 処理対象の図形要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat(this.lines).concat(this.points);
    }

    /**
     * @brief 頂点の平均位置へ各頂点を寄せた描画用の位置列を返す。
     * @return 計算または生成した二次元ベクトルの配列。
     */
    shrinkPoints() : Vec2[] {
        const positions = this.points.map(
            /**
             * @brief 対象の位置を取り出す。
             * @param x 点の処理対象。
             * @return 計算または生成した二次元ベクトル。
             */
            x => x.position);

        let center = positions[0];
        positions.slice(1).forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param x 1番目の比較・演算対象。
             * @return 計算または生成した二次元ベクトル。
             */
            x => center = center.add(x));

        center = center.mul(1 / positions.length);

        const shrinked_positions : Vec2[] = [];
        for(const position of positions){
            const v = position.sub(center);
            const len = v.len();
            const diff = this.env.view!.fromXPixScale(1 * OverLineWidth);
            const shrinked_v = v.unit().mul(len - diff);
            const new_position = center.add(shrinked_v);
            shrinked_positions.push(new_position);
        }

        return shrinked_positions;
    }

    /**
     * @brief この図形の表示内容を作図ビューへ描画する。
     */
    draw(): void {
        const color = this.modeColor();

        if([ShapeMode.target1, ShapeMode.target2].includes(this.mode)){
            const positions = this.points.map(
                /**
                 * @brief 対象の位置を取り出す。
                 * @param x 点の処理対象。
                 * @return 計算または生成した二次元ベクトル。
                 */
                x => x.position);
            this.env.view!.drawPolygonRaw(positions, color, NaN, true);

            return;
        }

        const radius = (this.mode == ShapeMode.none ? 1 : 2) * this.env.pointRadius!;

        let positions : Vec2[];
        if(this.mode == ShapeMode.none){
            positions = this.points.map(
                /**
                 * @brief 対象の位置を取り出す。
                 * @param x 点の処理対象。
                 * @return 計算または生成した二次元ベクトル。
                 */
                x => x.position);
        }
        else{
            positions = this.shrinkPoints();
        }

        for(const position of positions){
            this.env.view!.drawCircleRaw(position, radius, color);
        }

        const line_width = (this.mode == ShapeMode.none ? defaultLineWidth : OverLineWidth);
        this.env.view!.drawPolygonRaw(positions, color, line_width, false);
    }

    /**
     * @brief 自身と所有する数学的要素を指定配列へ追加する。
     * @param shapes 処理対象の図形の並び。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(... this.points, ... this.lines);
    }

    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading(): Reading {
        switch(this.points.length){
        case 3:
            return new Reading(this, TT('Draw a triangle.'), []);
        case 4:
            return new Reading(this, TT('Draw a quadrilateral.'), []);
        }

        throw new MyError();
    }

    /**
     * @brief この図形が定める幾何関係を所属環境へ登録する。
     */
    setRelations(): void {
        super.setRelations();
        this.points.forEach(
            /**
             * @brief この図形が定める幾何関係を所属環境へ登録する。
             * @param x 点の処理対象。
             */
            x => x.setRelations());
        this.lines.forEach(
            /**
             * @brief この図形が定める幾何関係を所属環境へ登録する。
             * @param x 直線の処理対象。
             */
            x => x.setRelations());

        const num_points = this.points.length;
        const lines = range(num_points).map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param i 処理対象の数値または添字。
             * @return 処理対象の直線。取得・生成できない場合はundefined。
             */
            i => getCommonLineOfPoints(this.env, this.points[i], this.points[(i + 1) % num_points])) as AbstractLine[];
        if(lines.some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param x 直線の処理対象。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            x => x == undefined)){
            this.lines.forEach(
                /**
                 * @brief この図形が定める幾何関係を所属環境へ登録する。
                 * @param x 直線の処理対象。
                 */
                x => x.setRelations());

            throw new MyError();
        }

        if(range(this.points.length).some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param i 処理対象の数値または添字。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            i => lines[i] != this.lines[i])){
            // msg(`modify lines of ${this.id}:${this.constructor.name}`);
            this.lines = lines;
        }
    }

    /**
     * @brief 頂点の順序を無視し、同じ頂点集合を持つかを判定する。
     * @param polygon 処理対象の多角形。
     * @return 頂点の順序を無視し、同じ頂点集合を持つかを表す真偽値。
     */
    isEqual(polygon : Polygon) : boolean {
        return areSetsEqual(this.points, polygon.points);
    }
}

/**
 * @brief 三頂点と三辺を持つ三角形。
 */
export class Triangle extends Polygon {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("Triangle"),
            className: "Triangle",
            points: this.points.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param x 点の処理対象。
                 * @return 生成または取得した文字列。
                 */
                x => x.id),
            lines: this.lines.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param x 直線の処理対象。
                 * @return 生成または取得した文字列。
                 */
                x => x.id),
        };
    }


    /**
     * @brief 現在の頂点順にIDを結合して三角形のキーを返す。
     * @return 現在の頂点順にIDを結合して三角形のキー。
     */
    key() : string {
        return this.points.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param x 点の処理対象。
             * @return 生成または取得した文字列。
             */
            x => `${x.id}`).join(":");
    }

}

/**
 * @brief 四頂点と四辺を持つ四角形。
 */
export class Quadrilateral extends Polygon {
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    override toJson(): MathEntityJSON {
        return {
            ...this.jsonProperties("Quadrilateral"),
            className: "Quadrilateral",
            points: this.points.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param x 点の処理対象。
                 * @return 生成または取得した文字列。
                 */
                x => x.id),
            lines: this.lines.map(
                /**
                 * @brief 参照や識別に用いるIDを取り出す。
                 * @param x 直線の処理対象。
                 * @return 生成または取得した文字列。
                 */
                x => x.id),
        };
    }

    /**
     * @brief 登録済みの関係で平行四辺形に該当するかを判定する。
     * @return 登録済みの関係で平行四辺形に該当するかを表す真偽値。
     */
    isParallelogram() : boolean {
        return isParallelogramPoints(this.env, this.points);
    }

    /**
     * @brief 両対角線が登録済みなら、その共通交点を探す。
     * @return 対象の点。取得・生成できない場合はundefined。
     */
    diagonalIntersection() : Point | undefined {
        const point_pairs = [ [this.points[0], this.points[2]], [this.points[1], this.points[3]] ]
        const diagonals = point_pairs.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param x 1番目の比較・演算対象。
             * @return 処理対象の直線。取得・生成できない場合はundefined。
             */
            x => getCommonLineOfPoints(this.env, x[0], x[1]) );
        if(diagonals.every(
            /**
             * @brief 各要素が共通条件を満たすかを判定する。
             * @param x 1番目の比較・演算対象。
             * @return 各要素が共通条件を満たすかを表す真偽値。
             */
            x => x != undefined)){
            return getCommonPointOfLines(this.env, diagonals[0], diagonals[1]);
        }

        return undefined;
    }
}

console.log(`Loaded: shape`);

/**
 * @brief 指定した二点を端点とする線分を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param pointA 一つ目の点。
 * @param pointB 二つ目の点。
 * @return 二点から定義した直線。
 */
export function makeLineSegment(env: Env, pointA: Point, pointB: Point) : LineByPoints {
    return new LineByPoints(env, { lineKind : LineKind.line_segment, pointA, pointB });
}

/**
 * @brief 指定した二点で定まる正方向の半直線を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param pointA 一つ目の点。
 * @param pointB 二つ目の点。
 * @return 二点から定義した直線。
 */
export function makeRay(env: Env, pointA: Point, pointB: Point) : LineByPoints{
    return new LineByPoints(env, { lineKind : LineKind.ray, pointA, pointB });
}

/**
 * @brief 指定した位置で所属環境の点を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param position 対象位置の二次元座標。
 * @return 対象の点。
 */
export function Point__fromArgs(env: Env, position : Vec2) : Point {
    return new Point(env,  { position } );
}

/**
 * @brief 三点の各辺に対応する登録済み直線を取得し、三角形を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param points 対象の点を順に並べた配列。
 * @return 対象の三角形。
 */
export function Triangle__fromPoints(env: Env, points : Point[]) : Triangle {
    const lines = range(3).map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param i 処理対象の数値または添字。
         * @return 処理対象の直線。取得・生成できない場合はundefined。
         */
        i => getCommonLineOfPoints(env, points[i], points[(i + 1) % 3])) as AbstractLine[];
    if(lines.some(
        /**
         * @brief 条件に一致する要素があるかを判定する。
         * @param x 直線の処理対象。
         * @return 条件に一致する要素があるかを表す真偽値。
         */
        x => x == undefined)){
        throw new MyError();
    }

    const triangle = new Triangle(env, {points, lines});
    return triangle;
}
