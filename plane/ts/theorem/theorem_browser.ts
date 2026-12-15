/** 定理一覧、図形表示、クリック対応と結合グラフの探索。定理の証明条件の照合・適用は別処理。 */
import { PlayMode } from "@i18n";
import { $button, setButtonIcon } from "@layout";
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
import { createTheoremMatchingGraph, TheoremGraphMatcher, TheoremMatchingOrder, TheoremMatchingPresenter } from "./theorem_graph_matching";
import type { TheoremMatchingResult } from "./theorem_graph_matching";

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
        close.type = "button";
        setButtonIcon(close, 33, "定理一覧を閉じる");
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
            const row = document.createElement("div"), button = document.createElement("button");
            button.type = "button"; button.disabled = controller.isLoading;
            setButtonIcon(button, 32, `定理「${entry.name}」を表示し、作図との対応指定を始める`);
            button.onclick = () => { void controller.selectTheorem(entry); };
            row.className = "icon-list-entry";
            const name = document.createElement("span");
            name.textContent = entry.name;
            row.append(button, name);
            if (entry.description) {
                const description = document.createElement("p");
                description.textContent = entry.description;
                row.append(description);
            }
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
    private selectionEvents?: AbortController;
    private loading = false;
    private loadGeneration = 0;
    private error?: string;
    private disposed = false;
    private readonly matchingPresenter: TheoremMatchingPresenter;
    private matchingGeneration = 0;
    private matchingSnapshot?: TheoremMatchingDisplaySnapshot;
    private result?: TheoremMatchingResult;
    private matchingStatus?: string;

    constructor(readonly drawingEnv: Env, readonly repository: TheoremRepository, previewHost: HTMLElement) {
        this.preview = new TheoremPreviewPane(previewHost);
        this.preview.connect(this);
        this.state = new TheoremCorrespondenceState(drawingEnv, this.preview.env);
        this.matchingPresenter = new TheoremMatchingPresenter(this.preview.env, drawingEnv);
        this.listDialog = new TheoremListDialog(this);
    }
    get listEntries(): readonly TheoremListEntry[] { return this.entries; }
    get isLoading(): boolean { return this.loading; }
    get errorMessage(): string | undefined { return this.error ?? this.state.error; }
    get selectedTheorem(): TheoremDocumentJSON | undefined { return this.document; }
    get pendingTheoremTarget(): TheoremCorrespondenceTarget | undefined { return this.state.pendingTarget; }
    get correspondences(): readonly TheoremCorrespondence[] { return this.state.correspondences; }
    get isSelecting(): boolean { return this.selectors.length > 0; }
    get matchingResult(): TheoremMatchingResult | undefined { return this.matchingSnapshot?.isCurrent() ? this.result : undefined; }
    get matchingMessage(): string | undefined { return this.matchingStatus; }

    /** 表示や事前対応の変更時に、結果と追加指定の待機を取り消す。 */
    invalidateMatching(): void {
        this.matchingGeneration++;
        this.matchingPresenter.clear(); this.result = undefined; this.matchingSnapshot = undefined; this.matchingStatus = undefined;
        this.preview.update();
    }

    /** 完全な対応を探索する。複数解なら点を追加指定し、現在の図形から探索し直す。 */
    async searchGraph(): Promise<void> {
        if (!this.isSelecting || this.disposed) return;
        this.invalidateMatching(); this.state.clearPending(); this.error = undefined;
        const generation = this.matchingGeneration;
        try {
            const display = this.captureMatchingDisplay();
            const input = {graphA: createTheoremMatchingGraph(this.preview.env), graphB: createTheoremMatchingGraph(this.drawingEnv),
                anchors: display.anchors, order: new TheoremMatchingOrder(display.theoremTransform, display.drawingTransform)};
            const result = new TheoremGraphMatcher().search(input);
            if (generation !== this.matchingGeneration || !display.isCurrent()) return;
            this.result = result; this.matchingSnapshot = display;
            if (result.status === "invalid_input") this.matchingStatus = result.errors.join("\n");
            else if (result.status === "no_match") this.matchingStatus = "図形の対応が見つかりません。向きや指定した対応を確認してください。";
            else if (result.status === "unique") {
                this.matchingPresenter.showSolutions([result.solution]);
                this.matchingStatus = "図形の対応が一意に決まりました。対応する点と線を同じ色で表示しています。";
            }
            else {
                this.matchingPresenter.showSolutions(result.solutions);
                const request = result.pointRequest;
                this.matchingStatus = request ? `${result.solutions.length}通りの対応があります。定理側の赤い点 [${request.theorem.id}] に対応する、作図側のオレンジ色の点をクリックしてください（Escで取消）。`
                    : `${result.solutions.length}通りの対応があります。点の対応は共通のため、追加の点指定では区別できません。角度・寸法記号の対応も確認してください。`;
                this.preview.update();
                if (request) {
                    const pair = await this.matchingPresenter.requestPointPair(request);
                    if (generation !== this.matchingGeneration || !display.isCurrent()) return;
                    if (pair) {
                        if (!this.state.selectTheorem(pair.theorem) || !this.state.selectDrawing(pair.drawing)) throw new Error(this.state.error);
                        this.updateSelection();
                        await this.searchGraph();
                        return;
                    }
                    this.matchingPresenter.showSolutions(result.solutions);
                    this.matchingStatus = `${result.solutions.length}通りの対応があります。追加指定を取り消しました。「対応を探索」で再開できます。`;
                }
            }
        }
        catch (error) {
            if (generation !== this.matchingGeneration) return;
            this.matchingPresenter.clear(); this.result = undefined;
            this.error = error instanceof Error ? error.message : String(error);
        }
        this.preview.update();
    }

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
        this.invalidateMatching();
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
        this.selectionEvents = new AbortController();
        const signal = this.selectionEvents.signal;
        for (const [env, side] of [[this.drawingEnv, "drawing"], [this.preview.env, "theorem"]] as const) {
            env.view.canvas.addEventListener("wheel", () => this.invalidateMatching(), {capture: true, signal});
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
        window.addEventListener("resize", () => this.invalidateMatching(), {signal});
    }

    private restoreModes(): void {
        for (const [shape, mode] of this.modes) if (shape.env.idMap.get(shape.id) === shape) shape.setMode(mode);
        for (const env of [this.drawingEnv, this.preview.env]) if (env.view) env.view.dirty = true;
    }

    private detachSelection(): void {
        this.selectionEvents?.abort(); this.selectionEvents = undefined;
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
        this.invalidateMatching();
        this.error = undefined;
        const accepted = this.state.selectTheorem(target); this.updateSelection(); return accepted;
    }
    selectDrawingTarget(target: TheoremCorrespondenceTarget): boolean {
        if (!this.isSelecting) return false;
        this.invalidateMatching();
        this.error = undefined;
        const accepted = this.state.selectDrawing(target); this.updateSelection(); return accepted;
    }
    removeCorrespondence(theoremId: string): void { this.invalidateMatching(); this.state.remove(theoremId); this.updateSelection(); }
    clearCorrespondences(): void { this.invalidateMatching(); this.state.clear(); this.updateSelection(); }
    closeList(): void { this.closePreview(); this.listDialog.close(); }
    closePreview(): void {
        this.invalidateMatching();
        this.loadGeneration++; this.loading = false;
        this.detachSelection(); this.state.clearPending(); this.preview.hide();
        if (!this.drawingEnv.disposed) this.drawingEnv.activate();
    }
    /** 作図の読込・消去では古い対応先IDを保持しない。 */
    reset(): void { this.closeList(); this.state.clear(); this.document = undefined; this.error = undefined; }
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true; this.reset(); this.matchingPresenter.dispose(); this.listDialog.dispose(); this.preview.dispose();
    }
}

export function createTheoremListButton(controller: TheoremBrowserController): Button {
    return $button({ text: "定理一覧", icon: 8, title: "保存済み定理の一覧を開く", click: async () => {
        try { await controller.openList(); }
        catch (error) { alert(error instanceof Error ? error.message : String(error)); }
    } });
}
