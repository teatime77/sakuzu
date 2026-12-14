/** 音声を伴う再生はアプリ内で一つ。処理の対象Envは完了まで保持する。 */
import { cancelSpeech, PlayMode } from "@i18n";
import { Sys, playBack, setPlayMode, type Env } from "@plane";

export function isPlaying(): boolean { return Sys.playbackEnv !== undefined; }

export function stop(env: Env): void {
    env.playbackGeneration++;
    if (Sys.playbackEnv === env) cancelSpeech();
    setPlayMode(env, PlayMode.stop);
}

export async function runPlayback(env: Env, action: (shouldStop: () => boolean) => Promise<void>): Promise<boolean> {
    if (isPlaying() || env.disposed) return false;
    Sys.playbackEnv = env;
    const generation = ++env.playbackGeneration;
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

export async function replay(env: Env, mode: PlayMode): Promise<void> {
    await runPlayback(env, async () => { await playBack(env, mode); });
}
