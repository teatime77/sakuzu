/** 一つの作図に属するモデル・画面・編集状態。JSONには含めず、読込先として渡す。 */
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
 * 一つの作図に属する図形・関係・画面・編集・再生状態を保持する。
 */
export class Env {
    /**
     * 画面内のDOM識別にも使う環境固有のID。
     */
    readonly uid = Sys.allocateId();
    /**
     * この環境の要素ID・表示順の採番状態。
     */
    readonly entity = new EntityState();
    /**
     * 要素IDから現在のインスタンスへの対応表。
     */
    readonly idMap = new Map<string, Widget>();
    /**
     * この環境に登録した幾何関係。
     */
    readonly relations = new Relations(this);
    /**
     * 作図・再生で使用した推論理由の番号集合。
     */
    readonly usedReasons = new Set<number>();
    /**
     * 数式の選択・ドラッグを管理する状態。
     */
    readonly textBlockEvent = new TextBlockEvent(this);
    /**
     * 列挙型ごとの選択ダイアログ。
     */
    readonly menuDialogs = new Map<menuDialogType, Dialog>();
    /**
     * この環境で作った属性編集ダイアログ。
     */
    readonly propertyDialogs = new Set<Dialog>();
    /**
     * 対象の寿命が終わるとイベントや待機を解除する制御器。
     */
    readonly lifetime = new AbortController();
    /** この作図の定理開始入力と、最後に確定した開始データ。 */
    theoremStart?: TheoremStartController;
    /** この作図の証明完了判定と、定理の保存画面。 */
    theoremSave?: TheoremSaveController;
    /** 通常作図側に置く定理一覧と、両画面の対応指定。 */
    theoremBrowser?: TheoremBrowserController;
    /** 現在この画面へ一時的に取り付けている対応選択ツール。 */
    theoremCorrespondence?: TheoremCorrespondenceBuilder;
    /** プレビューでは通常の作図・属性編集を無効にする。 */
    readOnly = false;
    /**
     * 表示だけを変換した画面用の、画面座標からcanvas内ピクセルへの逆変換。
     */
    canvasPixelFromEvent?: (event: Pick<MouseEvent, "clientX" | "clientY">) => Vec2;
    /**
     * 図形の表示と座標変換を担当する作図ビュー。
     */
    view!: View;
    /**
     * この環境の画面部品。
     */
    plane!: Plane;
    /**
     * 処理の起点となるルート。
     */
    root?: Grid;
    /**
     * 終了処理が済んでいるかどうか。
     */
    disposed = false;
    /**
     * 選択可能な近傍とする距離。単位はピクセル。
     */
    nearThreshold = 8;
    /**
     * 点の描画半径を作図座標へ換算した値。
     */
    pointRadius?: number;
    /**
     * 角の描画半径を作図座標へ換算した値。
     */
    angleRadius?: number;
    /**
     * 図形作成中に使う一時的な点。
     */
    tempPoints: Point[] = [];
    /**
     * ポインターを捕捉してドラッグ中の要素。
     */
    capturedShape?: MathEntity;
    /**
     * 属性画面で重複表示を避けるための表示済み属性名。
     */
    usedPropertyNames = new Set<string>();
    /**
     * この環境で選択中のツール名とインスタンス。
     */
    tool = {
        /**
         * 現在選択中のツールのクラス名。
         */
        Builder__toolName: undefined as string | undefined,
        /**
         * 現在選択中のツールのインスタンス。
         */
        Builder__tool: undefined as Builder | undefined,
    };
    /**
     * 図形参照の属性編集で共有する状態。
     */
    property = { /**
     * 図形参照を編集している属性部品。
     */
    ShapesProperty__one: undefined as ShapesProperty | undefined };
    /**
     * この環境の再生開始位置・再生中フラグ・再生処理。
     */
    playback = {
        /**
         * 早送りから通常速度へ戻す操作位置。
         */
        PlayBack__startIndex: NaN,
        /**
         * この環境で操作記録を再生中かどうか。
         */
        View__isPlayBack: false,
        /**
         * この環境の再生操作列と読取位置。
         */
        playBackOperations: undefined as PlayBack | undefined,
    };
    /**
     * この環境の停止・通常・早送りの状態。
     */
    playMode = PlayMode.stop;
    /** プロパティJSONから読み込んだ作図には、再生可能な操作履歴がない。 */
    operationHistoryComplete = true;
    /** 名前付き作図の読込・保存で設定する、次回の保存名の初期値。 */
    drawingName = "";
    /**
     * 停止後に古い非同期再生を続行しないための世代番号。
     */
    playbackGeneration = 0;
    /**
     * この環境のモーダル画面を取り付ける親要素。
     */
    modalHost!: HTMLDivElement;
    /**
     * 二直線を選ぶ共有の選択器。
     */
    linesSelector_2!: LinesSelector;
    /**
     * 円・円弧を選ぶ共有の選択器。
     */
    circleArcsSelector!: CircleArcsSelector;
    /**
     * 四角形を選ぶ共有の選択器。
     */
    quadrilateralSelector!: QuadrilateralSelector;
    /**
     * 共通契約で保持する二直線の選択器。
     */
    ilinesSelector_2!: IShapesSelector;
    /**
     * 移動中の再生ポインター画像。
     */
    pointerMove!: HTMLImageElement;
    /**
     * 操作位置を示す再生ポインター画像。
     */
    pointer!: HTMLImageElement;
    /**
     * 再生ポインターの現在の画面ピクセル位置。
     */
    pointerPix = Vec2.zero();
    /**
     * 操作案内を表示するモデルレス画面。
     */
    helpDialog?: HTMLDialogElement;
    /**
     * 操作案内の文を表示する要素。
     */
    helpMessage?: HTMLElement;
    /**
     * 操作案内を消すためのタイマー番号。
     */
    promptTimeout?: number;
    /**
     * この環境の字幕・再生速度へ接続した読み上げ処理。
     */
    speech?: Speech;

