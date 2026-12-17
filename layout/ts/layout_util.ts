/**
 * @file layout/ts/layout_util.ts
 * @brief 数値範囲の変換と、ローカル画像の読込を補助する。
 */

import { MyError } from "@i18n";


/**
 * @brief 元の区間内の比率を、変換先の区間の数値へ写す。
 * @param src_min 変換元の区間の下限。
 * @param src_val 変換元の区間内の値。
 * @param src_max 変換元の区間の上限。
 * @param dst_min 変換先の区間の下限。
 * @param dst_max 変換先の区間の上限。
 * @return 変換先の区間へ写した値。
 */
export function linear(src_min : number, src_val : number, src_max : number, dst_min : number, dst_max : number) : number {
    const ratio = (src_val - src_min) / (src_max - src_min);
    const dst_val = dst_min + ratio * (dst_max - dst_min);

    return dst_val;
}


/**
 * @brief FileReaderで画像ファイルをData URLとして読み、imgへ設定する。
 * @param img 操作を表す画像要素。
 * @param file 読み込むファイル。
 */
export function setImgFile(img : HTMLImageElement, file : File){
    const reader = new FileReader();

    reader.addEventListener("load",
        /**
         * @brief 通知されたイベントに応じて画面または状態を更新する。
         * @param ev この処理を起動したイベント。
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
