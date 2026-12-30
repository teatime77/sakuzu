#!/usr/bin/env node
/**
 * @file tools/compile_exercise_dsl.mjs
 * @brief 高水準幾何演習DSL（JSON）をsakuzuの正規操作JSONへ変換し、自動再生・目標達成検証まで行うコンパイラ。
 *
 * Usage:
 *   node tools/compile_exercise_dsl.mjs tmp/exercises_dsl/batch01.json --output-dir public/exercises
 *   node tools/compile_exercise_dsl.mjs tmp/exercises_dsl --output-dir public/exercises --dry-run --jobs 6
 */
import { fork } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

function collectInputFiles(inputPath) {
    const abs = path.resolve(inputPath);
    if (!fs.existsSync(abs)) {
        throw new Error(`Input path not found: ${abs}`);
    }
    const stat = fs.statSync(abs);
    if (stat.isFile()) {
        return [abs];
    }
    const files = [];
    const walk = (dir) => {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, ent.name);
            if (ent.isDirectory()) {
                walk(p);
            }
            else if (ent.isFile() && ent.name.endsWith(".json")) {
                files.push(p);
            }
        }
    };
    walk(abs);
    return files.sort();
}

function sanitizeFileName(name) {
    return String(name || "exercise")
        .replace(/[/\\:*?"<>|]/g, "_")
        .trim();
}

function parseCliArgs(args) {
    let inputPath = null;
    let outputDir = path.join(ROOT, "public/exercises");
    let dryRun = false;
    let verbose = false;
    let worker = false;
    let jobs = null;
    let help = args.length === 0 || args.includes("--help") || args.includes("-h");

    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === "--output-dir" && args[i + 1]) {
            outputDir = path.resolve(args[++i]);
        }
        else if ((a === "--jobs" || a === "-j") && args[i + 1]) {
            const parsed = Number.parseInt(args[++i], 10);
            if (!Number.isFinite(parsed) || parsed < 1) {
                throw new Error(`Invalid --jobs value: ${args[i]}`);
            }
            jobs = parsed;
        }
        else if (a === "--dry-run") {
            dryRun = true;
        }
        else if (a === "--verbose") {
            verbose = true;
        }
        else if (a === "--worker") {
            worker = true;
        }
        else if (!a.startsWith("-") && inputPath === null) {
            inputPath = a;
        }
    }
    return { inputPath, outputDir, dryRun, verbose, worker, jobs, help };
}

function collectExerciseTasks(inputPath) {
    const inputFiles = collectInputFiles(inputPath);
    const tasks = [];
    for (const file of inputFiles) {
        const raw = JSON.parse(fs.readFileSync(file, "utf8"));
        const exercises = Array.isArray(raw) ? raw : [raw];
        for (const ex of exercises) {
            const idx = tasks.length;
            const exId = sanitizeFileName(ex.id || ex.title || `ex_${idx + 1}`);
            const category = sanitizeFileName(ex.category || "08_演習問題");
            tasks.push({ index: idx, ex, exId, category });
        }
    }
    return tasks;
}

async function runParallelCoordinator(tasks, cli, jobCount) {
    const workerCount = Math.min(jobCount, tasks.length);
    const workerArgs = ["--worker"];
    if (cli.verbose) {
        workerArgs.push("--verbose");
    }

    let nextTaskIdx = 0;
    let completed = 0;
    let passed = 0;
    let failed = 0;
    const results = new Array(tasks.length);

    await new Promise((resolve) => {
        let aliveWorkers = workerCount;
        const workers = [];
        const assignedTask = new Map();

        const finishIfDone = () => {
            if (completed === tasks.length) {
                for (const w of workers) {
                    if (w.connected) {
                        w.send({ type: "exit" });
                    }
                }
            }
            if (aliveWorkers === 0) {
                resolve();
            }
        };

        const dispatchNext = (child) => {
            if (nextTaskIdx < tasks.length) {
                const t = tasks[nextTaskIdx++];
                assignedTask.set(child, t);
                child.send({
                    type: "task",
                    index: t.index,
                    ex: t.ex,
                    exId: t.exId,
                    category: t.category,
                    outputDir: cli.outputDir,
                    dryRun: cli.dryRun,
                });
            }
            else if (child.connected) {
                assignedTask.delete(child);
                child.send({ type: "exit" });
            }
        };

        for (let i = 0; i < workerCount; i++) {
            const child = fork(__filename, workerArgs, { stdio: "inherit" });
            workers.push(child);

            child.on("message", (msg) => {
                if (!msg || typeof msg !== "object") {
                    return;
                }
                if (msg.type === "ready") {
                    dispatchNext(child);
                }
                else if (msg.type === "result") {
                    assignedTask.delete(child);
                    completed++;
                    if (msg.ok) {
                        passed++;
                    }
                    else {
                        failed++;
                    }
                    results[msg.index] = msg.message;
                    console.log(msg.message);
                    if (completed < tasks.length) {
                        dispatchNext(child);
                    }
                    finishIfDone();
                }
            });

            child.on("exit", (code) => {
                aliveWorkers--;
                const inflight = assignedTask.get(child);
                if (inflight) {
                    assignedTask.delete(child);
                    completed++;
                    failed++;
                    const errMsg = `[FAIL] ${inflight.exId} (${inflight.ex.title || ""}): worker exited unexpectedly (code=${code})`;
                    results[inflight.index] = errMsg;
                    console.log(errMsg);
                }
                finishIfDone();
            });
        }
    });

    console.log(
        `\nSummary: ${passed}/${tasks.length} passed, ${failed} failed`
        + ` (jobs=${workerCount}`
        + (cli.dryRun ? ", dry-run)" : `, output: ${cli.outputDir})`)
    );
    process.exit(failed > 0 ? 1 : 0);
}

const CLI = parseCliArgs(process.argv.slice(2));
if (!CLI.worker) {
    if (CLI.help) {
        console.log("Usage: node tools/compile_exercise_dsl.mjs <input.json|dir> [--output-dir public/exercises] [--jobs N] [--dry-run] [--verbose]");
        process.exit(0);
    }
    if (!CLI.inputPath) {
        console.error("Error: missing input JSON file or directory.");
        process.exit(1);
    }
    const earlyTasks = collectExerciseTasks(CLI.inputPath);
    const defaultJobs = Math.min(6, Math.max(1, os.cpus().length - 1));
    const effectiveJobs = CLI.jobs !== null ? CLI.jobs : defaultJobs;
    if (earlyTasks.length > 1 && effectiveJobs > 1) {
        await runParallelCoordinator(earlyTasks, CLI, effectiveJobs);
    }
}

const ts = createRequire(path.join(ROOT, "package.json"))("typescript");
const aliases = {
    "@plane": path.join(ROOT, "plane/ts/index.ts"),
    "@i18n": path.join(ROOT, "i18n/ts/index.ts"),
    "@layout": path.join(ROOT, "layout/ts/index.ts"),
};

// ---------------------------------------------------------------------------
// Headless DOM stubs (identical to Phase 4 headless verifier)
// ---------------------------------------------------------------------------
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.getComputedStyle = () => ({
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
globalThis.alert = (m) => {
    throw new Error(`sakuzu alert: ${m}`);
};
globalThis.location = {
    href: "http://127.0.0.1:5173/plane/",
    search: "",
    origin: "http://127.0.0.1:5173",
    pathname: "/plane/",
};
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const origSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, _ms, ...rest) => origSetTimeout(fn, 0, ...rest);
globalThis.requestAnimationFrame = (cb) => {
    const id = origSetTimeout(() => cb(Date.now()), 0);
    id.unref();
    return id;
};
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
globalThis.speechSynthesis = { cancel: () => {}, speak: () => {}, getVoices: () => [] };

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
        show() {},
        showModal() {},
        close() {},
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
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 480 }),
        width: 960,
        height: 480,
        clientWidth: 960,
        clientHeight: 480,
        offsetWidth: 960,
        offsetHeight: 480,
    };
    return el;
}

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

globalThis.fetch = async (urlStr) => {
    const clean = String(urlStr).replace(/^https?:\/\/[^/]+/, "").replace(/^\/+/, "");
    const abs = path.join(ROOT, clean);
    if (!fs.existsSync(abs)) {
        return { ok: false, status: 404, text: async () => "" };
    }
    const text = fs.readFileSync(abs, "utf8");
    return { ok: true, status: 200, text: async () => text, json: async () => JSON.parse(text) };
};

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

// Silence verbose internal sakuzu console noise during compilation
const origLog = console.log;
let verboseMode = false;
console.log = (...args) => {
    if (verboseMode) {
        origLog(...args);
    }
};

const { Vec2, PlayMode } = await import("@i18n");
const { Layout } = await import("@layout");
Layout.root = { updateRootLayout: () => {} };

const {
    AbstractLine,
    Angle,
    CircleArc,
    ClickShape,
    EnumSelection,
    Env,
    LengthSymbol,
    MathEntity,
    Plane,
    PlayBack,
    Point,
    Polygon,
    PropertySetting,
    PseudoEquation,
    TheoremApply,
    ToolSelection,
    applyAxiomConclusions,
    applyTheorem,
    evaluateTheoremGoals,
    extractTheoremGoals,
    getPointsFromLine,
    initRelations,
    initializePlaneServices,
    loadOperationsJSON,
    matchTheoremShapes,
    pairKey,
    snapshotTheoremHypotheses,
    verifyTheoremHypotheses,
} = await import("@plane");
const { View } = await import(pathToFileURL(path.join(ROOT, "plane/ts/view.ts")).href);
const { makeSelectionDlg } = await import(pathToFileURL(path.join(ROOT, "plane/ts/selection_dialog.ts")).href);
const {
    findAngle,
    getCommonLineOfPoints,
    getCommonPoint,
    isEqualAngle,
    isEqualArea,
    isEqualLength,
    isParallel,
} = await import(pathToFileURL(path.join(ROOT, "plane/ts/relations.ts")).href);
const {
    deduceAngleEqualityFromPseudoEquations,
    deduceAreaEqualityFromPseudoEquations,
    deduceLengthEqualityFromPseudoEquations,
} = await import(pathToFileURL(path.join(ROOT, "plane/ts/deduction/pseudo_equation_deduction.ts")).href);
const {
    AngleEqualityReason,
    AreaEqualityReason,
    LengthEqualityReason,
    LineKind,
    PseudoEquationKind,
} = await import(pathToFileURL(path.join(ROOT, "plane/ts/enums.ts")).href);

initializePlaneServices();

const DRAWINGS_ROOT = path.join(ROOT, "public/drawings");

const LEGACY_THEOREM_PATH_REWRITE = {
    "02_三角形・四角形/平行線と面積.json": "00_公理/平行線と面積.json",
};

