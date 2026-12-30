/**
 * @file src/ts/base/speech.ts
 * @brief ブラウザーの音声合成と早送り時の境界通知を扱い、音声言語を切り替える。
 */

import { AbstractSpeech, getIdFromText } from "./reading.js";

import { SakuzuError, msg, getPlayMode, PlayMode, range, sleep } from "./util.js";


/**
 * @brief 発話に使う言語コード。
 */
export let voiceLanguageCode : string = "eng";
/**
 * @brief 発話文字列を字幕などへ通知する共通の接続先。
 */
export let onSpeak :
    /**
     * @brief 呼出側から渡す処理の入出力を定める。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    (text : string) => void;

/**
 * @brief 発話待ちへ取消を通知するフラグ。
 */
let cancelSpeechFlag : boolean = false;

/**
 * @brief 言語に対応する利用可能な音声。
 */
const voiceMap = new Map<string, SpeechSynthesisVoice[]>();
/**
 * @brief 取消対象となる実行中の音声。
 */
const activeSpeeches = new Set<Speech>();
/**
 * @brief 音声一覧の変更通知の解除情報。
 */
let speechListeners: AbortController | undefined;

/**
 * @brief 対応する言語コードの一覧。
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
 * @brief 三文字の言語コードとブラウザー用コードとの対応。
 */
export const langCodeMap = new Map<string, string>(langCodeList);

/**
 * @brief 言語ごとの優先する音声名。
 */
