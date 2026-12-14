/** 文字入力と入力操作の記録・再生。 */
import { MyError } from "@i18n";
import { isTextPrompt, TextPrompt } from "./operation";
import { PlaybackState } from "./playback_state";
import { ViewState } from "./view_state";

export function inputTextPrompt(message : string) : string | null {
    let text : string | null;

    if(PlaybackState.View__isPlayBack){

        const operation = PlaybackState.playBackOperations!.next();
        ViewState.View__current!.addOperation(operation);
        if( isTextPrompt(operation)){
            text = operation.text;
        }
        else{
            throw new MyError();
        }
    }
    else{

        text = prompt(message);
        if(text != null){
            ViewState.View__current!.addOperation(new TextPrompt(text.trim()));
        }
    }

    return text;
}
