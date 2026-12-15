/**
 * 図形の種類や理由を選ぶメニューと、再生中の記録済み選択の受渡し。
 */
import type { Env } from "./env";
/** 推論理由の選択画面と、選択操作の記録・再生。 */
import { assert, MyError, TT } from "@i18n";
import type { UI } from "@layout";
import { $dialog, $grid, $img, $label } from "@layout";
import { enumToImgName } from "./deduction/reasons";
import { AngleEqualityReason, ExprTransformReason, IsoscelesTriangleReason, LengthEqualityReason, ParallelogramReason, ParallelReason, PropositionReason, RhombusReason, ShapeEquationReason, ShapeType } from "./enums";
import { EnumSelection, isEnumSelection } from "./operation";
import { movePointerAndHighlight } from "./playback_context";
import type { menuDialogType } from "./statement";

/**
 * 図形の種類・理由の項目を、画像付きボタンのモーダル画面へまとめる。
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

    const titles = data.map(x => x[0]);
    const span_id_prefixes = data.map(x => x[1]);
    const dics = data.map(x => x[2]);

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
 * 理由選択項目の表示・検索に使うCSSクラス名。
 */
export const enumSelectionClassName = "enum_selection_item";

/**
 * 選択画面を表示し、通常はクリック、再生中は記録された列挙値から選択結果を返す。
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
            const item  = items.find(x => x.dataset.operation_value == enum_value)!;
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
 * 項目のクリックまたは終了シグナルを待ち、完了時にイベントを解除する。
 */
export async function waitForClick(element: HTMLElement, signal?: AbortSignal): Promise<number> {
    return new Promise<number>((resolve : (id:number)=>void) => {
        /**
         * クリックと取消のイベントを解除し、選択値を待機元へ返す。
         */
        const finish = (value: number) => {
            element.removeEventListener("click", clickHandler);
            signal?.removeEventListener("abort", abortHandler);
            resolve(value);
        };
        /**
         * 終了シグナルを未選択のNaNとして待機元へ返す。
         */
        const abortHandler = () => finish(NaN);
        /**
         * クリックした項目の列挙値を読み、項目以外ならNaNで待機を終了する。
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
