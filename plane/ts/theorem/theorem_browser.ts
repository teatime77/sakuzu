/**
 * @file plane/ts/theorem/theorem_browser.ts
 * @brief 定理一覧、図形表示、対応探索と、検査済みの対応による定理適用。
 */
import { PlayMode } from "@i18n";
import { $button, setButtonIcon, waitForUIInput, runUIAction } from "@layout";
import type { Button } from "@layout";
import type { Env } from "../env";
import { getCanvasDisplayTransform } from "../canvas_coordinates";
import type { CanvasDisplayTransform } from "../canvas_coordinates";
import { ShapeMode } from "../enums";
import type { MathEntity } from "../json";
import type { Shape } from "../shape";
import { ApplyTheoremOperation } from "../operation";
import { applyTheorem } from "./theorem_application";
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

/**
 * @brief 探索開始時の表示と事前対応。図形の結合関係はTheoremMatchingGraphで別途固定する。
 */
export interface TheoremMatchingDisplaySnapshot {
    /**
     * @brief 照合時に使う定理側の作図座標から表示座標への変換。
     */
    readonly theoremTransform: CanvasDisplayTransform;
    /**
     * @brief 照合時に使う作図側の作図座標から表示座標への変換。
     */
    readonly drawingTransform: CanvasDisplayTransform;
    /**
     * @brief 利用者が明示的に指定した定理側と作図側の対応。
     */
    readonly anchors: readonly TheoremCorrespondence[];
    /**
     * @brief 表示・事前対応・選択中の定理が変わったらfalse。結果の表示前に照合する。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    isCurrent(): boolean;
}

/**
 * @brief 保存済み定理を一覧表示し、プレビューする定理を選ぶ画面。
 */
export class TheoremListDialog {
    /**
     * @brief 操作画面を表示するダイアログ要素。
     */
    private readonly dialog = document.createElement("dialog");
    /**
     * @brief 保存済み文書の行を並べる表示先。
     */
    private readonly list = document.createElement("div");
    /**
     * @brief 操作の進行や状態を知らせる表示要素。
     */
    private readonly status = document.createElement("p");
    /**
     * @brief この対象に登録したイベントをまとめて解除する制御器。
     */
    private readonly events = new AbortController();

