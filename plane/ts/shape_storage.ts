/**
 * プロパティJSONの保存・読込。既存constructorへ渡す引数の変換はここで行う。
 */
import { MyError, Vec2 } from "@i18n";
import { App, parseMath } from "@parser";
import type { Term } from "@parser";
import { LengthEqualityConstraint, AngleEqualityConstraint, ParallelConstraint, PerpendicularConstraint } from "./constraint";
import { AngleEquality } from "./deduction/angle_equality";
import { LengthEquality } from "./deduction/length_equality";
import { ExprTransform } from "./deduction/expr_transform";
import { EquationProposition, ShapeProposition } from "./deduction/proposition";
import { ParallelDetector } from "./deduction/parallel_detector";
import { ParallelogramClassifier, RhombusClassifier } from "./deduction/quadrilateral";
import { ShapeEquation } from "./deduction/shape_equation";
import { TriangleCongruence } from "./deduction/triangle_congruence";
import { TriangleDetector } from "./deduction/triangle_detector";
import { TriangleSimilarity } from "./deduction/triangle_similarity";
import { Angle, DimensionLine, LengthSymbol } from "./dimension_symbol";
import { Angle__numMarks } from "./display_settings";
import type { Env } from "./env";
import { ArcArcIntersection, AngleBisector, CircleCircleTangent, CirclePointTangent, FootOfPerpendicular, LineArcIntersection, LineLineIntersection, Midpoint, Motion, PerpendicularLine, PropertyChange } from "./geometry";
import { MathEntity, TextBlock } from "./json";
import { AbstractLine, ArcByCircle, ArcByLengthSymbol, ArcByPoint, Circle, CircleArc, CircleByPoint, CircleByRadius, Ellipse, LineByPoints, ParallelLine, Point, Polygon, Quadrilateral, Shape, Triangle } from "./shape";
import type { MathEntityJSON, ShapeDocumentJSON, TextBlockJSON, VectorJSON } from "./shape_json";
import { clearShapeList, makeShapeButton, pushShapeList } from "./shape_history";
import { Assumption, Statement } from "./statement";
import { Builder__setToolByName, SelectionTool } from "./tool";
import { MathGraphWriter, parseMathGraph, readMathGraph } from "./math_storage";
import { readStoredValue, storedValueReferences } from "./value_storage";

/**
 * クラス単位の除外表。現在のMathEntityの具象クラスはすべて対応し、除外はない。
 * 個々の属性値や参照形式の検査はparseShapeDocumentと各保存器が行う。
 */
export const unsupportedShapeJSONClasses: Readonly<Record<string, string>> = {};

/**
 * 命題共通の属性で保存・復元するクラス名の集合。
 */
const statementClasses = new Set(["Statement", "LengthEquality", "AngleEquality", "TriangleCongruence", "TriangleSimilarity", "ParallelDetector", "TriangleDetector", "ParallelogramClassifier", "RhombusClassifier", "ShapeProposition"]);
/**
 * 命題クラスごとに受け付ける対象図形のクラス名。
 */
const statementTargetClasses: Readonly<Record<string, readonly string[]>> = {
    LengthEquality: ["LengthSymbol"], AngleEquality: ["Angle"],
    TriangleCongruence: ["Triangle"], TriangleSimilarity: ["Triangle"],
    ParallelDetector: ["LineByPoints", "ParallelLine", "PerpendicularLine", "FootOfPerpendicular", "AngleBisector"],
    TriangleDetector: ["Triangle"], ParallelogramClassifier: ["Quadrilateral"], RhombusClassifier: ["Quadrilateral"],
};
/**
 * 図形JSONの検証と復元で受け付けるクラス名。
 */
const supportedClasses = new Set([
    "Point", "Midpoint", "LineLineIntersection", "LineByPoints", "ParallelLine", "PerpendicularLine", "FootOfPerpendicular",
    "CircleByPoint", "CircleByRadius", "Ellipse", "ArcByPoint", "ArcByCircle", "ArcByLengthSymbol", "Polygon", "Triangle", "Quadrilateral", "Angle", "AngleBisector", "LengthSymbol",
    "LineArcIntersection", "ArcArcIntersection", "LengthEqualityConstraint", "AngleEqualityConstraint", "ParallelConstraint", "PerpendicularConstraint", "TextBlock", "Assumption", "ShapeEquation",
    "CirclePointTangent", "CircleCircleTangent",
    "DimensionLine", "Motion", "ExprTransform", "EquationProposition",
    ...statementClasses,
]);

/**
 * 図形JSONの入力・復元エラーとして共通の接頭辞付きで例外を送出する。
 */
function fail(message: string): never { throw new MyError(`図形JSON: ${message}`); }
/**
 * 配列とnullを除いたオブジェクトかを判定する。
 */
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
/**
 * 先行ゼロのない非負の安全な整数を表すID文字列かを判定する。
 */
function numericId(value: unknown): value is string {
    return typeof value === "string" && /^(0|[1-9]\d*)$/.test(value) && Number.isSafeInteger(Number(value));
}
/**
 * 有限の数値かを判定する。
 */
function finite(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value); }
/**
 * x・yが有限の数値であるオブジェクトかを判定する。
 */
function vector(value: unknown): value is VectorJSON { return record(value) && finite(value.x) && finite(value.y); }
/**
 * 検証済みのJSON座標からVec2を生成する。
 */
function vec(value: VectorJSON): Vec2 { return new Vec2(value.x, value.y); }

/**
 * 図形の入力参照と、ラベルなどの所有要素を列挙する。再計算用dependenciesとは別。
 */
