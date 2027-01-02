#!/usr/bin/env node
/**
 * @file src/mjs/verify_theorem_dag.mjs
 * @brief 公理分離・定理依存DAG（循環証明ゼロ）・全件往復目標達成を一括検証し、theorem_dag.jsonを出力する。
 * @details
 * 使い方:
 *   node src/mjs/verify_theorem_dag.mjs --check-goals
 *
 * コマンドラインオプション:
 *   --drawings-dir <dir>   公理・定理ディレクトリ（既定: public/drawings。配下の 00_axioms/ を公理として扱う）
 *   --exercises-dir <dir>  演習問題ディレクトリ（既定: public/exercises）
 *   --export-dag <file>    探索時の循環証明防止フィルタに使う theorem_dag.json の出力先（既定: work/theorem_dag.json）
 *   --no-export-dag        theorem_dag.json の書き出しを省略する
 *   --check-goals          ヘッドレス再生で全問題の「仮定終了時に未完了／証明終了時に達成」を往復検証する
 *   --verbose              各定理・演習の詳細ログを表示する
 *
 * 出力ファイルフォーマット（--export-dag で生成される theorem_dag.json）:
 *   {
 *     "generatedAt": "2027-01-01T00:00:00.000Z",          // 生成時刻（UTC ISO 8601）
 *     "axiomCount": 10,                                    // 公理件数（00_axioms/ 配下）
 *     "theoremCount": 36,                                  // 定理件数（00_axioms/ 以外）
 *     "isDag": true,                                       // 依存グラフが非巡回（循環証明ゼロ）なら true
 *     "axioms": ["00_axioms/...", ...],                    // 公理相対パス一覧（昇順）
 *     "topologicalOrder": ["00_axioms/...", ...],          // 依存元から依存先へのトポロジカル順配列
 *     "dependencies": {                                    // 各定理が証明内で直接適用している公理・定理の相対パス一覧
 *       "<theoremRelPath>": ["<depRelPath>", ...]
 *     },
 *     "allowedCandidatesByTheorem": {                      // 各定理の探索時に循環辺を生まない適用候補一覧
 *       "<theoremRelPath>": ["<candidateRelPath>", ...]
 *     }
 *   }
 *
 * サマリー出力の意味:
 *   例: [OK] DAG check summary: axioms=10, theorems=36, exercises=290, isDag=true, goalCheck=336/336, errors=0
 *   - [OK] / [FAIL] : 正常終了かどうか（errors=0 かつ isDag=true なら [OK]、1件でもエラーがあれば [FAIL] で終了コード 1）
 *   - axioms        : 00_axioms/ 配下で検出された公理 JSON 件数
 *   - theorems      : 00_axioms/ 以外の public/drawings/ 配下の定理 JSON 件数
 *   - exercises     : public/exercises/ 配下の演習問題 JSON 件数
 *   - isDag         : 依存グラフに循環証明（閉路）が存在しない場合 true
 *   - goalCheck     : (--check-goals 指定時のみ) 仮定未完了・完了達成の往復検証を通過した件数 / 対象件数
 *   - errors        : 検出されたエラー総数（0 であれば正常）
 */
import fs from "node:fs";
import path from "node:path";
import { collectJsonFiles, loadPlaneRuntime, replayDrawingData, ROOT_DIR } from "./headless_plane_loader.mjs";

/**
 * @brief コマンドライン引数を解析する。
 * @param {string[]} argv 引数配列。
 * @return {{ drawingsDir: string, exercisesDir: string, exportDag: string | null, checkGoals: boolean, verbose: boolean }} 解析結果。
 */
function parseArgs(argv) {
    let drawingsDir = path.join(ROOT_DIR, "public/drawings");
    let exercisesDir = path.join(ROOT_DIR, "public/exercises");
    let exportDag = path.join(ROOT_DIR, "work/theorem_dag.json");
    let checkGoals = false;
    let verbose = false;

    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === "--drawings-dir" && argv[i + 1]) {
            drawingsDir = path.resolve(argv[++i]);
        }
        else if (a === "--exercises-dir" && argv[i + 1]) {
            exercisesDir = path.resolve(argv[++i]);
        }
        else if (a === "--export-dag" && argv[i + 1]) {
            exportDag = path.resolve(argv[++i]);
        }
        else if (a === "--no-export-dag") {
            exportDag = null;
        }
        else if (a === "--check-goals") {
            checkGoals = true;
        }
        else if (a === "--verbose") {
            verbose = true;
        }
        else if (a === "--help" || a === "-h") {
            console.log(
                "Usage: node src/mjs/verify_theorem_dag.mjs [options]\n"
                + "  --drawings-dir <dir>   定理・公理ディレクトリ（既定: public/drawings）\n"
                + "  --exercises-dir <dir>  演習問題ディレクトリ（既定: public/exercises）\n"
                + "  --export-dag <file>    定理依存DAG JSONの出力先（既定: work/theorem_dag.json）\n"
                + "  --no-export-dag        定理依存DAG JSONを書き出さない\n"
                + "  --check-goals          ヘッドレス再生で全問題の仮定未完了・完了達成を検証\n"
                + "  --verbose              詳細ログを表示"
            );
            process.exit(0);
        }
    }

    return { drawingsDir, exercisesDir, exportDag, checkGoals, verbose };
}

