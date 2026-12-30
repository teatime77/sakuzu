#!/usr/bin/env node
/**
 * @file tools/migrate_v3_to_v4.mjs
 * @brief Phase R2: version 3の作図・演習JSONを、直接主張型公理適用（00_公理/*.json）＋統合AlgebraBuilderのversion 4形式へ自動移行する。
 *
 * Usage:
 *   node tools/migrate_v3_to_v4.mjs --input public/drawings --dry-run --verbose
 *   node tools/migrate_v3_to_v4.mjs --input public/exercises --in-place --verify
 */
import fs from "node:fs";
import path from "node:path";
import { collectJsonFiles, createHeadlessEnv, loadPlaneRuntime, replayDrawingData, ROOT_DIR } from "./headless_plane_loader.mjs";

const AXIOM_CONGRUENCE_BY_REASON = {
    1: "00_公理/三角形の合同_SSS.json",
    2: "00_公理/三角形の合同_SAS.json",
    3: "00_公理/三角形の合同_ASA.json",
};
const AXIOM_SIMILARITY_AA = "00_公理/三角形の相似_AA.json";
const AXIOM_COMMON_CIRCLE = "00_公理/同円の半径は等しい.json";
const AXIOM_RADII_EQUAL = "00_公理/等半径円の半径は等しい.json";
const AXIOM_PARALLELOGRAM_HALF = "00_公理/平行四辺形の半分.json";
const AXIOM_PARALLEL_AREA = "00_公理/平行線と面積.json";
const LEGACY_THEOREM_PATH_REWRITE = {
    "02_三角形・四角形/平行線と面積.json": AXIOM_PARALLEL_AREA,
};

/**
 * @brief 三角形合同・相似公理JSON内の固定頂点ID・固定辺ID対応。
 * @details 00_公理/三角形の合同_{SSS,SAS,ASA}.json および 三角形の相似_AA.json の点・線ID配置と一致する。
 */
const TRI_AXIOM_POINT_IDS_A = ["2", "3", "5"];
const TRI_AXIOM_POINT_IDS_B = ["8", "9", "11"];
const TRI_AXIOM_LINE_IDS_A = ["4", "6", "7"];
const TRI_AXIOM_LINE_IDS_B = ["10", "12", "13"];

function parseArgs(argv) {
    let input = path.join(ROOT_DIR, "public/drawings");
    let outputDir = null;
    let drawingsDir = path.join(ROOT_DIR, "public/drawings");
    let inPlace = false;
    let verify = false;
    let dryRun = false;
    let verbose = false;

    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === "--input" && argv[i + 1]) {
            input = path.resolve(argv[++i]);
        }
        else if (a === "--output-dir" && argv[i + 1]) {
            outputDir = path.resolve(argv[++i]);
        }
        else if (a === "--drawings-dir" && argv[i + 1]) {
            drawingsDir = path.resolve(argv[++i]);
        }
        else if (a === "--in-place") {
            inPlace = true;
        }
        else if (a === "--verify") {
            verify = true;
        }
        else if (a === "--dry-run") {
            dryRun = true;
        }
        else if (a === "--verbose") {
            verbose = true;
        }
        else if (a === "--help" || a === "-h") {
            console.log(
                "Usage: node tools/migrate_v3_to_v4.mjs [options]\n"
                + "  --input <file|dir>     移行対象のJSONファイルまたはディレクトリ\n"
                + "  --output-dir <dir>     出力先ディレクトリ（--in-placeと排他）\n"
                + "  --in-place             入力ファイルを直接上書き更新\n"
                + "  --drawings-dir <dir>   公理・定理ルート（既定: public/drawings）\n"
                + "  --verify               変換後のv4 JSONを再生して目標達成を往復検証\n"
                + "  --dry-run              書き出さずに変換結果の統計のみ表示\n"
                + "  --verbose              詳細ログを表示"
            );
            process.exit(0);
        }
    }

    return { input, outputDir, drawingsDir, inPlace, verify, dryRun, verbose };
}

/**
 * @brief 操作列を「tool開始単位（または独立theorem/property操作）」のブロックへ分割する。
 * @param {object[]} operations 元の操作列JSON。
 * @return {Array<{ startIndex: number, endIndex: number, toolName: string | null, ops: object[] }>} ブロック配列。
 */
