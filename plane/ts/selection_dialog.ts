/** 推論理由の選択画面と、選択操作の記録・再生。 */
import { assert, MyError, TT } from "@i18n";
import type { Dialog, UI } from "@layout";
import { $dialog, $grid, $img, $label } from "@layout";
import { enumToImgName } from "./deduction/reasons";
import { AngleEqualityReason, ExprTransformReason, IsoscelesTriangleReason, LengthEqualityReason, ParallelogramReason, ParallelReason, PropositionReason, RhombusReason, ShapeEquationReason, ShapeType } from "./enums";
import { EnumSelection, isEnumSelection } from "./operation";
import { movePointerAndHighlight } from "./playback_pointer";
import { PlaybackState } from "./playback_state";
import type { menuDialogType } from "./statement";
import { ViewState } from "./view_state";


export async function makeSelectionDlg(){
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

    menuDialogs.clear();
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
                    id     : `${span_id_prefixes[idx]}-${key}`,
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
            content : grid
        });

        menuDialogs.set(dic, dlg);
    }
}

export const enumSelectionClassName = "enum_selection_item";

export const menuDialogs = new Map<menuDialogType, Dialog>();

export async function showMenu(dlgType : menuDialogType) : Promise<number> {
    const dlg = menuDialogs.get(dlgType)!;
    assert(dlg != undefined);
    dlg.showModal();

    let value : number

    if(PlaybackState.View__isPlayBack){
        const operation = PlaybackState.playBackOperations!.next();
        // msg(`show Menu:${operation.dump()}`);
        ViewState.View__current!.addOperation(operation);
        if( isEnumSelection(operation)){

            const items = Array.from(dlg.html().getElementsByClassName(enumSelectionClassName)) as HTMLElement[];

            const enum_value = `${operation.value}`;
            const item  = items.find(x => x.dataset.operation_value == enum_value)!;
            assert(item != undefined);
            await movePointerAndHighlight(item);

            value = operation.value;
        }
        else{
            throw new MyError();
        }
    }
    else{

        value = await waitForClick(dlg.html());

        ViewState.View__current!.addOperation(new EnumSelection(value));
    }

    dlg.close();

    return value
}

export async function waitForClick(element: HTMLElement): Promise<number> {
    return new Promise<number>((resolve : (id:number)=>void) => {

        const clickHandler = (ev : MouseEvent) => {
            element.removeEventListener('click', clickHandler);

            const target = ev.target as HTMLElement;
            let result_value = NaN;
            if(target.className == enumSelectionClassName){

                result_value = parseInt(target.dataset.operation_value!);
            }
            resolve(result_value);
        }

        element.addEventListener('click', clickHandler);
    });
}
