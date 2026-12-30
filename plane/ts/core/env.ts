/**
 * @file plane/ts/core/env.ts
 * @brief 一つの作図に属するモデル・関係・画面・編集・再生の状態と寿命を管理する。
 */
import type { AbstractSpeech } from "@i18n";
import { cancelSpeech, PlayMode, setPlayMode as setSpeechPlayMode, Speech, Vec2 } from "@i18n";
import type { Dialog, Grid } from "@layout";
import { CaseTree } from "../entities/case_tree";
import type { MathEntity, Widget } from "./json";
import type { TheoremApply } from "../interaction/operation";
import type { PlayBack } from "../interaction/playback";
import type { Plane } from "../ui/plane_ui";
import type { ShapesProperty } from "../ui/property";
import { Relations } from "../relations/relations";
import type { menuDialogType } from "../entities/statement";
import type { Point, Shape } from "../entities/shape";
import type { Builder } from "../interaction/tool";
import type { View } from "../ui/view";

/**
 * @brief 画面内の採番と依存順序の状態を表す。
 */
export class EntityState {
    /**
     * @brief 所属画面での要素IDの採番値。
     */
    Widget__maxId = 1;
    /**
     * @brief 所属画面での操作IDの採番値。
     */
    Operation__maxId = 0;
    /**
     * @brief 使用済みの依存順序番号。
     */
    MathEntity__orderSet = new Set<MathEntity>();
    /**
     * @brief 多角形に順に割り当てる色の添字。
     */
    Polygon__colorIndex = 0;
}

/**
 * @brief 一つの作図の状態と資源を表す。
 * @details 作図モデル、relations.tsの関係、tool.tsの入力、view.tsの描画・履歴、playback.tsの再生を画面単位で所有する。操作JSONにはEnvを保存せず、読込・再生時に対象Envを渡す。
 */
