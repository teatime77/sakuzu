/**
 * @file src/ts/entities/polygon.ts
 * @brief 多角形・三角形の図形モデルおよび面積マーク設定を定義する。
 */
import type { Env } from "../core/env";
import { areSetsEqual, range, Reading, SakuzuError, TT, Vec2 } from "@i18n";
import { defaultLineWidth, OverLineWidth } from "../core/display_settings";
import { ShapeMode } from "../core/enums";
import type { MathEntity } from "../core/entity_base";
import { getCommonLineOfPoints } from "../relations/relations";
import type { AbstractLine } from "./line";
import type { Point } from "./shape";
import { Shape } from "./shape";

/**
 * @brief 対象が頂点と辺を持つ多角形かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isPolygon(obj : any) : obj is Polygon {
    return obj instanceof Polygon;
}

/**
 * @brief 対象が三角形かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isTriangle(obj : any) : obj is Triangle {
    return obj instanceof Triangle;
}

/**
 * @brief 頂点と辺を持つ多角形を表す。
 */
export class Polygon extends Shape {
    /**
     * @brief 入力または定義に使う頂点列。
     */
    points : Point[];
    /**
     * @brief 辺または選択された線の列。
     */
    lines  : AbstractLine[];
    /**
     * @brief 等積を示す塗り・ハッチングのマーク番号。0はマークなし。
     */
    areaMark : number = 0;

