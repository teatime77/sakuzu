#!/usr/bin/env node
/**
 * @file src/mjs/teacher_problem_worker.mjs
 * @brief 教師 RL エージェント（PAIRED / Asymmetric Self-Play）が 1 手ずつ作図・拘束を
 *        実行し、矛盾検出＋不変性質発見＋往復目標検証で version 4 問題を生成する常駐ワーカー（Phase R5-2）。
 *
 * 行動空間（13 離散行動）:
 *   0: add_free_point             7: add_intersection
 *   1: add_segment                8: add_probes（角・長さ記号）
 *   2: add_point_on_line          9: add_equality_constraint
 *   3: add_circle                10: add_parallel_constraint
 *   4: add_point_on_circle       11: add_perpendicular_constraint
 *   5: add_parallel_line         12: finish_and_discover
 *   6: add_perpendicular_line
 */
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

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
/**
 * @brief 定理・公理JSONの基準ディレクトリ。
 */
const DRAWINGS_DIR = path.join(ROOT_DIR, "public/drawings");

/**
 * @brief ヘッドレス実行ランタイムヘルパ群。
 */
const { loadPlaneRuntime, createHeadlessEnv } = await import("./headless_plane_loader.mjs");
/**
 * @brief ロード済みの作図ランタイム一式。
 */
const runtime = await loadPlaneRuntime({ verbose: false });
/**
 * @brief ロード済みplane/i18nモジュール参照。
 */
const { plane, i18n } = runtime;
/**
 * @brief 問題生成・検証に使用する作図APIシンボル群。
 */
const {
    AbstractLine,
    Angle,
    CircleArc,
    ClickShape,
    LengthSymbol,
    PlayBack,
    Point,
    ToolSelection,
    discoverInvariantProperties,
    evaluateTheoremGoals,
    extractTheoremGoals,
    hasContradiction,
    isPropertyCandidateAlreadyEstablished,
    loadOperationsJSON,
} = plane;

/**
 * @brief 教師RLエージェントの離散行動数。
 */
const ACTION_COUNT = 13;

/**
 * @brief Mulberry32による再現可能な擬似乱数生成器を作成する。
 * @param {number} seed 乱数シード。
 * @return {() => number} [0, 1)の一様乱数を返す関数。
 */
