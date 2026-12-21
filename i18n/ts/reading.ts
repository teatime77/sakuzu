/**
 * @file i18n/ts/reading.ts
 * @brief 翻訳表と置換を含む読み上げ文を管理し、発話内の文字位置を対応付ける。
 */

import { assert, fetchText, msg, MyError, parseURL, range } from "./util.js";


/**
 * @brief URLの起点。
 */
let urlOrigin : string;
/**
 * @brief 現在のURLのクエリー引数。
 */
let urlParams : Map<string, string>;
/**
 * @brief 相対URLを解決する基準。
 */
let urlBase   : string;

/**
 * @brief URLから選ぶ編集・再生モード。
 */
export let appMode : AppMode;
/**
 * @brief Edgeとして識別したブラウザーかどうか。
 */
export let isEdge : boolean = false;

/**
 * @brief 編集画面と再生画面の区別を表す。
 */
export enum AppMode {
    /**
     * @brief 編集操作のボタン。
     */
    edit,
    /**
     * @brief 通常再生のボタン。
     */
    play,
}

/**
 * @brief 字幕の翻訳に使う言語コード。
 */
export let textLanguageCode : string = "eng";

/**
 * @brief 大文字ラテン文字の対応。
 */
export let  upperLatinLetters : string;
/**
 * @brief 小文字ラテン文字の対応。
 */
export let  lowerLatinLetters : string;
/**
 * @brief ラテン文字の読み上げ置換表。
 */
export let  latinLetters : string;

/**
 * @brief 大文字ギリシャ文字の対応。
 */
export let  upperGreekLetters : string;
/**
 * @brief 小文字ギリシャ文字の対応。
 */
export let  lowerGreekLetters : string;

/**
 * @brief 英語の原文から翻訳IDへの対応。
 */
export let EngTextToId : Map<string, number>;
/**
 * @brief 表示文から翻訳IDへの対応。
 */
let TextToId : Map<string, number>;

/**
 * @brief 対応言語のコードと表示名。
 */
const languages : ([string, string, [string,string]])[] = [
    [ "اَلْعَرَبِيَّةُ", "ara", ['"', '"']],
    [ "汉语", "chi", ['“', '”']],
    [ "English", "eng", ['"', '"']],
    [ "français", "fre", ['« ', ' »']],
    [ "Deutsch", "ger", ['„', '“']],
    [ "हिन्दी", "hin", ['"', '"']],
    [ "Indonesia", "ind", ['"', '"']],
    [ "日本語", "jpn", ['「', '」']],
    [ "한국어", "kor", ['"', '"']],
    [ "Русский", "rus", ['«', '»']],
    [ "español", "spa", ['"', '"']],
    [ "português", "por", ['"', '"']],
];

/**
 * @brief 翻訳元の英語文字列。
 */
const engTexts : string[] = [];

/**
 * @brief 言語ごとに使う引用符の組。
 * @details Quotation mark https://en.wikipedia.org/wiki/Quotation_mark
 */
let quotationMarks = new Map<string, [string, string]>([
]);

/*
List of ISO 639 language codes
    https://en.wikipedia.org/wiki/List_of_ISO_639_language_codes

Arabic	ar	ara	ara
Bengali	bn	ben	ben
Burmese	my	mya	bur
Chinese	zh	zho	chi
Dutch	nl	nld	dut
English	en	eng	eng
French	    fr	fra	fre
German	    de	deu	ger
Greek	    el	ell	gre
Hebrew	    he	heb	heb
Hindi	hi	hin	hin
Indonesian	id	ind	ind
Italian	    it	ita	ita
Japanese    ja	jpn	jpn
Javanese	jv	jav	jav
Khmer	km	khm	khm
Korean	ko	kor	kor
Mongolian	mn	mon	mon
Nepali	ne	nep	nep
Persian	fa	fas	per
Polish	pl	pol	pol
Punjabi	pa	pan	pan
Portuguese	pt	por	por
Russian	ru	rus	rus
Spanish	es	spa	spa
Tagalog	tl	tgl	tgl
Tamil	ta	tam	tam
Thai	th	tha	tha
Turkish	tr	tur	tur
Urdu	ur	urd	urd
Vietnamese	vi	vie	vie


Internet users by language
    https://en.wikipedia.org/wiki/Languages_used_on_the_Internet

1	English	1,186,451,052	25.9%
2	Chinese	888,453,068	19.4%
3	Spanish	363,684,593	  7.9%
4	Arabic	237,418,349	  5.2%
5	Indonesian	198,029,815	  4.3%
6	Portuguese	171,750,818	  3.7%
7	French	144,695,288	  3.3 %
8	Japanese	118,626,672	  2.6%
9	Russian	116,353,942	  2.5%
10	German	92,525,427	  2.0%
1–10	Top 10 languages	3,525,027,347	  76.9%

*/