const AXIOM_CONGRUENCE_SSS = "00_公理/三角形の合同_SSS.json";
const AXIOM_CONGRUENCE_SAS = "00_公理/三角形の合同_SAS.json";
const AXIOM_CONGRUENCE_ASA = "00_公理/三角形の合同_ASA.json";
const AXIOM_SIMILARITY_AA = "00_公理/三角形の相似_AA.json";
const AXIOM_COMMON_CIRCLE = "00_公理/同円の半径は等しい.json";
const AXIOM_PARALLEL_AREA = "00_公理/平行線と面積.json";
const AXIOM_PARALLELOGRAM_HALF = "00_公理/平行四辺形の半分.json";

const TRI_AXIOM_POINT_IDS_A = ["2", "3", "5"];
const TRI_AXIOM_POINT_IDS_B = ["8", "9", "11"];
const TRI_AXIOM_LINE_IDS_A = ["4", "6", "7"];
const TRI_AXIOM_LINE_IDS_B = ["10", "12", "13"];

// ---------------------------------------------------------------------------
// Enum maps matching docs/exercise_generation_prompt.md
// ---------------------------------------------------------------------------
const LENGTH_REASON_MAP = {
    radii_equal: LengthEqualityReason.radii_equal,
    common_circle: LengthEqualityReason.common_circle,
    congruent_triangles: LengthEqualityReason.congruent_triangles,
    equivalence_class: LengthEqualityReason.equivalence_class,
    pseudo_equation: LengthEqualityReason.pseudo_equation,
};

const ANGLE_REASON_MAP = {
    congruent_triangles: AngleEqualityReason.congruent_triangles,
    similar_triangles: AngleEqualityReason.similar_triangles,
    pseudo_equation: AngleEqualityReason.pseudo_equation,
    equivalence_class: AngleEqualityReason.equivalence_class,
};

const AREA_REASON_MAP = {
    congruent_triangles: AreaEqualityReason.congruent_triangles,
    same_base_parallel: AreaEqualityReason.same_base_parallel,
    pseudo_equation: AreaEqualityReason.pseudo_equation,
    equivalence_class: AreaEqualityReason.equivalence_class,
};

const PSEUDO_EQ_MAP = {
    angle_sum_pi: PseudoEquationKind.angle_sum_pi,
    angle_sum_right: PseudoEquationKind.angle_sum_right,
    angle_sum_2pi: PseudoEquationKind.angle_sum_2pi,
    angle_sum_equal: PseudoEquationKind.angle_sum_equal,
    length_sum_equal: PseudoEquationKind.length_sum_equal,
    area_sum_equal: PseudoEquationKind.area_sum_equal,
    area_half_equal: PseudoEquationKind.area_half_equal,
    length_ratio: PseudoEquationKind.length_ratio,
};

function round4(n) {
    return Number(Number(n).toFixed(4));
}

/**
 * Create an isolated headless sakuzu Env + View with theorem replay wired up.
 */
async function createHeadlessEnv() {
    const env = new Env();
    const plane = new Plane(env);
    env.modalHost = document.createElement("div");
    env.pointer = document.createElement("img");
    const canvas = document.createElement("canvas");
    plane.canvas_block.div.append(canvas);
    const view = new View(env, canvas);
    view.setMinMax(new Vec2(-6, -3), new Vec2(6, 3));
    initRelations(env);
    await makeSelectionDlg(env);

    env.applyTheoremOperation = async (operation) => {
        const destEnv = operation.env;
        const thHandle = await loadTheoremOffscreenEnv(operation.theoremFile);
        try {
            const pointMap = new Map(Object.entries(operation.pointMap ?? {}));
            const lineMap = new Map(Object.entries(operation.lineMap ?? {}));
            const circleEntries = Object.entries(operation.circleMap ?? {});
            const circleMap = circleEntries.length > 0 ? new Map(circleEntries) : undefined;
            const anglePairs = (operation.anglePairs ?? []).map(([aId, bId]) => [
                thHandle.env.idMap.get(aId),
                destEnv.idMap.get(bId),
            ]);
            const lengthSymbolPairs = (operation.lengthSymbolPairs ?? []).map(([aId, bId]) => [
                thHandle.env.idMap.get(aId),
                destEnv.idMap.get(bId),
            ]);
            applyTheorem({
                theoremFile: operation.theoremFile,
                envA: thHandle.env,
                envB: destEnv,
                solution: { pointMap, lineMap, circleMap },
                anglePairs,
                lengthSymbolPairs,
                theoremConclusionShapeIds: thHandle.conclusionIds,
            });
        }
        finally {
            thHandle.dispose();
        }
    };

    return {
        env,
        view,
        dispose() {
            env.dispose();
        },
    };
}

/**
 * Load a canonical theorem JSON from public/drawings into an offscreen Env.
 */
const theoremJsonCache = new Map();
async function loadTheoremOffscreenEnv(rawRelPath) {
    const theoremRelPath = LEGACY_THEOREM_PATH_REWRITE[rawRelPath] ?? rawRelPath;
    let data = theoremJsonCache.get(theoremRelPath);
    if (!data) {
        const fullPath = path.join(DRAWINGS_ROOT, theoremRelPath);
        if (!fs.existsSync(fullPath)) {
            throw new Error(`Theorem file not found: public/drawings/${theoremRelPath}`);
        }
        data = JSON.parse(fs.readFileSync(fullPath, "utf8"));
        theoremJsonCache.set(theoremRelPath, data);
    }
    const handle = await createHeadlessEnv();
    const startIndex = typeof data.theoremStartIndex === "number" ? data.theoremStartIndex : 0;
    const conclusionIds = Array.isArray(data.theoremConclusionShapeIds)
        ? data.theoremConclusionShapeIds.filter((x) => typeof x === "string")
        : [];

    const ops = await loadOperationsJSON(handle.env, data);
    handle.env.playback.View__isPlayBack = true;
    handle.env.setPlayMode(PlayMode.fastForward);
    const pb = new PlayBack(handle.env, handle.view, ops);
    handle.env.playback.playBackOperations = pb;

    let hypothesisSnapshot = snapshotTheoremHypotheses(handle.env);
    let idx = 0;
    while (!pb.done()) {
        if (idx === startIndex) {
            hypothesisSnapshot = snapshotTheoremHypotheses(handle.env);
        }
        await pb.stepSilent();
        idx++;
    }
    if (idx <= startIndex) {
        hypothesisSnapshot = snapshotTheoremHypotheses(handle.env);
    }
    if (Array.isArray(data.axiomConclusions)) {
        applyAxiomConclusions(handle.env, data.axiomConclusions);
    }
    handle.env.playback.View__isPlayBack = false;
    handle.env.setPlayMode(PlayMode.stop);
    handle.env.playback.playBackOperations = undefined;

    // Filter visibility to hypothesis + conclusions (exact same logic as app/ai_session.ts)
    if (conclusionIds.length > 0 && startIndex > 0) {
        const conclusionSet = new Set(conclusionIds);
        const visibleEntities = new Set();
        for (const shape of handle.view.shapes) {
            const createdAt = pb.shapeToIndex.get(shape);
            if (createdAt !== undefined && createdAt <= startIndex) {
                visibleEntities.add(shape);
                const subShapes = [];
                shape.getAllShapes(subShapes);
                for (const sub of subShapes) {
                    visibleEntities.add(sub);
                }
            }
        }
        for (const id of conclusionSet) {
            const w = handle.env.idMap.get(id);
            if (w instanceof MathEntity) {
                visibleEntities.add(w);
            }
        }
        if (visibleEntities.size > 0) {
            for (const ent of handle.view.allShapes()) {
                ent.visible = visibleEntities.has(ent);
            }
        }
    }

    return {
        env: handle.env,
        view: handle.view,
        hypothesisSnapshot,
        conclusionIds,
        dispose: handle.dispose,
    };
}

/**
 * Convert a single raw operation JSON object into an Operation instance without clearing canvas.
 */
function instantiateOp(env, opData) {
    switch (opData.op) {
        case "click": {
            return new ClickShape(env, new Vec2(opData.x, opData.y), opData.shapeId);
        }
        case "tool": {
            return new ToolSelection(env, opData.name);
        }
        case "enum": {
            return new EnumSelection(env, opData.value);
        }
        case "property": {
            return new PropertySetting(env, opData.id, opData.name, opData.value);
        }
        case "theorem": {
            return new TheoremApply(env, {
                theoremFile: LEGACY_THEOREM_PATH_REWRITE[opData.theoremFile] ?? opData.theoremFile,
                pointMap: opData.pointMap ?? {},
                lineMap: opData.lineMap ?? {},
                circleMap: opData.circleMap ?? {},
                anglePairs: opData.anglePairs ?? [],
                lengthSymbolPairs: opData.lengthSymbolPairs ?? [],
            });
        }
        default: {
            throw new Error(`Unknown operation op: ${opData.op}`);
        }
    }
}

/**
 * Execute a list of raw sakuzu operation JSON objects on an Env and append them to recordedOps.
 */
async function runOps(env, view, recordedOps, batchJson) {
    const ops = batchJson.map((opData) => instantiateOp(env, opData));
    env.playback.View__isPlayBack = true;
    env.setPlayMode(PlayMode.fastForward);
    const pb = new PlayBack(env, view, ops);
    env.playback.playBackOperations = pb;
    while (!pb.done()) {
        await pb.stepSilent();
    }
    env.playback.View__isPlayBack = false;
    env.setPlayMode(PlayMode.stop);
    env.playback.playBackOperations = undefined;
    for (const opJson of batchJson) {
        recordedOps.push(opJson);
    }
}

/**
 * Find the visible AbstractLine containing both point p1 and point p2.
 */
function findLineThroughPoints(env, p1, p2) {
    const candidates = [];
    for (const sh of env.view.allRealShapes()) {
        if (!sh.visible || !(sh instanceof AbstractLine)) {
            continue;
        }
        if (sh.includesPoint(p1) && sh.includesPoint(p2)) {
            candidates.push(sh);
        }
    }
    if (candidates.length === 0) {
        // Fallback: geometric collinearity check
        for (const sh of env.view.allRealShapes()) {
            if (!sh.visible || !(sh instanceof AbstractLine)) {
                continue;
            }
            const d1 = sh.distanceFromPoint ? sh.distanceFromPoint(p1.position) : Infinity;
            const d2 = sh.distanceFromPoint ? sh.distanceFromPoint(p2.position) : Infinity;
            if (d1 < 1e-3 && d2 < 1e-3) {
                candidates.push(sh);
            }
        }
    }
    return candidates[0];
}

/**
 * Get a representative click coordinate on a Shape for ClickShape operation JSON.
 */
