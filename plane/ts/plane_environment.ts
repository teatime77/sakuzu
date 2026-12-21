/**
 * @file plane/ts/plane_environment.ts
 * @brief 作図画面のURLの起点とクエリー引数を保持する。
 */
import { parseURL } from "@i18n";

/**
 * @brief URLの起点。
 */
export let urlOrigin : string;

/**
 * @brief 現在のURLのクエリー引数。
 */
export let urlParams : Map<string, string>;

/**
 * @brief 相対URLを解決する基準。
 */
export let urlBase   : string;

/**
 * @brief 現在のURLから起点・引数・相対URLの基準を設定する。
 */
export function setUrlOriginParams(){
    [ urlOrigin, , urlParams, urlBase ] = parseURL();
}
