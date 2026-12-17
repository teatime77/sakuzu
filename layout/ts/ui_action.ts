/**
 * @file layout/ts/ui_action.ts
 * @brief 自動操作時だけ、UI処理の完了と次の入力を待つ状態を区別する。
 */
export const uiActions = {
    enabled: false,
    pending: 0,
    waiting: 0,
    errors: [] as string[],
};

/** UIイベントの非同期処理を追跡する。例外は記録した上で呼出元にも返す。 */
export async function runUIAction<T>(action: () => T | Promise<T>): Promise<T> {
    if (!uiActions.enabled) return action();
    uiActions.pending++;
    try { return await action(); }
    catch (error) {
        uiActions.errors.push(error instanceof Error ? error.message : String(error));
        throw error;
    }
    finally { uiActions.pending--; }
}

/** 理由・属性・追加対応などの入力待ちは、次の操作を受け付けられる状態として数える。 */
export async function waitForUIInput<T>(result: Promise<T>): Promise<T> {
    if (!uiActions.enabled) return result;
    uiActions.waiting++;
    try { return await result; }
    finally { uiActions.waiting--; }
}