/**
 * @brief 絶対パスを基準ディレクトリからのPOSIX相対パスへ変換する。
 * @param {string} rootDir 基準ディレクトリ。
 * @param {string} absPath 変換対象の絶対パス。
 * @return {string} スラッシュ区切りの相対パス。
 */
function toPosixRel(rootDir, absPath) {
    return path.relative(rootDir, absPath).split(path.sep).join("/");
}

/**
 * @brief 有向依存グラフに対してカーンのアルゴリズムでトポロジカルソートを行い、循環を検出する。
 * @param {string[]} nodes ノードID一覧。
 * @param {Map<string, Set<string>>} deps node -> 依存先定理集合。
 * @return {{ isDag: boolean, order: string[], cycleNodes: string[] }} 検証結果。
 */
function topologicalSort(nodes, deps) {
    const inDegree = new Map();
    const dependents = new Map();
    for (const n of nodes) {
        inDegree.set(n, 0);
        dependents.set(n, new Set());
    }
    for (const [node, depSet] of deps.entries()) {
        for (const dep of depSet) {
            if (!inDegree.has(dep)) {
                continue;
            }
            inDegree.set(node, (inDegree.get(node) ?? 0) + 1);
            dependents.get(dep).add(node);
        }
    }

    const queue = nodes.filter((n) => inDegree.get(n) === 0).sort();
    const order = [];
    while (queue.length > 0) {
        const cur = queue.shift();
        order.push(cur);
        for (const nxt of dependents.get(cur) ?? []) {
            const deg = (inDegree.get(nxt) ?? 0) - 1;
            inDegree.set(nxt, deg);
            if (deg === 0) {
                queue.push(nxt);
                queue.sort();
            }
        }
    }

    const orderSet = new Set(order);
    const cycleNodes = nodes.filter((n) => !orderSet.has(n));
    return {
        isDag: cycleNodes.length === 0,
        order,
        cycleNodes,
    };
}

/**
 * @brief 各定理から逆辺を辿り、その定理に依存する全後続定理集合（循環を起こす禁止候補）を算出する。
 * @param {string[]} nodes 全定理ID一覧。
 * @param {Map<string, Set<string>>} deps node -> 依存先集合。
 * @return {Record<string, string[]>} 定理ID -> 循環を起こさずに適用可能な候補定理一覧。
 */
function buildAllowedCandidatesMap(nodes, deps) {
    const dependents = new Map();
    for (const n of nodes) {
        dependents.set(n, new Set());
    }
    for (const [node, depSet] of deps.entries()) {
        for (const dep of depSet) {
            if (dependents.has(dep)) {
                dependents.get(dep).add(node);
            }
        }
    }

    const allowed = {};
    for (const target of nodes) {
        // target に直接または間接的に依存するノード（および target 自身）は循環を生むため禁止。
        const forbidden = new Set([target]);
        const stack = [target];
        while (stack.length > 0) {
            const cur = stack.pop();
            for (const nextDep of dependents.get(cur) ?? []) {
                if (!forbidden.has(nextDep)) {
                    forbidden.add(nextDep);
                    stack.push(nextDep);
                }
            }
        }
        allowed[target] = nodes.filter((cand) => !forbidden.has(cand)).sort();
    }
    return allowed;
}

/**
 * @brief 公理分離・定理依存DAG検証・任意目標検証を実行するエントリポイント。
 */
