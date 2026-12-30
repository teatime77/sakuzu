#!/usr/bin/env node
/**
 * @file tools/generate_self_problems.mjs
 * @brief Phase 5D-1: ランダム幾何作図＋不変性質探索（discoverInvariantProperties）による自律問題生成スクリプト。
 *
 * 仮定のみから成る多様なランダム作図を生成し、点の微小移動後も保たれる不変性質
 * （等角・直角・等長・平行・垂直）のうち仮定段階では未成立（非自明）な性質のみを抽出し、
 * eval_visual_student.py / startAiSession と完全互換の未解決問題 JSON を出力する。
 *
 * Usage:
 *   node tools/generate_self_problems.mjs --count 20 --output-dir public/exercises_auto
 *   node tools/generate_self_problems.mjs --count 40 --difficulty mixed --jobs 6 --seed 100
 *   node tools/generate_self_problems.mjs --count 5 --jobs 1 --dry-run --verbose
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

const ALL_PROPERTY_KINDS = [
    "equal_angle",
    "right_angle",
    "equal_length",
    "parallel",
    "perpendicular",
    "length_ratio",
];

const KIND_CATEGORY_DIR = {
    equal_angle: "01_equal_angle",
    right_angle: "02_right_angle",
    equal_length: "03_equal_length",
    parallel: "04_parallel",
    perpendicular: "05_perpendicular",
    length_ratio: "06_length_ratio",
};

const TEMPLATE_SPECS = [
    { name: "parallel_triangle_cut", difficulty: "easy" },
    { name: "circle_inscribed_chords", difficulty: "easy" },
    { name: "circle_diameter_thales", difficulty: "easy" },
    { name: "parallelogram_diagonals", difficulty: "easy" },
    { name: "two_circles_kite", difficulty: "medium" },
    { name: "circle_tangent_chord", difficulty: "medium" },
    { name: "circle_two_diameters_rectangle", difficulty: "medium" },
    { name: "circle_parallel_chord_trapezoid", difficulty: "medium" },
    { name: "hard_cyclic_exterior_angle", difficulty: "hard" },
    { name: "hard_diameter_tangent_parallel", difficulty: "hard" },
    { name: "hard_double_parallelogram_chain", difficulty: "hard" },
];

function printUsage() {
    console.log(
        "Usage: node tools/generate_self_problems.mjs [options]\n"
        + "  --mode <mode>              template | random-graph | hybrid（既定: template）\n"
        + "  --count <N>                生成する問題数（既定: 20）\n"
        + "  --output-dir <dir>         出力先ディレクトリ（既定: public/exercises_auto）\n"
        + "  --seed <int>               乱数シード（既定: 42）\n"
        + "  --max-attempts <N>         最大試行回数（既定: count * 12）\n"
        + "  --difficulty <mode>        easy | medium | hard | small | large | mixed（既定: mixed）\n"
        + "  --kinds <csv>              抽出対象の性質種別（既定: equal_angle,right_angle,equal_length,parallel,perpendicular,length_ratio）\n"
        + "  --trials <N>               不変性検証の微小移動試行数（既定: 6）\n"
        + "  --ratio <float>            微小移動の最大比率（既定: 0.08）\n"
        + "  --max-per-construction <N> 1つの作図から採用する最大問題数（既定: 2）\n"
        + "  --jobs, -j <N>             並列ワーカー数（既定: CPU数から自動算出）\n"
        + "  --dry-run                  ファイルを書き出さず検証と統計のみ表示\n"
        + "  --verbose                  詳細ログを表示"
    );
}

function parseCliArgs(args) {
    let mode = "template";
    let count = 20;
    let outputDir = path.join(ROOT, "public/exercises_auto");
    let seed = 42;
    let maxAttempts = null;
    let difficulty = "mixed";
    let kinds = ALL_PROPERTY_KINDS.slice();
    let trials = 6;
    let ratio = 0.08;
    let maxPerConstruction = 2;
    let jobs = null;
    let dryRun = false;
    let verbose = false;
    let worker = false;
    const help = args.includes("--help") || args.includes("-h");

    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === "--mode" && args[i + 1]) {
            mode = args[++i];
            if (!["template", "random-graph", "hybrid"].includes(mode)) {
                throw new Error(`Invalid --mode: ${mode}`);
            }
        }
        else if (a === "--count" && args[i + 1]) {
            count = Number.parseInt(args[++i], 10);
            if (!Number.isFinite(count) || count < 1) {
                throw new Error(`Invalid --count: ${args[i]}`);
            }
        }
        else if (a === "--output-dir" && args[i + 1]) {
            outputDir = path.resolve(args[++i]);
        }
        else if (a === "--seed" && args[i + 1]) {
            seed = Number.parseInt(args[++i], 10);
            if (!Number.isFinite(seed)) {
                throw new Error(`Invalid --seed: ${args[i]}`);
            }
        }
        else if (a === "--max-attempts" && args[i + 1]) {
            maxAttempts = Number.parseInt(args[++i], 10);
            if (!Number.isFinite(maxAttempts) || maxAttempts < 1) {
                throw new Error(`Invalid --max-attempts: ${args[i]}`);
            }
        }
        else if (a === "--difficulty" && args[i + 1]) {
            difficulty = args[++i];
            if (!["easy", "medium", "hard", "small", "large", "mixed"].includes(difficulty)) {
                throw new Error(`Invalid --difficulty: ${difficulty}`);
            }
        }
        else if (a === "--kinds" && args[i + 1]) {
            kinds = args[++i]
                .split(",")
                .map((s) => s.trim())
                .filter((s) => s.length > 0);
            for (const k of kinds) {
                if (!ALL_PROPERTY_KINDS.includes(k)) {
                    throw new Error(`Unsupported property kind: ${k}`);
                }
            }
            if (kinds.length === 0) {
                throw new Error("--kinds must include at least one property kind");
            }
        }
        else if (a === "--trials" && args[i + 1]) {
            trials = Number.parseInt(args[++i], 10);
            if (!Number.isFinite(trials) || trials < 2) {
                throw new Error(`Invalid --trials: ${args[i]}`);
            }
        }
        else if (a === "--ratio" && args[i + 1]) {
            ratio = Number.parseFloat(args[++i]);
            if (!Number.isFinite(ratio) || ratio <= 0 || ratio >= 0.5) {
                throw new Error(`Invalid --ratio: ${args[i]}`);
            }
        }
        else if (a === "--max-per-construction" && args[i + 1]) {
            maxPerConstruction = Number.parseInt(args[++i], 10);
            if (!Number.isFinite(maxPerConstruction) || maxPerConstruction < 1) {
                throw new Error(`Invalid --max-per-construction: ${args[i]}`);
            }
        }
        else if ((a === "--jobs" || a === "-j") && args[i + 1]) {
            jobs = Number.parseInt(args[++i], 10);
            if (!Number.isFinite(jobs) || jobs < 1) {
                throw new Error(`Invalid --jobs: ${args[i]}`);
            }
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
        else if (a !== "--help" && a !== "-h") {
            throw new Error(`Unknown option: ${a}`);
        }
    }

    return {
        mode,
        count,
        outputDir,
        seed,
        maxAttempts: maxAttempts ?? Math.max(count * (mode === "template" ? 12 : 24), 24),
        difficulty,
        kinds,
        trials,
        ratio,
        maxPerConstruction,
        jobs,
        dryRun,
        verbose,
        worker,
        help,
    };
}

function mapDifficultyForTemplate(difficulty) {
    if (difficulty === "small") {
        return "easy";
    }
    if (difficulty === "large") {
        return "hard";
    }
    return difficulty;
}

function mapDifficultyForRandomGraph(difficulty) {
    if (difficulty === "easy") {
        return "small";
    }
    if (difficulty === "hard") {
        return "large";
    }
    return difficulty;
}

function getEligibleTemplates(difficulty) {
    const mapped = mapDifficultyForTemplate(difficulty);
    if (mapped === "easy") {
        return TEMPLATE_SPECS.filter((t) => t.difficulty === "easy");
    }
    if (mapped === "medium") {
        return TEMPLATE_SPECS.filter((t) => t.difficulty === "medium");
    }
    if (mapped === "hard") {
        return TEMPLATE_SPECS.filter((t) => t.difficulty === "hard");
    }
    return TEMPLATE_SPECS.slice();
}

function resolveAttemptPlan(cli, templates, attemptIndex) {
    const attemptSeed = (cli.seed * 10007 + attemptIndex * 7919 + 17) >>> 0;
    const useRandomGraph = cli.mode === "random-graph"
        || (cli.mode === "hybrid" && attemptIndex % 2 === 1);
    if (useRandomGraph) {
        const rgDiff = mapDifficultyForRandomGraph(cli.difficulty);
        return {
            attemptIndex,
            attemptSeed,
            attemptMode: "random-graph",
            template: `random_${rgDiff}`,
            difficulty: rgDiff,
        };
    }
    const spec = templates[attemptIndex % templates.length];
    return {
        attemptIndex,
        attemptSeed,
        attemptMode: "template",
        template: spec.name,
        difficulty: spec.difficulty,
    };
}

function createRng(seed) {
    let state = (seed >>> 0) || 1;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function randRange(rng, min, max) {
    return min + (max - min) * rng();
}

function formatIndex(n) {
    return String(n).padStart(4, "0");
}

function writeAcceptedProblem(outputDir, idx, item, dryRun) {
    const catDir = KIND_CATEGORY_DIR[item.propertyKind] || "09_other";
    const fileName = `auto_${formatIndex(idx)}_${item.template}_${item.propertyKind}.json`;
    const relPath = path.join(catDir, fileName);
    if (!dryRun) {
        const fullPath = path.join(outputDir, relPath);
        fs.mkdirSync(path.dirname(fullPath), { recursive: true });
        fs.writeFileSync(fullPath, JSON.stringify(item.drawingJson, null, 2) + "\n", "utf8");
    }
    return relPath;
}

function printSummary(accepted, attemptsDone, cli, workerCount) {
    const byKind = {};
    const byTemplate = {};
    for (const item of accepted) {
        byKind[item.propertyKind] = (byKind[item.propertyKind] || 0) + 1;
        byTemplate[item.template] = (byTemplate[item.template] || 0) + 1;
    }
    console.log(
        `\nSummary: generated ${accepted.length}/${cli.count} problems`
        + ` (attempts=${attemptsDone}/${cli.maxAttempts}, jobs=${workerCount}`
        + (cli.dryRun ? ", dry-run)" : `, output: ${cli.outputDir})`)
    );
    console.log("  by_kind    :", byKind);
    console.log("  by_template:", byTemplate);
}

async function runParallelCoordinator(cli, workerCount) {
    const templates = getEligibleTemplates(cli.difficulty);
    const workerArgs = ["--worker"];
    if (cli.verbose) {
        workerArgs.push("--verbose");
    }

    const accepted = [];
    const seenKeys = new Set();
    const kindCounts = new Map();
    let nextAttempt = 0;
    let attemptsFinished = 0;
    let stopping = false;

    const pickPreferred = (candidates) => {
        // 少ない性質種別を優先してバランスよく採用する
        return candidates.slice().sort((a, b) => {
            const ca = kindCounts.get(a.propertyKind) || 0;
            const cb = kindCounts.get(b.propertyKind) || 0;
            if (ca !== cb) {
                return ca - cb;
            }
            return b.priority - a.priority;
        });
    };

    await new Promise((resolve) => {
        let aliveWorkers = workerCount;
        const workers = [];

        const shutdownAll = () => {
            stopping = true;
            for (const w of workers) {
                if (w.connected) {
                    w.send({ type: "exit" });
                }
            }
        };

        const dispatchNext = (child) => {
            if (stopping || accepted.length >= cli.count || nextAttempt >= cli.maxAttempts) {
                if (child.connected) {
                    child.send({ type: "exit" });
                }
                return;
            }
            const attemptIndex = nextAttempt++;
            const plan = resolveAttemptPlan(cli, templates, attemptIndex);
            child.send({
                type: "attempt",
                attemptIndex: plan.attemptIndex,
                attemptSeed: plan.attemptSeed,
                attemptMode: plan.attemptMode,
                template: plan.template,
                difficulty: plan.difficulty,
                kinds: cli.kinds,
                trials: cli.trials,
                ratio: cli.ratio,
                maxPerConstruction: cli.maxPerConstruction,
            });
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
                    attemptsFinished++;
                    if (msg.ok && Array.isArray(msg.problems) && !stopping) {
                        const ordered = pickPreferred(msg.problems);
                        let addedFromThis = 0;
                        for (const item of ordered) {
                            if (accepted.length >= cli.count || addedFromThis >= cli.maxPerConstruction) {
                                break;
                            }
                            if (seenKeys.has(item.dedupKey)) {
                                continue;
                            }
                            seenKeys.add(item.dedupKey);
                            accepted.push(item);
                            addedFromThis++;
                            kindCounts.set(item.propertyKind, (kindCounts.get(item.propertyKind) || 0) + 1);
                            const relPath = writeAcceptedProblem(cli.outputDir, accepted.length, item, cli.dryRun);
                            console.log(
                                `[GEN ${formatIndex(accepted.length)}/${formatIndex(cli.count)}] `
                                + `${item.template} | kind=${item.propertyKind} | ops=${item.drawingJson.operations.length} `
                                + `(start=${item.drawingJson.theoremStartIndex}) | trials=${item.passedTrials}/${item.validTrials}`
                                + (cli.dryRun ? " [dry-run]" : ` -> ${relPath}`)
                            );
                        }
                    }
                    else if (!msg.ok && cli.verbose && msg.error) {
                        console.log(`[skip attempt #${msg.attemptIndex}] ${msg.template}: ${msg.error}`);
                    }

                    if (accepted.length >= cli.count) {
                        shutdownAll();
                    }
                    else {
                        dispatchNext(child);
                    }
                }
            });

            child.on("exit", () => {
                aliveWorkers--;
                if (aliveWorkers === 0) {
                    resolve();
                }
            });
        }
    });

    printSummary(accepted, attemptsFinished, cli, workerCount);
    process.exit(accepted.length > 0 ? 0 : 1);
}

const CLI = parseCliArgs(process.argv.slice(2));
if (!CLI.worker) {
    if (CLI.help) {
        printUsage();
        process.exit(0);
    }
    const defaultJobs = CLI.count >= 4 ? Math.min(6, Math.max(1, os.cpus().length - 1)) : 1;
    const effectiveJobs = CLI.jobs !== null ? CLI.jobs : defaultJobs;
    if (effectiveJobs > 1) {
        await runParallelCoordinator(CLI, effectiveJobs);
    }
}

// ---------------------------------------------------------------------------
// Headless TypeScript loader & DOM stubs (matches compile_exercise_dsl.mjs)
// ---------------------------------------------------------------------------
const ts = createRequire(path.join(ROOT, "package.json"))("typescript");
const aliases = {
    "@plane": path.join(ROOT, "plane/ts/index.ts"),
    "@i18n": path.join(ROOT, "i18n/ts/index.ts"),
    "@layout": path.join(ROOT, "layout/ts/index.ts"),
};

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
globalThis.requestAnimationFrame = (cb) => {
    const id = setTimeout(() => cb(Date.now()), 0);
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

const origLog = console.log;
let verboseMode = CLI.verbose;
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
    Plane,
    PlayBack,
    Point,
    PropertySetting,
    ToolSelection,
    discoverInvariantProperties,
    evaluateTheoremGoals,
    extractTheoremGoals,
    generateRandomGraphProblemsAttempt,
    initRelations,
    initializePlaneServices,
    loadOperationsJSON,
} = await import("@plane");
const { View } = await import(pathToFileURL(path.join(ROOT, "plane/ts/ui/view.ts")).href);
const { makeSelectionDlg } = await import(pathToFileURL(path.join(ROOT, "plane/ts/interaction/selection_dialog.ts")).href);
const { LineKind } = await import(pathToFileURL(path.join(ROOT, "plane/ts/core/enums.ts")).href);
const {
    getParallelLines,
    isEqualAngle,
    isEqualLength,
    isPerpendicular,
} = await import(pathToFileURL(path.join(ROOT, "plane/ts/relations/relations.ts")).href);

initializePlaneServices();

function round4(n) {
    return Number(Number(n).toFixed(4));
}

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
    return {
        env,
        view,
        dispose() {
            env.dispose();
        },
    };
}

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
        default: {
            throw new Error(`Unsupported operation op: ${opData.op}`);
        }
    }
}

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

function findLineThroughPoints(env, p1, p2) {
    for (const sh of env.view.allRealShapes()) {
        if (!sh.visible || !(sh instanceof AbstractLine)) {
            continue;
        }
        if (sh.includesPoint(p1) && sh.includesPoint(p2)) {
            return sh;
        }
    }
    for (const sh of env.view.allRealShapes()) {
        if (!sh.visible || !(sh instanceof AbstractLine)) {
            continue;
        }
        const d1 = sh.distanceFromPoint ? sh.distanceFromPoint(p1.position) : Infinity;
        const d2 = sh.distanceFromPoint ? sh.distanceFromPoint(p2.position) : Infinity;
        if (d1 < 1e-3 && d2 < 1e-3) {
            return sh;
        }
    }
    return undefined;
}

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
    if (shape instanceof AbstractLine) {
        if (shape.pointB) {
            return shape.pointA.position.add(shape.pointB.position).mul(0.5);
        }
        return shape.pointA.position.add(shape.e.mul(0.5));
    }
    if (shape instanceof CircleArc) {
        const r = shape.radius();
        return shape.center.position.add(new Vec2(r, 0));
    }
    return new Vec2(0, 0);
}

// ---------------------------------------------------------------------------
// High-level construction helper (records valid sakuzu operations directly)
// ---------------------------------------------------------------------------
class DrawingSession {
    constructor(env, view) {
        this.env = env;
        this.view = view;
        this.ops = [];
        this.namedPoints = [];
    }

    newlyCreatedOf(shapesBefore, ctor) {
        const added = this.view.shapes.slice(shapesBefore).filter((s) => s instanceof ctor);
        return added[added.length - 1];
    }

    async point(x, y) {
        const before = this.view.shapes.length;
        await runOps(this.env, this.view, this.ops, [
            { op: "tool", name: "PointBuilder" },
            { op: "click", x: round4(x), y: round4(y) },
        ]);
        const pt = this.newlyCreatedOf(before, Point);
        if (!pt) {
            throw new Error("Failed to create Point");
        }
        this.namedPoints.push(pt);
        return pt;
    }

    async pointOnLine(line, t) {
        const before = this.view.shapes.length;
        let pos;
        if (line.pointB) {
            const p1 = line.pointA.position;
            const p2 = line.pointB.position;
            pos = p1.add(p2.sub(p1).mul(t));
        }
        else {
            pos = line.pointA.position.add(line.e.mul(t));
        }
        await runOps(this.env, this.view, this.ops, [
            { op: "tool", name: "PointBuilder" },
            { op: "click", x: round4(pos.x), y: round4(pos.y), shapeId: line.id },
        ]);
        const pt = this.newlyCreatedOf(before, Point);
        if (!pt) {
            throw new Error("Failed to create Point on line");
        }
        this.namedPoints.push(pt);
        return pt;
    }

    async pointOnCircle(circle, angleRad) {
        const before = this.view.shapes.length;
        const r = circle.radius();
        const pos = circle.center.position.add(new Vec2(Math.cos(angleRad) * r, Math.sin(angleRad) * r));
        await runOps(this.env, this.view, this.ops, [
            { op: "tool", name: "PointBuilder" },
            { op: "click", x: round4(pos.x), y: round4(pos.y), shapeId: circle.id },
        ]);
        const pt = this.newlyCreatedOf(before, Point);
        if (!pt) {
            throw new Error("Failed to create Point on circle");
        }
        this.namedPoints.push(pt);
        return pt;
    }

    async segment(p1, p2, asLine = false) {
        const existing = findLineThroughPoints(this.env, p1, p2);
        if (existing) {
            if (asLine) {
                await runOps(this.env, this.view, this.ops, [
                    { op: "property", id: existing.id, name: "lineKind", value: LineKind.line },
                ]);
            }
            return existing;
        }
        const before = this.view.shapes.length;
        await runOps(this.env, this.view, this.ops, [
            { op: "tool", name: "LineSegmentBuilder" },
            { op: "click", x: round4(p1.position.x), y: round4(p1.position.y), shapeId: p1.id },
            { op: "click", x: round4(p2.position.x), y: round4(p2.position.y), shapeId: p2.id },
        ]);
        const ln = this.newlyCreatedOf(before, AbstractLine);
        if (!ln) {
            throw new Error("Failed to create LineSegment");
        }
        if (asLine) {
            await runOps(this.env, this.view, this.ops, [
                { op: "property", id: ln.id, name: "lineKind", value: LineKind.line },
            ]);
        }
        return ln;
    }

    async parallelLine(line, pt) {
        const before = this.view.shapes.length;
        const lpos = clickPosForShape(line);
        await runOps(this.env, this.view, this.ops, [
            { op: "tool", name: "ParallelLineBuilder" },
            { op: "click", x: round4(lpos.x), y: round4(lpos.y), shapeId: line.id },
            { op: "click", x: round4(pt.position.x), y: round4(pt.position.y), shapeId: pt.id },
        ]);
        const ln = this.newlyCreatedOf(before, AbstractLine);
        if (!ln) {
            throw new Error("Failed to create ParallelLine");
        }
        return ln;
    }

    async perpendicularLine(line, ptOnLine) {
        const before = this.view.shapes.length;
        const lpos = clickPosForShape(line);
        await runOps(this.env, this.view, this.ops, [
            { op: "tool", name: "PerpendicularLineBuilder" },
            { op: "click", x: round4(lpos.x), y: round4(lpos.y), shapeId: line.id },
            { op: "click", x: round4(ptOnLine.position.x), y: round4(ptOnLine.position.y), shapeId: ptOnLine.id },
        ]);
        const ln = this.newlyCreatedOf(before, AbstractLine);
        if (!ln) {
            throw new Error("Failed to create PerpendicularLine");
        }
        return ln;
    }

    async circle(center, edgePt) {
        const before = this.view.shapes.length;
        await runOps(this.env, this.view, this.ops, [
            { op: "tool", name: "CircleByPointBuilder" },
            { op: "click", x: round4(center.position.x), y: round4(center.position.y), shapeId: center.id },
            { op: "click", x: round4(edgePt.position.x), y: round4(edgePt.position.y), shapeId: edgePt.id },
        ]);
        const circ = this.newlyCreatedOf(before, CircleArc);
        if (!circ) {
            throw new Error("Failed to create Circle");
        }
        return circ;
    }

    async intersection(s1, s2, excludePoints = []) {
        const before = this.view.shapes.length;
        const existingPts = this.view.allRealShapes().filter((s) => s instanceof Point);
        const p1 = clickPosForShape(s1);
        const p2 = clickPosForShape(s2);
        await runOps(this.env, this.view, this.ops, [
            { op: "tool", name: "IntersectionBuilder" },
            { op: "click", x: round4(p1.x), y: round4(p1.y), shapeId: s1.id },
            { op: "click", x: round4(p2.x), y: round4(p2.y), shapeId: s2.id },
        ]);
        const addedPts = [];
        for (const s of this.view.shapes.slice(before)) {
            if (s instanceof Point) {
                addedPts.push(s);
            }
            else {
                if (s.pointA instanceof Point) {
                    addedPts.push(s.pointA);
                }
                if (s.pointB instanceof Point) {
                    addedPts.push(s.pointB);
                }
            }
        }
        const finitePts = addedPts.filter((p) => Number.isFinite(p.position.x) && Number.isFinite(p.position.y));
        if (finitePts.length === 0) {
            throw new Error("Intersection produced no finite point");
        }
        let chosen = finitePts[0];
        if (excludePoints.length > 0 && finitePts.length > 1) {
            const away = finitePts.find(
                (cand) => excludePoints.every((ep) => ep.position.distance(cand.position) > 1e-2)
            );
            if (away) {
                chosen = away;
            }
        }
        else if (finitePts.length > 1) {
            const novel = finitePts.find(
                (cand) => !existingPts.some((ep) => ep.position.distance(cand.position) < 1e-2)
            );
            if (novel) {
                chosen = novel;
            }
        }
        this.namedPoints.push(chosen);
        return chosen;
    }

    async tryAngle(p1, vertex, p2) {
        let line1 = findLineThroughPoints(this.env, vertex, p1);
        let line2 = findLineThroughPoints(this.env, vertex, p2);
        if (!line1 || !line2 || line1 === line2) {
            return null;
        }
        const v1 = p1.position.sub(vertex.position);
        const v2 = p2.position.sub(vertex.position);
        const len1 = Math.hypot(v1.x, v1.y);
        const len2 = Math.hypot(v2.x, v2.y);
        if (len1 < 0.15 || len2 < 0.15) {
            return null;
        }
        const cross = v1.x * v2.y - v1.y * v2.x;
        const sinAbs = Math.abs(cross) / (len1 * len2);
        if (sinAbs < 0.12) {
            return null;
        }
        let pos1 = vertex.position.add(v1.mul(0.5));
        let pos2 = vertex.position.add(v2.mul(0.5));
        if (cross < 0) {
            [line1, line2] = [line2, line1];
            [pos1, pos2] = [pos2, pos1];
        }
        const before = this.view.shapes.length;
        await runOps(this.env, this.view, this.ops, [
            { op: "tool", name: "AngleBuilder" },
            { op: "click", x: round4(pos1.x), y: round4(pos1.y), shapeId: line1.id },
            { op: "click", x: round4(pos2.x), y: round4(pos2.y), shapeId: line2.id },
        ]);
        return this.newlyCreatedOf(before, Angle) || null;
    }

    async tryLength(p1, p2) {
        if (p1.position.distance(p2.position) < 0.25) {
            return null;
        }
        const before = this.view.shapes.length;
        await runOps(this.env, this.view, this.ops, [
            { op: "tool", name: "LengthSymbolBuilder" },
            { op: "click", x: round4(p1.position.x), y: round4(p1.position.y), shapeId: p1.id },
            { op: "click", x: round4(p2.position.x), y: round4(p2.position.y), shapeId: p2.id },
        ]);
        return this.newlyCreatedOf(before, LengthSymbol) || null;
    }

    checkGeometryQuality() {
        const pts = this.namedPoints;
        for (const p of pts) {
            const { x, y } = p.position;
            if (!Number.isFinite(x) || !Number.isFinite(y)) {
                return false;
            }
            if (Math.abs(x) > 5.2 || Math.abs(y) > 2.65) {
                return false;
            }
        }
        for (let i = 0; i < pts.length; i++) {
            for (let j = i + 1; j < pts.length; j++) {
                if (pts[i].position.distance(pts[j].position) < 0.28) {
                    return false;
                }
            }
        }
        return true;
    }
}

// ---------------------------------------------------------------------------
// 8 Procedural Construction Templates
// ---------------------------------------------------------------------------
function sampleTriangleVertices(rng) {
    const cx = randRange(rng, -0.6, 0.6);
    const cy = randRange(rng, -0.2, 0.2);
    const baseAngle = randRange(rng, -0.45, 0.45);
    const a1 = baseAngle + randRange(rng, 1.3, 1.9);
    const a2 = baseAngle + randRange(rng, 3.4, 4.1);
    const a3 = baseAngle + randRange(rng, 5.2, 5.9);
    const r1 = randRange(rng, 1.5, 2.3);
    const r2 = randRange(rng, 1.5, 2.3);
    const r3 = randRange(rng, 1.5, 2.3);
    return [
        [cx + Math.cos(a1) * r1, cy + Math.sin(a1) * r1 * 0.85],
        [cx + Math.cos(a2) * r2, cy + Math.sin(a2) * r2 * 0.85],
        [cx + Math.cos(a3) * r3, cy + Math.sin(a3) * r3 * 0.85],
    ];
}

async function buildTemplate(templateName, session, rng) {
    switch (templateName) {
        case "parallel_triangle_cut": {
            const [[ax, ay], [bx, by], [cx, cy]] = sampleTriangleVertices(rng);
            const A = await session.point(ax, ay);
            const B = await session.point(bx, by);
            const C = await session.point(cx, cy);
            const ab = await session.segment(A, B);
            const bc = await session.segment(B, C);
            const ac = await session.segment(A, C);
            const D = await session.pointOnLine(ab, randRange(rng, 0.35, 0.68));
            const parDE = await session.parallelLine(bc, D);
            const E = await session.intersection(parDE, ac);

            await session.tryAngle(A, D, E);
            await session.tryAngle(D, B, C);
            await session.tryAngle(A, E, D);
            await session.tryAngle(E, C, B);

            if (rng() < 0.55) {
                const parEF = await session.parallelLine(ab, E);
                const F = await session.intersection(parEF, bc);
                await session.tryAngle(E, F, C);
                await session.tryAngle(D, E, F);
                await session.tryLength(D, E);
                await session.tryLength(B, F);
                await session.tryLength(B, D);
                await session.tryLength(E, F);
            }
            return;
        }
        case "circle_inscribed_chords": {
            const ox = randRange(rng, -0.7, 0.7);
            const oy = randRange(rng, -0.25, 0.25);
            const r = randRange(rng, 1.3, 1.95);
            const base = randRange(rng, 0, Math.PI * 2);
            const O = await session.point(ox, oy);
            const A = await session.point(ox + Math.cos(base) * r, oy + Math.sin(base) * r);
            const c = await session.circle(O, A);
            const B = await session.pointOnCircle(c, base + randRange(rng, 0.85, 1.35));
            const C = await session.pointOnCircle(c, base + randRange(rng, 2.25, 3.05));
            const D = await session.pointOnCircle(c, base + randRange(rng, 4.1, 4.9));

            await session.segment(A, B);
            await session.segment(A, C);
            await session.segment(B, D);
            await session.segment(C, D);
            await session.segment(B, C);
            await session.segment(O, A);
            await session.segment(O, B);

            await session.tryAngle(B, A, C);
            await session.tryAngle(B, D, C);
            await session.tryAngle(O, A, B);
            await session.tryAngle(O, B, A);
            await session.tryLength(O, A);
            await session.tryLength(O, B);
            return;
        }
        case "circle_diameter_thales": {
            const ox = randRange(rng, -0.7, 0.7);
            const oy = randRange(rng, -0.25, 0.25);
            const r = randRange(rng, 1.3, 1.95);
            const base = randRange(rng, 0, Math.PI * 2);
            const O = await session.point(ox, oy);
            const A = await session.point(ox + Math.cos(base) * r, oy + Math.sin(base) * r);
            const c = await session.circle(O, A);
            const diamLine = await session.segment(O, A, true);
            const B = await session.intersection(diamLine, c, [A]);
            const C = await session.pointOnCircle(c, base + randRange(rng, 0.65, 2.45));
            const D = await session.pointOnCircle(c, base - randRange(rng, 0.75, 2.35));

            await session.segment(A, C);
            await session.segment(B, C);
            await session.segment(A, D);
            await session.segment(B, D);
            await session.segment(C, D);

            await session.tryAngle(A, C, B);
            await session.tryAngle(A, D, B);
            await session.tryAngle(C, A, D);
            await session.tryAngle(C, B, D);
            await session.tryAngle(A, C, D);
            await session.tryAngle(A, B, D);
            return;
        }
        case "parallelogram_diagonals": {
            const ax = randRange(rng, -2.5, -1.0);
            const ay = randRange(rng, -1.2, -0.2);
            const bx = ax + randRange(rng, 1.8, 3.0);
            const by = ay + randRange(rng, -0.45, 0.45);
            const cx = bx + randRange(rng, -0.9, 0.9);
            const cy = by + randRange(rng, 1.2, 1.9);
            const A = await session.point(ax, ay);
            const B = await session.point(bx, by);
            const C = await session.point(cx, cy);
            const ab = await session.segment(A, B);
            const bc = await session.segment(B, C);
            const cdLine = await session.parallelLine(ab, C);
            const adLine = await session.parallelLine(bc, A);
            const D = await session.intersection(cdLine, adLine);
            const ac = await session.segment(A, C);
            const bd = await session.segment(B, D);
            const M = await session.intersection(ac, bd);

            await session.tryAngle(B, A, D);
            await session.tryAngle(B, C, D);
            await session.tryAngle(B, A, C);
            await session.tryAngle(A, C, D);
            await session.tryAngle(A, B, D);
            await session.tryAngle(C, D, B);
            await session.tryLength(A, B);
            await session.tryLength(C, D);
            await session.tryLength(B, C);
            await session.tryLength(A, D);
            await session.tryLength(A, M);
            await session.tryLength(C, M);
            return;
        }
        case "two_circles_kite": {
            const cx = randRange(rng, -0.4, 0.4);
            const cy = randRange(rng, -0.2, 0.2);
            const tilt = randRange(rng, -0.5, 0.5);
            const halfDist = randRange(rng, 0.9, 1.35);
            const dx = Math.cos(tilt) * halfDist;
            const dy = Math.sin(tilt) * halfDist;
            const O1 = await session.point(cx - dx, cy - dy);
            const O2 = await session.point(cx + dx, cy + dy);
            const offAlong = randRange(rng, -0.35, 0.35);
            const offPerp = randRange(rng, 0.95, 1.55);
            const ax = cx + Math.cos(tilt) * offAlong - Math.sin(tilt) * offPerp;
            const ay = cy + Math.sin(tilt) * offAlong + Math.cos(tilt) * offPerp;
            const A = await session.point(ax, ay);

            const c1 = await session.circle(O1, A);
            const c2 = await session.circle(O2, A);
            const B = await session.intersection(c1, c2, [A]);
            const centerLine = await session.segment(O1, O2, true);
            const commonChord = await session.segment(A, B);
            const M = await session.intersection(centerLine, commonChord);
            await session.segment(O1, A);
            await session.segment(O1, B);
            await session.segment(O2, A);
            await session.segment(O2, B);

            await session.tryAngle(A, M, O1);
            await session.tryAngle(O1, A, O2);
            await session.tryAngle(O1, B, O2);
            await session.tryAngle(O1, A, B);
            await session.tryAngle(O1, B, A);
            await session.tryLength(A, M);
            await session.tryLength(B, M);
            await session.tryLength(O1, A);
            await session.tryLength(O1, B);
            return;
        }
        case "circle_tangent_chord": {
            const ox = randRange(rng, -0.6, 0.6);
            const oy = randRange(rng, -0.2, 0.2);
            const r = randRange(rng, 1.25, 1.85);
            const base = randRange(rng, 0, Math.PI * 2);
            const O = await session.point(ox, oy);
            const A = await session.point(ox + Math.cos(base) * r, oy + Math.sin(base) * r);
            const c = await session.circle(O, A);
            const radOA = await session.segment(O, A);
            const tanLine = await session.perpendicularLine(radOA, A);
            const T1 = await session.pointOnLine(tanLine, randRange(rng, 1.1, 1.7));
            const T2 = await session.pointOnLine(tanLine, -randRange(rng, 1.1, 1.7));
            const B = await session.pointOnCircle(c, base + randRange(rng, 1.1, 2.0));
            const C = await session.pointOnCircle(c, base + randRange(rng, 3.1, 4.5));

            await session.segment(A, B);
            await session.segment(B, C);
            await session.segment(C, A);

            await session.tryAngle(T1, A, B);
            await session.tryAngle(T2, A, B);
            await session.tryAngle(A, C, B);
            await session.tryAngle(T1, A, C);
            await session.tryAngle(T2, A, C);
            await session.tryAngle(A, B, C);
            return;
        }
        case "circle_two_diameters_rectangle": {
            const ox = randRange(rng, -0.6, 0.6);
            const oy = randRange(rng, -0.2, 0.2);
            const r = randRange(rng, 1.35, 1.95);
            const base = randRange(rng, 0, Math.PI * 2);
            const O = await session.point(ox, oy);
            const A = await session.point(ox + Math.cos(base) * r, oy + Math.sin(base) * r);
            const c = await session.circle(O, A);
            const diam1 = await session.segment(O, A, true);
            const B = await session.intersection(diam1, c, [A]);
            const C = await session.pointOnCircle(c, base + randRange(rng, 0.75, 2.25));
            const diam2 = await session.segment(O, C, true);
            const D = await session.intersection(diam2, c, [C]);

            await session.segment(A, C);
            await session.segment(C, B);
            await session.segment(B, D);
            await session.segment(D, A);

            await session.tryAngle(A, C, B);
            await session.tryAngle(C, B, D);
            await session.tryAngle(O, A, C);
            await session.tryAngle(O, C, A);
            await session.tryAngle(O, B, D);
            await session.tryLength(A, C);
            await session.tryLength(B, D);
            await session.tryLength(A, D);
            await session.tryLength(B, C);
            return;
        }
        case "circle_parallel_chord_trapezoid": {
            const ox = randRange(rng, -0.6, 0.6);
            const oy = randRange(rng, -0.2, 0.2);
            const r = randRange(rng, 1.35, 1.95);
            const base = randRange(rng, 0, Math.PI * 2);
            const O = await session.point(ox, oy);
            const A = await session.point(ox + Math.cos(base) * r, oy + Math.sin(base) * r);
            const c = await session.circle(O, A);
            const B = await session.pointOnCircle(c, base + randRange(rng, 0.9, 1.55));
            const C = await session.pointOnCircle(c, base + randRange(rng, 2.25, 2.85));
            const chordAB = await session.segment(A, B);
            const parCD = await session.parallelLine(chordAB, C);
            const D = await session.intersection(parCD, c, [C]);

            await session.segment(A, D);
            await session.segment(B, C);
            const diagAC = await session.segment(A, C);
            const diagBD = await session.segment(B, D);
            const P = await session.intersection(diagAC, diagBD);

            await session.tryAngle(D, A, B);
            await session.tryAngle(C, B, A);
            await session.tryAngle(C, A, B);
            await session.tryAngle(D, B, A);
            await session.tryLength(A, D);
            await session.tryLength(B, C);
            await session.tryLength(A, C);
            await session.tryLength(B, D);
            await session.tryLength(P, A);
            await session.tryLength(P, B);
            return;
        }
        case "hard_cyclic_exterior_angle": {
            const ox = randRange(rng, -0.8, 0.3);
            const oy = randRange(rng, -0.25, 0.25);
            const r = randRange(rng, 1.25, 1.75);
            const base = randRange(rng, 0, Math.PI * 2);
            const O = await session.point(ox, oy);
            const A = await session.point(ox + Math.cos(base) * r, oy + Math.sin(base) * r);
            const c = await session.circle(O, A);
            const B = await session.pointOnCircle(c, base + randRange(rng, 0.85, 1.45));
            const C = await session.pointOnCircle(c, base + randRange(rng, 2.25, 3.05));
            const D = await session.pointOnCircle(c, base + randRange(rng, 3.85, 4.75));

            const lineAB = await session.segment(A, B, true);
            const E = await session.pointOnLine(lineAB, randRange(rng, 1.35, 1.75));
            await session.segment(B, C);
            await session.segment(C, D);
            await session.segment(D, A);
            await session.segment(A, C);
            await session.segment(B, D);

            await session.tryAngle(A, D, C);
            await session.tryAngle(C, B, E);
            await session.tryAngle(B, A, C);
            await session.tryAngle(B, D, C);
            await session.tryAngle(A, D, B);
            await session.tryAngle(A, C, B);
            return;
        }
        case "hard_diameter_tangent_parallel": {
            const ox = randRange(rng, -0.6, 0.6);
            const oy = randRange(rng, -0.2, 0.2);
            const r = randRange(rng, 1.25, 1.75);
            const base = randRange(rng, 0, Math.PI * 2);
            const O = await session.point(ox, oy);
            const A = await session.point(ox + Math.cos(base) * r, oy + Math.sin(base) * r);
            const c = await session.circle(O, A);
            const diamAB = await session.segment(O, A, true);
            const B = await session.intersection(diamAB, c, [A]);
            const C = await session.pointOnCircle(c, base + randRange(rng, 0.55, 1.15));

            const radOC = await session.segment(O, C);
            const tanC = await session.perpendicularLine(radOC, C);
            const T1 = await session.pointOnLine(tanC, randRange(rng, 0.9, 1.45));
            const T2 = await session.pointOnLine(tanC, -randRange(rng, 0.9, 1.45));
            const parO = await session.parallelLine(tanC, O);
            const D = await session.intersection(parO, c);

            await session.segment(A, C);
            await session.segment(B, C);
            await session.segment(C, D);

            await session.tryAngle(A, C, B);
            await session.tryAngle(C, O, D);
            await session.tryAngle(T1, C, A);
            await session.tryAngle(T2, C, A);
            await session.tryAngle(T1, C, B);
            await session.tryAngle(T2, C, B);
            await session.tryAngle(C, A, B);
            await session.tryAngle(C, B, A);
            await session.tryAngle(O, C, D);
            await session.tryAngle(O, D, C);
            await session.tryLength(O, C);
            await session.tryLength(O, D);
            await session.tryLength(O, A);
            return;
        }
        case "hard_double_parallelogram_chain": {
            const cx = randRange(rng, -0.7, 0.2);
            const cy = randRange(rng, -0.2, 0.2);
            const baseAngle = randRange(rng, -0.35, 0.35);
            const a1 = baseAngle + randRange(rng, 1.35, 1.85);
            const a2 = baseAngle + randRange(rng, 3.45, 4.0);
            const a3 = baseAngle + randRange(rng, 5.25, 5.85);
            const r1 = randRange(rng, 1.25, 1.65);
            const r2 = randRange(rng, 1.25, 1.65);
            const r3 = randRange(rng, 1.25, 1.65);

            const A = await session.point(cx + Math.cos(a1) * r1, cy + Math.sin(a1) * r1 * 0.85);
            const B = await session.point(cx + Math.cos(a2) * r2, cy + Math.sin(a2) * r2 * 0.85);
            const C = await session.point(cx + Math.cos(a3) * r3, cy + Math.sin(a3) * r3 * 0.85);
            const ab = await session.segment(A, B);
            const bc = await session.segment(B, C);
            const ac = await session.segment(A, C);

            const D = await session.pointOnLine(ab, randRange(rng, 0.38, 0.64));
            const parDE = await session.parallelLine(bc, D);
            const E = await session.intersection(parDE, ac);
            const parEF = await session.parallelLine(ab, E);
            const F = await session.intersection(parEF, bc);
            const parCG = await session.parallelLine(ab, C);
            const G = await session.intersection(parCG, parDE);

            await session.tryAngle(A, D, E);
            await session.tryAngle(D, B, C);
            await session.tryAngle(E, F, C);
            await session.tryAngle(E, G, C);
            await session.tryAngle(D, E, F);
            await session.tryAngle(F, E, G);
            await session.tryLength(B, D);
            await session.tryLength(E, F);
            await session.tryLength(C, G);
            await session.tryLength(D, E);
            await session.tryLength(B, F);
            await session.tryLength(E, G);
            await session.tryLength(F, C);
            return;
        }
        default: {
            throw new Error(`Unknown template: ${templateName}`);
        }
    }
}

// ---------------------------------------------------------------------------
// Non-triviality filter, goal-marker construction & clean round-trip verify
// ---------------------------------------------------------------------------
function isAlreadyEstablished(env, candidate) {
    switch (candidate.kind) {
        case "equal_angle": {
            const { angleA, angleB } = candidate;
            return angleA === angleB || isEqualAngle(env, angleA, angleB);
        }
        case "right_angle": {
            const { angle } = candidate;
            return angle.isRightAngle()
                || env.relations.rightAngles.has(angle)
                || isPerpendicular(env, angle.lineA, angle.lineB);
        }
        case "equal_length": {
            const { itemA, itemB } = candidate;
            if (!(itemA instanceof LengthSymbol) || !(itemB instanceof LengthSymbol)) {
                return true;
            }
            return itemA === itemB || isEqualLength(env, itemA, itemB);
        }
        case "parallel": {
            const { lineA, lineB } = candidate;
            return lineA === lineB || getParallelLines(env, lineA)?.has(lineB) === true;
        }
        case "perpendicular": {
            const { lineA, lineB } = candidate;
            return lineA === lineB || isPerpendicular(env, lineA, lineB);
        }
        default: {
            return true;
        }
    }
}

function scoreCandidate(candidate) {
    // 対頂角や自明寄りの関係より、異なる頂点間の等角・直角・等長・平行・垂直を優先する
    switch (candidate.kind) {
        case "right_angle":
            return 30;
        case "parallel":
            return 28;
        case "perpendicular":
            return 26;
        case "equal_length":
            return 24;
        case "equal_angle": {
            const sameVertex = candidate.angleA.intersection === candidate.angleB.intersection;
            return sameVertex ? 8 : 22;
        }
        default:
            return 0;
    }
}

function buildGoalMarkerOps(candidate) {
    switch (candidate.kind) {
        case "equal_angle": {
            const pa = clickPosForShape(candidate.angleA);
            const pb = clickPosForShape(candidate.angleB);
            return {
                ops: [
                    { op: "tool", name: "EqualityConstraintBuilder" },
                    { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: candidate.angleA.id },
                    { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: candidate.angleB.id },
                ],
                conclusionIds: [candidate.angleA.id, candidate.angleB.id],
                sig: `ea:${[candidate.angleA.id, candidate.angleB.id].sort().join(":")}`,
            };
        }
        case "equal_length": {
            const pa = clickPosForShape(candidate.itemA);
            const pb = clickPosForShape(candidate.itemB);
            return {
                ops: [
                    { op: "tool", name: "EqualityConstraintBuilder" },
                    { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: candidate.itemA.id },
                    { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: candidate.itemB.id },
                ],
                conclusionIds: [candidate.itemA.id, candidate.itemB.id],
                sig: `el:${[candidate.itemA.id, candidate.itemB.id].sort().join(":")}`,
            };
        }
        case "parallel": {
            const pa = clickPosForShape(candidate.lineA);
            const pb = clickPosForShape(candidate.lineB);
            return {
                ops: [
                    { op: "tool", name: "ParallelConstraintBuilder" },
                    { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: candidate.lineA.id },
                    { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: candidate.lineB.id },
                ],
                conclusionIds: [candidate.lineA.id, candidate.lineB.id],
                sig: `par:${[candidate.lineA.id, candidate.lineB.id].sort().join(":")}`,
            };
        }
        case "perpendicular": {
            const pa = clickPosForShape(candidate.lineA);
            const pb = clickPosForShape(candidate.lineB);
            return {
                ops: [
                    { op: "tool", name: "PerpendicularConstraintBuilder" },
                    { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: candidate.lineA.id },
                    { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: candidate.lineB.id },
                ],
                conclusionIds: [candidate.lineA.id, candidate.lineB.id],
                sig: `perp:${[candidate.lineA.id, candidate.lineB.id].sort().join(":")}`,
            };
        }
        case "right_angle": {
            const { angle } = candidate;
            const pa = clickPosForShape(angle.lineA);
            const pb = clickPosForShape(angle.lineB);
            return {
                ops: [
                    { op: "tool", name: "PerpendicularConstraintBuilder" },
                    { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: angle.lineA.id },
                    { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: angle.lineB.id },
                ],
                conclusionIds: [angle.id],
                sig: `ra:${angle.id}`,
            };
        }
        default: {
            throw new Error(`Unsupported candidate kind: ${candidate.kind}`);
        }
    }
}

async function verifyProblemJson(drawingJson, expectedKind) {
    const startHandle = await createHeadlessEnv();
    const endHandle = await createHeadlessEnv();
    try {
        const startIdx = drawingJson.theoremStartIndex;
        const concIds = drawingJson.theoremConclusionShapeIds;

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
            return false;
        }
        if (!goalSet.goals.some((g) => g.kind === expectedKind)) {
            return false;
        }
        const startEval = evaluateTheoremGoals(startHandle.env, goalSet);
        if (startEval.completed) {
            return false;
        }
        const endEval = evaluateTheoremGoals(endHandle.env, goalSet);
        return endEval.completed;
    }
    finally {
        startHandle.dispose();
        endHandle.dispose();
    }
}

async function runSingleAttempt(params) {
    if (params.attemptMode === "random-graph") {
        return generateRandomGraphProblemsAttempt({
            createEnv: createHeadlessEnv,
            attemptSeed: params.attemptSeed,
            difficulty: params.difficulty,
            kinds: params.kinds,
            trials: params.trials,
            ratio: params.ratio,
            maxPerConstruction: params.maxPerConstruction,
        });
    }
    const {
        attemptSeed,
        template,
        difficulty,
        kinds,
        trials,
        ratio,
        maxPerConstruction,
    } = params;
    const allowedKinds = new Set(kinds);
    const rng = createRng(attemptSeed);
    const handle = await createHeadlessEnv();
    try {
        const session = new DrawingSession(handle.env, handle.view);
        await buildTemplate(template, session, rng);
        if (!session.checkGeometryQuality()) {
            return { ok: false, error: "geometry out of bounds or degenerate" };
        }

        const theoremStartIndex = session.ops.length;
        const results = discoverInvariantProperties(handle.env, {
            trials,
            ratio,
            seed: (attemptSeed ^ 0x9e3779b9) >>> 0,
            includeSegments: false,
            includeLengthRatio: false,
        });

        const minValidTrials = Math.max(2, Math.floor(trials / 2));
        const filtered = results.filter((res) => {
            if (!res.invariant || res.validTrials < minValidTrials) {
                return false;
            }
            if (!allowedKinds.has(res.candidate.kind)) {
                return false;
            }
            return !isAlreadyEstablished(handle.env, res.candidate);
        });

        if (filtered.length === 0) {
            return { ok: false, error: "no non-trivial invariant property discovered" };
        }

        // 優先度順＋同順位内シャッフルで候補を並べる
        const ranked = filtered
            .map((res) => ({
                res,
                priority: scoreCandidate(res.candidate) + rng() * 0.5,
            }))
            .sort((a, b) => b.priority - a.priority);

        // 同一作図からは異なる性質種別を優先して検証する
        const chosenByKind = [];
        const pickedKinds = new Set();
        for (const entry of ranked) {
            if (!pickedKinds.has(entry.res.candidate.kind)) {
                pickedKinds.add(entry.res.candidate.kind);
                chosenByKind.push(entry);
            }
        }
        for (const entry of ranked) {
            if (!chosenByKind.includes(entry)) {
                chosenByKind.push(entry);
            }
        }

        const problems = [];
        const targetVerify = Math.max(maxPerConstruction, pickedKinds.size);
        const maxVerify = Math.min(chosenByKind.length, Math.max(targetVerify * 2, 5));
        let verifiedAttempts = 0;
        const verifiedKinds = new Set();
        for (const entry of chosenByKind) {
            if (problems.length >= targetVerify || verifiedAttempts >= maxVerify) {
                break;
            }
            // 各性質種別から最低1問ずつ検証してコーディネータ側で均等選択できるようにする
            if (verifiedKinds.has(entry.res.candidate.kind) && problems.length >= maxPerConstruction) {
                continue;
            }
            verifiedAttempts++;
            const marker = buildGoalMarkerOps(entry.res.candidate);
            const drawingJson = {
                version: 3,
                operations: session.ops.concat(marker.ops),
                theoremStartIndex,
                theoremConclusionShapeIds: marker.conclusionIds,
                autoGenerated: {
                    template,
                    propertyKind: entry.res.candidate.kind,
                    difficulty,
                    seed: attemptSeed,
                    validTrials: entry.res.validTrials,
                    passedTrials: entry.res.passedTrials,
                },
            };
            const valid = await verifyProblemJson(drawingJson, entry.res.candidate.kind);
            if (!valid) {
                continue;
            }
            verifiedKinds.add(entry.res.candidate.kind);
            problems.push({
                template,
                difficulty,
                propertyKind: entry.res.candidate.kind,
                priority: entry.priority,
                validTrials: entry.res.validTrials,
                passedTrials: entry.res.passedTrials,
                dedupKey: `${attemptSeed}:${marker.sig}`,
                drawingJson,
            });
        }

        if (problems.length === 0) {
            return { ok: false, error: "candidates failed round-trip goal verification" };
        }
        return { ok: true, problems };
    }
    catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    finally {
        handle.dispose();
    }
}

// ---------------------------------------------------------------------------
// Worker or Single-process Main Loop
// ---------------------------------------------------------------------------
if (CLI.worker) {
    process.on("message", async (msg) => {
        if (!msg || typeof msg !== "object") {
            return;
        }
        if (msg.type === "exit") {
            process.exit(0);
        }
        if (msg.type === "attempt") {
            const res = await runSingleAttempt(msg);
            process.send({
                type: "result",
                attemptIndex: msg.attemptIndex,
                template: msg.template,
                ...res,
            });
        }
    });
    process.send({ type: "ready" });
}
else {
    const templates = getEligibleTemplates(CLI.difficulty);
    const accepted = [];
    const seenKeys = new Set();
    const kindCounts = new Map();
    let attemptsDone = 0;

    for (let attemptIndex = 0; attemptIndex < CLI.maxAttempts && accepted.length < CLI.count; attemptIndex++) {
        attemptsDone++;
        const plan = resolveAttemptPlan(CLI, templates, attemptIndex);
        const res = await runSingleAttempt({
            attemptSeed: plan.attemptSeed,
            attemptMode: plan.attemptMode,
            template: plan.template,
            difficulty: plan.difficulty,
            kinds: CLI.kinds,
            trials: CLI.trials,
            ratio: CLI.ratio,
            maxPerConstruction: CLI.maxPerConstruction,
        });
        if (!res.ok) {
            if (CLI.verbose && res.error) {
                origLog(`[skip attempt #${attemptIndex}] ${plan.template}: ${res.error}`);
            }
            continue;
        }
        const ordered = res.problems.slice().sort((a, b) => {
            const ca = kindCounts.get(a.propertyKind) || 0;
            const cb = kindCounts.get(b.propertyKind) || 0;
            if (ca !== cb) {
                return ca - cb;
            }
            return b.priority - a.priority;
        });
        let addedFromThis = 0;
        for (const item of ordered) {
            if (accepted.length >= CLI.count || addedFromThis >= CLI.maxPerConstruction) {
                break;
            }
            if (seenKeys.has(item.dedupKey)) {
                continue;
            }
            seenKeys.add(item.dedupKey);
            accepted.push(item);
            addedFromThis++;
            kindCounts.set(item.propertyKind, (kindCounts.get(item.propertyKind) || 0) + 1);
            const relPath = writeAcceptedProblem(CLI.outputDir, accepted.length, item, CLI.dryRun);
            origLog(
                `[GEN ${formatIndex(accepted.length)}/${formatIndex(CLI.count)}] `
                + `${item.template} | kind=${item.propertyKind} | ops=${item.drawingJson.operations.length} `
                + `(start=${item.drawingJson.theoremStartIndex}) | trials=${item.passedTrials}/${item.validTrials}`
                + (CLI.dryRun ? " [dry-run]" : ` -> ${relPath}`)
            );
        }
    }

    console.log = origLog;
    printSummary(accepted, attemptsDone, CLI, 1);
    process.exit(accepted.length > 0 ? 0 : 1);
}
