/** 名前付き作図の保存と一覧読込。図形JSONを利用し、操作履歴や定理の主張は保存しない。 */
import { getShapeDocument, loadShapesJSON, parseShapeDocument, validateTheoremName } from "@plane";
import type { Env, ShapeDocumentJSON } from "@plane";
import { listFiles, readTextFile, writeTextFile } from "./local-files";
import { isPlaying, runPlayback } from "./playback-control";
import { setButtonIcon } from "@layout";

/** 既存の図形JSONに保存名を追加する。Open JSONでも読み込める。 */
interface NamedDrawingDocument extends ShapeDocumentJSON {
    /**
     * 対象を識別・表示する名前。
     */
    readonly name: string;
}

/** 名前・図形・参照を作図の置換前に検証する。 */
function parseNamedDrawing(value: unknown): NamedDrawingDocument {
    const drawing = parseShapeDocument(value);
    const name = (value as Record<string, unknown>).name;
    if (typeof name !== "string") throw new Error("作図JSONに名前がありません。");
    const validation = validateTheoremName(name);
    if (!validation.valid) throw new Error(validation.message);
    return { ...drawing, name };
}

/** 保存失敗時は入力を残す。一覧からの読込は現在の作図を置き換える。 */
export class DrawingLibrary {
    /**
     * 一覧取得・読込・保存の対象フォルダー。
     */
    private readonly folderPath = "public/drawings";
    /**
     * 保存名を指定するダイアログ。
     */
    private readonly saveDialog = document.createElement("dialog");
    /**
     * 保存に用いる名前の入力欄。
     */
    private readonly nameInput = document.createElement("input");
    /**
     * 保存の進行と入力エラーの表示先。
     */
    private readonly saveStatus = document.createElement("p");
    /**
     * 保存を確定するボタン。
     */
    private readonly saveButton = document.createElement("button");
    /**
     * 保存を取り消すボタン。
     */
    private readonly cancelSave = document.createElement("button");
    /**
     * 保存済み文書の一覧画面。
     */
    private readonly listDialog = document.createElement("dialog");
    /**
     * 保存済み文書の行を並べる表示先。
     */
    private readonly list = document.createElement("div");
    /**
     * 一覧読込の進行・失敗・操作案内の表示先。
     */
    private readonly listStatus = document.createElement("p");
    /**
     * 一覧を閉じるボタン。
     */
    private readonly closeList = document.createElement("button");
    /**
     * 後続の編集から独立した保存用のコピー。
     */
    private snapshot?: ShapeDocumentJSON;
    /**
     * ファイルへの保存中かどうか。
     */
    private saving = false;
    /**
     * 一覧または文書の読込中かどうか。
     */
    private loading = false;

