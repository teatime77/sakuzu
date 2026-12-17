/**
 * @file i18n/ts/reading.ts
 * @brief 翻訳データと読み上げ句の構造を扱う。音声合成の実行はspeech.tsが担当する。
 */

import { assert, fetchText, msg, MyError, parseURL, range } from "./util.js";


/**
 * @brief 起動URLのオリジン。
 */
let urlOrigin : string;
/**
 * @brief 起動URLのクエリパラメーター。
 */
let urlParams : Map<string, string>;
/**
 * @brief 翻訳ファイルを読む際の基準URL。
 */
let urlBase   : string;

/**
 * @brief URLから選択した編集・再生モード。
 */
export let appMode : AppMode;
/**
 * @brief ブラウザー識別情報からEdgeと判断したかどうか。
 */
export let isEdge : boolean = false;

/**
 * @brief 作成画面と再生画面を区別する起動モード。
 */
export enum AppMode {
    /**
     * @brief 教材を作成・編集するモード。
     */
    edit,
    /**
     * @brief 教材を再生するモード。
     */
    play,
}

/**
 * @brief 字幕とUI翻訳に使う3文字の言語コード。
 */
export let textLanguageCode : string = "eng";

/**
 * @brief 読み上げ引数の記号に使うラテン大文字列。
 */
export let  upperLatinLetters : string;
/**
 * @brief ラテン小文字の一覧。
 */
export let  lowerLatinLetters : string;
/**
 * @brief ラテン大文字と小文字を連結した一覧。
 */
export let  latinLetters : string;

/**
 * @brief ギリシャ大文字の一覧。
 */
export let  upperGreekLetters : string;
/**
 * @brief ギリシャ小文字の一覧。
 */
export let  lowerGreekLetters : string;

/**
 * @brief 英語原文から翻訳IDへの対応。
 */
export let EngTextToId : Map<string, number>;
/**
 * @brief 現在言語の文から翻訳IDへの対応。
 */
let TextToId : Map<string, number>;

/**
 * @brief 表示名・3文字言語コード・引用符の組の一覧。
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
 * @brief 翻訳に見つからなかった英語原文を重複なしで記録する。
 */
const engTexts : string[] = [];

/**
 * @brief Quotation mark
 *     https://en.wikipedia.org/wiki/Quotation_mark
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
 * @brief 英語原文から現在の表示言語の翻訳文への対応表。
 */
let translationMap : Map<string, string> = new Map<string, string>();
/**
 * @brief 読み込んだ翻訳のID上限。
 */
let maxTranslationId : number;

/**
 * @brief 翻訳で参照する言語コードを設定する。
 * @param code3 3文字の言語コード。
 */
export function setTextLanguageCode(code3 : string){
    const code3s = languages.map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param x 1番目の比較・演算対象。
         * @return 生成または取得した文字列。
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
 * @brief 読み上げ引数や文字判定に使うラテン・ギリシャ文字列を初期化する。
 */
function initLetters(){
    const A = "A".charCodeAt(0);
    const a = "a".charCodeAt(0);

    const Alpha = "Α".charCodeAt(0);
    const alpha = "α".charCodeAt(0);


    upperLatinLetters = range(26).map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param i 処理対象の数値または添字。
         * @return 生成または取得した文字列。
         */
        i => String.fromCharCode(A + i)).join("");
    lowerLatinLetters = range(26).map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param i 処理対象の数値または添字。
         * @return 生成または取得した文字列。
         */
        i => String.fromCharCode(a + i)).join("");
    latinLetters = upperLatinLetters + lowerLatinLetters;

    upperGreekLetters = range(24).filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param i 処理対象の数値または添字。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        i => i != 17).map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param i 処理対象の数値または添字。
         * @return 生成または取得した文字列。
         */
        i => String.fromCharCode(Alpha + i)).join("");
    lowerGreekLetters = range(24).filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param i 処理対象の数値または添字。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        i => i != 17).map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param i 処理対象の数値または添字。
         * @return 生成または取得した文字列。
         */
        i => String.fromCharCode(alpha + i)).join("");

    // msg(upperLatinLetters);
    // msg(lowerLatinLetters);
    // msg(upperGreekLetters);
    // msg(lowerGreekLetters);
}

/**
 * @brief 英語原文から現在言語の訳を返す。英語指定や未登録文は原文を返す。
 * @param text 処理対象の文字列。
 * @return 英語原文から現在言語の訳。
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
 * @brief 現在言語の文字列に対応する翻訳IDを返す。
 * @param text 処理対象の文字列。
 * @return 計算または取得した数値。取得・生成できない場合はundefined。
 */
export function getIdFromText(text : string) : number | undefined {
    return TextToId.get(text);
}


/**
 * @brief 現在言語の引用符の組を返す。未登録なら二重引用符を使う。
 * @return 処理結果を定義された順序で格納した組。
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
 * @brief 引数記号を現在言語の引用表現へ変換する。
 * @param text 処理対象の文字列。
 * @return 生成または取得した文字列。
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
 * @brief 読み上げ開始・終了待機と文字位置通知の共通契約。
 */
export abstract class  AbstractSpeech {
    /**
     * @brief 最後に生成した読み上げインスタンス。
     */
    static one : AbstractSpeech;

    /**
     * @brief 最後に通知された読み上げ文字位置。
     */
    prevCharIndex = 0;
    /**
     * @brief 読み上げが進行中かどうか。
     */
    speaking : boolean = false;

