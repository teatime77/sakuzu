/** 起動URLと画像などの参照先。 */
import { parseURL } from "@i18n";

export let urlOrigin : string;

export let urlParams : Map<string, string>;

export let urlBase   : string;

export function setUrlOriginParams(){
    [ urlOrigin, , urlParams, urlBase ] = parseURL();
}
