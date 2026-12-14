/** 属性の状態・画面への接続・setter呼び出し。図形やツールから利用できる補助処理。 */
import type { Widget } from "./json";
import type { ShapesProperty } from "./property";

export const PropertyState = {
    ShapesProperty__one : undefined as undefined | ShapesProperty,
};

/** ツールから属性画面への接続。属性画面からツールへの依存を逆流させない。 */
export interface PropertyServices {
    showProperty(widget: Widget | Widget[], nest: number): void;
}

export let propertyServices: PropertyServices;

export function setPropertyServices(services: PropertyServices): void {
    propertyServices = services;
}

function setterName(name : string) : string {
    return "set" + name[0].toUpperCase() + name.substring(1);
}

export function setProperty(obj : any, property_name : string, newValue : any){
    const setter_name = setterName(property_name);
    if(obj[setter_name] != undefined){
        obj[setter_name](newValue);
    }
    else{
        obj[property_name] = newValue;
    }
}
