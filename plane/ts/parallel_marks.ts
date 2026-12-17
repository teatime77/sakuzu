/**
 * @file plane/ts/parallel_marks.ts
 * @brief 登録済みの平行集合を、他の記号との重なりを避けてcanvasへ表示する。
 */
import { Vec2 } from "@i18n";
import { Angle, DimensionLine, LengthSymbol } from "./dimension_symbol";
import { modePointRadius } from "./display_settings";
import type { Env } from "./env";
import { LineKind } from "./enums";
import { FootOfPerpendicular } from "./geometry";
import { TextBlock } from "./json";
import { AbstractLine, LineByPoints, Point, Shape } from "./shape";

/**
 * @brief 山型一つの半幅。単位はcanvas内のピクセル。
 */
const markHalfWidth = 7;
/**
 * @brief 山型の半高。
 */
const markHalfHeight = 7;
/**
 * @brief 複数の山型の中心間隔。
 */
const markSpacing = 10;
/**
 * @brief 記号の線幅。
 */
const markLineWidth = 3;
/**
 * @brief 他の印や画面端との余白。
 */
const markPadding = 4;
/**
 * @brief 方向と区間の計算でゼロとみなす許容値。
 */
const directionTolerance = 1e-8;
/**
 * @brief 平行集合ごとの色。本数も変えるため、色だけに区別を依存しない。
 */
const markColors = ["#22a06b", "#3b82f6", "#f59e0b", "#d946ef", "#06b6d4", "#ef4444"];

/**
 * @brief canvas内のピクセル座標で表した占有領域。
 */
interface Rectangle {
    /**
     * @brief 左端。
     */
    left: number;
    /**
     * @brief 上端。
     */
    top: number;
    /**
     * @brief 右端。
     */
    right: number;
    /**
     * @brief 下端。
     */
    bottom: number;
}

/**
 * @brief 画面内の直線と、その上で記号の中心を置ける区間。
 */
interface LinePlacement {
    /**
     * @brief 媒介変数が0になる点。
     */
    origin: Vec2;
    /**
     * @brief 画面の右向き、垂直なら下向きにそろえた単位ベクトル。
     */
    direction: Vec2;
    /**
     * @brief 線分・半直線と画面端の両方で切り取った区間。
     */
    interval: [number, number];
    /**
     * @brief 山型全体の横方向の半幅。
     */
    extentX: number;
    /**
     * @brief 山型全体の縦方向の半幅。
     */
    extentY: number;
}

/**
 * @brief 点列の外接矩形を返す。退化した図形などの非有限な座標は表示候補から除く。
 * @param points 対象の点を順に並べた配列。
 * @param padding 表示対象の周囲に確保する余白。
 * @return 対象領域の矩形。取得・生成できない場合はundefined。
 */
