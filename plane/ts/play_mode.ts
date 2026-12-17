/**
 * @file plane/ts/play_mode.ts
 * @brief 再生状態は作図ごとに保持し、音声サービスには再生対象の状態だけを通知する。
 */
import { PlayMode, setPlayMode as setSpeechPlayMode } from "@i18n";
import { Sys } from "./env";
import type { Env } from "./env";

/**
 * @brief 共通の再生モードを返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @return 共通の再生モード。
 */
export function getPlayMode(env: Env): PlayMode { return env.playMode; }

/**
 * @brief 共通の再生モードを更新する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param mode 読み上げや待機を制御する再生モード。
 */
export function setPlayMode(env: Env, mode: PlayMode): void {
    env.playMode = mode;
    if (Sys.playbackEnv === env) setSpeechPlayMode(mode);
}
