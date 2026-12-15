/** 証明完了時の自動表示、定理名・説明の入力、JSONファイルへの保存。 */
import type { Env } from "../env";
import type { TheoremStartData } from "./theorem_start";
import { TheoremClaimChecker } from "./theorem_checker";
import { captureTheoremProof, createTheoremDocument, isTheoremNameInputAllowed, saveTheoremFile, validateTheoremName } from "./theorem_document";
import type { TheoremClaimCheckResult, TheoremProofResult, TheoremProofSnapshot, TheoremTextFileWriter } from "./theorem_document";

export { TheoremClaimChecker } from "./theorem_checker";
export { captureTheoremProof, createTheoremDocument, getTheoremFileName, isTheoremNameInputAllowed, saveTheoremFile, validateTheoremName } from "./theorem_document";
export type { TheoremClaimCheckResult, TheoremClaimStatus, TheoremDocumentJSON, TheoremNameValidation, TheoremOperationJSON, TheoremProofResult, TheoremProofSnapshot, TheoremTextFileWriter } from "./theorem_document";

/** 名前・説明・OK・Cancelを持つ保存画面。入力イベントと保存失敗は同じ画面で扱う。 */
export class TheoremSaveDialog {
    private readonly dialog = document.createElement("dialog");
    private readonly nameInput = document.createElement("input");
    private readonly descriptionInput = document.createElement("textarea");
    private readonly message = document.createElement("p");
    private readonly okButton = document.createElement("button");
    private readonly cancelButton = document.createElement("button");
    private readonly events = new AbortController();

    constructor(readonly controller: TheoremSaveController) {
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
        const descriptionLabel = document.createElement("label");
        descriptionLabel.textContent = "説明";
        this.descriptionInput.rows = 5;
        this.descriptionInput.id = env.domId("theorem-save-description");
        descriptionLabel.htmlFor = this.descriptionInput.id;
        for (const element of [nameLabel, this.nameInput, descriptionLabel, this.descriptionInput]) {
            element.style.display = "block";
            element.style.width = "100%";
            element.style.boxSizing = "border-box";
            element.style.marginBottom = "8px";
        }
        const destination = document.createElement("p");
        destination.textContent = `保存先: ${controller.folderPath}/定理名.json`;
        this.message.setAttribute("role", "status");
        this.okButton.type = this.cancelButton.type = "button";
        this.okButton.textContent = "OK";
        this.cancelButton.textContent = "Cancel";
        this.cancelButton.style.marginLeft = "8px";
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
        this.descriptionInput.addEventListener("input", () => controller.setDescription(this.descriptionInput.value), { signal });
        this.okButton.addEventListener("click", () => { void controller.save().catch(() => {}); }, { signal });
        this.cancelButton.addEventListener("click", () => controller.cancel(), { signal });
        this.dialog.addEventListener("cancel", event => { event.preventDefault(); controller.cancel(); }, { signal });
        this.dialog.addEventListener("focusin", () => env.activate(), { signal });
        this.dialog.append(title, nameLabel, this.nameInput, descriptionLabel, this.descriptionInput, destination, this.message, this.okButton, this.cancelButton);
        document.body.append(this.dialog);
    }

    get isOpen(): boolean { return this.dialog.open; }

    open(): void {
        this.update();
        this.controller.env.activate();
        if (!this.dialog.open) this.dialog.showModal();
        this.nameInput.focus();
    }

    update(): void {
        const controller = this.controller;
        if (this.nameInput.value !== controller.name) this.nameInput.value = controller.name;
        if (this.descriptionInput.value !== controller.description) this.descriptionInput.value = controller.description;
        this.nameInput.disabled = this.descriptionInput.disabled = this.cancelButton.disabled = controller.isSaving;
        this.okButton.disabled = !controller.canSave();
        this.message.textContent = controller.isSaving ? "保存中…" : controller.errorMessage ?? "";
        this.nameInput.setAttribute("aria-invalid", String(!validateTheoremName(controller.name).valid && controller.name !== ""));
    }

    private onNameBeforeInput(event: InputEvent): void {
        const text = event.data ?? event.dataTransfer?.getData("text/plain");
        if (!event.isComposing && text && !isTheoremNameInputAllowed(text)) {
            event.preventDefault();
            this.controller.setName(text);
        }
    }

    /** 貼り付け・ドロップ・IME確定でも、禁止文字を含む値は以前の値へ戻す。 */
    private onNameInput(): void { this.controller.setName(this.nameInput.value); }
    close(): void { if (this.dialog.open) this.dialog.close(); }
    dispose(): void { this.close(); this.events.abort(); this.dialog.remove(); }
}

/** 同じ定理では一度だけ自動表示し、失敗した保存は画面内で再試行できるようにする。 */
export class TheoremSaveController {
    readonly dialog: TheoremSaveDialog;
    private checker?: TheoremClaimChecker;
    private snapshot?: TheoremProofSnapshot;
    private promptedStart?: TheoremStartData;
    private metadata = { name: "", description: "" };
    private saving = false;
    private error?: string;
    private disposed = false;

    constructor(readonly env: Env, readonly folderPath: string, private readonly writeTextFile: TheoremTextFileWriter) {
        this.dialog = new TheoremSaveDialog(this);
    }

    get name(): string { return this.metadata.name; }
    get description(): string { return this.metadata.description; }
    get isSaving(): boolean { return this.saving; }
    get isOpen(): boolean { return this.dialog.isOpen; }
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
        this.metadata = { name: "", description: "" };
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

    setName(name: string): boolean {
        if (this.saving || this.disposed) return false;
        const allowed = isTheoremNameInputAllowed(name);
        if (allowed) { this.metadata.name = name; this.error = undefined; }
        else {
            const validation = validateTheoremName(name);
            this.error = validation.valid ? undefined : validation.message;
        }
        this.dialog.update();
        return allowed;
    }

    setDescription(description: string): void {
        if (this.saving || this.disposed) return;
        this.metadata.description = description;
        this.dialog.update();
    }

    canSave(): boolean { return !this.disposed && !this.saving && !!this.snapshot && validateTheoremName(this.name).valid; }

    /** 固定した証明データに名前・説明を加え、「定理名.json」に保存する。 */
    async save(): Promise<string> {
        if (!this.canSave()) throw new Error("保存候補と定理名を確認してください。");
        const snapshot = this.snapshot!;
        const document = createTheoremDocument(snapshot, this.name, this.description);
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

    cancel(): void {
        if (this.saving) return;
        this.dialog.close();
        this.snapshot = undefined;
        this.error = undefined;
    }

    dispose(): void {
        if (this.disposed) return;
        this.reset();
        this.dialog.dispose();
        this.disposed = true;
    }
}