function clickPosForShape(shape) {
    if (shape instanceof Point) {
        return shape.position;
    }
    if (shape instanceof LengthSymbol) {
        return shape.pointA.position.add(shape.pointB.position).mul(0.5);
    }
    if (shape instanceof Angle) {
        const [start, end] = shape.startEndAngle();
        const twoPi = 2 * Math.PI;
        const span = (((end - start) % twoPi) + twoPi) % twoPi;
        const mid = start + span * 0.5;
        return shape.intersection.position.add(new Vec2(Math.cos(mid) * 0.35, Math.sin(mid) * 0.35));
    }
    if (shape instanceof Polygon && shape.points.length > 0) {
        let sx = 0;
        let sy = 0;
        for (const p of shape.points) {
            sx += p.position.x;
            sy += p.position.y;
        }
        return new Vec2(sx / shape.points.length, sy / shape.points.length);
    }
    if (shape instanceof AbstractLine) {
        if (shape.pointB) {
            return shape.pointA.position.add(shape.pointB.position).mul(0.5);
        }
        return shape.pointA.position.add(shape.e.mul(0.5));
    }
    if (shape instanceof CircleArc) {
        return shape.center.position.add(new Vec2(shape.radius(), 0));
    }
    return new Vec2(0, 0);
}

/**
 * Check whether a set of anglePairs is geometrically orientation-consistent under lineMap:
 * - Each mapped line L in A -> L' in B must have a single consistent direction sign (+1 or -1).
 * - If two lines L1, L2 in A are parallel, their mapped lines L1', L2' in B must preserve relative direction sign.
 */
function areAnglePairsOrientationConsistent(envA, envB, pointMap, lineMap, anglePairs) {
    if (anglePairs.length === 0) {
        return true;
    }
    const lineSign = new Map();
    const recordLineSign = (lineA, rayA, lineB, rayB, vertexA, vertexB) => {
        const signA = rayA.dot(lineA.e) >= 0 ? 1 : -1;
        const signB = rayB.dot(lineB.e) >= 0 ? 1 : -1;
        const rel = signA * signB;
        const prev = lineSign.get(lineA.id);
        if (prev !== undefined && prev !== rel) {
            return false;
        }
        lineSign.set(lineA.id, rel);

        // Also enforce point-side consistency along the mapped ray (distinguishes interior vs exterior angles!).
        for (const pA of getPointsFromLine(envA, lineA)) {
            if (pA.id === vertexA.id) {
                continue;
            }
            const pBId = pointMap.get(pA.id);
            if (!pBId) {
                continue;
            }
            const pB = envB.idMap.get(pBId);
            if (!(pB instanceof Point) || pB.id === vertexB.id) {
                continue;
            }
            const sideA = pA.position.sub(vertexA.position).dot(rayA);
            const sideB = pB.position.sub(vertexB.position).dot(rayB);
            if (Math.abs(sideA) > 1e-4 && Math.abs(sideB) > 1e-4 && (sideA > 0) !== (sideB > 0)) {
                return false;
            }
        }
        return true;
    };

    for (const [angA, angB] of anglePairs) {
        const mA = lineMap.get(angA.lineA.id);
        const mB = lineMap.get(angA.lineB.id);
        if (mA === angB.lineA.id && mB === angB.lineB.id) {
            if (!recordLineSign(angA.lineA, angA.eA, angB.lineA, angB.eA, angA.intersection, angB.intersection)) {
                return false;
            }
            if (!recordLineSign(angA.lineB, angA.eB, angB.lineB, angB.eB, angA.intersection, angB.intersection)) {
                return false;
            }
        }
        else if (mA === angB.lineB.id && mB === angB.lineA.id) {
            if (!recordLineSign(angA.lineA, angA.eA, angB.lineB, angB.eB, angA.intersection, angB.intersection)) {
                return false;
            }
            if (!recordLineSign(angA.lineB, angA.eB, angB.lineA, angB.eA, angA.intersection, angB.intersection)) {
                return false;
            }
        }
        else {
            return false;
        }
    }

    // Parallel line direction consistency: if L1 // L2 in A and both have recorded signs,
    // then sign(L1.e · L2.e) * sign(L1) * sign(L2) must equal sign(L1'.e · L2'.e).
    const signedIds = Array.from(lineSign.keys());
    for (let i = 0; i < signedIds.length; i++) {
        const l1A = envA.idMap.get(signedIds[i]);
        const l1B = envB.idMap.get(lineMap.get(signedIds[i]));
        if (!(l1A instanceof AbstractLine) || !(l1B instanceof AbstractLine)) {
            continue;
        }
        for (let j = i + 1; j < signedIds.length; j++) {
            const l2A = envA.idMap.get(signedIds[j]);
            const l2B = envB.idMap.get(lineMap.get(signedIds[j]));
            if (!(l2A instanceof AbstractLine) || !(l2B instanceof AbstractLine)) {
                continue;
            }
            const dotA = l1A.e.dot(l2A.e);
            const dotB = l1B.e.dot(l2B.e);
            if (Math.abs(Math.abs(dotA) - 1) < 1e-3 && Math.abs(Math.abs(dotB) - 1) < 1e-3) {
                const parSignA = dotA >= 0 ? 1 : -1;
                const parSignB = dotB >= 0 ? 1 : -1;
                if (parSignA * lineSign.get(l1A.id) * lineSign.get(l2A.id) !== parSignB) {
                    return false;
                }
            }
        }
    }
    return true;
}

/**
 * Compute geometric angle similarity between two angles after a point/line map.
 * Returns true if angleA maps to angleB with matching intersection and lines.
 */
function angleMatchesUnderSolution(angleA, angleB, pointMap, lineMap) {
    if (pointMap.get(angleA.intersection.id) !== angleB.intersection.id) {
        return false;
    }
    const mA = lineMap.get(angleA.lineA.id);
    const mB = lineMap.get(angleA.lineB.id);
    if (!((mA === angleB.lineA.id && mB === angleB.lineB.id) || (mA === angleB.lineB.id && mB === angleB.lineA.id))) {
        return false;
    }
    return true;
}

/**
 * Resolve `apply_theorem` using matchTheoremShapes + verifyTheoremHypotheses + applyTheorem.
 */