export class Env {
    /**
     * @brief DOMの識別子を画面ごとに分離する接頭辞。
     */
    readonly uid = Sys.allocateId();
    /**
     * @brief この画面の採番と依存順序の管理。
     */
    readonly entity = new EntityState();
    /**
     * @brief 要素IDと所属するWidgetとの対応。
     */
    readonly idMap = new Map<string, Widget>();
    /**
     * @brief この画面に登録された幾何関係。
     */
    readonly relations = new Relations(this);
    /**
     * @brief 場合分けの木構造状態。
     */
    readonly caseTree = new CaseTree();
    /**
     * @brief 指定IDの場合分けノードへ画面状態を切り替える処理。
     */
    switchCaseNode?: (nodeId: string) => Promise<void>;
    /**
     * @brief 再生時に定理適用操作を実行する処理（app/drawings.tsが接続する）。
     */
    applyTheoremOperation?: (operation: TheoremApply, silent: boolean, speech?: AbstractSpeech) => Promise<void>;
    /**
     * @brief この画面で使った理由の集合。
     */
    readonly usedReasons = new Set<number>();
    /**
     * @brief 理由の種類ごとに再利用する選択ダイアログ。
     */
    readonly menuDialogs = new Map<menuDialogType, Dialog>();
    /**
     * @brief この画面に属する属性ダイアログ。
     */
    readonly propertyDialogs = new Set<Dialog>();
    /**
     * @brief 画面破棄時にイベントを解除する中止信号。
     */
    readonly lifetime = new AbortController();
    /**
     * @brief この画面の描画と操作履歴。
     */
    view!: View;
    /**
     * @brief この画面のUI領域。
     */
    plane!: Plane;
    /**
     * @brief 配置や処理の起点となる要素。
     */
    root?: Grid;
    /**
     * @brief 破棄が始まった後はtrue。
     */
    disposed = false;
    /**
     * @brief ポインターが図形の近くにあるとみなす距離。単位はpx。
     */
    nearThreshold = 8;
    /**
     * @brief 点の描画半径。作図座標の単位。
     */
    pointRadius?: number;
    /**
     * @brief 角印の描画半径。作図座標の単位。
     */
    angleRadius?: number;
    /**
     * @brief 入力の途中で生成した点。
     */
    tempPoints: Point[] = [];
    /**
     * @brief 再生などでポインターが追う対象。
     */
    capturedShape?: MathEntity;
    /**
     * @brief 現在表示している属性の名前。
     */
    usedPropertyNames = new Set<string>();
    /**
     * @brief ツール名と現在のツールインスタンス。
     */
    tool = {
        Builder__toolName: undefined as string | undefined,
        Builder__tool: undefined as Builder | undefined,
    };
    /**
     * @brief 図形一覧を編集する属性部品の状態。
     */
    property = { ShapesProperty__one: undefined as ShapesProperty | undefined };
    /**
     * @brief 再生開始位置・再生中の状態・操作消費器。
     */
    playback = {
        PlayBack__startIndex: NaN,
        View__isPlayBack: false,
        playBackOperations: undefined as PlayBack | undefined,
    };
    /**
     * @brief この画面の再生速度と停止状態。
     */
    playMode = PlayMode.stop;
    /**
     * @brief 停止または再開始を識別する再生世代。
     */
    playbackGeneration = 0;
    /**
     * @brief この画面のモーダル要素を接続する領域。
     */
    modalHost!: HTMLDivElement;
    /**
     * @brief 移動中の再生ポインター画像。
     */
    pointerMove!: HTMLImageElement;
    /**
     * @brief 停止時の再生ポインター画像。
     */
    pointer!: HTMLImageElement;
    /**
     * @brief 再生ポインターの現在位置。単位はpx。
     */
    pointerPix = Vec2.zero();
    /**
     * @brief 操作案内を表示するdialog要素。
     */
    helpDialog?: HTMLDialogElement;
    /**
     * @brief 操作案内の本文要素。
     */
    helpMessage?: HTMLElement;
    /**
     * @brief 案内を自動で閉じるタイマー。
     */
    promptTimeout?: number;
    /**
     * @brief この画面の字幕・速度へ結び付けた音声。
     */
    speech?: Speech;
    /**
     * @brief 表示変換された画面イベントからCanvas内のピクセル座標へ逆変換する処理。
     */
    canvasPixelFromEvent?: (event: MouseEvent) => Vec2;
    /**
     * @brief 定理の仮定・主張の記録状態。
     */
    theorem = {
        startOperationIndex: undefined as number | undefined,
        conclusionShapes: new Set<Shape>(),
    };

    /**
     * @brief 一つの作図の状態と資源を初期化する。
     */
    constructor() {
        Sys.envs.add(this);
        Sys.activeEnv ??= this;
    }

    /**
     * @brief 画面の識別接頭辞を付けたDOM IDを生成する。
     * @param name 対象の名前。
     * @return 画面の接頭辞を付けたDOM ID。
     */
    domId(name: string): string {
        return `${this.uid}-${name}`;
    }

    /**
     * @brief このEnvをキーボード入力の対象にする。
     */
    activate(): void {
        if (!this.disposed) {
            Sys.activeEnv = this;
        }
    }

    /**
     * @brief 再生モードを取得する。
     * @return 取得・生成した再生の停止・通常・早送り。
     */
    getPlayMode(): PlayMode {
        return this.playMode;
    }

    /**
     * @brief 再生モードを変更する。
     * @param mode 設定または実行するモード。
     */
    setPlayMode(mode: PlayMode): void {
        this.playMode = mode;
        if (Sys.playbackEnv === this) {
            setSpeechPlayMode(mode);
        }
    }

    /**
     * @brief 字幕出力先と再生モードをこのEnvへ固定した音声を生成する。
     * @return 取得・生成したブラウザーの音声合成。
     * @details 字幕と再生速度をこの作図へ固定し、他画面の選択変更から切り離す。
     */
    createSpeech(): Speech {
        const speech = new Speech(
            /**
             * @brief ブラウザーの音声合成へ接続する通知処理を行う。
             * @param text 表示・解析・読み上げに使う文字列。
             */
            text => {
                if (!this.disposed) {
                    this.plane.narration_box.setText(text);
                }
            },
            /**
             * @brief ブラウザーの音声合成へ接続する通知処理を行う。
             * @return 取得・生成した再生の停止・通常・早送り。
             */
            () => this.playMode);
        this.speech = speech;
        return speech;
    }