/**
 * @brief 現在の字幕言語の翻訳対応表。
 */
let translationMap : Map<string, string> = new Map<string, string>();
/**
 * @brief 現在の翻訳データで最大のID。
 */
let maxTranslationId : number;

/**
 * @brief 以後の翻訳で使う字幕言語のコードを変更する。
 * @param code3 三文字の言語コード。
 */
export function setTextLanguageCode(code3 : string){
    const code3s = languages.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した文字列。
         */
        x => x[1]);
    if(code3.includes(code3)){
        textLanguageCode = code3;
    }
    else{
        throw new MyError();
    }
}

/**
 * @brief 読み上げ文の置換に使うラテン文字とギリシャ文字を準備する。
 */
function initLetters(){
    const A = "A".charCodeAt(0);
    const a = "a".charCodeAt(0);

    const Alpha = "Α".charCodeAt(0);
    const alpha = "α".charCodeAt(0);


    upperLatinLetters = range(26).map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param i 対象の添字。
         * @return 取得・生成した文字列。
         */
        i => String.fromCharCode(A + i)).join("");
    lowerLatinLetters = range(26).map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param i 対象の添字。
         * @return 取得・生成した文字列。
         */
        i => String.fromCharCode(a + i)).join("");
    latinLetters = upperLatinLetters + lowerLatinLetters;

    upperGreekLetters = range(24).filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param i 対象の添字。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        i => i != 17).map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param i 対象の添字。
         * @return 取得・生成した文字列。
         */
        i => String.fromCharCode(Alpha + i)).join("");
    lowerGreekLetters = range(24).filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param i 対象の添字。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        i => i != 17).map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param i 対象の添字。
         * @return 取得・生成した文字列。
         */
        i => String.fromCharCode(alpha + i)).join("");

    // msg(upperLatinLetters);
    // msg(lowerLatinLetters);
    // msg(upperGreekLetters);
    // msg(lowerGreekLetters);
}

/**
 * @brief 原文を字幕言語の翻訳へ変換する。
 * @param text 表示・解析・読み上げに使う文字列。
 * @return 取得・生成した文字列。
 */
export function TT(text : string) : string {
    text = text.trim();

    if(text == "" || textLanguageCode == "eng"){
        return text;
    }

    const target = translationMap.get(text);
    if(target == undefined){

        if(!engTexts.includes(text)){
            msg(`new text:[${text}]`);
            engTexts.push(text);
        }
    }
    return target != undefined ? target.trim() : text;
}

/**
 * @brief 表示文字列に対応する翻訳IDを検索する。
 * @param text 表示・解析・読み上げに使う文字列。
 * @return 取得・生成した数値。
 */
export function getIdFromText(text : string) : number | undefined {
    return TextToId.get(text);
}


/**
 * @brief 現在の字幕言語で使う引用符の組を取得する。
 * @return 宣言した順に結果を並べた組。
 */
function getQuotationMarks() : [string, string]{
    const marks = quotationMarks.get(textLanguageCode);
    if(marks == undefined){
        return ['"', '"'];
    }
    else{
        return marks;
    }
}

/**
 * @brief 読み上げ文の引数置換に使う引用付き文字列を作る。
 * @param text 表示・解析・読み上げに使う文字列。
 * @return 取得・生成した文字列。
 */
export function token(text : string) : string {
    if(textLanguageCode == "ara"){
        switch("ABCDE".indexOf(text)){
        case 0: return "أ";
        case 1: return "ب";
        case 2: return "ج";
        case 3: return "د";
        case 4: return "هـ";
        }

        throw new MyError();
    }

    const [start_mark, end_mark] = getQuotationMarks();
    return start_mark + text + end_mark;
}

/**
 * @brief 読み上げの共通契約を表す。
 */
export abstract class  AbstractSpeech {    
    /**
     * @brief 再生する教材のボタン。
     */
    static one : AbstractSpeech;

    /**
     * @brief 直前の発話境界の文字位置。
     */
    prevCharIndex = 0;
    /**
     * @brief 発話を進めている間はtrue。
     */
    speaking : boolean = false;

