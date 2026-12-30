/**
 * @file app/automation_bridge.ts
 * @brief Playwright等から作図アプリを1ステップずつ自動実行し、学習データ（画像・操作ラベル）を取得するためのブリッジを提供する。
 */
import { PlayMode, Vec2 } from "@i18n";
import { $grid } from "@layout";
import {
    availableTools,
    ClickShape,
    Env,
    EnumSelection,
    evaluateTheoremGoals,
    extractTheoremGoals,
    initPlane,
    initRelations,
    loadOperationsJSON,
    Plane,
    PlayBack,
    Point,
    PropertySetting,
    Statement,
    TheoremApply,
    ToolFinish,
    ToolSelection,
    type AiClickTarget,
    type AiHintOptions,
    type AiTargetMapOptions,
    type AiTargetMapResult,
    type AiTheoremTemplateResult,
    type AiWorkspaceMode,
    type ProofPruneResult,
    type TheoremGoalEvaluation,
    type TheoremGoalSet
} from "@plane";
import {
    AiProofSession,
    type AiClickExecutionResult,
    type AiReplaySessionResult,
    type AiSessionReplayAction,
    type AiSubmitCandidatesResult,
    type AiTheoremCandidate,
    type AiWorkspaceCaptureResult,
} from "./ai_session";

/**
 * @brief ツール一覧の1エントリを表す。
 */
export interface ToolCatalogEntry {
    /**
     * @brief 生徒AI向けの0始まりツール番号。
     */
    readonly index : number;
    /**
     * @brief ツールの登録クラス名。
     */
    readonly name : string;
    /**
     * @brief ツールの表示タイトル。
     */
    readonly title : string;
}

/**
 * @brief 定理適用時に参照された図形群のキャンバス上の外接矩形を表す。
 */
export interface TheoremBoundingBox {
    /**
     * @brief 外接矩形の左端ピクセルX座標。
     */
    readonly minX : number;
    /**
     * @brief 外接矩形の上端ピクセルY座標。
     */
    readonly minY : number;
    /**
     * @brief 外接矩形の右端ピクセルX座標。
     */
    readonly maxX : number;
    /**
     * @brief 外接矩形の下端ピクセルY座標。
     */
    readonly maxY : number;
    /**
     * @brief 正規化左端X座標（0〜1）。
     */
    readonly normMinX : number;
    /**
     * @brief 正規化上端Y座標（0〜1）。
     */
    readonly normMinY : number;
    /**
     * @brief 正規化右端X座標（0〜1）。
     */
    readonly normMaxX : number;
    /**
     * @brief 正規化下端Y座標（0〜1）。
     */
    readonly normMaxY : number;
    /**
     * @brief 対応付けられた本図側の点ID一覧。
     */
    readonly pointIds : string[];
}

/**
 * @brief 自動実行時の現在のキャンバス状態サマリーを表す。
 */
export interface AutomationStateSummary {
    /**
     * @brief 現在の図形総数。
     */
    readonly shapeCount : number;
    /**
     * @brief 現在の関係ログ総数。
     */
    readonly relationCount : number;
    /**
     * @brief 証明・推論要素（Statement）の個数。
     */
    readonly statementCount : number;
    /**
     * @brief 末尾から最大20件の図形クラス名一覧。
     */
    readonly recentShapeTypes : string[];
}

/**
 * @brief 1ステップ実行結果の教師データを表す。
 */
