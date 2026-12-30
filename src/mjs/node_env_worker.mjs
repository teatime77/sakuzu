#!/usr/bin/env node
/**
 * @file src/mjs/node_env_worker.mjs
 * @brief Chromium / Playwright なしで AiProofSession を常駐実行する JSON-Lines RPC ワーカー（Phase R5-1）。
 *
 * 描画バックエンド優先順位:
 *   1. @napi-rs/canvas（導入済みならネイティブ Skia 高速描画）
 *   2. canvas (node-canvas)
 *   3. 内蔵のゼロ依存ソフトウェア RGBA ラスタライザ + PNG エンコーダ
 *
 * Protocol (stdin/stdout, 1行1JSON):
 *   Request : { "id": 1, "method": "initAiProofSession", "params": [drawingJson] }
 *   Response: { "id": 1, "ok": true, "result": ... }
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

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
const ROOT_DIR = path.resolve(__dirname, "../..");

// ---------------------------------------------------------------------------
// ゼロ依存フォールバック用 RGBA ラスタライザ & PNG エンコーダ
// ---------------------------------------------------------------------------

/**
 * @brief PNGチャンク検証用のCRC32ルックアップテーブル。
 */
const CRC32_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        t[n] = c >>> 0;
    }
    return t;
})();

/**
 * @brief バイト列のCRC32チェックサムを計算する。
 * @param {Buffer | Uint8Array} buf 対象バイト列。
 * @return {number} 符号なし32ビットCRC値。
 */
function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
}

/**
 * @brief PNG仕様に従うチャンクバイナリを構築する。
 * @param {string} type 4文字のチャンク種別（IHDR/IDAT/IEND等）。
 * @param {Buffer} data チャンク本体データ。
 * @return {Buffer} 長さ・種別・本体・CRCを連結したチャンク。
 */
function makePngChunk(type, data) {
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, "ascii");
    const body = Buffer.concat([typeBuf, data]);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([lenBuf, body, crcBuf]);
}

/**
 * @brief RGBAピクセルバッファをBase64データURL形式のPNGへエンコードする。
 * @param {Buffer} rgba 8bit RGBAピクセルバッファ。
 * @param {number} width 画像幅（px）。
 * @param {number} height 画像高さ（px）。
 * @return {string} data:image/png;base64,... 文字列。
 */
function encodeRgbaToPngBase64(rgba, width, height) {
    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        const dst = y * (stride + 1);
        raw[dst] = 0; // filter: None
        rgba.copy(raw, dst + 1, y * stride, (y + 1) * stride);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    const idat = zlib.deflateSync(raw, { level: 1 });
    const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const png = Buffer.concat([
        sig,
        makePngChunk("IHDR", ihdr),
        makePngChunk("IDAT", idat),
        makePngChunk("IEND", Buffer.alloc(0)),
    ]);
    return "data:image/png;base64," + png.toString("base64");
}

/**
 * @brief CSS色文字列をRGBA 0-255配列へ変換する。
 * @param {string} colorStr CSS色表現（#RGB, #RRGGBB, rgb/rgba, 主要色名）。
 * @return {[number, number, number, number]} RGBA値配列。
 */
function parseCssColor(colorStr) {
    if (typeof colorStr !== "string") {
        return [0, 0, 0, 255];
    }
    const s = colorStr.trim().toLowerCase();
    if (s.startsWith("#")) {
        const hex = s.slice(1);
        if (hex.length === 3) {
            return [
                parseInt(hex[0] + hex[0], 16),
                parseInt(hex[1] + hex[1], 16),
                parseInt(hex[2] + hex[2], 16),
                255,
            ];
        }
        if (hex.length >= 6) {
            return [
                parseInt(hex.slice(0, 2), 16),
                parseInt(hex.slice(2, 4), 16),
                parseInt(hex.slice(4, 6), 16),
                hex.length === 8 ? parseInt(hex.slice(6, 8), 16) : 255,
            ];
        }
    }
    const m = s.match(/^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/);
    if (m) {
        return [
            Math.max(0, Math.min(255, Math.round(Number(m[1])))),
            Math.max(0, Math.min(255, Math.round(Number(m[2])))),
            Math.max(0, Math.min(255, Math.round(Number(m[3])))),
            m[4] !== undefined ? Math.max(0, Math.min(255, Math.round(Number(m[4]) * 255))) : 255,
        ];
    }
    const named = {
        white: [255, 255, 255, 255],
        black: [0, 0, 0, 255],
        red: [239, 68, 68, 255],
        blue: [59, 130, 246, 255],
        green: [22, 163, 74, 255],
        yellow: [250, 204, 21, 255],
        transparent: [0, 0, 0, 0],
    };
    return named[s] ?? [30, 41, 59, 255];
}

