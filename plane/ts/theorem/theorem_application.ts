/**
 * @file plane/ts/theorem/theorem_application.ts
 * @brief 保存済み定理の前提を確認し、対応先へ等角・等長の結論を登録する。
 */
import { App, RefVar } from "@parser";
import { AngleEquality } from "../deduction/angle_equality";
import { LengthEquality } from "../deduction/length_equality";
import { Angle, LengthSymbol } from "../dimension_symbol";
import { NotationState } from "../display_settings";
import type { Env } from "../env";
import type { MathEntity } from "../json";
import { getPointsFromLine, isEqualAngle, isEqualLength } from "../relations";
import { AbstractLine, Point } from "../shape";
import type { TheoremDocumentJSON } from "./theorem_document";
import { parseTheoremFormulaReferences } from "./theorem_formula";

/**
 * @brief 図形JSONにも残す定理名・元の主張・図形IDの対応。操作JSONには証明全文も固定する。
 */
export interface TheoremEvidenceJSON {
    /**
     * @brief 適用した保存済み定理の名前。
     */
    readonly name: string;
    /**
     * @brief 定理側のIDで表された結論。
     */
    readonly formula: string;
    /**
     * @brief 定理側IDから作図側IDへの単射。
     */
    readonly bindings: Readonly<Record<string, string>>;
}

/**
 * @brief 向きと退化の検出に使う許容値。辺長・角度の等しさの判定には使わない。
 */
const directionTolerance = 1e-10;

/**
 * @brief 適用直前の作図と開始図形を照合し、結論と依存図形を返す。作図は変更しない。
 * 対応範囲は自由点、二点を結ぶ直線、三角形、角、寸法記号と等長・等角の前提。
 * 図形のcaptionとして参照される名前表示は、幾何学的な前提や対応の対象に含めない。
 * 点の拘束、円、平行・垂直などの未対応の前提は無視せず拒否する。
 * 結論は係数1の二つの角、または二つの寸法記号の等式に限る。
 * 等しさは登録済みの関係を使い、座標上の近さや記号の一致だけでは成立扱いにしない。
 * 呼出元はtheorem_library.tsで形式検証した定理文書を渡す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param theorem 適用または検査する定理文書。
 * @param bindings 定理側の図形IDから作図側の図形IDへの対応。
 * @return 適用直前の作図と開始図形を照合し、結論と依存図形。
 */