async function resolveAndApplyTheorem(env, view, recordedOps, dslMap, step, compileState) {
    const theoremFile = LEGACY_THEOREM_PATH_REWRITE[step.theorem] ?? step.theorem;
    const anchorIds = Array.isArray(step.anchors) ? step.anchors : [];
    const anchorShapes = anchorIds.map((aid) => {
        const sh = dslMap.get(aid);
        if (!sh) {
            throw new Error(`apply_theorem: unknown anchor id "${aid}"`);
        }
        return sh;
    });

    const thHandle = await loadTheoremOffscreenEnv(theoremFile);
    try {
        const targetEnv = thHandle.env;
        const gaPointSet = new Set();
        const gaLineSet = new Set();
        const visiblePointsA = [];
        const visibleLinesA = [];
        const visibleAnglesA = [];
        const visibleLengthsA = [];

        for (const ent of targetEnv.view.allRealShapes()) {
            if (!ent.visible) {
                continue;
            }
            if (ent instanceof Point) {
                visiblePointsA.push(ent);
            }
            else if (ent instanceof AbstractLine) {
                visibleLinesA.push(ent);
                gaLineSet.add(ent);
            }
            else if (ent instanceof Angle) {
                visibleAnglesA.push(ent);
                gaPointSet.add(ent.intersection);
                gaLineSet.add(ent.lineA);
                gaLineSet.add(ent.lineB);
            }
            else if (ent instanceof LengthSymbol) {
                visibleLengthsA.push(ent);
                gaPointSet.add(ent.pointA);
                gaPointSet.add(ent.pointB);
            }
        }
        const lineDeg = new Map();
        for (const ln of visibleLinesA) {
            for (const pt of getPointsFromLine(targetEnv, ln)) {
                lineDeg.set(pt.id, (lineDeg.get(pt.id) ?? 0) + 1);
            }
        }
        for (const pt of visiblePointsA) {
            if ((lineDeg.get(pt.id) ?? 0) >= 2) {
                gaPointSet.add(pt);
            }
        }
        // 可視円弧の中心点が可視直線（半径・直径など）に乗っている場合は、半径と接線を区別するため構造点へ含める
        for (const ent of targetEnv.view.allRealShapes()) {
            if (ent.visible && ent instanceof CircleArc && (lineDeg.get(ent.center.id) ?? 0) >= 1) {
                gaPointSet.add(ent.center);
            }
        }

        const pointsB = [];
        const linesB = [];
        const anglesB = [];
        const lengthsB = [];
        for (const sh of view.allRealShapes()) {
            if (!sh.visible) {
                continue;
            }
            if (sh instanceof Point) {
                pointsB.push(sh);
            }
            else if (sh instanceof AbstractLine) {
                linesB.push(sh);
            }
            else if (sh instanceof Angle) {
                anglesB.push(sh);
            }
            else if (sh instanceof LengthSymbol) {
                lengthsB.push(sh);
            }
        }

        const buildGraph = (gEnv, pts, lns) => {
            const ptSet = new Set(pts.map((p) => p.id));
            return {
                points: pts.map((p) => ({ id: p.id, position: p.position })),
                lines: lns.map((l) => ({
                    id: l.id,
                    e: l.e,
                    pointIds: Array.from(getPointsFromLine(gEnv, l))
                        .filter((p) => ptSet.has(p.id))
                        .map((p) => p.id),
                })),
            };
        };

        const graphA = buildGraph(targetEnv, Array.from(gaPointSet), Array.from(gaLineSet));
        const graphB = buildGraph(env, pointsB, linesB);

        // Search all topological embeddings (up to 4096 to cover multi-component 2-triangle theorems on dense drawings)
        const matchRes = matchTheoremShapes({
            graphA,
            graphB,
            anglePairs: [],
            lengthSymbolPairs: [],
            pointPairs: [],
            linePairs: [],
            maxSolutions: 4096,
        });

        if (matchRes.solutions.length === 0) {
            throw new Error(`apply_theorem(${theoremFile}): no graph match found on current drawing`);
        }

        // Collect anchor shape sets to score candidate solutions
        const anchorAngleSet = new Set(anchorShapes.filter((s) => s instanceof Angle).map((s) => s.id));
        const anchorLenSet = new Set(anchorShapes.filter((s) => s instanceof LengthSymbol).map((s) => s.id));
        const anchorPtSet = new Set(anchorShapes.filter((s) => s instanceof Point).map((s) => s.id));
        const anchorLnSet = new Set(anchorShapes.filter((s) => s instanceof AbstractLine).map((s) => s.id));
        for (const s of anchorShapes) {
            if (s instanceof Angle) {
                anchorPtSet.add(s.intersection.id);
                anchorLnSet.add(s.lineA.id);
                anchorLnSet.add(s.lineB.id);
            }
            else if (s instanceof LengthSymbol) {
                anchorPtSet.add(s.pointA.id);
                anchorPtSet.add(s.pointB.id);
            }
        }

        // Pre-score & sort graph embeddings by anchor coverage so best embeddings are verified first.
        const hasAnchors = anchorPtSet.size > 0 || anchorLnSet.size > 0 || anchorAngleSet.size > 0 || anchorLenSet.size > 0;
        const maxPossibleAnglePts = anchorAngleSet.size * 10 + visibleAnglesA.length * 0.5;
        const preparedSolutions = matchRes.solutions.map((sol) => {
            const lengthPairs = [];
            for (const symA of visibleLengthsA) {
                const pA = sol.pointMap.get(symA.pointA.id);
                const pB = sol.pointMap.get(symA.pointB.id);
                if (!pA || !pB) {
                    continue;
                }
                const symB = lengthsB.find(
                    (b) => (b.pointA.id === pA && b.pointB.id === pB) || (b.pointA.id === pB && b.pointB.id === pA)
                );
                if (symB) {
                    lengthPairs.push([symA, symB]);
                }
            }

            const mappedPts = new Set(sol.pointMap.values());
            const mappedLns = new Set(sol.lineMap.values());
            let baseScore = 0;
            for (const pid of anchorPtSet) {
                if (mappedPts.has(pid)) {
                    baseScore += 1;
                }
            }
            for (const lid of anchorLnSet) {
                if (mappedLns.has(lid)) {
                    baseScore += 1;
                }
            }

            let lenAnchorScore = lengthPairs.length * 0.5;
            const pairedLenBIds = new Set(lengthPairs.map(([, b]) => b.id));
            for (const lid of anchorLenSet) {
                if (pairedLenBIds.has(lid)) {
                    lenAnchorScore += 10;
                }
            }

            const angleOptionsPerA = visibleAnglesA.map((angA) => {
                const cands = anglesB.filter((angB) => angleMatchesUnderSolution(angA, angB, sol.pointMap, sol.lineMap));
                cands.sort((x, y) => Number(anchorAngleSet.has(y.id)) - Number(anchorAngleSet.has(x.id)));
                return cands;
            });

            const reachableAnchorAngles = new Set();
            let matchableAnglesCount = 0;
            for (const cands of angleOptionsPerA) {
                if (cands.length > 0) {
                    matchableAnglesCount++;
                    for (const c of cands) {
                        if (anchorAngleSet.has(c.id)) {
                            reachableAnchorAngles.add(c.id);
                        }
                    }
                }
            }
            const upperBound = baseScore + lenAnchorScore + reachableAnchorAngles.size * 10 + matchableAnglesCount * 0.5;
            return { sol, lengthPairs, angleOptionsPerA, baseScore, lenAnchorScore, upperBound };
        });

        preparedSolutions.sort((a, b) => b.upperBound - a.upperBound);
        const idealFullScore = anchorPtSet.size + anchorLnSet.size
            + anchorAngleSet.size * 10 + anchorLenSet.size * 10
            + Math.min(visibleAnglesA.length, anglesB.length) * 0.5
            + Math.min(visibleLengthsA.length, lengthsB.length) * 0.5;

        // Build candidate angle & length pairings for each graph solution with upper-bound pruning.
        const scoredCandidates = [];
        const failedReasonSet = new Set();
        let bestVerifiedScore = -1;
        let topScoreMatches = 0;

        for (const prep of preparedSolutions) {
            if (hasAnchors && bestVerifiedScore >= 0 && prep.upperBound < bestVerifiedScore) {
                break;
            }
            if (hasAnchors && bestVerifiedScore >= idealFullScore - 1e-6 && topScoreMatches >= 4) {
                break;
            }

            const { sol, lengthPairs, angleOptionsPerA, baseScore, lenAnchorScore } = prep;
            const maxCombos = hasAnchors ? 32 : 64;
            const angleCombos = [];
            const dfs = (idx, usedB, cur, curAnchorHits) => {
                if (angleCombos.length >= maxCombos) {
                    return;
                }
                if (idx === visibleAnglesA.length) {
                    angleCombos.push(cur.slice());
                    return;
                }
                const remSlots = visibleAnglesA.length - idx;
                if (
                    hasAnchors
                    && bestVerifiedScore >= 0
                    && baseScore + lenAnchorScore + Math.min(anchorAngleSet.size, curAnchorHits + remSlots) * 10 + (cur.length + remSlots) * 0.5 < bestVerifiedScore
                ) {
                    return;
                }
                const opts = angleOptionsPerA[idx];
                for (const b of opts) {
                    if (usedB.has(b.id)) {
                        continue;
                    }
                    cur.push([visibleAnglesA[idx], b]);
                    if (areAnglePairsOrientationConsistent(targetEnv, env, sol.pointMap, sol.lineMap, cur)) {
                        usedB.add(b.id);
                        dfs(idx + 1, usedB, cur, curAnchorHits + (anchorAngleSet.has(b.id) ? 1 : 0));
                        usedB.delete(b.id);
                    }
                    cur.pop();
                }
                // Always allow skipping an auxiliary/unmatched theorem angle
                dfs(idx + 1, usedB, cur, curAnchorHits);
            };
            dfs(0, new Set(), [], 0);

            for (const anglePairs of angleCombos) {
                let score = baseScore + lenAnchorScore + anglePairs.length * 0.5;
                const pairedAngleBIds = new Set(anglePairs.map(([, b]) => b.id));
                for (const aid of anchorAngleSet) {
                    if (pairedAngleBIds.has(aid)) {
                        score += 10;
                    }
                }
                if (hasAnchors && bestVerifiedScore >= 0 && score < bestVerifiedScore) {
                    continue;
                }

                const ver = verifyTheoremHypotheses({
                    envA: targetEnv,
                    envB: env,
                    solution: sol,
                    anglePairs,
                    lengthSymbolPairs: lengthPairs,
                    theoremConclusionShapeIds: thHandle.conclusionIds,
                    hypothesisSnapshot: thHandle.hypothesisSnapshot,
                });
                if (!ver.satisfied) {
                    for (const r of ver.failedReasons) {
                        failedReasonSet.add(r);
                    }
                    continue;
                }

                scoredCandidates.push({ sol, anglePairs, lengthPairs, score });
                if (score > bestVerifiedScore) {
                    bestVerifiedScore = score;
                    topScoreMatches = 1;
                }
                else if (Math.abs(score - bestVerifiedScore) < 1e-6) {
                    topScoreMatches++;
                }
                if (hasAnchors && score >= idealFullScore - 1e-6 && topScoreMatches >= 4) {
                    break;
                }
            }
        }
        void maxPossibleAnglePts;

        if (scoredCandidates.length === 0) {
            const sampleReasons = Array.from(failedReasonSet).slice(0, 3).join("; ");
            throw new Error(
                `apply_theorem(${theoremFile}): graph matched (${matchRes.solutions.length} embeddings), `
                + `but none satisfied theorem hypotheses (${sampleReasons || "verifyTheoremHypotheses failed"})`
            );
        }

        scoredCandidates.sort((a, b) => b.score - a.score);

        // Try candidates in descending anchor-coverage score until one actually applies >= 1 constraint
        let chosen = null;
        for (const cand of scoredCandidates) {
            const relBefore = view.relationLogs.length;
            const applied = applyTheorem({
                theoremFile,
                envA: targetEnv,
                envB: env,
                solution: cand.sol,
                anglePairs: cand.anglePairs,
                lengthSymbolPairs: cand.lengthPairs,
                theoremConclusionShapeIds: thHandle.conclusionIds,
            });
            if (applied.appliedCount > 0 || view.relationLogs.length > relBefore) {
                chosen = cand;
                break;
            }
        }

        if (!chosen) {
            throw new Error(`apply_theorem(${theoremFile}): hypotheses satisfied, but appliedCount === 0 (conclusion shapes missing or already known)`);
        }

        if (verboseMode) {
            origLog(
                `[verbose] apply_theorem(${theoremFile}):`,
                {
                    pointMap: Object.fromEntries(chosen.sol.pointMap),
                    lineMap: Object.fromEntries(chosen.sol.lineMap),
                    anglePairs: chosen.anglePairs.map(([a, b]) => [a.id, b.id]),
                    lengthPairs: chosen.lengthPairs.map(([a, b]) => [a.id, b.id]),
                }
            );
        }

        const theoremOpJson = {
            op: "theorem",
            theoremFile,
            pointMap: Object.fromEntries(chosen.sol.pointMap),
            lineMap: Object.fromEntries(chosen.sol.lineMap),
            anglePairs: chosen.anglePairs.map(([a, b]) => [a.id, b.id]),
            lengthSymbolPairs: chosen.lengthPairs.map(([a, b]) => [a.id, b.id]),
        };
        const theoremOp = new TheoremApply(env, theoremOpJson);
        theoremOp.shapesLength = view.shapes.length;
        theoremOp.relationLogsLength = view.relationLogs.length;
        view.addOperation(theoremOp);
        recordedOps.push(theoremOpJson);
        if (compileState && theoremFile === "02_三角形・四角形/直角三角形の合同条件.json") {
            compileState.appliedTriangleAxioms.push({ kind: "congruent", axiomOp: theoremOpJson });
        }
    }
    finally {
        thHandle.dispose();
    }
}

/**
 * @brief 2つの三角形の既知関係から、適用すべき合同/相似公理と整列済み頂点順を決定しTheoremApply JSONを組み立てる。
 */
function buildTriangleAxiomOp(env, kind, rawPtsA, rawPtsB) {
    const sideEq = (idx) => {
        const keyA = pairKey(rawPtsA[idx], rawPtsA[(idx + 1) % 3]);
        const keyB = pairKey(rawPtsB[idx], rawPtsB[(idx + 1) % 3]);
        const sA = env.relations.pointsToLengthSymbol.get(keyA);
        const sB = env.relations.pointsToLengthSymbol.get(keyB);
        return Boolean(sA && sB && isEqualLength(env, sA, sB));
    };
    const angleEq = (vIdx) => {
        const prev = (vIdx + 2) % 3;
        const next = (vIdx + 1) % 3;
        const aA = findAngle(env, [rawPtsA[prev], rawPtsA[vIdx], rawPtsA[next]]);
        const aB = findAngle(env, [rawPtsB[prev], rawPtsB[vIdx], rawPtsB[next]]);
        return Boolean(aA && aB && isEqualAngle(env, aA, aB));
    };
    const rotate = (arr, shift) => [arr[shift % 3], arr[(shift + 1) % 3], arr[(shift + 2) % 3]];

    let theoremFile = null;
    let shift = 0;
    if (kind === "congruent") {
        if (sideEq(0) && sideEq(1) && sideEq(2)) {
            theoremFile = AXIOM_CONGRUENCE_SSS;
            shift = 0;
        }
        else {
            for (let s = 0; s < 3; s++) {
                if (sideEq(s) && sideEq((s + 1) % 3) && angleEq((s + 1) % 3)) {
                    theoremFile = AXIOM_CONGRUENCE_SAS;
                    shift = s;
                    break;
                }
            }
            if (!theoremFile) {
                for (let s = 0; s < 3; s++) {
                    if (sideEq(s) && angleEq(s) && angleEq((s + 1) % 3)) {
                        theoremFile = AXIOM_CONGRUENCE_ASA;
                        shift = s;
                        break;
                    }
                }
            }
        }
    }
    else if (kind === "similar") {
        for (let s = 0; s < 3; s++) {
            if (angleEq(s) && angleEq((s + 1) % 3)) {
                theoremFile = AXIOM_SIMILARITY_AA;
                shift = s;
                break;
            }
        }
    }

    if (!theoremFile) {
        return null;
    }

    const ptsA = rotate(rawPtsA, shift);
    const ptsB = rotate(rawPtsB, shift);
    const pointMap = {};
    const lineMap = {};
    for (let i = 0; i < 3; i++) {
        pointMap[TRI_AXIOM_POINT_IDS_A[i]] = ptsA[i].id;
        pointMap[TRI_AXIOM_POINT_IDS_B[i]] = ptsB[i].id;
        const lA = getCommonLineOfPoints(env, ptsA[i], ptsA[(i + 1) % 3]);
        const lB = getCommonLineOfPoints(env, ptsB[i], ptsB[(i + 1) % 3]);
        if (!lA || !lB) {
            return null;
        }
        lineMap[TRI_AXIOM_LINE_IDS_A[i]] = lA.id;
        lineMap[TRI_AXIOM_LINE_IDS_B[i]] = lB.id;
    }
    return {
        op: "theorem",
        theoremFile,
        pointMap,
        lineMap,
        anglePairs: [],
        lengthSymbolPairs: [],
    };
}

