/** 音声を伴う再生はアプリ内で一つ。処理の対象Envは完了まで保持する。 */
import { cancelSpeech, PlayMode } from "@i18n";
import { Sys, playBack, setPlayMode, type Env } from "@plane";

/**
 * アプリ内で再生権を保持している作図環境があるかを返す。
 */
export function isPlaying(): boolean { return Sys.playbackEnv !== undefined; }

/**
 * 指定Envの再生世代を進めて停止を要求し、そのEnvの音声と再生モードを止める。
 */
export function stop(env: Env): void {
    env.playbackGeneration++;
    if (Sys.playbackEnv === env) cancelSpeech();
    setPlayMode(env, PlayMode.stop);
}

/**
 * 再生権を取得して処理を実行する。停止判定を渡し、終了時は再生権を解放する。
 */
export async function runPlayback(env: Env, action: (shouldStop: () => boolean) => Promise<void>): Promise<boolean> {
    if (isPlaying() || env.disposed) return false;
    Sys.playbackEnv = env;
    const generation = ++env.playbackGeneration;
    /**
     * 環境の破棄または再生世代の変化から、この処理を中止すべきかを返す。
     */
    const shouldStop = () => env.disposed || generation !== env.playbackGeneration;
    try {
        await action(shouldStop);
        return !shouldStop();
    }
    finally {
        setPlayMode(env, PlayMode.stop);
        env.playback.View__isPlayBack = false;
        if (Sys.playbackEnv === env) Sys.playbackEnv = undefined;
    }
}

/**
 * 再生の排他を取得し、現在の操作履歴を指定モードで再生する。
 */
export async function replay(env: Env, mode: PlayMode): Promise<void> {
    await runPlayback(env, async () => { await playBack(env, mode); });
}
