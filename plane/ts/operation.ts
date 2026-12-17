/**
 * @file plane/ts/operation.ts
 * @brief 作図の入力を操作記録として表現し、操作JSONの読込・保存を行う。図形JSONとは別形式。
 */
import type { Env } from "./env";
import type { TheoremDocumentJSON } from "./theorem/theorem_document";
/**
 * @brief 操作の記録形式と、文字入力・JSON読込・保存。
 */
import { assert, msg, MyError, Vec2 } from "@i18n";
import type { Anchor } from "@layout";
import { saveBlob } from "@layout";
import type { Term } from "@parser";
import { Path } from "@parser";
import { isShapeEquation } from "./deduction/shape_equation";
import type { TextBlock } from "./json";
import { isTextBlock } from "./json";
import type { Point, Shape } from "./shape";
import { isShape } from "./shape";
/**
 * @brief 対象がToolSelectionのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がToolSelectionのインスタンスかを表す真偽値。
 */
export function isToolSelection(obj : any) : obj is ToolSelection {
    return obj instanceof ToolSelection;
}

/**
 * @brief 対象がEnumSelectionのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がEnumSelectionのインスタンスかを表す真偽値。
 */
export function isEnumSelection(obj : any) : obj is EnumSelection {
    return obj instanceof EnumSelection;
}

/**
 * @brief 対象がTextPromptのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がTextPromptのインスタンスかを表す真偽値。
 */
export function isTextPrompt(obj : any) : obj is TextPrompt {
    return obj instanceof TextPrompt;
}

/**
 * @brief 対象がPropertySettingのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がPropertySettingのインスタンスかを表す真偽値。
 */
export function isPropertySetting(obj : any) : obj is PropertySetting {
    return obj instanceof PropertySetting;
}

/**
 * @brief 対象がClickShapeのインスタンスかを判定する。
 * @param obj 生成するオブジェクトの属性と参照。
 * @return 対象がClickShapeのインスタンスかを表す真偽値。
 */
export function isClickShape(obj : any) : obj is ClickShape {
    return obj instanceof ClickShape;
}

/**
 * @brief 再生できる一回の入力と、その時点の図形・関係履歴の位置。
 */
export abstract class Operation {
    /**
     * @brief この環境で操作を識別する連番。
     */
    operationId : number;
    /**
     * @brief 操作のまとまりを確定した時点の図形数。
     */
    shapesLength = NaN;
    /**
     * @brief 操作のまとまりを確定した時点の関係変更数。
     */
    relationLogsLength = NaN;

    /**
     * @brief 対象を文字列で表現する。
     * @return 生成または取得した文字列。
     */
    abstract toString() : string;
    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    abstract toJson() : any;

    /**
     * @brief Operationの初期状態を、定義に必要な引数と参照から設定する。
     * @param env この対象が所属する作図環境。
     */
    constructor(
        /**
         * @brief この対象が所属する作図環境。
         */
         readonly env: Env){
        this.operationId = env.entity.Operation__maxId++;
    }

    /**
     * @brief 操作の記録内容を診断用の文字列で返す。
     * @return 生成または取得した文字列。
     */
    dump() : string {
        return this.toString();
    }
}

/**
 * @brief 作図座標・選択した図形・生成した点を記録するクリック入力。
 */
export class ClickShape extends Operation {
    /**
     * @brief 対象の位置。
     */
    position : Vec2;
    /**
     * @brief クリック・選択の対象となる図形ID。
     */
    shapeId : string | undefined;
    /**
     * @brief このクリックで新しく作った点。
     */
    createdPoint? : Point;

    /**
     * @brief ClickShapeの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param position 対象位置の二次元座標。
     * @param shapeId 操作対象の図形ID。
     */
    constructor(env: Env, position : Vec2, shapeId : string | undefined){
        super(env);
        this.position = position;
        this.shapeId    = shapeId;
    }

    /**
     * @brief 対象を文字列で表現する。
     * @return 生成または取得した文字列。
     */
    toString() : string {
        let shape_str = "";

        if(this.shapeId != undefined){
            const shape = this.env.idMap.get(this.shapeId) as Shape;
            assert( isShape(shape));
            shape_str = `${this.shapeId} ${shape.constructor.name}`;
        }

        /**
         * @brief 座標の絶対値に応じて小数点以下の桁数を切り替える。
         * @param n 個数または範囲の大きさ。
         * @return 生成または取得した文字列。
         */
        const fnc = (n:number)=>(10 < Math.abs(n) ? n.toFixed(1) : n.toFixed(2));

        const x = fnc(this.position.x);
        const y = fnc(this.position.y);

        return `click ${x} ${y} ${shape_str}`;
    }

    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    toJson() : any {
        const result: any = {
            op: "click",
            x: Number(this.position.x.toFixed(2)),
            y: Number(this.position.y.toFixed(2)),
        };

        if(this.shapeId != undefined){
            result.shapeId = this.shapeId;
        }

        return result;
    }

