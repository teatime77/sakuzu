/**
 * @file app/automation_bridge.ts
 * @brief Playwright等から作図アプリを1ステップずつ自動実行し、学習データ（画像・操作ラベル）を取得するためのブリッジを提供する。
 */
import { PlayMode } from "@i18n";
import {
    availableTools,
    ClickShape,
    EnumSelection,
    loadOperationsJSON,
    PlayBack,
    PropertySetting,
    TheoremApply,
    ToolFinish,
    ToolSelection,
    type Env
} from "@plane";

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
     * @brief 操作種別（tool / click / finish / property / enum / done）。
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
     * @brief 現在のキャンバス画像をPNGのDataURL（base64）として取得する。
     * @return PNG画像のDataURL文字列。
     */
    captureCanvasPngBase64() : string;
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
            view.restoreView();
            view.clearCanvas();

            const operations = await loadOperationsJSON(env, jsonData);
            env.playback.View__isPlayBack = true;
            env.setPlayMode(PlayMode.fastForward);
            playback = new PlayBack(env, view, operations);
            env.playback.playBackOperations = playback;
            stepCounter = 0;

            view.renderNow();
            return { totalSteps : playback.getTotalCount() };
        },

        async stepNext() : Promise<AutomationStepResult> {
            const view = env.view!;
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
                };
            }
            else if(op instanceof TheoremApply){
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

        reset() : void {
            const view = env.view!;
            playback = undefined;
            stepCounter = 0;
            env.playback.View__isPlayBack = false;
            env.setPlayMode(PlayMode.stop);
            env.playback.playBackOperations = undefined;
            view.clearCanvas();
            view.renderNow();
        },
    };

    window.__sakuzuAutomation = api;
}
