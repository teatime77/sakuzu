/**
 * ローカル教材の読込・関連図・選択再生・全教材再生を担当する。
 * public/movie/all-kyozai.jsonはuroaの公開教材をコピーしたversion 3の操作列。
 * GraphvizのVizはpublic/vendor/viz-standalone.jsから読み、クラウドへ接続しない。
 * main.tsは初期化後にload()を呼ぶ。再生の排他と停止はplayback-control.tsが担当する。
 *
 * JSONには元のグラフ・セクション・サムネイルが含まれない。そのため起動時の辺は
 * enum操作とplaneのreasonToDocから作る「理由の参照」とし、数学的証明とはしない。
 * 再生完了後はthis.env.usedReasonsから、その教材への辺だけを実使用の関係に置き換える。
 * 全教材はJSONの並び順で再生する。Stopは次の教材への進行も止める。
 */
import { msg, PlayMode, TT } from "@i18n";
import { getShapesText, loadOperationsJSON, loadShapesJSON, playBack, reasonToDoc, type Env } from "@plane";
import { isPlaying, runPlayback, stop } from "./playback-control";
import { makeLanguageButtons } from "./language-settings";
import { setButtonIcon } from "@layout";

interface RecordedOperation {
    op: string;
    value?: unknown;
}

interface Lesson {
    id: number;
    name: string;
    parent: { id: number } | null;
    operations: RecordedOperation[];
}

interface LessonCollection {
    type: string;
    version: number;
    docs: Lesson[];
}

interface LessonEdge {
    src: number;
    dst: number;
}

interface VizEngine {
    renderSVGElement(dot: string): SVGSVGElement;
}

declare const Viz: {
    instance(): Promise<VizEngine>;
};

/** movie/ts/flow.tsのfetchAllDataに対応する、ローカルファイルだけの読込境界。 */
async function fetchAllData(): Promise<LessonCollection> {
    const response = await fetch(new URL("../movie/all-kyozai.json", location.href));
    if (!response.ok) {
        throw new Error(`教材の読込に失敗しました (${response.status})。`);
    }
    const data = await response.json() as LessonCollection;
    if (data == null || !Number.isFinite(data.version) || data.version < 3 || !Array.isArray(data.docs)
        || !data.docs.every(doc => doc != null && Number.isFinite(doc.id)
            && typeof doc.name === "string" && Array.isArray(doc.operations))) {
        throw new Error("教材JSONはversion 3以降のdocs配列である必要があります。");
    }
    if (new Set(data.docs.map(doc => doc.id)).size !== data.docs.length) {
        throw new Error("教材IDが重複しています。");
    }
    return data;
}

export class LessonBrowser {
    private docs: Lesson[] = [];
    private edges = new Map<string, LessonEdge>();
    private renderer: Promise<VizEngine> | undefined;
    private renderGeneration = 0;
    private readonly panel = document.createElement("section");
    private readonly map = document.createElement("div");
    private readonly status = document.createElement("span");
    private readonly playbackBar = document.createElement("div");
    private readonly progress = document.createElement("span");

    constructor(private readonly env: Env, private readonly reportError: (error: unknown) => void) {
        this.panel.className = "lesson-browser";
        this.panel.setAttribute("aria-label", "教材の関連図");
        this.panel.hidden = true;
        const toolbar = document.createElement("div");
        toolbar.className = "lesson-toolbar";
        const heading = document.createElement("h1");
        heading.textContent = "教材の関連図";
        toolbar.append(heading,
            this.button(18, "全教材を通常モードで順に再生する", async () => {
                await this.playAllGraph(PlayMode.normal);
            }),
            this.button(19, "全教材を早送りモードで順に再生する", async () => {
                await this.playAllGraph(PlayMode.fastForward);
            }),
            this.button(20, "教材の再生・読み上げと次の教材への進行を停止する", async () => {
                stop(this.env);
            }),
            this.button(21, "教材グラフを閉じて作図画面を表示する", async () => {
                this.hide();
            }),
            ...makeLanguageButtons(false).map(button => button.button));
        this.status.setAttribute("role", "status");
        const legend = document.createElement("p");
        legend.textContent = "教材をクリックすると再生します。矢印は理由の参照を表し、再生後に使用した理由で更新します。";
        this.map.className = "lesson-map";
        this.panel.append(toolbar, this.status, legend, this.map);
        document.body.append(this.panel);

        this.playbackBar.className = "lesson-playback-bar";
        this.playbackBar.hidden = true;
        this.progress.setAttribute("role", "status");
        this.playbackBar.append(this.progress,
            this.button(20, "教材の再生・読み上げと次の教材への進行を停止する", async () => {
                stop(this.env);
            }),
            this.button(22, "再生を停止して教材グラフへ戻る", async () => {
                this.show();
            }),
            ...makeLanguageButtons(false).map(button => button.button));
        document.body.append(this.playbackBar);
    }

