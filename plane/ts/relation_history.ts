/**
 * @file plane/ts/relation_history.ts
 * @brief 幾何関係の配列・集合・対応表の変更を記録し、作図のundo・redoで適用し直す。
 */
import type { Env } from "./env";
/**
 * @brief 関係の変更を記録するコレクションと、undo/redo用の記録形式。
 */
import { MyError } from "@i18n";
/**
 * @brief 集合へ追加した要素を記録する関係変更。
 */
export class T1 {
    /**
     * @brief 変更記録が参照する元の集合。
     */
    set   : Set<any>;
    /**
     * @brief 対象が保持する値。
     */
    value : any;

    /**
     * @brief T1の初期状態を、定義に必要な引数と参照から設定する。
     * @param set 対象の集合。
     * @param value 判定・変換・設定の対象となる値。
     */
    constructor(set : Set<any>, value : any){
        this.set   = set;
        this.value = value;
    }
}

/**
 * @brief 配列の末尾へ追加した要素を記録する関係変更。
 */
export class T2 {
    /**
     * @brief 変更記録が参照する元の配列。
     */
    array : Array<any>;
    /**
     * @brief 対象が保持する値。
     */
    value : any;

    /**
     * @brief T2の初期状態を、定義に必要な引数と参照から設定する。
     * @param array 対象の配列。
     * @param value 判定・変換・設定の対象となる値。
     */
    constructor(array : Array<any>, value  : any){
        this.array = array;
        this.value = value;
    }
}

/**
 * @brief 配列から削除した要素と元の位置を記録する関係変更。
 */
export class T3 {
    /**
     * @brief 変更記録が参照する元の配列。
     */
    array : Array<any>;
    /**
     * @brief 対象が保持する値。
     */
    value : any;
    /**
     * @brief 配列または操作列の現在位置。
     */
    index : number;

    /**
     * @brief T3の初期状態を、定義に必要な引数と参照から設定する。
     * @param array 対象の配列。
     * @param value 判定・変換・設定の対象となる値。
     * @param index 対象要素の添字。
     */
    constructor(array : Array<any>, value : any, index : number){
        this.array = array;
        this.value = value;
        this.index = index;
    }
}

/**
 * @brief 対応表へ登録したキーと値を記録する関係変更。
 */
export class T4 {
    /**
     * @brief 登録変更を記録する元の対応表。
     */
    map   : Map<any,any>;
    /**
     * @brief 対応表の登録・参照に用いるキー。
     */
    key   : any;
    /**
     * @brief 対象が保持する値。
     */
    value : any;

    /**
     * @brief T4の初期状態を、定義に必要な引数と参照から設定する。
     * @param map キーと値の対応表。
     * @param key 対象の値を引くキー。
     * @param value 判定・変換・設定の対象となる値。
     */
    constructor(map : Map<any,any>, key : any, value : any){
        this.map   = map;
        this.key   = key;
        this.value = value;
    }
}

/**
 * @brief 集合・配列・対応表の変更記録の共用体。
 */
export type RelationLog = T1|T2|T3|T4;

/**
 * @brief 生のコレクションへ逆順に適用し、復元操作自体はログへ追加しない。
 * @param logs 登録した図形関係の記録。
 */
export function undoRelationLogs(logs: readonly RelationLog[]): void {
    for (let i = logs.length - 1; i >= 0; i--) {
        const log = logs[i];
        if (log instanceof T1) log.set.delete(log.value);
        else if (log instanceof T2) log.array.pop();
        else if (log instanceof T3) log.array.splice(log.index, 0, log.value);
        else log.map.delete(log.key);
    }
}

/**
 * @brief Undo時と同じコレクションへ正順に適用する。入れ子の集合も元の参照を保つ。
 * @param logs 登録した図形関係の記録。
 */
export function redoRelationLogs(logs: readonly RelationLog[]): void {
    for (const log of logs) {
        if (log instanceof T1) log.set.add(log.value);
        else if (log instanceof T2) log.array.push(log.value);
        else if (log instanceof T3) log.array.splice(log.index, 1);
        else log.map.set(log.key, log.value);
    }
}