    /**
     * DrawingLibraryの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** この対象が所属する作図環境。 */ private readonly env: Env) {
        const signal = env.lifetime.signal;
        for (const [dialog, id, text] of [
            [this.saveDialog, "drawing-save-title", "作図の保存"],
            [this.listDialog, "drawing-list-title", "作図一覧"],
        ] as const) {
            const title = document.createElement("h2");
            title.id = env.domId(id);
            title.textContent = text;
            dialog.setAttribute("aria-labelledby", title.id);
            Object.assign(dialog.style, { width: "480px", maxWidth: "calc(100vw - 64px)", maxHeight: "80vh", overflow: "auto", padding: "20px" });
            dialog.append(title);
            dialog.addEventListener("focusin", () => env.activate(), { signal });
            document.body.append(dialog);
        }
        const label = document.createElement("label");
        label.textContent = "名前";
        this.nameInput.type = "text";
        this.nameInput.autocomplete = "off";
        this.nameInput.id = env.domId("drawing-save-name");
        label.htmlFor = this.nameInput.id;
        this.nameInput.style.width = "100%";
        this.nameInput.style.boxSizing = "border-box";
        const destination = document.createElement("p");
        destination.textContent = `保存先: ${this.folderPath}/作図名.json（同名は上書き）`;
        this.saveStatus.setAttribute("role", "status");
        this.listStatus.setAttribute("role", "status");
        for (const [button, icon, description] of [
            [this.saveButton, 43, "入力した名前で作図を保存する（同名は上書き）"],
            [this.cancelSave, 44, "作図の保存を取り消す"],
            [this.closeList, 46, "作図一覧を閉じる"],
        ] as const) {
            button.type = "button";
            setButtonIcon(button, icon, description);
        }
        const actions = document.createElement("div");
        actions.className = "icon-toolbar";
        actions.append(this.saveButton, this.cancelSave);
        this.saveDialog.append(label, this.nameInput, destination, this.saveStatus, actions);
        this.listDialog.append(this.listStatus, this.list, this.closeList);
        this.nameInput.addEventListener("input", () => this.updateSave(), { signal });
        this.saveButton.addEventListener("click", () => { void this.save(); }, { signal });
        this.cancelSave.addEventListener("click", () => this.closeSave(), { signal });
        this.saveDialog.addEventListener("cancel", event => { event.preventDefault(); this.closeSave(); }, { signal });
        this.closeList.addEventListener("click", () => this.closeListing(), { signal });
        this.listDialog.addEventListener("cancel", event => { event.preventDefault(); this.closeListing(); }, { signal });
        signal.addEventListener("abort", () => {
            this.saveDialog.close(); this.listDialog.close();
            this.saveDialog.remove(); this.listDialog.remove();
            this.snapshot = undefined;
        }, { once: true });
    }

    /** 図形をコピーしてから名前を入力する。保存のたびに名前を変更できる。 */
    openSave(): void {
        if (this.env.disposed || isPlaying() || this.saving || this.loading) return;
        this.snapshot = structuredClone(getShapeDocument(this.env));
        this.nameInput.value = this.env.drawingName;
        this.updateSave();
        this.env.activate();
        if (!this.saveDialog.open) this.saveDialog.showModal();
        this.nameInput.focus();
        this.nameInput.select();
    }

    /**
     * 保存名の検証結果と保存中の状態を入力欄・ボタン・説明へ反映する。
     */
    private updateSave(): void {
        const validation = validateTheoremName(this.nameInput.value);
        this.nameInput.disabled = this.cancelSave.disabled = this.saving;
        this.saveButton.disabled = this.saving || !validation.valid || !this.snapshot;
        this.nameInput.setAttribute("aria-invalid", String(!validation.valid && this.nameInput.value !== ""));
        this.saveStatus.textContent = this.saving ? "保存中…" : validation.valid ? "" : validation.message;
    }

    /**
     * 取得済みの図形コピーを指定名のJSONへ保存する。失敗時は入力とコピーを保持する。
     */
    private async save(): Promise<void> {
        if (this.env.disposed || this.saving || !this.snapshot || !validateTheoremName(this.nameInput.value).valid) return;
        const name = this.nameInput.value;
        const drawing: NamedDrawingDocument = { ...this.snapshot, name };
        this.saving = true;
        this.updateSave();
        try {
            await writeTextFile(`${this.folderPath}/${name}.json`, JSON.stringify(drawing, null, 4));
            if (this.env.disposed) return;
            this.env.drawingName = name;
            this.saveDialog.close();
            this.snapshot = undefined;
        }
        catch (error) {
            if (!this.env.disposed) this.saveStatus.textContent = this.errorText(error);
        }
        finally {
            this.saving = false;
            this.nameInput.disabled = this.cancelSave.disabled = false;
            this.saveButton.disabled = !this.snapshot || !validateTheoremName(this.nameInput.value).valid;
        }
    }

    /**
     * 保存中でなければ画面を閉じ、保存用の図形コピーを解除する。
     */
    private closeSave(): void {
        if (this.saving) return;
        this.saveDialog.close();
        this.snapshot = undefined;
    }

    /**
     * 再生・保存と競合しないときに直下の作図JSONを読み、選択ボタンを一覧表示する。
     */
    async openList(): Promise<void> {
        if (this.env.disposed || isPlaying() || this.saving || this.loading) return;
        this.loading = true;
        this.list.replaceChildren();
        this.listStatus.textContent = "読込中…";
        this.closeList.disabled = true;
        this.env.activate();
        if (!this.listDialog.open) this.listDialog.showModal();
        try {
            const names = (await listFiles(this.folderPath)).filter(name => /\.json$/i.test(name));
            const entries = await Promise.all(names.map(async fileName => {
                const drawing = await this.read(fileName);
                return { fileName, name: drawing.name };
            }));
            if (this.env.disposed) return;
            for (const entry of entries) {
                const row = document.createElement("div"), button = document.createElement("button");
                button.type = "button";
                setButtonIcon(button, 45, `作図「${entry.name}」を読み込む（現在の作図を置き換える）`);
                button.addEventListener("click", () => { void this.load(entry.fileName); });
                row.className = "icon-list-entry";
                const name = document.createElement("span");
                name.textContent = entry.name;
                row.append(button, name);
                this.list.append(row);
            }
            this.listStatus.textContent = entries.length ? "読み込む作図を選んでください。現在の作図を置き換えます。" : "保存済みの作図はありません。";
        }
        catch (error) {
            if (!this.env.disposed) this.listStatus.textContent = this.errorText(error);
        }
        finally { this.loading = false; this.closeList.disabled = false; }
    }

    /** NamedDrawingDocumentは既存のOpen JSONからも、この一覧からも復元する。 */
    async loadDocument(value: unknown): Promise<void> {
        const drawing = parseNamedDrawing(value);
        await loadShapesJSON(this.env, drawing);
        this.env.drawingName = drawing.name;
    }

    /**
     * 読込操作の重複を防ぎ、再生の排他を取得して現在の作図を選択文書へ置き換える。
     */
    private async load(fileName: string): Promise<void> {
        if (this.env.disposed || this.loading || isPlaying()) return;
        this.loading = true;
        this.closeList.disabled = true;
        for (const button of this.list.querySelectorAll("button")) button.disabled = true;
        this.listStatus.textContent = "読込中…";
        try {
            const drawing = await this.read(fileName);
            if (this.env.disposed) return;
            const loaded = await runPlayback(this.env, async shouldStop => {
                if (!shouldStop()) await this.loadDocument(drawing);
            });
            if (loaded) this.listDialog.close();
            else if (!this.env.disposed) this.listStatus.textContent = "作図の読込を中止しました。再度選んでください。";
        }
        catch (error) {
            if (!this.env.disposed) this.listStatus.textContent = this.errorText(error);
        }
        finally {
            this.loading = false;
            this.closeList.disabled = false;
            for (const button of this.list.querySelectorAll("button")) button.disabled = false;
        }
    }

    /**
     * 直下のJSONファイル名を検証し、名前付き作図を読む。失敗にはファイル名を添える。
     */
    private async read(fileName: string): Promise<NamedDrawingDocument> {
        try {
            if (!/\.json$/i.test(fileName) || /[\\/]/.test(fileName)) throw new Error("作図フォルダー直下のJSONファイルを指定してください。");
            return parseNamedDrawing(JSON.parse(await readTextFile(`${this.folderPath}/${fileName}`)));
        }
        catch (error) { throw new Error(`${fileName}: ${this.errorText(error)}`); }
    }

    /**
     * 読込中でなければ一覧を閉じる。
     */
    private closeListing(): void { if (!this.loading) this.listDialog.close(); }
    /**
     * 例外を画面に表示できる文字列へ変換する。
     */
    private errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }
}
