/**
 * @file plane/ts/core/json.ts
 * @brief 作図要素の識別子・共通属性を管理する。
 */
import type { Env } from "./env";
import type { AbstractSpeech, Readable } from "@i18n";
import { assert, MyError, Reading } from "@i18n";
import { ShapeMode } from "./enums";

/**
 * @brief 所属Envと識別子を持つ要素を表す。
 */
export abstract class Widget {
    /**
     * @brief 対象を識別するID。
     */
    id : string;
    /**
     * @brief 依存先より後に再計算するための順序番号。
     */
    order : number = NaN;

    /**
     * @brief 所属Envと識別子を持つ要素を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(readonly env: Env, obj : any){
        if (env.disposed){
            throw new MyError("This drawing environment is closed.");
        }
        if(obj.id != undefined){

            this.id = `${obj.id}`;
            env.entity.Widget__maxId = Math.max(env.entity.Widget__maxId, obj.id);

        }
        else{
            this.id = `${++env.entity.Widget__maxId}`;
        }
        assert(!env.idMap.has(this.id));
        env.idMap.set(this.id, this);
    }

    /**
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return 取得・生成した文字列の配列。
     */
    getProperties(){
        return [ "id", "order" ];
    }
}

/**
 * @brief 表示と再計算の対象となる作図要素を表す。
 */
export abstract class MathEntity extends Widget implements Readable {
    /**
     * @brief 関係登録を実行した回数。
     */
    setRelationsCount : number = 0;
    /**
     * @brief 表示対象であればtrue。
     */
    visible : boolean = true;
    /**
     * @brief 通常表示または強調表示の状態。
     */
    mode : ShapeMode = ShapeMode.none;
    /**
     * @brief 現在ポインターが近くにある状態。
     */
    isOver : boolean = false;
    /**
     * @brief この要素の説明を発話しない指定。
     */
    mute : boolean = false;
    /**
     * @brief 再生時にこの要素の後で待つ時間。単位は秒。
     */
    interval : number = 1;

    /**
     * @brief 表示と再計算の対象となる作図要素を初期化する。
     * @param env 状態と表示を所有する作図環境。
     * @param obj 変換・探索・復元する値。
     */
    constructor(env: Env, obj : any){
        super(env, obj);

        if(obj.visible != undefined && !obj.visible){
            this.visible = false;
        }

        if(obj.mute != undefined){
            this.mute = obj.mute;
        }

        if(obj.interval != undefined){
            this.interval = obj.interval;
        }

        if(env.view != undefined){

            env.view!.dirty = true;
        }
    }

    /**
     * @brief 属性画面へ公開するプロパティ名を列挙する。
     * @return 取得・生成した文字列の配列。
     */
    getProperties(){
        return super.getProperties().concat([
            "mute", "visible", "interval"
        ]);
    }

    /**
     * @brief この要素を説明する読み上げ文を生成する。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    abstract reading() : Reading;

    /**
     * @brief 指定文をこの要素に対応付けた読み上げ文にする。
     * @param text 表示・解析・読み上げに使う文字列。
     * @return 取得・生成した引数を含む読み上げ文。
     */
    textReading(text : string) : Reading {
        return new Reading(this, text, []);
    }

    /**
     * @brief 指定した文字位置または選択状態に対応する表示を強調する。
     * @param on 強調または機能を有効にする指定。
     */
    highlight(on : boolean) : void {
        if(on){
            this.setMode(ShapeMode.target);
        }
        else{
            this.setMode(ShapeMode.none);
        }
    }

    /**
     * @brief この要素と構成要素を指定配列へ追加する。
     * @param shapes 構成要素を追加する出力配列。
     */
    getAllShapes(shapes : MathEntity[]){
        shapes.push(this);
    }

    /**
     * @brief 再計算で先に評価する依存先の要素を列挙する。
     * @return 取得・生成した表示と再計算の対象となる作図要素の配列。
     */
    dependencies() : MathEntity[] {
        return [];
    }

    /**
     * @brief 依存先より後になる再計算順序を割り当てる。
     */
    setOrder(){
        if(this.env.entity.MathEntity__orderSet.has(this)){
            assert(!isNaN(this.order));
            return;
        }
        for(const dep of this.dependencies()){
            dep.setOrder();
        }

        assert(!this.env.entity.MathEntity__orderSet.has(this));
        this.order = this.env.entity.MathEntity__orderSet.size;
        this.env.entity.MathEntity__orderSet.add(this);
    }

    /**
     * @brief 表示上の強調状態を変更する。
     * @param mode 設定または実行するモード。
     */
    setMode(mode : ShapeMode){
        this.mode = mode;
        this.env.view!.dirty = true;
    }

    /**
     * @brief 既に処理した識別子の集合を使い、要素と関連表示を除去する。
     * @param deleted 消去した要素を記録する集合。
     */
    delete(deleted : Set<string>){
        if(deleted.has(this.id)){
            return;
        }
        deleted.add(this.id);

        for(const val of Object.values(this)){
            if(val instanceof MathEntity){
                val.delete(deleted);
            }
        }
    }

    /**
     * @brief 派生要素が再生時の動作を実装するための既定処理ための拡張点を提供する。既定では何もしない。
     * @param speech 説明の読み上げに使う音声。
     */
    async play(speech : AbstractSpeech){
    }

    /**
     * @brief この要素に対応する表示を見える状態にするための拡張点を提供する。既定では何もしない。
     */
    show(){
    }

    /**
     * @brief この要素に対応する表示を隠すための拡張点を提供する。既定では何もしない。
     */
    hide(){
    }

    /**
     * @brief この要素の幾何関係を所属Envへ登録する。
     */
    setRelations(){
        this.setRelationsCount++;
    }
}

console.log(`Loaded: json`);

/**
 * @brief 対象が所属Envと識別子を持つ要素かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isWidget(obj : any) : obj is Widget {
    return obj instanceof Widget;
}

/**
 * @brief 対象が表示と再計算の対象となる作図要素かどうか調べる。
 * @param obj 変換・探索・復元する値。
 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
 */
export function isMathEntity(obj : any) : obj is MathEntity {
    return obj instanceof MathEntity;
}

/**
 * @brief ドラッグ中の作図要素を所属Envへ設定する。
 * @param env 状態と表示を所有する作図環境。
 * @param captured_shape 再生ポインターが追う対象。
 */
export function setCapturedShape(env: Env, captured_shape : MathEntity | undefined){
    env.capturedShape = captured_shape;
}
