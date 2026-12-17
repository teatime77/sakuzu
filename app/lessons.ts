/**
 * @file app/lessons.ts
 * @brief ローカル教材の読込・関連図・選択再生・全教材再生を担当する。
 * 教材はpublic/movie/all-kyozai.json、関連図の描画器はpublic/vendor/viz-standalone.jsを使う。
 * 再生の排他と停止はplayback-control.tsへ委譲し、main.tsから起動する。
 */
import { msg, PlayMode, TT } from "@i18n";
import { getShapesText, loadOperationsJSON, loadShapesJSON, playBack, reasonToDoc, type Env } from "@plane";
import { isPlaying, runPlayback, stop } from "./playback-control";
import { makeLanguageButtons } from "./language-settings";
import { setButtonIcon } from "@layout";

/**
 * @brief 教材JSONから読む操作の最小の共通属性。
 */
interface RecordedOperation {
    /**
     * @brief 操作JSONの種類を識別する文字列。
     */
    op: string;
    /**
     * @brief 対象が保持する値。
     */
    value?: unknown;
}

/**
 * @brief 名前・ID・操作記録を持つ一つのローカル教材。
 */
interface Lesson {
    /**
     * @brief 参照や識別に用いるID。
     */
    id: number;
    /**
     * @brief 対象を識別・表示する名前。
     */
    name: string;
    /**
     * @brief この対象を含む親への参照。
     */
    parent: {
        /**
         * @brief 参照や識別に用いるID。
         */
        id: number } | null;
    /**
     * @brief 作図の入力を順に並べた操作記録。
     */
    operations: RecordedOperation[];
}

/**
 * @brief 教材JSONの形式名・版と教材一覧。
 */
interface LessonCollection {
    /**
     * @brief 文書や値の種類を識別する情報。
     */
    type: string;
    /**
     * @brief 保存データの形式の版。
     */
    version: number;
    /**
     * @brief IDと操作記録を持つ教材の一覧。
     */
    docs: Lesson[];
}

/**
 * @brief 関連教材から対象教材へ向かう矢印。
 */
interface LessonEdge {
    /**
     * @brief 矢印の参照元となる教材ID。
     */
    src: number;
    /**
     * @brief 矢印の到着先となる教材ID。
     */
    dst: number;
}

/**
 * @brief DOTのグラフ文字列をSVG要素へ変換する描画器の契約。
 */
interface VizEngine {
    /**
     * @brief DOT文字列をSVG要素へ変換する。
     * @param dot 教材の関連図を表すDOT文字列。
     * @return 関連図を描画したSVG要素。
     */
    renderSVGElement(dot: string): SVGSVGElement;
}

/**
 * @brief ローカルに読み込んだVizライブラリーの生成API。
 */
declare const Viz: {
    /**
     * @brief Vizの初期化を待ち、グラフの描画器を返す。
     * @return 非同期処理の完了時に得られる、Vizの初期化を待ち、グラフの描画器。
     */
    instance(): Promise<VizEngine>;
};

/**
 * @brief movie/ts/flow.tsのfetchAllDataに対応する、ローカルファイルだけの読込境界。
 * @details public/movie/all-kyozai.jsonからversion 3以降の操作列を読み込む。クラウドへの接続は行わない。
 * @return 非同期処理の完了時に得られる、ローカルから読み込んだ教材の集合。
 */
async function fetchAllData(): Promise<LessonCollection> {
    const response = await fetch(new URL("../movie/all-kyozai.json", location.href));
    if (!response.ok) {
        throw new Error(`教材の読込に失敗しました (${response.status})。`);
    }
    const data = await response.json() as LessonCollection;
    if (data == null || !Number.isFinite(data.version) || data.version < 3 || !Array.isArray(data.docs)
        || !data.docs.every(
            /**
             * @brief 各要素が共通条件を満たすかを判定する。
             * @param doc 操作履歴と名前を持つ教材。
             * @return 各要素が共通条件を満たすかを表す真偽値。
             */
            doc => doc != null && Number.isFinite(doc.id)
            && typeof doc.name === "string" && Array.isArray(doc.operations))) {
        throw new Error("教材JSONはversion 3以降のdocs配列である必要があります。");
    }
    if (new Set(data.docs.map(
        /**
         * @brief 参照や識別に用いるIDを取り出す。
         * @param doc 操作履歴と名前を持つ教材。
         * @return 計算または取得した数値。
         */
        doc => doc.id)).size !== data.docs.length) {
        throw new Error("教材IDが重複しています。");
    }
    return data;
}

