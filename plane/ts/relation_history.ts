/**
 * 幾何関係の配列・集合・対応表の変更を記録し、作図のundo・redoで適用し直す。
 */
import type { Env } from "./env";
/** 関係の変更を記録するコレクションと、undo/redo用の記録形式。 */
import { MyError } from "@i18n";
/**
 * 集合へ追加した要素を記録する関係変更。
 */
export class T1 {
    /**
     * 変更記録が参照する元の集合。
     */
    set   : Set<any>;
    /**
     * 対象が保持する値。
     */
    value : any;

    /**
     * T1の初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(set : Set<any>, value : any){
        this.set   = set;
        this.value = value;
    }
}

/**
 * 配列の末尾へ追加した要素を記録する関係変更。
 */
export class T2 {
    /**
     * 変更記録が参照する元の配列。
     */
    array : Array<any>;
    /**
     * 対象が保持する値。
     */
    value : any;

    /**
     * T2の初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(array : Array<any>, value  : any){
        this.array = array;
        this.value = value;
    }
}

/**
 * 配列から削除した要素と元の位置を記録する関係変更。
 */
export class T3 {
    /**
     * 変更記録が参照する元の配列。
     */
    array : Array<any>;
    /**
     * 対象が保持する値。
     */
    value : any;
    /**
     * 配列または操作列の現在位置。
     */
    index : number;

    /**
     * T3の初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(array : Array<any>, value : any, index : number){
        this.array = array;
        this.value = value;
        this.index = index;
    }
}

/**
 * 対応表へ登録したキーと値を記録する関係変更。
 */
export class T4 {
    /**
     * 登録変更を記録する元の対応表。
     */
    map   : Map<any,any>;
    /**
     * 対応表の登録・参照に用いるキー。
     */
    key   : any;
    /**
     * 対象が保持する値。
     */
    value : any;

    /**
     * T4の初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(map : Map<any,any>, key : any, value : any){
        this.map   = map;
        this.key   = key;
        this.value = value;
    }
}

/**
 * 集合・配列・対応表の変更記録の共用体。
 */
export type RelationLog = T1|T2|T3|T4;

/** 生のコレクションへ逆順に適用し、復元操作自体はログへ追加しない。 */
export function undoRelationLogs(logs: readonly RelationLog[]): void {
    for (let i = logs.length - 1; i >= 0; i--) {
        const log = logs[i];
        if (log instanceof T1) log.set.delete(log.value);
        else if (log instanceof T2) log.array.pop();
        else if (log instanceof T3) log.array.splice(log.index, 0, log.value);
        else log.map.delete(log.key);
    }
}

/** Undo時と同じコレクションへ正順に適用する。入れ子の集合も元の参照を保つ。 */
export function redoRelationLogs(logs: readonly RelationLog[]): void {
    for (const log of logs) {
        if (log instanceof T1) log.set.add(log.value);
        else if (log instanceof T2) log.array.push(log.value);
        else if (log instanceof T3) log.array.splice(log.index, 1);
        else log.map.set(log.key, log.value);
    }
}

/**
 * 要素の追加を作図の関係履歴へ記録する集合。
 */
export class MySet<T> {
    /**
     * 履歴対応コレクションの内部の格納領域。
     */
    protected data: Set<T> = new Set<T>();

    /**
     * MySetの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** この対象が所属する作図環境。 */ readonly env: Env, data: T[] = []){
        this.data = new Set<T>(data);
    }

    /**
     * 内部の集合を空にする。この初期化操作は履歴へ追加しない。
     */
    clear(){
        this.data.clear();
    }

    /**
     * 未登録の値を追加し、その追加を関係履歴へ記録する。
     */
    add(value: T): void {
        if(!this.data.has(value)){
            this.data.add(value);

            this.env.view!.relationLogs.push(new T1(this.data, value));
        }
    }

    /**
     * 内部の集合が指定値を含むかを返す。
     */
    has(item: T): boolean {
      return this.data.has(item);
    }

    /**
     * 内部の集合の値を列挙するイテレーターを返す。
     */
    values(){
        return this.data.values();
    }

