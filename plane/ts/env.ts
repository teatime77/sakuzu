/**
 * @file plane/ts/env.ts
 * @brief 一つの作図に属するモデル・画面・編集状態。JSONには含めず、読込先として渡す。
 */
import { cancelSpeech, PlayMode, Speech, Vec2 } from "@i18n";
import type { Dialog, Grid } from "@layout";
import { EntityState } from "./entity_state";
import type { MathEntity, Widget } from "./json";
import { TextBlockEvent } from "./json";
import type { PlayBack } from "./playback";
import type { Plane } from "./plane_ui";
import type { ShapesProperty } from "./property";
import { Relations } from "./relations";
import type { menuDialogType } from "./statement";
import type { Point } from "./shape";
import type { Builder, CircleArcsSelector, LinesSelector, QuadrilateralSelector } from "./tool";
import type { IShapesSelector } from "./tool_context";
import type { TheoremStartController } from "./theorem/theorem_start";
import type { TheoremSaveController } from "./theorem/theorem_save";
import type { TheoremBrowserController } from "./theorem/theorem_browser";
import type { TheoremCorrespondenceBuilder } from "./theorem/theorem_correspondence";
import type { View } from "./view";

/**
 * @brief 一つの作図に属する図形・関係・画面・編集・再生状態を保持する。
 */
