/**
 * @file plane/ts/dom.ts
 * @brief 所属Envの案内領域に短時間の入力ガイドを表示する。
 */
import { PlayMode } from "@i18n";
import type { Env } from "./env";
import { getPlayMode } from "./play_mode";

/**
 * @brief 所属画面へ入力ガイドを表示し、一定時間後に隠す。
 * @param env 状態と表示を所有する作図環境。
 * @param text 表示・解析・読み上げに使う文字列。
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
         * @brief 待機時間後の処理を実行する。
         */
        () => {
        env.helpDialog?.close();
        env.promptTimeout = undefined;
    }, getPlayMode(env) === PlayMode.fastForward ? 50 : 3000);
}
