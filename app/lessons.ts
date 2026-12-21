/**
 * @file app/lessons.ts
 * @brief ローカル教材を読み込み、理由の参照関係を関連図として表示して教材を再生する。
 */
import { PlayMode, TT } from "@i18n";
import { loadOperationsJSON, playBack, reasonToDoc, type Env } from "@plane";
import { isPlaying, runPlayback, stop } from "./playback-control";
import { makeLanguageButtons } from "./language-settings";

/**
 * @brief 教材内で参照する操作の最小形式を表す。
 */
interface RecordedOperation {
    /**
     * @brief 保存する操作の種類。
     */
    op: string;
    /**
     * @brief 保持または設定する値。
     */
    value?: unknown;
}

/**
 * @brief 識別子と操作列を持つ教材を表す。
 */
interface Lesson {
    /**
     * @brief 対象を識別するID。
     */
    id: number;
    /**
     * @brief 対象の名前。
     */
    name: string;
    /**
     * @brief 所属する親要素。
     */
    parent: {
        /**
         * @brief 対象を識別するID。
         */
        id: number } | null;
    /**
     * @brief 順番に記録した操作列。
     */
    operations: RecordedOperation[];
}

/**
 * @brief 教材JSONの外形を表す。
 */
interface LessonCollection {
    /**
     * @brief データの種類。
     */
    type: string;
    /**
     * @brief データ形式の版。
     */
    version: number;
    /**
     * @brief 収録する教材の配列。
     */
    docs: Lesson[];
}

/**
 * @brief 理由の参照元と参照先の教材を表す。
 */
interface LessonEdge {
    /**
     * @brief 参照辺の起点となる教材ID。
     */
    src: number;
    /**
     * @brief 参照辺の終点となる教材ID。
     */
    dst: number;
}

/**
 * @brief DOTをSVGへ変換する接続契約を表す。
 */
interface VizEngine {
    /**
     * @brief DOT形式の関連図をSVG要素へ変換する。
     * @param dot 関連図を表すDOT形式の文字列。
     * @return 取得・生成したDOM要素。
     */
    renderSVGElement(dot: string): SVGSVGElement;
}

/**
 * @brief 同梱のViz.jsが公開するSVG変換エンジン。
 */
declare const Viz: {
    /**
     * @brief SVG変換エンジンを非同期で取得する。
     * @return 取得・生成したDOTをSVGへ変換する接続契約。非同期の完了時に返す。
     */
    instance(): Promise<VizEngine>;
};

/**
 * @brief ローカル教材JSONを取得し、教材一覧の外形とIDの重複を検査する。
 * @return 取得・生成した教材JSONの外形。非同期の完了時に返す。
 * @details version 3以上の教材一覧を扱う。docs配列と教材IDの重複を検査する。各操作の復元はoperation.tsへ委ねる。
 * @details movie/ts/flow.tsのfetchAllDataに対応する、ローカルファイルだけの読込境界。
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
             * @brief すべての要素に要求する条件を判定する。
             * @param doc 対象の教材。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            doc => doc != null && Number.isFinite(doc.id)
            && typeof doc.name === "string" && Array.isArray(doc.operations))) {
        throw new Error("教材JSONはversion 3以降のdocs配列である必要があります。");
    }
    if (new Set(data.docs.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param doc 対象の教材。
         * @return 取得・生成した数値。
         */
        doc => doc.id)).size !== data.docs.length) {
        throw new Error("教材IDが重複しています。");
    }
    return data;
}

/**
 * @brief 教材名を単語境界で折り返して関連図のラベルにする。
 * @param title 部品に表示する名前。
 * @return 取得・生成した文字列。
 * @details Graphvizへ渡すラベルを単語の境界で折り返す。引用符等はDOT生成時にエスケープする。
 */
function wrapTitle(title: string): string {
    const lines: string[] = [];
    let line = "";
    for (const word of title.split(/\s+/)) {
        if (line.length > 0 && line.length + word.length > 34) {
            lines.push(line);
            line = "";
        }
        line += (line.length > 0 ? " " : "") + word;
    }
    lines.push(line);
    return lines.join("\n");
}

/**
 * @brief 教材の一覧・関連図・選択再生を表す。
 */
