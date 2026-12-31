/**
 * @file src/ts/base/index.ts
 * @brief 翻訳、音声、二次元ベクトル、UI配置計算の共通APIを公開する。
 */

export { AbstractSpeech, getIdFromText, initI18n, AppMode, appMode, Reading, token, TT, upperLatinLetters, isEdge, EngTextToId, textLanguageCode, setTextLanguageCode, loadTranslationMap } from "./reading.js";
export { applyI18n, loadUiLocale, notifyLanguageChange, onLanguageChange, setI18nText, setI18nTitle, t, translateCategoryName, translateTheoremName } from "./i18n_ui.js";

export type { Readable } from "./reading.js";

export { check, assert, SakuzuError, msg, getPlayMode, PlayMode, range, sleep, fetchText, remove, lastItem } from "./util.js";

export { $, $div, sum, last, permutation, areSetsEqual, isSubSet, intersection, unique, setPlayMode, parseURL, urlOrigin, urlParams, urlBase, setUrlOriginParams } from "./util.js";

export { Speech, setOnSpeak, langCodeList, voiceLanguageCode, initSpeech, setVoiceLanguageCode, cancelSpeech, disposeSpeech } from "./speech.js";

export { Vec2 } from "./vector.js";