function references(data: MathEntityJSON, termCount = 0): string[] {
    const refs: string[] = [];
    for (const name of ["caption", "bound", "parent", "pointA", "pointB", "point", "center", "xPoint", "foot", "line", "lineA", "lineB", "arc", "arc1", "arc2", "circle", "circle1", "circle2", "intersection", "lengthSymbol", "lengthSymbolA", "lengthSymbolB", "textBlock"] as const) {
        if (name in data) refs.push((data as unknown as Record<string, string>)[name]);
    }
    for (const name of ["points", "lines", "tangentPoints", "shapes", "auxiliaryShapes"] as const) {
        if (name in data) refs.push(...(data as unknown as Record<string, string[]>)[name]);
    }
    // 定理側のIDは別作図のもの。対応値だけを、この作図の参照として保存・検証する。
    if ("theorem" in data && data.theorem) {
        refs.push(...Object.values(data.theorem.bindings));
    }
    if (data.className === "Motion") {
        for (const change of data.propertyChanges) {
            refs.push(change.widget, ...storedValueReferences(change.oldValue, termCount), ...storedValueReferences(change.newValue, termCount));
        }
    }
    if (data.className === "ExprTransform") {
        refs.push(...data.equalAngles);
    }
    return refs;
}

/**
 * 型・未対応クラス・参照先は、現在の作図を消す前に検査する。
 */
