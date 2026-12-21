/**
 * @file layout/ts/layout_util.ts
 * @brief レイアウト用の数値変換と、ローカル画像ファイルの表示を補助する。
 */

import { MyError } from "@i18n";


/**
 * @brief 元の区間での比率を保って別の区間へ線形変換する。
 * @param src_min 変換元範囲の下限。
 * @param src_val 変換する値。
 * @param src_max 変換元範囲の上限。
 * @param dst_min 変換先範囲の下限。
 * @param dst_max 変換先範囲の上限。
 * @return 指定した変換先範囲へ線形に写した値。
 */
export function linear(src_min : number, src_val : number, src_max : number, dst_min : number, dst_max : number) : number {
    const ratio = (src_val - src_min) / (src_max - src_min);    
    const dst_val = dst_min + ratio * (dst_max - dst_min);

    return dst_val;
}


/**
 * @brief 選択されたローカル画像を読み込んで画像要素へ設定する。
 * @param img 表示する画像。
 * @param file 画像などの参照ファイル。
 */
export function setImgFile(img : HTMLImageElement, file : File){
    const reader = new FileReader();

    reader.addEventListener("load",
        /**
         * @brief loadイベントを受け取り、対応する状態・表示を更新する。
         * @param ev ブラウザーから届いたイベント。
         */
        (ev : ProgressEvent<FileReader>)=>{
        if(ev.target != null){

            if(typeof ev.target.result == "string"){

                img.src = ev.target.result;
            }
            else{

                throw new MyError(`load img error: ${file.name} result:${typeof ev.target.result}`);
            }
        }
        else{

            throw new MyError(`load img error: ${file.name}`);
        }
    });

    reader.readAsDataURL(file);

}
