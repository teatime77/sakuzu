/**
 * @file src/mjs/headless_plane_loader.mjs
 * @brief Node.js上でplane/tsをヘッドレス実行するための共通DOMシム・TypeScriptローダ・Env生成・定理再生ヘルパ。
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * @brief このスクリプトのファイルパス。
 */
const __filename = fileURLToPath(import.meta.url);
/**
 * @brief このスクリプトの所属ディレクトリ。
 */
const __dirname = path.dirname(__filename);
/**
 * @brief リポジトリのルートディレクトリ絶対パス。
 */
export const ROOT_DIR = path.resolve(__dirname, "../..");

/**
 * @brief 初期化済みランタイムPromiseのキャッシュ。
 */
let runtimePromise = null;

/**
 * @brief 最小限のDOM要素スタブを生成する。
 * @param {string} tag タグ名。
 * @return {object} DOM要素スタブ。
 */
function makeEl(tag = "div") {
    const el = {
        tagName: tag.toUpperCase(),
        id: "",
        className: "",
        textContent: "",
        innerHTML: "",
        value: "",
        checked: false,
        disabled: false,
        style: {},
        dataset: {},
        children: [],
        childNodes: [],
        parentNode: null,
        classList: { add: () => {}, remove: () => {}, toggle: () => {} },
        setAttribute: () => {},
        getAttribute: () => null,
        addEventListener: () => {},
        removeEventListener: () => {},
        append(...nodes) {
            for (const n of nodes) {
                if (n && typeof n === "object") {
                    n.parentNode = el;
                    el.children.push(n);
                    el.childNodes.push(n);
                }
            }
        },
        appendChild(n) {
            el.append(n);
            return n;
        },
        removeChild(n) {
            const idx = el.children.indexOf(n);
            if (idx >= 0) {
                el.children.splice(idx, 1);
                el.childNodes.splice(idx, 1);
            }
            return n;
        },
        remove() {
            if (el.parentNode) {
                el.parentNode.removeChild(el);
            }
        },
        open: false,
        show() {
            el.open = true;
        },
        showModal() {
            el.open = true;
        },
        close() {
            el.open = false;
        },
        querySelector: () => null,
        getElementsByClassName(cls) {
            const out = [];
            const walk = (node) => {
                for (const c of node.children ?? []) {
                    if (c.className === cls) {
                        out.push(c);
                    }
                    walk(c);
                }
            };
            walk(el);
            return out;
        },
        querySelectorAll: () => [],
        toDataURL: () => "data:image/png;base64,iVBORw0KGgo=",
        getContext: () => new Proxy({}, {
            get(_t, prop) {
                if (prop === "measureText") {
                    return () => ({
                        width: 40,
                        actualBoundingBoxAscent: 12,
                        actualBoundingBoxDescent: 4,
                        fontBoundingBoxAscent: 14,
                        fontBoundingBoxDescent: 4,
                    });
                }
                if (prop === "createImageData") {
                    return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
                }
                return () => {};
            },
        }),
        getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, width: 960, height: 480 }),
        width: 960,
        height: 480,
        clientWidth: 960,
        clientHeight: 480,
        offsetWidth: 960,
        offsetHeight: 480,
    };
    return el;
}

/**
 * @brief Node.js環境にDOMシムとTypeScriptオンザフライローダを一度だけ初期化する。
 * @param {{ verbose?: boolean }} options ログ制御オプション。
 * @return {Promise<object>} ロード済みの@plane・@i18n・内部モジュール群。
 */