    /**
     * @brief TheoremListDialogの初期状態を、定義に必要な引数と参照から設定する。
     * @param controller 画面とモデルの操作をまとめる制御器。
     */
    constructor(
        /**
         * @brief 画面とモデルの操作をまとめる制御器。
         */
         readonly controller: TheoremBrowserController) {
        const title = document.createElement("h2"), close = document.createElement("button");
        title.id = controller.drawingEnv.domId("theorem-list-title"); title.textContent = "定理一覧";
        this.dialog.setAttribute("aria-labelledby", title.id);
        Object.assign(this.dialog.style, { width: "560px", maxWidth: "calc(100vw - 64px)", maxHeight: "80vh", overflow: "auto", padding: "20px" });
        this.status.setAttribute("role", "status");
        close.type = "button";
        setButtonIcon(close, 33, "定理一覧を閉じる");
        close.addEventListener("click",
            /**
             * @brief プレビューと対応選択を終了して一覧を閉じる。
             */
            () => controller.closeList(), { signal: this.events.signal });
        this.dialog.addEventListener("cancel",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             * @param event 操作位置や入力内容を持つイベント。
             */
            event => { event.preventDefault(); controller.closeList(); }, { signal: this.events.signal });
        this.dialog.addEventListener("focusin",
            /**
             * @brief 破棄されていなければ、この環境をキーボード入力などの対象にする。
             */
            () => controller.drawingEnv.activate(), { signal: this.events.signal });
        this.dialog.append(title, this.status, this.list, close);
        document.body.append(this.dialog);
    }
    /**
     * @brief 操作画面が開いているかを返す。
     * @return 操作画面が開いているかを表す真偽値。
     */
    get isOpen(): boolean { return this.dialog.open; }
    /**
     * @brief 一覧を更新し、通常作図を入力対象にしてモーダル表示する。
     */
    open(): void { this.update(); this.controller.drawingEnv.activate(); if (!this.dialog.open) this.dialog.showModal(); }
    /**
     * @brief 読込状態・失敗・定理の行を現在の制御状態から描画し直す。
     */
    update(): void {
        const controller = this.controller;
        this.status.textContent = controller.errorMessage ?? (controller.isLoading ? "読込中…" : controller.listEntries.length ? "表示する定理を選んでください。" : "保存済みの定理はありません。");
        this.list.replaceChildren(...controller.listEntries.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param entry 保存済み定理の一覧項目。
             * @return 生成または取得したdiv要素。
             */
            entry => {
            const row = document.createElement("div"), button = document.createElement("button");
            button.type = "button"; button.disabled = controller.isLoading;
            setButtonIcon(button, 32, `定理「${entry.name}」を表示し、作図との対応指定を始める`);
            button.onclick =
                /**
                 * @brief clickイベントに応じた処理を実行する。
                 */
                () => { void runUIAction(() => controller.selectTheorem(entry)); };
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
    /**
     * @brief 一覧画面が開いていれば閉じる。
     */
    close(): void { if (this.dialog.open) this.dialog.close(); }
    /**
     * @brief 一覧画面を閉じ、イベントとDOMを取り除く。
     */
    dispose(): void { this.close(); this.events.abort(); this.dialog.remove(); }
}

/**
 * @brief 対応探索は表示だけを変更し、明示的な適用操作で前提確認・結論登録・履歴保存を行う。
 */
export class TheoremBrowserController {
    /**
     * @brief 保存済み文書の一覧画面。
     */
    readonly listDialog: TheoremListDialog;
    /**
     * @brief 定理の開始図形を独立したEnvで表示するプレビュー。
     */
    readonly preview: TheoremPreviewPane;
    /**
     * @brief 読み込み済みの定理一覧。
     */
    private entries: readonly TheoremListEntry[] = [];
    /**
     * @brief 現在選択・復元している定理文書。
     */
    private document?: TheoremDocumentJSON;
    /**
     * @brief 定理側の選択待ちと、作図側への対応の状態。
     */
    private readonly state: TheoremCorrespondenceState;
    /**
     * @brief 対応指定へ切り替える前に両画面で選ばれていたツール。
     */
    private readonly previousTools = new Map<Env, Builder | undefined>();
    /**
     * @brief 両画面へ一時的に取り付けた対応選択ツール。
     */
    private selectors: TheoremCorrespondenceBuilder[] = [];
    /**
     * @brief 選択操作を始める前の図形の強調モード。
     */
    private readonly modes = new Map<MathEntity, ShapeMode>();
    /**
     * @brief 対応選択の間に切り替える文字要素のポインター受付設定の退避先。
     */
    private readonly labelPointerEvents = new Map<HTMLElement, string>();
    /**
     * @brief 対応指定中に操作を止める部品と、元のinert設定。
     */
    private panels: {
        /**
         * @brief 操作状態の変更・復元の対象となるHTML要素。
         */
        element: HTMLElement;
        /**
         * @brief 元の操作受付停止状態。
         */
        inert: boolean }[] = [];
    /**
     * @brief 対応選択用に登録したイベントを一括解除する制御器。
     */
    private selectionEvents?: AbortController;
    /**
     * @brief 一覧または文書の読込中かどうか。
     */
    private loading = false;
    /**
     * @brief 古い非同期読込の完了を無効にする世代番号。
     */
    private loadGeneration = 0;
    /**
     * @brief 入力または処理を受け付けられない理由の文字列。
     */
    private error?: string;
    /**
     * @brief 終了処理が済んでいるかどうか。
     */
    private disposed = false;
    /**
     * @brief 照合結果の強調と、追加の点の選択要求を表示する処理。
     */
    private readonly matchingPresenter: TheoremMatchingPresenter;
    /**
     * @brief 古い非同期照合の結果を無効にする世代番号。
     */
    private matchingGeneration = 0;
    /**
     * @brief 照合を始めた時点の図形と表示変換の状態。
     */
    private matchingSnapshot?: TheoremMatchingDisplaySnapshot;
    /**
     * @brief 最後に取得した図形照合の結果。
     */
    private result?: TheoremMatchingResult;
    /**
     * @brief 照合の進行や結果を示すメッセージ。
     */
    private matchingStatus?: string;

    /**
     * @brief TheoremBrowserControllerの初期状態を、定義に必要な引数と参照から設定する。
     * @param drawingEnv 対応先となる通常作図側の環境。
     * @param repository 保存済みの定理JSONを列挙・読込する処理。
     * @param previewHost 定理のプレビューを取り付ける要素。
     */
    constructor(
        /**
         * @brief 対応先となる通常作図側の環境。
         */
         readonly drawingEnv: Env,
        /**
         * @brief 保存済みの定理JSONを列挙・読込する処理。
         */
         readonly repository: TheoremRepository, previewHost: HTMLElement) {
        this.preview = new TheoremPreviewPane(previewHost);
        this.preview.connect(this);
        this.state = new TheoremCorrespondenceState(drawingEnv, this.preview.env);
        this.matchingPresenter = new TheoremMatchingPresenter(this.preview.env, drawingEnv);
        this.listDialog = new TheoremListDialog(this);
    }
    /**
     * @brief 読み込み済みの定理一覧を返す。
     * @return 処理対象の要素を並べた配列。
     */
    get listEntries(): readonly TheoremListEntry[] { return this.entries; }
    /**
     * @brief 一覧または定理の読込中かを返す。
     * @return 一覧または定理の読込中かを表す真偽値。
     */
    get isLoading(): boolean { return this.loading; }
    /**
     * @brief 読込・操作または対応指定の失敗メッセージを返す。
     * @return 生成または取得した文字列。取得・生成できない場合はundefined。
     */
    get errorMessage(): string | undefined { return this.error ?? this.state.error; }
    /**
     * @brief 現在プレビューしている定理文書を返す。
     * @return 定理の開始状態・主張・証明操作を持つ文書。取得・生成できない場合はundefined。
     */
    get selectedTheorem(): TheoremDocumentJSON | undefined { return this.document; }
    /**
     * @brief 作図側との対応を待つ、選択中の定理側要素を返す。
     * @return 対応指定する図形とその種別。取得・生成できない場合はundefined。
     */
    get pendingTheoremTarget(): TheoremCorrespondenceTarget | undefined { return this.state.pendingTarget; }
    /**
     * @brief 現在設定した対応の組を返す。
     * @return 処理対象の要素を並べた配列。
     */
    get correspondences(): readonly TheoremCorrespondence[] { return this.state.correspondences; }
    /**
     * @brief 両画面に対応選択ツールが取り付けられているかを返す。
     * @return 両画面に対応選択ツールが取り付けられているかを表す真偽値。
     */
    get isSelecting(): boolean { return this.selectors.length > 0; }
    /**
     * @brief 判定時の図形状態が現在と一致する場合だけ照合結果を返す。
     * @return 入力不正・解なし・一意・複数候補を区別する照合結果。取得・生成できない場合はundefined。
     */
    get matchingResult(): TheoremMatchingResult | undefined { return this.matchingSnapshot?.isCurrent() ? this.result : undefined; }
    /**
     * @brief 図形の照合状態を示すメッセージを返す。
     * @return 生成または取得した文字列。取得・生成できない場合はundefined。
     */
    get matchingMessage(): string | undefined { return this.matchingStatus; }

    /**
     * @brief 現在の表示と対応が、一意な照合結果を維持しているかを返す。
     * @return 現在の表示と対応が、一意な照合結果を維持しているかを表す真偽値。
     */
    get canApply(): boolean {
        return this.matchingResult?.status === "unique";
    }

    /**
     * @brief 一意な対応で前提を確認し、適用を一回の取り消し可能な操作として確定する。
     * 前提確認が失敗した場合はプレビューと対応を維持し、操作履歴に追加しない。
     */
    applySelectedTheorem(): void {
        try {
            this.checkDrawing();
            const result = this.matchingResult;
            if (!this.document || result?.status !== "unique") {
                throw new Error("図形の対応を一意に確定してから定理を適用してください。");
            }
            const bindings: Record<string, string> = {};
            const solution = result.solution;
            for (const pairs of [solution.pointPairs, solution.linePairs, solution.anglePairs, solution.lengthPairs]) {
                for (const [source, target] of pairs) {
                    bindings[source.id] = target.id;
                }
            }
            const operation = new ApplyTheoremOperation(this.drawingEnv, this.document, bindings);
            const proof = applyTheorem(this.drawingEnv, operation.theorem, operation.bindings);
            this.closePreview();
            this.drawingEnv.view.addOperation(operation);
            this.drawingEnv.tool.Builder__tool!.resetTool(proof);
            this.drawingEnv.tool.Builder__tool!.done = false;
        }
        catch (error) {
            this.error = error instanceof Error ? error.message : String(error);
            this.preview.update();
        }
    }

    /**
     * @brief 表示や事前対応の変更時に、結果と追加指定の待機を取り消す。
     */
    invalidateMatching(): void {
        this.matchingGeneration++;
        this.matchingPresenter.clear(); this.result = undefined; this.matchingSnapshot = undefined; this.matchingStatus = undefined;
        this.preview.update();
    }

    /**
     * @brief 完全な対応を探索する。複数解なら点を追加指定し、現在の図形から探索し直す。
     */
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
                    const pair = await waitForUIInput(this.matchingPresenter.requestPointPair(request));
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

    /**
     * @brief ユーザーが合わせた向きをコピーし、後の反転・回転・対応変更から分離する。
     * @return 表示変換・事前対応と有効性の判定をまとめたスナップショット。
     */
    captureMatchingDisplay(): TheoremMatchingDisplaySnapshot {
        if (!this.isSelecting || !this.document) throw new Error("定理の対応指定を開始してください。");
        const theorem = this.document, generation = this.loadGeneration;
        const theoremTransform = this.preview.captureDisplayTransform();
        const drawingTransform = getCanvasDisplayTransform(this.drawingEnv);
        const anchors = Object.freeze(this.correspondences.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param pair 定理側と作図側の図形の対応。
             * @return 各要素を対応する値へ変換した結果。
             */
            pair => Object.freeze(pair)));
        return Object.freeze({ theoremTransform, drawingTransform, anchors,
            /**
             * @brief 読込を開始した時点の世代と環境がまだ有効かを判定する。
             * @return 読込を開始した時点の世代と環境がまだ有効かを表す真偽値。
             */
            isCurrent: (): boolean => {
            if (this.disposed || this.drawingEnv.disposed || !this.isSelecting || this.document !== theorem || this.loadGeneration !== generation) return false;
            if (!this.preview.isDisplayTransformCurrent(theoremTransform)) return false;
            try {
                const current = getCanvasDisplayTransform(this.drawingEnv), pairs = this.correspondences;
                return current.every(
                    /**
                     * @brief 各要素が共通条件を満たすかを判定する。
                     * @param value 判定・変換・設定の対象となる値。
                     * @param index 対象要素の添字。
                     * @return 各要素が共通条件を満たすかを表す真偽値。
                     */
                    (value, index) => value === drawingTransform[index]) && pairs.length === anchors.length
                    && pairs.every(
                        /**
                         * @brief 各要素が共通条件を満たすかを判定する。
                         * @param pair 定理側と作図側の図形の対応。
                         * @param index 対象要素の添字。
                         * @return 各要素が共通条件を満たすかを表す真偽値。
                         */
                        (pair, index) => pair.kind === anchors[index].kind && pair.theoremId === anchors[index].theoremId && pair.drawingId === anchors[index].drawingId);
            }
            catch { return false; }
        } });
    }

    /**
     * @brief 再生・定理入力・保存などと競合せず、通常作図で操作できるかを確認する。
     */
    private checkDrawing(): void {
        const env = this.drawingEnv;
        if (this.disposed || env.disposed || !env.view || env.playback.View__isPlayBack || env.playMode !== PlayMode.stop || env.theoremStart?.isEditing || env.theoremSave?.isOpen) {
            throw new Error("作図・再生・定理入力が終了してから定理一覧を開いてください。");
        }
    }

    /**
     * @brief 作図状態を確認し、古い非同期読込を区別しながら定理一覧を取得する。
     */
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

    /**
     * @brief 以前の選択と判定を解除し、指定定理をプレビューへ読み込む。
     * @param entry 保存済み定理の一覧項目。
     */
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

    /**
     * @brief 両画面へ対応選択のイベントとツールを取り付ける。
     */
    private attachSelection(): void {
        this.selectionEvents = new AbortController();
        const signal = this.selectionEvents.signal;
        for (const [env, side] of [[this.drawingEnv, "drawing"], [this.preview.env, "theorem"]] as const) {
            env.view.canvas.addEventListener("wheel",
                /**
                 * @brief 表示や事前対応の変更時に、結果と追加指定の待機を取り消す。
                 */
                () => this.invalidateMatching(), {capture: true, signal});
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
            .map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param panel コールバックに渡された対象の要素。
                 * @return 各要素を対応する値へ変換した結果。
                 */
                panel => ({ element: panel.div, inert: panel.div.inert }));
        for (const { element } of this.panels) element.inert = true;
        window.addEventListener("resize",
            /**
             * @brief 表示や事前対応の変更時に、結果と追加指定の待機を取り消す。
             */
            () => this.invalidateMatching(), {signal});
    }

    /**
     * @brief 保持していた図形の表示モードへ戻し、両画面の再描画を要求する。
     */
    private restoreModes(): void {
        for (const [shape, mode] of this.modes) if (shape.env.idMap.get(shape.id) === shape) shape.setMode(mode);
        for (const env of [this.drawingEnv, this.preview.env]) if (env.view) env.view.dirty = true;
    }

    /**
     * @brief 対応選択のイベントと一時ツールを解除し、元の表示モードへ戻す。
     */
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

    /**
     * @brief 保留中の対象と対応済みの図形を両画面で強調し、説明を更新する。
     */
    private updateSelection(): void {
        this.restoreModes();
        /**
         * @brief 所属環境のIDから対応対象の図形を探し、指定の強調モードを適用する。
         * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
         * @param id 対象を識別するID。
         * @param mode 図形の選択・強調表示の状態。
         */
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

    /**
     * @brief 対応選択中なら照合を無効化し、定理側の選択を更新する。
     * @param target 対応指定の対象となる図形と種別。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    selectTheoremTarget(target: TheoremCorrespondenceTarget): boolean {
        if (!this.isSelecting) return false;
        this.invalidateMatching();
        this.error = undefined;
        const accepted = this.state.selectTheorem(target); this.updateSelection(); return accepted;
    }
    /**
     * @brief 対応選択中なら照合を無効化し、作図側との組を確定する。
     * @param target 対応指定の対象となる図形と種別。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    selectDrawingTarget(target: TheoremCorrespondenceTarget): boolean {
        if (!this.isSelecting) return false;
        this.invalidateMatching();
        this.error = undefined;
        const accepted = this.state.selectDrawing(target); this.updateSelection(); return accepted;
    }
    /**
     * @brief 指定した定理要素の対応を外し、照合結果と表示を更新する。
     * @param theoremId 定理側の図形ID。
     */
    removeCorrespondence(theoremId: string): void { this.invalidateMatching(); this.state.remove(theoremId); this.updateSelection(); }
    /**
     * @brief 対応をすべて解除し、照合結果と表示を更新する。
     */
    clearCorrespondences(): void { this.invalidateMatching(); this.state.clear(); this.updateSelection(); }
    /**
     * @brief プレビューと対応選択を終了して一覧を閉じる。
     */
    closeList(): void { this.closePreview(); this.listDialog.close(); }
    /**
     * @brief 照合・非同期読込・選択を無効化し、プレビューを隠して通常作図へ戻る。
     */
    closePreview(): void {
        this.invalidateMatching();
        this.loadGeneration++; this.loading = false;
        this.detachSelection(); this.state.clearPending(); this.preview.hide();
        if (!this.drawingEnv.disposed) this.drawingEnv.activate();
    }
    /**
     * @brief 作図の読込・消去では古い対応先IDを保持しない。
     */
    reset(): void { this.closeList(); this.state.clear(); this.document = undefined; this.error = undefined; }
    /**
     * @brief 制御状態を終了し、照合表示・一覧・プレビューの資源を解放する。
     */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true; this.reset(); this.matchingPresenter.dispose(); this.listDialog.dispose(); this.preview.dispose();
    }
}

/**
 * @brief 定理一覧を開くボタンを生成し、失敗は画面へ通知する。
 * @param controller 操作対象の定理画面を管理する制御器。
 * @return 生成または取得したボタン部品。
 */
export function createTheoremListButton(controller: TheoremBrowserController): Button {
    return $button({ text: "定理一覧", icon: 8, title: "保存済み定理の一覧を開く",
        /**
         * @brief 保存済み定理の一覧を開く操作を処理する。
         */
        click: async () => {
        try { await controller.openList(); }
        catch (error) { alert(error instanceof Error ? error.message : String(error)); }
    } });
}