/**
 * @brief 同円の半径等長（common_circle）から 00_公理/同円の半径は等しい.json のTheoremApply JSONを組み立てる。
 */
function buildCommonCircleAxiomOp(env, symA, symB, circle) {
    const triple = getCommonPoint(symA, symB);
    if (!triple) {
        return null;
    }
    const [center, ptA, ptB] = triple;
    const lineA = symA.line ?? getCommonLineOfPoints(env, center, ptA);
    const lineB = symB.line ?? getCommonLineOfPoints(env, center, ptB);
    if (!lineA || !lineB) {
        return null;
    }
    return {
        op: "theorem",
        theoremFile: AXIOM_COMMON_CIRCLE,
        pointMap: { "2": center.id, "3": ptA.id, "5": ptB.id },
        lineMap: { "6": lineA.id, "7": lineB.id },
        circleMap: { "4": circle.id },
        anglePairs: [],
        lengthSymbolPairs: [["8", symA.id], ["9", symB.id]],
    };
}

/**
 * @brief 底辺共有＋平行線による三角形等積（same_base_parallel）から 00_公理/平行線と面積.json のTheoremApply JSONを組み立てる。
 */
function buildParallelAreaAxiomOp(env, polyA, polyB) {
    if (polyA.points.length !== 3 || polyB.points.length !== 3) {
        return null;
    }
    const common = polyA.points.filter((p) => polyB.points.includes(p));
    if (common.length !== 2) {
        return null;
    }
    const [baseA, baseB] = common;
    const topA = polyA.points.find((p) => p !== baseA && p !== baseB);
    const topB = polyB.points.find((p) => p !== baseA && p !== baseB);
    if (!topA || !topB) {
        return null;
    }
    const baseLine = getCommonLineOfPoints(env, baseA, baseB);
    const topLine = getCommonLineOfPoints(env, topA, topB);
    const lineAC = getCommonLineOfPoints(env, baseA, topA);
    const lineBC = getCommonLineOfPoints(env, baseB, topA);
    const lineAD = getCommonLineOfPoints(env, baseA, topB);
    const lineBD = getCommonLineOfPoints(env, baseB, topB);
    if (!baseLine || !topLine || !lineAC || !lineBC || !lineAD || !lineBD) {
        return null;
    }
    return {
        op: "theorem",
        theoremFile: AXIOM_PARALLEL_AREA,
        pointMap: { "2": baseA.id, "3": baseB.id, "5": topA.id, "7": topB.id },
        lineMap: {
            "4": baseLine.id,
            "6": topLine.id,
            "8": lineAC.id,
            "9": lineBC.id,
            "10": lineAD.id,
            "11": lineBD.id,
        },
        anglePairs: [],
        lengthSymbolPairs: [],
    };
}

/**
 * @brief 平行四辺形とその対角線分割三角形から 00_公理/平行四辺形の半分.json のTheoremApply JSONを組み立てる。
 */
function buildParallelogramHalfAxiomOp(env, triPoly, quadPoly) {
    if (!(triPoly instanceof Polygon) || !(quadPoly instanceof Polygon)) {
        return null;
    }
    if (triPoly.points.length !== 3 || quadPoly.points.length !== 4) {
        return null;
    }
    const triSet = new Set(triPoly.points);
    const q = quadPoly.points;
    for (let start = 0; start < 4; start++) {
        for (const dir of [1, -1]) {
            const pA = q[start];
            const pB = q[(start + dir + 4) % 4];
            const pC = q[(start + 2 * dir + 4) % 4];
            const pD = q[(start + 3 * dir + 4) % 4];
            if (!triSet.has(pA) || !triSet.has(pB) || !triSet.has(pC)) {
                continue;
            }
            const lAB = getCommonLineOfPoints(env, pA, pB);
            const lBC = getCommonLineOfPoints(env, pB, pC);
            const lCD = getCommonLineOfPoints(env, pC, pD);
            const lDA = getCommonLineOfPoints(env, pD, pA);
            const lAC = getCommonLineOfPoints(env, pA, pC);
            if (!lAB || !lBC || !lCD || !lDA || !lAC) {
                continue;
            }
            if (isParallel(env, lAB, lCD) && isParallel(env, lBC, lDA)) {
                return {
                    op: "theorem",
                    theoremFile: AXIOM_PARALLELOGRAM_HALF,
                    pointMap: { "2": pA.id, "3": pB.id, "5": pC.id, "7": pD.id },
                    lineMap: { "4": lAB.id, "6": lBC.id, "8": lCD.id, "9": lDA.id, "10": lAC.id },
                    anglePairs: [],
                    lengthSymbolPairs: [],
                };
            }
        }
    }
    return null;
}

/**
 * @brief 4つの長さ記号 [a, b, c, d] (a/b = c/d) と同値な既存の比例式カードを検索する。
 */
function findExistingRatioCard(env, view, syms) {
    if (syms.length !== 4) {
        return undefined;
    }
    const [a, b, c, d] = syms;
    const eqL = (x, y) => x === y || isEqualLength(env, x, y);
    const pairEq = (p1, p2) => (eqL(p1[0], p2[0]) && eqL(p1[1], p2[1])) || (eqL(p1[0], p2[1]) && eqL(p1[1], p2[0]));
    const cards = view.allRealShapes().filter(
        (s) => s instanceof PseudoEquation && s.visible && s.kind === PseudoEquationKind.length_ratio
    );
    for (const eq of cards) {
        if ((eq.ratioLeftNum?.length ?? 0) !== 1 || (eq.ratioLeftDen?.length ?? 0) !== 1
            || (eq.ratioRightNum?.length ?? 0) !== 1 || (eq.ratioRightDen?.length ?? 0) !== 1) {
            continue;
        }
        const c1 = [eq.ratioLeftNum[0], eq.ratioRightDen[0]];
        const c2 = [eq.ratioRightNum[0], eq.ratioLeftDen[0]];
        if ((pairEq([a, d], c1) && pairEq([b, c], c2)) || (pairEq([a, d], c2) && pairEq([b, c], c1))) {
            return eq;
        }
    }
    return undefined;
}

/**
 * @brief AlgebraBuilderで目標の等値ペア（a, b）を導出できる疑似数式カード組（1枚自己簡約または2枚組）を検索する。
 */
function findAlgebraCardPair(env, view, dslMap, step, targetKind, targetA, targetB) {
    const matchTarget = (pair) => {
        if (!pair) {
            return false;
        }
        const [x, y] = pair;
        if (targetKind === "length") {
            return (isEqualLength(env, x, targetA) && isEqualLength(env, y, targetB))
                || (isEqualLength(env, x, targetB) && isEqualLength(env, y, targetA));
        }
        if (targetKind === "angle") {
            return (isEqualAngle(env, x, targetA) && isEqualAngle(env, y, targetB))
                || (isEqualAngle(env, x, targetB) && isEqualAngle(env, y, targetA));
        }
        if (targetKind === "area") {
            return (isEqualArea(env, x, targetA) && isEqualArea(env, y, targetB))
                || (isEqualArea(env, x, targetB) && isEqualArea(env, y, targetA));
        }
        return false;
    };
    const deduce = (eq1, eq2) => {
        if (targetKind === "length") {
            return deduceLengthEqualityFromPseudoEquations(env, eq1, eq2);
        }
        if (targetKind === "angle") {
            return deduceAngleEqualityFromPseudoEquations(env, eq1, eq2);
        }
        if (targetKind === "area") {
            return deduceAreaEqualityFromPseudoEquations(env, eq1, eq2);
        }
        return undefined;
    };

    if (Array.isArray(step.from) && step.from.length >= 1) {
        const fromCards = step.from.map((fid) => dslMap.get(fid)).filter((s) => s instanceof PseudoEquation);
        if (fromCards.length === 1 && matchTarget(deduce(fromCards[0], fromCards[0]))) {
            return [fromCards[0], fromCards[0]];
        }
        if (fromCards.length >= 2 && matchTarget(deduce(fromCards[0], fromCards[1]))) {
            return [fromCards[0], fromCards[1]];
        }
    }

    const eqs = view.allRealShapes().filter((s) => s instanceof PseudoEquation && s.visible);
    // 1. 単一比例式カードでの自己簡約を優先確認（重心の2:1等）
    if (targetKind === "length") {
        for (const eq of eqs) {
            if (matchTarget(deduce(eq, eq))) {
                return [eq, eq];
            }
        }
    }
    // 2. 2枚の疑似数式カード組で目標ペアを導出できる組み合わせを検索
    for (let i = 0; i < eqs.length; i++) {
        for (let j = i + 1; j < eqs.length; j++) {
            if (matchTarget(deduce(eqs[i], eqs[j]))) {
                return [eqs[i], eqs[j]];
            }
        }
    }
    return null;
}

/**
 * Compile a single DSL step onto (env, view, recordedOps, dslMap).
 */
