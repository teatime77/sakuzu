/** 起動URLと画像などの参照先。 */
import { parseURL } from "@i18n";

/**
 * 起動URLのオリジン。
 */
export let urlOrigin : string;

/**
 * 起動URLのクエリパラメーターの対応表。
 */
export let urlParams : Map<string, string>;

/**
 * ローカルの画像やデータを読む基準URL。
 */
export let urlBase   : string;

/**
 * 現在のURLからオリジン・クエリ・基準URLを取得する。
 */
export function setUrlOriginParams(){
    [ urlOrigin, , urlParams, urlBase ] = parseURL();
}
