/**
 * @file plane/ts/interaction/playback.ts
 * @brief 操作列から作図を再構成し、生成した要素の説明・音声・強調を再生する。
 */
import type { Env } from "../core/env";
import { Sys } from "../core/env";
import type { AbstractSpeech, Reading } from "@i18n";
import { assert, msg, MyError, PlayMode, sleep, TT, unique } from "@i18n";
import { ShapeMode } from "../core/enums";
import { isMotion } from "../entities/geometry";
import type { MathEntity } from "../core/json";
import type { Operation } from "./operation";
import { ClickShape, EnumSelection, PropertySetting, TheoremApply, ToolFinish, ToolSelection } from "./operation";
import { movePointer, moveToolSelectionPointer } from "./playback_context";
import { showProperty, showPropertyDlg } from "../ui/property";
import { setProperty } from "../ui/property_context";
import type { Shape } from "../entities/shape";
import { isShape } from "../entities/shape";
import { isStatement, speakAndHighlight } from "../entities/statement";
import { Builder__setToolByName } from "./tool";
import type { View } from "../ui/view";
/**
 * @brief 現在の操作列から作図を再構成して指定モードで再生する。
 * @param env 状態と表示を所有する作図環境。
 * @param play_mode 実行する再生モード。
 * @param silent 読み上げ・ポインター移動・待機を省略して高速復元する場合はtrue。
 */
export async function playBack(env: Env, play_mode : PlayMode, silent : boolean = false){
    if (env.disposed || env.playback.View__isPlayBack || (Sys.playbackEnv && Sys.playbackEnv !== env)) {
        throw new MyError("Another playback is running, or this environment is closed.");
    }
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

        env.setPlayMode(play_mode);

        env.playback.playBackOperations = new PlayBack(env, view, operations_copy);

        assert(view.shapes.length == 0);

        await env.playback.playBackOperations.play(silent);

        view.restoreView();

        view.dirty = true;
        view.updateShapes();
    }
    finally {
        env.playback.View__isPlayBack = false;
        env.setPlayMode(PlayMode.stop);
        if (ownsPlayback && Sys.playbackEnv === env) Sys.playbackEnv = undefined;
    }
}

/**
 * @brief 操作列を読み進める再生処理を表す。
 */
export class PlayBack {


    /**
     * @brief この画面の描画と操作履歴。
     */
    private view : View;
    /**
     * @brief 順番に記録した操作列。
     */
    private operations : Operation[];
    /**
     * @brief 次に読む位置または対象の添字。
     */
    private index : number;
    /**
     * @brief 生成要素から再生操作位置への対応。
     */
    shapeToIndex = new Map<MathEntity,number>();
    /**
     * @brief 再生開始時に表示していた要素数。
     */
    private viewShapesLength : number;

    /**
     * @brief 操作列を読み進める再生処理を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param view 描画・入力・履歴を管理する表示。
     * @param operations 読み込むか再生する操作列。
     */
    constructor(readonly env: Env, view : View, operations : Operation[]){
        this.view = view;
        this.operations = operations.slice();
        this.index = 0;
        this.viewShapesLength = view.shapes.length;
    }

    /**
     * @brief 必要な入力または操作列の消費が完了したか調べる。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    done() : boolean {
        return this.operations.length == this.index;
    }

    /**
     * @brief 読み取り位置を次の要素へ進める。
     * @return 取得・生成した操作記録の共通形式。
     */
    next() : Operation {
        if(this.index == this.env.playback.PlayBack__startIndex && this.env.getPlayMode() == PlayMode.fastForward){
            this.env.playback.PlayBack__startIndex = NaN;
            this.env.setPlayMode(PlayMode.normal);
        }

        const shapes = this.view.shapes.slice(this.viewShapesLength);
        for(const shape of shapes){
            this.shapeToIndex.set(shape, this.index);
        }

        this.viewShapesLength = this.view.shapes.length;

        return this.operations[this.index++];
    }

