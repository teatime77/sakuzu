/**
 * @file i18n/ts/speech.ts
 * @brief 音声合成APIと文字位置通知を接続し、再生モードに応じて読み上げを進める。
 */

import { AbstractSpeech, getIdFromText } from "./reading.js";

import { MyError, msg, getPlayMode, PlayMode, range, sleep } from "./util.js";


/**
 * @brief 音声合成に使う3文字の言語コード。
 */
export let voiceLanguageCode : string = "eng";
/**
 * @brief 字幕などへ発話文字列を渡す共通の通知先。
 * @param text 処理対象の文字列。
 */
export let onSpeak : (text : string) => void;

/**
 * @brief 終了待機を解除するための共通の取消フラグ。
 */
let cancelSpeechFlag : boolean = false;

/**
 * @brief 言語・地域コードに対応するブラウザー音声の一覧。
 */
const voiceMap = new Map<string, SpeechSynthesisVoice[]>();
/**
 * @brief 現在読み上げ中のインスタンス。一括取消で参照する。
 */
const activeSpeeches = new Set<Speech>();
/**
 * @brief 音声一覧変更イベントを解除する制御器。
 */
let speechListeners: AbortController | undefined;

/**
 * @brief 3文字言語コードと音声APIの言語・地域コードの対応。
 */
export const langCodeList : [string, string][] = [
    ["ara", "ar-EG"],
    ["chi", "zh-CN"],
    ["eng", "en-US"],
    ["fre", "fr-FR"],
    ["ger", "de-DE"],
    ["hin", "hi-IN"],
    ["ind", "id-ID"],
    ["jpn", "ja-JP"],
    ["kor", "ko-KR"],
    ["rus", "ru-RU"],
    ["spa", "es-ES"],
    ["por", "pt-PT"],
];

/**
 * @brief 3文字言語コードから音声APIのコードを引く表。
 */
export const langCodeMap = new Map<string, string>(langCodeList);

/**
 * @brief 言語ごとに優先して選ぶ音声名の並び。
 */
const voiceNamesDic : { [lang: string]: string[] } = {
    "ja-JP" : [
        "Microsoft Nanami Online (Natural) - Japanese (Japan)",
        "Google 日本語",
        "Microsoft Ayumi - Japanese (Japan)"
    ]
    ,
    "en-US" : [
        "Microsoft Ava Online (Natural) - English (United States)",
        "Google US English",
        "Microsoft Zira - English (United States)"
    ]
};

/**
 * @brief 現在選択中の音声の言語・地域コード。
 */
let languageRegion : string;

/**
 * @brief 共通の字幕・発話通知先を設定する。
 * @param fnc 対象ごとに呼び出す処理。
 */
export function setOnSpeak(fnc :
    /**
     * @brief 呼出元から値を受け取る関数の型を定義する。
     * @param text 処理対象の文字列。
     */
    (text : string) => void){
    onSpeak = fnc;
}

/**
 * @brief 次の読み上げで使う言語コードを設定する。
 * @param code 言語を指定するコード。
 */
export function setVoiceLanguageCode(code : string){
    voiceLanguageCode = code;
}

/**
 * @brief 言語コードに対応する音声を優先名から選ぶ。利用可能な音声がなければundefined。
 * @param lang_code 使用する言語コード。
 * @return 言語コードに対応するブラウザー音声。取得・生成できない場合はundefined。
 */