/**
 * @brief 要素の追加を作図の関係履歴へ記録する集合。
 */
export class MySet<T> {
    /**
     * @brief 履歴対応コレクションの内部の格納領域。
     */
    protected data: Set<T> = new Set<T>();

    /**
     * @brief MySetの初期状態を、定義に必要な引数と参照から設定する。
     * @param env この対象が所属する作図環境。
     * @param data 処理対象の入力データ。
     */
    constructor(
        /**
         * @brief この対象が所属する作図環境。
         */
         readonly env: Env, data: T[] = []){
        this.data = new Set<T>(data);
    }

    /**
     * @brief 内部の集合を空にする。この初期化操作は履歴へ追加しない。
     */
    clear(){
        this.data.clear();
    }

    /**
     * @brief 未登録の値を追加し、その追加を関係履歴へ記録する。
     * @param value 判定・変換・設定の対象となる値。
     */
    add(value: T): void {
        if(!this.data.has(value)){
            this.data.add(value);

            this.env.view!.relationLogs.push(new T1(this.data, value));
        }
    }

    /**
     * @brief 内部の集合が指定値を含むかを返す。
     * @param item 対象の集合要素。
     * @return 内部の集合が指定値を含むかを表す真偽値。
     */
    has(item: T): boolean {
      return this.data.has(item);
    }

    /**
     * @brief 内部の集合の値を列挙するイテレーターを返す。
     * @return 対象の要素またはキーと値の組を順に取り出す反復子。
     */
    values(){
        return this.data.values();
    }

    /**
     * @brief 内部の集合の各要素に対して指定処理を呼ぶ。
     * @param callback 各要素に対して呼び出す処理。
     * @param thisArg コールバック呼出時に使うthis。
     */
    forEach(callback:
        /**
         * @brief 呼出元から値を受け取る関数の型を定義する。
         * @param value 判定・変換・設定の対象となる値。
         * @param value2 集合の各要素。valueと同じ値を渡す。
         * @param set 対象の集合。
         */
        (value: T, value2: T, set: Set<T>) => void, thisArg?: any): void {
      this.data.forEach(callback, thisArg);
    }

    /**
     * @brief 集合の要素を新しい配列として返す。
     * @return 対象の要素の配列。
     */
    toArray(): T[] {
      return Array.from(this.data);
    }

    /**
     * @brief 集合の要素を順に列挙する。
     * @return 対象の要素またはキーと値の組を順に取り出す反復子。
     */
    [Symbol.iterator](): Iterator<T>{
        return this.data.values();
    }
}

/**
 * @brief 要素の追加・削除を作図の関係履歴へ記録する配列。
 */
export class MyArray<T> {
    /**
     * @brief 履歴対応コレクションの内部の格納領域。
     */
    private data: T[] = [];

    /**
     * @brief MyArrayの初期状態を、定義に必要な引数と参照から設定する。
     * @param env この対象が所属する作図環境。
     * @param initialData 集合の初期要素。
     */
    constructor(
        /**
         * @brief この対象が所属する作図環境。
         */
         readonly env: Env, initialData: T[] = []) {
      this.data = initialData;
    }

    /**
     * @brief 内部の配列を空にする。この初期化操作は履歴へ追加しない。
     */
    clear(){
        this.data = [];
    }

