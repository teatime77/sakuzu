/**
 * @file src/ts/interaction/property_context.ts
 * @brief 名前からsetterを解決する属性設定を担当する。
 */

/**
 * @brief 属性名から対応するsetterの名前を生成する。
 * @param name 対象の名前。
 * @return 取得・生成した文字列。
 */
function setterName(name: string): string {
    return "set" + name[0].toUpperCase() + name.substring(1);
}

/**
 * @brief 名前に対応するsetterを優先し、なければ属性へ値を代入する。
 * @param obj 変換・探索・復元する値。
 * @param property_name 取得または変更する属性名。
 * @param newValue 変更後の値。
 */
export function setProperty(obj: any, property_name: string, newValue: any): void {
    const setter_name = setterName(property_name);
    if (obj[setter_name] != undefined) {
        obj[setter_name](newValue);
    }
    else {
        obj[property_name] = newValue;
    }
}
