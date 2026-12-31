/**
 * @file src/ts/interaction/selection_dialog.ts
 * @brief 理由を選ぶダイアログを生成し、選択値の記録と再生入力を扱う。
 */
import type { Env } from "../core/env";
import { assert, SakuzuError, setI18nText, setI18nTitle } from "@i18n";
import { enumToImgName } from "./reasons";
import { PseudoEquationKind } from "../core/enums";
import { EnumSelection, isEnumSelection } from "./operation";
import { movePointerAndHighlight } from "./playback_context";
import type { menuDialogType } from "../entities/statement";

/**
 * @brief 理由選択ボタンに付けるCSSクラス。
 */
export const enumSelectionClassName = "enum_selection_item";

/**
 * @brief 残る理由ごとの選択ダイアログを所属Envへ生成する。
 * @param env 状態と表示を所有する作図環境。
 */
export async function makeSelectionDlg(env: Env): Promise<void> {
    const data: [string, string, typeof PseudoEquationKind][] = [
        ["dialog.pseudoEquationTitle", "pseudo-equation-kind", PseudoEquationKind],
    ];

    env.menuDialogs.clear();
    for (const [titleKey, idPrefix, dic] of data) {
        const dlg = document.createElement("dialog");
        dlg.className = "menu_dlg";

        const grid = document.createElement("div");
        grid.className = "menu-dlg-grid";

        const title = document.createElement("div");
        title.className = "menu-dlg-title";
        setI18nText(title, titleKey);
        grid.append(title);

        for (const [key, value] of Object.entries(dic)) {
            if (isNaN(Number(key))) {
                if (key == "none" || typeof value != "number") {
                    continue;
                }
                const img_name = enumToImgName.get(value);
                assert(img_name != undefined && img_name != "");

                const img = document.createElement("img");
                img.id = env.domId(`${idPrefix}-${key}`);
                img.className = enumSelectionClassName;
                img.src = `./plane/images/${img_name}.png`;
                img.dataset.operation_value = `${value}`;
                setI18nTitle(img, `enum.pseudoEquation.${key}`);
                grid.append(img);
            }
        }

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "menu-dlg-cancel";
        setI18nText(cancelBtn, "common.cancel");
        grid.append(cancelBtn);

        dlg.append(grid);
        (env.modalHost ?? document.body).append(dlg);
        env.menuDialogs.set(dic, dlg);
    }
}

/**
 * @brief 理由選択を表示し、操作入力または再生記録から選択値を得る。
 * @param env 状態と表示を所有する作図環境。
 * @param dlgType 表示する選択ダイアログの理由列挙型。
 * @return 取得・生成した数値。非同期の完了時に返す。
 */
export async function showMenu(env: Env, dlgType: menuDialogType): Promise<number> {
    env.activate();
    const dlg = env.menuDialogs.get(dlgType)!;
    assert(dlg != undefined);
    dlg.showModal();

    let value: number;

    if (env.playback.isPlaying) {
        const operation = env.playback.playBackOperations!.next();
        env.view!.addOperation(operation);
        if (isEnumSelection(operation)) {
            const items = Array.from(dlg.getElementsByClassName(enumSelectionClassName)) as HTMLElement[];
            const enum_value = `${operation.value}`;
            const item = items.find(
                /**
                 * @brief 検索対象の要素が条件を満たすか調べる。
                 * @param x 選択項目要素。
                 * @return 値が一致すればtrue。
                 */
                x => x.dataset.operation_value == enum_value)!;
            assert(item != undefined);
            await movePointerAndHighlight(env, item);
            value = operation.value;
        }
        else {
            throw new SakuzuError();
        }
    }
    else {
        value = await waitForClick(dlg, env.lifetime.signal);
        if (Number.isNaN(value)) {
            value = 0;
        }
        else if (!env.disposed) {
            env.view!.addOperation(new EnumSelection(env, value));
        }
    }

    if (dlg.open) {
        dlg.close();
    }
    return value;
}

/**
 * @brief 選択項目のクリックまたは環境終了の通知まで待つ。
 * @param element 操作対象のDOM要素。
 * @param signal 操作の取消を通知する中止信号。
 * @return 取得・生成した数値。キャンセル時はNaN。非同期の完了時に返す。
 */
export async function waitForClick(element: HTMLElement, signal?: AbortSignal): Promise<number> {
    return new Promise<number>(
        /**
         * @brief 非同期処理の完了通知を接続する。
         * @param resolve 待機を完了させる処理。
         */
        (resolve:
            /**
             * @brief 呼出側から渡す処理の入出力を定める。
             * @param id 対象の識別子。
             */
            (id: number) => void) => {
            /**
             * @brief 現在の入力から結果を生成して完了させる。
             * @param value 設定または比較する値。
             */
            const finish = (value: number): void => {
                element.removeEventListener("click", clickHandler);
                element.removeEventListener("cancel", cancelHandler);
                signal?.removeEventListener("abort", abortHandler);
                resolve(value);
            };
            /**
             * @brief 中止時に待機を終了する。
             */
            const abortHandler = (): void => {
                finish(NaN);
            };
            /**
             * @brief Escapeキー等によるキャンセル時に待機を終了する。
             * @param ev キャンセルイベント。
             */
            const cancelHandler = (ev: Event): void => {
                ev.preventDefault();
                finish(NaN);
            };
            /**
             * @brief 選択対象のクリックから理由の列挙値を読み、待機を完了する。
             * @param ev ブラウザーから届いたイベント。
             */
            const clickHandler = (ev: MouseEvent): void => {
                const target = ev.target as HTMLElement;
                if (target.className == enumSelectionClassName) {
                    const result_value = parseInt(target.dataset.operation_value!);
                    finish(result_value);
                }
                else if (target.className == "menu-dlg-cancel") {
                    finish(NaN);
                }
            };
            if (signal?.aborted) {
                finish(NaN);
                return;
            }
            signal?.addEventListener("abort", abortHandler, { once: true });
            element.addEventListener("cancel", cancelHandler);
            element.addEventListener("click", clickHandler);
        });
}