function bounds(points: readonly Vec2[], padding = 0): Rectangle | undefined {
    if (!points.length || !Number.isFinite(padding) || padding < 0 || points.some(
        /**
         * @brief 条件に一致する要素があるかを判定する。
         * @param point 対象の点。
         * @return 条件に一致する要素があるかを表す真偽値。
         */
        point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
        return undefined;
    }
    return {
        left: Math.min(...points.map(
            /**
             * @brief 横方向の座標成分を取り出す。
             * @param point 対象の点。
             * @return 計算または取得した数値。
             */
            point => point.x)) - padding,
        right: Math.max(...points.map(
            /**
             * @brief 横方向の座標成分を取り出す。
             * @param point 対象の点。
             * @return 計算または取得した数値。
             */
            point => point.x)) + padding,
        top: Math.min(...points.map(
            /**
             * @brief 縦方向の座標成分を取り出す。
             * @param point 対象の点。
             * @return 計算または取得した数値。
             */
            point => point.y)) - padding,
        bottom: Math.max(...points.map(
            /**
             * @brief 縦方向の座標成分を取り出す。
             * @param point 対象の点。
             * @return 計算または取得した数値。
             */
            point => point.y)) + padding,
    };
}

/**
 * @brief 直線が矩形内を通る媒介変数の区間を、入力区間で切り取って返す。
 * @param origin 投影の基準位置。
 * @param direction 基準となる方向ベクトル。
 * @param rectangle 処理対象の矩形。
 * @param interval 処理対象の区間の両端。
 * @return 処理結果を定義された順序で格納した組。
 */
function clipInterval(origin: Vec2, direction: Vec2, rectangle: Rectangle, interval: [number, number]): [number, number] | undefined {
    let low = interval[0];
    let high = interval[1];
    for (const [position, delta, min, max] of [
        [origin.x, direction.x, rectangle.left, rectangle.right],
        [origin.y, direction.y, rectangle.top, rectangle.bottom],
    ]) {
        if (Math.abs(delta) < directionTolerance) {
            if (position < min || position > max) {
                return undefined;
            }
            continue;
        }
        const a = (min - position) / delta;
        const b = (max - position) / delta;
        low = Math.max(low, Math.min(a, b));
        high = Math.min(high, Math.max(a, b));
        if (low > high) {
            return undefined;
        }
    }
    return [low, high];
}

/**
 * @brief 数式・点名・寸法線の文字の画面上の領域を、canvas内の座標へ戻す。
 * 定理プレビューの反転・回転もEnvの逆変換を使う。外接矩形なので余裕を持った占有領域になる。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param text 処理対象の文字列。
 * @return 対象領域の矩形。取得・生成できない場合はundefined。
 */
function textBounds(env: Env, text: TextBlock): Rectangle | undefined {
    if (!text.visible) {
        return undefined;
    }
    const rectangle = text.div.getBoundingClientRect();
    if (!(rectangle.width > 0 && rectangle.height > 0)) {
        return undefined;
    }
    const canvas = env.view.canvas.getBoundingClientRect();
    const points: Vec2[] = [];
    for (const x of [rectangle.left, rectangle.right]) {
        for (const y of [rectangle.top, rectangle.bottom]) {
            points.push(env.canvasPixelFromEvent ? env.canvasPixelFromEvent({clientX: x, clientY: y})
                : new Vec2((x - canvas.left) * env.view.canvas.width / canvas.width, (y - canvas.top) * env.view.canvas.height / canvas.height));
        }
    }
    return bounds(points);
}

/**
 * @brief 寸法記号の実際の印、点、角の周囲、文字表示の占有領域を一度だけ集める。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @return 対象領域の矩形の配列。
 */
function occupiedAreas(env: Env): Rectangle[] {
    const view = env.view;
    const rectangles: Rectangle[] = [];
    const texts = new Set<TextBlock>();
    for (const entity of view.allShapes()) {
        if (entity instanceof TextBlock) {
            texts.add(entity);
        }
        if (!(entity instanceof Shape)) {
            continue;
        }
        if (entity.caption) {
            texts.add(entity.caption);
        }
        if (!entity.visible) {
            continue;
        }
        if (entity instanceof LengthSymbol || entity instanceof DimensionLine) {
            const width = view.getAttributes(entity)[1];
            const segments = entity instanceof LengthSymbol ? entity.markSegments() : entity.drawingSegments();
            for (const segment of segments) {
                const rectangle = bounds(segment.map(
                    /**
                     * @brief 作図の二次元座標をcanvas内のピクセル位置へ変換する。
                     * @param point 対象の点。
                     * @return 計算または生成した二次元ベクトル。
                     */
                    point => view.toPixPosition(point)), width / 2);
                if (rectangle) {
                    rectangles.push(rectangle);
                }
            }
        }
        else if (entity instanceof Point || entity instanceof Angle) {
            const center = view.toPixPosition(entity instanceof Point ? entity.position : entity.intersection.position);
            const radius = entity instanceof Point ? view.toXPixScale(modePointRadius(env, entity.mode))
                : view.toXPixScale((env.angleRadius ?? 0) + entity.radiusPlus());
            const rectangle = bounds([center], radius);
            if (rectangle) {
                rectangles.push(rectangle);
            }
        }
    }
    for (const text of texts) {
        const rectangle = textBounds(env, text);
        if (rectangle) {
            rectangles.push(rectangle);
        }
    }
    return rectangles;
}

/**
 * @brief 線種と描画範囲に応じて、山型全体を置ける画面内の区間を求める。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param line 処理対象の直線。
 * @param count 対象の個数。
 * @return 画面内で平行記号を配置できる線分の区間。配置できない場合はundefined。
 */
function linePlacement(env: Env, line: AbstractLine, count: number): LinePlacement | undefined {
    const view = env.view;
    const origin = view.toPixPosition(line.pointA.position);
    const raw = view.toPixPosition(line.pointA.position.add(line.e)).sub(origin);
    if (!(raw.len() > directionTolerance) || !Number.isFinite(raw.len())) {
        return undefined;
    }
    let direction = raw.unit();
    if (direction.x < -directionTolerance || Math.abs(direction.x) <= directionTolerance && direction.y < 0) {
        direction = direction.mul(-1);
    }
    const halfSpan = markHalfWidth + markSpacing * (count - 1) / 2;
    const extentX = Math.abs(direction.x) * halfSpan + Math.abs(direction.y) * markHalfHeight + markLineWidth / 2;
    const extentY = Math.abs(direction.y) * halfSpan + Math.abs(direction.x) * markHalfHeight + markLineWidth / 2;
    const viewport: Rectangle = {left: extentX + markPadding, right: view.canvas.width - extentX - markPadding,
        top: extentY + markPadding, bottom: view.canvas.height - extentY - markPadding};
    if (viewport.left > viewport.right || viewport.top > viewport.bottom) {
        return undefined;
    }
    let interval: [number, number] = [-Infinity, Infinity];
    const second = line instanceof LineByPoints ? line.pointB : line instanceof FootOfPerpendicular ? line.foot : undefined;
    if (line.lineKind === LineKind.line_segment && second) {
        const end = view.toPixPosition(second.position).sub(origin).dot(direction);
        interval = [Math.min(0, end) + halfSpan + markPadding, Math.max(0, end) - halfSpan - markPadding];
    }
    else if (line.lineKind === LineKind.ray || line.lineKind === LineKind.ray_reverse) {
        const forward = raw.dot(direction) * (line.lineKind === LineKind.ray ? 1 : -1) > 0;
        interval = forward ? [halfSpan + markPadding, Infinity] : [-Infinity, -halfSpan - markPadding];
    }
    if (interval[0] > interval[1]) {
        return undefined;
    }
    const clipped = clipInterval(origin, direction, viewport, interval);
    return clipped ? {origin, direction, interval: clipped, extentX, extentY} : undefined;
}

/**
 * @brief 障害物と重なる中心位置の区間を除き、希望位置に最も近い空き位置を選ぶ。
 * @param line 配置対象の線分と表示条件。
 * @param obstacles 配置を避ける矩形の並び。
 * @param preferred 優先して使用する位置。
 * @return 計算または取得した数値。取得・生成できない場合はundefined。
 */
function freePosition(line: LinePlacement, obstacles: readonly Rectangle[], preferred: number): number | undefined {
    let intervals: [number, number][] = [line.interval];
    for (const rectangle of obstacles) {
        const expanded: Rectangle = {left: rectangle.left - line.extentX - markPadding, right: rectangle.right + line.extentX + markPadding,
            top: rectangle.top - line.extentY - markPadding, bottom: rectangle.bottom + line.extentY + markPadding};
        const blocked = clipInterval(line.origin, line.direction, expanded, line.interval);
        if (!blocked) {
            continue;
        }
        const next: [number, number][] = [];
        for (const [low, high] of intervals) {
            if (blocked[1] < low || blocked[0] > high) {
                next.push([low, high]);
                continue;
            }
            if (blocked[0] > low) {
                next.push([low, blocked[0]]);
            }
            if (blocked[1] < high) {
                next.push([blocked[1], high]);
            }
        }
        intervals = next;
        if (!intervals.length) {
            return undefined;
        }
    }
    let chosen: number | undefined;
    for (const [low, high] of intervals) {
        const candidate = Math.max(low, Math.min(high, preferred));
        if (chosen === undefined || Math.abs(candidate - preferred) < Math.abs(chosen - preferred)) {
            chosen = candidate;
        }
    }
    return chosen;
}

/**
 * @brief 登録された集合に二直線以上ある場合だけ、同じ本数・色の山型を描く。座標から平行を推測しない。
 * 集合を最小の図形ID順に並べ、順に一重・二重…とする。数値座標を変更せず表示だけを加える。
 * 寸法記号・点・角・文字と配置済みの平行記号を避け、同じ集合では可能な範囲で位置をそろえる。
 * 描画ごとに配置を求めるため、移動・ズーム・Undo・Redo・図形JSONの復元にも追従する。
 * 短い線分や密集で空きがない線は記号を描かない。位置と色は派生表示なのでJSONへ追加保存しない。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 */
export function drawParallelMarks(env: Env): void {
    const view = env.view;
    const live = new Set(view.allRealShapes().filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param shape 処理対象の図形。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        shape => shape instanceof AbstractLine));
    const groups = env.relations.perpendicularPairs.flat().map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param group コールバックに渡された対象の要素。
         * @return 処理対象の直線の配列。
         */
        group => group.toArray().filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param line 処理対象の直線。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        line => live.has(line))
        .sort(
            /**
             * @brief 並べ替えのために二つの要素の順序を比較する。
             * @param a 直線の処理対象。
             * @param b 直線の処理対象。
             * @return 計算または取得した数値。
             */
            (a, b) => Number(a.id) - Number(b.id))).filter(
            /**
             * @brief 抽出条件を満たす要素を判定する。
             * @param group コールバックに渡された対象の要素。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            group => group.length >= 2)
        .sort(
            /**
             * @brief 並べ替えのために二つの要素の順序を比較する。
             * @param a 1番目の比較・演算対象。
             * @param b 2番目の比較・演算対象。
             * @return 計算または取得した数値。
             */
            (a, b) => Number(a[0].id) - Number(b[0].id));
    if (!groups.length) {
        return;
    }
    const obstacles = occupiedAreas(env);
    const ctx = view.ctx;
    ctx.save();
    ctx.lineWidth = markLineWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    for (const [index, group] of groups.entries()) {
        const count = index + 1;
        let groupDirection: Vec2 | undefined;
        let projection: number | undefined;
        ctx.strokeStyle = markColors[index % markColors.length];
        for (const line of group) {
            if (!line.visible) {
                continue;
            }
            const placement = linePlacement(env, line, count);
            if (!placement) {
                continue;
            }
            let preferred = (placement.interval[0] + placement.interval[1]) / 2;
            if (groupDirection && projection !== undefined) {
                const divisor = placement.direction.dot(groupDirection);
                if (Math.abs(divisor) > directionTolerance) {
                    preferred = (projection - placement.origin.dot(groupDirection)) / divisor;
                }
            }
            const position = freePosition(placement, obstacles, preferred);
            if (position === undefined) {
                continue;
            }
            const center = placement.origin.add(placement.direction.mul(position));
            if (!groupDirection) {
                groupDirection = placement.direction;
                projection = center.dot(groupDirection);
            }
            const normal = placement.direction.rot90();
            ctx.beginPath();
            for (let mark = 0; mark < count; mark++) {
                const offset = (mark - (count - 1) / 2) * markSpacing;
                const back = center.add(placement.direction.mul(offset - markHalfWidth));
                const tip = center.add(placement.direction.mul(offset + markHalfWidth));
                const top = back.add(normal.mul(markHalfHeight));
                const bottom = back.sub(normal.mul(markHalfHeight));
                ctx.moveTo(top.x, top.y);
                ctx.lineTo(tip.x, tip.y);
                ctx.lineTo(bottom.x, bottom.y);
            }
            ctx.stroke();
            obstacles.push({left: center.x - placement.extentX, right: center.x + placement.extentX,
                top: center.y - placement.extentY, bottom: center.y + placement.extentY});
        }
    }
    ctx.restore();
}