export interface AutomationStepResult {
    /**
     * @brief 完了済みかどうか。
     */
    readonly done : boolean;
    /**
     * @brief 実行したステップ番号（0始まり）。
     */
    readonly stepIndex : number;
    /**
     * @brief 操作種別（tool / click / finish / property / enum / theorem / done）。
     */
    readonly op : string;
    /**
     * @brief 現在のツール番号（0始まり）。未選択時は-1。
     */
    readonly toolIndex : number;
    /**
     * @brief 現在のツール名。
     */
    readonly toolName : string;
    /**
     * @brief クリック操作のピクセルX座標。クリック以外はnull。
     */
    readonly pixelX : number | null;
    /**
     * @brief クリック操作のピクセルY座標。クリック以外はnull。
     */
    readonly pixelY : number | null;
    /**
     * @brief クリック操作の正規化X座標（0〜1）。クリック以外はnull。
     */
    readonly normX : number | null;
    /**
     * @brief クリック操作の正規化Y座標（0〜1）。クリック以外はnull。
     */
    readonly normY : number | null;
    /**
     * @brief クリック対象の図形ID。該当なしまたはクリック以外はnull。
     */
    readonly shapeId : string | null;
    /**
     * @brief 理由選択ダイアログの値。該当なしはnull。
     */
    readonly enumValue : number | null;
    /**
     * @brief 定理適用時の定理ファイル名。該当なしはnull。
     */
    readonly theoremFile? : string | null;
    /**
     * @brief 定理適用時の対象図形の外接矩形。該当なしはnull。
     */
    readonly theoremBbox? : TheoremBoundingBox | null;
    /**
     * @brief ステップ実行前の図形数。
     */
    readonly shapesBefore : number;
    /**
     * @brief ステップ実行後の図形数。
     */
    readonly shapesAfter : number;
    /**
     * @brief ステップ実行前の関係ログ数。
     */
    readonly relationsBefore : number;
    /**
     * @brief ステップ実行後の関係ログ数。
     */
    readonly relationsAfter : number;
}

/**
 * @brief キャンバスのサイズと座標範囲を表す。
 */
export interface AutomationCanvasInfo {
    /**
     * @brief キャンバス幅（px）。
     */
    readonly width : number;
    /**
     * @brief キャンバス高さ（px）。
     */
    readonly height : number;
    /**
     * @brief 作図座標の最小X。
     */
    readonly minX : number;
    /**
     * @brief 作図座標の最小Y。
     */
    readonly minY : number;
    /**
     * @brief 作図座標の最大X。
     */
    readonly maxX : number;
    /**
     * @brief 作図座標の最大Y。
     */
    readonly maxY : number;
}

/**
 * @brief 単一操作JSONをライブ実行した結果を表す。
 */
export interface ExecuteOperationResult {
    /**
     * @brief 操作がエラーなく実行できた場合はtrue。
     */
    readonly ok : boolean;
    /**
     * @brief エラー発生時のメッセージ。正常時はnull。
     */
    readonly error : string | null;
    /**
     * @brief 実行後に選択されているツール名。
     */
    readonly currentTool : string;
    /**
     * @brief 操作実行前の図形総数。
     */
    readonly shapesBefore : number;
    /**
     * @brief 操作実行後の図形総数。
     */
    readonly shapesAfter : number;
    /**
     * @brief 操作実行前の関係ログ総数。
     */
    readonly relationsBefore : number;
    /**
     * @brief 操作実行後の関係ログ総数。
     */
    readonly relationsAfter : number;
}

/**
 * @brief windowへ公開する自動実行APIの型を表す。
 */