function createRng(seed) {
    let s = (seed >>> 0) || 1;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * @brief 数値を小数第4位で丸める。
 * @param {number} n 対象数値。
 * @return {number} 丸め後の数値。
 */
function round4(n) {
    return Number(Number(n).toFixed(4));
}

/**
 * @brief 図形種別に応じた代表的なクリック座標を求める。
 * @param {object} shape 対象の作図要素。
 * @return {object} 代表位置のVec2。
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
        return shape.intersection.position.add(new i18n.Vec2(Math.cos(mid) * 0.35, Math.sin(mid) * 0.35));
    }
    if (shape instanceof AbstractLine) {
        if (shape.pointB) {
            return shape.pointA.position.add(shape.pointB.position).mul(0.5);
        }
        return shape.pointA.position.add(shape.e.mul(0.5));
    }
    if (shape instanceof CircleArc) {
        return shape.center.position.add(new i18n.Vec2(shape.radius(), 0));
    }
    return new i18n.Vec2(0, 0);
}

/**
 * @brief 操作列バッチを環境で実行し、状態変化があれば記録列へ追記する。
 * @param {object} env 作図環境。
 * @param {object[]} recordedOps 記録済み操作JSON配列。
 * @param {object[]} batchJson 今回実行する操作JSON配列。
 * @return {Promise<boolean>} 図形または関係が増加した場合はtrue。
 */
async function runOpsOnEnv(env, recordedOps, batchJson) {
    const ops = batchJson.map((o) => {
        if (o.op === "tool") {
            return new ToolSelection(env, o.name);
        }
        if (o.op === "click") {
            return new ClickShape(env, new i18n.Vec2(o.x, o.y), o.shapeId);
        }
        throw new Error(`Unsupported teacher op: ${o.op}`);
    });
    const beforeShapes = env.view.shapes.length;
    const beforeRels = env.view.relationLogs.length;
    env.playback.isPlaying = true;
    env.setPlayMode(i18n.PlayMode.fastForward);
    const pb = new PlayBack(env, env.view, ops);
    env.playback.playBackOperations = pb;
    try {
        while (!pb.done()) {
            await pb.stepSilent();
        }
    }
    finally {
        env.playback.isPlaying = false;
        env.setPlayMode(i18n.PlayMode.stop);
        env.playback.playBackOperations = undefined;
    }
    const changed = env.view.shapes.length > beforeShapes || env.view.relationLogs.length > beforeRels;
    if (changed) {
        for (const o of batchJson) {
            recordedOps.push(o);
        }
    }
    return changed;
}

/**
 * @brief 発見された不変性質候補から目標マーカー操作列と主張図形IDを生成する。
 * @param {object} candidate 不変性質候補オブジェクト。
 * @return {{ ops: object[], conclusionIds: string[] } | null} 生成結果。未対応種別はnull。
 */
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
            };
        }
        case "equal_length": {
            if (!(candidate.itemA instanceof LengthSymbol) || !(candidate.itemB instanceof LengthSymbol)) {
                return null;
            }
            const pa = clickPosForShape(candidate.itemA);
            const pb = clickPosForShape(candidate.itemB);
            return {
                ops: [
                    { op: "tool", name: "EqualityConstraintBuilder" },
                    { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: candidate.itemA.id },
                    { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: candidate.itemB.id },
                ],
                conclusionIds: [candidate.itemA.id, candidate.itemB.id],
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
            };
        }
        default:
            return null;
    }
}

/**
 * @brief 生成問題JSONを仮定時点と完了時点で往復再生し、非自明かつ達成可能な目標か検証する。
 * @param {object} drawingJson 検証対象の問題JSON。
 * @param {string} expectedKind 期待する目標述語種別。
 * @return {Promise<boolean>} 往復検証に合格した場合はtrue。
 */
async function verifyRoundTripProblem(drawingJson, expectedKind) {
    const hStart = await createHeadlessEnv(runtime, DRAWINGS_DIR);
    const hEnd = await createHeadlessEnv(runtime, DRAWINGS_DIR);
    try {
        const opsStart = await loadOperationsJSON(hStart.env, drawingJson);
        hStart.env.playback.isPlaying = true;
        hStart.env.setPlayMode(i18n.PlayMode.fastForward);
        const pbStart = new PlayBack(hStart.env, hStart.view, opsStart);
        hStart.env.playback.playBackOperations = pbStart;
        let idx = 0;
        while (!pbStart.done() && idx < drawingJson.theoremStartIndex) {
            await pbStart.stepSilent();
            idx++;
        }
        hStart.env.playback.isPlaying = false;
        hStart.env.setPlayMode(i18n.PlayMode.stop);

        const opsEnd = await loadOperationsJSON(hEnd.env, drawingJson);
        hEnd.env.playback.isPlaying = true;
        hEnd.env.setPlayMode(i18n.PlayMode.fastForward);
        const pbEnd = new PlayBack(hEnd.env, hEnd.view, opsEnd);
        hEnd.env.playback.playBackOperations = pbEnd;
        while (!pbEnd.done()) {
            await pbEnd.stepSilent();
        }
        hEnd.env.playback.isPlaying = false;
        hEnd.env.setPlayMode(i18n.PlayMode.stop);

        const goalSet = extractTheoremGoals(hStart.env, hEnd.env, drawingJson.theoremConclusionShapeIds);
        if (goalSet.goals.length === 0 || !goalSet.goals.some((g) => g.kind === expectedKind)) {
            return false;
        }
        if (evaluateTheoremGoals(hStart.env, goalSet).completed) {
            return false;
        }
        return evaluateTheoremGoals(hEnd.env, goalSet).completed;
    }
    catch {
        return false;
    }
    finally {
        hStart.dispose();
        hEnd.dispose();
    }
}

