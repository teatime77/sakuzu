/** Vite開発サーバーを実行しているPCの、プロジェクト内のファイルを扱う。 */
const endpoint = "/__local-files";

/** 開発サーバー以外では使えない。HTTPエラーは呼出側へ例外として返す。 */
async function requestFile(operation: string, path: string, init?: RequestInit): Promise<Response> {
    if (!import.meta.env.DEV) {
        throw new Error("ローカルファイル操作にはViteの開発サーバーが必要です。");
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

/** 指定フォルダー直下の通常ファイル名を名前順に返す。フォルダーやリンクは含めない。 */
export async function listFiles(folderPath: string): Promise<string[]> {
    const response = await requestFile("list", folderPath);
    return response.json();
}

/** 指定したパスのテキストをUTF-8で読む。相対パスはプロジェクトルート基準。 */
export async function readTextFile(filePath: string): Promise<string> {
    const response = await requestFile("text", filePath);
    return response.text();
}

/** UTF-8で新規作成または上書きする。親フォルダーはあらかじめ作成しておく。 */
export async function writeTextFile(filePath: string, text: string): Promise<void> {
    await requestFile("text", filePath, {
        method: "PUT",
        headers: {"Content-Type": "text/plain; charset=utf-8"},
        body: text
    });
}
