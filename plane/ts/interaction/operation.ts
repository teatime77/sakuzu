/**
 * @file plane/ts/interaction/operation.ts
 * @brief 操作記録のデータ形式を定義し、JSONの読込・保存を行う。
 */
import type { Env } from "../core/env";
import { assert, msg, MyError, Vec2 } from "@i18n";
import type { Point, Shape } from "../entities/shape";
import { isShape } from "../entities/shape";
/**
 * @brief 対象がツール選択の記録かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isToolSelection(obj : any) : obj is ToolSelection {
    return obj instanceof ToolSelection;
}

/**
 * @brief 対象が理由選択の記録かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isEnumSelection(obj : any) : obj is EnumSelection {
    return obj instanceof EnumSelection;
}

/**
 * @brief 対象が属性設定の記録かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isPropertySetting(obj : any) : obj is PropertySetting {
    return obj instanceof PropertySetting;
}

/**
 * @brief 対象が位置と図形を指定したクリックの記録かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isClickShape(obj : any) : obj is ClickShape {
    return obj instanceof ClickShape;
}

/**
 * @brief 対象が定理適用の記録かどうか調べる。
 * @param obj 判定対象の値。
 * @return TheoremApplyであればtrue、それ以外はfalse。
 */
export function isTheoremApply(obj : any) : obj is TheoremApply {
    return obj instanceof TheoremApply;
}

/**
 * @brief 操作記録の共通形式を表す。
 * @details 保存する操作はtool・click・enum・property・finishの五種類。tool/finishのnameはtool.tsの登録クラス名、propertyのidは所属Envの要素IDと対応する。再生側はplayback.tsがこの列を順に消費する。
 */
export abstract class Operation {
    /**
     * @brief 記録した操作を識別する通し番号。
     */
    operationId : number;
    /**
     * @brief 操作の区切りでの図形配列の長さ。
     */
    shapesLength = NaN;
    /**
     * @brief 操作の区切りでの関係変更記録の長さ。
     */
    relationLogsLength = NaN;

    /**
     * @brief 対象をログ表示用の文字列へ変換する。
     * @return function toString() { [native code] }
     */
    abstract toString() : string;
    /**
     * @brief この操作の種類に必要な項目だけをJSON用の値へ変換する。
     * @return 操作の種類をopで示す保存用オブジェクト。
     */
    abstract toJson() : any;

    /**
     * @brief 操作記録の共通形式を初期化する。
     * @param env 状態と表示を所有する作図環境。
     */
    constructor(readonly env: Env){
        this.operationId = env.entity.Operation__maxId++;
    }

    /**
     * @brief 操作または対象の診断用の文字列を生成する。
     * @return 取得・生成した文字列。
     */
    dump() : string {
        return this.toString();
    }
}

/**
 * @brief 位置と図形を指定したクリックの記録を表す。
 */
export class ClickShape extends Operation {
    /**
     * @brief 位置を表す二次元座標。
     */
    position : Vec2;
    /**
     * @brief クリックした要素の識別子。未指定の場合もある。
     */
    shapeId : string | undefined;
    /**
     * @brief クリックから新しく作った点。
     */
    createdPoint? : Point;

    /**
     * @brief 位置と図形を指定したクリックの記録を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param position 位置を表す二次元座標。
     * @param shapeId クリックした要素の識別子。
     */
    constructor(env: Env, position : Vec2, shapeId : string | undefined){
        super(env);
        this.position = position;
        this.shapeId    = shapeId;
    }

    /**
     * @brief 対象をログ表示用の文字列へ変換する。
     * @return function toString() { [native code] }
     */
    toString() : string {
        let shape_str = "";

        if(this.shapeId != undefined){
            const shape = this.env.idMap.get(this.shapeId) as Shape;
            assert( isShape(shape));
            shape_str = `${this.shapeId} ${shape.constructor.name}`;
        }

        /**
         * @brief クリック座標の大きさに応じて表示用の桁数を選ぶ。
         * @param n 要素数または演算の入力値。
         * @return 小数第1位または第2位まで表示した座標文字列。
         */
        const fnc = (n:number)=>(10 < Math.abs(n) ? n.toFixed(1) : n.toFixed(2));

        const x = fnc(this.position.x);
        const y = fnc(this.position.y);

        return `click ${x} ${y} ${shape_str}`;
    }

    /**
     * @brief この操作の種類に必要な項目だけをJSON用の値へ変換する。
     * @return 操作の種類をopで示す保存用オブジェクト。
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
     * @brief 操作または対象の診断用の文字列を生成する。
     * @return 取得・生成した文字列。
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
 * @brief ツール選択の記録を表す。
 */
export class ToolSelection extends Operation {
    /**
     * @brief 選択したツールのクラス名。保存・再生で共通に使う。
     */
    toolName : string;