    private button(icon: number, description: string, action: () => Promise<void>): HTMLButtonElement {
        const button = document.createElement("button");
        button.type = "button";
        setButtonIcon(button, icon, description);
        button.addEventListener("click", () => {
            void action().catch(error => {
                this.show();
                this.status.textContent = "教材の処理を完了できませんでした。";
                this.reportError(error);
            });
        });
        return button;
    }

    /** 作図・再生が初期化された後に呼ぶ。教材の読込中から関連図の画面を表示する。 */
    async load(): Promise<void> {
        this.show();
        this.status.textContent = "教材を読み込んでいます。";
        try {
            const data = await fetchAllData();
            this.docs = data.docs;
            for (const doc of this.docs) {
                const reasons = doc.operations.filter(operation => operation != null
                    && operation.op === "enum" && typeof operation.value === "number")
                    .map(operation => operation.value as number);
                this.replaceEdges(doc.id, reasons);
            }
            await this.makeViz();
            this.status.textContent = `${this.docs.length}件の教材`;
        }
        catch (error) {
            this.status.textContent = "教材の関連図を読み込めませんでした。作図画面は利用できます。";
            throw error;
        }
    }

    /** 再生を止めてグラフへ戻る。現在の処理が戻る前の別教材の開始は拒否される。 */
    show(): void {
        if (isPlaying()) {
            stop(this.env);
        }
        this.panel.hidden = false;
        this.playbackBar.hidden = true;
    }

    private hide(): void {
        this.panel.hidden = true;
    }

    private replaceEdges(docId: number, reasons: Iterable<number>): void {
        for (const [key, edge] of this.edges) {
            if (edge.dst === docId) {
                this.edges.delete(key);
            }
        }
        for (const reason of reasons) {
            const source = reasonToDoc.get(reason);
            if (source !== undefined && this.docs.some(doc => doc.id === source)) {
                this.edges.set(`${source}:${docId}`, { src: source, dst: docId });
            }
        }
    }