/**
 * @brief 教師RLエージェントの1問題生成エピソード状態を管理するクラス。
 */
class TeacherEpisode {
    /**
     * @brief エピソード管理状態を初期化する。
     */
    constructor() {
        this.handle = null;
        this.rng = createRng(1);
        this.seed = 1;
        this.ops = [];
        this.stepCount = 0;
        this.maxSteps = 14;
        this.constraintCount = 0;
        this.lastFailed = 0;
    }

    /**
     * @brief 保持中のヘッドレス作図環境を破棄する。
     */
    dispose() {
        if (this.handle) {
            this.handle.dispose();
            this.handle = null;
        }
    }

    /**
     * @brief 新しいシードと最大手数でエピソードを初期化する。
     * @param {number} seed 乱数シード。
     * @param {number} maxSteps 最大ステップ数。
     * @return {Promise<{ obs: number[], actionMask: boolean[] }>} 初期観測と行動マスク。
     */
    async reset(seed = 42, maxSteps = 14) {
        this.dispose();
        this.seed = Number(seed) >>> 0;
        this.rng = createRng(this.seed);
        this.handle = await createHeadlessEnv(runtime, DRAWINGS_DIR);
        this.ops = [];
        this.stepCount = 0;
        this.maxSteps = Math.max(4, Number(maxSteps) || 14);
        this.constraintCount = 0;
        this.lastFailed = 0;
        return { obs: this.getObs(), actionMask: this.getActionMask() };
    }

    /**
     * @brief 現在の可視図形を種別ごとに分類して取得する。
     * @return {{ points: object[], lines: object[], circles: object[], angles: object[], lengths: object[] }} 種別別図形一覧。
     */
    entities() {
        const all = this.handle.view.allRealShapes().filter((s) => s.visible);
        return {
            points: all.filter((s) => s instanceof Point),
            lines: all.filter((s) => s instanceof AbstractLine),
            circles: all.filter((s) => s instanceof CircleArc),
            angles: all.filter((s) => s instanceof Angle),
            lengths: all.filter((s) => s instanceof LengthSymbol),
        };
    }

    /**
     * @brief 教師方策ネットワーク用の16次元観測ベクトルを生成する。
     * @return {number[]} 正規化済み観測ベクトル。
     */
    getObs() {
        const e = this.entities();
        const ptN = e.points.length;
        const lnN = e.lines.length;
        const cirN = e.circles.length;
        const angN = e.angles.length;
        const lenN = e.lengths.length;
        const relN = this.handle.view.relationLogs.length;
        return [
            Math.min(1, ptN / 10),
            Math.min(1, lnN / 10),
            Math.min(1, cirN / 4),
            Math.min(1, angN / 8),
            Math.min(1, lenN / 8),
            Math.min(1, this.constraintCount / 5),
            Math.min(1, relN / 30),
            Math.min(1, this.stepCount / this.maxSteps),
            this.lastFailed ? 1.0 : 0.0,
            ptN >= 3 ? 1.0 : 0.0,
            lnN >= 2 ? 1.0 : 0.0,
            cirN >= 1 ? 1.0 : 0.0,
            angN >= 2 ? 1.0 : 0.0,
            lenN >= 2 ? 1.0 : 0.0,
            this.stepCount >= 5 ? 1.0 : 0.0,
            Math.min(1, this.ops.length / 40),
        ];
    }

