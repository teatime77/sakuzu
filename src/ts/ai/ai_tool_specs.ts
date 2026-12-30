/**
 * @file src/ts/ai/ai_tool_specs.ts
 * @brief AIツールバーの各ツールの入力スロット・ヒット解決・メニュー定義と共通表示色を管理する。
 */
import { assumptionColor, provedColor } from "../core/display_settings";
import { PseudoEquationKind } from "../core/enums";

/**
 * @brief 仮定・既知要素の表示色。
 */
export const AI_KNOWN_COLOR = assumptionColor;

/**
 * @brief 主張・目標要素の表示色。
 */
export const AI_GOAL_COLOR = provedColor;

/**
 * @brief 入力進行中の強調表示色。
 */
export const AI_ACTIVE_GREEN = "#16a34a";

/**
 * @brief AIキャンバスの通常クリック解決モードを表す。
 */
export type AiToolHitMode =
    | "none"
    | "point16"
    | "point18"
    | "line18"
    | "curve14"
    | "curve18"
    | "polygon"
    | "any_measure"
    | "circle_radius"
    | "arc_radius"
    | "line_or_point"
    | "pseudo_eq";

/**
 * @brief AIツールバー上の各ツールの入力スロット・進行検査・クリック解決メタデータを表す。
 */
export interface AiToolSpec {
    /**
     * @brief 既定の必要入力スロット数。
     */
    readonly slots: number;
    /**
     * @brief 順次に埋まるビルダーの単一図形フィールド名一覧。
     */
    readonly fields?: readonly string[];
    /**
     * @brief いずれか1つが埋まるビルダーの代替図形フィールド名一覧。
     */
    readonly anyFields?: readonly string[];
    /**
     * @brief 可変長配列として図形を保持するビルダーのフィールド名。
     */
    readonly arrayField?: string;
    /**
     * @brief 値が埋まった際に必要スロット数を1拡張するフィールド名。
     */
    readonly expandSlotField?: string;
    /**
     * @brief 通常モードクリック時のヒット解決モード。
     */
    readonly hit: AiToolHitMode;
    /**
     * @brief ツール選択後に理由選択メニューが必要な場合の列挙値一覧。
     */
    readonly menuEnumValues?: readonly number[];
}

/**
 * @brief 疑似数式メニューの理由列挙値一覧。
 */
const PSEUDO_EQ_ENUM_VALUES: readonly number[] = [
    PseudoEquationKind.angle_sum_pi,
    PseudoEquationKind.angle_sum_right,
    PseudoEquationKind.angle_sum_2pi,
    PseudoEquationKind.angle_sum_equal,
    PseudoEquationKind.length_sum_equal,
    PseudoEquationKind.area_sum_equal,
    PseudoEquationKind.area_half_equal,
    PseudoEquationKind.length_ratio,
];

/**
 * @brief 疑似数式の種別から対象図形のヒット種別への対応表。
 */
export const PSEUDO_EQ_HIT_KIND: Readonly<Record<number, "angle" | "length" | "polygon">> = {
    [PseudoEquationKind.angle_sum_pi]: "angle",
    [PseudoEquationKind.angle_sum_right]: "angle",
    [PseudoEquationKind.angle_sum_2pi]: "angle",
    [PseudoEquationKind.angle_sum_equal]: "angle",
    [PseudoEquationKind.length_sum_equal]: "length",
    [PseudoEquationKind.length_ratio]: "length",
    [PseudoEquationKind.area_sum_equal]: "polygon",
    [PseudoEquationKind.area_half_equal]: "polygon",
};

/**
 * @brief 全AIツールの入力スロット・ヒット解決・メニュー定義を一元管理するメタデータ表。
 */
export const AI_TOOL_SPECS: Readonly<Record<string, AiToolSpec>> = {
    SelectionTool: { slots: 0, hit: "none" },
    PointBuilder: { slots: 1, hit: "curve14" },
    IntersectionBuilder: { slots: 2, fields: ["shape1"], hit: "curve18" },
    LineSegmentBuilder: { slots: 2, fields: ["pointA"], hit: "point16" },
    PolygonBuilder: { slots: 4, arrayField: "points", hit: "point16" },
    PerpendicularLineBuilder: { slots: 2, fields: ["line"], hit: "line_or_point" },
    ParallelLineBuilder: { slots: 2, fields: ["line"], hit: "line_or_point" },
    CircleByPointBuilder: { slots: 2, fields: ["center"], hit: "point16" },
    CircleByRadiusBuilder: { slots: 2, fields: ["center"], hit: "circle_radius" },
    ArcByPointBuilder: { slots: 3, fields: ["center", "pointA"], hit: "point16" },
    ArcByRadiusBuilder: { slots: 2, hit: "arc_radius" },
    AngleBuilder: { slots: 2, fields: ["line1"], hit: "line18" },
    LengthSymbolBuilder: { slots: 2, fields: ["pointA"], hit: "point18" },
    EqualityConstraintBuilder: { slots: 2, anyFields: ["lengthSymbolA", "angleA"], hit: "any_measure" },
    ParallelConstraintBuilder: { slots: 2, fields: ["line"], hit: "line18" },
    PerpendicularConstraintBuilder: { slots: 2, fields: ["line"], hit: "line18" },
    PseudoEquationBuilder: { slots: 3, arrayField: "shapes", hit: "pseudo_eq", menuEnumValues: PSEUDO_EQ_ENUM_VALUES },
    AlgebraBuilder: { slots: 2, fields: ["pseudoEqA", "polyA"], expandSlotField: "polyA", hit: "polygon" },
    CaseSplitBuilder: { slots: 1, hit: "curve18" },
    TheoremApply: { slots: 0, hit: "none" },
};

/**
 * @brief AIワークスペースの上部ツールバーに固定配置するツール一覧。
 */
export const AI_TOOLBAR_TOOL_NAMES: readonly string[] = Object.keys(AI_TOOL_SPECS);
