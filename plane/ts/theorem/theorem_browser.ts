/** 定理一覧、別画面の表示、両画面でのクリックによる対応指定。条件の照合・適用は行わない。 */
import { PlayMode } from "@i18n";
import { $button } from "@layout";
import type { Button } from "@layout";
import type { Env } from "../env";
import { getCanvasDisplayTransform } from "../canvas_coordinates";
import type { CanvasDisplayTransform } from "../canvas_coordinates";
import { ShapeMode } from "../enums";
import type { MathEntity } from "../json";
import type { Shape } from "../shape";
import type { Builder } from "../tool";
import type { TheoremDocumentJSON } from "./theorem_document";
import { TheoremRepository } from "./theorem_library";
import type { TheoremListEntry } from "./theorem_library";
import { isTheoremCorrespondenceTarget, TheoremCorrespondenceBuilder, TheoremCorrespondenceState } from "./theorem_correspondence";
import type { TheoremCorrespondence, TheoremCorrespondenceTarget } from "./theorem_correspondence";
import { TheoremPreviewPane } from "./theorem_preview";

export { TheoremRepository, parseTheoremDocument } from "./theorem_library";
export type { TheoremListEntry, TheoremLibraryFiles } from "./theorem_library";
export { TheoremCorrespondenceBuilder, isTheoremCorrespondenceTarget } from "./theorem_correspondence";
export type { TheoremCorrespondence, TheoremCorrespondenceSide, TheoremCorrespondenceTarget } from "./theorem_correspondence";
export { TheoremPreviewPane, TheoremPreviewTransform } from "./theorem_preview";

/** 探索開始時の表示と事前対応。図形の結合関係はTheoremMatchingGraphで別途固定する。 */
export interface TheoremMatchingDisplaySnapshot {
    readonly theoremTransform: CanvasDisplayTransform;
    readonly drawingTransform: CanvasDisplayTransform;
    readonly anchors: readonly TheoremCorrespondence[];
    /** 表示・事前対応・選択中の定理が変わったらfalse。結果の表示前に照合する。 */
    isCurrent(): boolean;
}

export class TheoremListDialog {
    private readonly dialog = document.createElement("dialog");
    private readonly list = document.createElement("div");
    private readonly status = document.createElement("p");
    private readonly events = new AbortController();

    constructor(readonly controller: TheoremBrowserController) {
        const title = document.createElement("h2"), close = document.createElement("button");
        title.id = controller.drawingEnv.domId("theorem-list-title"); title.textContent = "定理一覧";
        this.dialog.setAttribute("aria-labelledby", title.id);
        Object.assign(this.dialog.style, { width: "560px", maxWidth: "calc(100vw - 64px)", maxHeight: "80vh", overflow: "auto", padding: "20px" });
        this.status.setAttribute("role", "status");
        close.type = "button"; close.textContent = "閉じる";
        close.addEventListener("click", () => controller.closeList(), { signal: this.events.signal });
        this.dialog.addEventListener("cancel", event => { event.preventDefault(); controller.closeList(); }, { signal: this.events.signal });
        this.dialog.addEventListener("focusin", () => controller.drawingEnv.activate(), { signal: this.events.signal });
        this.dialog.append(title, this.status, this.list, close);
        document.body.append(this.dialog);
    }
    get isOpen(): boolean { return this.dialog.open; }
    open(): void { this.update(); this.controller.drawingEnv.activate(); if (!this.dialog.open) this.dialog.showModal(); }
    update(): void {
        const controller = this.controller;
        this.status.textContent = controller.errorMessage ?? (controller.isLoading ? "読込中…" : controller.listEntries.length ? "表示する定理を選んでください。" : "保存済みの定理はありません。");
        this.list.replaceChildren(...controller.listEntries.map(entry => {
            const row = document.createElement("div"), button = document.createElement("button"), description = document.createElement("p");
            button.type = "button"; button.textContent = entry.name; button.disabled = controller.isLoading;
            button.onclick = () => { void controller.selectTheorem(entry); };
            description.textContent = entry.description;
            row.append(button, description);
            return row;
        }));
    }
    close(): void { if (this.dialog.open) this.dialog.close(); }
    dispose(): void { this.close(); this.events.abort(); this.dialog.remove(); }
}

