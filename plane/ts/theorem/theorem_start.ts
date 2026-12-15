/** 「定理開始」の入力と、OK時点の作図・主張のメモリ内保存。 */
import type { Vec2 } from "@i18n";
import { PlayMode } from "@i18n";
import type { Button } from "@layout";
import { $button, bgColor, fgColor, setButtonIcon } from "@layout";
import { RefVar } from "@parser";
import { Angle, LengthSymbol } from "../dimension_symbol";
import type { Env } from "../env";
import { ShapeMode } from "../enums";
import type { MathEntity } from "../json";
import type { Shape } from "../shape";
import type { ShapeDocumentJSON } from "../shape_json";
import { getShapeDocument } from "../shape_storage";
import { Builder } from "../tool";
import type { View } from "../view";
import { parseTheoremClaimFormula } from "./theorem_formula";

export { parseTheoremClaimFormula } from "./theorem_formula";

/** ダイアログの入力種別。保存する主張には含めない。 */
export type TheoremClaimInputKind = "equal_length" | "equal_angle" | "equation";

/**
 * 証明目標の論理式。[id]は図形名ではなくAngle・LengthSymbolのidを変数名とする参照。
 * 複数の主張は"([12] = [34]) && ([56] = [78])"のように論理積で結合する。
 * 成立済みの関係や仮定としては登録しない。
 */
export interface TheoremClaim {
    /**
     * 数式をパーサーへ渡す文字列表現。
     */
    readonly formula: string;
}

/** 後続の作図や入力の変更から独立した、OK時点のスナップショット。 */
export class TheoremStartData {
    /**
     * OK時点の開始図形と表示範囲の独立したコピー。
     */
    readonly drawing: ShapeDocumentJSON;
    /**
     * 証明目標となる主張。
     */
    readonly claim: TheoremClaim;

    /**
     * TheoremStartDataの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(drawing: ShapeDocumentJSON, claim: TheoremClaim) {
        this.drawing = structuredClone(drawing);
        this.claim = { formula: claim.formula };
    }
}

/** 作図のクリックを妨げずに、入力・追加済み主張・確定操作を表示する。 */
export class TheoremStartDialog {
    /**
     * 操作画面を表示するダイアログ要素。
     */
    private readonly dialog = document.createElement("dialog");
    /**
     * 証明目標の数式を入力する複数行の欄。
     */
    private readonly equation = document.createElement("textarea");
    /**
     * 操作の進行や状態を知らせる表示要素。
     */
    private readonly status = document.createElement("p");
    /**
     * 追加済みの主張を表示するリスト。
     */
    private readonly claims = document.createElement("ol");
    /**
     * 入力・処理の失敗を知らせる表示要素。
     */
    private readonly error = document.createElement("p");
    /**
     * 入力中の主張を一覧へ追加するボタン。
     */
    private readonly addButton: HTMLButtonElement;
    /**
     * 入力を確定するボタン。
     */
    private readonly okButton: HTMLButtonElement;
    /**
     * 主張の入力種別を選ぶボタンの対応表。
     */
    private readonly kindButtons = new Map<TheoremClaimInputKind, HTMLButtonElement>();
    /**
     * この対象に登録したイベントをまとめて解除する制御器。
     */
    private readonly events = new AbortController();