    /**
     * @brief このEnvで開いている属性・理由・案内ダイアログを一つ閉じる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    closeDialog(): boolean {
        for (const dialog of [...this.propertyDialogs, ...this.menuDialogs.values()]) {
            if (dialog.open()) {
                dialog.close();
                return true;
            }
        }
        if (this.helpDialog?.open) {
            this.helpDialog.close();
            return true;
        }
        return false;
    }

    /**
     * @brief 所属画面へ入力ガイドを表示し、一定時間後に隠す。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    showPrompt(text: string): void {
        if (!this.helpDialog) {
            const dialog = document.createElement("dialog");
            dialog.id = this.domId("help");
            dialog.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:10";
            const message = document.createElement("span");
            dialog.append(message);
            document.body.append(dialog);
            this.helpDialog = dialog;
            this.helpMessage = message;
        }
        if (this.promptTimeout !== undefined) {
            window.clearTimeout(this.promptTimeout);
        }
        this.helpMessage!.textContent = text;
        if (!this.helpDialog.open) {
            this.helpDialog.show();
        }
        this.promptTimeout = window.setTimeout(
            /**
             * @brief 待機時間後の処理を実行する。
             */
            () => {
                this.helpDialog?.close();
                this.promptTimeout = undefined;
            }, this.getPlayMode() === PlayMode.fastForward ? 50 : 3000);
    }

    /**
     * @brief 所有するイベント・表示更新・資源を終了する。
     * @details 中止信号、描画フレーム、音声、ダイアログ、DOMと共有環境一覧への登録を解除する。二回目以降の呼出しは何もしない。
     */
    dispose(): void {
        if (this.disposed) {
            return;
        }
        this.disposed = true;
        this.lifetime.abort();
        this.playMode = PlayMode.stop;
        this.playbackGeneration++;
        if (Sys.playbackEnv === this) {
            cancelSpeech();
        }
        this.speech?.cancel();
        this.view?.dispose();
        if (this.promptTimeout !== undefined) {
            window.clearTimeout(this.promptTimeout);
        }
        this.pointer?.remove();
        this.pointerMove?.remove();
        this.helpDialog?.remove();
        for (const dialog of [...this.menuDialogs.values(), ...this.propertyDialogs]) {
            if (dialog.open()) {
                dialog.close();
            }
            dialog.html().remove();
        }
        this.menuDialogs.clear();
        this.propertyDialogs.clear();
        this.modalHost?.remove();
        if (this.root?.parent) {
            this.root.parent.removeChild(this.root);
            this.root.parent = undefined;
        }
        else {
            this.root?.div.remove();
        }
        Sys.envs.delete(this);
        if (Sys.activeEnv === this) {
            Sys.activeEnv = Sys.envs.values().next().value;
        }
    }
}

/**
 * @brief 入力先と再生先のEnvを選ぶ共有状態を表す。
 * @details activeEnvはキー入力の送り先、playbackEnvはapp/playback-control.tsが占有する再生先。モデルの計算には対象の所属Envを使う。
 * @details アプリ全体で共有する環境一覧と入力・音声再生の対象。モデル処理は所属Envを使う。
 */
export class Sys {
    /**
     * @brief 次の画面の採番に使う通し番号。
     */
    private static nextId = 0;
    /**
     * @brief 破棄されていない作図環境。
     */
    static readonly envs = new Set<Env>();
    /**
     * @brief キー操作などの入力先となる作図環境。
     */
    static activeEnv?: Env;
    /**
     * @brief アプリ内で音声を伴う再生を所有する作図環境。
     */
    static playbackEnv?: Env;
    /**
     * @brief 他のEnvと重ならない画面識別子を採番する。
     * @return 新しい画面の識別子。
     */
    static allocateId(): string {
        return `plane-${++Sys.nextId}`;
    }
}
