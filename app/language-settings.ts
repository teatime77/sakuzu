/**
 * @file app/language-settings.ts
 * @brief 音声と字幕の言語選択を共有し、URLとCookieから設定を復元する。
 */
import { langCodeList, loadTranslationMap, setTextLanguageCode, setVoiceLanguageCode, textLanguageCode, voiceLanguageCode } from "@i18n";
import { $button, Button } from "@layout";

/**
 * @brief URLとCookieから対応言語だけを選んで復元する。
 * @param url 取得元または接続先のURL。
 * @details 対応する言語コードだけを採用し、URL引数、Cookie、jpnの順に選ぶ。字幕と音声は独立して復元する。
 * @details URLと保存済みの値は、対応する12言語のコードだけを受け付ける。
 */
export function restoreLanguages(url: URL): void {
    const cookies = new Map(document.cookie.split(";").map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param cookie 言語設定を取り出すCookie文字列。
         * @return 宣言した順に結果を並べた組。
         */
        cookie => {
        const [name, value] = cookie.trim().split("=");
        return [name, value] as const;
    }));
    /**
     * @brief 対応している言語コードか調べる。
     * @param code 設定する言語コード。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    const supported = (code: string | null | undefined): code is string => {
        return langCodeList.some(
            /**
             * @brief 条件を満たす要素があるか調べるための判定を行う。
             * @param [language] 対応言語一覧から取り出した言語コード。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            ([language]) => language === code);
    };
    /**
     * @brief URLとCookieを優先順に調べ、対応言語または日本語を選ぶ。
     * @param parameter 読み込むURL引数の名前。
     * @param cookie 言語設定を取り出すCookie文字列。
     * @return 取得・生成した文字列。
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
 * @brief 共有ダイアログが音声言語を編集中かどうか。
 * @details ダイアログの選択対象。音声ボタンと字幕ボタンで切り替える。
 */
let isVoiceLanguage = true;

/**
 * @brief 音声または字幕の選択中の言語を示してダイアログを開く。
 * @param isVoice 音声言語を編集する場合はtrue。
 * @details 選択中の言語を示して、共通の言語ダイアログを開く。Escapeや閉じる操作では変更しない。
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
 * @brief 言語選択の入力と翻訳の再読込を接続する。
 * @param reportError 失敗を画面へ通知する処理。
 * @details 字幕翻訳の読込完了まで選択を止め、失敗は起動元のエラー表示へ渡す。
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
             * @brief clickイベントを受け取り、対応する状態・表示を更新する。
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
 * @brief 音声・字幕の言語選択ボタンを生成する。
 * @param inLayout 画面全体の配置を管理するレイアウト。
 * @return 取得・生成したクリックボタンの配列。
 * @details 作図用Layoutでは絶対配置、教材画面の通常DOMでは通常配置の画像ボタンを作る。
 */
export function makeLanguageButtons(inLayout = true): Button[] {
    return [true, false].map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param isVoice 音声言語を編集する場合はtrue。
         * @return 取得・生成したクリックボタン。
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
             * @brief クリックした図形と位置を入力途中の状態へ反映する。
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
