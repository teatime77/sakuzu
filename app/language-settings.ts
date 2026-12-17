/**
 * @file app/language-settings.ts
 * @brief 音声・字幕の言語選択を提供し、plane/index.htmlの共通ダイアログとアプリの操作ボタンを接続する。
 */
import { langCodeList, loadTranslationMap, setTextLanguageCode, setVoiceLanguageCode, textLanguageCode, voiceLanguageCode } from "@i18n";
import { $button, Button } from "@layout";

/**
 * @brief URLと保存済みの値は、対応する12言語のコードだけを受け付ける。
 * @details VoiceLanguage/TextLanguage Cookieから選択を復元する。URL、Cookie、日本語の順に有効な言語を選ぶ。
 * @param url 参照するURL。
 */
export function restoreLanguages(url: URL): void {
    const cookies = new Map(document.cookie.split(";").map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param cookie 保存値を読むCookie名。
         * @return 処理結果を定義された順序で格納した組。
         */
        cookie => {
        const [name, value] = cookie.trim().split("=");
        return [name, value] as const;
    }));
    /**
     * @brief アプリが提供する3文字の言語コードかを判定する。
     * @param code 言語を指定するコード。
     * @return アプリが提供する3文字の言語コードかを表す真偽値。
     */
    const supported = (code: string | null | undefined): code is string => {
        return langCodeList.some(
            /**
             * @brief 条件に一致する要素があるかを判定する。
             * @param arg1 列挙したキーと値、または添字と要素の組。
             * @return 条件に一致する要素があるかを表す真偽値。
             */
            ([language]) => language === code);
    };
    /**
     * @brief URLの指定を優先し、次にCookie、どちらも有効でなければ日本語を選ぶ。
     * @param parameter URLで読むパラメーター名。
     * @param cookie 保存値を読むCookie名。
     * @return 生成または取得した文字列。
     */
    const read = (parameter: string, cookie: string): string => {
        const requested = url.searchParams.get(parameter);
        const saved = cookies.get(cookie);
        if (supported(requested)) {
            return requested;
        }
        return supported(saved) ? saved : "jpn";
    };
    setTextLanguageCode(read("text_lang", "TextLanguage"));
    setVoiceLanguageCode(read("voice_lang", "VoiceLanguage"));
}

/**
 * @brief ダイアログの選択対象。音声ボタンと字幕ボタンで切り替える。
 */
let isVoiceLanguage = true;

/**
 * @brief 選択中の言語を示して、共通の言語ダイアログを開く。Escapeや閉じる操作では変更しない。
 * @param isVoice 音声言語を選択する場合はtrue、字幕言語の場合はfalse。
 */
export function showLangDlg(isVoice: boolean): void {
    isVoiceLanguage = isVoice;
    const dialog = document.getElementById("lang-dlg") as HTMLDialogElement;
    document.getElementById("lang-dlg-title")!.textContent = isVoice ? "音声の言語" : "字幕の言語";
    const selected = isVoice ? voiceLanguageCode : textLanguageCode;
    for (const button of dialog.querySelectorAll<HTMLButtonElement>(".lang_button")) {
        button.setAttribute("aria-pressed", String(button.value === selected));
    }
    dialog.showModal();
}

/**
 * @brief 字幕翻訳の読込完了まで選択を止め、失敗は起動元のエラー表示へ渡す。
 * @details 選択をVoiceLanguage/TextLanguage Cookieへ保存する。字幕を変更すると翻訳を読み直し、以後生成する文章へ適用する。
 * @param reportError 処理の失敗を利用者へ通知する処理。
 */
export function initLanguageDialog(reportError:
    /**
     * @brief 呼出元から値を受け取る関数の型を定義する。
     * @param error 通知する例外またはエラー値。
     */
    (error: unknown) => void): void {
    const dialog = document.getElementById("lang-dlg") as HTMLDialogElement;
    const buttons = dialog.querySelectorAll<HTMLButtonElement>(".lang_button");
    for (const button of buttons) {
        button.addEventListener("click",
            /**
             * @brief 通知されたイベントに応じて画面または状態を更新する。
             */
            async () => {
            const isVoice = isVoiceLanguage;
            for (const item of buttons) {
                item.disabled = true;
            }
            const previousTextLanguage = textLanguageCode;
            try {
                if (isVoice) {
                    setVoiceLanguageCode(button.value);
                }
                else {
                    setTextLanguageCode(button.value);
                    await loadTranslationMap();
                }
                const name = isVoice ? "VoiceLanguage" : "TextLanguage";
                document.cookie = `${name}=${button.value}; max-age=${20 * 365 * 24 * 60 * 60}; path=/; SameSite=Lax`;
                dialog.close();
            }
            catch (error) {
                setTextLanguageCode(previousTextLanguage);
                reportError(error);
            }
            finally {
                for (const item of buttons) {
                    item.disabled = false;
                }
            }
        });
    }
}

/**
 * @brief 作図用Layoutでは絶対配置、教材画面の通常DOMでは通常配置の画像ボタンを作る。
 * @param inLayout Layout内で絶対配置するかどうか。
 * @return 生成または取得したボタン部品の配列。
 */
export function makeLanguageButtons(inLayout = true): Button[] {
    return [true, false].map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param isVoice 音声言語を選択する場合はtrue、字幕言語の場合はfalse。
         * @return 生成または取得したボタン部品。
         */
        isVoice => {
        const label = isVoice ? "音声の言語" : "字幕の言語";
        const button = $button({
            className: "language-setting-button",
            position: inLayout ? "absolute" : "static",
            url: `./images/${isVoice ? "volume" : "subtitle"}.png`,
            width: "36px",
            height: "36px",
            margin: "auto 5px",
            /**
             * @brief クリックに応じて所属画面の操作を実行する。
             */
            click: async () => {
                showLangDlg(isVoice);
            }
        });
        button.button.type = "button";
        button.button.title = label;
        button.button.setAttribute("aria-label", label);
        button.button.setAttribute("aria-haspopup", "dialog");
        button.img!.alt = "";
        return button;
    });
}