/**
 * @brief ネイティブCanvas未導入時に使用するゼロ依存ソフトウェア描画Canvasを生成する。
 * @param {number} width 初期幅（px）。
 * @param {number} height 初期高さ（px）。
 * @return {object} HTMLCanvasElement互換のスタブオブジェクト。
 */
function createFallbackCanvas(width = 512, height = 512) {
    let w = Math.max(1, Math.round(width));
    let h = Math.max(1, Math.round(height));
    let buf = Buffer.alloc(w * h * 4, 255);

    const ensureSize = () => {
        if (buf.length !== w * h * 4) {
            buf = Buffer.alloc(w * h * 4, 255);
        }
    };

    const blendPixel = (x, y, r, g, b, a) => {
        const xi = Math.round(x);
        const yi = Math.round(y);
        if (xi < 0 || xi >= w || yi < 0 || yi >= h || a <= 0) {
            return;
        }
        const idx = (yi * w + xi) * 4;
        if (a >= 255) {
            buf[idx] = r;
            buf[idx + 1] = g;
            buf[idx + 2] = b;
            buf[idx + 3] = 255;
            return;
        }
        const af = a / 255;
        const inv = 1 - af;
        buf[idx] = Math.round(r * af + buf[idx] * inv);
        buf[idx + 1] = Math.round(g * af + buf[idx + 1] * inv);
        buf[idx + 2] = Math.round(b * af + buf[idx + 2] * inv);
        buf[idx + 3] = 255;
    };

    const drawSegment = (x0, y0, x1, y1, col, lw) => {
        const [r, g, b, a] = col;
        const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
        const rad = Math.max(0, Math.floor((lw - 1) * 0.5));
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const px = x0 + (x1 - x0) * t;
            const py = y0 + (y1 - y0) * t;
            for (let dy = -rad; dy <= rad; dy++) {
                for (let dx = -rad; dx <= rad; dx++) {
                    blendPixel(px + dx, py + dy, r, g, b, a);
                }
            }
        }
    };

    const stateStack = [];
    let state = {
        fillStyle: "#000000",
        strokeStyle: "#000000",
        lineWidth: 1,
        globalAlpha: 1,
        font: "14px sans-serif",
        textAlign: "left",
        textBaseline: "alphabetic",
        lineCap: "butt",
        lineJoin: "miter",
    };
    let subpaths = [];
    let curSubpath = null;

    const getColor = (css) => {
        const [r, g, b, a] = parseCssColor(css);
        return [r, g, b, Math.round(a * Math.max(0, Math.min(1, state.globalAlpha)))];
    };

    const ctx = {
        get fillStyle() { return state.fillStyle; },
        set fillStyle(v) { state.fillStyle = v; },
        get strokeStyle() { return state.strokeStyle; },
        set strokeStyle(v) { state.strokeStyle = v; },
        get lineWidth() { return state.lineWidth; },
        set lineWidth(v) { state.lineWidth = Number(v) || 1; },
        get globalAlpha() { return state.globalAlpha; },
        set globalAlpha(v) { state.globalAlpha = Number(v); },
        get font() { return state.font; },
        set font(v) { state.font = String(v); },
        get textAlign() { return state.textAlign; },
        set textAlign(v) { state.textAlign = String(v); },
        get textBaseline() { return state.textBaseline; },
        set textBaseline(v) { state.textBaseline = String(v); },
        get lineCap() { return state.lineCap; },
        set lineCap(v) { state.lineCap = String(v); },
        get lineJoin() { return state.lineJoin; },
        set lineJoin(v) { state.lineJoin = String(v); },
        save() { stateStack.push({ ...state }); },
        restore() { if (stateStack.length > 0) state = stateStack.pop(); },
        setLineDash() {},
        clip() {},
        clearRect(x, y, rw, rh) {
            ensureSize();
            const x0 = Math.max(0, Math.floor(x));
            const y0 = Math.max(0, Math.floor(y));
            const x1 = Math.min(w, Math.ceil(x + rw));
            const y1 = Math.min(h, Math.ceil(y + rh));
            for (let py = y0; py < y1; py++) {
                for (let px = x0; px < x1; px++) {
                    const idx = (py * w + px) * 4;
                    buf[idx] = 255;
                    buf[idx + 1] = 255;
                    buf[idx + 2] = 255;
                    buf[idx + 3] = 255;
                }
            }
        },
        fillRect(x, y, rw, rh) {
            ensureSize();
            const [r, g, b, a] = getColor(state.fillStyle);
            const x0 = Math.max(0, Math.floor(x));
            const y0 = Math.max(0, Math.floor(y));
            const x1 = Math.min(w, Math.ceil(x + rw));
            const y1 = Math.min(h, Math.ceil(y + rh));
            for (let py = y0; py < y1; py++) {
                for (let px = x0; px < x1; px++) {
                    blendPixel(px, py, r, g, b, a);
                }
            }
        },
        strokeRect(x, y, rw, rh) {
            ensureSize();
            const col = getColor(state.strokeStyle);
            drawSegment(x, y, x + rw, y, col, state.lineWidth);
            drawSegment(x + rw, y, x + rw, y + rh, col, state.lineWidth);
            drawSegment(x + rw, y + rh, x, y + rh, col, state.lineWidth);
            drawSegment(x, y + rh, x, y, col, state.lineWidth);
        },
        beginPath() {
            subpaths = [];
            curSubpath = null;
        },
        moveTo(x, y) {
            curSubpath = [[x, y]];
            subpaths.push(curSubpath);
        },
        lineTo(x, y) {
            if (!curSubpath) {
                curSubpath = [[x, y]];
                subpaths.push(curSubpath);
            }
            else {
                curSubpath.push([x, y]);
            }
        },
        closePath() {
            if (curSubpath && curSubpath.length > 1) {
                curSubpath.push([...curSubpath[0]]);
            }
        },
        rect(x, y, rw, rh) {
            this.moveTo(x, y);
            this.lineTo(x + rw, y);
            this.lineTo(x + rw, y + rh);
            this.lineTo(x, y + rh);
            this.closePath();
        },
        roundRect(x, y, rw, rh) {
            this.rect(x, y, rw, rh);
        },
        arc(cx, cy, radius, startAngle, endAngle, ccw = false) {
            const r = Math.max(0.5, Number(radius) || 0.5);
            let span = endAngle - startAngle;
            if (ccw) {
                while (span >= 0) span -= 2 * Math.PI;
            }
            else {
                while (span <= 0) span += 2 * Math.PI;
            }
            if (Math.abs(span) > 2 * Math.PI) span = ccw ? -2 * Math.PI : 2 * Math.PI;
            const segs = Math.max(12, Math.min(72, Math.ceil(Math.abs(span) * r * 0.4)));
            for (let i = 0; i <= segs; i++) {
                const ang = startAngle + (span * i) / segs;
                const px = cx + Math.cos(ang) * r;
                const py = cy + Math.sin(ang) * r;
                if (i === 0 && !curSubpath) {
                    this.moveTo(px, py);
                }
                else {
                    this.lineTo(px, py);
                }
            }
        },
        stroke() {
            ensureSize();
            const col = getColor(state.strokeStyle);
            for (const sp of subpaths) {
                for (let i = 1; i < sp.length; i++) {
                    drawSegment(sp[i - 1][0], sp[i - 1][1], sp[i][0], sp[i][1], col, state.lineWidth);
                }
            }
        },
        fill() {
            ensureSize();
            const [r, g, b, a] = getColor(state.fillStyle);
            for (const sp of subpaths) {
                if (sp.length < 3) continue;
                let minY = h, maxY = 0;
                for (const [, y] of sp) {
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
                const yStart = Math.max(0, Math.floor(minY));
                const yEnd = Math.min(h - 1, Math.ceil(maxY));
                for (let y = yStart; y <= yEnd; y++) {
                    const xs = [];
                    for (let i = 0, j = sp.length - 1; i < sp.length; j = i++) {
                        const [xi, yi] = sp[i];
                        const [xj, yj] = sp[j];
                        if ((yi > y) !== (yj > y)) {
                            xs.push(xj + ((y - yj) * (xi - xj)) / (yi - yj));
                        }
                    }
                    xs.sort((u, v) => u - v);
                    for (let k = 0; k + 1 < xs.length; k += 2) {
                        const x0 = Math.max(0, Math.floor(xs[k]));
                        const x1 = Math.min(w - 1, Math.ceil(xs[k + 1]));
                        for (let x = x0; x <= x1; x++) {
                            blendPixel(x, y, r, g, b, a);
                        }
                    }
                }
            }
        },
        fillText() {},
        measureText: (txt) => ({
            width: String(txt || "").length * 8,
            actualBoundingBoxAscent: 12,
            actualBoundingBoxDescent: 4,
            fontBoundingBoxAscent: 14,
            fontBoundingBoxDescent: 4,
        }),
        createImageData: (iw, ih) => ({ data: new Uint8ClampedArray(iw * ih * 4), width: iw, height: ih }),
    };

    const canvasObj = {
        tagName: "CANVAS",
        style: {},
        dataset: {},
        children: [],
        childNodes: [],
        classList: { add: () => {}, remove: () => {}, toggle: () => {} },
        setAttribute: () => {},
        getAttribute: () => null,
        addEventListener: () => {},
        removeEventListener: () => {},
        getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, width: w, height: h }),
        get width() { return w; },
        set width(v) { w = Math.max(1, Math.round(Number(v) || 1)); ensureSize(); },
        get height() { return h; },
        set height(v) { h = Math.max(1, Math.round(Number(v) || 1)); ensureSize(); },
        get clientWidth() { return w; },
        get clientHeight() { return h; },
        get offsetWidth() { return w; },
        get offsetHeight() { return h; },
        getContext: () => ctx,
        toDataURL: () => {
            ensureSize();
            return encodeRgbaToPngBase64(buf, w, h);
        },
    };
    return canvasObj;
}

