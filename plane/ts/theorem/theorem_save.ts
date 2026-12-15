/** 証明完了時の自動表示、定理名の入力、JSONファイルへの保存。 */
import type { Env } from "../env";
import { setButtonIcon } from "@layout";
import type { TheoremStartData } from "./theorem_start";
import { TheoremClaimChecker } from "./theorem_checker";
import { captureTheoremProof, createTheoremDocument, isTheoremNameInputAllowed, saveTheoremFile, validateTheoremName } from "./theorem_document";
import type { TheoremClaimCheckResult, TheoremProofResult, TheoremProofSnapshot, TheoremTextFileWriter } from "./theorem_document";

export { TheoremClaimChecker } from "./theorem_checker";
export { captureTheoremProof, createTheoremDocument, getTheoremFileName, isTheoremNameInputAllowed, saveTheoremFile, validateTheoremName } from "./theorem_document";
export type { TheoremClaimCheckResult, TheoremClaimStatus, TheoremDocumentJSON, TheoremNameValidation, TheoremOperationJSON, TheoremProofResult, TheoremProofSnapshot, TheoremTextFileWriter } from "./theorem_document";

/** 名前・OK・Cancelを持つ保存画面。入力イベントと保存失敗は同じ画面で扱う。 */
export class TheoremSaveDialog {
    /**
     * 操作画面を表示するダイアログ要素。
     */
    private readonly dialog = document.createElement("dialog");
    /**
     * 保存に用いる名前の入力欄。
     */
    private readonly nameInput = document.createElement("input");
    /**
     * 保存先・入力状態・保存の失敗を説明する表示要素。
     */
    private readonly message = document.createElement("p");
    /**
     * 入力を確定するボタン。
     */
    private readonly okButton = document.createElement("button");
    /**
     * 入力を取り消すボタン。
     */
    private readonly cancelButton = document.createElement("button");
    /**
     * この対象に登録したイベントをまとめて解除する制御器。
     */
    private readonly events = new AbortController();