    /**
     * TheoremStartDialogの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** 画面とモデルの操作をまとめる制御器。 */ readonly controller: TheoremStartController) {
        const env = controller.env;
        const title = document.createElement("h2");
        title.id = env.domId("theorem-start-title");
        title.textContent = "定理開始";
        this.dialog.id = env.domId("theorem-start");
        this.dialog.setAttribute("aria-labelledby", title.id);
        Object.assign(this.dialog.style, {
            position: "fixed", top: "64px", right: "16px", left: "auto", margin: "0",
            width: "340px", maxWidth: "calc(100vw - 48px)", maxHeight: "calc(100vh - 96px)",
            overflow: "auto", zIndex: "1000", color: fgColor, background: bgColor,
            border: "1px solid", padding: "16px",
        });
        const choices = document.createElement("div");
        choices.className = "icon-toolbar";
        for (const [kind, text, icon, description] of [
            ["equal_length", "等長", 24, "二つの寸法記号を選び、長さが等しいことを証明目標にする"],
            ["equal_angle", "等角", 25, "二つの角を選び、角度が等しいことを証明目標にする"],
            ["equation", "数式", 26, "証明目標を論理式で入力する"],
        ] as const) {
            const button = this.button(text, () => {
                controller.selectClaimKind(kind);
                if (kind === "equation") this.equation.focus();
            }, icon, description);
            this.kindButtons.set(kind, button);
            choices.append(button);
        }
        this.equation.rows = 3;
        this.equation.style.width = "100%";
        this.equation.style.boxSizing = "border-box";
        this.equation.setAttribute("aria-label", "主張の論理式");
        this.equation.placeholder = "例: ([12] = [34]) && ([56] = [78])";
        this.equation.addEventListener("input", () => controller.setEquation(this.equation.value), { signal: this.events.signal });
        this.error.setAttribute("role", "alert");
        this.error.style.color = "#ffb0b0";
        this.addButton = this.button("主張を追加", () => controller.addClaim(), 27, "入力中の主張を証明目標の一覧に追加する");
        this.okButton = this.button("OK", () => { controller.confirm(); }, 28, "現在の作図と証明目標を定理の開始状態として確定する");
        const cancel = this.button("キャンセル", () => controller.cancel(), 29, "定理開始の入力を取り消す");
        const actions = document.createElement("div");
        actions.className = "icon-toolbar";
        actions.append(this.addButton, this.okButton, cancel);
        this.dialog.append(title, choices, this.status, this.equation, this.claims, this.error, actions);
        this.dialog.addEventListener("pointerdown", () => env.activate(), { signal: this.events.signal });
        this.dialog.addEventListener("focusin", () => env.activate(), { signal: this.events.signal });
        this.dialog.addEventListener("cancel", event => {
            event.preventDefault();
            controller.cancel();
        }, { signal: this.events.signal });
        // env.modalHostは通常非表示なので、モデルレス画面はbody直下に置く。
        document.body.append(this.dialog);
    }

    /**
     * 画像と操作説明を持つボタンを生成し、操作失敗を入力画面へ表示する。
     */
    private button(text: string, action: () => void, icon: number, description: string): HTMLButtonElement {
        const button = document.createElement("button");
        button.type = "button";
        setButtonIcon(button, icon, `${text}：${description}`);
        button.addEventListener("click", () => {
            try { action(); }
            catch (error) { this.error.textContent = error instanceof Error ? error.message : String(error); }
        }, { signal: this.events.signal });
        return button;
    }

    /**
     * 入力状態を反映し、作図をクリックできるモデルレス画面を表示する。
     */
    open(): void {
        this.update();
        if (!this.dialog.open) this.dialog.show();
    }

    /**
     * 入力種別・選択対象・追加した主張・確定可否を画面へ反映する。
     */
    update(): void {
        const controller = this.controller;
        for (const [kind, button] of this.kindButtons) {
            button.setAttribute("aria-pressed", String(controller.inputKind === kind));
        }
        this.equation.hidden = controller.inputKind !== "equation";
        if (this.equation.value !== controller.inputEquation) this.equation.value = controller.inputEquation;
        this.status.textContent = controller.inputKind === "equation"
            ? "[id]で角・寸法記号を参照できます。複数の主張は&&で結合します。"
            : controller.inputKind ? `作図上の${controller.inputKind === "equal_angle" ? "角" : "寸法記号"}を２つクリックしてください。${controller.draftFormula}`
            : "等長・等角・数式から、主張の入力方法を選んでください。";
        this.claims.replaceChildren(...controller.addedFormulas.map(formula => {
            const item = document.createElement("li");
            item.textContent = formula;
            return item;
        }));
        this.error.textContent = controller.inputError;
        this.addButton.disabled = !controller.canAddClaim();
        this.okButton.disabled = !controller.canConfirm();
    }