/** クリックの表示だけを変え、作図モデル・幾何関係・操作履歴は変更しない。 */
export class TheoremBrowserController {
    readonly listDialog: TheoremListDialog;
    readonly preview: TheoremPreviewPane;
    private entries: readonly TheoremListEntry[] = [];
    private document?: TheoremDocumentJSON;
    private readonly state: TheoremCorrespondenceState;
    private readonly previousTools = new Map<Env, Builder | undefined>();
    private selectors: TheoremCorrespondenceBuilder[] = [];
    private readonly modes = new Map<MathEntity, ShapeMode>();
    private readonly labelPointerEvents = new Map<HTMLElement, string>();
    private panels: { element: HTMLElement; inert: boolean }[] = [];
    private loading = false;
    private loadGeneration = 0;
    private error?: string;
    private disposed = false;

    constructor(readonly drawingEnv: Env, readonly repository: TheoremRepository, previewHost: HTMLElement) {
        this.preview = new TheoremPreviewPane(previewHost);
        this.preview.connect(this);
        this.state = new TheoremCorrespondenceState(drawingEnv, this.preview.env);
        this.listDialog = new TheoremListDialog(this);
    }
    get listEntries(): readonly TheoremListEntry[] { return this.entries; }
    get isLoading(): boolean { return this.loading; }
    get errorMessage(): string | undefined { return this.error ?? this.state.error; }
    get selectedTheorem(): TheoremDocumentJSON | undefined { return this.document; }
    get pendingTheoremTarget(): TheoremCorrespondenceTarget | undefined { return this.state.pendingTarget; }
    get correspondences(): readonly TheoremCorrespondence[] { return this.state.correspondences; }
    get isSelecting(): boolean { return this.selectors.length > 0; }

    /** ユーザーが合わせた向きをコピーし、後の反転・回転・対応変更から分離する。 */
    captureMatchingDisplay(): TheoremMatchingDisplaySnapshot {
        if (!this.isSelecting || !this.document) throw new Error("定理の対応指定を開始してください。");
        const theorem = this.document, generation = this.loadGeneration;
        const theoremTransform = this.preview.captureDisplayTransform();
        const drawingTransform = getCanvasDisplayTransform(this.drawingEnv);
        const anchors = Object.freeze(this.correspondences.map(pair => Object.freeze(pair)));
        return Object.freeze({ theoremTransform, drawingTransform, anchors, isCurrent: (): boolean => {
            if (this.disposed || this.drawingEnv.disposed || !this.isSelecting || this.document !== theorem || this.loadGeneration !== generation) return false;
            if (!this.preview.isDisplayTransformCurrent(theoremTransform)) return false;
            try {
                const current = getCanvasDisplayTransform(this.drawingEnv), pairs = this.correspondences;
                return current.every((value, index) => value === drawingTransform[index]) && pairs.length === anchors.length
                    && pairs.every((pair, index) => pair.kind === anchors[index].kind && pair.theoremId === anchors[index].theoremId && pair.drawingId === anchors[index].drawingId);
            }
            catch { return false; }
        } });
    }

    private checkDrawing(): void {
        const env = this.drawingEnv;
        if (this.disposed || env.disposed || !env.view || env.playback.View__isPlayBack || env.playMode !== PlayMode.stop || env.theoremStart?.isEditing || env.theoremSave?.isOpen) {
            throw new Error("作図・再生・定理入力が終了してから定理一覧を開いてください。");
        }
    }

    async openList(): Promise<void> {
        this.checkDrawing();
        this.closePreview();
        const generation = ++this.loadGeneration;
        this.loading = true; this.error = undefined; this.state.clearPending();
        this.listDialog.open();
        try {
            const entries = await this.repository.list();
            if (generation === this.loadGeneration && !this.disposed) this.entries = entries;
        }
        catch (error) { if (generation === this.loadGeneration) this.error = error instanceof Error ? error.message : String(error); }
        finally { if (generation === this.loadGeneration && !this.disposed) { this.loading = false; this.listDialog.update(); } }
    }

    async selectTheorem(entry: TheoremListEntry): Promise<void> {
        const generation = ++this.loadGeneration;
        try {
            this.checkDrawing();
            this.detachSelection(); this.preview.hide(); this.state.clear(); this.document = undefined;
            this.loading = true; this.error = undefined; this.listDialog.update();
            const theorem = await this.repository.load(entry);
            if (generation !== this.loadGeneration || this.disposed) return;
            this.listDialog.close();
            await this.preview.show(theorem);
            if (generation !== this.loadGeneration || this.disposed) return;
            this.document = theorem;
            this.attachSelection();
            this.preview.update();
        }
        catch (error) {
            if (generation !== this.loadGeneration || this.disposed) return;
            this.detachSelection(); this.preview.hide();
            this.error = error instanceof Error ? error.message : String(error);
            this.listDialog.open();
        }
        finally { if (generation === this.loadGeneration && !this.disposed) { this.loading = false; this.listDialog.update(); } }
    }