function getVoiceByLangCode(lang_code : string) : SpeechSynthesisVoice | undefined {
    languageRegion = langCodeMap.get(lang_code)!;
    if(languageRegion == undefined){
        throw new MyError(`unknown lang code:${lang_code}`);
    }

    const voices = voiceMap.get(languageRegion);
    if(voices == undefined){
        msg(`no voice for ${languageRegion}`);
        return undefined;
    }

    const default_names = voiceNamesDic[languageRegion];
    if(default_names != undefined){
        for(const name of default_names){
            const voice = voices.find(
                /**
                 * @brief 検索条件に一致する要素を判定する。
                 * @param x 1番目の比較・演算対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x.name == name);
            if(voice != undefined){
                return voice;
            }
        }
    }

    const natural_voice = voices.find(
        /**
         * @brief 検索条件に一致する要素を判定する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.name.indexOf("Online (Natural)") != -1);
    if(natural_voice != undefined){
        return natural_voice;
    }

    return voices[0];
}

/**
 * @brief ブラウザー音声合成と早送り時の擬似読み上げを扱う。
 */
export class Speech extends AbstractSpeech {
    /**
     * @brief 読み上げインスタンスの採番に使う次の番号。
     */
    static maxId = 0;

    /**
     * @brief 参照や識別に用いるID。
     */
    id     : number;
    /**
     * @brief この発話で使うブラウザー音声。
     */
    voice? : SpeechSynthesisVoice;
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text!   : string;
    /**
     * @brief 早送りの擬似読み上げを進めるタイマー。
     */
    private emulateTimer?: ReturnType<typeof setInterval>;

    /**
     * @brief 擬似読み上げを止め、このインスタンスを進行中一覧から外す。
     */
    cancel(): void {
        clearInterval(this.emulateTimer);
        this.speaking = false;
        activeSpeeches.delete(this);
    }

    /**
     * @brief Speechの初期状態を、定義に必要な引数と参照から設定する。
     * @param output この読み上げの発話文字列を字幕などへ渡す処理。
     * @param playMode この読み上げが参照する再生モードの取得処理。
     */
    constructor(
        /**
         * @brief この読み上げの発話文字列を字幕などへ渡す処理。
         */
         private readonly output?:
            /**
             * @brief 呼出元から値を受け取る関数の型を定義する。
             * @param text 処理対象の文字列。
             */
            (text: string) => void,
        /**
         * @brief この読み上げが参照する再生モードの取得処理。
         */
         private readonly playMode:
            /**
             * @brief 呼出元から値を受け取る関数の型を定義する。
             * @return 現在の再生モード。
             */
            () => PlayMode = getPlayMode,
    ){
        super();

        AbstractSpeech.one = this;
        this.id = Speech.maxId++;

        this.initVoice();
    }

    /**
     * @brief 音声一覧を準備し、現在の音声言語に対応する音声を選ぶ。
     */
    initVoice(){
        if(voiceMap.size == 0){
            setVoiceList();
        }

        // 再生中の言語選択も次の発話から反映する。発話中の音声は中断しない。
        this.voice = getVoiceByLangCode(voiceLanguageCode);
    }

    /**
     * @brief タイマーで文字位置を進め、音声なしで読み上げ進行を通知する。
     * @param speech_id 待機対象の発話ID。
     */
    emulate(speech_id : number | undefined){
        let charIndex = 0;

        const id = setInterval(
            /**
             * @brief 指定した間隔ごとに処理を実行する。
             */
            ()=>{
            if(voiceLanguageCode == "jpn"){
                charIndex++;
            }
            else{

                charIndex = this.text.indexOf(" ", charIndex);
                if(charIndex == -1){
                    charIndex = this.text.length;
                }
                else{
                    charIndex++;
                }
            }

            const ev : any = {
                charIndex : charIndex,
            };

            this.onBoundary(ev as SpeechSynthesisEvent);

            if(this.text.length <= charIndex){
                this.onEnd(ev as SpeechSynthesisEvent);
                clearInterval(id);
            }
        }, 1);
        this.emulateTimer = id;
    }

    /**
     * @brief 字幕を通知し、通常音声または再生モードに応じた擬似読み上げを開始する。
     * @param text 処理対象の文字列。
     */
    async speak(text : string) : Promise<void> {
        cancelSpeechFlag = false;

        this.text = text.trim();
        if(this.text == ""){

            this.speaking = false;
            return;
        }

        this.speaking = true;
        activeSpeeches.add(this);

        (this.output ?? onSpeak)?.(this.text);

        if(this.playMode() == PlayMode.fastForward){

            const speech_id = getIdFromText(this.text);

            this.emulate(speech_id);
            return;
        }

/*
        if(speech_id != undefined){
            const ok = await playAudio(this, speech_id);
            if(ok){
                return;
            }
        }
*/

        this.initVoice();
        msg(`Speak ${this.id}[${this.text}] ${this.voice != undefined ? this.voice.name : "no voice"}`);

        this.prevCharIndex = 0;

        const uttr = new SpeechSynthesisUtterance(this.text.replaceAll("○", "マル").replaceAll("×", "バツ"));
        // 個別の音声が見つからない場合も、ブラウザーへ選択言語を渡す。
        uttr.lang = langCodeMap.get(voiceLanguageCode)!;

        uttr.addEventListener("end", this.onEnd.bind(this));
        uttr.addEventListener("boundary", this.onBoundary.bind(this));
        uttr.addEventListener("mark", this.onMark.bind(this));

        //uttr.rate = 5.0;// parseFloat(speechRate.value);

        if(this.voice != undefined){

            uttr.voice = this.voice;
        }

        speechSynthesis.speak(uttr);
    }

    /**
     * @brief 音声の境界イベントの文字位置を保持し、コールバックへ通知する。
     * @param ev この処理を起動したイベント。
     */
    onBoundary(ev: SpeechSynthesisEvent) : void {
        const text = this.text.substring(this.prevCharIndex, ev.charIndex).trim();
        if(ev.charIndex == 0){

            msg(`Speech start text:[${this.text}]`)
        }
        else{

            // msg(`Speech bdr: idx:${ev.charIndex} name:${ev.name} type:${ev.type} text:[${text}]`);
        }
        if(this.callback != undefined){
            this.callback(ev.charIndex);
        }

        this.prevCharIndex = ev.charIndex;
    }

    /**
     * @brief 末尾の文字位置を通知し、読み上げ中の状態を解除する。
     * @param ev この処理を起動したイベント。
     */
    onEnd(ev: SpeechSynthesisEvent) : void {
        if (!this.speaking) return;
        // msg(`Speech end: id:${this.id} idx:${ev.charIndex} name:${ev.name} type:${ev.type} text:[${this.text.substring(this.prevCharIndex)}]`);
        if(this.callback != undefined){
            this.callback(this.text.length);
        }
        this.speaking = false;
        activeSpeeches.delete(this);
    }

    /**
     * @brief 音声マーク通知の受け口。現実装では処理しない。
     * @param ev この処理を起動したイベント。
     */
    onMark(ev: SpeechSynthesisEvent) : void {
    }

    /**
     * @brief 取消または終了を確認しながら、最大100回の短い待機を行う。
     */
    async waitEndNEW(){
        for(const i of range(100)){
            if(cancelSpeechFlag || ! this.speaking){
                break;
            }
            await sleep(10);
        }

        // msg(`wait end:${this.id}`);
    }

    /**
     * @brief 取消または読み上げ終了を10ミリ秒間隔で確認して待つ。
     */
    waitEnd() : Promise<void> {
        return new Promise(
            /**
             * @brief 非同期処理を開始し、完了または失敗をPromiseへ通知する。
             * @param resolve コールバックに渡された対象の要素。
             */
            (resolve) => {
            const id = setInterval(
                /**
                 * @brief 指定した間隔ごとに処理を実行する。
                 */
                ()=>{
                if(cancelSpeechFlag || ! this.speaking){
                    clearInterval(id);
                    // msg(`wait end:${this.id}`);
                    resolve();
                }
            }, 10);
        });
    }

    /**
     * @brief 文字列の読み上げを開始し、終了または取消まで待つ。
     * @param text 処理対象の文字列。
     */
    async speak_waitEnd(text : string){
        await this.speak(text);
        await this.waitEnd();
    }
}


/**
 * @brief ブラウザー音声を言語コードで分類し、音声対応表を更新する。
 */
function setVoiceList(){
    const voices = Array.from(speechSynthesis.getVoices());
    if(voices.length == 0){
        msg("no voice");
        return;
    }

    for(const voice of voices){
        if(voice.lang == languageRegion){

            msg(`voice lang:[${voice.lang}] name:[${voice.name}]`);
        }

        let voice_lang = voice.lang.replaceAll("_", "-");
        const k = voice_lang.indexOf("-#");
        if(k != -1){
            voice_lang = voice_lang.substring(0, k);
            // msg(`lang:${voice.lang} => ${voice_lang}`);
        }

        if(voiceMap.get(voice_lang) == undefined){
            voiceMap.set(voice_lang, []);

            if(Array.from( langCodeMap.values() ).includes(voice_lang)){

                // msg(`voice lang:${voice_lang}`);
            }
        }

        voiceMap.get(voice_lang)!.push(voice);
    }
}

/**
 * @brief 音声合成APIの対応状況を診断出力する。
 */
function initSpeechSub(){

    if ('speechSynthesis' in window) {
        msg("このブラウザは音声合成に対応しています。🎉");

    }
    else {
        msg("このブラウザは音声合成に対応していません。😭");
    }
}

/**
 * @brief 音声一覧変更イベントを一度だけ登録する。
 */
export function initSpeech(){
    if (speechListeners) return;
    speechListeners = new AbortController();
    initSpeechSub();

    speechSynthesis.addEventListener("voiceschanged",
        /**
         * @brief 通知されたイベントに応じて画面または状態を更新する。
         * @param ev この処理を起動したイベント。
         */
        (ev:Event)=>{
        setVoiceList();
        msg("voices changed 2");
    }, { signal: speechListeners.signal });

}

/**
 * @brief 進行中の擬似読み上げとブラウザー音声をまとめて取り消す。
 */
export function cancelSpeech(){
    cancelSpeechFlag = true;
    for (const speech of activeSpeeches) speech.cancel();
    speechSynthesis.cancel();
}

/**
 * @brief 読み上げを取り消し、音声一覧変更イベントの登録を解除する。
 */
export function disposeSpeech(): void {
    cancelSpeech();
    speechListeners?.abort();
    speechListeners = undefined;
}
