/**
 * @file tools/local-files-plugin.ts
 * @brief Vite開発サーバーにプロジェクト内のファイル操作APIを提供する。ブラウザー側の呼出しはapp/local-files.tsに置く。
 */
import { lstat, mkdir, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Plugin } from "vite";

/**
 * @brief app/local-files.ts用のAPI。開発時だけ登録し、操作範囲をプロジェクト内に限定する。
 * @return ローカルファイルAPIを開発サーバーへ登録するViteプラグイン。
 */
export function localFilesPlugin(): Plugin {
    return {
        name: "local-files",
        apply: "serve",
        /**
         * @brief 開発サーバーへローカルファイルAPIを取り付け、ルート内のUTF-8操作へ限定する。
         * @param server ミドルウェアを登録するVite開発サーバー。
         */
        async configureServer(server) {
            const root = await realpath(server.config.root);

            /**
             * @brief ../、絶対パス、シンボリックリンクによるルート外へのアクセスを拒否する。
             * @param filePath 読書きするファイルのパス。
             * @return 生成または取得した文字列。
             */
            function checkInsideRoot(filePath: string): string {
                const relative = path.relative(root, filePath);
                if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
                    throw Object.assign(new Error("プロジェクト外のパスは使用できません。"), {status: 403});
                }
                return filePath;
            }

            /**
             * @brief 新規保存の場合も、実在する親フォルダーと既存リンクの行き先を確認する。
             * @param value 判定・変換・設定の対象となる値。
             * @param writing ファイル書込先として検査するかどうか。
             * @return 非同期処理の完了時に得られる、生成または取得した文字列。
             */
            async function resolvePath(value: string | null, writing: boolean): Promise<string> {
                if (!value || value.includes("\0")) {
                    throw Object.assign(new Error("pathを指定してください。"), {status: 400});
                }
                const requested = checkInsideRoot(path.resolve(root, value));
                if (writing) {
                    const parentDir = path.dirname(requested);
                    await mkdir(parentDir, { recursive: true });
                    checkInsideRoot(await realpath(parentDir));
                    try {
                        await lstat(requested);
                    }
                    catch (error) {
                        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                            return requested;
                        }
                        throw error;
                    }
                }
                return checkInsideRoot(await realpath(requested));
            }

            // パスを完全一致で判定し、他のURLはViteの通常の処理へ渡す。
            server.middlewares.use(
                /**
                 * @brief 呼出先から渡された値に応じて処理を実行する。
                 * @param req コールバックに渡された対象の要素。
                 * @param res コールバックに渡された対象の要素。
                 * @param next 解決や読込を引き継ぐ次のNodeフック。
                 */
                async (req, res, next) => {
                const url = new URL(req.url ?? "/", "http://localhost");
                if (url.pathname !== "/__local-files/list" && url.pathname !== "/__local-files/text") {
                    next();
                    return;
                }
                res.setHeader("Cache-Control", "no-store");
                res.setHeader("Content-Type", "text/plain; charset=utf-8");
                try {
                    // 他のWebサイトからの読書きを受け付けない。CORSの許可も付けない。
                    const protocol = server.config.server.https ? "https" : "http";
                    const origin = `${protocol}://${req.headers.host}`;
                    if ((req.headers.origin && req.headers.origin !== origin) || req.headers["sec-fetch-site"] === "cross-site") {
                        throw Object.assign(new Error("同じオリジンからのみ操作できます。"), {status: 403});
                    }
                    const listing = url.pathname.endsWith("/list");
                    const writing = !listing && req.method === "PUT";
                    if (req.method !== "GET" && !writing) {
                        res.setHeader("Allow", listing ? "GET" : "GET, PUT");
                        throw Object.assign(new Error("対応していないHTTPメソッドです。"), {status: 405});
                    }
                    const filePath = await resolvePath(url.searchParams.get("path"), writing);
                    if (listing) {
                        /**
                         * @brief 指定フォルダー配下の通常ファイルを再帰的に収集し、POSIX区切りの相対パス一覧を返す。
                         * @param currentDir 走査中の絶対パス。
                         * @param prefix 基底フォルダーからの相対パス接頭辞。
                         * @return 収集した相対パス配列。
                         */
                        const collectFiles = async (currentDir: string, prefix: string): Promise<string[]> => {
                            const entries = await readdir(currentDir, { withFileTypes: true });
                            const collected: string[] = [];
                            for (const entry of entries) {
                                if (entry.name.startsWith(".")) {
                                    continue;
                                }
                                const relPath = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
                                if (entry.isDirectory()) {
                                    const subFiles = await collectFiles(path.join(currentDir, entry.name), relPath);
                                    collected.push(...subFiles);
                                }
                                else if (entry.isFile()) {
                                    collected.push(relPath);
                                }
                            }
                            return collected;
                        };
                        const names = (await collectFiles(filePath, "")).sort();
                        res.setHeader("Content-Type", "application/json; charset=utf-8");
                        res.end(JSON.stringify(names));
                    }
                    else if (writing) {
                        const chunks: Buffer[] = [];
                        for await (const chunk of req) {
                            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
                        }
                        // 存在確認と書込みを分けず、同時保存でも既存ファイルを上書きしない。
                        const exclusive = req.headers["if-none-match"] === "*";
                        await writeFile(filePath, Buffer.concat(chunks).toString("utf8"), {
                            encoding: "utf8", flag: exclusive ? "wx" : "w"
                        });
                        res.statusCode = 204;
                        res.end();
                    }
                    else {
                        // Windowsでもディレクトリーをテキストとして読まない。
                        if (!(await lstat(filePath)).isFile()) {
                            throw Object.assign(new Error("通常ファイルを指定してください。"), {status: 400});
                        }
                        res.end(await readFile(filePath, "utf8"));
                    }
                }
                catch (error) {
                    const failure = error as NodeJS.ErrnoException & {
                        /**
                         * @brief ファイルAPIの失敗応答に使うHTTPステータス番号。
                         */
                        status?: number};
                    res.statusCode = failure.status ?? ({ENOENT: 404, EEXIST: 409, ENOTDIR: 400, EISDIR: 400, EACCES: 403, EPERM: 403}[failure.code ?? ""] ?? 500);
                    res.end(failure.message ?? "ファイル操作に失敗しました。");
                }
            });
        }
    };
}