export function parseShapeDocument(value: unknown): ShapeDocumentJSON {
    if (!record(value) || value.type !== "sakuzu-shapes" || value.version !== 1 || !Array.isArray(value.entities) || !Array.isArray(value.roots)) fail("形式またはversionが違います。");
    if (!record(value.view) || !vector(value.view.min) || !vector(value.view.max)
        || value.view.min.x >= value.view.max.x || value.view.min.y >= value.view.max.y) fail("表示範囲が不正です。");
    const entities = new Map<string, Record<string, unknown>>();
    const math = value.math === undefined ? undefined : parseMathGraph(value.math);
    /**
     * 文書内の数式参照が範囲内かを確認する。
     */
    const termIndex = (index: unknown): boolean => typeof index === "number" && Number.isSafeInteger(index) && index >= 0 && index < (math?.terms.length ?? 0);
    const orders = new Set<number>();
    for (const item of value.entities) {
        if (!record(item) || typeof item.className !== "string" || !numericId(item.id)) fail("classNameまたはidが不正です。");
        if (!supportedClasses.has(item.className)) fail(`${item.className} (id=${item.id}) は未対応です。${unsupportedShapeJSONClasses[item.className] ?? ""}`);
        if (entities.has(item.id)) fail(`idが重複しています: ${item.id}`);
        entities.set(item.id, item);
        /**
         * 指定属性を検査し、不正ならクラス名・ID・属性名を付けて拒否する。
         */
        const require = (name: string, check: (x: unknown) => boolean) => { if (!check(item[name])) fail(`${item.className} (id=${item.id}) の ${name} が不正です。`); };
        for (const field of ["order", "lineWidth", "radiusY", "rotation"] as const) if (field in item) require(field, x => finite(x) && (field !== "order" || Number.isInteger(x) && x >= 0));
        if (typeof item.order === "number") {
            if (orders.has(item.order)) fail(`依存順序が重複しています: ${item.order}`);
            orders.add(item.order);
        }
        for (const field of ["visible", "outerAngle"] as const) if (field in item) require(field, x => typeof x === "boolean");
        for (const field of ["name", "color", "mathText"] as const) if (field in item) require(field, x => typeof x === "string");
        for (const field of ["caption", "bound", "parent", "textBlock"] as const) if (field in item) require(field, numericId);
        /**
         * 指定属性が有効な図形ID文字列かを検査する。
         */
        const id = (name: string) => require(name, numericId);
        /**
         * 指定属性が有効な図形ID文字列の配列かを検査する。
         */
        const ids = (name: string) => require(name, x => Array.isArray(x) && x.every(numericId));
        /**
         * 接線の二つの接点・二本の線を、異なるIDの組として受け付ける。
         */
        const pairIds = (name: string) => require(name, x => Array.isArray(x) && x.length === 2 && x.every(numericId) && x[0] !== x[1]);
        /**
         * 指定属性が有限の数値かを検査する。
         */
        const number = (name: string) => require(name, finite);
        for (const name of ["mute"] as const) {
            if (name in item) {
                require(name, x => typeof x === "boolean");
            }
        }
        if ("interval" in item) {
            number("interval");
        }
        if ("equationTerm" in item) {
            require("equationTerm", termIndex);
            if (!["App", "Binding"].includes(math!.terms[item.equationTerm as number].kind)) {
                fail(`${item.id} の数式はAppである必要があります。`);
            }
        }
        switch (item.className) {
        case "Point": require("position", vector); break;
        case "Midpoint": require("position", vector); id("pointA"); id("pointB"); break;
        case "LineLineIntersection": require("position", vector); id("lineA"); id("lineB"); break;
        case "LineByPoints": id("pointA"); id("pointB"); break;
        case "ParallelLine": case "PerpendicularLine": id("pointA"); id("line"); break;
        case "FootOfPerpendicular": id("pointA"); id("line"); id("foot"); break;
        case "CircleByPoint": id("center"); id("point"); break;
        case "CircleByRadius": id("center"); id("lengthSymbol"); break;
        case "Ellipse": id("center"); id("xPoint"); number("radiusY"); break;
        case "ArcByPoint": id("center"); id("pointA"); id("pointB"); break;
        case "ArcByCircle": case "ArcByLengthSymbol":
            id("center"); id("pointA"); id("pointB");
            id(item.className === "ArcByCircle" ? "circle" : "lengthSymbol");
            number("startAngle"); number("endAngle"); break;
        case "Polygon": case "Triangle": case "Quadrilateral":
            ids("points"); ids("lines");
            require("points", x => Array.isArray(x) && x.length >= 3 && (item.className !== "Triangle" || x.length === 3) && (item.className !== "Quadrilateral" || x.length === 4));
            break;
        case "Angle":
            id("lineA"); id("lineB"); id("intersection");
            require("angleMark", x => Number.isInteger(x) && finite(x) && x >= 0 && x < Angle__numMarks);
            require("outerAngle", x => typeof x === "boolean"); break;
        case "AngleBisector": id("lineA"); id("lineB"); id("pointA"); break;
        case "LengthSymbol": id("pointA"); id("pointB"); require("lengthKind", x => Number.isInteger(x) && finite(x) && x >= 0 && x < (x % 2 === 1 ? 5 : 6)); break;
        case "LineArcIntersection": id("line"); id("arc"); id("pointA"); id("pointB"); break;
        case "ArcArcIntersection": id("arc1"); id("arc2"); id("pointA"); id("pointB"); break;
            case "CirclePointTangent":
                id("circle");
                id("point");
                pairIds("tangentPoints");
                pairIds("lines");
                break;
            case "CircleCircleTangent":
                id("circle1");
                id("circle2");
                id("point");
                pairIds("lines");
                break;
        case "LengthEqualityConstraint": id("lengthSymbolA"); id("lengthSymbolB"); break;
        case "AngleEqualityConstraint": ids("shapes"); break;
        case "ParallelConstraint": case "PerpendicularConstraint": id("lineA"); id("lineB"); break;
        case "Assumption": require("equation", x => typeof x === "string"); id("textBlock"); break;
            case "ShapeEquation":
            case "EquationProposition":
                require("equation", x => typeof x === "string");
                id("textBlock");
                ids("shapes");
                ids("auxiliaryShapes");
                number("reason");
                break;
            case "DimensionLine":
                id("pointA");
                id("pointB");
                id("caption");
                number("shift");
                require("text", x => typeof x === "string");
                break;
            case "ExprTransform":
                require("equation", x => typeof x === "string");
                require("equationTerm", termIndex);
                require("terms", x => Array.isArray(x) && x.every(termIndex));
                ids("equalAngles");
                number("reason");
                id("textBlock");
                break;
            case "Motion":
                require("propertyChanges", x => Array.isArray(x) && x.every(change => record(change)
                    && numericId(change.widget) && typeof change.propertyName === "string" && change.propertyName.length > 0
                    && "oldValue" in change && "newValue" in change));
                break;
            case "TextBlock":
                require("text", x => typeof x === "string");
                require("isTex", x => typeof x === "boolean");
                if ("equationDisplay" in item) {
                    require("equationDisplay", x => typeof x === "boolean");
                }
                if (item.equationDisplay === false) {
                    for (const match of (item.text as string).matchAll(/\\htmlId\{tex-term-ref-(\d+)\}/g)) {
                        if (!termIndex(Number(match[1]))) {
                            fail(`${item.id} の文字表示の数式参照が不正です。`);
                        }
                    }
                }
                require("offset", vector);
                require("position", vector);
                break;
        default: ids("shapes"); ids("auxiliaryShapes"); number("reason"); if ("shapeClass" in item) number("shapeClass");
        }
        if (["LineByPoints", "ParallelLine", "PerpendicularLine", "FootOfPerpendicular", "AngleBisector"].includes(item.className)) require("lineKind", x => Number.isInteger(x) && finite(x) && x >= 0 && x <= 3);
        if (["Angle", "AngleBisector"].includes(item.className)) for (const name of ["directionA", "directionB"]) require(name, x => x === -1 || x === 1);
        if ("theorem" in item) {
            if (!["AngleEquality", "LengthEquality"].includes(item.className)) {
                fail("定理の適用根拠は等角・等長にだけ保存できます。");
            }
            require("theorem", x => record(x) && typeof x.name === "string" && typeof x.formula === "string"
                && record(x.bindings) && Object.keys(x.bindings).every(numericId) && Object.values(x.bindings).every(numericId));
        }
    }
    for (const root of value.roots) if (!numericId(root) || !entities.has(root)) fail(`最上位の図形IDが不正です: ${String(root)}`);
    if (new Set(value.roots).size !== value.roots.length) fail("最上位の図形IDが重複しています。");
    for (const item of entities.values()) {
        for (const id of references(item as unknown as MathEntityJSON, math?.terms.length)) if (!entities.has(id)) fail(`${item.id} の参照先がありません: ${id}`);
        // 内部要素はconstructorで新規生成せず再利用するため、消去前に参照先の種類と線の始点を検査する。
        if (item.className === "CirclePointTangent" || item.className === "CircleCircleTangent") {
            const circleIds = item.className === "CirclePointTangent" ? [item.circle] : [item.circle1, item.circle2];
            if (circleIds.some(id => !["CircleByPoint", "CircleByRadius"].includes(entities.get(id as string)!.className as string))) {
                fail(`${item.id} の接線の参照元は円である必要があります。`);
            }
            const lines = (item.lines as string[]).map(id => entities.get(id)!);
            if (lines.some(line => line.className !== "LineByPoints")) {
                fail(`${item.id} の接線には二点で定まる線が必要です。`);
            }
            if (item.className === "CirclePointTangent") {
                if ((item.tangentPoints as string[]).some(id => entities.get(id)!.className !== "Point")
                    || lines.some(line => line.pointA !== item.point || entities.get(line.pointB as string)?.className !== "Point")) {
                    fail(`${item.id} の接点または線の端点の対応が不正です。`);
                }
            }
            else if (entities.get(item.point as string)!.className !== "Point"
                || lines.some(line => [line.pointA, line.pointB].some(id => entities.get(id as string)?.className !== "Point"))) {
                fail(`${item.id} の相似中心または線の端点が不正です。`);
            }
        }
        if (["TextBlock", "Assumption"].includes(item.className as string) && "caption" in item
            || "textBlock" in item && !["AngleEqualityConstraint", "Assumption", "ShapeEquation", "ExprTransform", "EquationProposition"].includes(item.className as string)) fail(`${item.id} のラベル所有関係は未対応です。`);
        for (const field of ["caption", "textBlock"]) if (field in item) {
            const child = entities.get(item[field] as string)!;
            if (child.className !== "TextBlock" || child.parent !== item.id && item.className !== "EquationProposition") fail(`${item.id} の ${field} の所有関係が不正です。`);
        }
        if (item.className === "EquationProposition") {
            const shapes = item.shapes as string[];
            if (shapes.length !== 1 || shapes[0] !== item.textBlock) {
                fail(`${item.id} の数式命題の対象と文字表示が一致しません。`);
            }
        }
        if (item.className === "ExprTransform" && (item.equalAngles as string[]).some(id => entities.get(id)!.className !== "Angle")) {
            fail(`${item.id} の式変形の等角参照が不正です。`);
        }
        if (item.className === "AngleEqualityConstraint") {
            const shapes = item.shapes as string[];
            if (shapes.length !== 2 || shapes.some(id => entities.get(id)!.className !== "Angle")) fail(`${item.id} の等角拘束には二つの角が必要です。`);
        }
        if (typeof item.className === "string" && statementTargetClasses[item.className]) {
            const shapes = item.shapes as string[];
            const count = ["TriangleDetector", "ParallelogramClassifier", "RhombusClassifier"].includes(item.className) ? 1 : 2;
            if (shapes.length !== count || shapes.some(id => !statementTargetClasses[item.className as string].includes(entities.get(id)!.className as string))) fail(`${item.id} の推論対象の数または型が不正です。`);
        }
    }
    const highestId = [...entities.keys()].reduce((max, id) => Math.max(max, Number(id)), 1);
    if (highestId > Number.MAX_SAFE_INTEGER - entities.size - 1) fail("自動生成要素に割り当てるIDの余地がありません。");
    return value as unknown as ShapeDocumentJSON;
}

