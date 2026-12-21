/**
 * @file algebra/ts/algebra.ts
 * @brief 数式の直接操作で使う移項を行う。式の生成と簡約は別ファイルが担当する。
 */

import { makeAdd } from "./algebra_util.js";

import { App, Term, ConstNum } from '@parser';

import { MyError, assert, range } from '@i18n';


/**
 * @brief 選択項の符号を反転し、等式の反対側へ移す。
 * @param root 操作する数式木の根。
 * @param term 対象となる数式の項。
 * @param add_to_end 移項先の末尾へ追加する場合はtrue。
 */
export async function transpose(root : App, term : Term, add_to_end : boolean = true){
    assert(root.isEq() && root.args.length == 2);

    const origin_idx = range(2).find(
        /**
         * @brief 検索対象の要素が条件を満たすか調べる。
         * @param i 対象の添字。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        i => root.args[i].includesTerm(term))!;
    assert(origin_idx != undefined);

    const destination_idx = 1 - origin_idx;
    
    const [origin, destination] = [origin_idx, destination_idx].map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param i 対象の添字。
         * @return 取得・生成した数式の項。
         */
        i => root.args[i]);

    if(origin == term){
        root.setArg(ConstNum.zero(), origin_idx);
    }
    else if(origin.isAdd()){
        assert(term.parent == origin);
        term.remArg();
    }
    else{
        throw new MyError();
    }

    term.changeSign();
    
    if(destination.isAdd()){
        const add = destination as App;
        if(add_to_end){
            add.addArg(term);
        }
        else{
            add.insArg(term, 0);
        }
    }
    else {

        const args = (add_to_end ? [destination, term] : [term, destination])
        const add = makeAdd(args);
        root.setArg(add, destination_idx);
    }
}