// ---------------------------------------------------------------------------
// ネイティブ Canvas（@napi-rs/canvas / canvas）自動検出 & DOM シム差し替え
// ---------------------------------------------------------------------------

/**
 * @brief 検出されたネイティブCanvasバックエンド種別。
 */
let nativeCanvasKind = "fallback_js";
/**
 * @brief ネイティブCanvas生成関数（未導入時はnull）。
 */
let nativeCreateCanvas = null;
for (const pkg of ["@napi-rs/canvas", "canvas"]) {
    try {
        const mod = await import(pkg);
        if (typeof mod.createCanvas === "function") {
            nativeCreateCanvas = mod.createCanvas;
            nativeCanvasKind = pkg;
            break;
        }
    }
    catch {
        // Optional dependency
    }
}

/**
 * @brief ヘッドレス実行ランタイムヘルパ群。
 */
const { loadPlaneRuntime, createHeadlessEnv } = await import("./headless_plane_loader.mjs");
/**
 * @brief ロード済みの作図ランタイム一式。
 */
const runtime = await loadPlaneRuntime({ verbose: false });
if (typeof globalThis.addEventListener !== "function") {
    globalThis.addEventListener = () => {};
}
if (typeof globalThis.removeEventListener !== "function") {
    globalThis.removeEventListener = () => {};
}

