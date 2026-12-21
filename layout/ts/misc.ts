/**
 * @file layout/ts/misc.ts
 * @brief 共有モーダル領域内にあるダイアログを閉じる。
 */

import { modalDlg } from "./main";


/**
 * @brief 開いている共有ダイアログを閉じる。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function closeDlg() : boolean {
    if(modalDlg.style.display != "none"){
        modalDlg.style.display = "none";
        modalDlg.innerHTML = "";
        return true;
    }

    return false;
}
