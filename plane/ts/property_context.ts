/** 属性の状態・画面への接続・setter呼び出し。図形やツールから利用できる補助処理。 */
import type { Widget } from "./json";
import type { Env } from "./env";

/** ツールから属性画面への接続。属性画面からツールへの依存を逆流させない。 */
export interface PropertyServices {
    /**
     * 対象の属性を列挙し、種類に応じた編集部品を属性画面へ配置する。
     */
    showProperty(env: Env, widget: Widget | Widget[], nest: number): void;
}

/**
 * 起動時に接続する属性画面の表示処理。
 */
export let propertyServices: PropertyServices;

/**
 * 属性画面の表示サービスを起動時に接続する。
 */
export function setPropertyServices(services: PropertyServices): void {
    propertyServices = services;
}

/**
 * 属性名の先頭を大文字にしてsetter名を生成する。
 */
function setterName(name : string) : string {
    return "set" + name[0].toUpperCase() + name.substring(1);
}

/**
 * 対応するsetterがあれば呼び、なければ属性へ直接値を代入する。
 */
export function setProperty(obj : any, property_name : string, newValue : any){
    const setter_name = setterName(property_name);
    if(obj[setter_name] != undefined){
        obj[setter_name](newValue);
    }
    else{
        obj[property_name] = newValue;
    }
}