    /**
     * @brief ツール選択の記録を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param tool_name 選択するツールの登録名。
     */
    constructor(env: Env, tool_name : string){
        super(env);
        this.toolName = tool_name;
    }

    /**
     * @brief 対象をログ表示用の文字列へ変換する。
     * @return function toString() { [native code] }
     */
    toString() : string {
        return `tool  ${this.toolName}`;
    }

    /**
     * @brief この操作の種類に必要な項目だけをJSON用の値へ変換する。
     * @return 操作の種類をopで示す保存用オブジェクト。
     */
    toJson() : any {
        return { op: "tool", name: this.toolName };
    }
}

/**
 * @brief 入力完了の記録を表す。
 */
export class ToolFinish extends Operation {
    /**
     * @brief 選択したツールのクラス名。保存・再生で共通に使う。
     */
    toolName : string;

    /**
     * @brief 入力完了の記録を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param tool_name 選択するツールの登録名。
     */
    constructor(env: Env, tool_name : string){
        super(env);
        this.toolName = tool_name;
    }

    /**
     * @brief 対象をログ表示用の文字列へ変換する。
     * @return function toString() { [native code] }
     */
    toString() : string {
        return `finish  ${this.toolName}`;
    }

    /**
     * @brief この操作の種類に必要な項目だけをJSON用の値へ変換する。
     * @return 操作の種類をopで示す保存用オブジェクト。
     */
    toJson() : any {
        return { op: "finish", name: this.toolName };
    }
}

/**
 * @brief 理由選択の記録を表す。
 */
export class EnumSelection extends Operation {
    /**
     * @brief 保持または設定する値。
     */
    value     : number;

    /**
     * @brief 理由選択の記録を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param value 設定または比較する値。
     */
    constructor(env: Env, value : number){
        super(env);
        this.value = value;
    }

    /**
     * @brief 対象をログ表示用の文字列へ変換する。
     * @return function toString() { [native code] }
     */
    toString() : string {
        return `enum  ${this.value}`;
    }

    /**
     * @brief この操作の種類に必要な項目だけをJSON用の値へ変換する。
     * @return 操作の種類をopで示す保存用オブジェクト。
     */
    toJson() : any {
        return { op: "enum", value: this.value };
    }
}

/**
 * @brief 属性設定の記録を表す。
 */
export class PropertySetting extends Operation {
    /**
     * @brief 対象を識別するID。
     */
    id    : string;
    /**
     * @brief 対象の名前。
     */
    name  : string;
    /**
     * @brief 保持または設定する値。
     */
    value : string | number;

    /**
     * @brief 属性設定の記録を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param id 対象の識別子。
     * @param name 対象の名前。
     * @param value 設定または比較する値。
     */
    constructor(env: Env, id : string, name : string, value : string | number){
        super(env);
        this.id    = id;
        this.name  = name;
        this.value = value;
        // msg(`========== Property-Setting:${name} [${value}] ==================================================`)
    }

    /**
     * @brief 対象をログ表示用の文字列へ変換する。
     * @return function toString() { [native code] }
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
     * @brief この操作の種類に必要な項目だけをJSON用の値へ変換する。
     * @return 操作の種類をopで示す保存用オブジェクト。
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

/**
 * @brief 定理ファイルの適用を記録する操作を表す。
 */
export class TheoremApply extends Operation {
    /**
     * @brief 適用した定理ファイル名（public/drawings内のファイル名）。
     */
    theoremFile : string;
    /**
     * @brief 定理側(GA)の点IDから作図側(GB)の点IDへの対応表。
     */
    pointMap : Record<string, string>;
    /**
     * @brief 定理側(GA)の直線IDから作図側(GB)の直線IDへの対応表。
     */
    lineMap : Record<string, string>;
    /**
     * @brief 定理側(GA)の円・円弧IDから作図側(GB)の円・円弧IDへの対応表。
     */
    circleMap : Record<string, string>;
    /**
     * @brief 定理側(GA)と作図側(GB)の角度IDペア一覧。
     */
    anglePairs : [string, string][];
    /**
     * @brief 定理側(GA)と作図側(GB)の長さ記号IDペア一覧。
     */
    lengthSymbolPairs : [string, string][];