    /**
     * TheoremSaveDialogの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** 画面とモデルの操作をまとめる制御器。 */ readonly controller: TheoremSaveController) {
        const env = controller.env;
        const title = document.createElement("h2");
        title.id = env.domId("theorem-save-title");
        title.textContent = "定理の保存";
        this.dialog.id = env.domId("theorem-save");
        this.dialog.setAttribute("aria-labelledby", title.id);
        Object.assign(this.dialog.style, { width: "440px", maxWidth: "calc(100vw - 64px)", maxHeight: "calc(100vh - 64px)", overflow: "auto", padding: "20px" });
        const nameLabel = document.createElement("label");
        nameLabel.textContent = "名前";
        this.nameInput.type = "text";
        this.nameInput.autocomplete = "off";
        this.nameInput.id = env.domId("theorem-save-name");
        nameLabel.htmlFor = this.nameInput.id;
        for (const element of [nameLabel, this.nameInput]) {
            element.style.display = "block";
            element.style.width = "100%";
            element.style.boxSizing = "border-box";
            element.style.marginBottom = "8px";
        }
        const destination = document.createElement("p");
        destination.textContent = `保存先: ${controller.folderPath}/定理名.json`;
        this.message.setAttribute("role", "status");
        this.okButton.type = this.cancelButton.type = "button";
        setButtonIcon(this.okButton, 30, "OK：証明済みの定理を入力した名前で保存する");
        setButtonIcon(this.cancelButton, 31, "Cancel：定理の保存を取り消す");
        const signal = this.events.signal;
        this.nameInput.addEventListener("beforeinput", event => this.onNameBeforeInput(event), { signal });
        this.nameInput.addEventListener("input", event => { if (!(event as InputEvent).isComposing) this.onNameInput(); }, { signal });
        this.nameInput.addEventListener("compositionend", () => this.onNameInput(), { signal });
        this.nameInput.addEventListener("paste", event => {
            const text = event.clipboardData?.getData("text/plain");
            if (text !== undefined && !isTheoremNameInputAllowed(text)) {
                event.preventDefault();
                controller.setName(text);
            }
        }, { signal });
        this.okButton.addEventListener("click", () => { void controller.save().catch(() => {}); }, { signal });
        this.cancelButton.addEventListener("click", () => controller.cancel(), { signal });
        this.dialog.addEventListener("cancel", event => { event.preventDefault(); controller.cancel(); }, { signal });
        this.dialog.addEventListener("focusin", () => env.activate(), { signal });
        const actions = document.createElement("div");
        actions.className = "icon-toolbar";
        actions.append(this.okButton, this.cancelButton);
        this.dialog.append(title, nameLabel, this.nameInput, destination, this.message, actions);
        document.body.append(this.dialog);
    }

    /**
     * 操作画面が開いているかを返す。
     */
    get isOpen(): boolean { return this.dialog.open; }

    /**
     * 制御状態を反映してモーダル表示し、名前欄へフォーカスする。
     */
    open(): void {
        this.update();
        this.controller.env.activate();
        if (!this.dialog.open) this.dialog.showModal();
        this.nameInput.focus();
    }

    /**
     * 名前・保存中の無効状態・入力検証結果を画面へ反映する。
     */
    update(): void {
        const controller = this.controller;
        if (this.nameInput.value !== controller.name) this.nameInput.value = controller.name;
        this.nameInput.disabled = this.cancelButton.disabled = controller.isSaving;
        this.okButton.disabled = !controller.canSave();
        this.message.textContent = controller.isSaving ? "保存中…" : controller.errorMessage ?? "";
        this.nameInput.setAttribute("aria-invalid", String(!validateTheoremName(controller.name).valid && controller.name !== ""));
    }

    /**
     * IME変換中でない禁止文字の入力を止め、入力理由を制御器へ渡す。
     */
    private onNameBeforeInput(event: InputEvent): void {
        const text = event.data ?? event.dataTransfer?.getData("text/plain");
        if (!event.isComposing && text && !isTheoremNameInputAllowed(text)) {
            event.preventDefault();
            this.controller.setName(text);
        }
    }

    /** 貼り付け・ドロップ・IME確定でも、禁止文字を含む値は以前の値へ戻す。 */
    private onNameInput(): void { this.controller.setName(this.nameInput.value); }
    /**
     * 保存画面が開いていれば閉じる。
     */
    close(): void { if (this.dialog.open) this.dialog.close(); }
    /**
     * 保存画面を閉じ、イベントとDOMを取り除く。
     */
    dispose(): void { this.close(); this.events.abort(); this.dialog.remove(); }
}

/** 同じ定理では一度だけ自動表示し、失敗した保存は画面内で再試行できるようにする。 */
export class TheoremSaveController {
    /**
     * 操作画面を表示するダイアログ要素。
     */
    readonly dialog: TheoremSaveDialog;
    /**
     * 確定した開始条件の主張を事実と照合する判定器。
     */
    private checker?: TheoremClaimChecker;
    /**
     * 後続の編集から独立した保存用のコピー。
     */
    private snapshot?: TheoremProofSnapshot;
    /**
     * 保存画面をすでに案内した開始条件。
     */
    private promptedStart?: TheoremStartData;
    /**
     * 保存名の入力値。
     */
    private nameValue = "";
    /**
     * ファイルへの保存中かどうか。
     */
    private saving = false;
    /**
     * 入力または処理を受け付けられない理由の文字列。
     */
    private error?: string;
    /**
     * 終了処理が済んでいるかどうか。
     */
    private disposed = false;