    /** 元のGraph.makeVizと同じVizのDOT→SVGを使い、DB・編集メニュー・画像取得を含めない。 */
    private async makeViz(): Promise<void> {
        const generation = ++this.renderGeneration;
        const nodes = this.docs.map(doc => {
            return `b${doc.id} [id="lesson-${doc.id}", label="", tooltip=${JSON.stringify(TT(doc.name))}];`;
        });
        const edges = Array.from(this.edges.values()).map(edge => `b${edge.src} -> b${edge.dst};`);
        const dot = `digraph lessons {
            graph [rankdir="TB", charset="UTF-8", bgcolor="white", nodesep=0.055556, ranksep=0.055556];
            node [shape="box", fixedsize=true, width=0.777778, height=0.777778, margin=0];
            ${nodes.join("\n")}
            ${edges.join("\n")}
        }`;
        this.renderer ??= Viz.instance();
        const renderer = await this.renderer;
        const svg = renderer.renderSVGElement(dot);
        // Graphvizのpt指定をpxに揃え、SVG内の56単位を画面の56pxにする。
        svg.setAttribute("width", `${svg.viewBox.baseVal.width}px`);
        svg.setAttribute("height", `${svg.viewBox.baseVal.height}px`);
        if (generation !== this.renderGeneration) {
            return;
        }
        for (const doc of this.docs) {
            const node = svg.querySelector<SVGGElement>(`[id="lesson-${doc.id}"]`);
            if (node === null) {
                continue;
            }
            node.setAttribute("role", "button");
            node.setAttribute("tabindex", "0");
            node.setAttribute("aria-label", TT(doc.name));
            node.style.cursor = "pointer";
            // ノードの配置とイベントは維持し、描画部分だけを56pxのアイコンにする。
            const outline = node.querySelector("polygon")!;
            const coordinates = outline.getAttribute("points")!.trim().split(/[\s,]+/).map(Number);
            const x = Math.min(...coordinates.filter((_, index) => index % 2 === 0));
            const y = Math.min(...coordinates.filter((_, index) => index % 2 === 1));
            const foreignObject = document.createElementNS("http://www.w3.org/2000/svg", "foreignObject");
            foreignObject.setAttribute("x", String(x));
            foreignObject.setAttribute("y", String(y));
            foreignObject.setAttribute("width", "56");
            foreignObject.setAttribute("height", "56");
            const icon = document.createElement("div");
            setButtonIcon(icon, 23, `教材「${TT(doc.name)}」を再生する`);
            foreignObject.append(icon);
            const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
            title.textContent = icon.title;
            node.replaceChildren(title, foreignObject);
            const play = () => {
                void this.playDoc(doc).catch(error => {
                    this.show();
                    this.status.textContent = `教材「${TT(doc.name)}」の再生に失敗しました。`;
                    this.reportError(error);
                });
            };
            node.addEventListener("click", play);
            node.addEventListener("keydown", event => {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    play();
                }
            });
        }
        this.map.replaceChildren(svg);
    }

    /** movieのローカル教材読込に対応。本文を再読込し、指定モードで一度だけ再生する。 */
    private async loadOperationsAndPlay(doc: Lesson, mode: PlayMode, shouldStop: () => boolean): Promise<void> {
        const operations = await loadOperationsJSON(this.env, { version: 3, operations: doc.operations });
        if (shouldStop()) {
            return;
        }
        for (const operation of operations) {
            this.env.view.addOperation(operation);
        }
        this.env.playback.PlayBack__startIndex = NaN;
        this.env.usedReasons.clear();
        this.progress.textContent = `再生中：${TT(doc.name)}`;
        document.title = `sakuzu — ${TT(doc.name)}`;
        await playBack(this.env, mode);
        if (!shouldStop()) {
            this.replaceEdges(doc.id, this.env.usedReasons);
        }
    }

    private async playDoc(doc: Lesson): Promise<void> {
        if (isPlaying()) {
            return;
        }
        this.hide();
        this.playbackBar.hidden = false;
        const completed = await runPlayback(this.env, async shouldStop => {
            await this.loadOperationsAndPlay(doc, PlayMode.normal, shouldStop);
        });
        this.progress.textContent = `${completed ? "再生終了" : "停止"}：${TT(doc.name)}`;
        await this.makeViz();
    }

    /** 各教材の再生後にプロパティJSONへ保存・復元して描画し、完了または停止後に関連図を表示する。 */
    private async playAllGraph(mode: PlayMode): Promise<void> {
        if (isPlaying() || this.docs.length === 0) {
            return;
        }
        this.hide();
        this.playbackBar.hidden = false;
        let count = 0;
        try {
            const completed = await runPlayback(this.env, async shouldStop => {
                for (const doc of this.docs) {
                    if (shouldStop()) {
                        return;
                    }
                    await this.loadOperationsAndPlay(doc, mode, shouldStop);
                    if (shouldStop()) {
                        return;
                    }
                    this.progress.textContent = `図形JSONの保存・復元中：${TT(doc.name)}`;
                    try {
                        const shapesJSON = getShapesText(this.env);
                        await loadShapesJSON(this.env, JSON.parse(shapesJSON));
                    }
                    catch (error) {
                        // throw new Error(`教材 ${doc.id}「${TT(doc.name)}」の図形JSON保存・復元に失敗しました。${error instanceof Error ? error.message : String(error)}`, {cause: error});
                        msg(`教材 ${doc.id}「${TT(doc.name)}」の図形JSON保存・復元に失敗しました。${error instanceof Error ? error.message : String(error)} cause: ${error}`);
                        continue;
                    }
                    if (shouldStop()) {
                        return;
                    }
                    this.env.view.dirty = true;
                    this.progress.textContent = `図形JSONから復元：${TT(doc.name)}`;
                    // drawShapes()は呼ばず既存の描画ループを使う。描画したフレームの表示後に次へ進む。
                    await new Promise<void>(resolve => {
                        window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
                    });
                    if (shouldStop()) {
                        return;
                    }
                    count++;
                }
            });
            this.status.textContent = `${completed ? "全教材の再生終了" : "停止"}：${count}/${this.docs.length}件`;
        }
        finally {
            this.show();
            await this.makeViz();
        }
    }
}
