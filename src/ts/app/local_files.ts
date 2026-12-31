/**
 * @file src/ts/app/local_files.ts
 * @brief Vite開発サーバーを実行しているPCの、プロジェクト内のファイルを扱う。
 */
import { t } from "@i18n";
/**
 * @brief 開発サーバーのローカルファイルAPIの基底パス。
 */
const endpoint = "/__local-files";

/**
 * @brief 開発サーバーまたはローカルホストの静的配信サーバー経由でファイルAPIへ接続する。
 * @details 書き込み（PUT）はVite開発サーバー時のみ許可し、読み取り（GET）は127.0.0.1/localhostの静的配信サーバー（Colab評価用など）でも許可する。HTTPエラーは呼出側へ例外として返す。
 * @param operation 実行または記録する操作。
 * @param path 参照先のパス。
 * @param init HTTP要求のメソッド・ヘッダー・本文。
 * @return 非同期処理の完了時に得られる、成功したHTTP応答。失敗時は例外を送出する。
 */
async function requestFile(operation: string, path: string, init?: RequestInit): Promise<Response> {
    const isWrite = (init?.method ?? "GET").toUpperCase() !== "GET";
    const host = typeof window !== "undefined" ? window.location.hostname : "";
    const isLocalHost = host === "127.0.0.1" || host === "localhost";
    if (!import.meta.env.DEV && (isWrite || !isLocalHost)) {
        throw new Error(t("error.localFilesDevOnly"));
    }
    const response = await fetch(`${endpoint}/${operation}?${new URLSearchParams({path})}`, {
        ...init,
        cache: "no-store"
    });
    if (!response.ok) {
        throw new Error(await response.text());
    }
    return response;
}

/**
 * @brief 指定フォルダー直下の通常ファイル名を名前順に返す。フォルダーやリンクは含めない。
 * @param folderPath 対象フォルダーのパス。
 * @return 非同期処理の完了時に得られる、フォルダー直下にある通常ファイルの名前順の一覧。
 */
export async function listFiles(folderPath: string): Promise<string[]> {
    const response = await requestFile("list", folderPath);
    return response.json();
}

/**
 * @brief 指定したパスのテキストをUTF-8で読む。相対パスはプロジェクトルート基準。
 * @param filePath 読書きするファイルのパス。
 * @return 非同期処理の完了時に得られる、UTF-8として読み込んだファイルの本文。
 */
export async function readTextFile(filePath: string): Promise<string> {
    const response = await requestFile("text", filePath);
    return response.text();
}

/**
 * @brief UTF-8で新規作成または上書きする。親フォルダーはあらかじめ作成しておく。
 * @param filePath 読書きするファイルのパス。
 * @param text 処理対象の文字列。
 */
export async function writeTextFile(filePath: string, text: string): Promise<void> {
    await requestFile("text", filePath, {
        method: "PUT",
        headers: {"Content-Type": "text/plain; charset=utf-8"},
        body: text
    });
}

/**
 * @brief UTF-8ファイルを新規作成する。同名ファイルはHTTP 409で拒否し、上書きしない。
 * @param filePath 新規作成するファイルのパス。
 * @param text 書き込む文字列。
 */
export async function createTextFile(filePath: string, text: string): Promise<void> {
    await requestFile("text", filePath, {
        method: "PUT",
        headers: {"Content-Type": "text/plain; charset=utf-8", "If-None-Match": "*"},
        body: text
    });
}
