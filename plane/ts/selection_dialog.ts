/**
 * @file plane/ts/selection_dialog.ts
 * @brief 理由を選ぶダイアログを生成し、選択値の記録と再生入力を扱う。
 */
import type { Env } from "./env";
import { assert, MyError, TT } from "@i18n";
import type { UI } from "@layout";
import { $dialog, $grid, $img, $label } from "@layout";
import { enumToImgName } from "./deduction/reasons";
import { AngleEqualityReason, AreaEqualityReason, LengthEqualityReason, PseudoEquationKind } from "./enums";
import { EnumSelection, isEnumSelection } from "./operation";
import { movePointerAndHighlight } from "./playback_context";
import type { menuDialogType } from "./statement";

/**
 * @brief 残る理由ごとの選択ダイアログを所属Envへ生成する。
 * @param env 状態と表示を所有する作図環境。
 */
export async function makeSelectionDlg(env: Env){
    const data : [string, string, (typeof LengthEqualityReason | typeof AngleEqualityReason | typeof AreaEqualityReason | typeof PseudoEquationKind)][] = [
        [ TT("Reason for length equality"), "length-equality-reason", LengthEqualityReason ],
        [ TT("Reason for angle equality" ), "angle-equality-reason" , AngleEqualityReason ],
        [ TT("Reason for area equality"  ), "area-equality-reason"  , AreaEqualityReason ],
        [ TT("Equation derived from shapes" ), "pseudo-equation-kind", PseudoEquationKind ],
    ];

    const titles = data.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した文字列。
         */
        x => x[0]);
    const span_id_prefixes = data.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した文字列。
         */
        x => x[1]);
    const dics = data.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 生成するダイアログに対応する理由の列挙型。
         */
        x => x[2]);

    env.menuDialogs.clear();
    for(const [idx, dic] of dics.entries()){
        const children : UI[] = [];

        const title = $label({
            text : titles[idx],
            borderWidth : 5,
            borderStyle : "ridge",
            padding : 5,
        });
        children.push(title);

        for(const [key, value] of Object.entries(dic)){
            if (isNaN(Number(key))){
                if(key == "none"){
                    continue;
                }

                let img_name = enumToImgName.get(value);
                assert(img_name != undefined && img_name != "");

                // console.log(`of key:[${key}]${typeof key} value:[${value}]${typeof value} dic[value]:[${dic[value]}]`);
                const img = $img({
                    id     : env.domId(`${span_id_prefixes[idx]}-${key}`),
                    className : enumSelectionClassName,
                    imgUrl : `../plane/images/${img_name}.png`,
                    width  : "64px",
                    height : "64px",
                    borderWidth : 5,
                    borderStyle : "ridge",
                    horizontalAlign : "center",
                });
                img.html().dataset.operation_value = `${value}`;
                // img.html().style.position = "";

                children.push(img);
            }
        }

        const grid = $grid({
            children : children
        });

        const dlg = $dialog({
            host: env.modalHost,
            content : grid
        });

        env.menuDialogs.set(dic, dlg);
    }
}

/**
 * @brief 理由選択ボタンに付けるCSSクラス。
 */
export const enumSelectionClassName = "enum_selection_item";

/**
 * @brief 理由選択を表示し、操作入力または再生記録から選択値を得る。
 * @param env 状態と表示を所有する作図環境。
 * @param dlgType 表示する選択ダイアログの理由列挙型。
 * @return 取得・生成した数値。非同期の完了時に返す。
 */
export async function showMenu(env: Env, dlgType : menuDialogType) : Promise<number> {
    env.activate();
    const dlg = env.menuDialogs.get(dlgType)!;
    assert(dlg != undefined);
    dlg.showModal();

    let value : number

    if(env.playback.View__isPlayBack){
        const operation = env.playback.playBackOperations!.next();
        // msg(`show Menu:${operation.dump()}`);
        env.view!.addOperation(operation);
        if( isEnumSelection(operation)){

            const items = Array.from(dlg.html().getElementsByClassName(enumSelectionClassName)) as HTMLElement[];

            const enum_value = `${operation.value}`;
            const item  = items.find(
                /**
                 * @brief 検索対象の要素が条件を満たすか調べる。
                 * @param x X成分または演算の入力値。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x.dataset.operation_value == enum_value)!;
            assert(item != undefined);
            await movePointerAndHighlight(env, item);

            value = operation.value;
        }
        else{
            throw new MyError();
        }
    }
    else{

        value = await waitForClick(dlg.html(), env.lifetime.signal);
        if (!env.disposed) env.view!.addOperation(new EnumSelection(env, value));
    }

    dlg.close();

    return value
}

/**
 * @brief 選択項目のクリックまたは環境終了の通知まで待つ。
 * @param element 操作対象のDOM要素。
 * @param signal 操作の取消を通知する中止信号。
 * @return 取得・生成した数値。非同期の完了時に返す。
 */
export async function waitForClick(element: HTMLElement, signal?: AbortSignal): Promise<number> {
    return new Promise<number>(
        /**
         * @brief 非同期処理の完了通知を接続する。
         * @param resolve 待機を完了させる処理。
         */
        (resolve :
        /**
         * @brief 呼出側から渡す処理の入出力を定める。
         * @param id 対象の識別子。
         */
        (id:number)=>void) => {
        /**
         * @brief 現在の入力から結果を生成して完了させる。
         * @param value 設定または比較する値。
         */
        const finish = (value: number) => {
            element.removeEventListener("click", clickHandler);
            signal?.removeEventListener("abort", abortHandler);
            resolve(value);
        };
        /**
         * @brief 現在の入力から結果を生成して完了させる。
         */
        const abortHandler = () => finish(NaN);
        /**
         * @brief 選択対象のクリックから理由の列挙値を読み、待機を完了する。
         * @param ev ブラウザーから届いたイベント。
         */
        const clickHandler = (ev : MouseEvent) => {

            const target = ev.target as HTMLElement;
            let result_value = NaN;
            if(target.className == enumSelectionClassName){

                result_value = parseInt(target.dataset.operation_value!);
            }
            finish(result_value);
        }
        if (signal?.aborted) { finish(NaN); return; }
        signal?.addEventListener("abort", abortHandler, {once: true});
        element.addEventListener('click', clickHandler);
    });
}