    /**
     * @brief 読み上げ文字位置を通知するコールバック。
     */
    callback : (
        /**
         * @brief 呼出元から値を受け取る関数の型を定義する。
         * @param idx 対象要素の添字。
         */
        (idx:number)=>void) | undefined;
    /**
     * @brief 指定した文字列の読み上げを開始する。
     * @param text 処理対象の文字列。
     */
    abstract speak(text : string) : Promise<void>;
    /**
     * @brief 読み上げが終了または取り消されるまで待つ。
     */
    abstract waitEnd() : Promise<void>;
    /**
     * @brief 読み上げを開始し、終了するまで待つ。
     * @param text 処理対象の文字列。
     */
    abstract speak_waitEnd(text : string) : Promise<void>;
}

/**
 * @brief 読み上げ構造の取得と強調表示に対応する対象。
 */
export interface Readable {
    /**
     * @brief 読み上げに用いる構造を返す。
     * @return 読み上げに用いる構造。
     */
    reading() : Reading;
    /**
     * @brief 対象の強調表示を指定した状態へ切り替える。
     * @param on 機能を有効にするかどうか。
     */
    highlight(on : boolean) : void;
}

/**
 * @brief 入れ子の読み上げ句と、結合後の文字位置を保持する。
 */
export class Reading {
    /**
     * @brief この読み上げ句に対応する表示対象。
     */
    readable : Readable;
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text : string;
    /**
     * @brief 処理対象となる引数の並び。
     */
    args : Readable[];
    /**
     * @brief 引数に対応する子の読み上げ構造。
     */
    children : Reading[];
    /**
     * @brief 原文を文字列片と子の読み上げ句へ分解した並び。
     */
    phrases : (string | Reading)[] = [];
    /**
     * @brief 対象区間の開始位置。
     */
    start : number = NaN;
    /**
     * @brief 対象区間の終了位置。
     */
    end   : number = NaN;

    /**
     * @brief Readingの初期状態を、定義に必要な引数と参照から設定する。
     * @param readable 読み上げる数式または語句。
     * @param text 処理対象の文字列。
     * @param args 関数または演算子に渡す引数の並び。
     */
    constructor(readable : Readable, text : string, args : Readable[]){
        this.readable = readable;

        this.text = text;

        this.args = args;
        this.children = args.map(
            /**
             * @brief 読み上げに用いる構造を返す。
             * @param x 1番目の比較・演算対象。
             * @return 読み上げに用いる構造。
             */
            x => x.reading());
    }

    /**
     * @brief 引用された引数記号の位置で文を分け、子の読み上げ句を挿入する。
     */
    setPhrases(){
        if(this.children.length == 0){

            this.phrases = [ this.text ];
        }
        else{
            const quotes = range(this.children.length).map(
                /**
                 * @brief 引数記号を現在言語の引用表現へ変換する。
                 * @param i 処理対象の数値または添字。
                 * @return 生成または取得した文字列。
                 */
                i => token( upperLatinLetters.charAt(i) ));
            const positions = quotes.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param x 1番目の比較・演算対象。
                 * @return 計算または取得した数値。
                 */
                x => this.text.indexOf(x));
            assert(positions.every(
                /**
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param i 処理対象の数値または添字。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                i => i != -1));

            const index_positions = Array.from(positions.entries());
            index_positions.sort(
                /**
                 * @brief 並べ替えのために二つの要素の順序を比較する。
                 * @param a 1番目の比較・演算対象。
                 * @param b 2番目の比較・演算対象。
                 * @return 計算または取得した数値。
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
     * @brief 結合後の文における各読み上げ句の開始・終了位置を求める。
     * @param start 対象区間の開始値。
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
     * @brief 入れ子の読み上げ構造をたどり、文字列片を指定配列へ追加する。
     * @param texts 処理対象の文字列の並び。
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
     * @brief 句の構造と文字位置を設定し、全体の読み上げ文字列を返す。
     * @return 全体の読み上げ文字列。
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
     * @brief 自身と子孫の読み上げ句を指定配列へ追加する。
     * @param readings 読み上げ表現の並び。
     */
    getAllReadingsSub(readings: Reading[]){
        readings.push(this);
        this.children.forEach(
            /**
             * @brief 自身と子孫の読み上げ句を指定配列へ追加する。
             * @param x 1番目の比較・演算対象。
             */
            x => x.getAllReadingsSub(readings));
    }

    /**
     * @brief 自身と子孫の読み上げ句を配列で返す。
     * @return 語句と引数を組み合わせた読み上げ表現の配列。
     */
    getAllReadings() : Reading[] {
        const readings: Reading[] = [];
        this.getAllReadingsSub(readings);

        return readings;
    }

}

/**
 * @brief 翻訳ファイルを読み、IDと文字列の双方向の対応表を返す。
 * @param lang_code 使用する言語コード。
 * @return 非同期処理の完了時に得られる、処理結果を定義された順序で格納した組。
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
 * @brief 翻訳の読込成功後にマップを置き換え、言語切替時に前の言語の訳を残さない。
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
 * @brief ブラウザーの識別情報を確認し、Edge判定と診断出力を行う。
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
 * @brief URL・文字一覧・引用符・翻訳ファイルを読み、現在の表示言語を初期化する。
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
