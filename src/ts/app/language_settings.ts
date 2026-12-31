/**
 * @file src/ts/app/language_settings.ts
 * @brief 表示言語と音声言語を一括管理し、URL・Cookieからの復元と即時切替を行う。
 */
import { loadTranslationMap, notifyLanguageChange, setTextLanguageCode, setVoiceLanguageCode, t, textLanguageCode } from "@i18n";

/**
 * @brief 現在UIで対応している言語コード一覧。
 */
const supportedUiLanguageCodes: readonly string[] = ["eng", "jpn"];

/**
 * @brief 対応しているUI言語コードかどうかを判定する。
 * @param code 判定対象の言語コード。
 * @return 対応言語であればtrue。
 */
function isSupportedLanguage(code: string | null | undefined): code is string {
    return code !== null && code !== undefined && supportedUiLanguageCodes.includes(code);
}

/**
 * @brief URLとCookieから言語コードを選び、表示言語と音声言語の両方へ設定する。
 * @param url 取得元または接続先のURL。
 * @details URL引数（lang / text_lang / voice_lang）、Cookie（Language / TextLanguage）、英語(eng)の順に選ぶ。
 */
export function restoreLanguages(url: URL): void {
    const cookies = new Map(document.cookie.split(";").map(
        /**
         * @brief Cookie文字列をキーと値の組へ分割する。
         * @param cookie 言語設定を取り出すCookie文字列。
         * @return キーと値の組。
         */
        cookie => {
            const [name, value] = cookie.trim().split("=");
            return [name, value] as const;
        }));

    const candidates = [
        url.searchParams.get("lang"),
        url.searchParams.get("text_lang"),
        url.searchParams.get("voice_lang"),
        cookies.get("Language"),
        cookies.get("TextLanguage"),
        cookies.get("VoiceLanguage"),
    ];

    let chosen = "eng";
    for (const candidate of candidates) {
        if (isSupportedLanguage(candidate)) {
            chosen = candidate;
            break;
        }
    }

    setTextLanguageCode(chosen);
    setVoiceLanguageCode(chosen);
}

/**
 * @brief 現在の言語を示して言語選択ダイアログを開く。
 */
export function showLangDlg(): void {
    const dialog = document.getElementById("lang-dlg") as HTMLDialogElement;
    const titleEl = document.getElementById("lang-dlg-title");
    if (titleEl !== null) {
        titleEl.textContent = t("app.language");
    }
    const selected = textLanguageCode;
    for (const button of dialog.querySelectorAll<HTMLButtonElement>(".lang_button")) {
        button.setAttribute("aria-pressed", String(button.value === selected));
    }
    dialog.showModal();
}

/**
 * @brief 言語選択ダイアログのボタン押下を翻訳・音声の一括切替へ接続する。
 * @param reportError 失敗を画面へ通知する処理。
 */
export function initLanguageDialog(reportError:
    /**
     * @brief 呼出側から渡す処理の入出力を定める。
     * @param error 通知する例外。
     */
    (error: unknown) => void): void {
    const dialog = document.getElementById("lang-dlg") as HTMLDialogElement;
    const buttons = dialog.querySelectorAll<HTMLButtonElement>(".lang_button");
    for (const button of buttons) {
        button.addEventListener("click",
            /**
             * @brief clickイベントを受け取り、表示言語と音声言語を一括更新する。
             */
            async () => {
                for (const item of buttons) {
                    item.disabled = true;
                }
                const previousLanguage = textLanguageCode;
                try {
                    const nextCode = button.value;
                    setTextLanguageCode(nextCode);
                    setVoiceLanguageCode(nextCode);
                    await loadTranslationMap();
                    const maxAge = 20 * 365 * 24 * 60 * 60;
                    document.cookie = `Language=${nextCode}; max-age=${maxAge}; path=/; SameSite=Lax`;
                    document.cookie = `TextLanguage=${nextCode}; max-age=${maxAge}; path=/; SameSite=Lax`;
                    document.cookie = `VoiceLanguage=${nextCode}; max-age=${maxAge}; path=/; SameSite=Lax`;
                    notifyLanguageChange();
                    dialog.close();
                }
                catch (error) {
                    setTextLanguageCode(previousLanguage);
                    setVoiceLanguageCode(previousLanguage);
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
