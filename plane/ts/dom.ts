/** 作図ごとの案内表示。取得・削除・タイマーは所属Env内に限定する。 */
import { PlayMode } from "@i18n";
import type { Env } from "./env";
import { getPlayMode } from "./play_mode";

/**
 * 所属環境のヘルプ画面を必要時に生成し、指定した説明を表示する。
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
    env.promptTimeout = window.setTimeout(() => {
        env.helpDialog?.close();
        env.promptTimeout = undefined;
    }, getPlayMode(env) === PlayMode.fastForward ? 50 : 3000);
}