export async function loadPlaneRuntime(options = {}) {
    if (runtimePromise !== null) {
        return runtimePromise;
    }

    runtimePromise = (async () => {
        const require = createRequire(import.meta.url);
        const ts = require("typescript");

        const aliases = {
            "@plane": path.join(ROOT_DIR, "src/ts/index.ts"),
            "@i18n": path.join(ROOT_DIR, "src/ts/base/index.ts"),
        };

        if (globalThis.window === undefined) {
            globalThis.window = globalThis;
        }
        if (globalThis.HTMLElement === undefined) {
            globalThis.HTMLElement = class HTMLElement {};
        }
        if (globalThis.HTMLButtonElement === undefined) {
            globalThis.HTMLButtonElement = class HTMLButtonElement extends globalThis.HTMLElement {};
        }
        if (globalThis.getComputedStyle === undefined) {
            globalThis.getComputedStyle = () => ({
                getPropertyValue: () => "",
                fontSize: "16px",
                fontFamily: "sans-serif",
                fontWeight: "normal",
                fontStyle: "normal",
                font: "16px sans-serif",
                paddingLeft: "0px",
                paddingRight: "0px",
                paddingTop: "0px",
                paddingBottom: "0px",
                borderLeftWidth: "0px",
                borderRightWidth: "0px",
                borderTopWidth: "0px",
                borderBottomWidth: "0px",
                marginLeft: "0px",
                marginRight: "0px",
                marginTop: "0px",
                marginBottom: "0px",
                lineHeight: "20px",
            });
        }
        if (globalThis.alert === undefined) {
            globalThis.alert = (m) => {
                throw new Error(`sakuzu alert: ${m}`);
            };
        }
        if (globalThis.localStorage === undefined) {
            globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
        }
        if (globalThis.location === undefined) {
            globalThis.location = {
                href: "http://localhost/plane/index.html",
                search: "",
                origin: "http://localhost",
                pathname: "/plane/index.html",
            };
        }
        const origSetTimeout = globalThis.setTimeout;
        globalThis.setTimeout = (fn, _ms, ...rest) => {
            return origSetTimeout(fn, 0, ...rest);
        };
        if (globalThis.requestAnimationFrame === undefined) {
            globalThis.requestAnimationFrame = (cb) => {
                const id = origSetTimeout(() => cb(Date.now()), 0);
                id.unref();
                return id;
            };
        }
        if (globalThis.cancelAnimationFrame === undefined) {
            globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
        }
        if (globalThis.speechSynthesis === undefined) {
            globalThis.speechSynthesis = { cancel: () => {}, speak: () => {}, getVoices: () => [] };
        }
        if (globalThis.document === undefined) {
            globalThis.document = {
                cookie: "",
                location: globalThis.location,
                body: makeEl("body"),
                documentElement: makeEl("html"),
                createElement: makeEl,
                createTextNode: (t) => ({ nodeType: 3, textContent: t }),
                getElementById: () => null,
                addEventListener: () => {},
                removeEventListener: () => {},
            };
        }
        if (globalThis.fetch === undefined) {
            globalThis.fetch = async (urlStr) => {
                const clean = String(urlStr).replace(/^https?:\/\/[^/]+/, "").replace(/^\/+/, "");
                const abs = path.join(ROOT_DIR, clean);
                if (!fs.existsSync(abs)) {
                    return { ok: false, status: 404, text: async () => "" };
                }
                const text = fs.readFileSync(abs, "utf8");
                return { ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) };
            };
        }

        registerHooks({
            resolve(specifier, context, next) {
                if (aliases[specifier]) {
                    return next(pathToFileURL(aliases[specifier]).href, context);
                }
                if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
                    const file = fileURLToPath(new URL(specifier, context.parentURL));
                    for (const c of [file, `${file}.ts`, file.replace(/\.js$/, ".ts")]) {
                        if (fs.existsSync(c) && fs.statSync(c).isFile()) {
                            return next(pathToFileURL(c).href, context);
                        }
                    }
                }
                return next(specifier, context);
            },
            load(url, context, next) {
                if (url.endsWith(".ts") && !url.includes("node_modules")) {
                    return {
                        format: "module",
                        shortCircuit: true,
                        source: ts.transpileModule(fs.readFileSync(fileURLToPath(url), "utf8"), {
                            compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
                        }).outputText,
                    };
                }
                return next(url, context);
            },
        });

        const origLog = console.log;
        if (!options.verbose) {
            console.log = () => {};
        }

        const i18n = await import("@i18n");
        const plane = await import("@plane");
        const { View } = await import(pathToFileURL(path.join(ROOT_DIR, "src/ts/ui/view.ts")).href);
        const { makeSelectionDlg } = await import(pathToFileURL(path.join(ROOT_DIR, "src/ts/interaction/selection_dialog.ts")).href);
        const relations = await import(pathToFileURL(path.join(ROOT_DIR, "src/ts/relations/relations.ts")).href);
        const enums = await import(pathToFileURL(path.join(ROOT_DIR, "src/ts/core/enums.ts")).href);

        plane.initializePlaneServices();

        if (!options.verbose) {
            console.log = origLog;
        }

        return {
            i18n,
            plane,
            View,
            makeSelectionDlg,
            relations,
            enums,
            origLog,
        };
    })();

    return runtimePromise;
}