    /**
     * @brief 次の要素を消費せずに参照する。
     * @return 先読みした字句。対応する字句がなければnull。
     */
    peek() : Operation {
        return this.operations[this.index];
    }

    /**
     * @brief 現在の操作添字を取得する。
     * @return 次に実行する操作の0始まり添字。
     */
    getCurrentIndex() : number {
        return this.index;
    }

    /**
     * @brief 記録されている総操作数を取得する。
     * @return 操作列の要素数。
     */
    getTotalCount() : number {
        return this.operations.length;
    }

    /**
     * @brief 自動実行向けに、音声・待機なしで1操作だけ進めて再描画する。
     * @return 実行した操作。すでに終端ならundefined。
     */
    async stepSilent() : Promise<Operation | undefined> {
        if(this.done()){
            return undefined;
        }

        const view : View = this.env.view!;
        const start_shape_idx = view.shapes.length;
        const operation = this.next();
        view.addOperation(operation);

        if(operation instanceof ClickShape){
            let shape : Shape | undefined;
            if(operation.shapeId != undefined){
                shape = this.env.idMap.get(operation.shapeId) as Shape;
                if(!isShape(shape)){
                    throw new MyError(`no shape: ${operation.shapeId}`);
                }
            }
            await this.env.tool.Builder__tool!.click(view, operation.position, shape);
        }
        else if(operation instanceof ToolSelection){
            await Builder__setToolByName(this.env, operation.toolName, false);
        }
        else if(operation instanceof ToolFinish){
            assert(this.env.tool.Builder__toolName == operation.toolName);
            await this.env.tool.Builder__tool!.finish(view);
        }
        else if(operation instanceof PropertySetting){
            const shape = view.allShapes().find(
                /**
                 * @brief 対象IDの図形を探す。
                 * @param x 探索対象の作図要素。
                 * @return IDが一致すればtrue。
                 */
                x => x.id == operation.id);
            if(shape == undefined){
                throw new MyError(`no shape for Property-Setting:${operation.id}`);
            }
            setProperty(shape, operation.name, operation.value);
        }
        else if(operation instanceof EnumSelection){
            // 通常は直前のToolSelection内のshowMenuで消費される。
            return operation;
        }
        else if(operation instanceof TheoremApply){
            if(this.env.applyTheoremOperation == undefined){
                throw new MyError("applyTheoremOperation is not connected.");
            }
            await this.env.applyTheoremOperation(operation, true);
            operation.shapesLength = view.shapes.length;
            operation.relationLogsLength = view.relationLogs.length;
        }
        else{
            throw new MyError();
        }

        if(this.env.tool.Builder__tool!.done){
            this.env.tool.Builder__tool!.done = false;
            const shapes = view.shapes.slice(start_shape_idx);
            for(const shape of shapes){
                const sub_shapes : Shape[] = [];
                shape.getAllShapes(sub_shapes);
                for(const sub of unique(sub_shapes)){
                    sub.show();
                }
                shape.setRelations();
            }
        }

        view.updateShapes();
        view.renderNow();
        return operation;
    }