    /**
     * 入力画面が開いていれば閉じる。
     */
    close(): void {
        if (this.dialog.open) this.dialog.close();
    }

    /**
     * 入力画面を閉じ、イベントとDOMを取り除く。
     */
    dispose(): void {
        this.close();
        this.events.abort();
        this.dialog.remove();
    }
}

/** 主張の対象だけを選ぶ。図形の生成や操作履歴への記録は行わない。 */
export class TheoremStartBuilder extends Builder {
    /**
     * TheoremStartBuilderの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** 画面とモデルの操作をまとめる制御器。 */ readonly controller: TheoremStartController) { super(controller.env); }

    /**
     * クリックした角または寸法記号を、現在の主張の入力へ渡す。
     */
    override async click(view: View, _position: Vec2, shape: Shape | undefined): Promise<void> {
        if (view.env !== this.env) return;
        if (shape instanceof Angle) this.controller.selectAngle(shape);
        else if (shape instanceof LengthSymbol) this.controller.selectLengthSymbol(shape);
    }
}

/** 一つのEnvに属する入力状態と、最後に確定した開始データを管理する。 */
export class TheoremStartController {
    /**
     * 操作画面を表示するダイアログ要素。
     */
    readonly dialog: TheoremStartDialog;
    /**
     * 定理入力の間だけ作図へ取り付ける選択ツール。
     */
    readonly builder: TheoremStartBuilder;
    /**
     * 現在選択中の主張の入力種別。
     */
    private claimKind?: TheoremClaimInputKind;
    /**
     * 等角の主張のために選んだ角。
     */
    private selectedAngles: Angle[] = [];
    /**
     * 等長の主張のために選んだ寸法記号。
     */
    private selectedLengthSymbols: LengthSymbol[] = [];
    /**
     * 入力中の主張の数式文字列。
     */
    private equationText = "";
    /**
     * 入力した数式が現在の作図に対して有効かどうか。
     */
    private equationValid = false;
    /**
     * 入力した数式を受け付けられない理由。
     */
    private equationError = "";
    /**
     * 開始条件へ追加済みの主張の数式列。
     */
    private claimFormulas: string[] = [];
    /**
     * 定理入力を始める前に選択されていたツール。
     */
    private previousTool?: Builder;
    /**
     * 最後に確定した開始図形と主張の独立したコピー。
     */
    private savedStart?: TheoremStartData;
    /**
     * 定理の開始条件を入力中かどうか。
     */
    private editing = false;
    /**
     * 終了処理が済んでいるかどうか。
     */
    private disposed = false;
    /**
     * 選択操作を始める前の図形の強調モード。
     */
    private readonly modes = new Map<MathEntity, ShapeMode>();
    /**
     * 定理入力中に操作を止める画面領域と元のinert設定。
     */
    private disabledPanels: {
        /**
         * 操作状態の変更・復元の対象となるHTML要素。
         */
        element: HTMLElement;
        /**
         * 元の操作受付停止状態。
         */
        inert: boolean }[] = [];

