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

export class Env {
    readonly uid = Sys.allocateId();
    readonly entity = new EntityState();
    readonly idMap = new Map<string, Widget>();
    readonly relations = new Relations(this);
    readonly usedReasons = new Set<number>();
    readonly textBlockEvent = new TextBlockEvent(this);
    readonly menuDialogs = new Map<menuDialogType, Dialog>();
    readonly propertyDialogs = new Set<Dialog>();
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
    /** 表示だけを変換した画面用の、ポインターからcanvas内ピクセルへの逆変換。 */
    canvasPixelFromEvent?: (event: MouseEvent) => Vec2;
    view!: View;
    plane!: Plane;
    root?: Grid;
    disposed = false;
    nearThreshold = 8;
    pointRadius?: number;
    angleRadius?: number;
    tempPoints: Point[] = [];
    capturedShape?: MathEntity;
    usedPropertyNames = new Set<string>();
    tool = {
        Builder__toolName: undefined as string | undefined,
        Builder__tool: undefined as Builder | undefined,
    };
    property = { ShapesProperty__one: undefined as ShapesProperty | undefined };
    playback = {
        PlayBack__startIndex: NaN,
        View__isPlayBack: false,
        playBackOperations: undefined as PlayBack | undefined,
    };
    playMode = PlayMode.stop;
    /** プロパティJSONから読み込んだ作図には、再生可能な操作履歴がない。 */
    operationHistoryComplete = true;
    /** 名前付き作図の読込・保存で設定する、次回の保存名の初期値。 */
    drawingName = "";
    playbackGeneration = 0;
    modalHost!: HTMLDivElement;
    linesSelector_2!: LinesSelector;
    circleArcsSelector!: CircleArcsSelector;
    quadrilateralSelector!: QuadrilateralSelector;
    ilinesSelector_2!: IShapesSelector;
    pointerMove!: HTMLImageElement;
    pointer!: HTMLImageElement;
    pointerPix = Vec2.zero();
    helpDialog?: HTMLDialogElement;
    helpMessage?: HTMLElement;
    promptTimeout?: number;
    speech?: Speech;

    constructor() {
        Sys.envs.add(this);
        Sys.activeEnv ??= this;
    }

    domId(name: string): string { return `${this.uid}-${name}`; }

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
    private static nextId = 0;
    static readonly envs = new Set<Env>();
    static activeEnv?: Env;
    static playbackEnv?: Env;
    static allocateId(): string { return `plane-${++Sys.nextId}`; }
}