    /**
     * @brief 状態の変化を通知する処理。
     */
    callback : (
        /**
         * @brief 呼出側から渡す処理の入出力を定める。
         * @param idx 対象の添字。
         */
        (idx:number)=>void) | undefined;
    /**
     * @brief 文字列の発話を開始し、字幕と読み上げ状態を更新する。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    abstract speak(text : string) : Promise<void>;
    /**
     * @brief 発話の終了または取消まで待つ。
     */
    abstract waitEnd() : Promise<void>;
    /**
     * @brief 文字列を発話し、その完了まで待つ。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    abstract speak_waitEnd(text : string) : Promise<void>;
}

/**
 * @brief 読み上げ対象の契約を表す。
 */
export interface Readable {
    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    reading() : Reading;
    /**
     * @brief 指定した文字位置または選択状態に対応する表示を強調する。
     * @param on 強調または機能を有効にする指定。
     */
    highlight(on : boolean) : void;
}

/**
 * @brief 引数を含む読み上げ文を表す。
 */
export class Reading {
    /**
     * @brief 現在読み上げる対象。
     */
    readable : Readable;
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text : string;
    /**
     * @brief 引数として渡された項または読み上げ対象。
     */
    args : Readable[];
    /**
     * @brief 所属する子要素の配列。
     */
    children : Reading[];
    /**
     * @brief 発話順に並べた文字列と子の読み上げ。
     */
    phrases : (string | Reading)[] = [];
    /**
     * @brief 文字列または範囲の開始位置。
     */
    start : number = NaN;
    /**
     * @brief 文字列または範囲の終了位置。
     */
    end   : number = NaN;

    /**
     * @brief 引数を含む読み上げ文を初期化する。
     * @param readable 文字位置の通知を受け取る読み上げ対象。
     * @param text 表示・解析・読み上げに使う文字列。
     * @param args 引数として渡す値の列。
     */
    constructor(readable : Readable, text : string, args : Readable[]){
        this.readable = readable;

        this.text = text;

        this.args = args;
        this.children = args.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 取得・生成した引数を含む読み上げ文。
             */
            x => x.reading());
    }

    /**
     * @brief 引用記号の位置に従って文字列と子の読み上げを並べる。
     */
    setPhrases(){
        if(this.children.length == 0){

            this.phrases = [ this.text ];
        }
        else{
            const quotes = range(this.children.length).map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param i 対象の添字。
                 * @return 取得・生成した文字列。
                 */
                i => token( upperLatinLetters.charAt(i) ));
            const positions = quotes.map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param x X成分または演算の入力値。
                 * @return 取得・生成した数値。
                 */
                x => this.text.indexOf(x));
            assert(positions.every(
                /**
                 * @brief すべての要素に要求する条件を判定する。
                 * @param i 対象の添字。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                i => i != -1));
    
            const index_positions = Array.from(positions.entries());
            index_positions.sort(
                /**
                 * @brief 二要素を比較し、並べる順序を決める。
                 * @param a 一方の値。
                 * @param b 他方の値。
                 * @return 取得・生成した数値。
                 */
                (a, b)=> a[1] - b[1]);

            let pos = 0;
            for(const [index, position] of index_positions){

                if(pos < position){
                    this.phrases.push(this.text.substring(pos, position));
                }

                this.phrases.push(this.children[index]);
    
                pos = position + quotes[index].length;
            }
    
            if(pos < this.text.length){
                this.phrases.push(this.text.substring(pos));
            }
        }
    }

    /**
     * @brief 読み上げ全体での文字区間を子へ割り当てる。
     * @param start 範囲の開始位置。
     */
    setStartEnd(start : number) {
        if(this.children.length == 0){
            this.start = start;
            this.end   = start + this.text.length;
        }
        else{
            let pos = start;
            for(const phrase of this.phrases){
                if(typeof phrase == "string"){

                    pos += phrase.length;
                }
                else{

                    phrase.setStartEnd(pos);
                    pos = phrase.end;
                }
            }
        }
    }

    /**
     * @brief 読み上げ文の断片を指定配列へ順に追加する。
     * @param texts 文字列の断片を追加する配列。
     */
    getAllTexts(texts: string[]){
        if(this.children.length == 0){
            texts.push(this.text);
        }
        else{
            for(const phrase of this.phrases){
                if(typeof phrase == "string"){

                    texts.push(phrase);
                }
                else{

                    phrase.getAllTexts(texts);
                }
            }
        }
    }

    /**
     * @brief 子の読み上げを展開し、文字位置を設定して全文を作る。
     * @return 取得・生成した文字列。
     */
    prepareReading() : string {
        this.setPhrases();
        this.setStartEnd(0);

        const texts : string[] = [];
        this.getAllTexts(texts);

        const all_text = texts.join("");

        return all_text;
    }

    /**
     * @brief この読み上げと子の読み上げを指定配列へ追加する。
     * @param readings 読み上げ対象を追加する配列。
     */
    getAllReadingsSub(readings: Reading[]){
        readings.push(this);
        this.children.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => x.getAllReadingsSub(readings));
    }

    /**
     * @brief この読み上げ以下の要素を列挙する。
     * @return 取得・生成した引数を含む読み上げ文の配列。
     */
    getAllReadings() : Reading[] {
        const readings: Reading[] = [];
        this.getAllReadingsSub(readings);

        return readings;
    }

}