function splitIntoToolBlocks(operations) {
    const blocks = [];
    let cur = null;

    for (let i = 0; i < operations.length; i++) {
        const op = operations[i];
        if (op.op === "tool") {
            if (cur !== null) {
                blocks.push(cur);
            }
            cur = { startIndex: i, endIndex: i + 1, toolName: op.name, ops: [op] };
        }
        else if (op.op === "theorem" || op.op === "property") {
            if (cur !== null) {
                blocks.push(cur);
                cur = null;
            }
            blocks.push({ startIndex: i, endIndex: i + 1, toolName: null, ops: [op] });
        }
        else if (cur !== null) {
            cur.ops.push(op);
            cur.endIndex = i + 1;
        }
        else {
            blocks.push({ startIndex: i, endIndex: i + 1, toolName: null, ops: [op] });
        }
    }
    if (cur !== null) {
        blocks.push(cur);
    }
    return blocks;
}

/**
 * @brief 1ブロック分の操作列をPlayBackで実行し、その間に新規追加された図形一覧を返す。
 * @param {object} runtime loadPlaneRuntimeの戻り値。
 * @param {object} env 作図環境。
 * @param {object[]} opsJson 実行する操作JSON配列。
 * @return {Promise<object[]>} 新規追加されたMathEntity配列。
 */
async function stepOpsOnEnv(runtime, env, opsJson) {
    const { plane, i18n } = runtime;
    const beforeLen = env.view.shapes.length;
    const ops = [];
    for (const opData of opsJson) {
        switch (opData.op) {
            case "click": {
                ops.push(new plane.ClickShape(env, new i18n.Vec2(opData.x, opData.y), opData.shapeId));
                break;
            }
            case "tool": {
                ops.push(new plane.ToolSelection(env, opData.name));
                break;
            }
            case "finish": {
                ops.push(new plane.ToolFinish(env, opData.name));
                break;
            }
            case "enum": {
                ops.push(new plane.EnumSelection(env, opData.value));
                break;
            }
            case "property": {
                ops.push(new plane.PropertySetting(env, opData.id, opData.name, opData.value));
                break;
            }
            case "theorem": {
                ops.push(new plane.TheoremApply(env, {
                    theoremFile: opData.theoremFile,
                    pointMap: opData.pointMap ?? {},
                    lineMap: opData.lineMap ?? {},
                    circleMap: opData.circleMap ?? {},
                    anglePairs: opData.anglePairs ?? [],
                    lengthSymbolPairs: opData.lengthSymbolPairs ?? [],
                }));
                break;
            }
            default: {
                throw new Error(`Unsupported op: ${opData.op}`);
            }
        }
    }
    env.playback.View__isPlayBack = true;
    env.setPlayMode(i18n.PlayMode.fastForward);
    const pb = new plane.PlayBack(env, env.view, ops);
    env.playback.playBackOperations = pb;
    while (!pb.done()) {
        await pb.stepSilent();
    }
    env.playback.View__isPlayBack = false;
    env.setPlayMode(i18n.PlayMode.stop);
    env.playback.playBackOperations = undefined;
    return env.view.shapes.slice(beforeLen);
}

/**
 * @brief 操作JSON内の図形ID参照をv3Id->v4Id対応表で書き換える。
 * @param {object} opJson 元の操作JSON。
 * @param {Map<string, string>} idMap v3 ID -> v4 ID対応表。
 * @return {object} ID書き換え済み操作JSON。
 */
function remapOpJson(opJson, idMap) {
    const mapId = (id) => (id !== undefined && idMap.has(id) ? idMap.get(id) : id);
    if (opJson.op === "click") {
        const out = { op: "click", x: opJson.x, y: opJson.y };
        if (opJson.shapeId !== undefined) {
            out.shapeId = mapId(opJson.shapeId);
        }
        return out;
    }
    if (opJson.op === "property") {
        return {
            op: "property",
            id: mapId(opJson.id),
            name: opJson.name,
            value: opJson.value,
        };
    }
    if (opJson.op === "theorem") {
        const remapRec = (rec) => Object.fromEntries(
            Object.entries(rec ?? {}).map(([k, v]) => [k, mapId(v)])
        );
        const normalizedFile = LEGACY_THEOREM_PATH_REWRITE[opJson.theoremFile] ?? opJson.theoremFile;
        const out = {
            op: "theorem",
            theoremFile: normalizedFile,
            pointMap: remapRec(opJson.pointMap),
            lineMap: remapRec(opJson.lineMap),
            anglePairs: (opJson.anglePairs ?? []).map(([a, b]) => [a, mapId(b)]),
            lengthSymbolPairs: (opJson.lengthSymbolPairs ?? []).map(([a, b]) => [a, mapId(b)]),
        };
        if (opJson.circleMap && Object.keys(opJson.circleMap).length > 0) {
            out.circleMap = remapRec(opJson.circleMap);
        }
        return out;
    }
    return { ...opJson };
}

