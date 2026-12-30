/**
 * @file src/ts/app/playback_control.ts
 * @brief アプリ全体の再生の排他制御と、対象Envの停止・再生世代を管理する。
 */
import { cancelSpeech, PlayMode } from "@i18n";
import { EnvRegistry, playBack, type Env } from "@plane";

/**
 * @brief アプリ内で再生を所有しているEnvがあるか調べる。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isPlaying(): boolean { return EnvRegistry.playbackEnv !== undefined; }

/**
 * @brief 再生世代を進め、対象の再生を停止状態にする。
 * @param env 状態と表示を所有する作図環境。
 */
export function stop(env: Env): void {
    env.playbackGeneration++;
    if (EnvRegistry.playbackEnv === env) cancelSpeech();
    env.setPlayMode(PlayMode.stop);
}

/**
 * @brief 再生対象Envを占有し、停止要求を照会できる処理を実行する。
 * @param env 状態と表示を所有する作図環境。
 * @param action 操作時に実行する処理。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。非同期の完了時に返す。
 * @details EnvRegistry.playbackEnvでアプリ内の再生を一つに制限する。処理中はEnvの世代と停止モードを照会し、finallyで所有を解除する。
 */
export async function runPlayback(env: Env, action:
    /**
     * @brief 呼出側から渡す処理の入出力を定める。
     * @param shouldStop 停止要求の有無を調べる処理。
     */
    (shouldStop:
    /**
     * @brief 呼出側から渡す処理の入出力を定める。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    () => boolean) => Promise<void>): Promise<boolean> {
    if (isPlaying() || env.disposed) return false;
    EnvRegistry.playbackEnv = env;
    const generation = ++env.playbackGeneration;
    /**
     * @brief 入力値が指定された条件を満たすか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    const shouldStop = () => env.disposed || generation !== env.playbackGeneration;
    try {
        await action(shouldStop);
        return !shouldStop();
    }
    finally {
        env.setPlayMode(PlayMode.stop);
        env.playback.isPlaying = false;
        if (EnvRegistry.playbackEnv === env) EnvRegistry.playbackEnv = undefined;
    }
}

/**
 * @brief 既存の操作記録を指定した速度で再生する。
 * @param env 状態と表示を所有する作図環境。
 * @param mode 設定または実行するモード。
 */
export async function replay(env: Env, mode: PlayMode): Promise<void> {
    await runPlayback(env,
        /**
         * @brief runPlaybackからの呼出しに応じて対象の状態を更新する。
         */
        async () => { await playBack(env, mode); });
}