    /**
     * @brief 現在の図形状態から実行可能な行動マスクを生成する。
     * @return {boolean[]} 長さ13の行動許可フラグ配列。
     */
    getActionMask() {
        const e = this.entities();
        const ptN = e.points.length;
        const lnN = e.lines.length;
        const cirN = e.circles.length;
        const mask = new Array(ACTION_COUNT).fill(false);
        mask[0] = ptN < 8;                                        // add_free_point
        mask[1] = ptN >= 2 && lnN < 12;                           // add_segment
        mask[2] = lnN >= 1 && ptN < 10;                           // add_point_on_line
        mask[3] = ptN >= 2 && cirN < 3;                           // add_circle
        mask[4] = cirN >= 1 && ptN < 10;                          // add_point_on_circle
        mask[5] = lnN >= 1 && ptN >= 3 && lnN < 12;               // add_parallel_line
        mask[6] = lnN >= 1 && ptN >= 2 && lnN < 12;               // add_perpendicular_line
        mask[7] = (lnN + cirN) >= 2 && ptN < 12;                  // add_intersection
        mask[8] = lnN >= 2 && (e.angles.length < 8 || e.lengths.length < 8); // add_probes
        mask[9] = (e.angles.length >= 2 || e.lengths.length >= 2) && this.constraintCount < 4;
        mask[10] = lnN >= 2 && this.constraintCount < 4;
        mask[11] = lnN >= 2 && this.constraintCount < 4;
        mask[12] = this.stepCount >= 4 && ptN >= 3 && lnN >= 2;   // finish_and_discover
        if (!mask.some(Boolean)) {
            mask[12] = true;
        }
        return mask;
    }

    /**
     * @brief 配列から擬似乱数で1要素を選択する。
     * @param {Array} arr 選択元配列。
     * @return {unknown} 選択された要素。
     */
    pick(arr) {
        return arr[Math.floor(this.rng() * arr.length)];
    }

    /**
     * @brief 点座標の有限性・範囲・最小間隔および論理矛盾の有無を検査する。
     * @return {boolean} 幾何状態が健全であればtrue。
     */
    isGeometryHealthy() {
        const { points } = this.entities();
        for (const p of points) {
            if (!Number.isFinite(p.position.x) || !Number.isFinite(p.position.y)) {
                return false;
            }
            if (Math.abs(p.position.x) > 5.0 || Math.abs(p.position.y) > 2.6) {
                return false;
            }
        }
        for (let i = 0; i < points.length; i++) {
            for (let j = i + 1; j < points.length; j++) {
                if (points[i].position.distance(points[j].position) < 0.12) {
                    return false;
                }
            }
        }
        return !hasContradiction(this.handle.env);
    }

    /**
     * @brief 交差する直線ペアへの角記号および線分への長さ記号を自動で追加する。
     * @param {number} maxAdd 追加する最大件数目安。
     * @return {Promise<boolean>} 1件以上追加できた場合はtrue。
     */
    async addAutoProbes(maxAdd = 3) {
        const { env } = this.handle;
        const e = this.entities();
        let added = 0;
        // 交差する2直線から角記号を作成
        for (let i = 0; i < e.lines.length && added < maxAdd; i++) {
            for (let j = i + 1; j < e.lines.length && added < maxAdd; j++) {
                const l1 = e.lines[i];
                const l2 = e.lines[j];
                const common = runtime.relations.getCommonPointOfLines(env, l1, l2);
                if (!common) continue;
                const p1 = clickPosForShape(l1);
                const p2 = clickPosForShape(l2);
                if (p1.distance(common.position) < 0.05 || p2.distance(common.position) < 0.05) continue;
                try {
                    const ok = await runOpsOnEnv(env, this.ops, [
                        { op: "tool", name: "AngleBuilder" },
                        { op: "click", x: round4(p1.x), y: round4(p1.y), shapeId: l1.id },
                        { op: "click", x: round4(p2.x), y: round4(p2.y), shapeId: l2.id },
                    ]);
                    if (ok) added++;
                }
                catch { /* ignore invalid angle click */ }
            }
        }
        // 線分両端点から長さ記号を作成
        for (const ln of e.lines) {
            if (added >= maxAdd + 2) break;
            if (!ln.pointA || !ln.pointB) continue;
            const key = plane.pairKey(ln.pointA, ln.pointB);
            if (env.relations.pointsToLengthSymbol.get(key) !== undefined) continue;
            try {
                const ok = await runOpsOnEnv(env, this.ops, [
                    { op: "tool", name: "LengthSymbolBuilder" },
                    { op: "click", x: round4(ln.pointA.position.x), y: round4(ln.pointA.position.y), shapeId: ln.pointA.id },
                    { op: "click", x: round4(ln.pointB.position.x), y: round4(ln.pointB.position.y), shapeId: ln.pointB.id },
                ]);
                if (ok) added++;
            }
            catch { /* ignore */ }
        }
        return added > 0;
    }