async function main() {
    const args = parseArgs(process.argv.slice(2));
    const drawingFiles = collectJsonFiles(args.drawingsDir);
    const exerciseFiles = collectJsonFiles(args.exercisesDir);

    const errors = [];
    const axioms = [];
    const theorems = [];
    const deps = new Map();
    const drawingRelSet = new Set(drawingFiles.map((f) => toPosixRel(args.drawingsDir, f)));

    // 1. 公理・定理分離検査と依存辺抽出。
    for (const absPath of drawingFiles) {
        const rel = toPosixRel(args.drawingsDir, absPath);
        const data = JSON.parse(fs.readFileSync(absPath, "utf8"));
        const isInAxiomDir = rel.startsWith("00_axioms/");
        const hasAxiomField = data.isAxiom === true || Array.isArray(data.axiomConclusions);

        if (hasAxiomField && !isInAxiomDir) {
            errors.push(`[AXIOM_LEAK] 00_axioms/ 外のファイルに isAxiom/axiomConclusions が含まれています: ${rel}`);
        }
        if (isInAxiomDir) {
            axioms.push(rel);
        }
        else {
            theorems.push(rel);
        }

        const depSet = new Set();
        for (const op of data.operations ?? []) {
            if (op?.op === "theorem" && typeof op.theoremFile === "string") {
                const ref = op.theoremFile.replace(/\\/g, "/");
                depSet.add(ref);
                if (!drawingRelSet.has(ref)) {
                    errors.push(`[MISSING_DEP] ${rel} が存在しない定理を参照しています: ${ref}`);
                }
            }
        }
        deps.set(rel, depSet);
    }

    // 演習問題での公理宣言禁止と参照先存在検査。
    for (const absPath of exerciseFiles) {
        const rel = toPosixRel(args.exercisesDir, absPath);
        const data = JSON.parse(fs.readFileSync(absPath, "utf8"));
        if (data.isAxiom === true || Array.isArray(data.axiomConclusions)) {
            errors.push(`[AXIOM_LEAK] 演習問題に isAxiom/axiomConclusions が含まれています: ${rel}`);
        }
        for (const op of data.operations ?? []) {
            if (op?.op === "theorem" && typeof op.theoremFile === "string") {
                const ref = op.theoremFile.replace(/\\/g, "/");
                if (!drawingRelSet.has(ref)) {
                    errors.push(`[MISSING_DEP] exercise:${rel} が存在しない定理を参照しています: ${ref}`);
                }
            }
        }
    }

    // 2. トポロジカルソート（循環証明検査）。
    const allNodes = Array.from(drawingRelSet).sort();
    const topo = topologicalSort(allNodes, deps);
    if (!topo.isDag) {
        errors.push(`[CYCLE] 定理依存グラフに循環があります: ${topo.cycleNodes.join(", ")}`);
    }

    // 3. DAG JSON エクスポート。
    if (args.exportDag) {
        const dagOut = {
            generatedAt: new Date().toISOString(),
            axiomCount: axioms.length,
            theoremCount: theorems.length,
            isDag: topo.isDag,
            axioms: axioms.sort(),
            topologicalOrder: topo.order,
            dependencies: Object.fromEntries(
                allNodes.map((n) => [n, Array.from(deps.get(n) ?? []).sort()])
            ),
            allowedCandidatesByTheorem: buildAllowedCandidatesMap(allNodes, deps),
        };
        fs.mkdirSync(path.dirname(args.exportDag), { recursive: true });
        fs.writeFileSync(args.exportDag, `${JSON.stringify(dagOut, null, 2)}\n`, "utf8");
        console.log(`Exported theorem DAG -> ${args.exportDag}`);
    }

    // 4. 任意オプション: ヘッドレス再生による全件往復目標検証。
    let checkedCount = 0;
    let passedCount = 0;
    if (args.checkGoals) {
        const runtime = await loadPlaneRuntime({ verbose: args.verbose });
        const { extractTheoremGoals, evaluateTheoremGoals } = runtime.plane;
        const targets = [
            ...drawingFiles.map((absPath) => ({ label: `drawings/${toPosixRel(args.drawingsDir, absPath)}`, absPath })),
            ...exerciseFiles.map((absPath) => ({ label: `exercises/${toPosixRel(args.exercisesDir, absPath)}`, absPath })),
        ];

        for (const t of targets) {
            const data = JSON.parse(fs.readFileSync(t.absPath, "utf8"));
            if (typeof data.theoremStartIndex !== "number") {
                continue;
            }
            const conclusionIds = Array.isArray(data.theoremConclusionShapeIds) ? data.theoremConclusionShapeIds : [];
            checkedCount++;
            let startHandle;
            let endHandle;
            try {
                startHandle = await replayDrawingData(runtime, data, args.drawingsDir, data.theoremStartIndex);
                endHandle = await replayDrawingData(runtime, data, args.drawingsDir);
                const goalSet = extractTheoremGoals(startHandle.env, endHandle.env, conclusionIds);
                const startEval = evaluateTheoremGoals(startHandle.env, goalSet);
                const endEval = evaluateTheoremGoals(endHandle.env, goalSet);

                if (goalSet.goals.length === 0) {
                    errors.push(`[NO_GOALS] ${t.label}: 目標が0件です。`);
                }
                else if (startEval.completed) {
                    errors.push(`[TRIVIAL_START] ${t.label}: 仮定時点で既にcompleted=trueです。`);
                }
                else if (!endEval.completed) {
                    errors.push(`[UNPROVED_END] ${t.label}: 完了時点で ${endEval.satisfiedCount}/${endEval.totalCount} のみ達成。`);
                }
                else {
                    passedCount++;
                }
            }
            catch (err) {
                errors.push(`[REPLAY_ERR] ${t.label}: ${err?.message ?? String(err)}`);
            }
            finally {
                startHandle?.dispose();
                endHandle?.dispose();
            }
        }
    }

    const summaryStatus = (errors.length === 0 && topo.isDag) ? "OK" : "FAIL";
    console.log(
        `[${summaryStatus}] DAG check summary: axioms=${axioms.length}, theorems=${theorems.length}, `
        + `exercises=${exerciseFiles.length}, isDag=${topo.isDag}`
        + (args.checkGoals ? `, goalCheck=${passedCount}/${checkedCount}` : "")
        + `, errors=${errors.length}`
    );
    if (errors.length > 0) {
        for (const e of errors) {
            console.error(e);
        }
        process.exit(1);
    }
}

await main();