// document.createElement("canvas") を実描画可能なキャンバスへフックする
/**
 * @brief 差し替え前のdocument.createElement関数。
 */
const origCreateElement = globalThis.document.createElement;
globalThis.document.createElement = (tag = "div") => {
    if (String(tag).toLowerCase() === "canvas") {
        if (nativeCreateCanvas) {
            const c = nativeCreateCanvas(512, 512);
            c.style = c.style ?? {};
            c.dataset = c.dataset ?? {};
            c.classList = c.classList ?? { add: () => {}, remove: () => {}, toggle: () => {} };
            c.setAttribute = c.setAttribute ?? (() => {});
            c.getAttribute = c.getAttribute ?? (() => null);
            c.addEventListener = c.addEventListener ?? (() => {});
            c.removeEventListener = c.removeEventListener ?? (() => {});
            c.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: c.width, height: c.height });
            return c;
        }
        return createFallbackCanvas(512, 512);
    }
    return origCreateElement(tag);
};

// AiProofSession を TypeScript のまま直接ロードする
/**
 * @brief AI証明セッション管理クラス。
 */
const { AiProofSession } = await import(pathToFileURL(path.join(ROOT_DIR, "src/ts/ai/ai_session.ts")).href);
/**
 * @brief 定理・公理JSONの基準ディレクトリ。
 */
