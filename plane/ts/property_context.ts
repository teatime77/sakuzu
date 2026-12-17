/**
 * @file plane/ts/property_context.ts
 * @brief 属性の状態・画面への接続・setter呼び出し。図形やツールから利用できる補助処理。
 */
import type { Widget } from "./json";
import type { Env } from "./env";

/**
 * @brief ツールから属性画面への接続。属性画面からツールへの依存を逆流させない。
 */
export interface PropertyServices {
    /**
     * @brief 対象の属性を列挙し、種類に応じた編集部品を属性画面へ配置する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param widget 処理対象の表示要素。
     * @param nest 再帰処理または表示のネストの深さ。
     */
    showProperty(env: Env, widget: Widget | Widget[], nest: number): void;
}

/**
 * @brief 起動時に接続する属性画面の表示処理。
 */
export let propertyServices: PropertyServices;

/**
 * @brief 属性画面の表示サービスを起動時に接続する。
 * @param services 画面本体と下位クラスを接続するサービス。
 */
export function setPropertyServices(services: PropertyServices): void {
    propertyServices = services;
}

/**
 * @brief 属性名の先頭を大文字にしてsetter名を生成する。
 * @param name 対象を識別する名前。
 * @return 生成または取得した文字列。
 */
function setterName(name : string) : string {
    return "set" + name[0].toUpperCase() + name.substring(1);
}

/**
 * @brief 対応するsetterがあれば呼び、なければ属性へ直接値を代入する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @param property_name 処理する属性の名前。
 * @param newValue 変更後の属性値。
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