    /**
     * @brief エピソードを終了し、不変性質発見と往復検証により問題JSONを生成する。
     * @return {Promise<object>} 終了観測・妥当性・生成問題を含む結果オブジェクト。
     */
    async finishAndDiscover() {
        await this.addAutoProbes(4);
        if (!this.isGeometryHealthy()) {
            return { obs: this.getObs(), actionMask: this.getActionMask(), done: true, valid: false, degenerate: true, problem: null };
        }
        const theoremStartIndex = this.ops.length;
        const results = discoverInvariantProperties(this.handle.env, {
            trials: 6,
            ratio: 0.08,
            seed: (this.seed ^ 0x9e3779b9) >>> 0,
            includeSegments: false,
            includeLengthRatio: false,
        });
        const nonTrivial = results.filter(
            (r) => r.invariant && r.validTrials >= 3 && !isPropertyCandidateAlreadyEstablished(this.handle.env, r.candidate)
        );
        for (const entry of nonTrivial.slice(0, 4)) {
            const marker = buildGoalMarkerOps(entry.candidate);
            if (!marker) continue;
            const drawingJson = {
                version: 4,
                operations: this.ops.concat(marker.ops),
                theoremStartIndex,
                theoremConclusionShapeIds: marker.conclusionIds,
                autoGenerated: {
                    generator: "teacher_rl",
                    propertyKind: entry.candidate.kind,
                    seed: this.seed,
                    validTrials: entry.validTrials,
                    passedTrials: entry.passedTrials,
                },
            };
            const ok = await verifyRoundTripProblem(drawingJson, entry.candidate.kind);
            if (ok) {
                const e = this.entities();
                const signature = [
                    entry.candidate.kind,
                    `p${Math.min(12, e.points.length)}`,
                    `l${Math.min(12, e.lines.length)}`,
                    `c${Math.min(4, e.circles.length)}`,
                    `k${this.constraintCount}`,
                ].join(":");
                return {
                    obs: this.getObs(),
                    actionMask: this.getActionMask(),
                    done: true,
                    valid: true,
                    degenerate: false,
                    problem: {
                        propertyKind: entry.candidate.kind,
                        signature,
                        drawingJson,
                    },
                };
            }
        }
        return { obs: this.getObs(), actionMask: this.getActionMask(), done: true, valid: false, degenerate: false, problem: null };
    }

