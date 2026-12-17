/**
 * @file i18n/ts/util.ts
 * @brief DOM取得・配列操作・URL解析と、共通の再生モードを提供する。
 */


/**
 * @brief 停止・通常再生・早送りを区別する再生モード。
 */
export enum PlayMode {
    /**
     * @brief 再生を停止しているモード。
     */
    stop,
    /**
     * @brief 通常の速度で読み上げ・表示を進める再生モード。
     */
    normal,
    /**
     * @brief 読み上げや待機を短縮する早送りモード。
     */
    fastForward,
}

/**
 * @brief 共通の再生モード。作図ごとのモードとは別に保持する。
 */
let thePlayMode : PlayMode  = PlayMode.stop;

/**
 * @brief IDから取得済みのDOM要素へのキャッシュ。
 */
const $dic = new Map<string, HTMLElement>();

/**
 * @brief 共通の再生モードを更新する。
 * @param play_mode 読み上げや待機を制御する再生モード。
 */
export function setPlayMode(play_mode : PlayMode){
    thePlayMode = play_mode;
}

/**
 * @brief 共通の再生モードを返す。
 * @return 共通の再生モード。
 */
export function getPlayMode(){
    return thePlayMode;
}

/**
 * @brief IDに対応するDOM要素をキャッシュから取得し、未取得なら文書から探す。
 * @param id 対象を識別するID。
 * @return 対象のHTML要素。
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
 * @brief IDに対応するDOM要素をdivとして取得する。
 * @param id 対象を識別するID。
 * @return 生成または取得したdiv要素。
 */
export function $div(id : string) : HTMLDivElement {
    return $(id) as HTMLDivElement;
}

/**
 * @brief 処理の前提違反や実行時の失敗を知らせる例外。
 */
export class MyError extends Error {
    /**
     * @brief 例外の最初の発生で通知済みかどうか。
     */
    static visited : boolean = false;
    /**
     * @brief MyErrorの初期状態を、定義に必要な引数と参照から設定する。
     * @param text 処理対象の文字列。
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
 * @brief 条件を満たさないときにMyErrorを送出する。
 * @param b 設定する真偽値。
 * @param msg 表示するメッセージ。
 */
export function assert(b : boolean, msg : string = ""){
    if(!b){
        throw new MyError(msg);
    }
}

/**
 * @brief 条件を満たさないときにMyErrorを送出する。
 * @param b 設定する真偽値。
 * @param msg 表示するメッセージ。
 */
export function check(b : boolean, msg : string = ""){
    if(!b){
        throw new MyError(msg);
    }
}

/**
 * @brief 診断用の文字列をコンソールへ出力する。
 * @param txt 処理対象の文字列。
 */
export function msg(txt : string){
    console.log(txt);
}

/**
 * @brief 指定ミリ秒だけ待機する。共通モードが早送りなら待機を短縮する。
 * @param milliseconds 待機時間。単位はミリ秒。
 * @param fast_sleep 早送り時に使う待機時間。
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
         * @brief 非同期処理を開始し、完了または失敗をPromiseへ通知する。
         * @param resolve コールバックに渡された対象の要素。
         */
        (resolve) => {
        setTimeout(
            /**
             * @brief 指定した待機時間の経過後に処理を実行する。
             */
            ()=>{
            resolve();
        }, milliseconds);
    });
}

/**
 * @brief 0以上n未満の連続する整数を配列で返す。
 * @param n 個数または範囲の大きさ。
 * @return 計算または取得した数値の配列。
 */
export function range(n: number) : number[]{
    return [...Array(n).keys()];
}

/**
 * @brief 空でない配列の末尾要素を返す。
 * @param v 演算または変換の対象となる値の並び。
 * @return 空でない配列の末尾要素。
 */
export function last<T>(v : Array<T>) : T {
    assert(v.length != 0);
    return v[v.length - 1];
}

/**
 * @brief 最初に現れる順序を保ちながら配列の重複を除く。
 * @param v 演算または変換の対象となる値の並び。
 * @return 対象の要素の配列。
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
 * @brief 配列から指定要素を一つ除く。存在確認が有効なら未登録時に例外を送出する。
 * @param v 演算または変換の対象となる値の並び。
 * @param x 2番目の比較・演算対象。
 * @param existence_check 対象要素が存在することを検査するかどうか。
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
 * @brief 数値配列の合計を返す。空配列の合計は0。
 * @param v 演算または変換の対象となる値の並び。
 * @return 数値配列の合計。
 */
export function sum(v : number[]) : number {
    assert(v != undefined);
    if(v.length == 0){
        return 0;
    }

    return v.reduce(
        /**
         * @brief 前の集計値へ現在の要素を取り込む。
         * @param acc 処理対象の数値または添字。
         * @param cur 処理対象の数値または添字。
         * @return 計算または取得した数値。
         */
        (acc, cur) => acc + cur, 0);
}

/**
 * @brief 二つの集合の共通要素を返す。未定義の集合があれば空配列を返す。
 * @param set1 一つ目の集合。
 * @param set2 二つ目の集合。
 * @return 対象の要素の配列。
 */
export function intersection<T>(set1 : Set<T> | undefined, set2 : Set<T> | undefined) : T[] {
    if(set1 == undefined || set2 == undefined){
        return [];
    }

    return Array.from(set1.values()).filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => set2.has(x));
}

/**
 * @brief 配列の要素の並べ替えを列挙する。
 * @param v 演算または変換の対象となる値の並び。
 * @return 処理対象の要素を並べた配列。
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
 * @brief 重複と並び順を無視して同じ要素を含むかを判定する。
 * @param A 1番目の比較・演算対象。
 * @param B 2番目の比較・演算対象。
 * @return 重複と並び順を無視して同じ要素を含むかを表す真偽値。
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
 * @brief 一つ目の配列の全要素が二つ目に含まれるかを判定する。
 * @param A 1番目の比較・演算対象。
 * @param B 2番目の比較・演算対象。
 * @return 一つ目の配列の全要素が二つ目に含まれるかを表す真偽値。
 */
export function isSubSet<T>(A: T[], B: T[]): boolean {
    const setB = new Set<T>(B);

    return A.every(
        /**
         * @brief 各要素が共通条件を満たすかを判定する。
         * @param x 1番目の比較・演算対象。
         * @return 各要素が共通条件を満たすかを表す真偽値。
         */
        x => setB.has(x));
}

/**
 * @brief URLから応答本文を文字列として読み込む。
 * @param fileURL 読み込むファイルのURL。
 * @return 非同期処理の完了時に得られる、生成または取得した文字列。
 */
export async function fetchText(fileURL: string) {
    const response = await fetch(fileURL);
    const text = await response!.text();

    return text;
}


/**
 * @brief 現在のURLをオリジン・パス・クエリの対応表・基準URLに分解する。
 * @return 処理結果を定義された順序で格納した組。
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
         * @brief 列挙した各要素に処理を適用する。
         * @param query 処理対象の文字列。
         */
        query => {
        const [key, value] = query.split("=");
        params.set(decodeURIComponent(key), decodeURIComponent(value));
    });

    return [ parser.origin, parser.pathname, params, url_base];
}