/**
 * @brief TheoremApply操作をヘッドレス環境で再生するハンドラを生成する。
 * @param {object} runtime loadPlaneRuntimeの戻り値。
 * @param {string} drawingsDir 定理・公理JSONのルートディレクトリ。
 * @return {Function} env.applyTheoremOperationへ設定可能なハンドラ。
 */
export function makeHeadlessTheoremApplier(runtime, drawingsDir) {
    const { plane, i18n } = runtime;

    async function applyOp(operation, _silent, _speech) {
        const destEnv = operation.env;
        const theoremPath = path.join(drawingsDir, operation.theoremFile);
        if (!fs.existsSync(theoremPath)) {
            throw new Error(`Theorem file not found: ${theoremPath}`);
        }
        const data = JSON.parse(fs.readFileSync(theoremPath, "utf8"));
        const handle = await createHeadlessEnv(runtime, drawingsDir);
        try {
            const targetEnv = handle.env;
            const ops = await plane.loadOperationsJSON(targetEnv, data);
            targetEnv.playback.isPlaying = true;
            targetEnv.setPlayMode(i18n.PlayMode.fastForward);
            const pb = new plane.PlayBack(targetEnv, targetEnv.view, ops);
            targetEnv.playback.playBackOperations = pb;
            while (!pb.done()) {
                await pb.stepSilent();
            }
            if (Array.isArray(data.axiomConclusions)) {
                plane.applyAxiomConclusions(targetEnv, data.axiomConclusions);
            }
            targetEnv.playback.isPlaying = false;
            targetEnv.setPlayMode(i18n.PlayMode.stop);

            const theoremConclusionShapeIds = Array.isArray(data.theoremConclusionShapeIds)
                ? data.theoremConclusionShapeIds.filter((id) => typeof id === "string")
                : [];

            const anglePairs = [];
            for (const [idA, idB] of operation.anglePairs ?? []) {
                const a = targetEnv.idMap.get(idA);
                const b = destEnv.idMap.get(idB);
                if (a instanceof plane.Angle && b instanceof plane.Angle) {
                    anglePairs.push([a, b]);
                }
            }

            const lengthSymbolPairs = [];
            for (const [idA, idB] of operation.lengthSymbolPairs ?? []) {
                const a = targetEnv.idMap.get(idA);
                const b = destEnv.idMap.get(idB);
                if (a instanceof plane.LengthSymbol && b instanceof plane.LengthSymbol) {
                    lengthSymbolPairs.push([a, b]);
                }
            }

            const circleEntries = Object.entries(operation.circleMap ?? {});
            plane.applyTheorem({
                theoremFile: operation.theoremFile,
                envA: targetEnv,
                envB: destEnv,
                solution: {
                    pointMap: new Map(Object.entries(operation.pointMap ?? {})),
                    lineMap: new Map(Object.entries(operation.lineMap ?? {})),
                    circleMap: circleEntries.length > 0 ? new Map(circleEntries) : undefined,
                },
                anglePairs,
                lengthSymbolPairs,
                theoremConclusionShapeIds,
            });
        }
        finally {
            handle.dispose();
        }
    }

    return applyOp;
}

