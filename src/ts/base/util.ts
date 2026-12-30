/**
 * @file i18n/ts/util.ts
 * @brief 再生モード、DOM取得、配列・集合、待機、URL解析の共通処理を提供する。
 */


/**
 * @brief 再生の停止・通常・早送りを表す。
 */
export enum PlayMode {
    /**
     * @brief 再生停止。
     */
    stop,
    /**
     * @brief 通常再生、または図形の通常表示。
     */
    normal,
    /**
     * @brief 早送り再生。
     */
    fastForward,
}

/**
 * @brief 共有待機処理で参照する再生モード。
 */
let thePlayMode : PlayMode  = PlayMode.stop;

/**
 * @brief IDと取得済みDOM要素とのキャッシュ。
 */
const $dic = new Map<string, HTMLElement>();

/**
 * @brief 再生モードを変更する。
 * @param play_mode 実行する再生モード。
 */
export function setPlayMode(play_mode : PlayMode){
    thePlayMode = play_mode;
}

/**
 * @brief 再生モードを取得する。
 * @return 取得・生成した再生の停止・通常・早送り。
 */
export function getPlayMode(){
    return thePlayMode;
}

/**
 * @brief 指定IDに対応するDOM要素を取得する。
 * @param id 対象の識別子。
 * @return 取得・生成したDOM要素。
 */
export function $(id : string) : HTMLElement {
    let ele = $dic.get(id);
    if(ele == undefined){
        ele = document.getElementById(id)!;
        $dic.set(id, ele);
    }

    return ele;
}

/**
 * @brief 指定IDのDOM要素をdivとして取得する。
 * @param id 対象の識別子。
 * @return 取得・生成したDOM要素。
 */
export function $div(id : string) : HTMLDivElement {
    return $(id) as HTMLDivElement;
}
        
/**
 * @brief 処理の不成立を示す例外を表す。
 */
export class MyError extends Error {
    /**
     * @brief レイアウトなどの走査で訪問済みの状態。
     */
    static visited : boolean = false;
    /**
     * @brief 処理の不成立を示す例外を初期化する。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    constructor(text : string = ""){
        super(text);
        if(! MyError.visited){
            MyError.visited = true;
            if(text != ""){
                alert(`${text}\n\n${this.stack}`);
            }
            else{
                alert(this.stack);
            }
        }
    }
}

/**
 * @brief 条件が成立しない場合に例外を送出する。
 * @param b 他方の値。
 * @param msg 条件不成立時の説明。
 */
export function assert(b : boolean, msg : string = ""){
    if(!b){
        throw new MyError(msg);
    }
}    

/**
 * @brief 入力条件が成立しない場合に例外を送出する。
 * @param b 他方の値。
 * @param msg 条件不成立時の説明。
 */
export function check(b : boolean, msg : string = ""){
    if(!b){
        throw new MyError(msg);
    }
}    

/**
 * @brief 診断用の値をコンソールへ出力する。
 * @param txt 表示または取得した文字列。
 */
export function msg(txt : string){
    console.log(txt);
}

/**
 * @brief 再生速度を考慮して指定時間待つ。
 * @param milliseconds 待機時間。単位はms。
 * @param fast_sleep 早送り時の待機時間。単位はms。
 */
export async function sleep(milliseconds : number, fast_sleep : number = 1) : Promise<void> {
    if(thePlayMode == PlayMode.fastForward){
        assert(fast_sleep == 1);
        milliseconds = fast_sleep;
    }
    if(1 < milliseconds){
        // msg(`sleep:[${milliseconds}]`);
    }

    return new Promise(
        /**
         * @brief 非同期処理の完了通知を接続する。
         * @param resolve 待機を完了させる処理。
         */
        (resolve) => {
        setTimeout(
            /**
             * @brief 待機時間後の処理を実行する。
             */
            ()=>{
            resolve();
        }, milliseconds);
    });
}

/**
 * @brief 0以上n未満の連続する整数を配列にする。
 * @param n 要素数または演算の入力値。
 * @return 取得・生成した数値の配列。
 */
export function range(n: number) : number[]{
    return [...Array(n).keys()];
}

/**
 * @brief 空でない配列の末尾要素を取得する。
 * @param v 演算するベクトルまたはコレクションの要素。
 * @return 空でない入力配列の末尾要素。
 */
export function last<T>(v : Array<T>) : T {
    assert(v.length != 0);
    return v[v.length - 1];
}

/**
 * @brief 最初の出現順を保って配列の重複を除く。
 * @param v 演算するベクトルまたはコレクションの要素。
 * @return 取得・生成したの配列。
 */
export function unique<T>(v : Array<T>) : T[] {
    let set = new Set<T>();
    const ret : T[] = [];
    for(const x of v){
        if(!set.has(x)){
            set.add(x);
            ret.push(x);
        }
    }
    return ret;
}

/**
 * @brief 指定要素を配列から除く。
 * @param v 演算するベクトルまたはコレクションの要素。
 * @param x X成分または演算の入力値。
 * @param existence_check 存在を検査する場合はtrue。
 */
export function remove<T>(v : Array<T>, x : T, existence_check : boolean = true){
    const idx = v.indexOf(x);
    if(idx == -1){
        if(existence_check){
            throw new MyError();
        }
    }
    else{
        v.splice(idx, 1);
    }
}

/**
 * @brief 配列の末尾の要素を参照する。
 * @param v 演算するベクトルまたはコレクションの要素。
 * @return 入力配列の末尾要素。空配列ではundefined。
 * @details 配列の末尾を取得する補助処理。
 */
export function lastItem<T>(v : Array<T>) : T {
    return v[v.length - 1];
}

/**
 * @brief 数値配列の合計を求める。
 * @param v 演算するベクトルまたはコレクションの要素。
 * @return 取得・生成した数値。
 */
export function sum(v : number[]) : number {
    assert(v != undefined);
    if(v.length == 0){
        return 0;
    }
    
    return v.reduce(
        /**
         * @brief 現在の要素をここまでの集約値へ反映する。
         * @param acc ここまでに集約した値。
         * @param cur 現在集約している値。
         * @return 取得・生成した数値。
         */
        (acc, cur) => acc + cur, 0);
}

/**
 * @brief 二集合の両方に含まれる要素を集める。
 * @param set1 一方の集合。
 * @param set2 他方の集合。
 * @return 取得・生成したの配列。
 */
export function intersection<T>(set1 : Set<T> | undefined, set2 : Set<T> | undefined) : T[] {
    if(set1 == undefined || set2 == undefined){
        return [];
    }

    return Array.from(set1.values()).filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => set2.has(x));
}

