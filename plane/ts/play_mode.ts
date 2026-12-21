/**
 * @file plane/ts/play_mode.ts
 * @brief 所属Envに保持した再生モードの取得・変更を行う。
 */
import { PlayMode, setPlayMode as setSpeechPlayMode } from "@i18n";
import { Sys } from "./env";
import type { Env } from "./env";

/**
 * @brief 再生モードを取得する。
 * @param env 状態と表示を所有する作図環境。
 * @return 取得・生成した再生の停止・通常・早送り。
 */
export function getPlayMode(env: Env): PlayMode { return env.playMode; }

/**
 * @brief 再生モードを変更する。
 * @param env 状態と表示を所有する作図環境。
 * @param mode 設定または実行するモード。
 */
export function setPlayMode(env: Env, mode: PlayMode): void {
    env.playMode = mode;
    if (Sys.playbackEnv === env) setSpeechPlayMode(mode);
}