const DRAWINGS_DIR = path.join(ROOT_DIR, "public/drawings");

/**
 * @brief 常駐ワーカーが使用するヘッドレス作図環境ハンドル。
 */
const handle = await createHeadlessEnv(runtime, DRAWINGS_DIR);
/**
 * @brief 常駐作図環境インスタンス。
 */
const { env } = handle;
/**
 * @brief ロード済みplane/i18nモジュール参照。
 */
const { plane, i18n } = runtime;

/**
 * @brief ツール選択直後に理由選択メニュー入力を伴うツール名集合。
 */
const MENU_REQUIRED_TOOLS = new Set(["PseudoEquationBuilder"]);
/**
 * @brief 理由選択enum操作と対にして再生するため保留中のtool操作。
 */
let pendingMenuToolOp = undefined;

/**
 * @brief JSON形式の単一操作を常駐作図環境で再生実行する。
 * @param {object} opData 操作JSONオブジェクト。
 * @return {Promise<{ ok: boolean, error?: string }>} 実行成否。
 */
async function executeSingleOp(opData) {
    try {
        const ops = [];
        switch (opData.op) {
            case "click":
                pendingMenuToolOp = undefined;
                ops.push(new plane.ClickShape(env, new i18n.Vec2(opData.x, opData.y), opData.shapeId));
                break;
            case "tool":
                if (MENU_REQUIRED_TOOLS.has(opData.name)) {
                    pendingMenuToolOp = opData;
                    return { ok: true };
                }
                pendingMenuToolOp = undefined;
                ops.push(new plane.ToolSelection(env, opData.name));
                break;
            case "finish":
                pendingMenuToolOp = undefined;
                ops.push(new plane.ToolFinish(env, opData.name));
                break;
            case "enum":
                if (pendingMenuToolOp !== undefined) {
                    ops.push(new plane.ToolSelection(env, pendingMenuToolOp.name));
                    pendingMenuToolOp = undefined;
                }
                ops.push(new plane.EnumSelection(env, opData.value));
                break;
            case "property":
                pendingMenuToolOp = undefined;
                ops.push(new plane.PropertySetting(env, opData.id, opData.name, opData.value));
                break;
            case "theorem":
                pendingMenuToolOp = undefined;
                ops.push(new plane.TheoremApply(env, {
                    theoremFile: opData.theoremFile,
                    pointMap: opData.pointMap ?? {},
                    lineMap: opData.lineMap ?? {},
                    circleMap: opData.circleMap ?? {},
                    anglePairs: opData.anglePairs ?? [],
                    lengthSymbolPairs: opData.lengthSymbolPairs ?? [],
                }));
                break;
            default:
                return { ok: false, error: `Unknown op: ${opData.op}` };
        }
        env.playback.isPlaying = true;
        env.setPlayMode(i18n.PlayMode.fastForward);
        const pb = new plane.PlayBack(env, env.view, ops);
        env.playback.playBackOperations = pb;
        while (!pb.done()) {
            await pb.stepSilent();
        }
        env.playback.isPlaying = false;
        env.setPlayMode(i18n.PlayMode.stop);
        env.playback.playBackOperations = undefined;
        return { ok: true };
    }
    catch (err) {
        env.playback.isPlaying = false;
        env.setPlayMode(i18n.PlayMode.stop);
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
}

/**
 * @brief RPC経由で操作される常駐AI証明セッション。
 */
const aiSession = new AiProofSession(env, executeSingleOp);

/**
 * @brief JSON-Lines RPCで公開するメソッドテーブル。
 */
const rpcMethods = {
    ping: () => ({ ok: true, canvasBackend: nativeCanvasKind }),
    initAiProofSession: (drawingJson) => {
        pendingMenuToolOp = undefined;
        return aiSession.initProofSession(drawingJson);
    },
    captureAiWorkspace: (options) => aiSession.captureWorkspace(options),
    executeAiClick: (u, v) => aiSession.executeAiClick(u, v),
    submitTheoremCandidates: (candidates, options) => aiSession.submitTheoremCandidates(candidates, options),
    replayAiSessionActions: (actions) => {
        pendingMenuToolOp = undefined;
        return aiSession.replaySessionActions(actions);
    },
    pruneCurrentProof: () => aiSession.pruneCurrentProof(),
    computeAiTargetMapForOp: (opJson, options) => aiSession.computeTargetForOperation(opJson, options),
    computeWorkspaceBboxForShapeIds: (shapeIds) => aiSession.computeWorkspaceBboxForShapeIds(shapeIds),
    captureTheoremTemplate: (theoremJson, size) => aiSession.captureTheoremTemplate(theoremJson, size),
    evaluateTheoremGoals: (goalSet) => plane.evaluateTheoremGoals(env, goalSet),
    executeOperation: (opJson) => executeSingleOp(opJson),
    getStateSummary: () => ({
        shapeCount: env.view.shapes.length,
        relationCount: env.view.relationLogs.length,
        statementCount: env.view.shapes.filter((s) => s instanceof plane.Statement).length,
    }),
    reset: () => {
        pendingMenuToolOp = undefined;
        aiSession.reset();
        env.view.clearCanvas();
        return { ok: true };
    },
};

/**
 * @brief RPC応答オブジェクトから循環参照や内部環境参照を除き、JSON直列化可能な値へ正規化する。
 * @param {unknown} value 変換対象の値。
 * @param {Set<object>} active 循環参照検出用の訪問中オブジェクト集合。
 * @return {unknown} JSON直列化可能な値。
 */
function sanitizeRpcResult(value, active = new Set()) {
    if (value === null || value === undefined || typeof value !== "object") {
        return value;
    }
    if (ArrayBuffer.isView(value)) {
        return Array.from(value);
    }
    const ctorName = value.constructor?.name ?? "";
    if (ctorName === "Env" || ctorName === "View" || ctorName === "Relations" || ctorName === "HTMLCanvasElement") {
        return undefined;
    }
    if ("env" in value && typeof value.id === "string") {
        return { id: value.id, type: ctorName || "Entity" };
    }
    if (active.has(value)) {
        return undefined;
    }
    active.add(value);
    try {
        if (Array.isArray(value)) {
            return value.map((item) => sanitizeRpcResult(item, active));
        }
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            if (k === "env" || k === "view" || k === "relations" || k === "goalEnv") {
                continue;
            }
            const clean = sanitizeRpcResult(v, active);
            if (clean !== undefined) {
                out[k] = clean;
            }
        }
        return out;
    }
    finally {
        active.delete(value);
    }
}