    /**
     * @brief 定理適用の操作記録を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 定理ファイル名と対応表。
     */
    constructor(env: Env, obj : {
        /**
         * @brief 適用した定理ファイル名。
         */
        theoremFile : string,
        /**
         * @brief 点IDの対応表。
         */
        pointMap : Record<string, string>,
        /**
         * @brief 直線IDの対応表。
         */
        lineMap : Record<string, string>,
        /**
         * @brief 円・円弧IDの対応表。
         */
        circleMap? : Record<string, string>,
        /**
         * @brief 角度IDの対応ペア一覧。
         */
        anglePairs? : [string, string][],
        /**
         * @brief 長さ記号IDの対応ペア一覧。
         */
        lengthSymbolPairs? : [string, string][] }){
        super(env);
        this.theoremFile = obj.theoremFile;
        this.pointMap = { ...obj.pointMap };
        this.lineMap = { ...obj.lineMap };
        this.circleMap = { ...(obj.circleMap ?? {}) };
        this.anglePairs = (obj.anglePairs ?? []).map(
            /**
             * @brief ペアを複製する。
             * @param p IDペア。
             * @return 複製したIDペア。
             */
            p => [p[0], p[1]] as [string, string]);
        this.lengthSymbolPairs = (obj.lengthSymbolPairs ?? []).map(
            /**
             * @brief ペアを複製する。
             * @param p IDペア。
             * @return 複製したIDペア。
             */
            p => [p[0], p[1]] as [string, string]);
    }

    /**
     * @brief 対象をログ表示用の文字列へ変換する。
     * @return ログ文字列。
     */
    toString() : string {
        return `theorem ${this.theoremFile}`;
    }

    /**
     * @brief この操作をJSON用のオブジェクトへ変換する。
     * @return 保存用オブジェクト。
     */
    toJson() : any {
        const out: any = {
            op : "theorem",
            theoremFile : this.theoremFile,
            pointMap : { ...this.pointMap },
            lineMap : { ...this.lineMap },
            anglePairs : this.anglePairs.map(
                /**
                 * @brief ペアを複製する。
                 * @param p IDペア。
                 * @return 複製したIDペア。
                 */
                p => [p[0], p[1]]),
            lengthSymbolPairs : this.lengthSymbolPairs.map(
                /**
                 * @brief ペアを複製する。
                 * @param p IDペア。
                 * @return 複製したIDペア。
                 */
                p => [p[0], p[1]]),
        };
        if(Object.keys(this.circleMap).length > 0){
            out.circleMap = { ...this.circleMap };
        }
        return out;
    }
}

console.log(`Loaded: operation`);

/**
 * @brief 操作オブジェクト形式の外形を検査し、作図を消去して操作列を読み込む。
 * @param env 状態と表示を所有する作図環境。
 * @param data 渡す初期値または処理対象の値。
 * @return 復元した操作インスタンスの配列。
 * @details 入力はoperations配列を持つオブジェクト。versionは省略可能で、指定時は有限の数値かつ3以上。旧文字列操作と図形JSONは非対応。外形検査後にViewを消去して各opを読み込むため、未知のopなど途中の失敗では元の作図へ戻さない。
 */
export async function loadOperationsJSON(env: Env, data: any): Promise<Operation[]> {
    if(data == null || !Array.isArray(data.operations)
        || (data.version !== undefined && (typeof data.version !== "number" || !Number.isFinite(data.version) || data.version < 3))
        || !data.operations.every(
            /**
             * @brief すべての要素に要求する条件を判定する。
             * @param operation 読み込むか適用する操作。
             * @return 小数第1位または第2位まで表示した座標文字列。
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
            case "click": {
                const position = new Vec2(opData.x, opData.y);
                operation = new ClickShape(env, position, opData.shapeId);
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

            case "property": {
                operation = new PropertySetting(env, opData.id, opData.name, opData.value);
                break;
            }

            case "theorem": {
                operation = new TheoremApply(env, {
                    theoremFile : opData.theoremFile,
                    pointMap : opData.pointMap ?? {},
                    lineMap : opData.lineMap ?? {},
                    circleMap : opData.circleMap ?? {},
                    anglePairs : opData.anglePairs ?? [],
                    lengthSymbolPairs : opData.lengthSymbolPairs ?? [],
                });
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
 * @brief 現在の操作列をJSONとしてダウンロードする。
 * @param env 状態と表示を所有する作図環境。
 * @param anchor クリックするリンク要素。
 */
export function saveJson(env: Env, anchor : HTMLAnchorElement){
    const text = getOperationsText(env);
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    anchor.href = url;
    anchor.download = "movie.json";
    anchor.click();
    URL.revokeObjectURL(url);
}

/**
 * @brief 現在の操作列をversion 3のJSON文字列へ変換する。
 * @param env 状態と表示を所有する作図環境。
 * @return 保存可能な操作JSONの文字列。
 * @details version: 3とoperationsを持つオブジェクトを4空白のインデントで出力する。clickの座標はtoJsonで小数第2位へ丸める。
 */
export function getOperationsText(env: Env){
    const data = {
        version : 3,
        operations : env.view!.operations.map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x X成分または演算の入力値。
             * @return 小数第1位または第2位まで表示した座標文字列。
             */
            x => x.toJson())
    };

    const doc_text = JSON.stringify(data, null, 4);
    msg(`operations-text : \n${doc_text}\n`);

    return doc_text;
}