export function validateTheoremApplication(env: Env, theorem: TheoremDocumentJSON, bindings: Readonly<Record<string, string>>): {
    /**
     * @brief 登録する結論の二つの対象。
     */
    shapes: [Angle, Angle] | [LengthSymbol, LengthSymbol];
    /**
     * @brief 結論が依存する、対応済みの開始図形。
     */
    premises: MathEntity[];
} {
    if (env.disposed || !env.view || env.readOnly) {
        throw new Error("操作可能な通常作図へ定理を適用してください。");
    }
    const records = new Map(theorem.start.drawing.entities.map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param entity 処理対象の図形要素。
         * @return 処理結果を定義された順序で格納した組。
         */
        entity => [entity.id, entity]));
    const live = new Set(env.view.allShapes());
    const targets = new Map<string, MathEntity>();
    const boundClasses = new Set(["Point", "LineByPoints", "Angle", "LengthSymbol"]);
    for (const source of records.values()) {
        if (!boundClasses.has(source.className)) {
            continue;
        }
        const target = env.idMap.get(bindings[source.id]) as MathEntity | undefined;
        const correctType = source.className === "Point" ? target instanceof Point
            : source.className === "LineByPoints" ? target instanceof AbstractLine
            : source.className === "Angle" ? target instanceof Angle : target instanceof LengthSymbol;
        if (!target || !correctType || target.env !== env || !live.has(target) || [...targets.values()].includes(target)) {
            throw new Error(`定理側 [${source.id}] の図形の対応が不足・重複しているか、型が違います。`);
        }
        targets.set(source.id, target);
    }
    if (Object.keys(bindings).length !== targets.size || Object.keys(bindings).some(
        /**
         * @brief 条件に一致する要素があるかを判定する。
         * @param id 対象を識別するID。
         * @return 条件に一致する要素があるかを表す真偽値。
         */
        id => !targets.has(id))) {
        throw new Error("開始図形に存在する点・直線・角・寸法記号だけを対応させてください。");
    }
    /**
     * @brief 前提または結論の参照先を、検査済みの対応から取り出す。
     * @param id 対象を識別するID。
     * @return 処理対象の図形要素。
     */
    const target = (id: string): MathEntity => {
        const shape = targets.get(id);
        if (!shape) {
            throw new Error(`定理側 [${id}] に対応する図形がありません。`);
        }
        return shape;
    };
    /**
     * @brief 等しさは座標や表示記号の一致ではなく、登録済みの関係で確認する。
     * @param ids 対象図形のIDの並び。
     */
    const requireEquality = (ids: readonly string[]): void => {
        const shapes = ids.map(target);
        const first = shapes[0];
        if (shapes.length < 2 || !shapes.slice(1).every(
            /**
             * @brief 各要素が共通条件を満たすかを判定する。
             * @param shape 処理対象の図形。
             * @return 各要素が共通条件を満たすかを表す真偽値。
             */
            shape => first instanceof LengthSymbol && shape instanceof LengthSymbol
            ? isEqualLength(env, first, shape) : first instanceof Angle && shape instanceof Angle && isEqualAngle(env, first, shape))) {
            throw new Error(`定理「${theorem.name}」の前提の等しさが証明されていません: ${ids.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param id 対象を識別するID。
                 * @return 生成または取得した文字列。
                 */
                id => `[${bindings[id]}]`).join(" = ")}`);
        }
    };
    /**
     * @brief 定理の線の正方向が対応先の線のどちら向きかを求める。長さの一致は使わない。
     * @param id 対象を識別するID。
     * @return 計算または取得した数値。
     */
    const lineDirection = (id: string): number => {
        const record = records.get(id);
        if (record?.className !== "LineByPoints") {
            throw new Error("この定理の直線の定義には未対応です。");
        }
        const a = target(record.pointA) as Point;
        const b = target(record.pointB) as Point;
        const line = target(id) as AbstractLine;
        const projection = b.position.sub(a.position).dot(line.e);
        if (!Number.isFinite(projection) || Math.abs(projection) < directionTolerance) {
            throw new Error("重なった点や長さ0の線へは定理を適用できません。");
        }
        return Math.sign(projection);
    };
    for (const record of records.values()) {
        switch (record.className) {
            case "TextBlock": {
                // 図形に付属する名前は表示情報であり、対応や幾何学的な前提を追加しない。
                // 単独のテキストや数式は、前提としての解釈が未対応なので引き続き拒否する。
                const parent = record.parent ? records.get(record.parent) : undefined;
                if (!parent || parent.caption !== record.id) {
                    throw new Error("図形の名前表示以外のテキストを前提に持つ定理には未対応です。");
                }
                break;
            }
            case "Point":
                if (record.bound) {
                    throw new Error("円・直線への点の拘束を前提に持つ定理には未対応です。");
                }
                break;
            case "LineByPoints": {
                const points = getPointsFromLine(env, target(record.id) as AbstractLine);
                if (!points.has(target(record.pointA) as Point) || !points.has(target(record.pointB) as Point)) {
                    throw new Error("対応する点と直線の所属関係が一致しません。");
                }
                lineDirection(record.id);
                break;
            }
            case "LengthSymbol": {
                const symbol = target(record.id) as LengthSymbol;
                const points = [target(record.pointA), target(record.pointB)];
                if (!points.includes(symbol.pointA) || !points.includes(symbol.pointB) || symbol.pointA === symbol.pointB) {
                    throw new Error("寸法記号の端点が対応していません。");
                }
                break;
            }
            case "Angle": {
                const angle = target(record.id) as Angle;
                const lines = [target(record.lineA), target(record.lineB)];
                const directions = [record.directionA * lineDirection(record.lineA), record.directionB * lineDirection(record.lineB)];
                const indexA = lines.indexOf(angle.lineA);
                const indexB = lines.indexOf(angle.lineB);
                if (indexA < 0 || indexB < 0 || indexA === indexB || angle.intersection !== target(record.intersection)
                    || angle.directionA !== directions[indexA] || angle.directionB !== directions[indexB]
                    || angle.outerAngle !== (record.outerAngle ?? false)
                    || Math.abs(angle.lineA.e.cross(angle.lineB.e)) < directionTolerance) {
                    throw new Error("角の頂点・腕・向きが対応していないか、角が退化しています。");
                }
                if (record.angleMark === NotationState.Angle__RightAngleMark && !angle.isRightAngle()) {
                    throw new Error("定理の前提の直角が登録されていません。");
                }
                break;
            }
            case "Polygon":
            case "Triangle": {
                // 多角形は点と辺の所属を表す。四辺形分類などの条件へは拡張しない。
                if (record.points.length !== 3 || record.lines.length !== 3) {
                    throw new Error("現在適用できる多角形の前提は三角形だけです。");
                }
                for (let i = 0; i < 3; i++) {
                    const points = getPointsFromLine(env, target(record.lines[i]) as AbstractLine);
                    if (!points.has(target(record.points[i]) as Point) || !points.has(target(record.points[(i + 1) % 3]) as Point)) {
                        throw new Error("三角形の辺と頂点が対応していません。");
                    }
                }
                const a = target(record.points[0]) as Point;
                const b = target(record.points[1]) as Point;
                const c = target(record.points[2]) as Point;
                const ab = b.position.sub(a.position);
                const ac = c.position.sub(a.position);
                const scale = Math.sqrt(ab.len2() * ac.len2());
                if (!(scale > 0) || !Number.isFinite(scale) || Math.abs(ab.cross(ac)) / scale < directionTolerance) {
                    throw new Error("退化した三角形へは定理を適用できません。");
                }
                break;
            }
            case "LengthEqualityConstraint":
                requireEquality([record.lengthSymbolA, record.lengthSymbolB]);
                break;
            case "AngleEqualityConstraint":
            case "LengthEquality":
            case "AngleEquality":
                requireEquality(record.shapes);
                break;
            default:
                throw new Error(`定理の前提 ${record.className} の確認には未対応です。`);
        }
    }
    // 主張入力は平行・垂直も受け付けるが、この適用処理の結論は引き続き等角・等長だけ。
    const formula = parseTheoremFormulaReferences(theorem.start.claim.formula,
        /**
         * @brief 呼出先から渡された値に応じて処理を実行する。
         * @param id 対象を識別するID。
         * @return 呼出先から渡された値に応じて処理を実行した結果。
         */
        id => {
        const shape = targets.get(id);
        if (shape instanceof AbstractLine) {
            return "line";
        }
        if (shape instanceof Angle) {
            return "angle";
        }
        return shape instanceof LengthSymbol ? "length" : undefined;
    });
    if (!(formula instanceof App) || !formula.isEq() || !formula.isValueOne() || formula.args.length !== 2
        || !formula.args.every(
            /**
             * @brief 各要素が共通条件を満たすかを判定する。
             * @param arg 処理対象の数式の項。
             * @return 各要素が共通条件を満たすかを表す真偽値。
             */
            arg => arg instanceof RefVar && arg.isValueOne())) {
        throw new Error("現在適用できる定理の結論は二つの角、または二つの寸法記号の等式です。");
    }
    const shapes = formula.args.map(
        /**
         * @brief 前提または結論の参照先を、検査済みの対応から取り出す。
         * @param arg 処理対象の数式の項。
         * @return 処理対象の図形要素。
         */
        arg => target((arg as RefVar).name));
    if (!(shapes.every(
        /**
         * @brief 各要素が共通条件を満たすかを判定する。
         * @param shape 処理対象の図形。
         * @return 各要素が共通条件を満たすかを表す真偽値。
         */
        shape => shape instanceof Angle) || shapes.every(
        /**
         * @brief 各要素が共通条件を満たすかを判定する。
         * @param shape 処理対象の図形。
         * @return 各要素が共通条件を満たすかを表す真偽値。
         */
        shape => shape instanceof LengthSymbol))) {
        throw new Error("定理の結論の両辺は同じ種類の図形である必要があります。");
    }
    return {shapes: shapes as [Angle, Angle] | [LengthSymbol, LengthSymbol], premises: [...targets.values()]};
}