export interface SakuzuAutomationAPI {
    /**
     * @brief ツール番号とツール名の対応一覧を取得する。
     * @return ツールカタログ配列。
     */
    getToolCatalog() : ToolCatalogEntry[];
    /**
     * @brief キャンバスの寸法と作図座標範囲を取得する。
     * @return キャンバス情報。
     */
    getCanvasInfo() : AutomationCanvasInfo;
    /**
     * @brief 作図JSONを読み込み、ステップ実行の初期状態にする。
     * @param jsonData 作図JSONオブジェクト。
     * @return 総操作数。
     */
    loadDrawing(jsonData : unknown) : Promise<{ totalSteps : number }>;
    /**
     * @brief 次の1操作を実行し、教師データラベルを返す。
     * @return 実行した操作の教師データ。
     */
    stepNext() : Promise<AutomationStepResult>;
    /**
     * @brief 生徒AIなどが出力した単一の操作JSONを現在の作図状態へ直接実行する。
     * @param opJson version 3 形式の1操作オブジェクト。
     * @return 実行結果と図形・関係数の変化。
     */
    executeOperation(opJson : unknown) : Promise<ExecuteOperationResult>;
    /**
     * @brief 現在のキャンバス画像をPNGのDataURL（base64）として取得する。
     * @return PNG画像のDataURL文字列。
     */
    captureCanvasPngBase64() : string;
    /**
     * @brief 現在の図形数・関係数・推論要素数などの状態サマリーを取得する。
     * @return 現在の状態サマリー。
     */
    getStateSummary() : AutomationStateSummary;
    /**
     * @brief 定理JSONから仮定状態と完了状態の差分を用いて証明目標集合を抽出する。
     * @param jsonData 定理の操作履歴JSONオブジェクト。
     * @return 抽出された証明目標集合。
     */
    extractTheoremGoalsFromJson(jsonData : unknown) : Promise<TheoremGoalSet>;
    /**
     * @brief 現在の作図環境に対して証明目標集合の達成状況を評価する。
     * @param goalSet 評価対象の証明目標集合。
     * @return 達成状況と完了判定。
     */
    evaluateTheoremGoals(goalSet : TheoremGoalSet) : TheoremGoalEvaluation;
    /**
     * @brief AI証明セッションを初期化し、仮定作図・目標画面(goal)・証明目標(goalSet)を準備する。
     * @param drawingJson 問題となる定理JSONオブジェクト。
     * @return 目標集合・開始時点評価・仮定境界インデックス。
     */
    initAiProofSession(drawingJson : unknown) : Promise<{
        readonly goalSet : TheoremGoalSet;
        readonly goalEvaluation : TheoremGoalEvaluation;
        readonly theoremStartIndex : number;
    }>;
    /**
     * @brief 512x512のAI専用統合画面(curr/goal)・レイアウト・進行状況・任意でターゲットマップを取得する。
     * @param options ヒントおよびターゲットマップ生成オプション。
     * @return 統合ワークスペースのキャプチャ結果。
     */
    captureAiWorkspace(options? : {
        readonly hintTargets? : AiClickTarget[];
        readonly hintOptions? : AiHintOptions;
        readonly targetMapOptions? : AiTargetMapOptions;
    }) : AiWorkspaceCaptureResult;
    /**
     * @brief 512x512統合画面上の正規化クリック座標(u, v)を領域判定して実行する。
     * @param u 正規化X座標（0〜1）。
     * @param v 正規化Y座標（0〜1）。
     * @return クリック実行結果と最新の目標達成評価。
     */
    executeAiClick(u : number, v : number) : Promise<AiClickExecutionResult>;
    /**
     * @brief 定理適用モードAIの候補リストを投入し、却下・適用済みを除いた最上位候補で定理対応付けモードへ入る。
     * @param candidates 定理候補配列。
     * @return 候補採択結果。
     */
    submitTheoremCandidates(
        candidates : AiTheoremCandidate[],
        options? : { readonly disableOnEmpty? : boolean }
    ) : Promise<AiSubmitCandidatesResult>;
    /**
     * @brief 仮定作図時点へ高速に巻き戻して指定行動列を一括リプレイし、最新画面・評価・状態サマリーを返す。
     * @param actions 仮定時点から順に実行するクリック・定理候補投入の行動列。
     * @return リプレイ結果。
     */
    replayAiSessionActions(actions : AiSessionReplayAction[]) : Promise<AiReplaySessionResult>;
    /**
     * @brief 教師データ生成用に、次の正解操作JSONからターゲット・128x128距離場マップ・ヒント付きcurr/goal画像を計算する。
     * @param opJson 次の正解操作JSON。
     * @param options ヒントおよびターゲットマップ設定。
     * @return ターゲット・ターゲットマップ・画像DataURL。
     */
    computeAiTargetMapForOp(
        opJson : unknown,
        options? : {
            readonly hintOptions? : AiHintOptions;
            readonly targetMapOptions? : AiTargetMapOptions;
        }
    ) : {
        readonly targets : AiClickTarget[];
        readonly targetMap : AiTargetMapResult;
        readonly currDataUrl : string;
        readonly goalDataUrl : string;
        readonly mode : AiWorkspaceMode;
    };
    /**
     * @brief 定理JSONから物体検出合成データ用の仮定・目標テンプレートPNGを生成する。
     * @param theoremJson 定理JSONオブジェクト。
     * @param size テンプレートの1辺ピクセル数（既定256）。
     * @return 仮定・目標テンプレートPNGと正規化外接サイズ。
     */
    captureTheoremTemplate(theoremJson : unknown, size? : number) : Promise<AiTheoremTemplateResult>;
    /**
     * @brief 本図側の指定図形ID群から512x512統合画面上の正規化外接矩形を計算する。
     * @param shapeIds 本図側の対象図形ID一覧。
     * @return 正規化外接矩形。該当なしはnull。
     */
    computeWorkspaceBboxForShapeIds(shapeIds : string[]) : {
        readonly cxNorm : number;
        readonly cyNorm : number;
        readonly wNorm : number;
        readonly hNorm : number;
    } | null;
    /**
     * @brief 現在の証明状態の依存グラフをゴール図形から逆探索し、不要操作を除去した剪定結果を返す。
     * @return 保持・剪定された操作インデックスおよび再リプレイ可能なJSON配列。
     */
    pruneCurrentProof() : ProofPruneResult;
    /**
     * @brief キャンバスとステップ実行状態を初期化する。
     */
    reset() : void;
}

