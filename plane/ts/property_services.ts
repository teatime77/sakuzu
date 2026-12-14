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
