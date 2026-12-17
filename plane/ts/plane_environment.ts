/**
 * @file plane/ts/plane_environment.ts
 * @brief 起動URLと画像などの参照先。
 */
import { parseURL } from "@i18n";

/**
 * @brief 起動URLのオリジン。
 */
export let urlOrigin : string;

/**
 * @brief 起動URLのクエリパラメーターの対応表。
 */
export let urlParams : Map<string, string>;

/**
 * @brief ローカルの画像やデータを読む基準URL。
 */
export let urlBase   : string;

/**
 * @brief 現在のURLからオリジン・クエリ・基準URLを取得する。
 */
export function setUrlOriginParams(){
    [ urlOrigin, , urlParams, urlBase ] = parseURL();
}