    /**
     * @brief 記録された操作列を順に実行して作図を復元する。
     * @param silent 読み上げ・ポインター移動・待機を省略して高速復元する場合はtrue。
     */
    async play(silent : boolean = false){
        this.env.playback.View__isPlayBack = true;

        const view : View = this.env.view!;
        let start_shape_idx = view.shapes.length;

        const speech = silent ? undefined : this.env.createSpeech();

        let new_shapes : MathEntity[] = view.shapes.slice();

        while(!this.done()){
            if(this.env.getPlayMode() == PlayMode.stop){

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
                if(!silent){
                    await movePointer(this.env, operation.position);
                }
                let shape : Shape | undefined;
                if(operation.shapeId != undefined){
                    shape = this.env.idMap.get(operation.shapeId) as Shape;
                    if( isShape(shape)){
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
            else if(operation instanceof ToolSelection){
                if(!silent){
                    await moveToolSelectionPointer(this.env, operation);
                }
                await Builder__setToolByName(this.env, operation.toolName, false);
            }
            else if(operation instanceof ToolFinish){
                assert(this.env.tool.Builder__toolName == operation.toolName);
                await this.env.tool.Builder__tool!.finish(view);
            }
            else if(operation instanceof PropertySetting){
                const shape = view.allShapes().find(
                    /**
                     * @brief 検索対象の要素が条件を満たすか調べる。
                     * @param x X成分または演算の入力値。
                     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                     */
                    x => x.id == operation.id)!;
                if(shape == undefined){
                    msg(`no shape for Property-Setting:${operation.id}`);
                    throw new MyError();
                }

                if(!silent && [ "name", "lineKind", "angleMark" ].includes(operation.name)){
                    await showPropertyDlg(this.env, shape, operation);
                }
                else{
                    setProperty(shape, operation.name, operation.value);
                }
            }
            else if(operation instanceof TheoremApply){
                if(this.env.applyTheoremOperation == undefined){
                    throw new MyError("applyTheoremOperation is not connected.");
                }
                await this.env.applyTheoremOperation(operation, silent, speech);
                operation.shapesLength = view.shapes.length;
                operation.relationLogsLength = view.relationLogs.length;
                start_shape_idx = view.shapes.length;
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
                         * @brief 各要素へ表示・状態の更新を適用する。
                         * @param x X成分または演算の入力値。
                         */
                        x => x.show());
                    new_shapes = unique(new_shapes.concat(sub_shapes));

                    // shape.allShapes().forEach(x => x.show());

                    shape.setRelations();

                    if(silent || shape.mute){
                        continue;
                    }

                    await playShape(this.env, speech!, new_shapes, shape);
                }

                start_shape_idx = view.shapes.length;
                if(speech != undefined){
                    await speech.waitEnd();
                }
            }

            if(!silent){
                view.dirty = true;
            }
        }

        const trailingShapes = this.view.shapes.slice(this.viewShapesLength);
        for(const shape of trailingShapes){
            this.shapeToIndex.set(shape, this.index);
        }
        this.viewShapesLength = this.view.shapes.length;

        new_shapes.forEach(
            /**
             * @brief 各要素へ表示・状態の更新を適用する。
             * @param x X成分または演算の入力値。
             */
            x => {x.show(); x.setMode(ShapeMode.none); });

        this.env.playback.View__isPlayBack = false;

        this.env.setPlayMode(PlayMode.stop);
        this.env.playback.PlayBack__startIndex = NaN;
    }
}

/**
 * @brief 生成要素の属性を表示し、種類ごとの説明・アニメーションを再生する。
 * @param env 状態と表示を所有する作図環境。
 * @param speech 説明の読み上げに使う音声。
 * @param all_shapes 探索対象となる全作図要素。
 * @param shape 操作する作図要素。
 */
export async function playShape(env: Env, speech : AbstractSpeech, all_shapes : MathEntity[], shape : MathEntity){
    showProperty(env, shape, 0);

    let highlighted = new Set<Reading>();

    if( isStatement(shape)){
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
                 * @brief 各要素を出力用の値へ変換する。
                 * @param x X成分または演算の入力値。
                 * @return 取得・生成した文字列。
                 */
                x => `[${x.start}->${x.end}:${x.text}]`).join(" "));

            speech.callback =
                /**
                 * @brief 状態の変化を通知する処理を処理する。
                 * @param idx 対象の添字。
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
         * @brief 各要素へ表示・状態の更新を適用する。
         * @param x X成分または演算の入力値。
         */
        x => x.readable.highlight(false));
    speech.callback = undefined;

    all_shapes.forEach(
        /**
         * @brief 各要素へ表示・状態の更新を適用する。
         * @param x X成分または演算の入力値。
         */
        x => {x.setMode(ShapeMode.none); });
}
