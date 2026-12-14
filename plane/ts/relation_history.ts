import type { Env } from "./env";
/** 関係の変更を記録するコレクションと、undo/redo用の記録形式。 */
import { MyError } from "@i18n";
export class T1 {
    set   : Set<any>;
    value : any;

    constructor(set : Set<any>, value : any){
        this.set   = set;
        this.value = value;
    }
}

export class T2 {
    array : Array<any>;
    value : any;

    constructor(array : Array<any>, value  : any){
        this.array = array;
        this.value = value;
    }
}

export class T3 {
    array : Array<any>;
    value : any;
    index : number;

    constructor(array : Array<any>, value : any, index : number){
        this.array = array;
        this.value = value;
        this.index = index;
    }
}

export class T4 {
    map   : Map<any,any>;
    key   : any;
    value : any;

    constructor(map : Map<any,any>, key : any, value : any){
        this.map   = map;
        this.key   = key;
        this.value = value;
    }
}

export type RelationLog = T1|T2|T3|T4;

export class MySet<T> {
    protected data: Set<T> = new Set<T>();

    constructor(readonly env: Env, data: T[] = []){
        this.data = new Set<T>(data);
    }

    clear(){
        this.data.clear();
    }

    add(value: T): void {
        if(!this.data.has(value)){
            this.data.add(value);

            this.env.view!.relationLogs.push(new T1(this.data, value));
        }
    }

    has(item: T): boolean {
      return this.data.has(item);
    }

    values(){
        return this.data.values();
    }

    forEach(callback: (value: T, value2: T, set: Set<T>) => void, thisArg?: any): void {
      this.data.forEach(callback, thisArg);
    }

    toArray(): T[] {
      return Array.from(this.data);
    }

    [Symbol.iterator](): Iterator<T>{
        return this.data.values();
    }
}

export class MyArray<T> {
    private data: T[] = [];

    constructor(readonly env: Env, initialData: T[] = []) {
      this.data = initialData;
    }

    clear(){
        this.data = [];
    }

    filter(callback: (item: T, index: number, array: T[]) => boolean): MyArray<T> {
      const filteredArray = this.data.filter(callback);
      return new MyArray<T>(this.env, filteredArray);
    }

    toArray(): T[] {
        return this.data;
    }

    some(fnc : (x:T)=>boolean){
        return this.data.some(fnc);
    }

    find(fnc : (x:T)=>boolean){
        return this.data.find(fnc);
    }

    push(value : T){
        this.data.push(value);

        this.env.view!.relationLogs.push(new T2(this.data, value));
    }

    flat(){
        return this.data.flat();
    }

    [Symbol.iterator](): Iterator<T> {
        let index = 0;
        const array = this.data;

        return {
            next(): IteratorResult<T> {
                if (index < array.length) {
                    return { value: array[index++], done: false };
                } else {
                    return { value: undefined, done: true };
                }
            },
        };
    }

    remove(x : T){
        const index = this.data.indexOf(x);
        if(index == -1){
            throw new MyError();
        }
        else{
            this.data.splice(index, 1);

            const value = this.data[index];
            this.env.view!.relationLogs.push(new T3(this.data, value, index));
        }
    }
}

export class MyMap<K, V> {
    private map: Map<K, V> = new Map<K, V>();

    constructor(readonly env: Env) {}

    set(key: K, value: V): void {
        if(!this.map.has(key)){

            this.map.set(key, value);

            this.env.view!.relationLogs.push(new T4(this.map, key, value));
        }
    }

    get(key: K): V | undefined {
      return this.map.get(key);
    }

    clear(){
        this.map.clear();
    }

    entries() {
        return this.map.entries();
    }

    keys(){
        return this.map.keys();
    }

    values(){
        return this.map.values();
    }
}
