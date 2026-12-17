/**
 * @file app/playback-control.ts
 * @brief アプリ全体で共有する再生権と、作図環境ごとの再生・停止を管理する。
 */
import { cancelSpeech, PlayMode } from "@i18n";
import { Sys, playBack, setPlayMode, type Env } from "@plane";

/**
 * @brief アプリ内で再生権を保持している作図環境があるかを返す。
 * @return アプリ内で再生権を保持している作図環境があるかを表す真偽値。
 */
export function isPlaying(): boolean { return Sys.playbackEnv !== undefined; }

/**
 * @brief 指定Envの再生世代を進めて停止を要求し、そのEnvの音声と再生モードを止める。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 */
export function stop(env: Env): void {
    env.playbackGeneration++;
    if (Sys.playbackEnv === env) cancelSpeech();
    setPlayMode(env, PlayMode.stop);
}

/**
 * @brief 再生権を取得して処理を実行する。停止判定を渡し、終了時は再生権を解放する。
 * @details 音声を伴う再生はアプリ内で一つだけ実行する。対象Envは完了まで保持する。
 * @details 再生中・破棄済みなら開始せずfalseを返す。実行後に停止要求がなければtrueを返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param action 実行する処理。
 * @return 非同期処理の完了時に得られる、処理を開始して停止要求なしで完了した場合はtrue、開始できなかった場合や中止された場合はfalse。
 */
export async function runPlayback(env: Env, action:
    /**
     * @brief 呼出元から値を受け取る関数の型を定義する。
     * @param shouldStop 対象環境の破棄や停止要求を判定する処理。
     */
    (shouldStop:
    /**
     * @brief 呼出元から値を受け取る関数の型を定義する。
     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
     */
    () => boolean) => Promise<void>): Promise<boolean> {
    if (isPlaying() || env.disposed) return false;
    Sys.playbackEnv = env;
    const generation = ++env.playbackGeneration;
    /**
     * @brief 環境の破棄または再生世代の変化から、この処理を中止すべきかを返す。
     * @return 環境の破棄または再生世代の変化から、この処理を中止すべきかを表す真偽値。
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
 * @brief 再生の排他を取得し、現在の操作履歴を指定モードで再生する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param mode 読み上げや待機を制御する再生モード。
 */
export async function replay(env: Env, mode: PlayMode): Promise<void> {
    await runPlayback(env,
        /**
         * @brief 呼出先から渡された値に応じて処理を実行する。
         */
        async () => { await playBack(env, mode); });
}
