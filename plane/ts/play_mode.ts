/** 再生状態は作図ごとに保持し、音声サービスには再生対象の状態だけを通知する。 */
import { PlayMode, setPlayMode as setSpeechPlayMode } from "@i18n";
import { Sys } from "./env";
import type { Env } from "./env";

/**
 * 共通の再生モードを返す。
 */
export function getPlayMode(env: Env): PlayMode { return env.playMode; }

/**
 * 共通の再生モードを更新する。
 */
export function setPlayMode(env: Env, mode: PlayMode): void {
    env.playMode = mode;
    if (Sys.playbackEnv === env) setSpeechPlayMode(mode);
}
