/**
 * @file vite.config.ts
 * @brief 独立した作図アプリの起点HTML・モジュール別名・静的出力を定義するVite設定。
 */
import { defineConfig, normalizePath } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { localFilesPlugin } from "./tools/local-files-plugin";

/**
 * @brief 処理の起点となるルート。
 */
const root = fileURLToPath(new URL(".", import.meta.url));
/** Pythonのダウンロード先や実行結果は、Windowsで書込中のファイルを監視しない。 */
const temporaryRoot = normalizePath(path.resolve(root, "tmp"));

// uroaの別アプリ用プラグインを外し、作図用の二つのHTMLだけをビルドする。
// 名前でツールを選択するため、元の設定どおりminifyを無効にする。
export default defineConfig({
    root,
    base: "./",
    plugins: [localFilesPlugin()],
    server: {
        watch: {
            ignored: [temporaryRoot, `${temporaryRoot}/**`]
        }
    },
    resolve: {
        alias: {
            "@plane": path.resolve(root, "plane/ts"),
            "@i18n": path.resolve(root, "i18n/ts"),
            "@parser": path.resolve(root, "parser/ts"),
            "@algebra": path.resolve(root, "algebra/ts"),
            "@layout": path.resolve(root, "layout/ts")
        }
    },
    build: {
        target: "esnext",
        minify: false,
        sourcemap: true,
        emptyOutDir: true,
        outDir: "dist",
        rollupOptions: {
            input: {
                main: path.resolve(root, "index.html"),
                plane: path.resolve(root, "plane/index.html")
            },
            output: {
                entryFileNames: "[name].mjs",
                chunkFileNames: "[name].mjs",
                assetFileNames: "[name].[ext]"
            }
        }
    }
});