/**
 * 停止中の作図から参照先も含めて各要素を一度ずつ収集し、ID参照の図形文書を返す。
 * MathEntity.toJsonへ文書共通のMathGraphWriterを渡し、数式の共有ノードをmathへ保存する。
 * equationTermとExprTransform.termsはその表の添字であり、図形IDや表示用Term.idとは別。
 * Motionの対象と属性値の図形参照も収集し、値はvalue_storage.tsの形式へ変換する。
 * Env、DOM、実行中のアニメーション、キャッシュ、操作履歴は保存しない。
 */
export function getShapeDocument(env: Env): ShapeDocumentJSON {
    if (!env.view || env.disposed || env.playback.View__isPlayBack) fail("保存元の画面が未初期化・破棄済み、または再生中です。");
    const saved = new Map<string, MathEntityJSON>();
    const math = new MathGraphWriter();
    /**
     * 所属環境とIDを確認し、参照先も含めて要素を一度ずつ保存候補へ収集する。
     */
    const visit = (entity: MathEntity) => {
        if (entity.env !== env || env.idMap.get(entity.id) !== entity) fail(`図形の所有先またはIDが不正です: ${entity.id}`);
        if (saved.has(entity.id)) return;
        if (unsupportedShapeJSONClasses[entity.constructor.name]) fail(`${entity.constructor.name} (id=${entity.id}) は未対応です。${unsupportedShapeJSONClasses[entity.constructor.name]}`);
        const data = entity.toJson(math);
        // 同じ式や部分式を持つ複数の図形でも、共通の参照表へ一度だけ保存する。
        if ("equation" in entity && entity.equation instanceof App) {
            data.equationTerm = math.reference(entity.equation);
        }
        saved.set(entity.id, data);
        for (const id of references(data, math.data.terms.length)) {
            const target = env.idMap.get(id);
            if (!(target instanceof MathEntity)) fail(`参照先がありません: ${id}`);
            visit(target);
        }
    };
    for (const root of env.view.shapes) visit(root);
    return parseShapeDocument({type: "sakuzu-shapes", version: 1, roots: env.view.shapes.map(x => x.id), entities: [...saved.values()],
        ...(math.data.terms.length ? {math: math.data} : {}),
        view: {min: {x: env.view.min.x, y: env.view.min.y}, max: {x: env.view.max.x, y: env.view.max.y}}});
}

/**
 * 収集した図形文書をインデント付きJSON文字列として返す。
 */
export function getShapesText(env: Env): string { return JSON.stringify(getShapeDocument(env), null, 2); }

/**
 * 図形JSONのIDを解決し、依存先からconstructorで図形を復元する。
 * 接線は点・線・端点・ラベルを先に各保存IDで復元し、geometry.tsのconstructorへ渡す。
 * constructor内で同じ要素を二重生成せず、同じ座標でも異なるIDの点は別の参照として維持する。
 */