/**
 * @brief 定理適用対応済みのヘッドレス作図環境を生成する。
 * @param {object} runtime loadPlaneRuntimeの戻り値。
 * @param {string} drawingsDir 定理・公理JSONのルートディレクトリ。
 * @return {Promise<{ env: object, view: object, dispose: () => void }>} 環境ハンドル。
 */
export async function createHeadlessEnv(runtime, drawingsDir = path.join(ROOT_DIR, "public/drawings")) {
    const { plane, i18n, View, makeSelectionDlg } = runtime;
    const env = new plane.Env();
    env.applyTheoremOperation = makeHeadlessTheoremApplier(runtime, drawingsDir);
    const pl = new plane.WorkspaceDom(env);
    env.modalHost = document.createElement("div");
    env.pointer = document.createElement("img");
    const canvas = document.createElement("canvas");
    pl.canvas_block.append(canvas);
    const view = new View(env, canvas);
    view.setMinMax(new i18n.Vec2(-6, -3), new i18n.Vec2(6, 3));
    plane.initRelations(env);
    await makeSelectionDlg(env);
    return {
        env,
        view,
        dispose() {
            env.dispose();
        },
    };
}

/**
 * @brief 操作列JSONをヘッドレス環境で指定ステップ数まで再生する。
 * @param {object} runtime loadPlaneRuntimeの戻り値。
 * @param {object} data パース済みJSONオブジェクト。
 * @param {string} drawingsDir 定理・公理JSONのルートディレクトリ。
 * @param {number | undefined} limitSteps 停止する操作インデックス上限（省略時は最後まで再生）。
 * @return {Promise<{ env: object, view: object, dispose: () => void }>} 再生済み環境ハンドル。
 */
export async function replayDrawingData(runtime, data, drawingsDir, limitSteps = undefined) {
    const { plane, i18n } = runtime;
    const handle = await createHeadlessEnv(runtime, drawingsDir);
    const { env, view } = handle;
    const ops = await plane.loadOperationsJSON(env, data);
    env.playback.isPlaying = true;
    env.setPlayMode(i18n.PlayMode.fastForward);
    const pb = new plane.PlayBack(env, view, ops);
    env.playback.playBackOperations = pb;
    let idx = 0;
    while (!pb.done()) {
        if (limitSteps !== undefined && idx >= limitSteps) {
            break;
        }
        await pb.stepSilent();
        idx++;
    }
    if (limitSteps === undefined && Array.isArray(data.axiomConclusions)) {
        plane.applyAxiomConclusions(env, data.axiomConclusions);
    }
    env.playback.isPlaying = false;
    env.setPlayMode(i18n.PlayMode.stop);
    env.playback.playBackOperations = undefined;
    return handle;
}

/**
 * @brief 指定ディレクトリ以下のJSONファイル一覧をソートして収集する。
 * @param {string} rootDir 探索ルートディレクトリ。
 * @return {string[]} 絶対パスのソート済み配列。
 */
export function collectJsonFiles(rootDir) {
    if (!fs.existsSync(rootDir)) {
        return [];
    }
    const stat = fs.statSync(rootDir);
    if (stat.isFile()) {
        return rootDir.endsWith(".json") ? [rootDir] : [];
    }
    const results = [];
    const walk = (dir) => {
        const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
        for (const ent of entries) {
            const full = path.join(dir, ent.name);
            if (ent.isDirectory()) {
                walk(full);
            }
            else if (ent.isFile() && ent.name.endsWith(".json")) {
                results.push(full);
            }
        }
    };
    walk(rootDir);
    return results;
}