    /**
     * TheoremSaveControllerの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** この対象が所属する作図環境。 */ readonly env: Env, /** 一覧取得・読込・保存の対象フォルダー。 */ readonly folderPath: string, /** 定理のJSON文字列を書き込む非同期処理。 */ private readonly writeTextFile: TheoremTextFileWriter) {
        this.dialog = new TheoremSaveDialog(this);
    }

    /**
     * 対象を識別・表示する名前。
     */
    get name(): string { return this.nameValue; }
    /**
     * ファイル保存の実行中かを返す。
     */
    get isSaving(): boolean { return this.saving; }
    /**
     * 操作画面が開いているかを返す。
     */
    get isOpen(): boolean { return this.dialog.isOpen; }
    /**
     * 保存エラーを優先し、なければ名前検証のメッセージを返す。
     */
    get errorMessage(): string | undefined {
        const validation = validateTheoremName(this.name);
        return this.error ?? (this.name && !validation.valid ? validation.message : undefined);
    }

    /** 「定理開始」の確定時に、以前の証明と表示状態を解放する。 */
    begin(start: TheoremStartData): void {
        this.reset();
        this.checker = new TheoremClaimChecker(this.env, start);
    }

    /** 作図の読込・消去では、以前の証明を別の作図へ持ち越さない。 */
    reset(): void {
        this.dialog.close();
        this.checker = undefined;
        this.snapshot = undefined;
        this.promptedStart = undefined;
        this.nameValue = "";
        this.error = undefined;
    }

    /** 関係と操作履歴の登録が完了した直後に呼ぶ。再生・復元からの通知は受け付けない。 */
    onProofCompleted(proof: TheoremProofResult): TheoremClaimCheckResult | undefined {
        const start = this.env.theoremStart?.startData;
        if (this.disposed || this.env.disposed || !start || this.env.playback.View__isPlayBack || this.env.theoremStart?.isEditing) return;
        try {
            if (this.checker?.start !== start) this.begin(start);
            const checker = this.checker!;
            checker.addProof(proof);
            const result = checker.check();
            if (result.status === "proved" && this.promptedStart !== start) {
                this.snapshot = captureTheoremProof(this.env, start);
                this.promptedStart = start;
                this.dialog.open();
            }
            return result;
        }
        catch (error) {
            // 保存側の失敗で、作図側の導出結果や操作履歴を取り消さない。
            this.error = error instanceof Error ? error.message : String(error);
            this.promptedStart = start;
            this.dialog.open();
            return undefined;
        }
    }

    /**
     * 名前を更新し、名前を表示する文字ブロックへ反映する。
     */
    setName(name: string): boolean {
        if (this.saving || this.disposed) return false;
        const allowed = isTheoremNameInputAllowed(name);
        if (allowed) { this.nameValue = name; this.error = undefined; }
        else {
            const validation = validateTheoremName(name);
            this.error = validation.valid ? undefined : validation.message;
        }
        this.dialog.update();
        return allowed;
    }

    /**
     * 有効な名前と保存用コピーがあり、保存を開始できるかを返す。
     */
    canSave(): boolean { return !this.disposed && !this.saving && !!this.snapshot && validateTheoremName(this.name).valid; }

    /** 固定した証明データに名前を加え、「定理名.json」に保存する。 */
    async save(): Promise<string> {
        if (!this.canSave()) throw new Error("保存候補と定理名を確認してください。");
        const snapshot = this.snapshot!;
        const document = createTheoremDocument(snapshot, this.name);
        this.saving = true;
        this.error = undefined;
        this.dialog.update();
        try {
            const filePath = await saveTheoremFile(this.folderPath, document, this.writeTextFile);
            if (!this.disposed && this.snapshot === snapshot) {
                this.dialog.close();
                this.snapshot = undefined;
            }
            return filePath;
        }
        catch (error) {
            if (!this.disposed && this.snapshot === snapshot) this.error = error instanceof Error ? error.message : String(error);
            throw error;
        }
        finally {
            this.saving = false;
            if (!this.disposed) this.dialog.update();
        }
    }

    /**
     * 保存中でなければ画面を閉じ、保存用コピーとエラーを解除する。
     */
    cancel(): void {
        if (this.saving) return;
        this.dialog.close();
        this.snapshot = undefined;
        this.error = undefined;
    }

    /**
     * 保存状態を初期化し、ダイアログを取り除いて終了する。
     */
    dispose(): void {
        if (this.disposed) return;
        this.reset();
        this.dialog.dispose();
        this.disposed = true;
    }
}
