/**
 * 作図画面と教材ブラウザーの再生を直列にし、Stopで全教材の次の読込も止める。
 * 一回の再生中は別の読込を開始せず、停止後も現在の処理が戻るまでは待つ。
 * 操作再生はplane/tsへ委譲する。停止は一時停止・再開ではない。
 */
import { cancelSpeech, PlayMode, setPlayMode } from "@i18n";
import { PlaybackState, playBack } from "@plane";

let playing = false;
let playbackGeneration = 0;

export function isPlaying(): boolean {
    return playing;
}

export function stop(): void {
    playbackGeneration++;
    cancelSpeech();
    setPlayMode(PlayMode.stop);
}

/** action全体を一つの再生として扱う。拒否・停止時はfalseを返す。 */
export async function runPlayback(action: (shouldStop: () => boolean) => Promise<void>): Promise<boolean> {
    if (playing) {
        return false;
    }
    playing = true;
    const generation = ++playbackGeneration;
    const shouldStop = () => generation !== playbackGeneration;
    try {
        await action(shouldStop);
        return !shouldStop();
    }
    finally {
        playing = false;
        setPlayMode(PlayMode.stop);
        PlaybackState.View__isPlayBack = false;
    }
}

/** 現在の作図操作の再生。教材本文を読み直す処理はlessons.tsが担当する。 */
export async function replay(mode: PlayMode): Promise<void> {
    await runPlayback(async () => {
        await playBack(mode);
    });
}
