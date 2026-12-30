/**
 * @file plane/ts/ui/property_context.ts
 * @brief 属性画面への接続口と、名前からsetterを解決する属性設定を担当する。
 */
import type { Widget } from "../core/json";
import type { Env } from "../core/env";

/**
 * @brief 属性画面への接続契約を表す。
 * @details ツールから属性画面への接続。属性画面からツールへの依存を逆流させない。
 */
export interface PropertyServices {
    /**
     * @brief 対象の属性一覧と編集部品を所属画面へ表示する。
     * @param env 状態と表示を所有する作図環境。
     * @param widget 属性を変更する要素。
     * @param nest 診断表示の階層の深さ。
     */
    showProperty(env: Env, widget: Widget | Widget[], nest: number): void;
}

/**
 * @brief bootstrap.tsが接続する属性画面への呼出先。
 */
export let propertyServices: PropertyServices;

/**
 * @brief 属性画面を表示する接続口を登録する。
 * @param services 上位モジュールから接続する呼出先。
 */
export function setPropertyServices(services: PropertyServices): void {
    propertyServices = services;
}

/**
 * @brief 属性名から対応するsetterの名前を生成する。
 * @param name 対象の名前。
 * @return 取得・生成した文字列。
 */
function setterName(name : string) : string {
    return "set" + name[0].toUpperCase() + name.substring(1);
}

/**
 * @brief 名前に対応するsetterを優先し、なければ属性へ値を代入する。
 * @param obj 変換・探索・復元する値。
 * @param property_name 取得または変更する属性名。
 * @param newValue 変更後の値。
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