/**
 * @brief 言語別の翻訳ファイルからIDと文の対応を読み込む。
 * @param lang_code 読み込む翻訳の言語コード。
 * @return 宣言した順に結果を並べた組。非同期の完了時に返す。
 */
async function getTranslationMap(lang_code : string) : Promise<[Map<number, string>, Map<string, number>]> {
    const url = `${urlBase}/../i18n/translation/${lang_code}.txt?ver=${Date.now()}`;
    let texts = await fetchText(url);

    // for chinese text.
    texts = texts.replaceAll("：", ":");

    const id_to_text = new Map<number, string>();
    const text_to_id = new Map<string, number>();

    for(let line of texts.split("\n")){
        line = line.trim();
        if(line == ""){
            continue;
        }
        const k3 = line.indexOf(":");
        assert(k3 != -1);
        const id = parseInt( line.substring(0, k3) );
        const text = line.substring(k3 + 1);
        if(text == ""){
            msg(`skip:${lang_code} ${id}`);
            continue;
        }
        id_to_text.set(id, text);

        const id2 = text_to_id.get(text);
        if(id2 != undefined){
            msg(`dup:${lang_code} ${id2} ${id} ${text}`);
        }
        text_to_id.set(text, id);
    }
    msg(`get-Translation-Map:${lang_code} ${id_to_text.size} ${text_to_id.size}`);

    return [id_to_text, text_to_id];
}

/**
 * @brief 翻訳の読込が成功してから現在の言語の対応表へ置き換える。
 * @details 翻訳の読込成功後にマップを置き換え、言語切替時に前の言語の訳を残さない。
 */
export async function loadTranslationMap() {
    const [id_to_text1, text_to_id1] = await getTranslationMap("eng");
    EngTextToId = text_to_id1;

    if(textLanguageCode == "eng"){
        TextToId = text_to_id1;
        translationMap.clear();
        return;
    }

    const [id_to_text2, text_to_id2] = await getTranslationMap(textLanguageCode);
    TextToId = text_to_id2;
    translationMap.clear();

    for(const [id, text2] of id_to_text2.entries()){
        const text1 = id_to_text1.get(id);
        if(text1 != undefined){
            translationMap.set(text1.trim(), text2.trim());
        }
        else{
            msg(`no translation:${id} ${text2}`);
        }
    }    

    maxTranslationId = Math.max(... Array.from(id_to_text1.keys()));
    msg(`translation-Map size:${translationMap.size} max:${maxTranslationId}`);
}

/**
 * @brief ブラウザーを識別して表示・読み上げ用の設定へ反映する。
 */
function checkBrowser(){
    if((navigator as any).userAgentData != undefined){
        const brands = (navigator as any).userAgentData.brands;
        for(const brand of brands){
            if((brand.brand as string).includes("Edge")){
                isEdge = true;
                msg("is Edge : true");
            }
            msg(`userAgentData:[${brand.brand}]`)
        }
    }
    msg(`userAgent:[${navigator.userAgent}]`);
}

/**
 * @brief URL・文字表・翻訳表を初期化する。
 */
export async function initI18n(){
    checkBrowser();

    initLetters();

    for(const [name, code, quotes] of languages){
        quotationMarks.set(code, quotes);
    }

    [ urlOrigin, , urlParams, urlBase] = parseURL();

    switch(urlParams.get("mode")){
    case "edit":
        appMode = AppMode.edit;
        break;
    default:
        appMode = AppMode.play;
        break;
    }
    
    if(quotationMarks.has(textLanguageCode)){
        msg(`lang code:${textLanguageCode}`);
        await loadTranslationMap();
    }
    else{
        msg(`illegal lang code:${textLanguageCode}`);
    }
}