const voiceNamesDic : {
    /**
     * @brief キーに対応する値の型を定める。
     * @param lang 使用する言語。
     * @return 取得・生成した文字列の配列。
     */
    [lang: string]: string[] } = {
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
 * @brief 言語ごとの音声検索に使う地域。
 */
let languageRegion : string;

/**
 * @brief 発話文字列を受け取る共通の通知先を設定する。
 * @param fnc 適用する関数・演算子、または通知先。
 */
export function setOnSpeak(fnc :
    /**
     * @brief 呼出側から渡す処理の入出力を定める。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    (text : string) => void){
    onSpeak = fnc;
}

/**
 * @brief 次の発話で使用する音声言語を変更する。
 * @param code 設定する言語コード。
 */
export function setVoiceLanguageCode(code : string){
    voiceLanguageCode = code;
}

/**
 * @brief 指定言語で利用できる音声を優先順に探す。
 * @param lang_code 読み込む翻訳の言語コード。
 * @return 条件に一致する対象。見つからない場合はundefined。
 */
function getVoiceByLangCode(lang_code : string) : SpeechSynthesisVoice | undefined {
    languageRegion = langCodeMap.get(lang_code)!;
    if(languageRegion == undefined){
        throw new SakuzuError(`unknown lang code:${lang_code}`);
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
                 * @brief 検索対象の要素が条件を満たすか調べる。
                 * @param x X成分または演算の入力値。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x.name == name);
            if(voice != undefined){
                return voice;
            }
        }
    }

    const natural_voice = voices.find(
        /**
         * @brief 検索対象の要素が条件を満たすか調べる。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.name.indexOf("Online (Natural)") != -1);
    if(natural_voice != undefined){
        return natural_voice;
    }

    return voices[0];
}

/**
 * @brief ブラウザーの音声合成を表す。
 */
export class Speech extends AbstractSpeech {
    /**
     * @brief 識別子の採番に使う上限値。
     */
    static maxId = 0;

    /**
     * @brief 対象を識別するID。
     */
    id     : number;
    /**
     * @brief 発話に使用する音声。
     */
    voice? : SpeechSynthesisVoice;
    /**
     * @brief 表示・解析・読み上げに使う文字列。
     */
    text!   : string;
    /**
     * @brief 早送り時の文字境界通知タイマー。
     */
    private emulateTimer?: ReturnType<typeof setInterval>;

    /**
     * @brief 発話と境界通知タイマーを取り消す。
     */
    cancel(): void {
        clearInterval(this.emulateTimer);
        this.speaking = false;
        activeSpeeches.delete(this);
    }

    /**
     * @brief ブラウザーの音声合成を初期化する。
     * @param output 発話文字列の通知先。
     * @param playMode 現在の再生モードを返す処理。
     */
    constructor(
        private readonly output?:
            /**
             * @brief 呼出側から渡す処理の入出力を定める。
             * @param text 表示・解析・読み上げに使う文字列。
             */
            (text: string) => void,
        private readonly playMode:
            /**
             * @brief 呼出側から渡す処理の入出力を定める。
             * @return 取得・生成した再生の停止・通常・早送り。
             */
            () => PlayMode = getPlayMode,
    ){
        super();
        
        AbstractSpeech.one = this;
        this.id = Speech.maxId++;

        this.initVoice();
    }

    /**
     * @brief 現在の言語に対応する利用可能な音声を選び直す。
     */
    initVoice(){
        if(voiceMap.size == 0){
            setVoiceList();
        }

        // 再生中の言語選択も次の発話から反映する。発話中の音声は中断しない。
        this.voice = getVoiceByLangCode(voiceLanguageCode);
    }

    /**
     * @brief 早送り用に発話の文字境界通知をタイマーで進める。
     * @param speech_id 対象の発話の識別子。
     */
    emulate(speech_id : number | undefined){
        let charIndex = 0;

        const id = setInterval(
            /**
             * @brief 一定間隔で待機条件または表示を更新する。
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
     * @brief 文字列の発話を開始し、字幕と読み上げ状態を更新する。
     * @param text 表示・解析・読み上げに使う文字列。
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
     * @brief 発話済みの文字位置を強調処理へ通知する。
     * @param ev ブラウザーから届いたイベント。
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
     * @brief 発話の終端を通知し、再生中の音声一覧から外す。
     * @param ev ブラウザーから届いたイベント。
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
     * @brief 音声のマーク通知を受け取る既定処理ための拡張点を提供する。既定では何もしない。
     * @param ev ブラウザーから届いたイベント。
     */
    onMark(ev: SpeechSynthesisEvent) : void {
    }

    /**
     * @brief 一定回数の待機で発話の終了または取消を確認する。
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
     * @brief 発話の終了または取消まで待つ。
     */
    waitEnd() : Promise<void> {
        return new Promise(
            /**
             * @brief 非同期処理の完了通知を接続する。
             * @param resolve 待機を完了させる処理。
             */
            (resolve) => {
            const id = setInterval(
                /**
                 * @brief 一定間隔で待機条件または表示を更新する。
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
     * @brief 文字列を発話し、その完了まで待つ。
     * @param text 表示・解析・読み上げに使う文字列。
     */
    async speak_waitEnd(text : string){
        await this.speak(text);
        await this.waitEnd();
    }
}


/**
 * @brief ブラウザーが提供する音声を言語別に集める。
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
 * @brief 利用可能な音声一覧の取得を進める。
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
 * @brief 音声一覧の変更通知を接続する。
 */
export function initSpeech(){
    if (speechListeners) return;
    speechListeners = new AbortController();
    initSpeechSub();

    speechSynthesis.addEventListener("voiceschanged",
        /**
         * @brief voiceschangedイベントを受け取り、対応する状態・表示を更新する。
         * @param ev ブラウザーから届いたイベント。
         */
        (ev:Event)=>{
        setVoiceList();
        msg("voices changed 2");
    }, { signal: speechListeners.signal });

}

/**
 * @brief 実行中の音声をまとめて取り消す。
 */
export function cancelSpeech(){
    cancelSpeechFlag = true;
    for (const speech of activeSpeeches) speech.cancel();
    speechSynthesis.cancel();
}

/**
 * @brief 音声と音声一覧のイベント接続を終了する。
 */
export function disposeSpeech(): void {
    cancelSpeech();
    speechListeners?.abort();
    speechListeners = undefined;
}