/**
 * @brief ローカル教材一覧と関連図を表示し、単独・連続再生を制御する。
 */
export class LessonBrowser {
    /**
     * @brief IDと操作記録を持つ教材の一覧。
     */
    private docs: Lesson[] = [];
    /**
     * @brief 関連教材の組をキーにした矢印の対応表。
     */
    private edges = new Map<string, LessonEdge>();
    /**
     * @brief 非同期で初期化するグラフ描画器。
     */
    private renderer: Promise<VizEngine> | undefined;
    /**
     * @brief 後から終わった古い描画を破棄するための世代番号。
     */
    private renderGeneration = 0;
    /**
     * @brief 教材の操作と関連図をまとめる表示領域。
     */
    private readonly panel = document.createElement("section");
    /**
     * @brief Vizで生成した教材関連図を取り付ける表示先。
     */
    private readonly map = document.createElement("div");
    /**
     * @brief 操作の進行や状態を知らせる表示要素。
     */
    private readonly status = document.createElement("span");
    /**
     * @brief 教材の再生操作と進捗を表示する領域。
     */
    private readonly playbackBar = document.createElement("div");
    /**
     * @brief 教材再生の進行を知らせる表示先。
     */
    private readonly progress = document.createElement("span");

    /**
     * @brief LessonBrowserの初期状態を、定義に必要な引数と参照から設定する。
     * @param env この対象が所属する作図環境。
     * @param reportError 教材の読込・再生の失敗を呼出元へ通知する処理。
     */
    constructor(
        /**
         * @brief この対象が所属する作図環境。
         */
         private readonly env: Env,
        /**
         * @brief 教材の読込・再生の失敗を呼出元へ通知する処理。
         */
         private readonly reportError:
        /**
         * @brief 呼出元から値を受け取る関数の型を定義する。
         * @param error 通知する例外またはエラー値。
         */
        (error: unknown) => void) {
        this.panel.className = "lesson-browser";
        this.panel.setAttribute("aria-label", "教材の関連図");
        this.panel.hidden = true;
        const toolbar = document.createElement("div");
        toolbar.className = "lesson-toolbar";
        const heading = document.createElement("h1");
        heading.textContent = "教材の関連図";
        toolbar.append(heading,
            this.button(18, "全教材を通常モードで順に再生する",
                /**
                 * @brief 呼出先から渡された値に応じて処理を実行する。
                 */
                async () => {
                await this.playAllGraph(PlayMode.normal);
            }),
            this.button(19, "全教材を早送りモードで順に再生する",
                /**
                 * @brief 呼出先から渡された値に応じて処理を実行する。
                 */
                async () => {
                await this.playAllGraph(PlayMode.fastForward);
            }),
            this.button(20, "教材の再生・読み上げと次の教材への進行を停止する",
                /**
                 * @brief 呼出先から渡された値に応じて処理を実行する。
                 */
                async () => {
                stop(this.env);
            }),
            this.button(21, "教材グラフを閉じて作図画面を表示する",
                /**
                 * @brief 呼出先から渡された値に応じて処理を実行する。
                 */
                async () => {
                this.hide();
            }),
            ...makeLanguageButtons(false).map(
                /**
                 * @brief 操作を受け付けるbutton要素を取り出す。
                 * @param button イベントを取り付ける操作要素。
                 * @return 生成または取得したbutton要素。
                 */
                button => button.button));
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
            this.button(20, "教材の再生・読み上げと次の教材への進行を停止する",
                /**
                 * @brief 呼出先から渡された値に応じて処理を実行する。
                 */
                async () => {
                stop(this.env);
            }),
            this.button(22, "再生を停止して教材グラフへ戻る",
                /**
                 * @brief 呼出先から渡された値に応じて処理を実行する。
                 */
                async () => {
                this.show();
            }),
            ...makeLanguageButtons(false).map(
                /**
                 * @brief 操作を受け付けるbutton要素を取り出す。
                 * @param button イベントを取り付ける操作要素。
                 * @return 生成または取得したbutton要素。
                 */
                button => button.button));
        document.body.append(this.playbackBar);
    }

    /**
     * @brief 指定した説明・番号画像・クリック操作を持つ教材画面のボタンを生成する。
     * @param icon ツール画像を指定するアイコン番号。
     * @param description 対象を説明する文字列。
     * @param action 実行する処理。
     * @return 生成または取得したbutton要素。
     */
    private button(icon: number, description: string, action:
        /**
         * @brief 呼出元から値を受け取る関数の型を定義する。
         */
        () => Promise<void>): HTMLButtonElement {
        const button = document.createElement("button");
        button.type = "button";
        setButtonIcon(button, icon, description);
        button.addEventListener("click",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             */
            () => {
            void action().catch(
                /**
                 * @brief 非同期処理の失敗を受け取って処理する。
                 * @param error 通知する例外またはエラー値。
                 */
                error => {
                this.show();
                this.status.textContent = "教材の処理を完了できませんでした。";
                this.reportError(error);
            });
        });
        return button;
    }

    /**
     * @brief 作図・再生が初期化された後に呼ぶ。教材の読込中から関連図の画面を表示する。
     */
    async load(): Promise<void> {
        this.show();
        this.status.textContent = "教材を読み込んでいます。";
        try {
            const data = await fetchAllData();
            this.docs = data.docs;
            for (const doc of this.docs) {
                const reasons = doc.operations.filter(
                    /**
                     * @brief 抽出条件を満たす要素を判定する。
                     * @param operation 実行または記録する操作。
                     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                     */
                    operation => operation != null
                    && operation.op === "enum" && typeof operation.value === "number")
                    .map(
                        /**
                         * @brief 各要素を対応する値へ変換する。
                         * @param operation 実行または記録する操作。
                         * @return 計算または取得した数値。
                         */
                        operation => operation.value as number);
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

    /**
     * @brief 再生を止めてグラフへ戻る。現在の処理が戻る前の別教材の開始は拒否される。
     */
    show(): void {
        if (isPlaying()) {
            stop(this.env);
        }
        this.panel.hidden = false;
        this.playbackBar.hidden = true;
    }

    /**
     * @brief 対象を画面から非表示にする。
     */
    private hide(): void {
        this.panel.hidden = true;
    }

    /**
     * @brief 一教材への矢印を、実際に使用した理由に対応する関連教材へ置き換える。
     * @details 再生完了後のenv.usedReasonsを使い、その教材への辺だけを実際に使用した理由の関係へ置き換える。
     * @param docId 対象教材のID。
     * @param reasons 教材間の参照に使用した理由番号。
     */
    private replaceEdges(docId: number, reasons: Iterable<number>): void {
        for (const [key, edge] of this.edges) {
            if (edge.dst === docId) {
                this.edges.delete(key);
            }
        }
        for (const reason of reasons) {
            const source = reasonToDoc.get(reason);
            if (source !== undefined && this.docs.some(
                /**
                 * @brief 条件に一致する要素があるかを判定する。
                 * @param doc 操作履歴と名前を持つ教材。
                 * @return 条件に一致する要素があるかを表す真偽値。
                 */
                doc => doc.id === source)) {
                this.edges.set(`${source}:${docId}`, { src: source, dst: docId });
            }
        }
    }

    /**
     * @brief 元のGraph.makeVizと同じVizのDOT→SVGを使い、DB・編集メニュー・画像取得を含めない。
     * @details 元のグラフ・セクション・サムネイルを含まない教材JSONでは、enum操作とreasonToDocから理由の参照を作る。
     * @details この参照関係は数学的な証明済み状態を表さない。
     */
    private async makeViz(): Promise<void> {
        const generation = ++this.renderGeneration;
        const nodes = this.docs.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param doc 操作履歴と名前を持つ教材。
             * @return 生成または取得した文字列。
             */
            doc => {
            return `b${doc.id} [id="lesson-${doc.id}", label="", tooltip=${JSON.stringify(TT(doc.name))}];`;
        });
        const edges = Array.from(this.edges.values()).map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param edge コールバックに渡された対象の要素。
             * @return 生成または取得した文字列。
             */
            edge => `b${edge.src} -> b${edge.dst};`);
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
            const x = Math.min(...coordinates.filter(
                /**
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param _ 処理対象の数値または添字。
                 * @param index 対象要素の添字。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                (_, index) => index % 2 === 0));
            const y = Math.min(...coordinates.filter(
                /**
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param _ 処理対象の数値または添字。
                 * @param index 対象要素の添字。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                (_, index) => index % 2 === 1));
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
            /**
             * @brief 教材の単独再生を開始し、失敗時は一覧へ戻って教材名と原因を通知する。
             */
            const play = () => {
                void this.playDoc(doc).catch(
                    /**
                     * @brief 非同期処理の失敗を受け取って処理する。
                     * @param error 通知する例外またはエラー値。
                     */
                    error => {
                    this.show();
                    this.status.textContent = `教材「${TT(doc.name)}」の再生に失敗しました。`;
                    this.reportError(error);
                });
            };
            node.addEventListener("click", play);
            node.addEventListener("keydown",
                /**
                 * @brief 通知されたイベントに応じて画面または状態を更新する。
                 * @param event 操作位置や入力内容を持つイベント。
                 */
                event => {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    play();
                }
            });
        }
        this.map.replaceChildren(svg);
    }

    /**
     * @brief movieのローカル教材読込に対応。本文を再読込し、指定モードで一度だけ再生する。
     * @param doc 操作履歴と名前を持つ教材。
     * @param mode 読み上げや待機を制御する再生モード。
     * @param shouldStop 対象環境の破棄や停止要求を判定する処理。
     */
    private async loadOperationsAndPlay(doc: Lesson, mode: PlayMode, shouldStop:
        /**
         * @brief 呼出元から値を受け取る関数の型を定義する。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        () => boolean): Promise<void> {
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

    /**
     * @brief 再生中でなければ教材を表示し、単独再生の完了・中止を進捗欄へ反映する。
     * @param doc 操作履歴と名前を持つ教材。
     */
    private async playDoc(doc: Lesson): Promise<void> {
        if (isPlaying()) {
            return;
        }
        this.hide();
        this.playbackBar.hidden = false;
        const completed = await runPlayback(this.env,
            /**
             * @brief 呼出先から渡された値に応じて処理を実行する。
             * @param shouldStop 対象環境の破棄や停止要求を判定する処理。
             */
            async shouldStop => {
            await this.loadOperationsAndPlay(doc, PlayMode.normal, shouldStop);
        });
        this.progress.textContent = `${completed ? "再生終了" : "停止"}：${TT(doc.name)}`;
        await this.makeViz();
    }

    /**
     * @brief 各教材の再生後にプロパティJSONへ保存・復元して描画し、完了または停止後に関連図を表示する。
     * @details 教材はJSONの並び順で再生する。Stopは現在の再生だけでなく次の教材への進行も停止する。
     * @param mode 読み上げや待機を制御する再生モード。
     */
    private async playAllGraph(mode: PlayMode): Promise<void> {
        if (isPlaying() || this.docs.length === 0) {
            return;
        }
        this.hide();
        this.playbackBar.hidden = false;
        let count = 0;
        try {
            const completed = await runPlayback(this.env,
                /**
                 * @brief 呼出先から渡された値に応じて処理を実行する。
                 * @param shouldStop 対象環境の破棄や停止要求を判定する処理。
                 */
                async shouldStop => {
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
                    await new Promise<void>(
                        /**
                         * @brief 非同期処理を開始し、完了または失敗をPromiseへ通知する。
                         * @param resolve コールバックに渡された対象の要素。
                         */
                        resolve => {
                        window.requestAnimationFrame(
                            /**
                             * @brief 次の描画タイミングで表示を更新する。
                             * @return 計算または取得した数値。
                             */
                            () => window.requestAnimationFrame(
                            /**
                             * @brief 次の描画タイミングで表示を更新する。
                             */
                            () => resolve()));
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