    private attachSelection(): void {
        for (const [env, side] of [[this.drawingEnv, "drawing"], [this.preview.env, "theorem"]] as const) {
            this.previousTools.set(env, env.tool.Builder__tool);
            for (const shape of env.view.allShapes()) this.modes.set(shape, shape.mode);
            const selector = new TheoremCorrespondenceBuilder(env, side, this);
            this.selectors.push(selector); env.theoremCorrespondence = selector; env.tool.Builder__tool = selector;
            // ラベル固有の移動・数式編集を止め、クリックを下のcanvasへ通す。
            for (const label of env.plane.canvas_block.div.querySelectorAll<HTMLElement>(".tex_div, .selectable_tex")) {
                this.labelPointerEvents.set(label, label.style.pointerEvents);
                label.style.pointerEvents = "none";
            }
        }
        const plane = this.drawingEnv.plane;
        this.panels = [plane.menu_block, plane.tool_block, plane.shapes_block, plane.property_block, plane.text_block]
            .map(panel => ({ element: panel.div, inert: panel.div.inert }));
        for (const { element } of this.panels) element.inert = true;
    }

    private restoreModes(): void {
        for (const [shape, mode] of this.modes) if (shape.env.idMap.get(shape.id) === shape) shape.setMode(mode);
        for (const env of [this.drawingEnv, this.preview.env]) if (env.view) env.view.dirty = true;
    }

    private detachSelection(): void {
        this.restoreModes(); this.modes.clear();
        for (const selector of this.selectors) {
            if (selector.env.theoremCorrespondence === selector) selector.env.theoremCorrespondence = undefined;
            if (selector.env.tool.Builder__tool === selector) selector.env.tool.Builder__tool = this.previousTools.get(selector.env);
        }
        this.selectors = []; this.previousTools.clear();
        for (const [label, pointerEvents] of this.labelPointerEvents) label.style.pointerEvents = pointerEvents;
        this.labelPointerEvents.clear();
        for (const { element, inert } of this.panels) element.inert = inert;
        this.panels = [];
    }

    private updateSelection(): void {
        this.restoreModes();
        const highlight = (env: Env, id: string, mode: ShapeMode): void => {
            const shape = env.idMap.get(id) as Shape | undefined;
            if (isTheoremCorrespondenceTarget(shape)) shape.setMode(mode);
        };
        if (this.isSelecting) {
            for (const pair of this.state.correspondences) {
                highlight(this.preview.env, pair.theoremId, ShapeMode.depend);
                highlight(this.drawingEnv, pair.drawingId, ShapeMode.depend);
            }
            if (this.state.pendingTarget) this.state.pendingTarget.setMode(ShapeMode.target);
        }
        this.preview.update();
    }

    selectTheoremTarget(target: TheoremCorrespondenceTarget): boolean {
        if (!this.isSelecting) return false;
        this.error = undefined;
        const accepted = this.state.selectTheorem(target); this.updateSelection(); return accepted;
    }
    selectDrawingTarget(target: TheoremCorrespondenceTarget): boolean {
        if (!this.isSelecting) return false;
        this.error = undefined;
        const accepted = this.state.selectDrawing(target); this.updateSelection(); return accepted;
    }
    removeCorrespondence(theoremId: string): void { this.state.remove(theoremId); this.updateSelection(); }
    clearCorrespondences(): void { this.state.clear(); this.updateSelection(); }
    closeList(): void { this.closePreview(); this.listDialog.close(); }
    closePreview(): void {
        this.loadGeneration++; this.loading = false;
        this.detachSelection(); this.state.clearPending(); this.preview.hide();
        if (!this.drawingEnv.disposed) this.drawingEnv.activate();
    }
    /** 作図の読込・消去では古い対応先IDを保持しない。 */
    reset(): void { this.closeList(); this.state.clear(); this.document = undefined; this.error = undefined; }
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true; this.reset(); this.listDialog.dispose(); this.preview.dispose();
    }
}

export function createTheoremListButton(controller: TheoremBrowserController): Button {
    return $button({ text: "定理一覧", click: async () => {
        try { await controller.openList(); }
        catch (error) { alert(error instanceof Error ? error.message : String(error)); }
    } });
}