/**
 * @brief SAS/ASA/AAの根拠図形（auxiliaryShapes）に合わせて2三角形の頂点順を循環回転し、公理の仮定スロットへ整列させる。
 * @param {object} runtime loadPlaneRuntimeの戻り値。
 * @param {string} axiomFile 適用する公理ファイル名。
 * @param {object[]} ptsA 第1三角形の3頂点（v4側）。
 * @param {object[]} ptsB 第2三角形の3頂点（v4側）。
 * @param {object} v4Env v4作図環境。
 * @return {[object[], object[]]} 整列済みの2三角形頂点配列。
 */
function alignTriangleVerticesForAxiom(runtime, axiomFile, ptsA, ptsB, v4Env) {
    const { isEqualLength, isEqualAngle, findAngle } = runtime.relations;
    const { pairKey } = runtime.plane;

    const sideEq = (idx) => {
        const keyA = pairKey(ptsA[idx], ptsA[(idx + 1) % 3]);
        const keyB = pairKey(ptsB[idx], ptsB[(idx + 1) % 3]);
        const sA = v4Env.relations.pointsToLengthSymbol.get(keyA);
        const sB = v4Env.relations.pointsToLengthSymbol.get(keyB);
        return Boolean(sA && sB && isEqualLength(v4Env, sA, sB));
    };

    const angleEq = (vIdx) => {
        const prev = (vIdx + 2) % 3;
        const next = (vIdx + 1) % 3;
        const aA = findAngle(v4Env, [ptsA[prev], ptsA[vIdx], ptsA[next]]);
        const aB = findAngle(v4Env, [ptsB[prev], ptsB[vIdx], ptsB[next]]);
        return Boolean(aA && aB && isEqualAngle(v4Env, aA, aB));
    };

    const rotate = (arr, shift) => [arr[shift % 3], arr[(shift + 1) % 3], arr[(shift + 2) % 3]];

    if (axiomFile === AXIOM_CONGRUENCE_BY_REASON[2]) {
        // SAS公理: 等辺は辺0(A-B)と辺1(B-C)、間の角は頂点1(B)。
        for (let shift = 0; shift < 3; shift++) {
            const s0 = shift % 3;
            const s1 = (shift + 1) % 3;
            const v1 = (shift + 1) % 3;
            if (sideEq(s0) && sideEq(s1) && angleEq(v1)) {
                return [rotate(ptsA, shift), rotate(ptsB, shift)];
            }
        }
    }
    else if (axiomFile === AXIOM_CONGRUENCE_BY_REASON[3]) {
        // ASA公理: 等辺は辺0(A-B)、両端角は頂点0(A)と頂点1(B)。
        for (let shift = 0; shift < 3; shift++) {
            const s0 = shift % 3;
            const v0 = shift % 3;
            const v1 = (shift + 1) % 3;
            if (sideEq(s0) && angleEq(v0) && angleEq(v1)) {
                return [rotate(ptsA, shift), rotate(ptsB, shift)];
            }
        }
    }
    else if (axiomFile === AXIOM_SIMILARITY_AA) {
        // AA公理: 等角は頂点0(A)と頂点1(B)。
        for (let shift = 0; shift < 3; shift++) {
            const v0 = shift % 3;
            const v1 = (shift + 1) % 3;
            if (angleEq(v0) && angleEq(v1)) {
                return [rotate(ptsA, shift), rotate(ptsB, shift)];
            }
        }
    }

    return [ptsA, ptsB];
}

/**
 * @brief 2つの三角形（v4Env内の頂点配列）から合同・相似公理用のTheoremApply JSONを組み立てる。
 * @param {object} runtime loadPlaneRuntimeの戻り値。
 * @param {object} v4Env v4作図環境。
 * @param {string} theoremFile 公理ファイルパス。
 * @param {object[]} rawPtsA 第1三角形の3頂点。
 * @param {object[]} rawPtsB 第2三角形の3頂点。
 * @return {object | null} TheoremApply操作JSON。辺直線が見つからない場合はnull。
 */