export class Env {
    /**
     * @brief 画面内のDOM識別にも使う環境固有のID。
     */
    readonly uid = Sys.allocateId();
    /**
     * @brief この環境の要素ID・表示順の採番状態。
     */
    readonly entity = new EntityState();
    /**
     * @brief 要素IDから現在のインスタンスへの対応表。
     */
    readonly idMap = new Map<string, Widget>();
    /**
     * @brief この環境に登録した幾何関係。
     */
    readonly relations = new Relations(this);
    /**
     * @brief 作図・再生で使用した推論理由の番号集合。
     */
    readonly usedReasons = new Set<number>();
    /**
     * @brief 数式の選択・ドラッグを管理する状態。
     */
    readonly textBlockEvent = new TextBlockEvent(this);
    /**
     * @brief 列挙型ごとの選択ダイアログ。
     */
    readonly menuDialogs = new Map<menuDialogType, Dialog>();
    /**
     * @brief この環境で作った属性編集ダイアログ。
     */
    readonly propertyDialogs = new Set<Dialog>();
    /**
     * @brief 対象の寿命が終わるとイベントや待機を解除する制御器。
     */
    readonly lifetime = new AbortController();
    /**
     * @brief この作図の定理開始入力と、最後に確定した開始データ。
     */
    theoremStart?: TheoremStartController;
    /**
     * @brief この作図の証明完了判定と、定理の保存画面。
     */
    theoremSave?: TheoremSaveController;
    /**
     * @brief 通常作図側に置く定理一覧と、両画面の対応指定。
     */
    theoremBrowser?: TheoremBrowserController;
    /**
     * @brief 現在この画面へ一時的に取り付けている対応選択ツール。
     */
    theoremCorrespondence?: TheoremCorrespondenceBuilder;
    /**
     * @brief プレビューでは通常の作図・属性編集を無効にする。
     */
    readOnly = false;
    /**
     * @brief 表示だけを変換した画面用の、画面座標からcanvas内ピクセルへの逆変換。
     * @param event 操作位置や入力内容を持つイベント。
     * @return 計算または生成した二次元ベクトル。
     */
    canvasPixelFromEvent?: (event: Pick<MouseEvent, "clientX" | "clientY">) => Vec2;
    /**
     * @brief 図形の表示と座標変換を担当する作図ビュー。
     */
    view!: View;
    /**
     * @brief この環境の画面部品。
     */
    plane!: Plane;
    /**
     * @brief 処理の起点となるルート。
     */
    root?: Grid;
    /**
     * @brief 終了処理が済んでいるかどうか。
     */
    disposed = false;
    /**
     * @brief 選択可能な近傍とする距離。単位はピクセル。
     */
    nearThreshold = 8;
    /**
     * @brief 点の描画半径を作図座標へ換算した値。
     */
    pointRadius?: number;
    /**
     * @brief 角の描画半径を作図座標へ換算した値。
     */
    angleRadius?: number;
    /**
     * @brief 図形作成中に使う一時的な点。
     */
    tempPoints: Point[] = [];
    /**
     * @brief ポインターを捕捉してドラッグ中の要素。
     */
    capturedShape?: MathEntity;
    /**
     * @brief 属性画面で重複表示を避けるための表示済み属性名。
     */
    usedPropertyNames = new Set<string>();
    /**
     * @brief この環境で選択中のツール名とインスタンス。
     */
    tool = {
        /**
         * @brief 現在選択中のツールのクラス名。
         */
        Builder__toolName: undefined as string | undefined,
        /**
         * @brief 現在選択中のツールのインスタンス。
         */
        Builder__tool: undefined as Builder | undefined,
    };
    /**
     * @brief 図形参照の属性編集で共有する状態。
     */
    property = {
        /**
         * @brief 図形参照を編集している属性部品。
         */
    ShapesProperty__one: undefined as ShapesProperty | undefined };
    /**
     * @brief この環境の再生開始位置・再生中フラグ・再生処理。
     */
    playback = {
        /**
         * @brief 早送りから通常速度へ戻す操作位置。
         */
        PlayBack__startIndex: NaN,
        /**
         * @brief この環境で操作記録を再生中かどうか。
         */
        View__isPlayBack: false,
        /**
         * @brief この環境の再生操作列と読取位置。
         */
        playBackOperations: undefined as PlayBack | undefined,
    };
    /**
     * @brief この環境の停止・通常・早送りの状態。
     */
    playMode = PlayMode.stop;
    /**
     * @brief プロパティJSONから読み込んだ作図には、再生可能な操作履歴がない。
     */
    operationHistoryComplete = true;
    /**
     * @brief 名前付き作図の読込・保存で設定する、次回の保存名の初期値。
     */
    drawingName = "";
    /**
     * @brief 停止後に古い非同期再生を続行しないための世代番号。
     */
    playbackGeneration = 0;
    /**
     * @brief この環境のモーダル画面を取り付ける親要素。
     */
    modalHost!: HTMLDivElement;
    /**
     * @brief 二直線を選ぶ共有の選択器。
     */
    linesSelector_2!: LinesSelector;
    /**
     * @brief 円・円弧を選ぶ共有の選択器。
     */
    circleArcsSelector!: CircleArcsSelector;
    /**
     * @brief 四角形を選ぶ共有の選択器。
     */
    quadrilateralSelector!: QuadrilateralSelector;
    /**
     * @brief 共通契約で保持する二直線の選択器。
     */
    ilinesSelector_2!: IShapesSelector;
    /**
     * @brief 移動中の再生ポインター画像。
     */
    pointerMove!: HTMLImageElement;
    /**
     * @brief 操作位置を示す再生ポインター画像。
     */
    pointer!: HTMLImageElement;
    /**
     * @brief 再生ポインターの現在の画面ピクセル位置。
     */
    pointerPix = Vec2.zero();
    /**
     * @brief 操作案内を表示するモデルレス画面。
     */
    helpDialog?: HTMLDialogElement;
    /**
     * @brief 操作案内の文を表示する要素。
     */
    helpMessage?: HTMLElement;
    /**
     * @brief 操作案内を消すためのタイマー番号。
     */
    promptTimeout?: number;
    /**
     * @brief この環境の字幕・再生速度へ接続した読み上げ処理。
     */
    speech?: Speech;

    /**
     * @brief Envを既定の状態で生成する。
     */
    constructor() {
        Sys.envs.add(this);
        Sys.activeEnv ??= this;
    }

    /**
     * @brief 環境固有の接頭辞を付け、画面間で重複しないDOMのIDを返す。
     * @param name 対象を識別する名前。
     * @return 環境固有の接頭辞を付け、画面間で重複しないDOMのID。
     */
    domId(name: string): string { return `${this.uid}-${name}`; }

