/**
 * @file plane/ts/playback.ts
 * @brief 操作記録を実行して作図を再現し、図形の説明と表示を進める。
 */
import { getPlayMode, setPlayMode } from "./play_mode";
import type { Env } from "./env";
import { Sys } from "./env";
/**
 * @brief 操作記録の再生と、要素ごとの読み上げ・強調表示。
 */
import type { AbstractSpeech, Reading } from "@i18n";
import { assert, isEdge, msg, MyError, PlayMode, sleep, TT, unique } from "@i18n";
import { makeNodeTextByApp, parseMath, showFlow } from "@parser";
import { isExprTransform } from "./deduction/expr_transform";
import { isShapeEquation } from "./deduction/shape_equation";
import { ShapeMode } from "./enums";
import { isMotion } from "./geometry";
import type { MathEntity } from "./json";
import { isTextBlock } from "./json";
import { speakAndHighlight } from "./narration";
import type { Operation } from "./operation";
import { ApplyTheoremOperation, ClickShape, ClickTerm, EnumSelection, PropertySetting, ToolFinish, ToolSelection } from "./operation";
import { applyTheorem } from "./theorem/theorem_application";
import { movePointer, moveToolSelectionPointer } from "./playback_context";
import { showProperty, showPropertyDlg } from "./property";
import { setProperty } from "./property_context";
import type { Shape } from "./shape";
import { isShape } from "./shape";
import { isStatement } from "./statement";
import { Builder__setToolByName, isExprTransformBuilder } from "./tool";
import type { View } from "./view";
/**
 * @brief 完全な操作履歴を持つ作図で再生を開始する。他環境の再生と重なる場合は拒否する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param play_mode 読み上げや待機を制御する再生モード。
 */
export async function playBack(env: Env, play_mode : PlayMode){
    if (!env.operationHistoryComplete) throw new MyError("プロパティJSONから読み込んだ作図は操作再生できません。");
    if (env.disposed || env.playback.View__isPlayBack || (Sys.playbackEnv && Sys.playbackEnv !== env)) {
        throw new MyError("Another playback is running, or this environment is closed.");
    }
    env.theoremStart?.cancel();
    const ownsPlayback = Sys.playbackEnv === undefined;
    Sys.playbackEnv = env;
    try {
        const view : View = env.view!;

        const operations_copy = view.operations.slice();
        view.restoreView();
        view.clearCanvas();

        if(!isNaN(env.playback.PlayBack__startIndex)){
            play_mode = PlayMode.fastForward;
        }

        setPlayMode(env, play_mode);

        env.playback.playBackOperations = new PlayBack(env, view, operations_copy);

        assert(view.shapes.length == 0);

        await env.playback.playBackOperations.play();

        view.restoreView();

        view.dirty = true;
        view.updateShapes();
    }
    finally {
        env.playback.View__isPlayBack = false;
        setPlayMode(env, PlayMode.stop);
        if (ownsPlayback && Sys.playbackEnv === env) Sys.playbackEnv = undefined;
    }
}

/**
 * @brief 操作列の読取位置と図形との対応を持つ再生処理。
 */
export class PlayBack {


    /**
     * @brief 図形の表示と座標変換を担当する作図ビュー。
     */
    private view : View;
    /**
     * @brief 作図の入力を順に並べた操作記録。
     */
    private operations : Operation[];
    /**
     * @brief 配列または操作列の現在位置。
     */
    private index : number;
    /**
     * @brief 生成した図形から対応する操作位置への表。
     */
    shapeToIndex = new Map<MathEntity,number>();
    /**
     * @brief 再生処理が確認した時点のビューの図形数。
     */
    private viewShapesLength : number;

    /**
     * @brief PlayBackの初期状態を、定義に必要な引数と参照から設定する。
     * @param env この対象が所属する作図環境。
     * @param view 図形の表示・座標変換を担当するビュー。
     * @param operations 順に実行または保存する操作の並び。
     */
    constructor(
        /**
         * @brief この対象が所属する作図環境。
         */
         readonly env: Env, view : View, operations : Operation[]){
        this.view = view;
        this.operations = operations.slice();
        this.index = 0;
        this.viewShapesLength = view.shapes.length;
    }

    /**
     * @brief 操作列を末尾まで消費したかを返す。
     * @return 操作列を末尾まで消費したかを表す真偽値。
     */
    done() : boolean {
        return this.operations.length == this.index;
    }