export class LessonBrowser {
    /**
     * @brief 収録する教材の配列。
     */
    private docs: Lesson[] = [];
    /**
     * @brief 教材間の理由参照を表す辺。
     */
    private edges = new Map<string, LessonEdge>();
    /**
     * @brief DOTからSVGへ変換するエンジン。
     */
    private renderer: Promise<VizEngine> | undefined;
    /**
     * @brief 古い描画結果の反映を防ぐ世代番号。
     */
    private renderGeneration = 0;
    /**
     * @brief 教材操作を配置する領域。
     */
    private readonly panel = document.createElement("section");
    /**
     * @brief 関連図の表示領域。
     */
    private readonly map = document.createElement("div");
    /**
     * @brief 教材読込・再生状況の表示。
     */
    private readonly status = document.createElement("span");
    /**
     * @brief 再生ボタンをまとめる領域。
     */
    private readonly playbackBar = document.createElement("div");
    /**
     * @brief 教材の再生進行状況。
     */
    private readonly progress = document.createElement("span");

    /**
     * @brief 教材の一覧・関連図・選択再生を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param reportError 失敗を画面へ通知する処理。
     */
    constructor(private readonly env: Env, private readonly reportError:
        /**
         * @brief 呼出側から渡す処理の入出力を定める。
         * @param error 通知する例外。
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
            this.button("全教材を再生",
                /**
                 * @brief this.buttonからの呼出しに応じて対象の状態を更新する。
                 */
                async () => {
                await this.playAllGraph(PlayMode.normal);
            }),
            this.button("全教材を早送り",
                /**
                 * @brief this.buttonからの呼出しに応じて対象の状態を更新する。
                 */
                async () => {
                await this.playAllGraph(PlayMode.fastForward);
            }),
            this.button("停止",
                /**
                 * @brief this.buttonからの呼出しに応じて対象の状態を更新する。
                 */
                async () => {
                stop(this.env);
            }),
            this.button("作図画面へ",
                /**
                 * @brief this.buttonからの呼出しに応じて対象の状態を更新する。
                 */
                async () => {
                this.hide();
            }),
            ...makeLanguageButtons(false).map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param button 操作を受け付けるボタン。
                 * @return 取得・生成したDOM要素。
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
            this.button("停止",
                /**
                 * @brief this.buttonからの呼出しに応じて対象の状態を更新する。
                 */
                async () => {
                stop(this.env);
            }),
            this.button("教材グラフへ戻る",
                /**
                 * @brief this.buttonからの呼出しに応じて対象の状態を更新する。
                 */
                async () => {
                this.show();
            }),
            ...makeLanguageButtons(false).map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param button 操作を受け付けるボタン。
                 * @return 取得・生成したDOM要素。
                 */
                button => button.button));
        document.body.append(this.playbackBar);
    }

    /**
     * @brief 教材操作用のボタンを生成し、失敗を画面へ通知する。
     * @param text 表示・解析・読み上げに使う文字列。
     * @param action 操作時に実行する処理。
     * @return 取得・生成したDOM要素。
     */
    private button(text: string, action:
        /**
         * @brief 呼出側から渡す処理の入出力を定める。
         */
        () => Promise<void>): HTMLButtonElement {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = text;
        button.addEventListener("click",
            /**
             * @brief clickイベントを受け取り、対応する状態・表示を更新する。
             */
            () => {
            void action().catch(
                /**
                 * @brief 非同期処理の失敗を通知する。
                 * @param error 通知する例外。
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
     * @brief 教材を読み込み、理由の参照から初期の関連図を表示する。
     * @details 作図・再生が初期化された後に呼ぶ。教材の読込中から関連図の画面を表示する。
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
                     * @brief 条件を満たす要素を残す。
                     * @param operation 読み込むか適用する操作。
                     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                     */
                    operation => operation != null
                    && operation.op === "enum" && typeof operation.value === "number")
                    .map(
                        /**
                         * @brief 各要素を出力用の値へ変換する。
                         * @param operation 読み込むか適用する操作。
                         * @return 取得・生成した数値。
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
     * @brief この要素に対応する表示を見える状態にする。
     * @details 再生を止めてグラフへ戻る。現在の処理が戻る前の別教材の開始は拒否される。
     */
    show(): void {
        if (isPlaying()) {
            stop(this.env);
        }
        this.panel.hidden = false;
        this.playbackBar.hidden = true;
    }

    /**
     * @brief この要素に対応する表示を隠す。
     */
    private hide(): void {
        this.panel.hidden = true;
    }

    /**
     * @brief 一つの教材へ向かう理由の参照辺を置き換える。
     * @param docId 対象となる教材のID。
     * @param reasons 教材で使用した理由の集合。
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
                 * @brief 条件を満たす要素があるか調べるための判定を行う。
                 * @param doc 対象の教材。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                doc => doc.id === source)) {
                this.edges.set(`${source}:${docId}`, { src: source, dst: docId });
            }
        }
    }

    /**
     * @brief 教材と参照辺をDOTへ変換し、最新のSVGだけを画面へ反映する。
     * @details 同梱のpublic/vendor/vizへDOT変換を委ねる。新しい描画要求が来た後に完了した古いSVGは反映しない。関連図の辺は使用理由からの教材参照であり、証明の検証結果ではない。
     * @details 元のGraph.makeVizと同じVizのDOT→SVGを使い、DB・編集メニュー・画像取得を含めない。
     */
    private async makeViz(): Promise<void> {
        const generation = ++this.renderGeneration;
        const nodes = this.docs.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param doc 対象の教材。
             * @return 取得・生成した文字列。
             */
            doc => {
            const label = JSON.stringify(`${doc.id}: ${wrapTitle(TT(doc.name))}`);
            return `b${doc.id} [id="lesson-${doc.id}", label=${label}, tooltip=${JSON.stringify(TT(doc.name))}];`;
        });
        const edges = Array.from(this.edges.values()).map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param edge 教材間の理由参照。
             * @return 取得・生成した文字列。
             */
            edge => `b${edge.src} -> b${edge.dst};`);
        const dot = `digraph lessons {
            graph [rankdir="TB", charset="UTF-8", bgcolor="white"];
            node [shape="box", style="rounded", fontname="sans-serif", fontsize=12];
            ${nodes.join("\n")}
            ${edges.join("\n")}
        }`;
        this.renderer ??= Viz.instance();
        const renderer = await this.renderer;
        const svg = renderer.renderSVGElement(dot);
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
            /**
             * @brief 派生要素が再生時の動作を実装するための既定処理。
             */
            const play = () => {
                void this.playDoc(doc).catch(
                    /**
                     * @brief 非同期処理の失敗を通知する。
                     * @param error 通知する例外。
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
                 * @brief keydownイベントを受け取り、対応する状態・表示を更新する。
                 * @param event 通知された入力イベント。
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
     * @brief 教材の操作列を読み込み、停止要求を確認しながら再生する。
     * @param doc 対象の教材。
     * @param mode 設定または実行するモード。
     * @param shouldStop 停止要求の有無を調べる処理。
     * @details movieのローカル教材読込に対応。本文を再読込し、指定モードで一度だけ再生する。
     */
    private async loadOperationsAndPlay(doc: Lesson, mode: PlayMode, shouldStop:
        /**
         * @brief 呼出側から渡す処理の入出力を定める。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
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
     * @brief 選択した一つの教材を再生し、使用した理由の辺を更新する。
     * @param doc 対象の教材。
     */
    private async playDoc(doc: Lesson): Promise<void> {
        if (isPlaying()) {
            return;
        }
        this.hide();
        this.playbackBar.hidden = false;
        const completed = await runPlayback(this.env,
            /**
             * @brief runPlaybackからの呼出しに応じて対象の状態を更新する。
             * @param shouldStop 停止要求の有無を調べる処理。
             */
            async shouldStop => {
            await this.loadOperationsAndPlay(doc, PlayMode.normal, shouldStop);
        });
        this.progress.textContent = `${completed ? "再生終了" : "停止"}：${TT(doc.name)}`;
        await this.makeViz();
    }

    /**
     * @brief 教材をJSONの並び順で再生し、停止時は次の教材へ進まない。
     * @param mode 設定または実行するモード。
     * @details JSONの配列順に全教材を再生し、完了または停止後に関連図を表示する。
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
                 * @brief runPlaybackからの呼出しに応じて対象の状態を更新する。
                 * @param shouldStop 停止要求の有無を調べる処理。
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
