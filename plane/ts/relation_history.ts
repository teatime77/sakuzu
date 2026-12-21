/**
 * @file plane/ts/relation_history.ts
 * @brief 幾何関係のコレクションと、変更時に所属Viewへ追加する記録を定義する。
 */
import type { Env } from "./env";
import { MyError } from "@i18n";
/**
 * @brief 集合へ追加した値の記録を表す。
 */
export class T1 {
    /**
     * @brief 記録対象の集合。
     */
    set   : Set<any>;
    /**
     * @brief 保持または設定する値。
     */
    value : any;

    /**
     * @brief 集合へ追加した値の記録を初期化する。
     * @param set 対象の集合。
     * @param value 設定または比較する値。
     */
    constructor(set : Set<any>, value : any){
        this.set   = set;
        this.value = value;
    }
}

/**
 * @brief 配列へ追加した値の記録を表す。
 */
export class T2 {
    /**
     * @brief 記録対象の配列。
     */
    array : Array<any>;
    /**
     * @brief 保持または設定する値。
     */
    value : any;

    /**
     * @brief 配列へ追加した値の記録を初期化する。
     * @param array 対象の配列。
     * @param value 設定または比較する値。
     */
    constructor(array : Array<any>, value  : any){
        this.array = array;
        this.value = value;
    }
}

/**
 * @brief 配列から除いた位置と値の記録を表す。
 */
export class T3 {
    /**
     * @brief 記録対象の配列。
     */
    array : Array<any>;
    /**
     * @brief 保持または設定する値。
     */
    value : any;
    /**
     * @brief 次に読む位置または対象の添字。
     */
    index : number;

    /**
     * @brief 配列から除いた位置と値の記録を初期化する。
     * @param array 対象の配列。
     * @param value 設定または比較する値。
     * @param index 対象の添字。
     */
    constructor(array : Array<any>, value : any, index : number){
        this.array = array;
        this.value = value;
        this.index = index;
    }
}

/**
 * @brief 辞書へ追加したキーと値の記録を表す。
 */
export class T4 {
    /**
     * @brief 関連図の表示領域、または対応を保持する辞書。
     */
    map   : Map<any,any>;
    /**
     * @brief 辞書のキー。
     */
    key   : any;
    /**
     * @brief 保持または設定する値。
     */
    value : any;

    /**
     * @brief 辞書へ追加したキーと値の記録を初期化する。
     * @param map 対象の辞書。
     * @param key 辞書のキー。
     * @param value 設定または比較する値。
     */
    constructor(map : Map<any,any>, key : any, value : any){
        this.map   = map;
        this.key   = key;
        this.value = value;
    }
}

/**
 * @brief コレクションの変更記録の共通型を表す。
 */
export type RelationLog = T1|T2|T3|T4;

/**
 * @brief 変更を記録する集合を表す。
 */
export class MySet<T> {
    /**
     * @brief 登録値を重複なく保持する内部集合。
     */
    protected data: Set<T> = new Set<T>();

    /**
     * @brief 変更を記録する集合を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param data 渡す初期値または処理対象の値。
     */
    constructor(readonly env: Env, data: T[] = []){
        this.data = new Set<T>(data);
    }

    /**
     * @brief 保持する要素または入力途中の状態を空にする。
     * @details 内部集合を空にする。関係変更の記録は追加しない。
     */
    clear(){
        this.data.clear();
    }

    /**
     * @brief 未登録の値を集合へ追加し、変更を記録する。
     * @param value 設定または比較する値。
     */
    add(value: T): void {
        if(!this.data.has(value)){
            this.data.add(value);

            this.env.view!.relationLogs.push(new T1(this.data, value));
        }
    }

    /**
     * @brief 集合に指定要素が含まれるか調べる。
     * @param item 現在扱う要素。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    has(item: T): boolean {
      return this.data.has(item);
    }

    /**
     * @brief 保持する値を順に参照するイテレーターを取得する。
     * @return 取得・生成した要素を順に取り出す反復子。
     */
    values(){
        return this.data.values();
    }

    /**
     * @brief 保持する各要素へ指定コールバックを適用する。
     * @param callback 要素ごとに実行する処理。
     * @param thisArg コールバック内のthisとして渡す値。
     */
    forEach(callback:
        /**
         * @brief 呼出側から渡す処理の入出力を定める。
         * @param value 設定または比較する値。
         * @param value2 Set.forEachの互換性のために同じ値を受け取る引数。
         * @param set 対象の集合。
         */
        (value: T, value2: T, set: Set<T>) => void, thisArg?: any): void {
      this.data.forEach(callback, thisArg);
    }

    /**
     * @brief 集合の内容を新しい配列へコピーする。
     * @return 取得・生成したの配列。
     * @details 内部集合の現在の値を新しい配列へコピーする。
     */
    toArray(): T[] {
      return Array.from(this.data);
    }

    /**
     * @brief コレクションの各要素を順に参照するイテレーターを生成する。
     * @return 取得・生成した要素を順に取り出す反復子。
     */
    [Symbol.iterator](): Iterator<T>{
        return this.data.values();
    }
}

