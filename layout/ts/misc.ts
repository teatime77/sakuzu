
import { modalDlg } from "./main";


export function closeDlg() : boolean {
    if(modalDlg.style.display != "none"){
        modalDlg.style.display = "none";
        modalDlg.innerHTML = "";
        return true;
    }

    return false;
}