    /**
     * TheoremStartControllerの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** この対象が所属する作図環境。 */ readonly env: Env) {
        this.builder = new TheoremStartBuilder(this);
        this.dialog = new TheoremStartDialog(this);
    }

    /**
     * 最後に確定した開始図形と主張のコピーを返す。
     */
    get startData(): TheoremStartData | undefined { return this.savedStart; }
    /**
     * 定理の開始条件を入力中かを返す。
     */
    get isEditing(): boolean { return this.editing; }
    /**
     * 現在選んでいる主張の入力種別を返す。
     */
    get inputKind(): TheoremClaimInputKind | undefined { return this.claimKind; }
    /**
     * 入力欄に保持している数式文字列を返す。
     */
    get inputEquation(): string { return this.equationText; }
    /**
     * 数式入力の検証で発生したエラーを返す。
     */
    get inputError(): string { return this.equationError; }
    /**
     * 開始条件に追加済みの主張の数式列を返す。
     */
    get addedFormulas(): readonly string[] { return this.claimFormulas; }

    /** 入力途中の対象も[id]表記で示す。２つそろうまでは保存しない。 */
    get draftFormula(): string {
        if (this.claimKind === "equation") return this.equationText.trim();
        const targets = this.claimKind === "equal_angle" ? this.selectedAngles : this.selectedLengthSymbols;
        return targets.map(target => `[${target.id}]`).join(" = ");
    }

    /** 作図モデルを変えず、一時的に主張選択ツールへ切り替える。 */
    start(): void {
        if (this.editing) return;
        if (this.disposed || this.env.disposed || this.env.readOnly || !this.env.view || this.env.playback.View__isPlayBack || this.env.playMode !== PlayMode.stop) {
            throw new Error("作図の準備ができてから定理を開始してください。");
        }
        this.env.theoremBrowser?.closePreview();
        this.claimKind = undefined;
        this.claimFormulas = [];
        this.clearInput();
        this.previousTool = this.env.tool.Builder__tool;
        for (const shape of this.env.view.allShapes()) this.modes.set(shape, shape.mode);
        this.env.tool.Builder__tool = this.builder;
        this.editing = true;
        const plane = this.env.plane;
        this.disabledPanels = [plane.menu_block, plane.tool_block, plane.property_block, plane.shapes_block, plane.text_block]
            .map(panel => ({ element: panel.div, inert: panel.div.inert }));
        for (const { element } of this.disabledPanels) element.inert = true;
        this.env.activate();
        this.dialog.open();
    }

    /** 種別の切替では入力途中だけをクリアし、追加済みの主張は残す。 */
    selectClaimKind(kind: TheoremClaimInputKind): void {
        if (!this.editing) return;
        this.clearInput();
        this.claimKind = kind;
        this.dialog.update();
    }

    /**
     * 等角の入力中であれば、角を選択対象へ追加する。
     */
    selectAngle(angle: Angle): void {
        if (!this.editing || this.claimKind !== "equal_angle") return;
        this.selectTarget(angle, this.selectedAngles);
    }

    /**
     * 等長の入力中であれば、寸法記号を選択対象へ追加する。
     */
    selectLengthSymbol(lengthSymbol: LengthSymbol): void {
        if (!this.editing || this.claimKind !== "equal_length") return;
        this.selectTarget(lengthSymbol, this.selectedLengthSymbols);
    }

    /**
     * 同じ作図の有効な対象を重複なしで二つまで選び、強調表示する。
     */
    private selectTarget<T extends Angle | LengthSymbol>(target: T, selected: T[]): void {
        if (target.env !== this.env || this.env.idMap.get(target.id) !== target || selected.includes(target) || selected.length === 2) return;
        selected.push(target);
        target.setMode(ShapeMode.target);
        this.env.view.dirty = true;
        this.dialog.update();
    }

    /** 数式の変更時に構文を確認し、ボタン状態の更新では再パースしない。 */
    setEquation(text: string): void {
        if (!this.editing || this.claimKind !== "equation") return;
        this.equationText = text;
        this.equationValid = false;
        this.equationError = "";
        if (text.trim()) {
            try {
                parseTheoremClaimFormula(this.env, text);
                this.equationValid = true;
            }
            catch (error) { this.equationError = error instanceof Error ? error.message : String(error); }
        }
        this.dialog.update();
    }

    /**
     * 数式の妥当性または二対象の選択から、主張を追加できるかを返す。
     */
    canAddClaim(): boolean {
        if (!this.editing) return false;
        if (this.claimKind === "equation") return this.equationValid;
        const targets = this.claimKind === "equal_angle" ? this.selectedAngles : this.selectedLengthSymbols;
        return targets.length === 2 && targets.every(target => this.env.idMap.get(target.id) === target);
    }

    /** 現在の主張を追加し、同じ種別の次の主張を入力できるようにする。 */
    addClaim(): void {
        if (!this.canAddClaim()) throw new Error("主張の対象を２つ選ぶか、論理式を入力してください。");
        this.claimFormulas.push(this.draftFormula);
        this.clearInput();
        this.dialog.update();
    }

    /**
     * 未追加入力の可否と追加済みの主張から、開始条件を確定できるかを返す。
     */
    canConfirm(): boolean {
        if (!this.editing) return false;
        const hasInput = this.selectedAngles.length > 0 || this.selectedLengthSymbols.length > 0 || this.equationText.trim() !== "";
        return hasInput ? this.canAddClaim() : this.claimFormulas.length > 0;
    }

    /** 主張を論理積で結合し、スナップショットの作成が成功してから確定データを置き換える。 */
    confirm(): TheoremStartData {
        if (!this.canConfirm()) throw new Error("主張の入力が完了していません。");
        const formulas = this.claimFormulas.slice();
        if (this.canAddClaim()) formulas.push(this.draftFormula);
        const formula = formulas.map(part => `(${part})`).join(" && ");
        const data = captureTheoremStart(this.env, { formula });
        this.savedStart = data;
        this.cancel();
        this.env.theoremSave?.begin(data);
        return data;
    }

    /** 作図ツールと表示を戻す。直前の確定データは変更しない。 */
    cancel(): void {
        if (!this.editing) return;
        this.editing = false;
        this.dialog.close();
        this.clearInput();
        for (const [shape, mode] of this.modes) {
            if (this.env.idMap.get(shape.id) === shape) shape.setMode(mode);
        }
        this.modes.clear();
        if (this.env.tool.Builder__tool === this.builder) this.env.tool.Builder__tool = this.previousTool;
        this.previousTool = undefined;
        for (const { element, inert } of this.disabledPanels) element.inert = inert;
        this.disabledPanels = [];
        this.claimFormulas = [];
        this.claimKind = undefined;
        this.env.view.dirty = true;
    }

    /**
     * 選択した図形のモードを戻し、未追加の入力と検証状態を空にする。
     */
    private clearInput(): void {
        for (const shape of [...this.selectedAngles, ...this.selectedLengthSymbols]) {
            shape.setMode(this.modes.get(shape) ?? ShapeMode.none);
        }
        this.selectedAngles = [];
        this.selectedLengthSymbols = [];
        this.equationText = "";
        this.equationValid = false;
        this.equationError = "";
        if (this.env.view) this.env.view.dirty = true;
    }

    /** 作図の読込・消去では開始データも無効にし、同じIDの別図形へ持ち越さない。 */
    reset(): void {
        this.cancel();
        this.savedStart = undefined;
    }

    /**
     * 開始条件の状態を初期化し、入力画面を取り除いて終了する。
     */
    dispose(): void {
        if (this.disposed) return;
        this.reset();
        this.dialog.dispose();
        this.disposed = true;
    }
}

/** 所属画面へ配置する「定理開始」ボタン。起動時のエラーを利用者へ伝える。 */
export function createTheoremStartButton(controller: TheoremStartController): Button {
    return $button({
        text: "定理開始",
        icon: 5,
        title: "現在の作図から、証明する主張の入力を始める",
        click: async () => {
            try { controller.start(); }
            catch (error) { alert(error instanceof Error ? error.message : String(error)); }
        },
    });
}

/** 主張と保存対象の図形を確認し、作図・拘束・表示範囲の独立したコピーを作る。 */
export function captureTheoremStart(env: Env, claim: TheoremClaim): TheoremStartData {
    const drawing = getShapeDocument(env);
    const term = parseTheoremClaimFormula(env, claim.formula);
    const ids = new Set(drawing.entities.map(entity => entity.id));
    for (const item of term.allTerms()) {
        if (item instanceof RefVar && /^\d+$/.test(item.name) && !ids.has(item.name)) {
            throw new Error(`[${item.name}]は保存する作図に含まれていません。`);
        }
    }
    return new TheoremStartData(drawing, claim);
}
