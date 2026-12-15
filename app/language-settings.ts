/**
 * uroaのshowLangDlgに対応する音声・字幕の言語選択。
 * plane/index.htmlのlang-dlgを共有し、main.tsとlessons.tsに画像ボタンを提供する。
 * 選択はVoiceLanguage/TextLanguage Cookieに保存する。起動時はURL、Cookie、日本語の順で使う。
 * 字幕の変更時は翻訳を読み込み直し、以後生成する文章へ適用する。
 */
import { langCodeList, loadTranslationMap, setTextLanguageCode, setVoiceLanguageCode, textLanguageCode, voiceLanguageCode } from "@i18n";
import { $button, Button } from "@layout";

/** URLと保存済みの値は、対応する12言語のコードだけを受け付ける。 */
export function restoreLanguages(url: URL): void {
    const cookies = new Map(document.cookie.split(";").map(cookie => {
        const [name, value] = cookie.trim().split("=");
        return [name, value] as const;
    }));
    /**
     * アプリが提供する3文字の言語コードかを判定する。
     */
    const supported = (code: string | null | undefined): code is string => {
        return langCodeList.some(([language]) => language === code);
    };
    /**
     * URLの指定を優先し、次にCookie、どちらも有効でなければ日本語を選ぶ。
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

/** ダイアログの選択対象。音声ボタンと字幕ボタンで切り替える。 */
let isVoiceLanguage = true;

/** 選択中の言語を示して、共通の言語ダイアログを開く。Escapeや閉じる操作では変更しない。 */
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

/** 字幕翻訳の読込完了まで選択を止め、失敗は起動元のエラー表示へ渡す。 */
export function initLanguageDialog(reportError: (error: unknown) => void): void {
    const dialog = document.getElementById("lang-dlg") as HTMLDialogElement;
    const buttons = dialog.querySelectorAll<HTMLButtonElement>(".lang_button");
    for (const button of buttons) {
        button.addEventListener("click", async () => {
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

/** 作図用Layoutでは絶対配置、教材画面の通常DOMでは通常配置の画像ボタンを作る。 */
export function makeLanguageButtons(inLayout = true): Button[] {
    return [true, false].map(isVoice => {
        const label = isVoice ? "音声の言語" : "字幕の言語";
        const button = $button({
            className: "language-setting-button",
            position: inLayout ? "absolute" : "static",
            url: `./images/${isVoice ? "volume" : "subtitle"}.png`,
            width: "36px",
            height: "36px",
            margin: "auto 5px",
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