async function compileStep(env, view, recordedOps, dslMap, step, phaseLabel, compileState) {
    const cmd = step.cmd;
    const requireId = (id, expectedCtor, expectedName) => {
        const sh = dslMap.get(id);
        if (!sh) {
            throw new Error(`${phaseLabel} [${cmd}]: unknown id "${id}"`);
        }
        if (expectedCtor && !(sh instanceof expectedCtor)) {
            throw new Error(`${phaseLabel} [${cmd}]: id "${id}" is ${sh.constructor.name}, expected ${expectedName}`);
        }
        return sh;
    };

    const shapesBefore = view.shapes.length;
    const newlyCreatedOf = (ctor) => {
        const added = view.shapes.slice(shapesBefore).filter((s) => s instanceof ctor);
        return added[added.length - 1];
    };

    switch (cmd) {
        case "point": {
            const x = round4(step.x);
            const y = round4(step.y);
            await runOps(env, view, recordedOps, [
                { op: "tool", name: "PointBuilder" },
                { op: "click", x, y },
            ]);
            const pt = newlyCreatedOf(Point);
            if (!pt) {
                throw new Error(`${phaseLabel} [point ${step.id}]: failed to create Point`);
            }
            dslMap.set(step.id, pt);
            return;
        }
        case "point_on": {
            const host = requireId(step.on, null, "AbstractLine|CircleArc");
            let pos;
            if (host instanceof AbstractLine) {
                const t = typeof step.t === "number" ? step.t : 0.5;
                if (host.pointB) {
                    const p1 = host.pointA.position;
                    const p2 = host.pointB.position;
                    pos = p1.add(p2.sub(p1).mul(t));
                }
                else {
                    pos = host.pointA.position.add(host.e.mul(t));
                }
            }
            else if (host instanceof CircleArc) {
                const rad = ((typeof step.angle_deg === "number" ? step.angle_deg : 0) * Math.PI) / 180;
                const r = host.radius();
                pos = host.center.position.add(new Vec2(Math.cos(rad) * r, Math.sin(rad) * r));
            }
            else {
                throw new Error(`${phaseLabel} [point_on ${step.id}]: target "${step.on}" is not a line or circle`);
            }
            await runOps(env, view, recordedOps, [
                { op: "tool", name: "PointBuilder" },
                { op: "click", x: round4(pos.x), y: round4(pos.y), shapeId: host.id },
            ]);
            const pt = newlyCreatedOf(Point);
            if (!pt) {
                throw new Error(`${phaseLabel} [point_on ${step.id}]: failed to create bound Point`);
            }
            dslMap.set(step.id, pt);
            return;
        }
        case "segment":
        case "line": {
            const p1 = requireId(step.p1, Point, "Point");
            const p2 = requireId(step.p2, Point, "Point");
            const existing = findLineThroughPoints(env, p1, p2);
            if (existing) {
                if (cmd === "line") {
                    await runOps(env, view, recordedOps, [
                        { op: "property", id: existing.id, name: "lineKind", value: LineKind.line },
                    ]);
                }
                dslMap.set(step.id, existing);
                return;
            }
            await runOps(env, view, recordedOps, [
                { op: "tool", name: "LineSegmentBuilder" },
                { op: "click", x: round4(p1.position.x), y: round4(p1.position.y), shapeId: p1.id },
                { op: "click", x: round4(p2.position.x), y: round4(p2.position.y), shapeId: p2.id },
            ]);
            const ln = newlyCreatedOf(AbstractLine);
            if (!ln) {
                throw new Error(`${phaseLabel} [${cmd} ${step.id}]: failed to create line`);
            }
            if (cmd === "line") {
                await runOps(env, view, recordedOps, [
                    { op: "property", id: ln.id, name: "lineKind", value: LineKind.line },
                ]);
            }
            dslMap.set(step.id, ln);
            return;
        }
        case "extend_line": {
            const ln = requireId(step.line ?? step.id, AbstractLine, "AbstractLine");
            await runOps(env, view, recordedOps, [
                { op: "property", id: ln.id, name: "lineKind", value: LineKind.line },
            ]);
            return;
        }
        case "parallel_line": {
            const line = requireId(step.line, AbstractLine, "AbstractLine");
            const pt = requireId(step.point, Point, "Point");
            const lpos = clickPosForShape(line);
            await runOps(env, view, recordedOps, [
                { op: "tool", name: "ParallelLineBuilder" },
                { op: "click", x: round4(lpos.x), y: round4(lpos.y), shapeId: line.id },
                { op: "click", x: round4(pt.position.x), y: round4(pt.position.y), shapeId: pt.id },
            ]);
            const newLn = newlyCreatedOf(AbstractLine);
            if (!newLn) {
                throw new Error(`${phaseLabel} [parallel_line ${step.id}]: failed to create ParallelLine`);
            }
            dslMap.set(step.id, newLn);
            return;
        }
        case "perpendicular_line": {
            const line = requireId(step.line, AbstractLine, "AbstractLine");
            const pt = requireId(step.point, Point, "Point");
            const lpos = clickPosForShape(line);
            await runOps(env, view, recordedOps, [
                { op: "tool", name: "PerpendicularLineBuilder" },
                { op: "click", x: round4(lpos.x), y: round4(lpos.y), shapeId: line.id },
                { op: "click", x: round4(pt.position.x), y: round4(pt.position.y), shapeId: pt.id },
            ]);
            const newLn = newlyCreatedOf(AbstractLine);
            if (!newLn) {
                throw new Error(`${phaseLabel} [perpendicular_line ${step.id}]: failed to create PerpendicularLine (is point "${step.point}" on line "${step.line}"?)`);
            }
            dslMap.set(step.id, newLn);
            return;
        }
        case "circle": {
            const center = requireId(step.center, Point, "Point");
            const edgePt = requireId(step.point, Point, "Point");
            await runOps(env, view, recordedOps, [
                { op: "tool", name: "CircleByPointBuilder" },
                { op: "click", x: round4(center.position.x), y: round4(center.position.y), shapeId: center.id },
                { op: "click", x: round4(edgePt.position.x), y: round4(edgePt.position.y), shapeId: edgePt.id },
            ]);
            const circ = newlyCreatedOf(CircleArc);
            if (!circ) {
                throw new Error(`${phaseLabel} [circle ${step.id}]: failed to create Circle`);
            }
            dslMap.set(step.id, circ);
            return;
        }
        case "intersection": {
            const s1 = requireId(step.s1, null, "AbstractLine|CircleArc");
            const s2 = requireId(step.s2, null, "AbstractLine|CircleArc");
            const nearPos = Array.isArray(step.near) && step.near.length >= 2
                ? new Vec2(Number(step.near[0]), Number(step.near[1]))
                : null;
            const p1 = nearPos ?? clickPosForShape(s1);
            const p2 = nearPos ?? clickPosForShape(s2);
            const existingPts = view.allRealShapes().filter((s) => s instanceof Point);
            await runOps(env, view, recordedOps, [
                { op: "tool", name: "IntersectionBuilder" },
                { op: "click", x: round4(p1.x), y: round4(p1.y), shapeId: s1.id },
                { op: "click", x: round4(p2.x), y: round4(p2.y), shapeId: s2.id },
            ]);
            const addedPts = [];
            for (const s of view.shapes.slice(shapesBefore)) {
                if (s instanceof Point) {
                    addedPts.push(s);
                }
                else {
                    // LineArcIntersection / ArcArcIntersection は pointA / pointB を子点として保持する
                    if (s.pointA instanceof Point) {
                        addedPts.push(s.pointA);
                    }
                    if (s.pointB instanceof Point) {
                        addedPts.push(s.pointB);
                    }
                }
            }
            if (addedPts.length === 0) {
                throw new Error(`${phaseLabel} [intersection ${step.id}]: no intersection between "${step.s1}" and "${step.s2}"`);
            }
            let chosenPt = addedPts[0];
            if (nearPos && addedPts.length > 1) {
                chosenPt = addedPts.slice().sort(
                    (a, b) => a.position.distance(nearPos) - b.position.distance(nearPos)
                )[0];
            }
            else if (addedPts.length > 1) {
                const novel = addedPts.find(
                    (cand) => !existingPts.some((ep) => ep.position.distance(cand.position) < 1e-3)
                );
                if (novel) {
                    chosenPt = novel;
                }
            }
            dslMap.set(step.id, chosenPt);
            return;
        }
        case "polygon": {
            const pts = (step.points || []).map((pid) => requireId(pid, Point, "Point"));
            if (pts.length < 3) {
                throw new Error(`${phaseLabel} [polygon ${step.id}]: requires >= 3 points`);
            }
            const batch = [{ op: "tool", name: "PolygonBuilder" }];
            for (const pt of pts) {
                batch.push({ op: "click", x: round4(pt.position.x), y: round4(pt.position.y), shapeId: pt.id });
            }
            batch.push({ op: "click", x: round4(pts[0].position.x), y: round4(pts[0].position.y), shapeId: pts[0].id });
            await runOps(env, view, recordedOps, batch);
            const poly = newlyCreatedOf(Polygon);
            if (!poly) {
                throw new Error(`${phaseLabel} [polygon ${step.id}]: failed to create Polygon`);
            }
            dslMap.set(step.id, poly);
            return;
        }
        case "angle": {
            const p1 = requireId(step.p1, Point, "Point");
            const vertex = requireId(step.vertex, Point, "Point");
            const p2 = requireId(step.p2, Point, "Point");
            let line1 = findLineThroughPoints(env, vertex, p1);
            let line2 = findLineThroughPoints(env, vertex, p2);
            if (!line1) {
                throw new Error(`${phaseLabel} [angle ${step.id}]: no line through "${step.vertex}" and "${step.p1}"`);
            }
            if (!line2) {
                throw new Error(`${phaseLabel} [angle ${step.id}]: no line through "${step.vertex}" and "${step.p2}"`);
            }
            const v1 = p1.position.sub(vertex.position);
            const v2 = p2.position.sub(vertex.position);
            let pos1 = vertex.position.add(v1.mul(0.5));
            let pos2 = vertex.position.add(v2.mul(0.5));
            // AngleBuilder sweeps counter-clockwise from first ray to second ray.
            // Automatically ensure interior (< 180 deg) angle unless step.reflex === true.
            const cross = v1.x * v2.y - v1.y * v2.x;
            const wantReflex = step.reflex === true;
            if ((!wantReflex && cross < 0) || (wantReflex && cross > 0)) {
                [line1, line2] = [line2, line1];
                [pos1, pos2] = [pos2, pos1];
            }
            await runOps(env, view, recordedOps, [
                { op: "tool", name: "AngleBuilder" },
                { op: "click", x: round4(pos1.x), y: round4(pos1.y), shapeId: line1.id },
                { op: "click", x: round4(pos2.x), y: round4(pos2.y), shapeId: line2.id },
            ]);
            const ang = newlyCreatedOf(Angle);
            if (!ang) {
                throw new Error(`${phaseLabel} [angle ${step.id}]: failed to create Angle`);
            }
            dslMap.set(step.id, ang);
            return;
        }
        case "length": {
            const p1 = requireId(step.p1, Point, "Point");
            const p2 = requireId(step.p2, Point, "Point");
            await runOps(env, view, recordedOps, [
                { op: "tool", name: "LengthSymbolBuilder" },
                { op: "click", x: round4(p1.position.x), y: round4(p1.position.y), shapeId: p1.id },
                { op: "click", x: round4(p2.position.x), y: round4(p2.position.y), shapeId: p2.id },
            ]);
            const sym = newlyCreatedOf(LengthSymbol);
            if (!sym) {
                throw new Error(`${phaseLabel} [length ${step.id}]: failed to create LengthSymbol`);
            }
            dslMap.set(step.id, sym);
            return;
        }
        case "assume_equal": {
            const a = requireId(step.a, null, "Angle|LengthSymbol|Polygon");
            const b = requireId(step.b, null, "Angle|LengthSymbol|Polygon");
            const pa = clickPosForShape(a);
            const pb = clickPosForShape(b);
            await runOps(env, view, recordedOps, [
                { op: "tool", name: "EqualityConstraintBuilder" },
                { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: a.id },
                { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: b.id },
            ]);
            return;
        }
        case "assume_parallel": {
            const a = requireId(step.a, AbstractLine, "AbstractLine");
            const b = requireId(step.b, AbstractLine, "AbstractLine");
            const pa = clickPosForShape(a);
            const pb = clickPosForShape(b);
            await runOps(env, view, recordedOps, [
                { op: "tool", name: "ParallelConstraintBuilder" },
                { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: a.id },
                { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: b.id },
            ]);
            return;
        }
        case "assume_perpendicular": {
            const a = requireId(step.a, AbstractLine, "AbstractLine");
            const b = requireId(step.b, AbstractLine, "AbstractLine");
            const pa = clickPosForShape(a);
            const pb = clickPosForShape(b);
            await runOps(env, view, recordedOps, [
                { op: "tool", name: "PerpendicularConstraintBuilder" },
                { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: a.id },
                { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: b.id },
            ]);
            return;
        }
        case "congruent_triangles":
        case "similar_triangles": {
            const triKind = cmd === "congruent_triangles" ? "congruent" : "similar";
            const ptsA = (step.tri1 || []).map((pid) => requireId(pid, Point, "Point"));
            const ptsB = (step.tri2 || []).map((pid) => requireId(pid, Point, "Point"));
            if (ptsA.length !== 3 || ptsB.length !== 3) {
                throw new Error(`${phaseLabel} [${cmd}]: tri1 and tri2 must each have 3 point IDs`);
            }
            const axiomOp = buildTriangleAxiomOp(env, triKind, ptsA, ptsB);
            if (!axiomOp) {
                throw new Error(`${phaseLabel} [${cmd}]: could not determine v4 congruence/similarity axiom (check prerequisites)`);
            }
            await runOps(env, view, recordedOps, [axiomOp]);
            compileState.appliedTriangleAxioms.push({ kind: triKind, axiomOp, ptsA, ptsB });
            return;
        }
        case "equal_length": {
            const reason = LENGTH_REASON_MAP[step.reason];
            if (reason === undefined) {
                throw new Error(`${phaseLabel} [equal_length]: unknown reason "${step.reason}"`);
            }
            const a = requireId(step.a, LengthSymbol, "LengthSymbol");
            const b = requireId(step.b, LengthSymbol, "LengthSymbol");
            if (reason === LengthEqualityReason.congruent_triangles || reason === LengthEqualityReason.equivalence_class) {
                if (isEqualLength(env, a, b)) {
                    return;
                }
                if (reason === LengthEqualityReason.congruent_triangles) {
                    for (let i = compileState.appliedTriangleAxioms.length - 1; i >= 0; i--) {
                        const entry = compileState.appliedTriangleAxioms[i];
                        if (entry.kind !== "congruent") {
                            continue;
                        }
                        await runOps(env, view, recordedOps, [entry.axiomOp]);
                        if (isEqualLength(env, a, b)) {
                            return;
                        }
                    }
                }
                throw new Error(`${phaseLabel} [equal_length]: relation not established with reason "${step.reason}"`);
            }
            if (reason === LengthEqualityReason.common_circle) {
                let circle = step.circle ? requireId(step.circle, CircleArc, "CircleArc") : undefined;
                if (!circle) {
                    const ptsA = [a.pointA, a.pointB];
                    const ptsB = [b.pointA, b.pointB];
                    const shared = ptsA.find((p) => ptsB.includes(p));
                    const otherA = ptsA.find((p) => p !== shared);
                    const otherB = ptsB.find((p) => p !== shared);
                    if (shared && otherA && otherB) {
                        for (const sh of view.allRealShapes()) {
                            if (
                                sh instanceof CircleArc
                                && sh.center === shared
                                && sh.includesPoint(otherA)
                                && sh.includesPoint(otherB)
                            ) {
                                circle = sh;
                                break;
                            }
                        }
                    }
                }
                if (!circle) {
                    throw new Error(`${phaseLabel} [equal_length]: common_circle requires a circle centered at the shared endpoint`);
                }
                const axiomOp = buildCommonCircleAxiomOp(env, a, b, circle);
                if (!axiomOp) {
                    throw new Error(`${phaseLabel} [equal_length]: failed to build common_circle axiom op`);
                }
                await runOps(env, view, recordedOps, [axiomOp]);
                if (!isEqualLength(env, a, b)) {
                    throw new Error(`${phaseLabel} [equal_length]: common_circle axiom did not establish equal_length`);
                }
                return;
            }
            if (reason === LengthEqualityReason.pseudo_equation) {
                const pair = findAlgebraCardPair(env, view, dslMap, step, "length", a, b);
                if (!pair) {
                    throw new Error(`${phaseLabel} [equal_length]: could not find PseudoEquation pair deducing "${step.a}" == "${step.b}"`);
                }
                await runOps(env, view, recordedOps, [
                    { op: "tool", name: "AlgebraBuilder" },
                    { op: "click", x: 0, y: 0, shapeId: pair[0].id },
                    { op: "click", x: 0, y: 0, shapeId: pair[1].id },
                ]);
                if (!isEqualLength(env, a, b)) {
                    throw new Error(`${phaseLabel} [equal_length]: AlgebraBuilder did not establish equal_length`);
                }
                return;
            }
            throw new Error(`${phaseLabel} [equal_length]: unsupported v4 reason "${step.reason}"`);
        }
        case "equal_angle": {
            const reason = ANGLE_REASON_MAP[step.reason];
            if (reason === undefined) {
                throw new Error(`${phaseLabel} [equal_angle]: unknown reason "${step.reason}"`);
            }
            const a = requireId(step.a, Angle, "Angle");
            const b = requireId(step.b, Angle, "Angle");
            if (
                reason === AngleEqualityReason.congruent_triangles
                || reason === AngleEqualityReason.similar_triangles
                || reason === AngleEqualityReason.equivalence_class
            ) {
                if (isEqualAngle(env, a, b)) {
                    return;
                }
                const targetKind = reason === AngleEqualityReason.congruent_triangles
                    ? "congruent"
                    : reason === AngleEqualityReason.similar_triangles
                        ? "similar"
                        : null;
                if (targetKind) {
                    for (let i = compileState.appliedTriangleAxioms.length - 1; i >= 0; i--) {
                        const entry = compileState.appliedTriangleAxioms[i];
                        if (entry.kind !== targetKind) {
                            continue;
                        }
                        await runOps(env, view, recordedOps, [entry.axiomOp]);
                        if (isEqualAngle(env, a, b)) {
                            return;
                        }
                    }
                }
                throw new Error(`${phaseLabel} [equal_angle]: relation not established with reason "${step.reason}"`);
            }
            if (reason === AngleEqualityReason.pseudo_equation) {
                const pair = findAlgebraCardPair(env, view, dslMap, step, "angle", a, b);
                if (!pair) {
                    throw new Error(`${phaseLabel} [equal_angle]: could not find PseudoEquation pair deducing "${step.a}" == "${step.b}"`);
                }
                await runOps(env, view, recordedOps, [
                    { op: "tool", name: "AlgebraBuilder" },
                    { op: "click", x: 0, y: 0, shapeId: pair[0].id },
                    { op: "click", x: 0, y: 0, shapeId: pair[1].id },
                ]);
                if (!isEqualAngle(env, a, b)) {
                    throw new Error(`${phaseLabel} [equal_angle]: AlgebraBuilder did not establish equal_angle`);
                }
                return;
            }
            throw new Error(`${phaseLabel} [equal_angle]: unsupported v4 reason "${step.reason}"`);
        }
        case "equal_area": {
            const reason = AREA_REASON_MAP[step.reason];
            if (reason === undefined) {
                throw new Error(`${phaseLabel} [equal_area]: unknown reason "${step.reason}"`);
            }
            const a = requireId(step.a, Polygon, "Polygon");
            const b = requireId(step.b, Polygon, "Polygon");
            if (reason === AreaEqualityReason.congruent_triangles || reason === AreaEqualityReason.equivalence_class) {
                if (isEqualArea(env, a, b)) {
                    return;
                }
                if (reason === AreaEqualityReason.congruent_triangles) {
                    for (let i = compileState.appliedTriangleAxioms.length - 1; i >= 0; i--) {
                        const entry = compileState.appliedTriangleAxioms[i];
                        if (entry.kind !== "congruent") {
                            continue;
                        }
                        await runOps(env, view, recordedOps, [entry.axiomOp]);
                        if (isEqualArea(env, a, b)) {
                            return;
                        }
                    }
                }
                throw new Error(`${phaseLabel} [equal_area]: relation not established with reason "${step.reason}"`);
            }
            if (reason === AreaEqualityReason.same_base_parallel) {
                const axiomOp = buildParallelAreaAxiomOp(env, a, b);
                if (!axiomOp) {
                    throw new Error(`${phaseLabel} [equal_area]: failed to build 平行線と面積 axiom op`);
                }
                await runOps(env, view, recordedOps, [axiomOp]);
                if (!isEqualArea(env, a, b)) {
                    throw new Error(`${phaseLabel} [equal_area]: 平行線と面積 axiom did not establish equal_area`);
                }
                return;
            }
            if (reason === AreaEqualityReason.pseudo_equation) {
                const pair = findAlgebraCardPair(env, view, dslMap, step, "area", a, b);
                if (!pair) {
                    throw new Error(`${phaseLabel} [equal_area]: could not find PseudoEquation pair deducing "${step.a}" == "${step.b}"`);
                }
                await runOps(env, view, recordedOps, [
                    { op: "tool", name: "AlgebraBuilder" },
                    { op: "click", x: 0, y: 0, shapeId: pair[0].id },
                    { op: "click", x: 0, y: 0, shapeId: pair[1].id },
                ]);
                if (!isEqualArea(env, a, b)) {
                    throw new Error(`${phaseLabel} [equal_area]: AlgebraBuilder did not establish equal_area`);
                }
                return;
            }
            throw new Error(`${phaseLabel} [equal_area]: unsupported v4 reason "${step.reason}"`);
        }
        case "pseudo_equation": {
            const kind = PSEUDO_EQ_MAP[step.kind];
            if (kind === undefined) {
                throw new Error(`${phaseLabel} [pseudo_equation]: unknown kind "${step.kind}"`);
            }
            const ids = [...(step.terms || [])];
            if (step.total) {
                ids.push(step.total);
            }
            const shapes = ids.map((id) => requireId(id, null, "Shape"));

            // v4: 2枚の疑似方程式カードの合成は AlgebraBuilder へ置換。
            if (shapes.length === 2 && shapes.every((s) => s instanceof PseudoEquation)) {
                const relBefore = view.relationLogs.length;
                await runOps(env, view, recordedOps, [
                    { op: "tool", name: "AlgebraBuilder" },
                    { op: "click", x: 0, y: 0, shapeId: shapes[0].id },
                    { op: "click", x: 0, y: 0, shapeId: shapes[1].id },
                ]);
                if (view.relationLogs.length === relBefore && view.shapes.length === shapesBefore) {
                    throw new Error(`${phaseLabel} [pseudo_equation ${step.kind}]: AlgebraBuilder did not commit`);
                }
                if (step.id) {
                    const added = view.shapes.slice(shapesBefore);
                    if (added.length > 0) {
                        dslMap.set(step.id, added[added.length - 1]);
                    }
                }
                return;
            }

            // v4: 4本の長さ記号からの比例式は 三角形の相似_AA 公理が生成するカードを再利用（必要なら再適用）。
            if (kind === PseudoEquationKind.length_ratio && shapes.length === 4 && shapes.every((s) => s instanceof LengthSymbol)) {
                let existing = findExistingRatioCard(env, view, shapes);
                if (!existing) {
                    for (let i = compileState.appliedTriangleAxioms.length - 1; i >= 0; i--) {
                        const entry = compileState.appliedTriangleAxioms[i];
                        if (entry.kind !== "similar") {
                            continue;
                        }
                        await runOps(env, view, recordedOps, [entry.axiomOp]);
                        existing = findExistingRatioCard(env, view, shapes);
                        if (existing) {
                            break;
                        }
                    }
                }
                if (existing) {
                    if (step.id) {
                        dslMap.set(step.id, existing);
                    }
                    return;
                }
            }

            // v4: 平行四辺形の半分は可能なら 00_公理/平行四辺形の半分.json へ置換。
            if (kind === PseudoEquationKind.area_half_equal && shapes.length === 2) {
                const halfOp = buildParallelogramHalfAxiomOp(env, shapes[0], shapes[1]);
                if (halfOp) {
                    const relBefore = view.relationLogs.length;
                    await runOps(env, view, recordedOps, [halfOp]);
                    if (view.relationLogs.length > relBefore || view.shapes.length > shapesBefore) {
                        if (step.id) {
                            const added = view.shapes.slice(shapesBefore).filter((s) => s instanceof PseudoEquation);
                            if (added.length > 0) {
                                dslMap.set(step.id, added[added.length - 1]);
                            }
                        }
                        return;
                    }
                }
            }

            const relBefore = view.relationLogs.length;
            const batch = [
                { op: "tool", name: "PseudoEquationBuilder" },
                { op: "enum", value: kind },
            ];
            for (const sh of shapes) {
                const pos = clickPosForShape(sh);
                batch.push({ op: "click", x: round4(pos.x), y: round4(pos.y), shapeId: sh.id });
            }
            await runOps(env, view, recordedOps, batch);
            if (view.relationLogs.length === relBefore && view.shapes.length === shapesBefore) {
                throw new Error(`${phaseLabel} [pseudo_equation ${step.kind}]: sakuzu did not commit PseudoEquation`);
            }
            if (step.id) {
                const added = view.shapes.slice(shapesBefore);
                if (added.length > 0) {
                    dslMap.set(step.id, added[added.length - 1]);
                }
            }
            return;
        }
        case "apply_theorem": {
            await resolveAndApplyTheorem(env, view, recordedOps, dslMap, step, compileState);
            if (step.id) {
                const added = view.shapes.slice(shapesBefore).filter((s) => s instanceof PseudoEquation);
                if (added.length > 0) {
                    dslMap.set(step.id, added[added.length - 1]);
                }
            }
            return;
        }
        default: {
            throw new Error(`${phaseLabel}: unsupported cmd "${cmd}"`);
        }
    }
}