// JSON-Lines RPC サーバーループ（stdout はプロトコル専用、内部ログは抑制済み）
/**
 * @brief プロトコル応答専用の標準出力書き込み関数。
 */
const origWrite = process.stdout.write.bind(process.stdout);
console.log = () => {};

/**
 * @brief 標準入力から1行ずつRPCリクエストを読み取るインターフェース。
 */
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) {
        return;
    }
    let req;
    try {
        req = JSON.parse(trimmed);
    }
    catch (err) {
        origWrite(JSON.stringify({ id: null, ok: false, error: `Invalid JSON: ${err}` }) + "\n");
        return;
    }
    const { id, method, params = [] } = req;
    if (method === "shutdown") {
        origWrite(JSON.stringify({ id, ok: true, result: "bye" }) + "\n");
        handle.dispose();
        process.exit(0);
    }
    const fn = rpcMethods[method];
    if (!fn) {
        origWrite(JSON.stringify({ id, ok: false, error: `Unknown method: ${method}` }) + "\n");
        return;
    }
    try {
        const result = await fn(...(Array.isArray(params) ? params : [params]));
        origWrite(JSON.stringify({ id, ok: true, result: sanitizeRpcResult(result) }) + "\n");
    }
    catch (err) {
        origWrite(
            JSON.stringify({
                id,
                ok: false,
                error: err instanceof Error ? err.message : String(err),
            }) + "\n"
        );
    }
});
