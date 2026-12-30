#!/usr/bin/env node
/**
 * @file tools/generate_self_problems.mjs
 * @brief ランダム結合グラフ作図＋不変性質発見（Phase R3: 旧11固定テンプレート撤廃・共通ヘッドレスローダ化）により
 *        自律的に幾何証明問題 JSON を生成する並列 CLI。
 *
 * Usage:
 *   node tools/generate_self_problems.mjs --count 20 --output-dir public/exercises_auto --seed 42
 *   node tools/generate_self_problems.mjs --count 10 --difficulty medium --dry-run --jobs 4
 */
import { fork } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

function printUsage() {
    console.log(
        "Usage: node tools/generate_self_problems.mjs [options]\n"
        + "  --mode <mode>              random-graph（互換のため template / hybrid も受理し random-graph として実行）\n"
        + "  --count <N>                生成する問題数（既定: 20）\n"
        + "  --output-dir <dir>         出力先ディレクトリ（既定: public/exercises_auto）\n"
        + "  --seed <int>               乱数シード（既定: 42）\n"
        + "  --max-attempts <N>         最大試行回数（既定: count * 24）\n"
        + "  --difficulty <mode>        small | medium | large | easy | hard | mixed（既定: mixed）\n"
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
    let mode = "random-graph";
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
        mode: "random-graph",
        count,
        outputDir,
        seed,
        maxAttempts: maxAttempts ?? Math.max(count * 24, 24),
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

function mapDifficultyForRandomGraph(difficulty) {
    if (difficulty === "easy") {
        return "small";
    }
    if (difficulty === "hard") {
        return "large";
    }
    return difficulty;
}

function resolveAttemptPlan(cli, attemptIndex) {
    const attemptSeed = (cli.seed * 10007 + attemptIndex * 7919 + 17) >>> 0;
    const rgDiff = mapDifficultyForRandomGraph(cli.difficulty);
    return {
        attemptIndex,
        attemptSeed,
        template: `random_${rgDiff}`,
        difficulty: rgDiff,
    };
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
            const plan = resolveAttemptPlan(cli, nextAttempt++);
            child.send({
                type: "attempt",
                attemptIndex: plan.attemptIndex,
                attemptSeed: plan.attemptSeed,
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
    const defaultJobs = Math.min(6, Math.max(1, os.cpus().length - 1));
    const effectiveJobs = CLI.jobs !== null ? CLI.jobs : defaultJobs;
    if (CLI.count > 1 && effectiveJobs > 1) {
        await runParallelCoordinator(CLI, effectiveJobs);
    }
}

const { loadPlaneRuntime, createHeadlessEnv } = await import("./headless_plane_loader.mjs");
const runtime = await loadPlaneRuntime({ verbose: CLI.verbose });
const { generateRandomGraphProblemsAttempt } = runtime.plane;
const DRAWINGS_DIR = path.join(ROOT, "public/drawings");

async function runSingleAttempt(params) {
    return generateRandomGraphProblemsAttempt({
        createEnv: () => createHeadlessEnv(runtime, DRAWINGS_DIR),
        attemptSeed: params.attemptSeed,
        difficulty: params.difficulty,
        kinds: params.kinds,
        trials: params.trials,
        ratio: params.ratio,
        maxPerConstruction: params.maxPerConstruction,
    });
}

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
    const accepted = [];
    const seenKeys = new Set();
    const kindCounts = new Map();
    let attemptsDone = 0;

    for (let attemptIndex = 0; attemptIndex < CLI.maxAttempts && accepted.length < CLI.count; attemptIndex++) {
        attemptsDone++;
        const plan = resolveAttemptPlan(CLI, attemptIndex);
        const res = await runSingleAttempt({
            attemptSeed: plan.attemptSeed,
            template: plan.template,
            difficulty: plan.difficulty,
            kinds: CLI.kinds,
            trials: CLI.trials,
            ratio: CLI.ratio,
            maxPerConstruction: CLI.maxPerConstruction,
        });
        if (!res.ok) {
            if (CLI.verbose && res.error) {
                runtime.origLog(`[skip attempt #${attemptIndex}] ${plan.template}: ${res.error}`);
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
            runtime.origLog(
                `[GEN ${formatIndex(accepted.length)}/${formatIndex(CLI.count)}] `
                + `${item.template} | kind=${item.propertyKind} | ops=${item.drawingJson.operations.length} `
                + `(start=${item.drawingJson.theoremStartIndex}) | trials=${item.passedTrials}/${item.validTrials}`
                + (CLI.dryRun ? " [dry-run]" : ` -> ${relPath}`)
            );
        }
    }

    printSummary(accepted, attemptsDone, CLI, 1);
    process.exit(accepted.length > 0 ? 0 : 1);
}
