/**
 * @file plane/ts/selection_dialog.ts
 * @brief 図形の種類や理由を選ぶメニューと、再生中の記録済み選択の受渡し。
 */
import type { Env } from "./env";
/**
 * @brief 推論理由の選択画面と、選択操作の記録・再生。
 */
import { assert, MyError, TT } from "@i18n";
import type { UI } from "@layout";
import { $dialog, $grid, $img, $label, waitForUIInput } from "@layout";
import { enumToImgName } from "./deduction/reasons";
import { AngleEqualityReason, ExprTransformReason, IsoscelesTriangleReason, LengthEqualityReason, ParallelogramReason, ParallelReason, PropositionReason, RhombusReason, ShapeEquationReason, ShapeType } from "./enums";
import { EnumSelection, isEnumSelection } from "./operation";
import { movePointerAndHighlight } from "./playback_context";
import type { menuDialogType } from "./statement";

/**
 * @brief 図形の種類・理由の項目を、画像付きボタンのモーダル画面へまとめる。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 */
export async function makeSelectionDlg(env: Env){
    const data : [string, string, (typeof LengthEqualityReason | typeof AngleEqualityReason | typeof ShapeType |
        typeof ParallelogramReason | typeof RhombusReason | typeof IsoscelesTriangleReason | typeof ParallelReason | typeof ShapeEquationReason | typeof ExprTransformReason | typeof PropositionReason)][] = [
        [ TT("Reason for length equality"), "length-equality-reason", LengthEqualityReason ],
        [ TT("Reason for angle equality" ), "angle-equality-reason" , AngleEqualityReason ],
        [ TT("Shape type"                ), "shape-type"            , ShapeType ],
        [ TT("Reason for parallelogram"  ), "parallelogram-reason"  , ParallelogramReason ],
        [ TT("Reason for rhombus"        ), "rhombus-reason"        , RhombusReason ],
        [ TT("Reason for isosceles triangle"), "isosceles-triangle-reason", IsoscelesTriangleReason ],
        [ TT("Reason for parallel"       ), "parallel-reason"       , ParallelReason ],
        [ TT("Equation derived from shapes" ), "shape-equation-reason"       , ShapeEquationReason ],
        [ TT("Types of formula transformation"), "expr-transform-reason", ExprTransformReason ],
        [ TT("Types of proposition"), "proposition-reason", PropositionReason ],
    ];

    const titles = data.map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param x 1番目の比較・演算対象。
         * @return 生成または取得した文字列。
         */
        x => x[0]);
    const span_id_prefixes = data.map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param x 1番目の比較・演算対象。
         * @return 生成または取得した文字列。
         */
        x => x[1]);
    const dics = data.map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param x 1番目の比較・演算対象。
         * @return 各要素を対応する値へ変換した結果。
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
                if(["none", "not_used"].includes(key)){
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
 * @brief 理由選択項目の表示・検索に使うCSSクラス名。
 */
export const enumSelectionClassName = "enum_selection_item";

/**
 * @brief 選択画面を表示し、通常はクリック、再生中は記録された列挙値から選択結果を返す。
 * @param env 処理対象の図形・関係・画面状態を持つ作図環境。
 * @param dlgType 表示する理由選択ダイアログの種類。
 * @return 非同期処理の完了時に得られる、選択された項目の列挙値。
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
                 * @brief 検索条件に一致する要素を判定する。
                 * @param x 1番目の比較・演算対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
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
 * @brief 項目のクリックまたは終了シグナルを待ち、完了時にイベントを解除する。
 * @param element 操作対象のHTML要素。
 * @param signal 操作の中止や環境の破棄を通知するシグナル。
 * @return 非同期処理の完了時に得られる、計算または取得した数値。
 */
export async function waitForClick(element: HTMLElement, signal?: AbortSignal): Promise<number> {
    return waitForUIInput(new Promise<number>(
        /**
         * @brief 非同期処理を開始し、完了または失敗をPromiseへ通知する。
         * @param resolve コールバックに渡された対象の要素。
         */
        (resolve :
        /**
         * @brief 呼出元から値を受け取る関数の型を定義する。
         * @param id 対象を識別するID。
         */
        (id:number)=>void) => {
        /**
         * @brief クリックと取消のイベントを解除し、選択値を待機元へ返す。
         * @param value 判定・変換・設定の対象となる値。
         */
        const finish = (value: number) => {
            element.removeEventListener("click", clickHandler);
            element.removeEventListener("close", abortHandler);
            signal?.removeEventListener("abort", abortHandler);
            resolve(value);
        };
        /**
         * @brief 終了シグナルを未選択のNaNとして待機元へ返す。
         */
        const abortHandler = () => finish(NaN);
        /**
         * @brief クリックした項目の列挙値を読み、項目以外ならNaNで待機を終了する。
         * @param ev この処理を起動したイベント。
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
        element.addEventListener("close", abortHandler, {once: true});
        element.addEventListener('click', clickHandler);
    }));
}