/**
 * @brief 配列の要素を並べ替えた列を列挙する。
 * @param v 演算するベクトルまたはコレクションの要素。
 * @return 取得・生成したの配列の配列。
 */
export function permutation<T>(v : T[]) : T[][] {
    if(v.length == 2){
        return [ [v[0], v[1]], [v[1], v[0]] ];
    }

    const vv : T[][] = [];
    for(const i of range(v.length)){
        const v1 = v.slice();
        const c = v1[i];
        v1.splice(i,  1);

        const vv1 = permutation(v1);
        for(const v2 of vv1){

            v2.unshift(c);
            vv.push(v2);
        }
    }

    return vv;
}

/**
 * @brief 重複を除いた要素の集合が一致するか調べる。
 * @param A 一方の配列または集合。
 * @param B 他方の配列または集合。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function areSetsEqual<T>(A: T[], B: T[]): boolean {
    const setA = new Set<T>(A);
    const setB = new Set<T>(B);

    // Check if sizes are different
    if (setA.size !== setB.size) {
        return false;
    }

    // Check if all elements of setA are present in setB
    for (const element of setA) {
        if (!setB.has(element)) {
            return false;
        }
    }

    return true;
}

/**
 * @brief 一方の全要素が他方に含まれるか調べる。
 * @param A 一方の配列または集合。
 * @param B 他方の配列または集合。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isSubSet<T>(A: T[], B: T[]): boolean {
    const setB = new Set<T>(B);

    return A.every(
        /**
         * @brief すべての要素に要求する条件を判定する。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => setB.has(x));
}

/**
 * @brief URLからテキストを取得する。
 * @param fileURL 取得するファイルのURL。
 * @return 取得・生成した文字列。非同期の完了時に返す。
 */
export async function fetchText(fileURL: string) {
    const response = await fetch(fileURL);
    const text = await response!.text();

    return text;
}


/**
 * @brief 現在のURLを起点・パス・引数・相対参照基準へ分解する。
 * @return 宣言した順に結果を並べた組。
 */
export function parseURL(): [string, string, Map<string, string>, string] {
    const url = document.location.href;
    const parser = new URL(url);
    // console.log(`href:${url} origin:${parser.origin} pathname:${parser.pathname} search:${parser.search}`)
    assert(parser.origin + parser.pathname + parser.search == url);

    const k = parser.pathname.lastIndexOf("/");
    assert(k != -1);
    const url_base = parser.origin + parser.pathname.substring(0, k);
    msg(`url-base: ${url_base}`)

    const queryString = parser.search.substring(1);
    const queries = queryString.split("&");

    const params = new Map<string, string>();
    queries.forEach(
        /**
         * @brief 各要素へ表示・状態の更新を適用する。
         * @param query URLのクエリー文字列。
         */
        query => {
        const [key, value] = query.split("=");
        params.set(decodeURIComponent(key), decodeURIComponent(value));
    });
    
    return [ parser.origin, parser.pathname, params, url_base];
}

/**
 * @brief URLの起点。
 */
export let urlOrigin : string;

/**
 * @brief 現在のURLのクエリー引数。
 */
export let urlParams : Map<string, string>;

/**
 * @brief 相対URLを解決する基準。
 */
export let urlBase   : string;

/**
 * @brief 現在のURLから起点・引数・相対URLの基準を設定する。
 */
export function setUrlOriginParams(){
    [ urlOrigin, , urlParams, urlBase ] = parseURL();
}