/**
 * @brief 前提検査がすべて成功してから、等角・等長を生成して作図と関係へ登録する。
 * 定理固有の理由番号や推論関数は呼ばず、既存の等角・等長クラスに適用根拠を付ける。
 * theorem_browser.tsは適用後に操作を記録し、ツールのresetToolでUndo境界と定理保存通知を確定する。
 * playback.tsは記録済み操作を同じ処理へ渡すため、再生時も前提を確認する。
 * 操作JSONは証明全文を固定し、図形JSONは定理名・元の主張・ID対応を残す。
 * ライブラリを証明済み定理の保存先として信頼し、この関数内では証明操作を再検証しない。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param theorem 適用または検査する定理文書。
 * @param bindings 定理側の図形IDから作図側の図形IDへの対応。
 * @return 前提検査がすべて成功してから、等角・等長を生成して作図と関係へ登録した結果。
 */
export function applyTheorem(env: Env, theorem: TheoremDocumentJSON, bindings: Readonly<Record<string, string>>): AngleEquality | LengthEquality {
    const input = validateTheoremApplication(env, theorem, bindings);
    const evidence: TheoremEvidenceJSON = {name: theorem.name, formula: theorem.start.claim.formula, bindings: {...bindings}};
    const args = {shapes: input.shapes, auxiliaryShapes: input.premises, theorem: evidence};
    const proof = input.shapes[0] instanceof Angle ? new AngleEquality(env, args) : new LengthEquality(env, args);
    env.view.addShape(proof);
    proof.setRelations();
    env.view.dirty = true;
    return proof;
}
