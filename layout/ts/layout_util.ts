
import { MyError } from "@i18n";


export function linear(src_min : number, src_val : number, src_max : number, dst_min : number, dst_max : number) : number {
    const ratio = (src_val - src_min) / (src_max - src_min);    
    const dst_val = dst_min + ratio * (dst_max - dst_min);

    return dst_val;
}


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