/**
 * Round-trip verify a compiled sakuzu JSON via clean replay & extractTheoremGoals / evaluateTheoremGoals.
 */
async function verifyCompiledDrawing(drawingJson) {
    const startHandle = await createHeadlessEnv();
    const endHandle = await createHeadlessEnv();
    try {
        const startIdx = drawingJson.theoremStartIndex;
        const concIds = drawingJson.theoremConclusionShapeIds;

        // Replay startHandle up to theoremStartIndex
        const opsStart = await loadOperationsJSON(startHandle.env, drawingJson);
        startHandle.env.playback.View__isPlayBack = true;
        startHandle.env.setPlayMode(PlayMode.fastForward);
        const pbStart = new PlayBack(startHandle.env, startHandle.view, opsStart);
        startHandle.env.playback.playBackOperations = pbStart;
        let idx = 0;
        while (!pbStart.done() && idx < startIdx) {
            await pbStart.stepSilent();
            idx++;
        }
        startHandle.env.playback.View__isPlayBack = false;
        startHandle.env.setPlayMode(PlayMode.stop);

        // Replay endHandle completely
        const opsEnd = await loadOperationsJSON(endHandle.env, drawingJson);
        endHandle.env.playback.View__isPlayBack = true;
        endHandle.env.setPlayMode(PlayMode.fastForward);
        const pbEnd = new PlayBack(endHandle.env, endHandle.view, opsEnd);
        endHandle.env.playback.playBackOperations = pbEnd;
        while (!pbEnd.done()) {
            await pbEnd.stepSilent();
        }
        endHandle.env.playback.View__isPlayBack = false;
        endHandle.env.setPlayMode(PlayMode.stop);

        const goalSet = extractTheoremGoals(startHandle.env, endHandle.env, concIds);
        if (goalSet.goals.length === 0) {
            throw new Error("Verification failed: extractTheoremGoals found 0 new goals between assumptions and proof end");
        }
        const startEval = evaluateTheoremGoals(startHandle.env, goalSet);
        if (startEval.completed) {
            throw new Error("Verification failed: conclusion goals were ALREADY satisfied at theoremStartIndex");
        }
        const endEval = evaluateTheoremGoals(endHandle.env, goalSet);
        if (!endEval.completed) {
            throw new Error(
                `Verification failed: after full replay only ${endEval.satisfiedCount}/${endEval.totalCount} goals satisfied`
            );
        }
        return {
            goals: goalSet.goals.length,
            startSatisfied: startEval.satisfiedCount,
            endSatisfied: endEval.satisfiedCount,
        };
    }
    finally {
        startHandle.dispose();
        endHandle.dispose();
    }
}

