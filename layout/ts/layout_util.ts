/**
 * 数値範囲の変換と、ローカル画像の読込を補助する。
 */

import { MyError } from "@i18n";


/**
 * 元の区間内の比率を、変換先の区間の数値へ写す。
 */
export function linear(src_min : number, src_val : number, src_max : number, dst_min : number, dst_max : number) : number {
    const ratio = (src_val - src_min) / (src_max - src_min);
    const dst_val = dst_min + ratio * (dst_max - dst_min);

    return dst_val;
}


/**
 * FileReaderで画像ファイルをData URLとして読み、imgへ設定する。
 */
export function setImgFile(img : HTMLImageElement, file : File){
    const reader = new FileReader();

    reader.addEventListener("load", (ev : ProgressEvent<FileReader>)=>{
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
