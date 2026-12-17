/**
 * @file app/auto-run.ts
 * @brief Python版AutoRunAPIから利用する作図状態・ツール一覧・定理保存の接続。
 * @details ?autorun=1 の画面だけで公開する。入力とPNG撮影はPythonのPlaywrightが担当する。
 */
import { uiActions } from "@layout";
import type { Env } from "@plane";
import { isPlaying } from "./playback-control";
import { createTextFile } from "./local-files";
import type { AutoRunTool, AutoRunState } from "./theorem_collection_api";

/** ブラウザー内の接続。数学的な成立条件や操作履歴を独自に作らない。 */
export class AutoRunBridge {
    constructor(private readonly env: Env) {}

    /** 表示中のツール一覧を既存の選択ボタンから取得する。 */
    getTools(): AutoRunTool[] {
        return [...this.env.plane.tool_block.div.querySelectorAll<HTMLButtonElement>("button[value]")]
            .map(button => ({id: button.value, title: button.title, elementId: button.id}));
    }

    /** 非同期UI処理と、次の入力を受け付けられる状態を返す。 */
    getState(): AutoRunState {
        const env = this.env;
        const saving = env.theoremSave?.isSaving ?? false;
        const playing = isPlaying() || env.playback.View__isPlayBack;
        const busy = uiActions.pending > uiActions.waiting || saving || playing || !!env.theoremBrowser?.isLoading;
        const modal = [...env.menuDialogs.values(), ...env.propertyDialogs].some(dialog => dialog.open());
        return {
            idle: !env.disposed && !busy,
            waitingForInput: uiActions.waiting > 0,
            canSelectTool: !env.disposed && !busy && !modal && !env.readOnly
                && !env.theoremStart?.isEditing && !env.theoremSave?.isOpen
                && !env.theoremBrowser?.listDialog.isOpen && !env.theoremCorrespondence,
            saving,
            tool: env.tool.Builder__toolName ?? null,
            theoremStarted: !!env.theoremStart?.startData,
            theoremSaveOpen: env.theoremSave?.isOpen ?? false,
            errors: [...uiActions.errors],
        };
    }

    /** Pythonが例外を報告したあと、同じ失敗を次の操作へ持ち越さない。 */
    clearErrors(): void { uiActions.errors.length = 0; }

    /** 既存の証明済み保存候補だけを、上書きを拒否して保存する。 */
    async saveTheorem(name: string): Promise<string> {
        if (!this.getState().idle) throw new Error("実行中の処理が終了してから保存してください。");
        const controller = this.env.theoremSave;
        if (!controller) throw new Error("定理保存の準備ができていません。");
        return controller.saveNew(name, createTextFile);
    }
}

declare global {
    interface Window {
        /** ?autorun=1 で起動した作図画面だけに存在する。 */
        sakuzuAutoRun?: AutoRunBridge;
    }
}