    /**
     * @brief 次の操作を取得し、再生開始位置・図形と操作の対応を更新する。
     * @return 取得または生成した操作。
     */
    next() : Operation {
        if(this.index == this.env.playback.PlayBack__startIndex && getPlayMode(this.env) == PlayMode.fastForward){
            this.env.playback.PlayBack__startIndex = NaN;
            setPlayMode(this.env, PlayMode.normal);
        }

        const shapes = this.view.shapes.slice(this.viewShapesLength);
        for(const shape of shapes){
            this.shapeToIndex.set(shape, this.index);
        }

        this.viewShapesLength = this.view.shapes.length;

        return this.operations[this.index++];
    }

    /**
     * @brief 読取位置を進めずに次の操作を返す。
     * @return 読取位置を進めずに次の操作。
     */
    peek() : Operation {
        return this.operations[this.index];
    }

    /**
     * @brief 操作を順にツールへ渡し、生成された図形の描画と読み上げを進める。
     */
    async play(){
        this.env.playback.View__isPlayBack = true;

        const view : View = this.env.view!;
        let start_shape_idx = view.shapes.length;

        const speech = this.env.createSpeech();

        let new_shapes : MathEntity[] = view.shapes.slice();
        const named_all_shape_map = new Map<string, Shape>();

        while(!this.done()){
            if(getPlayMode(this.env) == PlayMode.stop){

                // view.operations = operations_copy;
                break;
            }

            while(this.peek() instanceof EnumSelection){
                msg(`wait for show menu`);
                await sleep(100);
            }

            const operation = this.next();
            view.addOperation(operation);
            if(operation instanceof ClickShape){
                await movePointer(this.env, operation.position);
                let shape : Shape | undefined;
                if(operation.shapeId != undefined){
                    shape = this.env.idMap.get(operation.shapeId) as Shape;
                    if( isTextBlock(shape)){
                        shape = undefined;
                    }
                    else if( isShape(shape)){
                    }
                    else{
                        msg(`no shape: ${operation.shapeId}`)
                        const ids = Array.from(this.env.idMap.keys()).sort();
                        for(const id of ids){
                            msg(`  ${id} ${this.env.idMap.get(id)!.constructor.name}`);
                        }

                        throw new MyError();
                    }
                }
                await this.env.tool.Builder__tool!.click(view, operation.position, shape);
            }
            else if(operation instanceof ClickTerm){
                if( isExprTransformBuilder(this.env.tool.Builder__tool)){
                    const [textBlock, term] = operation.getTextBlockTerm();
                    await this.env.tool.Builder__tool.termClick(term, textBlock);
                }
                else{
                    throw new MyError();
                }
            }
            else if(operation instanceof ApplyTheoremOperation){
                // 固定した定理文書を現在の作図へ適用し直し、通常の完了処理で履歴の境界を付ける。
                const proof = applyTheorem(this.env, operation.theorem, operation.bindings);
                this.env.tool.Builder__tool!.resetTool(proof);
            }
            else if(operation instanceof ToolSelection){
                await moveToolSelectionPointer(this.env, operation);
                await Builder__setToolByName(this.env, operation.toolName, false);
            }
            else if(operation instanceof ToolFinish){
                assert(this.env.tool.Builder__toolName == operation.toolName);
                await this.env.tool.Builder__tool!.finish(view);
            }
            else if(operation instanceof PropertySetting){
                const shape = view.allShapes().find(
                    /**
                     * @brief 検索条件に一致する要素を判定する。
                     * @param x 図形要素の処理対象。
                     * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                     */
                    x => x.id == operation.id)!;
                if(shape == undefined){
                    msg(`no shape for Property-Setting:${operation.id}`);
                    throw new MyError();
                }

                if([ "name", "lineKind", "angleMark" ].includes(operation.name)){
                    await showPropertyDlg(this.env, shape, operation);
                }
                else{
                    setProperty(shape, operation.name, operation.value);
                }
            }
            else{
                throw new MyError();
            }

            if(this.env.tool.Builder__tool!.done){
                this.env.tool.Builder__tool!.done = false;

                const shapes = view.shapes.slice(start_shape_idx);
                for(const shape of shapes){
                    let sub_shapes : Shape[] = [];
                    shape.getAllShapes(sub_shapes);
                    sub_shapes = unique(sub_shapes);

                    sub_shapes.forEach(
                        /**
                         * @brief 対象を画面に表示する。
                         * @param x 図形の処理対象。
                         */
                        x => x.show());
                    new_shapes = unique(new_shapes.concat(sub_shapes));

                    const named_sub_shapes = sub_shapes.filter(
                        /**
                         * @brief 抽出条件を満たす要素を判定する。
                         * @param x 図形の処理対象。
                         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                         */
                        x => isShape(x) && x.name != "") as Shape[];
                    named_sub_shapes.forEach(
                        /**
                         * @brief 列挙した各要素に処理を適用する。
                         * @param x 図形の処理対象。
                         * @return 対象のキーと値を組み合わせた対応表。
                         */
                        x => named_all_shape_map.set(x.name, x));

                    // shape.allShapes().forEach(x => x.show());

                    shape.setRelations();

                    if(shape.mute){
                        continue;
                    }

                    await playShape(this.env, speech, new_shapes, named_all_shape_map, shape);
                }

                start_shape_idx = view.shapes.length;
                await speech.waitEnd();
            }

            view.dirty = true;
        }

        new_shapes.forEach(
            /**
             * @brief 列挙した各要素に処理を適用する。
             * @param x 図形要素の処理対象。
             */
            x => {x.show(); x.setMode(ShapeMode.none); });

        this.env.playback.View__isPlayBack = false;

        setPlayMode(this.env, PlayMode.stop);
        this.env.playback.PlayBack__startIndex = NaN;
    }
}