    /**
     * @brief 指定された離散行動IDを1ステップ実行する。
     * @param {number} actionId 0〜12の離散行動ID。
     * @return {Promise<object>} ステップ後の観測・行動マスク・終了状態。
     */
    async step(actionId) {
        this.stepCount++;
        const act = Number(actionId);
        if (act === 12 || this.stepCount >= this.maxSteps) {
            try {
                return await this.finishAndDiscover();
            }
            catch {
                return { obs: this.getObs(), actionMask: this.getActionMask(), done: true, valid: false, degenerate: true, problem: null };
            }
        }
        const { env } = this.handle;
        const e = this.entities();
        let ok = false;
        try {
            if (act === 0) {
                const x = round4((this.rng() - 0.5) * 5.2);
                const y = round4((this.rng() - 0.5) * 3.4);
                ok = await runOpsOnEnv(env, this.ops, [{ op: "tool", name: "PointBuilder" }, { op: "click", x, y }]);
            }
            else if (act === 1 && e.points.length >= 2) {
                const p1 = this.pick(e.points);
                const others = e.points.filter((p) => p !== p1);
                const p2 = this.pick(others);
                ok = await runOpsOnEnv(env, this.ops, [
                    { op: "tool", name: "LineSegmentBuilder" },
                    { op: "click", x: round4(p1.position.x), y: round4(p1.position.y), shapeId: p1.id },
                    { op: "click", x: round4(p2.position.x), y: round4(p2.position.y), shapeId: p2.id },
                ]);
            }
            else if (act === 2 && e.lines.length >= 1) {
                const ln = this.pick(e.lines);
                const t = 0.25 + this.rng() * 0.5;
                const pos = ln.pointB
                    ? ln.pointA.position.add(ln.pointB.position.sub(ln.pointA.position).mul(t))
                    : ln.pointA.position.add(ln.e.mul((this.rng() - 0.5) * 2.0));
                ok = await runOpsOnEnv(env, this.ops, [
                    { op: "tool", name: "PointBuilder" },
                    { op: "click", x: round4(pos.x), y: round4(pos.y), shapeId: ln.id },
                ]);
            }
            else if (act === 3 && e.points.length >= 2) {
                const c = this.pick(e.points);
                const p = this.pick(e.points.filter((x) => x !== c));
                ok = await runOpsOnEnv(env, this.ops, [
                    { op: "tool", name: "CircleByPointBuilder" },
                    { op: "click", x: round4(c.position.x), y: round4(c.position.y), shapeId: c.id },
                    { op: "click", x: round4(p.position.x), y: round4(p.position.y), shapeId: p.id },
                ]);
            }
            else if (act === 4 && e.circles.length >= 1) {
                const cir = this.pick(e.circles);
                const ang = this.rng() * 2 * Math.PI;
                const r = cir.radius();
                const pos = cir.center.position.add(new i18n.Vec2(Math.cos(ang) * r, Math.sin(ang) * r));
                ok = await runOpsOnEnv(env, this.ops, [
                    { op: "tool", name: "PointBuilder" },
                    { op: "click", x: round4(pos.x), y: round4(pos.y), shapeId: cir.id },
                ]);
            }
            else if (act === 5 && e.lines.length >= 1 && e.points.length >= 1) {
                const ln = this.pick(e.lines);
                const offPts = e.points.filter((p) => !ln.includesPoint(p));
                if (offPts.length > 0) {
                    const pt = this.pick(offPts);
                    const lp = clickPosForShape(ln);
                    ok = await runOpsOnEnv(env, this.ops, [
                        { op: "tool", name: "ParallelLineBuilder" },
                        { op: "click", x: round4(lp.x), y: round4(lp.y), shapeId: ln.id },
                        { op: "click", x: round4(pt.position.x), y: round4(pt.position.y), shapeId: pt.id },
                    ]);
                }
            }
            else if (act === 6 && e.lines.length >= 1 && e.points.length >= 1) {
                const ln = this.pick(e.lines);
                const onPts = e.points.filter((p) => ln.includesPoint(p));
                if (onPts.length > 0) {
                    const pt = this.pick(onPts);
                    const lp = clickPosForShape(ln);
                    ok = await runOpsOnEnv(env, this.ops, [
                        { op: "tool", name: "PerpendicularLineBuilder" },
                        { op: "click", x: round4(lp.x), y: round4(lp.y), shapeId: ln.id },
                        { op: "click", x: round4(pt.position.x), y: round4(pt.position.y), shapeId: pt.id },
                    ]);
                }
            }
            else if (act === 7 && (e.lines.length + e.circles.length) >= 2) {
                const curves = [...e.lines, ...e.circles];
                const s1 = this.pick(curves);
                const s2 = this.pick(curves.filter((x) => x !== s1));
                const p1 = clickPosForShape(s1);
                const p2 = clickPosForShape(s2);
                ok = await runOpsOnEnv(env, this.ops, [
                    { op: "tool", name: "IntersectionBuilder" },
                    { op: "click", x: round4(p1.x), y: round4(p1.y), shapeId: s1.id },
                    { op: "click", x: round4(p2.x), y: round4(p2.y), shapeId: s2.id },
                ]);
            }
            else if (act === 8) {
                ok = await this.addAutoProbes(2);
            }
            else if (act === 9) {
                const pool = e.lengths.length >= 2 && (e.angles.length < 2 || this.rng() < 0.5) ? e.lengths : e.angles;
                if (pool.length >= 2) {
                    const a = this.pick(pool);
                    const b = this.pick(pool.filter((x) => x !== a));
                    const pa = clickPosForShape(a);
                    const pb = clickPosForShape(b);
                    ok = await runOpsOnEnv(env, this.ops, [
                        { op: "tool", name: "EqualityConstraintBuilder" },
                        { op: "click", x: round4(pa.x), y: round4(pa.y), shapeId: a.id },
                        { op: "click", x: round4(pb.x), y: round4(pb.y), shapeId: b.id },
                    ]);
                    if (ok) this.constraintCount++;
                }
            }
            else if (act === 10 && e.lines.length >= 2) {
                const l1 = this.pick(e.lines);
                const l2 = this.pick(e.lines.filter((x) => x !== l1));
                const p1 = clickPosForShape(l1);
                const p2 = clickPosForShape(l2);
                ok = await runOpsOnEnv(env, this.ops, [
                    { op: "tool", name: "ParallelConstraintBuilder" },
                    { op: "click", x: round4(p1.x), y: round4(p1.y), shapeId: l1.id },
                    { op: "click", x: round4(p2.x), y: round4(p2.y), shapeId: l2.id },
                ]);
                if (ok) this.constraintCount++;
            }
            else if (act === 11 && e.lines.length >= 2) {
                const l1 = this.pick(e.lines);
                const l2 = this.pick(e.lines.filter((x) => x !== l1));
                const p1 = clickPosForShape(l1);
                const p2 = clickPosForShape(l2);
                ok = await runOpsOnEnv(env, this.ops, [
                    { op: "tool", name: "PerpendicularConstraintBuilder" },
                    { op: "click", x: round4(p1.x), y: round4(p1.y), shapeId: l1.id },
                    { op: "click", x: round4(p2.x), y: round4(p2.y), shapeId: l2.id },
                ]);
                if (ok) this.constraintCount++;
            }
        }
        catch {
            ok = false;
        }

        this.lastFailed = ok ? 0 : 1;
        if (!this.isGeometryHealthy()) {
            return { obs: this.getObs(), actionMask: this.getActionMask(), done: true, valid: false, degenerate: true, problem: null };
        }
        return { obs: this.getObs(), actionMask: this.getActionMask(), done: false, valid: ok, degenerate: false, problem: null };
    }
}

/**
 * @brief 常駐ワーカーが保持する現在の教師エピソードインスタンス。
 */
const episode = new TeacherEpisode();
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
    if (!trimmed) return;
    let req;
    try {
        req = JSON.parse(trimmed);
    }
    catch (err) {
        origWrite(JSON.stringify({ id: null, ok: false, error: String(err) }) + "\n");
        return;
    }
    const { id, method, params = [] } = req;
    if (method === "shutdown") {
        episode.dispose();
        origWrite(JSON.stringify({ id, ok: true, result: "bye" }) + "\n");
        process.exit(0);
    }
    try {
        let result;
        if (method === "reset") {
            result = await episode.reset(...params);
        }
        else if (method === "step") {
            result = await episode.step(...params);
        }
        else {
            throw new Error(`Unknown method: ${method}`);
        }
        origWrite(JSON.stringify({ id, ok: true, result }) + "\n");
    }
    catch (err) {
        origWrite(JSON.stringify({ id, ok: false, error: err instanceof Error ? err.message : String(err) }) + "\n");
    }
});
