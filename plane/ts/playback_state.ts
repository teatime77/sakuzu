/** 操作記録の再生位置と実行中の状態。 */
import { msg } from "@i18n";
import type { MathEntity } from "./json";
import type { PlayBack } from "./playback";

export function PlayBack__setStartIndex(shape : MathEntity){
    if(PlaybackState.playBackOperations != undefined){
        const index = PlaybackState.playBackOperations.shapeToIndex.get(shape);
        if(index != undefined){
            PlaybackState.PlayBack__startIndex = index;
            msg(`play start:${PlaybackState.PlayBack__startIndex}`);
        }
    }
}

export const PlaybackState = {
    PlayBack__startIndex : NaN,
    View__isPlayBack : false,
    playBackOperations : undefined as undefined | PlayBack,
};