    /**
     * @brief 頂点と辺を持つ多角形を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 入力または定義に使う頂点列。
         */
        points : Point[],
        /**
         * @brief 辺または選択された線の列。
         */
        lines : AbstractLine[] }){
        super(env, obj);
        this.points = obj.points;
        this.lines  = obj.lines;
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return super.dependencies().concat(this.lines).concat(this.points);
    }

    /**
     * @brief 塗り表示用に多角形の頂点を内側へ移動した座標を求める。
     * @return 取得・生成した二次元ベクトルの配列。
     */
    shrinkPoints() : Vec2[] {
        const positions = this.points.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した二次元ベクトル。
             */
            x => x.position);

        let center = positions[0];
        positions.slice(1).forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した二次元ベクトル。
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
     * @brief 多角形の面積を靴紐公式で計算する。
     * @return 符号なしの面積。
     */
    area() : number {
        const n = this.points.length;
        if(n < 3){
            return 0;
        }

        let sum = 0;
        for(let i = 0; i < n; i++){
            const p1 = this.points[i].position;
            const p2 = this.points[(i + 1) % n].position;
            sum += p1.x * p2.y - p2.x * p1.y;
        }

        return Math.abs(sum) * 0.5;
    }

    /**
     * @brief 多角形の重心を計算する。
     * @return 頂点の算術平均座標。
     */
    centroid() : Vec2 {
        let sum = Vec2.zero();
        for(const p of this.points){
            sum = sum.add(p.position);
        }
        return sum.mul(1 / Math.max(1, this.points.length));
    }

    /**
     * @brief 指定座標が多角形の内部にあるか調べる。
     * @param position 判定する二次元座標。
     * @return 内部にあればtrue、それ以外はfalse。
     */
    containsPoint(position : Vec2) : boolean {
        const n = this.points.length;
        if(n < 3){
            return false;
        }

        let inside = false;
        for(let i = 0, j = n - 1; i < n; j = i++){
            const pi = this.points[i].position;
            const pj = this.points[j].position;
            const intersect = ((pi.y > position.y) != (pj.y > position.y))
                && (position.x < (pj.x - pi.x) * (position.y - pi.y) / (pj.y - pi.y) + pi.x);
            if(intersect){
                inside = !inside;
            }
        }

        return inside;
    }

    /**
     * @brief 指定位置が多角形の内部にあるか調べる。
     * @param position 位置を表す二次元座標。
     * @return 内部にある場合はtrue、それ以外はfalse。
     */
    isNear(position : Vec2) : boolean {
        return this.containsPoint(position);
    }

    /**
     * @brief 現在の形状と表示属性に従って描画する。
     */
    draw(): void {
        const color = this.modeColor();
        const rawPositions = this.points.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した二次元ベクトル。
             */
            x => x.position);

        if([ShapeMode.target1, ShapeMode.target2].includes(this.mode)){
            this.env.view!.drawPolygonRaw(rawPositions, color, NaN, true);

            return;
        }

        if(this.areaMark > 0){
            this.env.view!.drawPolygonHatch(rawPositions, color, this.areaMark);
        }

        const radius = (this.mode == ShapeMode.none ? 1 : 2) * this.env.pointRadius!;

        let positions : Vec2[];
        if(this.mode == ShapeMode.none){
            positions = rawPositions;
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
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        super.getAllShapes(shapes);
        shapes.push(... this.points, ... this.lines);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading(): Reading {
        switch(this.points.length){
            case 3:
                return new Reading(this, TT("Draw a triangle."), []);
            case 4:
                return new Reading(this, TT("Draw a quadrilateral."), []);
        }

        throw new SakuzuError();
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(): void {
        super.setRelations();
        this.points.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.setRelations());
        this.lines.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.setRelations());

        const num_points = this.points.length;
        const lines = range(num_points).map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param i 対象の添字。
             * @return 取得・生成した基準点と方向を持つ線。
             */
            i => getCommonLineOfPoints(this.env, this.points[i], this.points[(i + 1) % num_points])) as AbstractLine[];
        if(lines.some(
            /**
             * @brief 条件を満たす要素があるか調べるための判定を行う。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x == undefined)){
            this.lines.forEach(
                /**
                 * @brief 各要素へ表示・状態の更新を適用する。
                 * @param x X成分または演算の入力値。
                 */
                x => x.setRelations());

            throw new SakuzuError();
        }

        if(range(this.points.length).some(
            /**
             * @brief 条件を満たす要素があるか調べるための判定を行う。
             * @param i 対象の添字。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            i => lines[i] != this.lines[i])){
            this.lines = lines;
        }
    }

    /**
     * @brief 頂点集合または対象が等しいか調べる。
     * @param polygon 対象の多角形。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    isEqual(polygon : Polygon) : boolean {
        return areSetsEqual(this.points, polygon.points);
    }
}

/**
 * @brief 三角形を表す。
 */
export class Triangle extends Polygon {
    /**
     * @brief 三角形の頂点IDを順序付きのキーへ変換する。
     * @return 取得・生成した文字列。
     */
    key() : string {
        return this.points.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した文字列。
             */
            x => `${x.id}`).join(":");
    }
}

/**
 * @brief 等積の多角形ペアに共通のハッチングマーク番号を割り当てる。
 * @param env 状態と表示を所有する作図環境。
 * @param polygons 対象の多角形配列。
 */
export function setEqualAreaMarks(env: Env, polygons : Polygon[]) : void {
    const existingMark = Math.max(...polygons.map(
        /**
         * @brief 多角形の現在の面積マーク番号を取得する。
         * @param p 対象の多角形。
         * @return 面積マーク番号。
         */
        p => p.areaMark));
    let mark = existingMark;
    if(mark == 0){
        const allPolys = env.view!.allRealShapes().filter(
            /**
             * @brief Polygonインスタンスのみを残す。
             * @param x 判定対象の図形。
             * @return areaMarkを持つ多角形ならtrue。
             */
            x => "areaMark" in x) as Polygon[];
        const maxMark = allPolys.reduce(
            /**
             * @brief 最大の面積マーク番号を求める。
             * @param acc 現在の最大値。
             * @param p 対象の多角形。
             * @return 更新後の最大値。
             */
            (acc, p) => Math.max(acc, p.areaMark), 0);
        mark = maxMark + 1;
    }

    for(const poly of polygons){
        poly.areaMark = mark;
    }
}
