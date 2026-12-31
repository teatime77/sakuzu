/**
 * @file src/ts/app/tutorial.ts
 * @brief 左ペインのチュートリアルUI・お手本再生・リアルタイム課題判定・花火/桜吹雪演出・ファンファーレ音を1ファイルで管理する。
 */
import { fetchText, onLanguageChange, PlayMode, setI18nText, setI18nTitle, t, textLanguageCode, Vec2 } from "@i18n";
import { AbstractLine, AlgebraDeduction, Angle, CircleArc, Env, loadOperationsJSON, playBack, Point, Polygon, PseudoEquation, WorkspaceDom } from "@plane";
import { isPlaying, runPlayback, stop } from "./playback_control";

/**
 * @brief チュートリアル目録JSON（public/tutorials/index.json）のコース定義。
 */
interface TutorialCourseEntry {
    /**
     * @brief コース識別子（フォルダー名と一致）。
     */
    readonly id: string;
    /**
     * @brief コースに属するレッスンJSONの相対パス一覧。
     */
    readonly lessons: readonly string[];
}

/**
 * @brief チュートリアル目録JSONの全体構造。
 */
interface TutorialIndex {
    /**
     * @brief 目録形式バージョン。
     */
    readonly version: number;
    /**
     * @brief コース一覧。
     */
    readonly courses: readonly TutorialCourseEntry[];
}

/**
 * @brief チュートリアル手順1件の表示定義。
 */
interface TutorialStepSpec {
    /**
     * @brief public/plane/images配下のアイコンファイル名。
     */
    readonly icon: string;
    /**
     * @brief コース翻訳辞書内の説明文キー。
     */
    readonly key: string;
}

/**
 * @brief 既存作図JSONから一部区間を読み込む参照定義。
 */
interface DrawingSliceRef {
    /**
     * @brief public/drawings配下の相対パス。
     */
    readonly path: string;
    /**
     * @brief theoremStartIndex直前まで読み込む場合はtrue。
     */
    readonly untilTheoremStart?: boolean;
    /**
     * @brief 開始操作インデックス（含む）。
     */
    readonly fromIndex?: number;
    /**
     * @brief 終了操作インデックス（含まない）。
     */
    readonly toIndex?: number;
}

/**
 * @brief 宣言的なレッスン達成条件。
 */
type TutorialGoal =
    | { readonly type: "shapes"; readonly minCounts: Readonly<Record<string, number>> }
    | { readonly type: "lineKind"; readonly kind: number }
    | { readonly type: "relation"; readonly kind: "equal_length" | "equal_angle" | "parallel" | "perpendicular"; readonly minPairs: number }
    | { readonly type: "theoremApplied"; readonly minCount: number }
    | { readonly type: "pseudoEquationAndAlgebra"; readonly minPseudoEquations: number; readonly minAlgebra: number }
    | { readonly type: "caseSplit"; readonly minBranches: number }
    | { readonly type: "equalAngles"; readonly angleIds: readonly [string, string] }
    | { readonly type: "perpendicularBisector"; readonly pointAId: string; readonly pointBId: string }
    | { readonly type: "equilateralTriangle"; readonly pointAId: string; readonly pointBId: string }
    | { readonly type: "angleBisector"; readonly vertexId: string; readonly pointAId: string; readonly pointBId: string };

/**
 * @brief 単一レッスンJSONの定義構造。
 */
interface TutorialLesson {
    /**
     * @brief レッスン識別子。
     */
    readonly id: string;
    /**
     * @brief 所属コース識別子。
     */
    readonly courseId: string;
    /**
     * @brief クリア時の視覚演出種別。
     */
    readonly effect?: "fireworks" | "sakura" | "both";
    /**
     * @brief アイコン付き手順一覧。
     */
    readonly steps: readonly TutorialStepSpec[];
    /**
     * @brief 初期図形を構成する操作列（直接指定）。
     */
    readonly initialOperations?: readonly Record<string, unknown>[];
    /**
     * @brief 初期図形を構成する既存作図JSON参照。
     */
    readonly initialDrawing?: DrawingSliceRef;
    /**
     * @brief お手本で再生する操作列（直接指定）。
     */
    readonly demoOperations?: readonly Record<string, unknown>[];
    /**
     * @brief お手本で再生する既存作図JSON参照。
     */
    readonly demoDrawing?: DrawingSliceRef;
    /**
     * @brief クリア判定条件。
     */
    readonly goal: TutorialGoal;
}

/**
 * @brief フラット化したレッスン参照項目。
 */
interface FlatLessonRef {
    /**
     * @brief コース識別子。
     */
    readonly courseId: string;
    /**
     * @brief レッスンJSON相対パス。
     */
    readonly lessonPath: string;
    /**
     * @brief 永続化・識別用キー。
     */
    readonly fullId: string;
}

/**
 * @brief localStorageのクリア済みレッスン保存キー。
 */
const COMPLETED_STORAGE_KEY = "sakuzu.tutorial.completed";
/**
 * @brief localStorageの効果音ミュート保存キー。
 */
const MUTED_STORAGE_KEY = "sakuzu.tutorial.muted";

/**
 * @brief クリア時のファンファーレ音をWeb Audio APIで合成再生する。
 */
function playFanfareSound(): void {
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx === undefined) {
        return;
    }
    try {
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        const notes: readonly [number, number, number][] = [
            [523.25, 0.0, 0.14],
            [659.25, 0.12, 0.14],
            [783.99, 0.24, 0.14],
            [1046.5, 0.38, 0.45],
            [783.99, 0.38, 0.45],
            [659.25, 0.38, 0.45],
        ];
        for (const [freq, startOffset, duration] of notes) {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "triangle";
            osc.frequency.setValueAtTime(freq, now + startOffset);
            gain.gain.setValueAtTime(0.0001, now + startOffset);
            gain.gain.exponentialRampToValueAtTime(0.14, now + startOffset + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + startOffset);
            osc.stop(now + startOffset + duration + 0.05);
        }
        window.setTimeout(() => {
            void ctx.close();
        }, 1200);
    }
    catch {
        // 音声再生不可の環境では黙ってスキップする。
    }
}