class ShapeReader {
    /**
     * 保存IDから検証済みJSON属性への対応表。
     */
    private readonly records: Map<string, MathEntityJSON>;
    /**
     * 保存IDから復元済みインスタンスへの対応表。
     */
    private readonly instances = new Map<string, MathEntity>();
    /**
     * 復元中のID。依存先の循環を検出する。
     */
    private readonly visiting = new Set<string>();
    /**
     * 自動生成される文字要素の所有元IDと属性名。
     */
    private readonly owners = new Map<string, {
        /**
         * この対象を含む親への参照。
         */
        parent: string;
        /**
         * 所有元から文字要素を参照する属性名。
         */
        field: "caption" | "textBlock"}>();
    /**
     * ビュー直下へ置く要素の保存ID集合。
     */
    private readonly roots: Set<string>;
    /**
     * 保存された順序番号を復元先の順序へ対応付ける表。
     */
    private readonly orderRanks: Map<number, number>;
    /**
     * 復元に使う解析済みの数式。
     */
    private readonly equations = new Map<string, App>();
    /**
     * 復元した全数式ノード。各図形の式と選択項が同じノードを共有する。
     */
    private readonly terms: Term[];

    /**
     * ShapeReaderの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** この対象が所属する作図環境。 */ private readonly env: Env, /** 復元する図形JSONの文書。 */ private readonly document: ShapeDocumentJSON) {
        this.records = new Map(document.entities.map(x => [x.id, x]));
        this.terms = document.math ? readMathGraph(document.math) : [];
        this.roots = new Set(document.roots);
        // Undoなどで元の番号に欠番があっても、次のsetOrder()が既存番号と衝突しない。
        const orders = document.entities.flatMap(x => x.order === undefined ? [] : [x.order]).sort((a, b) => a - b);
        this.orderRanks = new Map(orders.map((order, rank) => [order, rank]));
        // パース不能な式やconstructorの入力型に合わない式は、現在の作図を消す前に拒否する。
        for (const data of document.entities) if (data.equationTerm !== undefined || data.className === "Assumption" || data.className === "ShapeEquation" || data.className === "EquationProposition") {
            let equation: Term;
            try {
                equation = data.equationTerm !== undefined ? this.terms[data.equationTerm] : parseMath((data as {equation: string}).equation);
            }
            catch (error) { fail(`${data.className} (id=${data.id}) の数式をパースできません。${error instanceof Error ? error.message : String(error)}`); }
            if (!(equation instanceof App)) fail(`${data.className} (id=${data.id}) の数式はAppである必要があります。`);
            if (data.className === "ShapeEquation" && !equation.isEq()) fail(`ShapeEquation (id=${data.id}) には等式が必要です。`);
            this.equations.set(data.id, equation);
        }
        for (const data of document.entities) for (const field of ["caption", "textBlock"] as const) if (field in data) {
            const id = (data as unknown as Record<string, string>)[field];
            // 数式命題が他の図形の表示を選択した場合、その表示の所有者は変更しない。
            if (data.className === "EquationProposition" && (this.records.get(id) as TextBlockJSON).parent !== data.id) {
                continue;
            }
            if (this.owners.has(id)) fail(`所有要素が共有されています: ${id}`);
            this.owners.set(id, {parent: data.id, field});
        }
    }

    /**
     * チェックボックスがオンかどうかを返す。
     */
    private checked<T extends MathEntity>(id: string, type: abstract new (...args: never[]) => T): T {
        const entity = this.get(id);
        if (!(entity instanceof type)) fail(`${id} は ${type.name} ではありません。`);
        return entity;
    }
    /**
     * IDを解決し、Point型であることを確認して返す。
     */
    private point(id: string): Point { return this.checked(id, Point); }
    /**
     * IDを解決し、直線の基底型であることを確認して返す。
     */
    private line(id: string): AbstractLine { return this.checked(id, AbstractLine); }
    /**
     * IDを解決し、円・円弧の型であることを確認して返す。
     */
    private arc(id: string): CircleArc { return this.checked(id, CircleArc); }
    /**
     * IDを解決し、LengthSymbol型であることを確認して返す。
     */
    private symbol(id: string): LengthSymbol { return this.checked(id, LengthSymbol); }
    /**
     * IDを解決し、Angle型であることを確認して返す。
     */
    private angle(id: string): Angle { return this.checked(id, Angle); }
    /**
     * ID列を順番どおりに数学的要素の配列へ解決する。
     */
    private list(ids: string[]): MathEntity[] { return ids.map(id => this.get(id)); }

    /**
     * 生成した要素へ保存IDを対応付け、重複やID衝突を検出する。
     */
    private bind(data: MathEntityJSON, entity: MathEntity): void {
        if (this.instances.has(data.id)) fail(`二重に生成されました: ${data.id}`);
        if (entity.id !== data.id) {
            if (this.env.idMap.has(data.id)) fail(`IDが衝突しました: ${data.id}`);
            this.env.idMap.delete(entity.id);
            entity.id = data.id;
            this.env.idMap.set(data.id, entity);
        }
        this.instances.set(data.id, entity);
        if (data.order !== undefined) {
            entity.order = this.orderRanks.get(data.order)!;
            this.env.entity.MathEntity__orderSet.add(entity);
        }
        if (this.roots.has(data.id)) this.env.view.shapes.push(entity);
    }

    /**
     * 保存した文字属性と親から文字ブロックを生成する。
     */
    private text(data: TextBlockJSON, parent?: MathEntity): TextBlock {
        const input = {id: data.id, text: data.text, isTex: data.isTex, offset: vec(data.offset), visible: data.visible, parent};
        const entity = new TextBlock(this.env, input);
        this.bind(data, entity);
        return entity;
    }

    /**
     * 保存済みの基本属性と所有する名前表示をconstructor用の値へ変換する。
     */
    private common(data: MathEntityJSON) {
        let caption: TextBlock | undefined;
        if (data.caption) {
            const child = this.records.get(data.caption) as TextBlockJSON;
            const existing = this.instances.get(child.id);
            caption = existing ? this.checked(child.id, TextBlock) : this.text(child);
        }
        return {id: data.id, name: data.name, color: data.color, lineWidth: data.lineWidth, visible: data.visible, mute: data.mute, interval: data.interval, caption};
    }

    /**
     * 復元済み要素を再利用し、所有元と依存先を解決してから指定IDの要素を生成する。
     */
    private get(id: string): MathEntity {
        const cached = this.instances.get(id);
        if (cached) return cached;
        const owner = this.owners.get(id);
        if (owner) {
            this.get(owner.parent);
            const owned = this.instances.get(id);
            if (!owned) fail(`自動生成要素を対応付けられません: ${id}`);
            return owned;
        }
        if (this.visiting.has(id)) fail(`constructorの入力参照が循環しています: ${id}。この図形構成は未対応です。`);
        this.visiting.add(id);
        const data = this.records.get(id)!;
        const args = this.common(data);
        let entity: MathEntity;
        switch (data.className) {
        case "Point": entity = new Point(this.env, {...args, position: vec(data.position)}); break;
        case "Midpoint": entity = new Midpoint(this.env, {...args, position: vec(data.position), pointA: this.point(data.pointA), pointB: this.point(data.pointB)}); break;
        case "LineLineIntersection": entity = new LineLineIntersection(this.env, {...args, position: vec(data.position), lineA: this.line(data.lineA), lineB: this.line(data.lineB)}); break;
        case "LineByPoints": entity = new LineByPoints(this.env, {...args, lineKind: data.lineKind, pointA: this.point(data.pointA), pointB: this.point(data.pointB)}); break;
        case "ParallelLine": entity = new ParallelLine(this.env, {...args, lineKind: data.lineKind, pointA: this.point(data.pointA), line: this.line(data.line)}); break;
        case "PerpendicularLine": entity = new PerpendicularLine(this.env, {...args, lineKind: data.lineKind, pointA: this.point(data.pointA), line: this.line(data.line)}); break;
        case "FootOfPerpendicular": entity = new FootOfPerpendicular(this.env, {...args, lineKind: data.lineKind, pointA: this.point(data.pointA), line: this.line(data.line), foot: this.point(data.foot)}); break;
        case "CircleByPoint": entity = new CircleByPoint(this.env, {...args, center: this.point(data.center), point: this.point(data.point)}); break;
        case "CircleByRadius": entity = new CircleByRadius(this.env, {...args, center: this.point(data.center), lengthSymbol: this.symbol(data.lengthSymbol)}); break;
        case "Ellipse": entity = new Ellipse(this.env, {...args, center: this.point(data.center), xPoint: this.point(data.xPoint), radiusY: data.radiusY}); break;
        case "ArcByPoint": entity = new ArcByPoint(this.env, {...args, center: this.point(data.center), pointA: this.point(data.pointA), pointB: this.point(data.pointB)}); break;
        case "ArcByCircle":
            entity = new ArcByCircle(this.env, {...args, center: this.point(data.center), circle: this.arc(data.circle), pointA: this.point(data.pointA), pointB: this.point(data.pointB), startAngle: data.startAngle, endAngle: data.endAngle}); break;
        case "ArcByLengthSymbol":
            entity = new ArcByLengthSymbol(this.env, {...args, center: this.point(data.center), lengthSymbol: this.symbol(data.lengthSymbol), pointA: this.point(data.pointA), pointB: this.point(data.pointB), startAngle: data.startAngle, endAngle: data.endAngle}); break;
        case "Polygon": case "Triangle": case "Quadrilateral": {
            const input = {...args, points: data.points.map(id => this.point(id)), lines: data.lines.map(id => this.line(id))};
            entity = data.className === "Triangle" ? new Triangle(this.env, input) : data.className === "Quadrilateral" ? new Quadrilateral(this.env, input) : new Polygon(this.env, input); break;
        }
        case "Angle": {
            const lineA = this.line(data.lineA), lineB = this.line(data.lineB);
            const intersection = this.point(data.intersection);
            this.connectBounds();
            entity = new Angle(this.env, {...args, lineA, lineB, directionA: data.directionA, directionB: data.directionB, angleMark: data.angleMark});
            if ((entity as Angle).intersection !== intersection) fail(`${id} の角の頂点が一致しません。`);
            break;
        }
        case "AngleBisector": {
            const lineA = this.line(data.lineA), lineB = this.line(data.lineB), point = this.point(data.pointA);
            this.connectBounds();
            entity = new AngleBisector(this.env, {...args, lineKind: data.lineKind, lineA, lineB, directionA: data.directionA, directionB: data.directionB});
            if ((entity as AngleBisector).pointA !== point) fail(`${id} の二等分線の頂点が一致しません。`);
            break;
        }
        case "LengthSymbol": entity = new LengthSymbol(this.env, {...args, pointA: this.point(data.pointA), pointB: this.point(data.pointB), lengthKind: data.lengthKind}); break;
            case "DimensionLine":
                entity = new DimensionLine(this.env, {...args, caption: args.caption!, pointA: this.point(data.pointA), pointB: this.point(data.pointB), shift: data.shift, text: data.text});
                break;
            case "ExprTransform":
                entity = new ExprTransform(this.env, {...args, reason: data.reason, equation: this.equations.get(id)!,
                    terms: data.terms.map(index => this.terms[index]), equalAngles: data.equalAngles.map(id => this.angle(id))});
                break;
            case "EquationProposition": {
                const ownsText = (this.records.get(data.textBlock) as TextBlockJSON).parent === id;
                entity = new EquationProposition(this.env, {...args, reason: data.reason, equation: this.equations.get(id)!,
                    shapes: ownsText ? [] : this.list(data.shapes), auxiliaryShapes: this.list(data.auxiliaryShapes)});
                (entity as EquationProposition).mathText = data.mathText ?? "";
                break;
            }
            case "Motion":
                // 対象に自己参照や他のMotionが含まれても、全図形の生成後に値を接続する。
                entity = new Motion(this.env, {...args, propertyChanges: []});
                break;
        case "LineArcIntersection": entity = new LineArcIntersection(this.env, {...args, line: this.line(data.line), arc: this.arc(data.arc), pointA: this.point(data.pointA), pointB: this.point(data.pointB)}); break;
        case "ArcArcIntersection": entity = new ArcArcIntersection(this.env, {...args, arc1: this.arc(data.arc1), arc2: this.arc(data.arc2), pointA: this.point(data.pointA), pointB: this.point(data.pointB)}); break;
            case "CirclePointTangent":
                entity = new CirclePointTangent(this.env, {
                    ...args,
                    circle: this.checked(data.circle, Circle),
                    point: this.point(data.point),
                    tangentPoints: data.tangentPoints.map(id => this.point(id)),
                    lines: data.lines.map(id => this.checked(id, LineByPoints)),
                });
                break;
            case "CircleCircleTangent":
                entity = new CircleCircleTangent(this.env, {
                    ...args,
                    circle1: this.checked(data.circle1, Circle),
                    circle2: this.checked(data.circle2, Circle),
                    point: this.point(data.point),
                    lines: data.lines.map(id => this.checked(id, LineByPoints)),
                });
                break;
        case "LengthEqualityConstraint": entity = new LengthEqualityConstraint(this.env, {...args, lengthSymbolA: this.symbol(data.lengthSymbolA), lengthSymbolB: this.symbol(data.lengthSymbolB)}); break;
        case "AngleEqualityConstraint": entity = new AngleEqualityConstraint(this.env, {...args, shapes: data.shapes.map(id => this.angle(id)),
            equation: this.equations.get(id), showEquation: Boolean(data.textBlock)}); break;
        case "ParallelConstraint": case "PerpendicularConstraint": {
            const input = {...args, lineA: this.line(data.lineA), lineB: this.checked(data.lineB, LineByPoints)};
            entity = data.className === "ParallelConstraint" ? new ParallelConstraint(this.env, input) : new PerpendicularConstraint(this.env, input); break;
        }
        case "Assumption":
            entity = new Assumption(this.env, {...args, equation: this.equations.get(id)!}); break;
        case "ShapeEquation": {
            const input = {
                ...args, equation: this.equations.get(id)!, reason: data.reason,
                shapes: this.list(data.shapes), auxiliaryShapes: this.list(data.auxiliaryShapes),
                mathText: data.mathText,
            };
            entity = new ShapeEquation(this.env, input);
            break;
        }
        case "TextBlock":
            entity = this.text(data, data.parent ? this.get(data.parent) : undefined);
            this.visiting.delete(id);
            return entity;
        default: {
            // 等角・等長の復元では適用根拠も渡す。図形JSONは証明の再実行を行わない。
            const input = {...args, reason: data.reason, shapes: this.list(data.shapes), auxiliaryShapes: this.list(data.auxiliaryShapes), mathText: data.mathText, theorem: data.theorem};
            switch (data.className) {
            case "Statement": entity = new Statement(this.env, input); break;
                case "ShapeProposition":
                    entity = new ShapeProposition(this.env, input);
                    break;
            case "LengthEquality":
                if (input.shapes.length !== 2 || !input.shapes.every(x => x instanceof LengthSymbol)) fail(`${id} の等長の対象が不正です。`);
                entity = new LengthEquality(this.env, input); break;
            case "AngleEquality":
                if (input.shapes.length !== 2 || !input.shapes.every(x => x instanceof Angle)) fail(`${id} の等角の対象が不正です。`);
                entity = new AngleEquality(this.env, input); break;
            case "TriangleCongruence": entity = new TriangleCongruence(this.env, input); break;
            case "TriangleSimilarity": entity = new TriangleSimilarity(this.env, input); break;
            case "ParallelDetector": entity = new ParallelDetector(this.env, input); break;
            case "TriangleDetector": entity = new TriangleDetector(this.env, input); break;
            case "ParallelogramClassifier": entity = new ParallelogramClassifier(this.env, input); break;
            case "RhombusClassifier": entity = new RhombusClassifier(this.env, input); break;
            default: fail(`未対応の生成先です: ${id}`);
            }
            if (data.shapeClass !== undefined && "shapeClass" in entity) (entity as TriangleDetector).shapeClass = data.shapeClass;
        }
        }
        this.bind(data, entity);
        const textBlockId = "textBlock" in data ? data.textBlock : undefined;
        if (textBlockId && (entity instanceof AngleEqualityConstraint || entity instanceof Assumption || entity instanceof ShapeEquation || entity instanceof ExprTransform
            || entity instanceof EquationProposition && (this.records.get(textBlockId) as TextBlockJSON).parent === id)) {
            const child = entity.textBlock;
            if (!child) fail(`${id} の数式表示を生成できません。`);
            this.bind(this.records.get(textBlockId)!, child);
        }
        this.visiting.delete(id);
        this.connectBounds();
        entity.setRelations();
        return entity;
    }

    /**
     * 線と、その線上の点の相互参照は、constructorの入力にせず生成後に接続する。
     */
    private connectBounds(): void {
        for (const [id, instance] of this.instances) {
            const data = this.records.get(id)!;
            if (instance instanceof Point && "bound" in data && data.bound) {
                const bound = this.instances.get(data.bound);
                if (bound && instance.bound !== bound) {
                    if (!(bound instanceof AbstractLine || bound instanceof CircleArc)) fail(`${id} の所属先が不正です。`);
                    instance.bound = bound;
                    instance.setRelations();
                }
            }
        }
    }

    /**
     * 全要素と移動拘束を復元し、ルート図形・順序・幾何関係を作図へ設定する。
     */
    read(): MathEntity[] {
        for (const id of this.document.roots) this.get(id);
        // boundだけから参照される図形や、所有するラベルも生成する。
        for (const data of this.document.entities) this.get(data.id);
        this.connectBounds();
        this.env.view.shapes = this.document.roots.map(id => this.instances.get(id)!);
        for (const data of this.document.entities) {
            if (data.className === "Motion") {
                const motion = this.instances.get(data.id) as Motion;
                motion.propertyChanges = data.propertyChanges.map(change => new PropertyChange({
                    widget: this.get(change.widget), propertyName: change.propertyName,
                    oldValue: readStoredValue(change.oldValue, id => this.get(id), this.terms),
                    newValue: readStoredValue(change.newValue, id => this.get(id), this.terms),
                }));
            }
        }
        for (const root of this.env.view.shapes) if (!Number.isFinite(root.order)) root.setOrder();
        for (const [id, entity] of this.instances) {
            const data = this.records.get(id)!;
            entity.mute = data.mute ?? false;
            entity.interval = data.interval ?? 1;
            if (entity instanceof Point && "position" in data) entity.setPosition(vec(data.position));
            if (entity instanceof Shape) entity.name = data.name ?? "";
            if (entity instanceof LengthSymbol && data.className === "LengthSymbol") entity.lengthKind = data.lengthKind;
        }
        for (const entity of this.instances.values()) if (entity instanceof AbstractLine) entity.calc();
        // 拘束のconstructorが一時的に動かした端点を戻した後で、寸法線の法線と中心を確定する。
        for (const entity of this.instances.values()) {
            if (entity instanceof DimensionLine) {
                entity.calc();
            }
        }
        // 所属先が後から生成された寸法記号などの、構造上の参照を確定する。
        for (const entity of this.instances.values()) if (entity instanceof Shape && !(entity instanceof Statement)) entity.setRelations();
        this.env.relations.rightAngles.clear();
        for (const [id, entity] of this.instances) {
            const data = this.records.get(id)!;
            if (entity instanceof Angle && data.className === "Angle") {
                entity.setAngleMark(data.angleMark);
                entity.outerAngle = data.outerAngle;
                entity.eA = entity.lineA.e.mul(entity.directionA);
                entity.eB = entity.lineB.e.mul(entity.directionB);
            }
            if (entity instanceof TextBlock && data.className === "TextBlock") {
                // 数式のHTMLに埋め込まれるTermのIDは保存せず、新しい式から生成する。
                entity.text = data.equationDisplay === false
                    ? data.text.replace(/\\htmlId\{tex-term-ref-(\d+)\}/g, (_, index: string) => `\\htmlId{tex-term-${this.terms[Number(index)].id}}`)
                    : entity.getEquation()?.tex() ?? data.text;
                entity.offset = vec(data.offset);
                entity.updateTextDiv();
                entity.setTextPosition(data.position.x, data.position.y);
                if (data.rotation !== undefined) entity.setRotation(data.rotation);
                entity.setVisible(data.visible ?? true);
            }
        }
        clearShapeList(this.env);
        for (const root of this.env.view.shapes) pushShapeList(this.env, makeShapeButton(this.env, root, true));
        this.env.tempPoints = [];
        this.env.view.changed.clear();
        this.env.view.relationLogs = [];
        this.env.view.dirty = true;
        return this.env.view.shapes;
    }
}

/**
 * 対象Envの作図を置換する。未対応クラスは消去前に拒否し、生成失敗時は読込先を空に戻す。
 */
export async function loadShapesJSON(env: Env, value: unknown): Promise<MathEntity[]> {
    const document = parseShapeDocument(value);
    if (!env.view || !env.plane || env.disposed || env.playback.View__isPlayBack) fail("読込先の画面が未初期化・破棄済み、または再生中です。");
    // 所有関係も消去前に確認する。
    const reader = new ShapeReader(env, document);
    env.view.clearCanvas();
    env.playback.playBackOperations = undefined;
    env.playback.PlayBack__startIndex = NaN;
    env.entity.Widget__maxId = document.entities.reduce((max, item) => Math.max(max, Number(item.id)), 1);
    env.view.setMinMax(vec(document.view.min), vec(document.view.max));
    await Builder__setToolByName(env, SelectionTool.name, false);
    try {
        const roots = reader.read();
        env.operationHistoryComplete = false;
        return roots;
    }
    catch (error) {
        env.view.clearCanvas();
        throw new MyError(`図形JSONの生成に失敗しました。読込先は空に戻しました。${error instanceof Error ? error.message : String(error)}`);
    }
}