    /**
     * @brief 破棄されていなければ、この環境をキーボード入力などの対象にする。
     */
    activate(): void {
        if (!this.disposed) Sys.activeEnv = this;
    }

    /**
     * @brief 字幕と再生速度をこの作図へ固定し、他画面の選択変更から切り離す。
     * @return 対象の発話内容と状態。
     */
    createSpeech(): Speech {
        const speech = new Speech(
            /**
             * @brief 受け取った値に応じてコールバック処理を実行する。
             * @param text 処理対象の文字列。
             */
            text => {
            if (!this.disposed) this.plane.narration_box.setText(text);
        },
            /**
             * @brief 受け取った値に応じてコールバック処理を実行する。
             * @return 現在の再生モード。
             */
            () => this.playMode);
        this.speech = speech;
        return speech;
    }

    /**
     * @brief 開いている定理・属性・ヘルプ画面を優先順に一つ閉じ、閉じたかを返す。
     * @return 開いている定理・属性・ヘルプ画面を優先順に一つ閉じ、閉じたかを表す真偽値。
     */
    closeDialog(): boolean {
        if (this.theoremBrowser?.listDialog.isOpen) { this.theoremBrowser.closeList(); return true; }
        if (this.theoremSave?.isOpen) { this.theoremSave.cancel(); return true; }
        if (this.theoremStart?.isEditing) { this.theoremStart.cancel(); return true; }
        if (this.theoremCorrespondence) { this.theoremCorrespondence.controller.closePreview(); return true; }
        for (const dialog of [...this.propertyDialogs, ...this.menuDialogs.values()]) {
            if (dialog.open()) { dialog.close(); return true; }
        }
        if (this.helpDialog?.open) { this.helpDialog.close(); return true; }
        return false;
    }

    /**
     * @brief 再生・音声・イベント・補助画面を終了し、DOMと共有環境一覧からこの作図を外す。
     */
    dispose(): void {
        if (this.disposed) return;
        this.theoremBrowser?.dispose();
        this.theoremCorrespondence?.controller.closePreview();
        this.theoremSave?.dispose();
        this.theoremStart?.dispose();
        this.disposed = true;
        this.lifetime.abort();
        this.playMode = PlayMode.stop;
        this.playbackGeneration++;
        if (Sys.playbackEnv === this) cancelSpeech();
        this.speech?.cancel();
        this.view?.dispose();
        if (this.promptTimeout !== undefined) window.clearTimeout(this.promptTimeout);
        this.pointer?.remove();
        this.pointerMove?.remove();
        this.helpDialog?.remove();
        for (const dialog of [...this.menuDialogs.values(), ...this.propertyDialogs]) {
            if (dialog.open()) dialog.close();
            dialog.html().remove();
        }
        this.menuDialogs.clear();
        this.propertyDialogs.clear();
        this.modalHost?.remove();
        if (this.root?.parent) {
            this.root.parent.removeChild(this.root);
            this.root.parent = undefined;
        }
        else this.root?.div.remove();
        Sys.envs.delete(this);
        if (Sys.activeEnv === this) Sys.activeEnv = Sys.envs.values().next().value;
    }
}

/**
 * @brief アプリ全体で共有する環境一覧と入力・音声再生の対象。モデル処理は所属Envを使う。
 */
export class Sys {
    /**
     * @brief 環境固有IDへ割り当てる次の連番。
     */
    private static nextId = 0;
    /**
     * @brief 破棄されていない作図環境の一覧。
     */
    static readonly envs = new Set<Env>();
    /**
     * @brief キーボード入力などを受け付ける作図環境。
     */
    static activeEnv?: Env;
    /**
     * @brief アプリ内の再生権を保持する作図環境。
     */
    static playbackEnv?: Env;
    /**
     * @brief アプリ内で重複しない作図環境のIDを発行する。
     * @return 生成または取得した文字列。
     */
    static allocateId(): string { return `plane-${++Sys.nextId}`; }
}
