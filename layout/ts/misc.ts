/**
 * 画面の閉じる操作に使うボタンを組み立てる。
 */

import { modalDlg } from "./main";


/**
 * 共通モーダルが表示中なら非表示にして内容を空にし、閉じたかを返す。
 */
export function closeDlg() : boolean {
    if(modalDlg.style.display != "none"){
        modalDlg.style.display = "none";
        modalDlg.innerHTML = "";
        return true;
    }

    return false;
}