declare global {
    interface Window {
        __sakuzuAutomation? : SakuzuAutomationAPI;
    }
}

/**
 * @brief Playwright等から操作できる自動実行ブリッジをwindowへ登録する。
 * @param env 対象の作図環境。
 */
export function installAutomationBridge(env : Env) : void {
    let playback : PlayBack | undefined;
    let stepCounter = 0;
    let pendingMenuToolOp : ToolSelection | undefined;
    let aiSession : AiProofSession | undefined;

    const menuTools = new Set<string>([
        "PseudoEquationBuilder",
    ]);

    /**
     * @brief 単一のversion 3操作JSONをOperationインスタンスへ変換する。
     * @param opData 操作JSONオブジェクト。
     * @return 生成したOperation。未知のopならnull。
     */
    const parseSingleOperation = (opData : any) => {
        if(opData == null || typeof opData !== "object" || typeof opData.op !== "string"){
            return null;
        }
        switch(opData.op){
            case "click": {
                if(typeof opData.x !== "number" || typeof opData.y !== "number"){
                    return null;
                }
                return new ClickShape(env, new Vec2(opData.x, opData.y), opData.shapeId);
            }
            case "tool": {
                if(typeof opData.name !== "string"){
                    return null;
                }
                return new ToolSelection(env, opData.name);
            }
            case "finish": {
                if(typeof opData.name !== "string"){
                    return null;
                }
                return new ToolFinish(env, opData.name);
            }
            case "enum": {
                if(typeof opData.value !== "number"){
                    return null;
                }
                return new EnumSelection(env, opData.value);
            }
            case "property": {
                return new PropertySetting(env, opData.id, opData.name, opData.value);
            }
            case "theorem": {
                if(typeof opData.theoremFile !== "string"){
                    return null;
                }
                return new TheoremApply(env, {
                    theoremFile : opData.theoremFile,
                    pointMap : opData.pointMap ?? {},
                    lineMap : opData.lineMap ?? {},
                    anglePairs : opData.anglePairs ?? [],
                    lengthSymbolPairs : opData.lengthSymbolPairs ?? [],
                });
            }
            default: {
                return null;
            }
        }
    };

    const getCatalog = () : ToolCatalogEntry[] => {
        return availableTools().map(
            /**
             * @brief ツール登録情報からカタログ項目を生成する。
             * @param entry ツール定義タプル。
             * @param index 0始まりのツール番号。
             * @return ツールカタログ項目。
             */
            (entry, index) => ({
                index,
                name : entry[0].name,
                title : entry[2],
            }));
    };

    const findToolIndex = (toolName : string) : number => {
        const catalog = getCatalog();
        const found = catalog.find(
            /**
             * @brief ツール名が一致する項目を探す。
             * @param item カタログ項目。
             * @return 一致すればtrue。
             */
            item => item.name == toolName);
        return found != undefined ? found.index : -1;
    };

    const api : SakuzuAutomationAPI = {
        getToolCatalog() : ToolCatalogEntry[] {
            return getCatalog();
        },

        getCanvasInfo() : AutomationCanvasInfo {
            const view = env.view!;
            return {
                width : view.canvas.width,
                height : view.canvas.height,
                minX : view.min.x,
                minY : view.min.y,
                maxX : view.max.x,
                maxY : view.max.y,
            };
        },

        async loadDrawing(jsonData : unknown) : Promise<{ totalSteps : number }> {
            const view = env.view!;
            view.clearCanvas();

            const operations = await loadOperationsJSON(env, jsonData);
            env.playback.View__isPlayBack = true;
            env.setPlayMode(PlayMode.fastForward);
            playback = new PlayBack(env, view, operations);
            env.playback.playBackOperations = playback;
            stepCounter = 0;
            pendingMenuToolOp = undefined;

            view.renderNow();
            return { totalSteps : playback.getTotalCount() };
        },

        async stepNext() : Promise<AutomationStepResult> {
            const view = env.view!;
            const shapesBefore = view.shapes.length;
            const relationsBefore = view.relationLogs.length;

            if(playback == undefined || playback.done()){
                env.playback.View__isPlayBack = false;
                env.setPlayMode(PlayMode.stop);
                env.playback.playBackOperations = undefined;
                view.resetMode();
                view.renderNow();
                return {
                    done : true,
                    stepIndex : stepCounter,
                    op : "done",
                    toolIndex : -1,
                    toolName : "",
                    pixelX : null,
                    pixelY : null,
                    normX : null,
                    normY : null,
                    shapeId : null,
                    enumValue : null,
                    theoremFile : null,
                    theoremBbox : null,
                    shapesBefore,
                    shapesAfter : view.shapes.length,
                    relationsBefore,
                    relationsAfter : view.relationLogs.length,
                };
            }

            // ToolSelectionの直後に続くEnumSelectionを先読みしてラベルへ記録する。
            const peekNext = playback.peek();
            let consumedEnum : number | null = null;
            if(peekNext instanceof ToolSelection){
                const prevIdx = playback.getCurrentIndex();
                const op = await playback.stepSilent();
                const afterIdx = playback.getCurrentIndex();
                // showMenuが直後のEnumSelectionを消費した場合、その値を履歴から取得する。
                if(afterIdx - prevIdx >= 2){
                    const lastOp = view.operations[view.operations.length - 1];
                    if(lastOp instanceof EnumSelection){
                        consumedEnum = lastOp.value;
                    }
                }
                const toolName = op instanceof ToolSelection ? op.toolName : (env.tool.Builder__toolName ?? "");
                const result : AutomationStepResult = {
                    done : playback.done(),
                    stepIndex : stepCounter++,
                    op : "tool",
                    toolIndex : findToolIndex(toolName),
                    toolName,
                    pixelX : null,
                    pixelY : null,
                    normX : null,
                    normY : null,
                    shapeId : null,
                    enumValue : consumedEnum,
                    theoremFile : null,
                    theoremBbox : null,
                    shapesBefore,
                    shapesAfter : view.shapes.length,
                    relationsBefore,
                    relationsAfter : view.relationLogs.length,
                };
                if(playback.done()){
                    env.playback.View__isPlayBack = false;
                    env.setPlayMode(PlayMode.stop);
                    env.playback.playBackOperations = undefined;
                }
                return result;
            }

            const op = await playback.stepSilent();
            const currentToolName = env.tool.Builder__toolName ?? "";
            const currentToolIndex = findToolIndex(currentToolName);
            const idx = stepCounter++;
            const shapesAfter = view.shapes.length;
            const relationsAfter = view.relationLogs.length;

            let result : AutomationStepResult;
            if(op instanceof ClickShape){
                const pix = view.toPixPosition(op.position);
                const w = Math.max(1, view.canvas.clientWidth);
                const h = Math.max(1, view.canvas.clientHeight);
                result = {
                    done : playback.done(),
                    stepIndex : idx,
                    op : "click",
                    toolIndex : currentToolIndex,
                    toolName : currentToolName,
                    pixelX : pix.x,
                    pixelY : pix.y,
                    normX : pix.x / w,
                    normY : pix.y / h,
                    shapeId : op.shapeId ?? null,
                    enumValue : null,
                    theoremFile : null,
                    theoremBbox : null,
                    shapesBefore,
                    shapesAfter,
                    relationsBefore,
                    relationsAfter,
                };
            }
            else if(op instanceof ToolFinish){
                result = {
                    done : playback.done(),
                    stepIndex : idx,
                    op : "finish",
                    toolIndex : findToolIndex(op.toolName),
                    toolName : op.toolName,
                    pixelX : null,
                    pixelY : null,
                    normX : null,
                    normY : null,
                    shapeId : null,
                    enumValue : null,
                    theoremFile : null,
                    theoremBbox : null,
                    shapesBefore,
                    shapesAfter,
                    relationsBefore,
                    relationsAfter,
                };
            }
            else if(op instanceof PropertySetting){
                result = {
                    done : playback.done(),
                    stepIndex : idx,
                    op : "property",
                    toolIndex : currentToolIndex,
                    toolName : currentToolName,
                    pixelX : null,
                    pixelY : null,
                    normX : null,
                    normY : null,
                    shapeId : op.id,
                    enumValue : typeof op.value == "number" ? op.value : null,
                    theoremFile : null,
                    theoremBbox : null,
                    shapesBefore,
                    shapesAfter,
                    relationsBefore,
                    relationsAfter,
                };
            }
            else if(op instanceof EnumSelection){
                result = {
                    done : playback.done(),
                    stepIndex : idx,
                    op : "enum",
                    toolIndex : currentToolIndex,
                    toolName : currentToolName,
                    pixelX : null,
                    pixelY : null,
                    normX : null,
                    normY : null,
                    shapeId : null,
                    enumValue : op.value,
                    theoremFile : null,
                    theoremBbox : null,
                    shapesBefore,
                    shapesAfter,
                    relationsBefore,
                    relationsAfter,
                };
            }
            else if(op instanceof TheoremApply){
                const pointIds = Object.values(op.pointMap);
                const w = Math.max(1, view.canvas.clientWidth);
                const h = Math.max(1, view.canvas.clientHeight);
                let minX = Infinity;
                let minY = Infinity;
                let maxX = -Infinity;
                let maxY = -Infinity;
                for(const ptId of pointIds){
                    const entity = env.idMap.get(ptId);
                    if(entity instanceof Point){
                        const pix = view.toPixPosition(entity.position);
                        if(pix.x < minX){
                            minX = pix.x;
                        }
                        if(pix.y < minY){
                            minY = pix.y;
                        }
                        if(pix.x > maxX){
                            maxX = pix.x;
                        }
                        if(pix.y > maxY){
                            maxY = pix.y;
                        }
                    }
                }
                const theoremBbox : TheoremBoundingBox | null = Number.isFinite(minX)
                    ? {
                        minX,
                        minY,
                        maxX,
                        maxY,
                        normMinX : minX / w,
                        normMinY : minY / h,
                        normMaxX : maxX / w,
                        normMaxY : maxY / h,
                        pointIds,
                    }
                    : null;
                result = {
                    done : playback.done(),
                    stepIndex : idx,
                    op : "theorem",
                    toolIndex : -1,
                    toolName : "TheoremApply",
                    pixelX : null,
                    pixelY : null,
                    normX : null,
                    normY : null,
                    shapeId : null,
                    enumValue : null,
                    theoremFile : op.theoremFile,
                    theoremBbox,
                    shapesBefore,
                    shapesAfter,
                    relationsBefore,
                    relationsAfter,
                };
            }
            else{
                result = {
                    done : true,
                    stepIndex : idx,
                    op : "done",
                    toolIndex : -1,
                    toolName : "",
                    pixelX : null,
                    pixelY : null,
                    normX : null,
                    normY : null,
                    shapeId : null,
                    enumValue : null,
                    theoremFile : null,
                    theoremBbox : null,
                    shapesBefore,
                    shapesAfter,
                    relationsBefore,
                    relationsAfter,
                };
            }

            if(playback.done()){
                env.playback.View__isPlayBack = false;
                env.setPlayMode(PlayMode.stop);
                env.playback.playBackOperations = undefined;
                view.resetMode();
                view.renderNow();
            }

            return result;
        },

        captureCanvasPngBase64() : string {
            const view = env.view!;
            view.renderNow();
            return view.canvas.toDataURL("image/png");
        },

        async executeOperation(opJson : unknown) : Promise<ExecuteOperationResult> {
            const view = env.view!;
            const shapesBefore = view.shapes.length;
            const relationsBefore = view.relationLogs.length;

            try {
                const operation = parseSingleOperation(opJson);
                if(operation == null){
                    return {
                        ok : false,
                        error : "Operation could not be parsed.",
                        currentTool : env.tool.Builder__toolName ?? "",
                        shapesBefore,
                        shapesAfter : view.shapes.length,
                        relationsBefore,
                        relationsAfter : view.relationLogs.length,
                    };
                }

                // 起動直後にメニュー選択（EnumSelection）を待機するツールは、次のenum操作と組にして実行する。
                if(operation instanceof ToolSelection && menuTools.has(operation.toolName)){
                    pendingMenuToolOp = operation;
                    return {
                        ok : true,
                        error : null,
                        currentTool : operation.toolName,
                        shapesBefore,
                        shapesAfter : view.shapes.length,
                        relationsBefore,
                        relationsAfter : view.relationLogs.length,
                    };
                }

                const batch = [];
                if(operation instanceof EnumSelection && pendingMenuToolOp != undefined){
                    batch.push(pendingMenuToolOp, operation);
                    pendingMenuToolOp = undefined;
                }
                else{
                    pendingMenuToolOp = undefined;
                    batch.push(operation);
                }

                env.playback.View__isPlayBack = true;
                env.setPlayMode(PlayMode.fastForward);
                const singlePlayback = new PlayBack(env, view, batch);
                env.playback.playBackOperations = singlePlayback;

                while(!singlePlayback.done()){
                    await singlePlayback.stepSilent();
                }

                env.playback.View__isPlayBack = false;
                env.setPlayMode(PlayMode.stop);
                env.playback.playBackOperations = undefined;
                view.renderNow();

                return {
                    ok : true,
                    error : null,
                    currentTool : env.tool.Builder__toolName ?? "",
                    shapesBefore,
                    shapesAfter : view.shapes.length,
                    relationsBefore,
                    relationsAfter : view.relationLogs.length,
                };
            }
            catch(err){
                pendingMenuToolOp = undefined;
                env.playback.View__isPlayBack = false;
                env.setPlayMode(PlayMode.stop);
                env.playback.playBackOperations = undefined;
                view.renderNow();
                return {
                    ok : false,
                    error : err instanceof Error ? err.message : String(err),
                    currentTool : env.tool.Builder__toolName ?? "",
                    shapesBefore,
                    shapesAfter : view.shapes.length,
                    relationsBefore,
                    relationsAfter : view.relationLogs.length,
                };
            }
        },

        getStateSummary() : AutomationStateSummary {
            const view = env.view!;
            let statementCount = 0;
            for(const shape of view.shapes){
                if(shape instanceof Statement){
                    statementCount++;
                }
            }
            const recent = view.shapes.slice(-20).map(
                /**
                 * @brief 図形のクラス名を取得する。
                 * @param shape 対象図形。
                 * @return クラス名文字列。
                 */
                shape => shape.constructor.name);
            return {
                shapeCount : view.shapes.length,
                relationCount : view.relationLogs.length,
                statementCount,
                recentShapeTypes : recent,
            };
        },

        async extractTheoremGoalsFromJson(jsonData : unknown) : Promise<TheoremGoalSet> {
            const data = jsonData as Record<string, unknown>;
            const theoremStartIndex = typeof data.theoremStartIndex === "number"
                ? data.theoremStartIndex
                : 0;
            const conclusionIds : string[] = Array.isArray(data.theoremConclusionShapeIds)
                ? data.theoremConclusionShapeIds.filter(
                    /**
                     * @brief 文字列のIDのみを残す。
                     * @param id 検査対象。
                     * @return 文字列ならtrue。
                     */
                    (id : unknown) : id is string => typeof id === "string")
                : [];

            /**
             * @brief オフスクリーン一時環境を生成して指定ステップ数まで再生する。
             * @param limitSteps 再生する最大ステップ数。未指定時は最後まで再生する。
             * @return 一時環境と破棄関数。
             */
            const buildReplayEnv = async (limitSteps? : number) : Promise<{ tempEnv : Env; dispose : () => void }> => {
                const tempEnv = new Env();
                tempEnv.applyTheoremOperation = env.applyTheoremOperation;
                const host = document.createElement("div");
                host.style.position = "fixed";
                host.style.left = "-9999px";
                host.style.top = "-9999px";
                host.style.width = "960px";
                host.style.height = "480px";

                const tempPlane = new Plane(tempEnv);
                tempPlane.editMode = false;
                tempPlane.canvas_block.div.style.width = "100%";
                tempPlane.canvas_block.div.style.height = "100%";
                tempPlane.canvas_block.div.style.position = "relative";

                const tempRoot = $grid({
                    rows : "100%",
                    columns : "100%",
                    children : [tempPlane.canvas_block],
                });
                tempRoot.div.style.width = "100%";
                tempRoot.div.style.height = "100%";
                host.append(tempRoot.div);
                document.body.append(host);

                await initPlane(tempEnv, tempPlane, tempRoot);
                initRelations(tempEnv);

                const ops = await loadOperationsJSON(tempEnv, data);
                tempEnv.playback.View__isPlayBack = true;
                tempEnv.setPlayMode(PlayMode.fastForward);
                const pb = new PlayBack(tempEnv, tempEnv.view, ops);
                tempEnv.playback.playBackOperations = pb;
                let idx = 0;
                while(!pb.done()){
                    if(limitSteps !== undefined && idx >= limitSteps){
                        break;
                    }
                    await pb.stepSilent();
                    idx++;
                }
                tempEnv.playback.View__isPlayBack = false;
                tempEnv.setPlayMode(PlayMode.stop);
                tempEnv.view.resetMode();
                tempEnv.view.renderNow();

                return {
                    tempEnv,
                    dispose : () => {
                        tempEnv.dispose();
                        host.remove();
                    },
                };
            };

            const startHandle = await buildReplayEnv(theoremStartIndex);
            const endHandle = await buildReplayEnv();
            try {
                return extractTheoremGoals(startHandle.tempEnv, endHandle.tempEnv, conclusionIds);
            }
            finally {
                startHandle.dispose();
                endHandle.dispose();
            }
        },

        evaluateTheoremGoals(goalSet : TheoremGoalSet) : TheoremGoalEvaluation {
            return evaluateTheoremGoals(env, goalSet);
        },

        async initAiProofSession(drawingJson : unknown) {
            return await aiSession!.initProofSession(drawingJson);
        },

        captureAiWorkspace(options? : {
            readonly hintTargets? : AiClickTarget[];
            readonly hintOptions? : AiHintOptions;
            readonly targetMapOptions? : AiTargetMapOptions;
        }) : AiWorkspaceCaptureResult {
            return aiSession!.captureWorkspace(options);
        },

        async executeAiClick(u : number, v : number) : Promise<AiClickExecutionResult> {
            return await aiSession!.executeAiClick(u, v);
        },

        async submitTheoremCandidates(
            candidates : AiTheoremCandidate[],
            options? : { readonly disableOnEmpty? : boolean }
        ) : Promise<AiSubmitCandidatesResult> {
            return await aiSession!.submitTheoremCandidates(candidates, options);
        },

        async replayAiSessionActions(actions : AiSessionReplayAction[]) : Promise<AiReplaySessionResult> {
            pendingMenuToolOp = undefined;
            return await aiSession!.replaySessionActions(actions);
        },

        computeAiTargetMapForOp(
            opJson : unknown,
            options? : {
                readonly hintOptions? : AiHintOptions;
                readonly targetMapOptions? : AiTargetMapOptions;
            }
        ) {
            return aiSession!.computeTargetForOperation(opJson, options);
        },

        async captureTheoremTemplate(theoremJson : unknown, size? : number) : Promise<AiTheoremTemplateResult> {
            return await aiSession!.captureTheoremTemplate(theoremJson, size);
        },

        computeWorkspaceBboxForShapeIds(shapeIds : string[]) {
            return aiSession!.computeWorkspaceBboxForShapeIds(shapeIds);
        },

        pruneCurrentProof() : ProofPruneResult {
            return aiSession!.pruneCurrentProof();
        },

        reset() : void {
            const view = env.view!;
            playback = undefined;
            stepCounter = 0;
            pendingMenuToolOp = undefined;
            aiSession?.reset();
            env.playback.View__isPlayBack = false;
            env.setPlayMode(PlayMode.stop);
            env.playback.playBackOperations = undefined;
            view.clearCanvas();
            view.renderNow();
        },
    };

    aiSession = new AiProofSession(env, async (opJson : unknown) => {
        const res = await api.executeOperation(opJson);
        return { ok : res.ok, error : res.error };
    });

    window.__sakuzuAutomation = api;
}
