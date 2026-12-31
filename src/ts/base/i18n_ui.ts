/**
 * @file src/ts/base/i18n_ui.ts
 * @brief キーベースJSON辞書によるUI・トースト・定理名の多言語化と一括再描画を提供する。
 */
import { fetchText } from "./util.js";

/**
 * @brief ロケール辞書の型。
 */
type LocaleDict = Readonly<Record<string, string>>;

/**
 * @brief 読込済みの言語別ロケール辞書キャッシュ。
 */
const localeCache = new Map<string, LocaleDict>();

/**
 * @brief 現在選択されているUI言語コード。
 */
let currentLocaleCode = "eng";

/**
 * @brief UI JSON辞書を提供している言語コード一覧。
 */
const availableUiLocales = new Set<string>(["eng", "jpn"]);

/**
 * @brief 3文字言語コードからHTMLのlang属性用コードへの対応表。
 */
const htmlLangMap: Readonly<Record<string, string>> = {
    eng: "en",
    jpn: "ja",
    ara: "ar",
    chi: "zh",
    fre: "fr",
    ger: "de",
    hin: "hi",
    ind: "id",
    kor: "ko",
    por: "pt",
    rus: "ru",
    spa: "es",
};

/**
 * @brief 言語変更通知を受け取るリスナー集合。
 */
const languageListeners = new Set<() => void>();

/**
 * @brief 指定言語のUIロケールJSONを読み込んでキャッシュする。
 * @param langCode 読み込む3文字言語コード。
 */
async function fetchLocaleDict(langCode: string): Promise<LocaleDict> {
    const cached = localeCache.get(langCode);
    if (cached !== undefined) {
        return cached;
    }
    if (!availableUiLocales.has(langCode)) {
        return {};
    }
    try {
        const text = await fetchText(`./i18n/locales/${langCode}.json?ver=${Date.now()}`);
        const parsed = JSON.parse(text) as Record<string, string>;
        localeCache.set(langCode, parsed);
        return parsed;
    }
    catch {
        return {};
    }
}

/**
 * @brief 現在言語と英語フォールバックのUI辞書を読み込む。
 * @param langCode 設定する3文字言語コード。
 */
export async function loadUiLocale(langCode: string): Promise<void> {
    currentLocaleCode = langCode;
    await fetchLocaleDict("eng");
    if (langCode !== "eng") {
        await fetchLocaleDict(langCode);
    }
}

/**
 * @brief 翻訳キーを現在言語の文字列へ解決し、プレースホルダーを置換する。
 * @param key 翻訳キー。
 * @param params テンプレート置換用のパラメーター辞書。
 * @return 解決後の表示文字列。
 */
export function t(key: string, params?: Record<string, string | number>): string {
    const activeDict = localeCache.get(currentLocaleCode);
    const engDict = localeCache.get("eng");
    let text = activeDict?.[key] ?? engDict?.[key] ?? key;

    if (params !== undefined) {
        for (const [paramKey, paramValue] of Object.entries(params)) {
            text = text.replaceAll(`{${paramKey}}`, String(paramValue));
        }
    }
    return text;
}

/**
 * @brief 定理・作図のカテゴリフォルダー名を現在言語の表示名へ変換する。
 * @param categoryName フォルダー名（例: "00_axioms"）。
 * @return 表示用のカテゴリ名。
 */
export function translateCategoryName(categoryName: string): string {
    const key = `category.${categoryName}`;
    const activeDict = localeCache.get(currentLocaleCode);
    const engDict = localeCache.get("eng");
    const translated = activeDict?.[key] ?? engDict?.[key];
    if (translated !== undefined) {
        return translated;
    }
    return categoryName;
}

/**
 * @brief 定理・作図の相対ファイルパスを現在言語の表示名へ変換する。
 * @param filePath public/drawings基準の相対パス（例: "06_circles/inscribed_angle_theorem.json"）。
 * @return 表示用の定理・作図名。
 */
export function translateTheoremName(filePath: string): string {
    const normalized = filePath.replace(/\\/g, "/").replace(/\.json$/i, "");
    const key = `theorem.${normalized}`;
    const activeDict = localeCache.get(currentLocaleCode);
    const engDict = localeCache.get("eng");
    const translated = activeDict?.[key] ?? engDict?.[key];
    if (translated !== undefined) {
        return translated;
    }
    const baseName = normalized.replace(/^.*\//, "");
    return baseName;
}

/**
 * @brief DOM要素にテキスト翻訳キーを設定し、現在の表示へ即時反映する。
 * @param el 対象のDOM要素。
 * @param key 翻訳キー。
 */
export function setI18nText(el: HTMLElement, key: string): void {
    el.dataset.i18n = key;
    el.textContent = t(key);
}

/**
 * @brief DOM要素にツールチップ・aria-label翻訳キーを設定し、現在の表示へ即時反映する。
 * @param el 対象のDOM要素。
 * @param key 翻訳キー。
 */
export function setI18nTitle(el: HTMLElement, key: string): void {
    el.dataset.i18nTitle = key;
    const text = t(key);
    el.title = text;
    el.setAttribute("aria-label", text);
}

/**
 * @brief 指定ルート配下のdata-i18n属性を持つDOM要素を現在言語で一括更新する。
 * @param root 更新対象のDocumentまたは要素。
 */
export function applyI18n(root: Document | Element = document): void {
    if (typeof root.querySelectorAll !== "function") {
        return;
    }
    if (root === document && document.documentElement !== null) {
        document.title = t("app.title");
        document.documentElement.lang = htmlLangMap[currentLocaleCode] ?? "en";
    }
    for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-i18n]"))) {
        const key = el.dataset.i18n;
        if (key !== undefined) {
            el.textContent = t(key);
        }
    }
    for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-i18n-title]"))) {
        const key = el.dataset.i18nTitle;
        if (key !== undefined) {
            const text = t(key);
            el.title = text;
            el.setAttribute("aria-label", text);
        }
    }
}

/**
 * @brief 言語切替時の再描画コールバックを登録する。
 * @param listener 言語変更後に呼ばれるコールバック。
 * @param signal 解除用のAbortSignal。
 * @return リスナー登録を解除する関数。
 */
export function onLanguageChange(listener: () => void, signal?: AbortSignal): () => void {
    languageListeners.add(listener);
    /**
     * @brief 登録した言語変更リスナーを解除する。
     */
    const unsubscribe = (): void => {
        languageListeners.delete(listener);
    };
    if (signal !== undefined) {
        signal.addEventListener("abort", unsubscribe, { once: true });
    }
    return unsubscribe;
}

/**
 * @brief 画面全体へ現在の言語を適用し、登録済みリスナーへ変更を通知する。
 */
export function notifyLanguageChange(): void {
    applyI18n(document);
    for (const listener of Array.from(languageListeners)) {
        listener();
    }
}
