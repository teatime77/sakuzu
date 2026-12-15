/**
 * DOM取得・配列操作・URL解析と、共通の再生モードを提供する。
 */


/**
 * 停止・通常再生・早送りを区別する再生モード。
 */
export enum PlayMode {
    /**
     * 再生を停止しているモード。
     */
    stop,
    /**
     * 通常の速度で読み上げ・表示を進める再生モード。
     */
    normal,
    /**
     * 読み上げや待機を短縮する早送りモード。
     */
    fastForward,
}

/**
 * 共通の再生モード。作図ごとのモードとは別に保持する。
 */
let thePlayMode : PlayMode  = PlayMode.stop;

/**
 * IDから取得済みのDOM要素へのキャッシュ。
 */
const $dic = new Map<string, HTMLElement>();

/**
 * 共通の再生モードを更新する。
 */
export function setPlayMode(play_mode : PlayMode){
    thePlayMode = play_mode;
}

/**
 * 共通の再生モードを返す。
 */
export function getPlayMode(){
    return thePlayMode;
}

/**
 * IDに対応するDOM要素をキャッシュから取得し、未取得なら文書から探す。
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
 * IDに対応するDOM要素をdivとして取得する。
 */
export function $div(id : string) : HTMLDivElement {
    return $(id) as HTMLDivElement;
}

/**
 * 処理の前提違反や実行時の失敗を知らせる例外。
 */
export class MyError extends Error {
    /**
     * 例外の最初の発生で通知済みかどうか。
     */
    static visited : boolean = false;
    /**
     * MyErrorの初期状態を、定義に必要な引数と参照から設定する。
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
 * 条件を満たさないときにMyErrorを送出する。
 */
export function assert(b : boolean, msg : string = ""){
    if(!b){
        throw new MyError(msg);
    }
}

/**
 * 条件を満たさないときにMyErrorを送出する。
 */
export function check(b : boolean, msg : string = ""){
    if(!b){
        throw new MyError(msg);
    }
}

/**
 * 診断用の文字列をコンソールへ出力する。
 */
export function msg(txt : string){
    console.log(txt);
}

/**
 * 指定ミリ秒だけ待機する。共通モードが早送りなら待機を短縮する。
 */
export async function sleep(milliseconds : number, fast_sleep : number = 1) : Promise<void> {
    if(thePlayMode == PlayMode.fastForward){
        assert(fast_sleep == 1);
        milliseconds = fast_sleep;
    }
    if(1 < milliseconds){
        // msg(`sleep:[${milliseconds}]`);
    }

    return new Promise((resolve) => {
        setTimeout(()=>{
            resolve();
        }, milliseconds);
    });
}

/**
 * 0以上n未満の連続する整数を配列で返す。
 */
export function range(n: number) : number[]{
    return [...Array(n).keys()];
}

/**
 * 空でない配列の末尾要素を返す。
 */
export function last<T>(v : Array<T>) : T {
    assert(v.length != 0);
    return v[v.length - 1];
}

/**
 * 最初に現れる順序を保ちながら配列の重複を除く。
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
 * 配列から指定要素を一つ除く。存在確認が有効なら未登録時に例外を送出する。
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
 * 数値配列の合計を返す。空配列の合計は0。
 */
export function sum(v : number[]) : number {
    assert(v != undefined);
    if(v.length == 0){
        return 0;
    }

    return v.reduce((acc, cur) => acc + cur, 0);
}

/**
 * 二つの集合の共通要素を返す。未定義の集合があれば空配列を返す。
 */
export function intersection<T>(set1 : Set<T> | undefined, set2 : Set<T> | undefined) : T[] {
    if(set1 == undefined || set2 == undefined){
        return [];
    }

    return Array.from(set1.values()).filter(x => set2.has(x));
}

/**
 * 配列の要素の並べ替えを列挙する。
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
 * 重複と並び順を無視して同じ要素を含むかを判定する。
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
 * 一つ目の配列の全要素が二つ目に含まれるかを判定する。
 */
export function isSubSet<T>(A: T[], B: T[]): boolean {
    const setB = new Set<T>(B);

    return A.every(x => setB.has(x));
}

/**
 * URLから応答本文を文字列として読み込む。
 */
export async function fetchText(fileURL: string) {
    const response = await fetch(fileURL);
    const text = await response!.text();

    return text;
}


/**
 * 現在のURLをオリジン・パス・クエリの対応表・基準URLに分解する。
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
    queries.forEach(query => {
        const [key, value] = query.split("=");
        params.set(decodeURIComponent(key), decodeURIComponent(value));
    });

    return [ parser.origin, parser.pathname, params, url_base];
}
