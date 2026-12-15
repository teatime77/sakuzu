/**
 * Vite開発サーバーにプロジェクト内のファイル操作APIを提供する。ブラウザー側の呼出しはapp/local-files.tsに置く。
 */
import { lstat, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Plugin } from "vite";

/** app/local-files.ts用のAPI。開発時だけ登録し、操作範囲をプロジェクト内に限定する。 */
export function localFilesPlugin(): Plugin {
    return {
        name: "local-files",
        apply: "serve",
        /**
         * 開発サーバーへローカルファイルAPIを取り付け、ルート内のUTF-8操作へ限定する。
         */
        async configureServer(server) {
            const root = await realpath(server.config.root);

            /** ../、絶対パス、シンボリックリンクによるルート外へのアクセスを拒否する。 */
            function checkInsideRoot(filePath: string): string {
                const relative = path.relative(root, filePath);
                if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
                    throw Object.assign(new Error("プロジェクト外のパスは使用できません。"), {status: 403});
                }
                return filePath;
            }

            /** 新規保存の場合も、実在する親フォルダーと既存リンクの行き先を確認する。 */
            async function resolvePath(value: string | null, writing: boolean): Promise<string> {
                if (!value || value.includes("\0")) {
                    throw Object.assign(new Error("pathを指定してください。"), {status: 400});
                }
                const requested = checkInsideRoot(path.resolve(root, value));
                if (writing) {
                    checkInsideRoot(await realpath(path.dirname(requested)));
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
            server.middlewares.use(async (req, res, next) => {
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
                        const entries = await readdir(filePath, {withFileTypes: true});
                        const names = entries.filter(entry => entry.isFile()).map(entry => entry.name).sort();
                        res.setHeader("Content-Type", "application/json; charset=utf-8");
                        res.end(JSON.stringify(names));
                    }
                    else if (writing) {
                        const chunks: Buffer[] = [];
                        for await (const chunk of req) {
                            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
                        }
                        await writeFile(filePath, Buffer.concat(chunks).toString("utf8"), "utf8");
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
                         * ファイルAPIの失敗応答に使うHTTPステータス番号。
                         */
                        status?: number};
                    res.statusCode = failure.status ?? ({ENOENT: 404, ENOTDIR: 400, EISDIR: 400, EACCES: 403, EPERM: 403}[failure.code ?? ""] ?? 500);
                    res.end(failure.message ?? "ファイル操作に失敗しました。");
                }
            });
        }
    };
}