/**
 * Compile and verify a single exercise DSL object.
 */
async function compileExercise(ex) {
    const handle = await createHeadlessEnv();
    try {
        const recordedOps = [];
        const dslMap = new Map();
        const compileState = { appliedTriangleAxioms: [] };

        const assumptions = Array.isArray(ex.assumptions) ? ex.assumptions : [];
        const proof = Array.isArray(ex.proof) ? ex.proof : [];
        const conclusions = Array.isArray(ex.conclusions) ? ex.conclusions : [];

        for (let i = 0; i < assumptions.length; i++) {
            await compileStep(handle.env, handle.view, recordedOps, dslMap, assumptions[i], `assumptions[${i}]`, compileState);
        }
        const theoremStartIndex = recordedOps.length;

        for (let i = 0; i < proof.length; i++) {
            await compileStep(handle.env, handle.view, recordedOps, dslMap, proof[i], `proof[${i}]`, compileState);
        }

        const theoremConclusionShapeIds = conclusions.map((cid) => {
            const sh = dslMap.get(cid);
            if (!sh) {
                throw new Error(`conclusions: unknown id "${cid}"`);
            }
            return sh.id;
        });

        const drawingJson = {
            version: 4,
            operations: recordedOps,
            theoremStartIndex,
            theoremConclusionShapeIds,
        };

        const verification = await verifyCompiledDrawing(drawingJson);
        return { drawingJson, verification };
    }
    finally {
        handle.dispose();
    }
}

async function runSingleExerciseTask(ex, exId, category, outputDir, dryRun) {
    try {
        const { drawingJson, verification } = await compileExercise(ex);
        const relOut = path.join(category, `${exId}.json`);
        if (!dryRun) {
            const outPath = path.join(outputDir, relOut);
            fs.mkdirSync(path.dirname(outPath), { recursive: true });
            fs.writeFileSync(outPath, JSON.stringify(drawingJson, null, 2) + "\n", "utf8");
        }
        const proveOps = drawingJson.operations.length - drawingJson.theoremStartIndex;
        const thCount = drawingJson.operations
            .slice(drawingJson.theoremStartIndex)
            .filter((o) => o.op === "theorem").length;
        const message = `[PASS] ${exId} (${ex.title || ""}) | ops=${drawingJson.operations.length} `
            + `(start=${drawingJson.theoremStartIndex}, prove=${proveOps}, theoremOps=${thCount}) `
            + `| goals=${verification.endSatisfied}/${verification.goals}`
            + (dryRun ? " [dry-run]" : ` -> ${relOut}`);
        return { ok: true, message };
    }
    catch (err) {
        const message = `[FAIL] ${exId} (${ex.title || ""}): ${err instanceof Error ? err.message : String(err)}`;
        return { ok: false, message };
    }
}

async function runWorkerLoop() {
    verboseMode = CLI.verbose;
    if (typeof process.send !== "function") {
        throw new Error("--worker mode requires IPC channel from parent coordinator");
    }
    process.on("message", async (msg) => {
        if (!msg || typeof msg !== "object") {
            return;
        }
        if (msg.type === "exit") {
            process.exit(0);
        }
        if (msg.type === "task") {
            const res = await runSingleExerciseTask(msg.ex, msg.exId, msg.category, msg.outputDir, msg.dryRun);
            process.send({
                type: "result",
                index: msg.index,
                ok: res.ok,
                message: res.message,
            });
        }
    });
    process.send({ type: "ready" });
}

async function main() {
    if (CLI.worker) {
        await runWorkerLoop();
        return;
    }

    verboseMode = CLI.verbose;
    const tasks = collectExerciseTasks(CLI.inputPath);
    let passed = 0;
    let failed = 0;

    for (const t of tasks) {
        const res = await runSingleExerciseTask(t.ex, t.exId, t.category, CLI.outputDir, CLI.dryRun);
        if (res.ok) {
            passed++;
        }
        else {
            failed++;
        }
        origLog(res.message);
    }

    origLog(`\nSummary: ${passed}/${tasks.length} passed, ${failed} failed` + (CLI.dryRun ? " (dry-run)" : ` (output: ${CLI.outputDir})`));
    if (failed > 0) {
        process.exitCode = 1;
    }
}

await main();