/**
 * @brief 対象の種類に応じて理由・数式・読み上げ句を表示し、関連図形を強調する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param speech 読み上げる内容と発話状態。
 * @param all_shapes 処理対象となるすべての図形。
 * @param named_all_shape_map 名前から図形を引く対応表。
 * @param shape 処理対象の図形。
 */
export async function playShape(env: Env, speech : AbstractSpeech, all_shapes : MathEntity[], named_all_shape_map : Map<string, Shape>, shape : MathEntity){
    showProperty(env, shape, 0);

    let highlighted = new Set<Reading>();

    if( isExprTransform(shape)){
        await shape.speakExprTransform(speech);
    }
    else if( isShapeEquation(shape)){
    }
    else if( isStatement(shape)){
        await shape.showReasonAndStatement(speech);
    }
    else if( isMotion(shape)){
        await shape.animate(speech);
    }
    else{

        const root_reading = shape.reading();
        if(root_reading.text == ""){

        }
        else if(root_reading.args.length == 0){

            await speakAndHighlight(shape, speech, [root_reading.text]);
        }
        else{

            const text = root_reading.prepareReading();

            const readings = root_reading.getAllReadings();

            msg(`reading:${shape.constructor.name} ${text}`);
            msg("    " + readings.map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param x 1番目の比較・演算対象。
                 * @return 生成または取得した文字列。
                 */
                x => `[${x.start}->${x.end}:${x.text}]`).join(" "));

            speech.callback =
                /**
                 * @brief callbackイベントに応じた処理を実行する。
                 * @param idx 対象要素の添字。
                 */
                (idx : number)=>{
                for(const reading of readings){
                    if(reading.start <= idx){

                        if(!highlighted.has(reading)){
                            msg(`hilight: start:${reading.start} ${reading.text}`);
                            reading.readable.highlight(true);
                            highlighted.add(reading);
                        }
                    }
                }
            }

            if(text != ""){
                await speech.speak(TT(text));
            }
        }
    }

    await speech.waitEnd();

    Array.from(highlighted.values()).forEach(
        /**
         * @brief 対象の強調表示を指定した状態へ切り替える。
         * @param x 1番目の比較・演算対象。
         */
        x => x.readable.highlight(false));
    speech.callback = undefined;

    if( isShapeEquation(shape) ||  isExprTransform(shape)){
        const [, text] = makeNodeTextByApp(shape.equation);

        const div_child = shape.textBlock.div.children[0] as HTMLElement;

        if(isEdge){

            await showFlow(speech, shape.equation, shape.textBlock.div, named_all_shape_map);
        }
        else{

            div_child.style.backgroundColor = "blue";
            await speech.speak(text);
        }

        await speech.waitEnd();
        div_child.style.backgroundColor = "";
    }
    else if( isTextBlock(shape) && shape.isTex){
        const term = parseMath(shape.text);

        await showFlow(speech, term, shape.div, named_all_shape_map);
    }
    else if( isStatement(shape) && shape.mathText != ""){
        const term = parseMath(shape.mathText);

        if(shape.latexBox == undefined){
            shape.latexBox = shape.makeTexUI();
        }

        await showFlow(speech, term, shape.latexBox.div, named_all_shape_map);
    }

    all_shapes.forEach(
        /**
         * @brief 列挙した各要素に処理を適用する。
         * @param x 図形要素の処理対象。
         */
        x => {x.setMode(ShapeMode.none); });
}
