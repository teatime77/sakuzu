/**
 * @file plane/ts/dom.ts
 * @brief 作図ごとの案内表示。取得・削除・タイマーは所属Env内に限定する。
 */
import { PlayMode } from "@i18n";
import type { Env } from "./env";
import { getPlayMode } from "./play_mode";

/**
 * @brief 所属環境のヘルプ画面を必要時に生成し、指定した説明を表示する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param text 処理対象の文字列。
 */
export function showPrompt(env: Env, text: string): void {
    if (!env.helpDialog) {
        const dialog = document.createElement("dialog");
        dialog.id = env.domId("help");
        dialog.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:10";
        const message = document.createElement("span");
        dialog.append(message);
        document.body.append(dialog);
        env.helpDialog = dialog;
        env.helpMessage = message;
    }
    if (env.promptTimeout !== undefined) window.clearTimeout(env.promptTimeout);
    env.helpMessage!.textContent = text;
    if (!env.helpDialog.open) env.helpDialog.show();
    env.promptTimeout = window.setTimeout(
        /**
         * @brief 指定した待機時間の経過後に処理を実行する。
         */
        () => {
        env.helpDialog?.close();
        env.promptTimeout = undefined;
    }, getPlayMode(env) === PlayMode.fastForward ? 50 : 3000);
}