/**
 * @brief 変更を記録する配列を表す。
 */
export class MyArray<T> {
    /**
     * @brief 挿入順に保持する内部配列。
     */
    private data: T[] = [];

    /**
     * @brief 変更を記録する配列を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param initialData 内部コレクションの初期値。
     */
    constructor(readonly env: Env, initialData: T[] = []) {
      this.data = initialData;
    }

    /**
     * @brief 保持する要素または入力途中の状態を空にする。
     * @details 内部配列を空の配列へ置き換える。関係変更の記録は追加しない。
     */
    clear(){
        this.data = [];
    }

    /**
     * @brief 条件を満たす要素を持つ新しいコレクションを作る。
     * @param callback 要素ごとに実行する処理。
     * @return 取得・生成した変更記録付きの配列。
     */
    filter(callback:
        /**
         * @brief 呼出側から渡す処理の入出力を定める。
         * @param item 現在扱う要素。
         * @param index 対象の添字。
         * @param array 対象の配列。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        (item: T, index: number, array: T[]) => boolean): MyArray<T> {
      const filteredArray = this.data.filter(callback);
      return new MyArray<T>(this.env, filteredArray);
    }

    /**
     * @brief 内部配列をそのまま返す。
     * @return 取得・生成したの配列。
     * @details 内部配列そのものを返す。呼出側で直接変更するとpush/removeの関係変更記録を経由しない。
     */
    toArray(): T[] {
        return this.data;
    }

    /**
     * @brief 条件を満たす要素が一つ以上あるか調べる。
     * @param fnc 適用する関数・演算子、または通知先。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    some(fnc :
        /**
         * @brief 呼出側から渡す処理の入出力を定める。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        (x:T)=>boolean){
        return this.data.some(fnc);
    }

    /**
     * @brief 条件を満たす最初の要素を検索する。
     * @param fnc 適用する関数・演算子、または通知先。
     * @return 条件に一致する対象。見つからない場合はundefined。
     */
    find(fnc :
        /**
         * @brief 呼出側から渡す処理の入出力を定める。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        (x:T)=>boolean){
        return this.data.find(fnc);
    }

    /**
     * @brief 配列末尾へ値を追加し、変更を記録する。
     * @param value 設定または比較する値。
     */
    push(value : T){
        this.data.push(value);

        this.env.view!.relationLogs.push(new T2(this.data, value));
    }

    /**
     * @brief 入れ子の配列を一段平坦化する。
     * @return 取得・生成したの配列。
     */
    flat(){
        return this.data.flat();
    }

    /**
     * @brief コレクションの各要素を順に参照するイテレーターを生成する。
     * @return 取得・生成した要素を順に取り出す反復子。
     */
    [Symbol.iterator](): Iterator<T> {
        let index = 0;
        const array = this.data;

        return {
            /**
             * @brief 読み取り位置を次の要素へ進める。
             * @return 取得・生成した要素を順に取り出す反復子。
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
     * @brief 一致する値の最初の位置を削除し、変更を記録する。
     * @param x X成分または演算の入力値。
     * @details 値がない場合は例外。削除後の同じ添字の値をT3へ記録する実装であり、削除した値そのものを記録する保証はない。
     */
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

/**
 * @brief 変更を記録する辞書を表す。
 */
export class MyMap<K, V> {
    /**
     * @brief 値の置換を行わない内部辞書。
     */
    private map: Map<K, V> = new Map<K, V>();

    /**
     * @brief 変更を記録する辞書を初期化する。
     * @param env 状態と表示を所有する作図環境。
     */
    constructor(readonly env: Env) {}

    /**
     * @brief 未登録のキーと値を辞書へ追加し、変更を記録する。
     * @param key 辞書のキー。
     * @param value 設定または比較する値。
     * @details 既存キーの値は置き換えない。新規キーの挿入だけをT4としてView.relationLogsへ記録する。
     */
    set(key: K, value: V): void {
        if(!this.map.has(key)){

            this.map.set(key, value);

            this.env.view!.relationLogs.push(new T4(this.map, key, value));
        }
    }

    /**
     * @brief キーに対応する値を検索する。
     * @param key 辞書のキー。
     * @return 条件に一致する対象。見つからない場合はundefined。
     */
    get(key: K): V | undefined {
      return this.map.get(key);
    }

    /**
     * @brief 保持する要素または入力途中の状態を空にする。
     * @details 内部辞書を空にする。関係変更の記録は追加しない。
     */
    clear(){
        this.map.clear();
    }

    /**
     * @brief キーと値の組を順に参照するイテレーターを取得する。
     * @return 取得・生成した要素を順に取り出す反復子。
     */
    entries() {
        return this.map.entries();
    }

    /**
     * @brief キーを順に参照するイテレーターを取得する。
     * @return 取得・生成した要素を順に取り出す反復子。
     */
    keys(){
        return this.map.keys();
    }

    /**
     * @brief 保持する値を順に参照するイテレーターを取得する。
     * @return 取得・生成した要素を順に取り出す反復子。
     */
    values(){
        return this.map.values();
    }
}