    /**
     * 内部の集合の各要素に対して指定処理を呼ぶ。
     */
    forEach(callback: (value: T, value2: T, set: Set<T>) => void, thisArg?: any): void {
      this.data.forEach(callback, thisArg);
    }

    /**
     * 集合の要素を新しい配列として返す。
     */
    toArray(): T[] {
      return Array.from(this.data);
    }

    /**
     * 集合の要素を順に列挙する。
     */
    [Symbol.iterator](): Iterator<T>{
        return this.data.values();
    }
}

/**
 * 要素の追加・削除を作図の関係履歴へ記録する配列。
 */
export class MyArray<T> {
    /**
     * 履歴対応コレクションの内部の格納領域。
     */
    private data: T[] = [];

    /**
     * MyArrayの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** この対象が所属する作図環境。 */ readonly env: Env, initialData: T[] = []) {
      this.data = initialData;
    }

    /**
     * 内部の配列を空にする。この初期化操作は履歴へ追加しない。
     */
    clear(){
        this.data = [];
    }

    /**
     * 条件に合う要素を持つ、同じ環境の新しい履歴対応配列を返す。
     */
    filter(callback: (item: T, index: number, array: T[]) => boolean): MyArray<T> {
      const filteredArray = this.data.filter(callback);
      return new MyArray<T>(this.env, filteredArray);
    }

    /**
     * 内部の配列への参照を返す。コピーは作らない。
     */
    toArray(): T[] {
        return this.data;
    }

    /**
     * いずれかの要素が指定条件を満たすかを返す。
     */
    some(fnc : (x:T)=>boolean){
        return this.data.some(fnc);
    }

    /**
     * 指定条件を最初に満たす要素を返す。
     */
    find(fnc : (x:T)=>boolean){
        return this.data.find(fnc);
    }

    /**
     * 末尾へ値を追加し、その追加を関係履歴へ記録する。
     */
    push(value : T){
        this.data.push(value);

        this.env.view!.relationLogs.push(new T2(this.data, value));
    }

    /**
     * 内部配列を一段平坦化した通常の配列を返す。
     */
    flat(){
        return this.data.flat();
    }

    /**
     * 内部配列を先頭から列挙するイテレーターを返す。
     */
    [Symbol.iterator](): Iterator<T> {
        let index = 0;
        const array = this.data;

        return {
            /**
             * 次の配列要素、または列挙完了の印を返す。
             */
            next(): IteratorResult<T> {
                if (index < array.length) {
                    return { value: array[index++], done: false };
                } else {
                    return { value: undefined, done: true };
                }
            },
        };
    }

    /**
     * 登録済みの値を配列から取り除き、値と元の添字を関係履歴へ記録する。
     */
    remove(x : T){
        const index = this.data.indexOf(x);
        if(index == -1){
            throw new MyError();
        }
        else{
            const value = this.data[index];
            this.data.splice(index, 1);

            this.env.view!.relationLogs.push(new T3(this.data, value, index));
        }
    }
}

/**
 * キーと値の登録を作図の関係履歴へ記録する対応表。
 */
export class MyMap<K, V> {
    /**
     * キーと値を保持する内部のMap。
     */
    private map: Map<K, V> = new Map<K, V>();

    /**
     * MyMapの初期状態を、定義に必要な引数と参照から設定する。
     */
    constructor(/** この対象が所属する作図環境。 */ readonly env: Env) {}

    /**
     * 未登録のキーだけを追加し、キーと値を関係履歴へ記録する。既存キーの上書きは行わない。
     */
    set(key: K, value: V): void {
        if(!this.map.has(key)){

            this.map.set(key, value);

            this.env.view!.relationLogs.push(new T4(this.map, key, value));
        }
    }

    /**
     * 指定キーに対応する値を返す。
     */
    get(key: K): V | undefined {
      return this.map.get(key);
    }

    /**
     * 内部のMapを空にする。この初期化は履歴へ追加しない。
     */
    clear(){
        this.map.clear();
    }

    /**
     * 内部の対応表のキーと値の組を列挙する。
     */
    entries() {
        return this.map.entries();
    }

    /**
     * 登録されたキーを列挙する。
     */
    keys(){
        return this.map.keys();
    }

    /**
     * 登録された値を列挙する。
     */
    values(){
        return this.map.values();
    }
}