function buildTriangleAxiomApplyOp(runtime, v4Env, theoremFile, rawPtsA, rawPtsB) {
    const [ptsA, ptsB] = alignTriangleVerticesForAxiom(runtime, theoremFile, rawPtsA, rawPtsB, v4Env);
    const { getCommonLineOfPoints } = runtime.relations;
    const pointMap = {};
    const lineMap = {};
    for (let i = 0; i < 3; i++) {
        pointMap[TRI_AXIOM_POINT_IDS_A[i]] = ptsA[i].id;
        pointMap[TRI_AXIOM_POINT_IDS_B[i]] = ptsB[i].id;
        const lA = getCommonLineOfPoints(v4Env, ptsA[i], ptsA[(i + 1) % 3]);
        const lB = getCommonLineOfPoints(v4Env, ptsB[i], ptsB[(i + 1) % 3]);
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
 * @brief v3側で生成されたPseudoEquationと同値な既存カードをv4Envから探す。
 * @param {object} runtime loadPlaneRuntimeの戻り値。
 * @param {object} v4Env v4作図環境。
 * @param {object} eq3 v3側のPseudoEquation。
 * @param {Map<string, string>} idMap v3 ID -> v4 ID対応表。
 * @return {object | undefined} 見つかったv4側のPseudoEquation。
 */
function findEquivalentPseudoEqInV4(runtime, v4Env, eq3, idMap) {
    const { PseudoEquation } = runtime.plane;
    const { isEqualLength, isEqualAngle, isEqualArea } = runtime.relations;
    const mapEnt = (ent) => (ent ? v4Env.idMap.get(idMap.get(ent.id) ?? ent.id) : undefined);

    const multisetEq = (a, b, eq) => {
        if (a.length !== b.length) {
            return false;
        }
        const used = new Array(b.length).fill(false);
        for (const x of a) {
            let found = false;
            for (let j = 0; j < b.length; j++) {
                if (!used[j] && eq(x, b[j])) {
                    used[j] = true;
                    found = true;
                    break;
                }
            }
            if (!found) {
                return false;
            }
        }
        return true;
    };

    const cards4 = v4Env.view.allRealShapes().filter((s) => s instanceof PseudoEquation && s.visible && s.kind === eq3.kind);
    for (const eq4 of cards4) {
        if (eq3.ratioLeftNum?.length > 0) {
            const ln = eq3.ratioLeftNum.map(mapEnt);
            const ld = eq3.ratioLeftDen.map(mapEnt);
            const rn = eq3.ratioRightNum.map(mapEnt);
            const rd = eq3.ratioRightDen.map(mapEnt);
            if ([...ln, ...ld, ...rn, ...rd].some((x) => !x)) {
                continue;
            }
            const eqL = (x, y) => x === y || isEqualLength(v4Env, x, y);
            const cA3 = [...ln, ...rd];
            const cB3 = [...rn, ...ld];
            const cA4 = [...eq4.ratioLeftNum, ...eq4.ratioRightDen];
            const cB4 = [...eq4.ratioRightNum, ...eq4.ratioLeftDen];
            if ((multisetEq(cA3, cA4, eqL) && multisetEq(cB3, cB4, eqL))
                || (multisetEq(cA3, cB4, eqL) && multisetEq(cB3, cA4, eqL))) {
                return eq4;
            }
        }
        else if (eq3.terms?.length > 0) {
            const terms = eq3.terms.map(mapEnt);
            const total = eq3.total ? mapEnt(eq3.total) : undefined;
            if (terms.some((x) => !x) || (eq3.total && !total)) {
                continue;
            }
            const eqA = (x, y) => x === y || isEqualAngle(v4Env, x, y);
            if (multisetEq(terms, eq4.terms, eqA) && ((!total && !eq4.total) || (total && eq4.total && eqA(total, eq4.total)))) {
                return eq4;
            }
        }
        else if (eq3.lengthTerms?.length > 0) {
            const terms = eq3.lengthTerms.map(mapEnt);
            const total = eq3.lengthTotal ? mapEnt(eq3.lengthTotal) : undefined;
            if (terms.some((x) => !x) || !total || !eq4.lengthTotal) {
                continue;
            }
            const eqL = (x, y) => x === y || isEqualLength(v4Env, x, y);
            if (eqL(total, eq4.lengthTotal) && multisetEq(terms, eq4.lengthTerms, eqL)) {
                return eq4;
            }
        }
        else if (eq3.areaTerms?.length > 0) {
            const terms = eq3.areaTerms.map(mapEnt);
            const total = eq3.areaTotal ? mapEnt(eq3.areaTotal) : undefined;
            if (terms.some((x) => !x) || !total || !eq4.areaTotal) {
                continue;
            }
            const eqP = (x, y) => x === y || isEqualArea(v4Env, x, y);
            if (eqP(total, eq4.areaTotal) && multisetEq(terms, eq4.areaTerms, eqP)) {
                return eq4;
            }
        }
    }
    return undefined;
}

/**
 * @brief 同円の半径等長（common_circle）から 00_公理/同円の半径は等しい.json 用のTheoremApply JSONを組み立てる。
 * @param {object} runtime loadPlaneRuntimeの戻り値。
 * @param {object} v4Env v4作図環境。
 * @param {object} symA 一方の長さ記号（v4側）。
 * @param {object} symB 他方の長さ記号（v4側）。
 * @param {object} circle 共通円（v4側）。
 * @return {object | null} TheoremApply操作JSON。
 */
function buildCommonCircleAxiomApplyOp(runtime, v4Env, symA, symB, circle) {
    const { getCommonPoint, getCommonLineOfPoints } = runtime.relations;
    const triple = getCommonPoint(symA, symB);
    if (!triple) {
        return null;
    }
    const [center, ptA, ptB] = triple;
    const lineA = symA.line ?? getCommonLineOfPoints(v4Env, center, ptA);
    const lineB = symB.line ?? getCommonLineOfPoints(v4Env, center, ptB);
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
 * @param {object} runtime loadPlaneRuntimeの戻り値。
 * @param {object} v4Env v4作図環境。
 * @param {object} polyA 第1三角形（v4側）。
 * @param {object} polyB 第2三角形（v4側）。
 * @return {object | null} TheoremApply操作JSON。
 */
function buildParallelAreaAxiomApplyOp(runtime, v4Env, polyA, polyB) {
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
    const { getCommonLineOfPoints } = runtime.relations;
    const baseLine = getCommonLineOfPoints(v4Env, baseA, baseB);
    const topLine = getCommonLineOfPoints(v4Env, topA, topB);
    const lineAC = getCommonLineOfPoints(v4Env, baseA, topA);
    const lineBC = getCommonLineOfPoints(v4Env, baseB, topA);
    const lineAD = getCommonLineOfPoints(v4Env, baseA, topB);
    const lineBD = getCommonLineOfPoints(v4Env, baseB, topB);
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
 * @brief 1ファイルをv3からv4へデュアルEnvロックステップで変換する。
 * @param {object} runtime loadPlaneRuntimeの戻り値。
 * @param {object} data 元のv3 JSONオブジェクト。
 * @param {string} drawingsDir 公理・定理ルートディレクトリ。
 * @return {Promise<{ data: object, stats: object }>} 変換後JSONと変換統計。
 */
async function migrateOneDrawing(runtime, data, drawingsDir) {
    if (data.isAxiom === true || Array.isArray(data.axiomConclusions)) {
        return { data: { ...data, version: 4 }, stats: { skippedAxiom: true } };
    }

    const { plane, enums } = runtime;
    const blocks = splitIntoToolBlocks(data.operations ?? []);
    const origStart = typeof data.theoremStartIndex === "number" ? data.theoremStartIndex : 0;

    const v3Handle = await createHeadlessEnv(runtime, drawingsDir);
    const v4Handle = await createHeadlessEnv(runtime, drawingsDir);
    const idMap = new Map();
    const v4Ops = [];
    let v4StartIndex = undefined;
    const stats = {
        congruenceToAxiom: 0,
        similarityToAxiom: 0,
        circleRadiusToAxiom: 0,
        algebraConverted: 0,
        droppedRedundant: 0,
        keptLegacy: 0,
    };

    try {
        for (const block of blocks) {
            if (v4StartIndex === undefined && block.startIndex >= origStart) {
                v4StartIndex = v4Ops.length;
            }

            const v3Added = await stepOpsOnEnv(runtime, v3Handle.env, block.ops);
            const inProvePhase = block.startIndex >= origStart;

            // 仮定フェーズ（theoremStartIndex未満）または変換不要ツールはIDを張り替えてそのまま実行。
            const isLegacyDeductionTool = inProvePhase && [
                "TriangleCongruenceBuilder",
                "TriangleSimilarityBuilder",
                "LengthEqualityBuilder",
                "AngleEqualityBuilder",
                "AreaEqualityBuilder",
            ].includes(block.toolName);

            if (!isLegacyDeductionTool) {
                const remapped = block.ops.map((op) => remapOpJson(op, idMap));
                const v4Added = await stepOpsOnEnv(runtime, v4Handle.env, remapped);
                if (v4Added.length === 0 && block.toolName === "PseudoEquationBuilder" && v3Added.length > 0) {
                    // 1. 相似三角形の後に追加された長さ記号で比例式を作る場合、改めて三角形の相似_AA公理を適用する。
                    for (const eq3 of v3Added) {
                        const existing4 = findEquivalentPseudoEqInV4(runtime, v4Handle.env, eq3, idMap);
                        if (!existing4 && eq3.kind === enums.PseudoEquationKind.length_ratio && eq3.auxiliaryShapes?.length === 2) {
                            const [t1, t2] = eq3.auxiliaryShapes;
                            if (Array.isArray(t1?.points) && Array.isArray(t2?.points) && t1.points.length === 3 && t2.points.length === 3) {
                                const ptsA = t1.points.map((p) => v4Handle.env.idMap.get(idMap.get(p.id) ?? p.id));
                                const ptsB = t2.points.map((p) => v4Handle.env.idMap.get(idMap.get(p.id) ?? p.id));
                                if (ptsA.every(Boolean) && ptsB.every(Boolean)) {
                                    const applyOp = buildTriangleAxiomApplyOp(runtime, v4Handle.env, AXIOM_SIMILARITY_AA, ptsA, ptsB);
                                    if (applyOp) {
                                        await stepOpsOnEnv(runtime, v4Handle.env, [applyOp]);
                                        v4Ops.push(applyOp);
                                        stats.similarityToAxiom++;
                                    }
                                }
                            }
                        }
                    }

                    // 2. 公理適用（三角形の相似_AA等）により同値の疑似数式カードが生成済みなら、IDを紐付けて重複操作を除去する。
                    let allMapped = true;
                    for (const eq3 of v3Added) {
                        const eq4 = findEquivalentPseudoEqInV4(runtime, v4Handle.env, eq3, idMap);
                        if (eq4) {
                            idMap.set(eq3.id, eq4.id);
                        }
                        else {
                            allMapped = false;
                        }
                    }
                    if (allMapped) {
                        stats.droppedRedundant++;
                        continue;
                    }
                }
                for (let i = 0; i < Math.min(v3Added.length, v4Added.length); i++) {
                    idMap.set(v3Added[i].id, v4Added[i].id);
                }
                v4Ops.push(...remapped);
                continue;
            }

            // 1. 三角形合同 -> 00_公理/三角形の合同_{SSS,SAS,ASA}.json（1ブロック内の複数合同にも対応）
            if (block.toolName === "TriangleCongruenceBuilder") {
                const emitted = [];
                let allConverted = v3Added.length > 0;
                for (const stmt of v3Added) {
                    const axiomFile = AXIOM_CONGRUENCE_BY_REASON[stmt.reason];
                    if (!axiomFile || stmt?.selectedShapes?.length !== 2) {
                        allConverted = false;
                        break;
                    }
                    const [triA, triB] = stmt.selectedShapes;
                    const ptsA = triA.points.map((p) => v4Handle.env.idMap.get(idMap.get(p.id) ?? p.id));
                    const ptsB = triB.points.map((p) => v4Handle.env.idMap.get(idMap.get(p.id) ?? p.id));
                    if (!ptsA.every(Boolean) || !ptsB.every(Boolean)) {
                        allConverted = false;
                        break;
                    }
                    const applyOp = buildTriangleAxiomApplyOp(runtime, v4Handle.env, axiomFile, ptsA, ptsB);
                    if (!applyOp) {
                        allConverted = false;
                        break;
                    }
                    emitted.push(applyOp);
                }
                if (allConverted) {
                    for (const applyOp of emitted) {
                        await stepOpsOnEnv(runtime, v4Handle.env, [applyOp]);
                        v4Ops.push(applyOp);
                        stats.congruenceToAxiom++;
                    }
                    continue;
                }
            }

            // 2. 三角形相似 -> 00_公理/三角形の相似_AA.json（1ブロック内の複数相似にも対応）
            if (block.toolName === "TriangleSimilarityBuilder") {
                const emitted = [];
                let allConverted = v3Added.length > 0;
                for (const stmt of v3Added) {
                    if (stmt?.selectedShapes?.length !== 2) {
                        allConverted = false;
                        break;
                    }
                    const [triA, triB] = stmt.selectedShapes;
                    const ptsA = triA.points.map((p) => v4Handle.env.idMap.get(idMap.get(p.id) ?? p.id));
                    const ptsB = triB.points.map((p) => v4Handle.env.idMap.get(idMap.get(p.id) ?? p.id));
                    if (!ptsA.every(Boolean) || !ptsB.every(Boolean)) {
                        allConverted = false;
                        break;
                    }
                    const applyOp = buildTriangleAxiomApplyOp(runtime, v4Handle.env, AXIOM_SIMILARITY_AA, ptsA, ptsB);
                    if (!applyOp) {
                        allConverted = false;
                        break;
                    }
                    emitted.push(applyOp);
                }
                if (allConverted) {
                    for (const applyOp of emitted) {
                        await stepOpsOnEnv(runtime, v4Handle.env, [applyOp]);
                        v4Ops.push(applyOp);
                        stats.similarityToAxiom++;
                    }
                    continue;
                }
            }

            // 3. 等長・等角・等積ビルダーの理由別変換。
            const enumOp = block.ops.find((op) => op.op === "enum");
            const clickOps = block.ops.filter((op) => op.op === "click").map((op) => remapOpJson(op, idMap));
            const reason = enumOp?.value;

            // 推移律（equivalence_class）および公理適用で既に自動成立した合同・相似由来は削除。
            if (reason === enums.LengthEqualityReason.equivalence_class
                || reason === enums.AngleEqualityReason.equivalence_class
                || reason === enums.AreaEqualityReason.equivalence_class
                || reason === enums.LengthEqualityReason.congruent_triangles
                || reason === enums.AngleEqualityReason.congruent_triangles
                || reason === enums.AngleEqualityReason.similar_triangles
                || reason === enums.AreaEqualityReason.congruent_triangles) {
                stats.droppedRedundant++;
                continue;
            }

            // 疑似数式比較 -> 統合 AlgebraBuilder へ変換。
            if (reason === enums.LengthEqualityReason.pseudo_equation
                || reason === enums.AngleEqualityReason.pseudo_equation
                || reason === enums.AreaEqualityReason.pseudo_equation) {
                const algOps = [{ op: "tool", name: "AlgebraBuilder" }, ...clickOps];
                const v4Added = await stepOpsOnEnv(runtime, v4Handle.env, algOps);
                if (v3Added.length > 0 && v4Added.length > 0) {
                    idMap.set(v3Added[v3Added.length - 1].id, v4Added[v4Added.length - 1].id);
                }
                v4Ops.push(...algOps);
                stats.algebraConverted++;
                continue;
            }

            // 同円の半径等長 -> 00_公理/同円の半径は等しい.json（1ブロック内の複数適用にも対応）
            if (block.toolName === "LengthEqualityBuilder" && reason === enums.LengthEqualityReason.common_circle) {
                const emitted = [];
                let allConverted = v3Added.length > 0;
                for (const stmt of v3Added) {
                    const [sA3, sB3] = stmt?.selectedShapes ?? [];
                    const c3 = stmt?.auxiliaryShapes?.[0];
                    const sA4 = sA3 ? v4Handle.env.idMap.get(idMap.get(sA3.id) ?? sA3.id) : undefined;
                    const sB4 = sB3 ? v4Handle.env.idMap.get(idMap.get(sB3.id) ?? sB3.id) : undefined;
                    const c4 = c3 ? v4Handle.env.idMap.get(idMap.get(c3.id) ?? c3.id) : undefined;
                    if (!sA4 || !sB4 || !c4) {
                        allConverted = false;
                        break;
                    }
                    const applyOp = buildCommonCircleAxiomApplyOp(runtime, v4Handle.env, sA4, sB4, c4);
                    if (!applyOp) {
                        allConverted = false;
                        break;
                    }
                    emitted.push(applyOp);
                }
                if (allConverted) {
                    for (const applyOp of emitted) {
                        await stepOpsOnEnv(runtime, v4Handle.env, [applyOp]);
                        v4Ops.push(applyOp);
                        stats.circleRadiusToAxiom++;
                    }
                    continue;
                }
            }

            // 底辺共有＋平行線等積 -> 00_公理/平行線と面積.json
            if (block.toolName === "AreaEqualityBuilder" && reason === enums.AreaEqualityReason.same_base_parallel) {
                const emitted = [];
                let allConverted = v3Added.length > 0;
                for (const stmt of v3Added) {
                    const [pA3, pB3] = stmt?.selectedShapes ?? [];
                    const pA4 = pA3 ? v4Handle.env.idMap.get(idMap.get(pA3.id) ?? pA3.id) : undefined;
                    const pB4 = pB3 ? v4Handle.env.idMap.get(idMap.get(pB3.id) ?? pB3.id) : undefined;
                    if (!pA4 || !pB4) {
                        allConverted = false;
                        break;
                    }
                    const applyOp = buildParallelAreaAxiomApplyOp(runtime, v4Handle.env, pA4, pB4);
                    if (!applyOp) {
                        allConverted = false;
                        break;
                    }
                    emitted.push(applyOp);
                }
                if (allConverted) {
                    for (const applyOp of emitted) {
                        await stepOpsOnEnv(runtime, v4Handle.env, [applyOp]);
                        v4Ops.push(applyOp);
                        stats.parallelAreaToAxiom = (stats.parallelAreaToAxiom ?? 0) + 1;
                    }
                    continue;
                }
            }

            // 変換できなかった特殊ケースは旧操作をフォールバック保持し統計に記録。
            const fallbackOps = block.ops.map((op) => remapOpJson(op, idMap));
            const v4Added = await stepOpsOnEnv(runtime, v4Handle.env, fallbackOps);
            for (let i = 0; i < Math.min(v3Added.length, v4Added.length); i++) {
                idMap.set(v3Added[i].id, v4Added[i].id);
            }
            v4Ops.push(...fallbackOps);
            stats.keptLegacy++;
        }

        if (v4StartIndex === undefined) {
            v4StartIndex = v4Ops.length;
        }

        const outData = {
            ...data,
            version: 4,
            operations: v4Ops,
        };
        if (typeof data.theoremStartIndex === "number") {
            outData.theoremStartIndex = v4StartIndex;
        }
        if (Array.isArray(data.theoremConclusionShapeIds)) {
            const remappedIds = data.theoremConclusionShapeIds.map(
                (id) => idMap.get(id) ?? id
            );
            // 旧congruent_triangles / similar_triangles目標（頂点IDのみ指定）の定理は、
            // 直接主張型公理に合わせてその頂点群上の角・長さ記号IDも主張集合へ含める。
            const allPointsOnly = remappedIds.length > 0 && remappedIds.every((id) => {
                const ent = v4Handle.env.idMap.get(id);
                return ent instanceof plane.Point;
            });
            if (allPointsOnly) {
                const ptSet = new Set(remappedIds);
                const expanded = new Set(remappedIds);
                for (const sh of v4Handle.env.view.allRealShapes()) {
                    if (sh instanceof plane.Angle && ptSet.has(sh.intersection.id)) {
                        expanded.add(sh.id);
                    }
                    else if (sh instanceof plane.LengthSymbol && ptSet.has(sh.pointA.id) && ptSet.has(sh.pointB.id)) {
                        expanded.add(sh.id);
                    }
                }
                outData.theoremConclusionShapeIds = Array.from(expanded);
            }
            else {
                outData.theoremConclusionShapeIds = remappedIds;
            }
        }
        return { data: outData, stats };
    }
    finally {
        v3Handle.dispose();
        v4Handle.dispose();
    }
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const files = collectJsonFiles(args.input);
    if (files.length === 0) {
        console.error(`No JSON files found at: ${args.input}`);
        process.exit(1);
    }

    const runtime = await loadPlaneRuntime({ verbose: args.verbose });
    const { extractTheoremGoals, evaluateTheoremGoals } = runtime.plane;

    let okCount = 0;
    let failCount = 0;
    for (const absPath of files) {
        const raw = JSON.parse(fs.readFileSync(absPath, "utf8"));
        const rel = path.relative(ROOT_DIR, absPath);
        try {
            const { data: v4Data, stats } = await migrateOneDrawing(runtime, raw, args.drawingsDir);

            if (args.verify && typeof v4Data.theoremStartIndex === "number" && !v4Data.isAxiom) {
                const startH = await replayDrawingData(runtime, v4Data, args.drawingsDir, v4Data.theoremStartIndex);
                const endH = await replayDrawingData(runtime, v4Data, args.drawingsDir);
                try {
                    const goalSet = extractTheoremGoals(startH.env, endH.env, v4Data.theoremConclusionShapeIds ?? []);
                    const endEval = evaluateTheoremGoals(endH.env, goalSet);
                    if (!endEval.completed) {
                        throw new Error(`v4 goal verification failed (${endEval.satisfiedCount}/${endEval.totalCount})`);
                    }
                }
                finally {
                    startH.dispose();
                    endH.dispose();
                }
            }

            if (!args.dryRun) {
                let destPath = null;
                if (args.inPlace) {
                    destPath = absPath;
                }
                else if (args.outputDir) {
                    const relToInput = fs.statSync(args.input).isDirectory()
                        ? path.relative(args.input, absPath)
                        : path.basename(absPath);
                    destPath = path.join(args.outputDir, relToInput);
                }
                if (destPath) {
                    fs.mkdirSync(path.dirname(destPath), { recursive: true });
                    fs.writeFileSync(destPath, `${JSON.stringify(v4Data, null, 4)}\n`, "utf8");
                }
            }

            okCount++;
            if (args.verbose) {
                console.log(`[OK] ${rel} ${JSON.stringify(stats)}`);
            }
        }
        catch (err) {
            failCount++;
            console.error(`[FAIL] ${rel}: ${err?.message ?? String(err)}`);
        }
    }

    console.log(`Migration summary: ok=${okCount}, fail=${failCount}, total=${files.length}, dryRun=${args.dryRun}`);
    if (failCount > 0) {
        process.exit(1);
    }
}

await main();