/**
 * @brief 画面全体へ花火・桜吹雪のパーティクル演出を約2.8秒間再生する。
 * @param effect 演出種別（fireworks / sakura / both）。
 */
function playCelebrationOverlay(effect: "fireworks" | "sakura" | "both"): void {
    const canvas = document.createElement("canvas");
    canvas.className = "tutorial-celebration-canvas";
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    document.body.append(canvas);

    const ctx = canvas.getContext("2d");
    if (ctx === null) {
        canvas.remove();
        return;
    }

    interface Spark {
        /**
         * @brief X座標（px）。
         */
        x: number;
        /**
         * @brief Y座標（px）。
         */
        y: number;
        /**
         * @brief X方向速度。
         */
        vx: number;
        /**
         * @brief Y方向速度。
         */
        vy: number;
        /**
         * @brief 残寿命（0〜1）。
         */
        life: number;
        /**
         * @brief 描画色。
         */
        color: string;
        /**
         * @brief 粒子サイズ（px）。
         */
        size: number;
    }

    interface Petal {
        /**
         * @brief X座標（px）。
         */
        x: number;
        /**
         * @brief Y座標（px）。
         */
        y: number;
        /**
         * @brief 横揺れ速度。
         */
        vx: number;
        /**
         * @brief 落下速度。
         */
        vy: number;
        /**
         * @brief 回転角（rad）。
         */
        rot: number;
        /**
         * @brief 回転速度。
         */
        vrot: number;
        /**
         * @brief 花びらサイズ（px）。
         */
        size: number;
        /**
         * @brief 描画色。
         */
        color: string;
    }

    const sparks: Spark[] = [];
    const petals: Petal[] = [];
    const fireworkColors = ["#ff4d6d", "#ffd166", "#4cc9f0", "#80ed99", "#c77dff", "#ff9f1c"];
    const sakuraColors = ["#ffb7c5", "#ffc8dd", "#ffafcc", "#ffe5ec"];

    /**
     * @brief 指定座標に花火パーティクルの爆発を追加する。
     * @param cx 中心X座標。
     * @param cy 中心Y座標。
     */
    const spawnBurst = (cx: number, cy: number): void => {
        const count = 42;
        for (let i = 0; i < count; i++) {
            const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.15;
            const speed = 2.0 + Math.random() * 5.2;
            sparks.push({
                x: cx,
                y: cy,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 1.2,
                life: 1.0,
                color: fireworkColors[i % fireworkColors.length],
                size: 2.5 + Math.random() * 2.5,
            });
        }
    };

    const showFireworks = effect === "fireworks" || effect === "both";
    const showSakura = effect === "sakura" || effect === "both";

    if (showFireworks) {
        spawnBurst(canvas.width * 0.38, canvas.height * 0.32);
        spawnBurst(canvas.width * 0.68, canvas.height * 0.28);
        window.setTimeout(() => spawnBurst(canvas.width * 0.54, canvas.height * 0.42), 380);
        window.setTimeout(() => spawnBurst(canvas.width * 0.76, canvas.height * 0.45), 760);
    }

    if (showSakura) {
        for (let i = 0; i < 65; i++) {
            petals.push({
                x: Math.random() * canvas.width,
                y: -20 - Math.random() * canvas.height * 0.5,
                vx: (Math.random() - 0.35) * 2.2,
                vy: 1.8 + Math.random() * 2.6,
                rot: Math.random() * Math.PI * 2,
                vrot: (Math.random() - 0.5) * 0.1,
                size: 7 + Math.random() * 6,
                color: sakuraColors[i % sakuraColors.length],
            });
        }
    }

    const startTime = performance.now();
    const durationMs = 2800;

    /**
     * @brief 1フレーム分の演出を描画し、終了時刻まで継続する。
     * @param now 現在時刻（ms）。
     */
    const tick = (now: number): void => {
        const elapsed = now - startTime;
        if (elapsed >= durationMs) {
            canvas.remove();
            return;
        }
        const fadeOut = elapsed > durationMs - 600 ? (durationMs - elapsed) / 600 : 1.0;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        for (let i = sparks.length - 1; i >= 0; i--) {
            const sp = sparks[i];
            sp.x += sp.vx;
            sp.y += sp.vy;
            sp.vy += 0.11;
            sp.vx *= 0.985;
            sp.life -= 0.015;
            if (sp.life <= 0) {
                sparks.splice(i, 1);
                continue;
            }
            ctx.save();
            ctx.globalAlpha = Math.max(0, sp.life * fadeOut);
            ctx.fillStyle = sp.color;
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, sp.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        for (const pt of petals) {
            pt.x += pt.vx + Math.sin(elapsed * 0.004 + pt.rot) * 0.9;
            pt.y += pt.vy;
            pt.rot += pt.vrot;
            ctx.save();
            ctx.translate(pt.x, pt.y);
            ctx.rotate(pt.rot);
            ctx.globalAlpha = 0.92 * fadeOut;
            ctx.fillStyle = pt.color;
            ctx.beginPath();
            ctx.ellipse(0, 0, pt.size, pt.size * 0.55, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        window.requestAnimationFrame(tick);
    };

    window.requestAnimationFrame(tick);
}

/**
 * @brief 作図環境に対して宣言的なクリア条件が達成されているか評価する。
 * @param env 評価対象の作図環境。
 * @param goal 判定するクリア条件。
 * @return 条件を満たしていればtrue。
 */
function evaluateTutorialGoal(env: Env, goal: TutorialGoal): boolean {
    if (env.view === undefined) {
        return false;
    }
    const shapes = env.view.allRealShapes();

    switch (goal.type) {
        case "shapes": {
            for (const [kind, minCount] of Object.entries(goal.minCounts)) {
                let count = 0;
                for (const s of shapes) {
                    if (kind === "Circle" && s instanceof CircleArc) {
                        count++;
                    }
                    else if (kind === "Intersection" && s.constructor.name.endsWith("Intersection")) {
                        count++;
                    }
                    else if (kind === "Polygon" && s instanceof Polygon) {
                        count++;
                    }
                    else if (s.constructor.name === kind) {
                        count++;
                    }
                }
                if (count < minCount) {
                    return false;
                }
            }
            return true;
        }
        case "lineKind": {
            return shapes.some(
                /**
                 * @brief 指定した線種の直線が存在するか調べる。
                 * @param s 検査対象の図形。
                 * @return 一致すればtrue。
                 */
                s => s instanceof AbstractLine && s.lineKind === goal.kind);
        }
        case "relation": {
            if (goal.kind === "equal_length") {
                let pairGroups = 0;
                for (const group of env.relations.equalLengths) {
                    if (group.toArray().length >= 2) {
                        pairGroups++;
                    }
                }
                return pairGroups >= goal.minPairs;
            }
            if (goal.kind === "equal_angle") {
                let pairGroups = 0;
                for (const [side0, side1] of env.relations.supplementaryAngles) {
                    if (side0.toArray().length >= 2) {
                        pairGroups++;
                    }
                    if (side1.toArray().length >= 2) {
                        pairGroups++;
                    }
                }
                return pairGroups >= goal.minPairs;
            }
            if (goal.kind === "parallel") {
                let groups = 0;
                for (const [a, b] of env.relations.perpendicularPairs) {
                    if (a.toArray().length >= 2 || b.toArray().length >= 2) {
                        groups++;
                    }
                }
                return groups >= goal.minPairs;
            }
            let perpGroups = 0;
            for (const [a, b] of env.relations.perpendicularPairs) {
                if (a.toArray().length >= 1 && b.toArray().length >= 1) {
                    perpGroups++;
                }
            }
            return perpGroups >= goal.minPairs;
        }
        case "theoremApplied": {
            let count = 0;
            for (const s of shapes) {
                if (s.constructor.name === "TheoremApplication") {
                    count++;
                }
            }
            return count >= goal.minCount;
        }
        case "pseudoEquationAndAlgebra": {
            let pseudoCount = 0;
            let algebraCount = 0;
            for (const s of shapes) {
                if (s instanceof PseudoEquation) {
                    pseudoCount++;
                }
                if (s instanceof AlgebraDeduction) {
                    algebraCount++;
                }
            }
            return pseudoCount >= goal.minPseudoEquations && algebraCount >= goal.minAlgebra;
        }
        case "caseSplit": {
            return env.caseTree.hasBranches() && env.caseTree.root.children.length >= goal.minBranches;
        }
        case "equalAngles": {
            const a1 = env.idMap.get(goal.angleIds[0]);
            const a2 = env.idMap.get(goal.angleIds[1]);
            if (!(a1 instanceof Angle) || !(a2 instanceof Angle)) {
                return false;
            }
            return env.relations.angleEquivStore.areSameSide(a1, a2);
        }
        case "perpendicularBisector": {
            const ptA = env.idMap.get(goal.pointAId);
            const ptB = env.idMap.get(goal.pointBId);
            if (!(ptA instanceof Point) || !(ptB instanceof Point)) {
                return false;
            }
            const circles = shapes.filter(
                /**
                 * @brief 円図形かどうか判定する。
                 * @param s 図形。
                 * @return 円ならtrue。
                 */
                s => s instanceof CircleArc);
            if (circles.length < 2) {
                return false;
            }
            const mid = ptA.position.add(ptB.position).mul(0.5);
            const ab = ptB.position.sub(ptA.position).unit();
            for (const s of shapes) {
                if (s instanceof AbstractLine) {
                    const perpErr = Math.abs(s.e.dot(ab));
                    const dist = Math.abs(mid.sub(s.pointA.position).dot(s.normal()));
                    if (perpErr < 0.03 && dist < 0.08) {
                        return true;
                    }
                }
            }
            return false;
        }
        case "equilateralTriangle": {
            const ptA = env.idMap.get(goal.pointAId);
            const ptB = env.idMap.get(goal.pointBId);
            if (!(ptA instanceof Point) || !(ptB instanceof Point)) {
                return false;
            }
            const sideLen = ptA.position.distance(ptB.position);
            if (sideLen < 1e-3) {
                return false;
            }
            const lines = shapes.filter(
                /**
                 * @brief 線分・直線かどうか判定する。
                 * @param s 図形。
                 * @return 線ならtrue。
                 */
                s => s instanceof AbstractLine) as AbstractLine[];
            const hasEdge = (p1: Point, p2: Point): boolean => {
                for (const ln of lines) {
                    const n = ln.normal();
                    const d1 = Math.abs(p1.position.sub(ln.pointA.position).dot(n));
                    const d2 = Math.abs(p2.position.sub(ln.pointA.position).dot(n));
                    if (d1 < 0.08 && d2 < 0.08) {
                        return true;
                    }
                }
                return false;
            };
            for (const s of shapes) {
                if (s instanceof Point && s !== ptA && s !== ptB) {
                    const dA = s.position.distance(ptA.position);
                    const dB = s.position.distance(ptB.position);
                    if (Math.abs(dA - sideLen) < 0.08 && Math.abs(dB - sideLen) < 0.08) {
                        if (hasEdge(ptA, s) && hasEdge(ptB, s)) {
                            return true;
                        }
                    }
                }
            }
            return false;
        }
        case "angleBisector": {
            const v = env.idMap.get(goal.vertexId);
            const a = env.idMap.get(goal.pointAId);
            const b = env.idMap.get(goal.pointBId);
            if (!(v instanceof Point) || !(a instanceof Point) || !(b instanceof Point)) {
                return false;
            }
            const ua = a.position.sub(v.position).unit();
            const ub = b.position.sub(v.position).unit();
            const bisectorDir = ua.add(ub).unit();
            for (const s of shapes) {
                if (s instanceof AbstractLine) {
                    const distV = Math.abs(v.position.sub(s.pointA.position).dot(s.normal()));
                    const cross = Math.abs(s.e.x * bisectorDir.y - s.e.y * bisectorDir.x);
                    if (distV < 0.08 && cross < 0.04) {
                        return true;
                    }
                }
            }
            return false;
        }
    }
}

/**
 * @brief 左ペインのインタラクティブチュートリアル全体を管理するコントローラー。
 */
export class TutorialController {
    /**
     * @brief 左ペインのルートDOM要素。
     */
    readonly pane: HTMLElement;
    /**
     * @brief 読込済みの目録データ。
     */
    private index: TutorialIndex | undefined;
    /**
     * @brief 全コースを順に並べたレッスン参照配列。
     */
    private flatLessons: FlatLessonRef[] = [];
    /**
     * @brief 読込済みのレッスンJSONキャッシュ。
     */
    private readonly lessonCache = new Map<string, TutorialLesson>();
    /**
     * @brief 読込済みのコース別翻訳辞書キャッシュ。
     */
    private readonly courseLocaleCache = new Map<string, Record<string, string>>();
    /**
     * @brief 読込済みの既存作図JSONキャッシュ。
     */
    private readonly drawingCache = new Map<string, { operations: Record<string, unknown>[]; theoremStartIndex?: number }>();
    /**
     * @brief クリア済みレッスンのfullId集合。
     */
    private readonly completedIds = new Set<string>();
    /**
     * @brief 効果音ミュート状態。
     */
    private soundMuted = false;
    /**
     * @brief 現在表示中のレッスン番号。
     */
    private currentIndex = 0;
    /**
     * @brief 現在のレッスンでチャレンジ中かどうか。
     */
    private challengeActive = false;
    /**
     * @brief 現在のレッスンで今回クリア演出を発火済みかどうか。
     */
    private clearedThisRun = false;
    /**
     * @brief お手本再生中かどうか。
     */
    private demoPlaying = false;
    /**
     * @brief チュートリアルペインが表示中かどうか。
     */
    private open = false;
    /**
     * @brief 遅延判定タイマーの識別子。
     */
    private evalTimer: number | undefined;

    /**
     * @brief レッスン選択ドロップダウン要素。
     */
    private readonly lessonSelect = document.createElement("select");
    /**
     * @brief 全体進捗テキスト要素。
     */
    private readonly progressText = document.createElement("div");
    /**
     * @brief 進捗バー塗り要素。
     */
    private readonly progressFill = document.createElement("div");
    /**
     * @brief レッスンタイトル要素。
     */
    private readonly lessonTitle = document.createElement("h3");
    /**
     * @brief レッスン説明文要素。
     */
    private readonly lessonDesc = document.createElement("p");
    /**
     * @brief 手順リスト要素。
     */
    private readonly stepList = document.createElement("ol");
    /**
     * @brief 現在のモード・クリア状態バナー要素。
     */
    private readonly stateBanner = document.createElement("div");
    /**
     * @brief お手本再生／停止ボタン。
     */
    private readonly demoButton = document.createElement("button");
    /**
     * @brief チャレンジ／やり直しボタン。
     */
    private readonly challengeButton = document.createElement("button");
    /**
     * @brief 前のレッスンボタン。
     */
    private readonly prevButton = document.createElement("button");
    /**
     * @brief 次のレッスンボタン。
     */
    private readonly nextButton = document.createElement("button");
    /**
     * @brief 効果音ミュート切替ボタン。
     */
    private readonly muteButton = document.createElement("button");
    /**
     * @brief ペインを閉じるボタン。
     */
    private readonly closeButton = document.createElement("button");

    /**
     * @brief チュートリアルコントローラーを初期化する。
     * @param env 対象の作図環境。
     * @param plane 対象の作図画面DOM。
     * @param reportError エラー通知コールバック。
     */
    constructor(
        /**
         * @brief 対象の作図環境。
         */
        private readonly env: Env,
        /**
         * @brief 対象の作図画面DOM。
         */
        private readonly plane: WorkspaceDom,
        /**
         * @brief エラー通知コールバック。
         */
        private readonly reportError: (error: unknown) => void
    ) {
        this.loadPersistedState();
        this.pane = this.buildPaneDom();
        this.pane.hidden = true;

        const signal = env.lifetime.signal;
        onLanguageChange(() => {
            if (this.open) {
                void this.refreshLanguage();
            }
        }, signal);

        const triggerCheck = (): void => {
            this.scheduleGoalEvaluation();
        };
        document.addEventListener("click", triggerCheck, { signal });
        document.addEventListener("pointerup", triggerCheck, { signal });
        signal.addEventListener("abort", () => {
            if (this.evalTimer !== undefined) {
                window.clearTimeout(this.evalTimer);
                this.evalTimer = undefined;
            }
        }, { once: true });
    }

    /**
     * @brief localStorageからクリア履歴とミュート状態を復元する。
     */
    private loadPersistedState(): void {
        try {
            const raw = window.localStorage.getItem(COMPLETED_STORAGE_KEY);
            if (raw !== null) {
                const arr = JSON.parse(raw) as unknown;
                if (Array.isArray(arr)) {
                    for (const item of arr) {
                        if (typeof item === "string") {
                            this.completedIds.add(item);
                        }
                    }
                }
            }
            this.soundMuted = window.localStorage.getItem(MUTED_STORAGE_KEY) === "1";
        }
        catch {
            // ストレージ利用不可環境では既定値で継続する。
        }
    }

    /**
     * @brief クリア履歴とミュート状態をlocalStorageへ保存する。
     */
    private persistState(): void {
        try {
            window.localStorage.setItem(COMPLETED_STORAGE_KEY, JSON.stringify(Array.from(this.completedIds)));
            window.localStorage.setItem(MUTED_STORAGE_KEY, this.soundMuted ? "1" : "0");
        }
        catch {
            // ストレージ利用不可環境では無視する。
        }
    }

    /**
     * @brief 左ペインDOMを構築する。
     * @return 生成したペイン要素。
     */
    private buildPaneDom(): HTMLElement {
        const aside = document.createElement("aside");
        aside.className = "plane-tutorial-pane";

        const header = document.createElement("div");
        header.className = "tutorial-header";

        const heading = document.createElement("h2");
        setI18nText(heading, "tutorial.title");

        const headerActions = document.createElement("div");
        headerActions.className = "tutorial-header-actions";

        this.muteButton.type = "button";
        this.muteButton.className = "tutorial-mini-btn";
        this.updateMuteButtonLabel();
        this.muteButton.addEventListener("click", () => {
            this.soundMuted = !this.soundMuted;
            this.persistState();
            this.updateMuteButtonLabel();
        });

        this.closeButton.type = "button";
        this.closeButton.className = "tutorial-mini-btn";
        this.closeButton.textContent = "×";
        setI18nTitle(this.closeButton, "common.close");
        this.closeButton.addEventListener("click", () => {
            this.setOpen(false);
        });

        headerActions.append(this.muteButton, this.closeButton);
        header.append(heading, headerActions);

        const navTop = document.createElement("div");
        navTop.className = "tutorial-selector";
        this.lessonSelect.className = "tutorial-select";
        this.lessonSelect.addEventListener("change", () => {
            const idx = parseInt(this.lessonSelect.value, 10);
            if (!Number.isNaN(idx)) {
                void this.selectLesson(idx);
            }
        });

        const progressWrap = document.createElement("div");
        progressWrap.className = "tutorial-progress-wrap";
        this.progressText.className = "tutorial-progress-text";
        const barTrack = document.createElement("div");
        barTrack.className = "tutorial-progress-track";
        this.progressFill.className = "tutorial-progress-fill";
        barTrack.append(this.progressFill);
        progressWrap.append(this.progressText, barTrack);
        navTop.append(this.lessonSelect, progressWrap);

        const body = document.createElement("div");
        body.className = "tutorial-body";
        this.lessonTitle.className = "tutorial-lesson-title";
        this.lessonDesc.className = "tutorial-lesson-desc";
        this.stepList.className = "tutorial-steps";
        this.stateBanner.className = "tutorial-state-banner";
        this.stateBanner.hidden = true;
        body.append(this.lessonTitle, this.lessonDesc, this.stepList, this.stateBanner);

        const actions = document.createElement("div");
        actions.className = "tutorial-actions";

        this.demoButton.type = "button";
        this.demoButton.className = "tutorial-btn tutorial-btn-demo";
        this.demoButton.addEventListener("click", () => {
            void this.handleDemoClick();
        });

        this.challengeButton.type = "button";
        this.challengeButton.className = "tutorial-btn tutorial-btn-challenge";
        this.challengeButton.addEventListener("click", () => {
            void this.startChallenge();
        });

        actions.append(this.demoButton, this.challengeButton);

        const footer = document.createElement("div");
        footer.className = "tutorial-footer";

        this.prevButton.type = "button";
        this.prevButton.className = "tutorial-btn";
        setI18nText(this.prevButton, "tutorial.prev");
        this.prevButton.addEventListener("click", () => {
            if (this.currentIndex > 0) {
                void this.selectLesson(this.currentIndex - 1);
            }
        });

        this.nextButton.type = "button";
        this.nextButton.className = "tutorial-btn tutorial-btn-primary";
        setI18nText(this.nextButton, "tutorial.next");
        this.nextButton.addEventListener("click", () => {
            if (this.currentIndex + 1 < this.flatLessons.length) {
                void this.selectLesson(this.currentIndex + 1);
            }
        });

        footer.append(this.prevButton, this.nextButton);
        aside.append(header, navTop, body, actions, footer);
        return aside;
    }

    /**
     * @brief 効果音ミュートボタンの表示を更新する。
     */
    private updateMuteButtonLabel(): void {
        this.muteButton.textContent = this.soundMuted ? "🔇" : "🔊";
        const key = this.soundMuted ? "tutorial.soundOff" : "tutorial.soundOn";
        setI18nTitle(this.muteButton, key);
    }

    /**
     * @brief チュートリアルペインの開閉状態を切り替える。
     * @param open 開く場合はtrue、閉じる場合はfalse。
     */
    async setOpen(open: boolean): Promise<void> {
        if (this.open === open) {
            return;
        }
        this.open = open;
        this.pane.hidden = !open;
        this.plane.tutorial_button.classList.toggle("is-active", open);
        this.plane.tutorial_button.setAttribute("aria-pressed", String(open));
        if (!open) {
            this.stopActiveDemo();
            this.challengeActive = false;
        }
        this.env.view?.resizeCanvas();
        if (open) {
            try {
                await this.ensureIndexLoaded();
                await this.selectLesson(this.currentIndex);
            }
            catch (error) {
                this.reportError(error);
            }
        }
    }

    /**
     * @brief チュートリアルペインが現在開いているか返す。
     * @return 開いている場合はtrue。
     */
    isOpen(): boolean {
        return this.open;
    }

    /**
     * @brief 目録JSONを一度だけ読み込む。
     */
    private async ensureIndexLoaded(): Promise<void> {
        if (this.index !== undefined) {
            return;
        }
        const text = await fetchText(`./tutorials/index.json?ver=${Date.now()}`);
        this.index = JSON.parse(text) as TutorialIndex;
        this.flatLessons = [];
        for (const course of this.index.courses) {
            for (const lessonPath of course.lessons) {
                this.flatLessons.push({
                    courseId: course.id,
                    lessonPath,
                    fullId: lessonPath.replace(/\.json$/i, ""),
                });
            }
        }
        for (const course of this.index.courses) {
            await this.loadCourseLocale(course.id, "eng");
            if (textLanguageCode !== "eng") {
                await this.loadCourseLocale(course.id, textLanguageCode);
            }
        }
        this.renderLessonSelector();
    }

    /**
     * @brief 指定コース・言語の翻訳JSONを読み込む。
     * @param courseId コース識別子。
     * @param langCode 3文字言語コード。
     */
    private async loadCourseLocale(courseId: string, langCode: string): Promise<void> {
        const cacheKey = `${langCode}:${courseId}`;
        if (this.courseLocaleCache.has(cacheKey)) {
            return;
        }
        const targetLang = langCode === "jpn" ? "jpn" : "eng";
        try {
            const text = await fetchText(`./tutorials/locales/${targetLang}/${courseId}.json?ver=${Date.now()}`);
            this.courseLocaleCache.set(cacheKey, JSON.parse(text) as Record<string, string>);
        }
        catch {
            this.courseLocaleCache.set(cacheKey, {});
        }
    }

    /**
     * @brief コース翻訳辞書から現在言語の文字列を取得する。
     * @param courseId コース識別子。
     * @param key 翻訳キー。
     * @return 解決後の表示文字列。
     */
    private lt(courseId: string, key: string): string {
        const active = this.courseLocaleCache.get(`${textLanguageCode}:${courseId}`);
        const eng = this.courseLocaleCache.get(`eng:${courseId}`);
        return active?.[key] ?? eng?.[key] ?? key;
    }

    /**
     * @brief レッスンJSONを読み込んでキャッシュする。
     * @param lessonPath public/tutorials基準の相対パス。
     * @return 読み込んだレッスン定義。
     */
    private async loadLesson(lessonPath: string): Promise<TutorialLesson> {
        const cached = this.lessonCache.get(lessonPath);
        if (cached !== undefined) {
            return cached;
        }
        const text = await fetchText(`./tutorials/${lessonPath}?ver=${Date.now()}`);
        const parsed = JSON.parse(text) as TutorialLesson;
        this.lessonCache.set(lessonPath, parsed);
        return parsed;
    }

    /**
     * @brief 既存作図JSONから操作列を抽出する。
     * @param ref 抽出元作図参照。
     * @return 操作オブジェクト配列。
     */
    private async loadDrawingSlice(ref: DrawingSliceRef): Promise<Record<string, unknown>[]> {
        let cached = this.drawingCache.get(ref.path);
        if (cached === undefined) {
            const text = await fetchText(`./drawings/${ref.path}?ver=${Date.now()}`);
            cached = JSON.parse(text) as { operations: Record<string, unknown>[]; theoremStartIndex?: number };
            this.drawingCache.set(ref.path, cached);
        }
        const ops = cached.operations ?? [];
        if (ref.untilTheoremStart) {
            const end = typeof cached.theoremStartIndex === "number" ? cached.theoremStartIndex : ops.length;
            return ops.slice(0, end);
        }
        return ops.slice(ref.fromIndex ?? 0, ref.toIndex);
    }

    /**
     * @brief レッスンの初期図形操作列を解決する。
     * @param lesson 対象レッスン。
     * @return 初期操作列。
     */
    private async resolveInitialOps(lesson: TutorialLesson): Promise<Record<string, unknown>[]> {
        if (lesson.initialDrawing !== undefined) {
            return this.loadDrawingSlice(lesson.initialDrawing);
        }
        return [...(lesson.initialOperations ?? [])];
    }

    /**
     * @brief レッスンのお手本操作列を解決する。
     * @param lesson 対象レッスン。
     * @return お手本操作列。
     */
    private async resolveDemoOps(lesson: TutorialLesson): Promise<Record<string, unknown>[]> {
        if (lesson.demoDrawing !== undefined) {
            return this.loadDrawingSlice(lesson.demoDrawing);
        }
        return [...(lesson.demoOperations ?? [])];
    }

    /**
     * @brief 言語変更時に全コース辞書を読み直し、左ペインを再描画する。
     */
    private async refreshLanguage(): Promise<void> {
        if (this.index === undefined) {
            return;
        }
        for (const course of this.index.courses) {
            await this.loadCourseLocale(course.id, textLanguageCode);
        }
        this.renderLessonSelector();
        this.updateMuteButtonLabel();
        const ref = this.flatLessons[this.currentIndex];
        if (ref !== undefined) {
            const lesson = await this.loadLesson(ref.lessonPath);
            this.renderCurrentLesson(lesson);
        }
    }

    /**
     * @brief コース・レッスン選択ドロップダウンと進捗バーを描画する。
     */
    private renderLessonSelector(): void {
        if (this.index === undefined) {
            return;
        }
        this.lessonSelect.replaceChildren();
        let flatIdx = 0;
        for (const course of this.index.courses) {
            const optgroup = document.createElement("optgroup");
            optgroup.label = this.lt(course.id, "course.title");
            for (const lessonPath of course.lessons) {
                const fullId = lessonPath.replace(/\.json$/i, "");
                const lessonId = fullId.replace(/^.*\//, "");
                const option = document.createElement("option");
                option.value = String(flatIdx);
                const mark = this.completedIds.has(fullId) ? "✅ " : "";
                option.textContent = `${mark}${this.lt(course.id, `${lessonId}.title`)}`;
                optgroup.append(option);
                flatIdx++;
            }
            this.lessonSelect.append(optgroup);
        }
        this.lessonSelect.value = String(this.currentIndex);

        const total = this.flatLessons.length;
        const done = this.flatLessons.filter(
            /**
             * @brief クリア済みかどうか判定する。
             * @param ref レッスン参照。
             * @return クリア済みならtrue。
             */
            ref => this.completedIds.has(ref.fullId)).length;
        this.progressText.textContent = t("tutorial.progress", { done, total });
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
        this.progressFill.style.width = `${pct}%`;
    }

    /**
     * @brief 指定番号のレッスンへ切り替え、初期図形をキャンバスへ復元する。
     * @param index 切替先のレッスン番号。
     */
    private async selectLesson(index: number): Promise<void> {
        if (index < 0 || index >= this.flatLessons.length) {
            return;
        }
        this.stopActiveDemo();
        this.currentIndex = index;
        this.challengeActive = false;
        this.clearedThisRun = false;

        const ref = this.flatLessons[index];
        await this.loadCourseLocale(ref.courseId, textLanguageCode);
        const lesson = await this.loadLesson(ref.lessonPath);

        this.renderLessonSelector();
        this.renderCurrentLesson(lesson);
        await this.resetCanvasToInitial(lesson);
        this.challengeActive = true;
        this.updateActionButtons();
    }

    /**
     * @brief 現在のレッスンのタイトル・説明文・アイコン付き手順を描画する。
     * @param lesson 表示対象のレッスン定義。
     */
    private renderCurrentLesson(lesson: TutorialLesson): void {
        this.lessonTitle.textContent = this.lt(lesson.courseId, `${lesson.id}.title`);
        this.lessonDesc.textContent = this.lt(lesson.courseId, `${lesson.id}.desc`);

        this.stepList.replaceChildren();
        for (const step of lesson.steps) {
            const li = document.createElement("li");
            li.className = "tutorial-step-item";
            const img = document.createElement("img");
            img.className = "tutorial-step-icon";
            img.src = `./plane/images/${step.icon}`;
            img.alt = "";
            const span = document.createElement("span");
            span.textContent = this.lt(lesson.courseId, step.key);
            li.append(img, span);
            this.stepList.append(li);
        }

        this.prevButton.disabled = this.currentIndex <= 0;
        this.nextButton.disabled = this.currentIndex + 1 >= this.flatLessons.length;
        this.updateActionButtons();
    }

    /**
     * @brief お手本・チャレンジボタンおよび状態バナーの表示を更新する。
     */
    private updateActionButtons(): void {
        setI18nText(this.demoButton, this.demoPlaying ? "tutorial.stopDemo" : "tutorial.demo");
        setI18nText(this.challengeButton, this.challengeActive ? "tutorial.retry" : "tutorial.challenge");
        this.demoButton.classList.toggle("is-active", this.demoPlaying);

        if (this.clearedThisRun) {
            this.stateBanner.hidden = false;
            this.stateBanner.className = "tutorial-state-banner is-cleared";
            this.stateBanner.textContent = `🎉 ${t("tutorial.cleared")}`;
        }
        else if (this.demoPlaying) {
            this.stateBanner.hidden = false;
            this.stateBanner.className = "tutorial-state-banner is-demo";
            this.stateBanner.textContent = t("tutorial.demoPlaying");
        }
        else if (this.challengeActive) {
            this.stateBanner.hidden = false;
            this.stateBanner.className = "tutorial-state-banner is-challenge";
            this.stateBanner.textContent = t("tutorial.challengeActive");
        }
        else {
            this.stateBanner.hidden = true;
        }
    }

    /**
     * @brief 現在の作図（または空キャンバス時の原点）がキャンバス中央へ来るよう表示範囲を調整する。
     */
    private centerViewOnShapes(): void {
        const view = this.env.view;
        if (view === undefined) {
            return;
        }
        view.resizeCanvas();
        const w = view.canvas.width;
        const h = view.canvas.height;
        if (w <= 0 || h <= 0) {
            return;
        }
        const spanY = view.max.y - view.min.y;
        const unitsPerPix = spanY > 0 ? spanY / h : 0.01;
        const newSpanX = unitsPerPix * w;
        const newSpanY = unitsPerPix * h;

        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const s of view.allRealShapes()) {
            if (!s.visible) {
                continue;
            }
            if (s instanceof Point) {
                minX = Math.min(minX, s.position.x);
                maxX = Math.max(maxX, s.position.x);
                minY = Math.min(minY, s.position.y);
                maxY = Math.max(maxY, s.position.y);
            }
            else if (s instanceof CircleArc) {
                const r = s.radius();
                if (Number.isFinite(r) && r > 0) {
                    minX = Math.min(minX, s.center.position.x - r);
                    maxX = Math.max(maxX, s.center.position.x + r);
                    minY = Math.min(minY, s.center.position.y - r);
                    maxY = Math.max(maxY, s.center.position.y + r);
                }
            }
        }
        const cx = Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0;
        const cy = Number.isFinite(minY) ? (minY + maxY) * 0.5 : 0;
        view.setMinMax(
            new Vec2(cx - newSpanX * 0.5, cy - newSpanY * 0.5),
            new Vec2(cx + newSpanX * 0.5, cy + newSpanY * 0.5)
        );
        view.dirty = true;
    }

    /**
     * @brief キャンバスを現在のレッスンの初期図形状態へ復元する。
     * @param lesson 対象レッスン。
     */
    private async resetCanvasToInitial(lesson: TutorialLesson): Promise<void> {
        const initOps = await this.resolveInitialOps(lesson);
        if (initOps.length === 0) {
            this.env.view.clearCanvas();
            this.centerViewOnShapes();
            return;
        }
        await runPlayback(this.env, async shouldStop => {
            const ops = await loadOperationsJSON(this.env, { version: 4, operations: initOps });
            if (shouldStop()) {
                return;
            }
            for (const op of ops) {
                this.env.view.addOperation(op);
            }
            this.env.playback.startIndex = NaN;
            await playBack(this.env, PlayMode.fastForward);
        });
        this.centerViewOnShapes();
    }

    /**
     * @brief 再生中のお手本を中断し、拡大ポインター表示を解除する。
     */
    private stopActiveDemo(): void {
        if (this.demoPlaying || isPlaying()) {
            stop(this.env);
        }
        this.demoPlaying = false;
        this.setDemoPointerLarge(false);
    }

    /**
     * @brief 仮想ポインターの拡大クラスを切り替える。
     * @param large 大きいカーソルにする場合はtrue。
     */
    private setDemoPointerLarge(large: boolean): void {
        this.env.pointerMove?.classList.toggle("is-tutorial-demo", large);
        this.env.pointer?.classList.toggle("is-tutorial-demo", large);
    }

    /**
     * @brief 「お手本」ボタン押下時にデモ再生または停止を実行する。
     */
    private async handleDemoClick(): Promise<void> {
        if (this.demoPlaying) {
            this.stopActiveDemo();
            this.updateActionButtons();
            return;
        }
        const ref = this.flatLessons[this.currentIndex];
        if (ref === undefined) {
            return;
        }
        try {
            const lesson = await this.loadLesson(ref.lessonPath);
            this.stopActiveDemo();
            this.challengeActive = false;
            this.clearedThisRun = false;
            this.demoPlaying = true;
            this.updateActionButtons();

            const initOps = await this.resolveInitialOps(lesson);
            const demoOps = await this.resolveDemoOps(lesson);
            const allOps = [...initOps, ...demoOps];

            await this.resetCanvasToInitial(lesson);
            this.setDemoPointerLarge(true);
            await runPlayback(this.env, async shouldStop => {
                const ops = await loadOperationsJSON(this.env, { version: 4, operations: allOps });
                if (shouldStop()) {
                    return;
                }
                for (const op of ops) {
                    this.env.view.addOperation(op);
                }
                if (initOps.length > 0 && initOps.length < allOps.length) {
                    this.env.playback.startIndex = initOps.length;
                }
                else {
                    this.env.playback.startIndex = NaN;
                }
                await playBack(this.env, PlayMode.normal);
            });
        }
        catch (error) {
            this.reportError(error);
        }
        finally {
            this.demoPlaying = false;
            this.setDemoPointerLarge(false);
            this.updateActionButtons();
        }
    }

    /**
     * @brief 「チャレンジ」ボタン押下時に初期図形へリセットしてユーザー操作を開始する。
     */
    private async startChallenge(): Promise<void> {
        const ref = this.flatLessons[this.currentIndex];
        if (ref === undefined) {
            return;
        }
        try {
            this.stopActiveDemo();
            this.clearedThisRun = false;
            const lesson = await this.loadLesson(ref.lessonPath);
            await this.resetCanvasToInitial(lesson);
            this.challengeActive = true;
            this.updateActionButtons();
            this.plane.showToastKey("tutorial.challengeActive");
        }
        catch (error) {
            this.reportError(error);
        }
    }

    /**
     * @brief ユーザー操作の直後に現在のレッスン達成条件を遅延評価する。
     */
    private scheduleGoalEvaluation(): void {
        if (!this.open || !this.challengeActive || this.clearedThisRun || this.demoPlaying || isPlaying()) {
            return;
        }
        if (this.evalTimer !== undefined) {
            window.clearTimeout(this.evalTimer);
        }
        this.evalTimer = window.setTimeout(() => {
            this.evalTimer = undefined;
            void this.checkGoalNow();
        }, 160);
    }

    /**
     * @brief 現在のレッスンのクリア条件を評価し、達成時に演出と保存を行う。
     */
    private async checkGoalNow(): Promise<void> {
        if (!this.open || !this.challengeActive || this.clearedThisRun || this.demoPlaying || isPlaying()) {
            return;
        }
        const ref = this.flatLessons[this.currentIndex];
        if (ref === undefined) {
            return;
        }
        const lesson = this.lessonCache.get(ref.lessonPath);
        if (lesson === undefined) {
            return;
        }
        if (!evaluateTutorialGoal(this.env, lesson.goal)) {
            return;
        }
        this.clearedThisRun = true;
        this.completedIds.add(ref.fullId);
        this.persistState();
        this.renderLessonSelector();
        this.updateActionButtons();
        this.plane.showToastKey("tutorial.clearedToast", undefined, 4000);

        playCelebrationOverlay(lesson.effect ?? "fireworks");
        if (!this.soundMuted) {
            playFanfareSound();
        }
    }
}