    /**
     * Envを既定の状態で生成する。
     */
    constructor() {
        Sys.envs.add(this);
        Sys.activeEnv ??= this;
    }

    /**
     * 環境固有の接頭辞を付け、画面間で重複しないDOMのIDを返す。
     */
    domId(name: string): string { return `${this.uid}-${name}`; }

    /**
     * 破棄されていなければ、この環境をキーボード入力などの対象にする。
     */
    activate(): void {
        if (!this.disposed) Sys.activeEnv = this;
    }

    /** 字幕と再生速度をこの作図へ固定し、他画面の選択変更から切り離す。 */
    createSpeech(): Speech {
        const speech = new Speech(text => {
            if (!this.disposed) this.plane.narration_box.setText(text);
        }, () => this.playMode);
        this.speech = speech;
        return speech;
    }

    /**
     * 開いている定理・属性・ヘルプ画面を優先順に一つ閉じ、閉じたかを返す。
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
     * 再生・音声・イベント・補助画面を終了し、DOMと共有環境一覧からこの作図を外す。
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

/** アプリ全体で共有する環境一覧と入力・音声再生の対象。モデル処理は所属Envを使う。 */
export class Sys {
    /**
     * 環境固有IDへ割り当てる次の連番。
     */
    private static nextId = 0;
    /**
     * 破棄されていない作図環境の一覧。
     */
    static readonly envs = new Set<Env>();
    /**
     * キーボード入力などを受け付ける作図環境。
     */
    static activeEnv?: Env;
    /**
     * アプリ内の再生権を保持する作図環境。
     */
    static playbackEnv?: Env;
    /**
     * アプリ内で重複しない作図環境のIDを発行する。
     */
    static allocateId(): string { return `plane-${++Sys.nextId}`; }
}