    /**
     * @brief 操作の記録内容を診断用の文字列で返す。
     * @return 生成または取得した文字列。
     */
    dump() : string {
        if(this.createdPoint == undefined){
            return this.toString();
        }
        else{
            return this.toString() + `point:${this.createdPoint.id} ${this.createdPoint.position}`;
        }
    }
}

/**
 * @brief 文字ブロックのIDと式内のパスで選択項を記録する入力。
 */
export class ClickTerm extends Operation {
    /**
     * @brief 数式の選択元となる文字ブロックのID。
     */
    textBlock_id : string;
    /**
     * @brief ルートから選択項へ至る引数番号の列。
     */
    indexes : number[];

    /**
     * @brief ClickTermの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param textBlock_id 数式を表示する文字ブロックのID。
     * @param indexes 数式のルートから対象項までの引数番号の列。
     */
    constructor(env: Env, textBlock_id : string, indexes : number[]){
        super(env);
        this.textBlock_id = textBlock_id;
        this.indexes = indexes.slice();
    }

    /**
     * @brief 保存した文字ブロックIDとパスから、現在の数式内の選択項を解決する。
     * @return 文字ブロックと、その数式内で選択されている項。
     */
    getTextBlockTerm() : [TextBlock, Term] {
        let textBlock = this.env.view!.allShapes().find(
            /**
             * @brief 検索条件に一致する要素を判定する。
             * @param x 図形要素の処理対象。
             * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.id == this.textBlock_id) as TextBlock;
        if(!( isTextBlock(textBlock)) || textBlock.getEquation() == undefined){
            if( isShapeEquation(textBlock)){
                // !!!!!!!!!!!!!!!!!!!!!!!! ソース修正の副作用の経過措置 !!!!!!!!!!!!!!!!!!!!!!!!!!!!
                textBlock = textBlock.textBlock;
                assert(textBlock.getEquation() != undefined);
            }
            else{
                throw new MyError();
            }
        }

        const path = new Path(this.indexes);
        const term  = path.getTerm(textBlock.getEquation()!);

        return [textBlock, term];
    }

    /**
     * @brief 対象を文字列で表現する。
     * @return 生成または取得した文字列。
     */
    toString() : string {
        if(this.indexes.length == 0){
            msg(`no indexes:term ${this.textBlock_id}`);
        }
        return `term ${this.textBlock_id}  ${this.indexes.join(":")}`;
    }

    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    toJson() : any {
        const result: any = {
            op: "term",
            textBlock_id: this.textBlock_id,
            indexes: this.indexes.slice()
        };

        return result;
    }
}

/**
 * @brief 文字ブロックIDと引数番号列から項クリックの記録を生成する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param textBlock_id 数式を表示する文字ブロックのID。
 * @param indexes 数式のルートから対象項までの引数番号の列。
 * @return 文字ブロックIDと引数番号列から項クリックの記録。
 */
export function makeClickTerm(env: Env, textBlock_id : string, indexes : number[]) : ClickTerm {
    return new ClickTerm(env, textBlock_id, indexes);
}

/**
 * @brief 選択したツールのクラス名を記録する入力。
 */
export class ToolSelection extends Operation {
    /**
     * @brief 選択・確定したツールのクラス名。
     */
    toolName : string;

    /**
     * @brief ToolSelectionの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param tool_name 選択するツールの名前。
     */
    constructor(env: Env, tool_name : string){
        super(env);
        this.toolName = tool_name;
    }

    /**
     * @brief 対象を文字列で表現する。
     * @return 生成または取得した文字列。
     */
    toString() : string {
        return `tool  ${this.toolName}`;
    }

    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    toJson() : any {
        return { op: "tool", name: this.toolName };
    }
}

/**
 * @brief ツールの確定操作を記録する入力。
 */
export class ToolFinish extends Operation {
    /**
     * @brief 選択・確定したツールのクラス名。
     */
    toolName : string;

    /**
     * @brief ToolFinishの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param tool_name 選択するツールの名前。
     */
    constructor(env: Env, tool_name : string){
        super(env);
        this.toolName = tool_name;
    }

    /**
     * @brief 対象を文字列で表現する。
     * @return 生成または取得した文字列。
     */
    toString() : string {
        return `finish  ${this.toolName}`;
    }

    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    toJson() : any {
        return { op: "finish", name: this.toolName };
    }
}

/**
 * @brief メニューで選んだ列挙値を記録する入力。
 */
export class EnumSelection extends Operation {
    /**
     * @brief 対象が保持する値。
     */
    value     : number;

    /**
     * @brief EnumSelectionの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param value 判定・変換・設定の対象となる値。
     */
    constructor(env: Env, value : number){
        super(env);
        this.value = value;
    }

    /**
     * @brief 対象を文字列で表現する。
     * @return 生成または取得した文字列。
     */
    toString() : string {
        return `enum  ${this.value}`;
    }

    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    toJson() : any {
        return { op: "enum", value: this.value };
    }
}

/**
 * @brief 入力ダイアログに指定した文字列を記録する入力。
 */
export class TextPrompt extends Operation {
    /**
     * @brief 表示または処理の対象となる文字列。
     */
    text : string;

    /**
     * @brief TextPromptの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param text 処理対象の文字列。
     */
    constructor(env: Env, text : string){
        super(env);
        this.text = text;
    }

    /**
     * @brief 対象を文字列で表現する。
     * @return 生成または取得した文字列。
     */
    toString() : string {
        return `text  '${this.text}'`;
    }

    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    toJson() : any {
        return { op: "text", text: this.text };
    }
}

/**
 * @brief 変更した要素のID・属性名・値を記録する入力。
 */
export class PropertySetting extends Operation {
    /**
     * @brief 参照や識別に用いるID。
     */
    id    : string;
    /**
     * @brief 対象を識別・表示する名前。
     */
    name  : string;
    /**
     * @brief 対象が保持する値。
     */
    value : string | number;

    /**
     * @brief PropertySettingの初期状態を、定義に必要な引数と参照から設定する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param id 対象を識別するID。
     * @param name 対象を識別する名前。
     * @param value 判定・変換・設定の対象となる値。
     */
    constructor(env: Env, id : string, name : string, value : string | number){
        super(env);
        this.id    = id;
        this.name  = name;
        this.value = value;
        // msg(`========== Property-Setting:${name} [${value}] ==================================================`)
    }

    /**
     * @brief 対象を文字列で表現する。
     * @return 生成または取得した文字列。
     */
    toString() : string {
        if(typeof this.value == "string"){

            return `property ${this.id} ${this.name} '${this.value}'`;
        }
        else{

            return `property ${this.id} ${this.name} ${this.value}`;
        }
    }

    /**
     * @brief この要素の保存用属性を返す。図形への参照はIDとして記録する。
     * @return この要素の保存用属性。
     */
    toJson() : any {
        const result: any = {
            op: "property",
            id: this.id,
            name: this.name,
            value: this.value
        };

        return result;
    }
}

console.log(`Loaded: operation`);

/**
 * @brief 通常は入力を受け付け、再生中は記録したTextPromptから文字列を取得する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param message 表示または例外に用いる説明。
 * @return 入力された文字列、または取消時のnull。再生中は記録済みの文字列。
 */
export function inputTextPrompt(env: Env, message : string) : string | null {
    let text : string | null;

    if(env.playback.View__isPlayBack){

        const operation = env.playback.playBackOperations!.next();
        env.view!.addOperation(operation);
        if( isTextPrompt(operation)){
            text = operation.text;
        }
        else{
            throw new MyError();
        }
    }
    else{

        text = prompt(message);
        if(text != null){
            env.view!.addOperation(new TextPrompt(env, text.trim()));
        }
    }

    return text;
}

/**
 * @brief 保存済み定理の証明全文とID対応を固定し、ファイル更新から独立して再生する入力。
 */
export class ApplyTheoremOperation extends Operation {
    /**
     * @brief 適用時の開始図形・主張・証明操作のコピー。
     */
    readonly theorem: TheoremDocumentJSON;
    /**
     * @brief 定理側IDから作図側IDへの対応のコピー。
     */
    readonly bindings: Readonly<Record<string, string>>;

    /**
     * @brief 形式検証済みの定理文書をコピーし、対応IDの形式を検証する。
     * JSON読込時の定理文書の検証はloadOperationsJSONが担当する。前提の成立は適用時に確認する。
     * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
     * @param theorem 適用または検査する定理文書。
     * @param bindings 定理側の図形IDから作図側の図形IDへの対応。
     */
    constructor(env: Env, theorem: TheoremDocumentJSON, bindings: unknown) {
        super(env);
        this.theorem = structuredClone(theorem);
        if (!bindings || typeof bindings !== "object" || Array.isArray(bindings)
            || !Object.entries(bindings).every(
                /**
                 * @brief 各要素が共通条件を満たすかを判定する。
                 * @param arg1 列挙したキーと値、または添字と要素の組。
                 * @return 各要素が共通条件を満たすかを表す真偽値。
                 */
                ([key, value]) => /^(0|[1-9]\d*)$/.test(key) && Number.isSafeInteger(Number(key))
                && typeof value === "string" && /^(0|[1-9]\d*)$/.test(value) && Number.isSafeInteger(Number(value)))) {
            throw new Error("定理の図形対応はIDからIDへのオブジェクトで指定してください。");
        }
        this.bindings = {...bindings as Record<string, string>};
    }

    /**
     * @brief 操作一覧へ定理名を表示する。
     * @return 生成または取得した文字列。
     */
    toString(): string {
        return `apply-theorem ${this.theorem.name}`;
    }

    /**
     * @brief 外部ファイルを参照せずに再生できる操作JSONを返す。
     * @return 外部ファイルを参照せずに再生できる操作JSON。
     */
    toJson(): any {
        return {op: "apply-theorem", theorem: this.theorem, bindings: this.bindings};
    }
}

/**
 * @brief version 3以降の操作オブジェクト列を検証し、各入力クラスへ復元する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param data 処理対象の入力データ。
 * @return 非同期処理の完了時に得られる、取得または生成した操作の配列。
 */
export async function loadOperationsJSON(env: Env, data: any): Promise<Operation[]> {
    if(data == null || !Array.isArray(data.operations)
        || (data.version !== undefined && (typeof data.version !== "number" || !Number.isFinite(data.version) || data.version < 3))
        || !data.operations.every(
            /**
             * @brief 各要素が共通条件を満たすかを判定する。
             * @param operation 実行または記録する操作。
             * @return 各要素が共通条件を満たすかを表す真偽値。
             */
            (operation: any) => operation != null && typeof operation === "object" && !Array.isArray(operation) && typeof operation.op === "string")){
        throw new MyError("Expected operation objects (version 3 or later). Legacy operation strings and shape JSON are no longer supported.");
    }

    const view = env.view!;
    view.clearCanvas();

    let operations: Operation[] = [];

    for (const opData of data.operations) {
        let operation: Operation;

        switch (opData.op) {
            case "apply-theorem": {
                // 検証器は図形復元からツールも参照するため、操作クラスの初期化後に読み込む。
                const {parseTheoremDocument} = await import("./theorem/theorem_library");
                operation = new ApplyTheoremOperation(env, parseTheoremDocument(opData.theorem), opData.bindings);
                break;
            }
            case "click": {
                const position = new Vec2(opData.x, opData.y);
                operation = new ClickShape(env, position, opData.shapeId);
                break;
            }

            case "term": {
                operation = makeClickTerm(env, opData.textBlock_id, opData.indexes);
                break;
            }

            case "tool": {
                operation = new ToolSelection(env, opData.name);
                break;
            }

            case "finish": {
                operation = new ToolFinish(env, opData.name);
                break;
            }

            case "enum": {
                operation = new EnumSelection(env, opData.value);
                break;
            }

            case "text": {
                operation = new TextPrompt(env, opData.text);
                break;
            }

            case "property": {
                operation = new PropertySetting(env, opData.id, opData.name, opData.value);
                break;
            }

            default:
                throw new MyError(`Unknown operation op: ${opData.op}`);
        }

        operations.push(operation);
    }

    return operations;
}

/**
 * @brief 完全な操作履歴を持つ作図を、ダウンロード用のJSONとして保存する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param anchor ファイル保存に用いるリンク部品。
 */
export function saveJson(env: Env, anchor : Anchor){
    if (!env.operationHistoryComplete) {
        alert("この作図には全操作の履歴がありません。図形JSON保存を使用してください。");
        return;
    }
    const text = getOperationsText(env);

    const blob = new Blob([text], { type: 'application/json' });

    saveBlob(anchor, "movie", blob);
}

/**
 * @brief version 3の操作JSONを文字列で返す。履歴のない図形JSON由来の作図は拒否する。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @return 生成または取得した文字列。
 */
export function getOperationsText(env: Env){
    if (!env.operationHistoryComplete) throw new MyError("プロパティJSONから読み込んだ作図には、保存可能な全操作の履歴がありません。");
    const data = {
        version : 3,
        operations : env.view!.operations.map(
            /**
             * @brief この要素の保存用属性を返す。
             * @param x 1番目の比較・演算対象。
             * @return この要素の保存用属性。
             */
            x => x.toJson())
    };

    const doc_text = JSON.stringify(data, null, 4);
    msg(`operations-text : \n${doc_text}\n`);

    return doc_text;
}