    /**
     * @brief 条件に合う要素を持つ、同じ環境の新しい履歴対応配列を返す。
     * @param callback 各要素に対して呼び出す処理。
     * @return 条件に合う要素を持つ、同じ環境の新しい履歴対応配列。
     */
    filter(callback:
        /**
         * @brief 呼出元から値を受け取る関数の型を定義する。
         * @param item 対象の集合要素。
         * @param index 対象要素の添字。
         * @param array 対象の配列。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        (item: T, index: number, array: T[]) => boolean): MyArray<T> {
      const filteredArray = this.data.filter(callback);
      return new MyArray<T>(this.env, filteredArray);
    }

    /**
     * @brief 内部の配列への参照を返す。コピーは作らない。
     * @return 対象の要素の配列。
     */
    toArray(): T[] {
        return this.data;
    }

    /**
     * @brief いずれかの要素が指定条件を満たすかを返す。
     * @param fnc 対象ごとに呼び出す処理。
     * @return いずれかの要素が指定条件を満たすかを表す真偽値。
     */
    some(fnc :
        /**
         * @brief 呼出元から値を受け取る関数の型を定義する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        (x:T)=>boolean){
        return this.data.some(fnc);
    }

    /**
     * @brief 指定条件を最初に満たす要素を返す。
     * @param fnc 対象ごとに呼び出す処理。
     * @return 対象の要素。取得・生成できない場合はundefined。
     */
    find(fnc :
        /**
         * @brief 呼出元から値を受け取る関数の型を定義する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        (x:T)=>boolean){
        return this.data.find(fnc);
    }

    /**
     * @brief 末尾へ値を追加し、その追加を関係履歴へ記録する。
     * @param value 判定・変換・設定の対象となる値。
     */
    push(value : T){
        this.data.push(value);

        this.env.view!.relationLogs.push(new T2(this.data, value));
    }

    /**
     * @brief 内部配列を一段平坦化した通常の配列を返す。
     * @return 処理対象の要素を並べた配列。
     */
    flat(){
        return this.data.flat();
    }

    /**
     * @brief 内部配列を先頭から列挙するイテレーターを返す。
     * @return 対象の要素またはキーと値の組を順に取り出す反復子。
     */
    [Symbol.iterator](): Iterator<T> {
        let index = 0;
        const array = this.data;

        return {
            /**
             * @brief 次の配列要素、または列挙完了の印を返す。
             * @return 対象の要素またはキーと値の組を順に取り出す反復子。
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
     * @brief 登録済みの値を配列から取り除き、値と元の添字を関係履歴へ記録する。
     * @param x 1番目の比較・演算対象。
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
 * @brief キーと値の登録を作図の関係履歴へ記録する対応表。
 */
export class MyMap<K, V> {
    /**
     * @brief キーと値を保持する内部のMap。
     */
    private map: Map<K, V> = new Map<K, V>();

    /**
     * @brief MyMapの初期状態を、定義に必要な引数と参照から設定する。
     * @param env この対象が所属する作図環境。
     */
    constructor(
        /**
         * @brief この対象が所属する作図環境。
         */
         readonly env: Env) {}

    /**
     * @brief 未登録のキーだけを追加し、キーと値を関係履歴へ記録する。既存キーの上書きは行わない。
     * @param key 対象の値を引くキー。
     * @param value 判定・変換・設定の対象となる値。
     */
    set(key: K, value: V): void {
        if(!this.map.has(key)){

            this.map.set(key, value);

            this.env.view!.relationLogs.push(new T4(this.map, key, value));
        }
    }

    /**
     * @brief 指定キーに対応する値を返す。
     * @param key 対象の値を引くキー。
     * @return キーに対応する値。取得・生成できない場合はundefined。
     */
    get(key: K): V | undefined {
      return this.map.get(key);
    }

    /**
     * @brief 内部のMapを空にする。この初期化は履歴へ追加しない。
     */
    clear(){
        this.map.clear();
    }

    /**
     * @brief 内部の対応表のキーと値の組を列挙する。
     * @return 対象の要素またはキーと値の組を順に取り出す反復子。
     */
    entries() {
        return this.map.entries();
    }

    /**
     * @brief 登録されたキーを列挙する。
     * @return 対象の要素またはキーと値の組を順に取り出す反復子。
     */
    keys(){
        return this.map.keys();
    }

    /**
     * @brief 登録された値を列挙する。
     * @return 対象の要素またはキーと値の組を順に取り出す反復子。
     */
    values(){
        return this.map.values();
    }
}
