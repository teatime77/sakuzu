/**
 * @file algebra/ts/algebra.ts
 * @brief 等式の移項・加算・代入・除算を、数式表示と読み上げに合わせて実行する。
 */

import { makeAdd, makeEq, initHashTerm, setHashTerm, makeMul, makeDiv } from "./algebra_util.js";

import { App, Term, renderKatexSub, ConstNum, RefVar } from '@parser';

import { MyError, check, assert, range, sleep, Speech } from '@i18n';


/**
 * @brief 等式の項を反対辺へ移し、必要に応じて変形過程を表示・読み上げする。
 * @param root 探索または変形を開始する数式のルート。
 * @param term 処理対象の数式の項。
 * @param div 表示先となるHTML要素。
 * @param speech 読み上げる内容と発話状態。
 * @param add_to_end 末尾へ項を追加するかどうか。
 * @param show_progress 変形の途中経過を表示するかどうか。
 */
export async function transpose(root : App, term : Term, div : HTMLDivElement, speech : Speech, add_to_end : boolean = true, show_progress : boolean = true){
    assert(root.isEq() && root.args.length == 2);

    const origin_idx = range(2).find(
        /**
         * @brief 自身または子孫に指定した項のインスタンスが含まれるかを判定する。
         * @param i 処理対象の数値または添字。
         * @return 自身または子孫に指定した項のインスタンスが含まれるかを表す真偽値。
         */
        i => root.args[i].includesTerm(term))!;
    assert(origin_idx != undefined);

    const destination_idx = 1 - origin_idx;

    const [origin, destination] = [origin_idx, destination_idx].map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param i 処理対象の数値または添字。
         * @return 処理後の数式の項。
         */
        i => root.args[i]);

    if(show_progress){
        term.canceled = true;
        renderKatexSub(div, root.tex());
        await sleep(1000);
        term.canceled = true;
    }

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

/**
 * @brief 選択した等式の辺を複製し、左右の辺をそれぞれ加えた新しい等式を作る。
 * @param sides_arg 処理対象の等式の各辺。
 * @param divs 数式の表示先となるdiv要素の並び。
 * @param speech 読み上げる内容と発話状態。
 * @return 非同期処理の完了時に得られる、関数または演算子の適用を表す数式。
 */
export async function addEquations(sides_arg : Term[], divs : HTMLDivElement[], speech : Speech) {
    const sides : Term[] = [];
    for(const [idx, side] of sides_arg.entries()){
        if(side.parent == null || !side.parent.isEq()){
            throw new MyError();
        }

        const [equation, side_cp] = side.cloneRoot();
        sides.push(side_cp);
    }

    const new_sides = [ makeAdd([]), makeAdd([]) ];

    for(const [idx, side1] of sides.entries()){
        if(side1.parent == null || !side1.parent.isEq()){
            throw new MyError();
        }

        const idx1 = side1.parent.args.indexOf(side1);
        check(idx1 != -1);

        const idx2 = 1 - idx1;
        const side2 = side1.parent.args[idx2];

        new_sides[idx1].addArg(side1);
        new_sides[idx2].addArg(side2);

        const eq = sides_arg[idx].parent as App;
        assert(eq.isEq() && eq.parent == null);
        eq.args[idx1].colorName = "blue";
        eq.args[idx2].colorName = "red";
        renderKatexSub(divs[idx], eq.tex());
    }
    await sleep(1000);

    const eq = makeEq(new_sides);
    assert(eq.parent == null);
    eq.setParent(null);
    eq.verifyParent(null);

    return eq;
}

/**
 * @brief 対象の項を青にして式全体を描画し直す。
 * @param term 処理対象の数式の項。
 * @param ele 操作対象のHTML要素。
 */
function highlightTex(term : Term, ele : HTMLElement){
    term.colorName = "blue";
    renderKatexSub(ele, term.getRoot().tex());
}

/**
 * @brief 等式の選択側を反対辺の式へ置き換え、変形後の代入先の式を返す。
 * @param src_arg 変形元の項。
 * @param dst_arg 変形先の項。
 * @param src_div 変形元を表示するdiv要素。
 * @param dst_div 変形先を表示するdiv要素。
 * @param speech 読み上げる内容と発話状態。
 * @return 非同期処理の完了時に得られる、等式の選択側を反対辺の式へ置き換え、変形後の代入先の式。
 */
export async function substitute(src_arg : Term, dst_arg : Term, src_div : HTMLDivElement, dst_div : HTMLDivElement, speech : Speech) : Promise<App> {
    const [dstRoot, dst] = dst_arg.cloneRoot();
    const srcEq = src_arg.getRoot();
    assert(srcEq.args.length == 2);
    const sideIdx = src_arg.getRootEqSideIdx();
    const src = srcEq.args[sideIdx];

    const expr = srcEq.args[1 - sideIdx].clone();
    expr.value.setdiv(src.value);

    let ok = false;
    if(src instanceof RefVar){
        if(dst instanceof RefVar && src.name == dst.name){
            ok = true;
        }
    }
    else if(src instanceof App){
        if(dst instanceof App){

            const dst_app = dst as App;

            initHashTerm();
            setHashTerm([], src);
            setHashTerm([], dst_app);

            if(src.hash == dst_app.hash){
                // msg(`hash ${src.str2()}[${src.hash.toString(2)}] == ${dst_app.str2()}[${dst_app.hash.toString(2)}]`);
                assert(src.str2() == dst_app.str2());
                ok = true;
            }
            else{
                // msg(`hash ${src.str2()}[${src.hash.toString(2)}] != ${dst_app.str2()}[${dst_app.hash.toString(2)}]`)
            }
        }
        else if(dst.parent instanceof App){
            const dst_app = dst.parent;
            if(src.str2() == dst_app.str2()){
                ok = true;
            }
            else if(src.fncName == dst_app.fncName){
                initHashTerm();
                setHashTerm([], src);
                setHashTerm([], dst_app);

                const hashes = dst_app.args.map(
                    /**
                     * @brief 構造の比較に使う項のハッシュ値を取り出す。
                     * @param x 数式の項の処理対象。
                     * @return 計算したハッシュ値。
                     */
                    x => x.hash);
                const strids = dst_app.args.map(
                    /**
                     * @brief 式の構造を比較するための文字列表現を返す。
                     * @param x 数式の項の処理対象。
                     * @return 式の構造を比較するための文字列表現。
                     */
                    x => x.strid());
                const arg_idxs : number[] = [];
                for(const arg of src.args){
                    const hash  = arg.hash;
                    const strid = arg.strid();
                    const idx = strids.indexOf(strid);
                    if(idx == -1){
                        throw new MyError();
                    }

                    const idx2 = hashes.indexOf(hash);
                    assert(idx2 == idx);
                    // msg(`hash idx ok:[${strid}] ${hash.toString(2)}`);

                    arg_idxs.push(idx);
                    strids[idx] = "";
                    hashes[idx] = -1n;
                }

                await highlightTex(src_arg, src_div);

                const dst_arg_app = dst_arg.parent as App;
                arg_idxs.forEach(
                    /**
                     * @brief 列挙した各要素に処理を適用する。
                     * @param idx 対象要素の添字。
                     * @return 生成または取得した文字列。
                     */
                    idx => dst_arg_app.args[idx].colorName = "blue");
                renderKatexSub(dst_div, dst_arg.getRoot().tex());
                await sleep(1000);

                for(const idx of arg_idxs){
                    dst_app.args[idx].remArg();
                }

                dst_app.addArg(expr);

                return dstRoot;
            }
        }
    }

    if(ok){
        await highlightTex(src_arg, src_div);
        await highlightTex(dst_arg, dst_div);
        await sleep(1000);

        expr.value.setmul(dst.value);
        dst.replaceTerm(expr);

        return dstRoot;
    }

    throw new MyError();
}

/**
 * @brief 既存の積へ因子を加えるか、対象を新しい積に置き換えて返す。
 * @param multiplicand 掛けられる項。
 * @param multiplier 掛ける項。
 * @return 関数または演算子の適用を表す数式。
 */
export function mulTerm(multiplicand : Term, multiplier : Term) : App {
    let mul : App;

    if(multiplicand.isMul()){
        mul = multiplicand as App;
        mul.addArg(multiplier);
    }
    else{
        mul = makeMul([]);
        multiplicand.replaceTerm(mul);
        mul.addArgs([multiplicand, multiplier]);
    }

    return mul;
}

/**
 * @brief 等式を複製して両辺を指定項で割り、変形後の等式を返す。
 * @param eq_arg 変形対象の等式。
 * @param term 処理対象の数式の項。
 * @param div 表示先となるHTML要素。
 * @param speech 読み上げる内容と発話状態。
 * @return 非同期処理の完了時に得られる、等式を複製して両辺を指定項で割り、変形後の等式。
 */
export async function divideEquation(eq_arg : App, term : Term, div : HTMLDivElement, speech : Speech) : Promise<App> {
    const eq = eq_arg.clone();
    assert(eq.isRootEq());

    const eq_args = eq.args.slice();
    for(const [idx, arg] of eq_args.entries()){
        const term_cp = term.clone();
        if(arg.isDiv()){
            const divisor = arg.divisor();
            mulTerm(divisor, term_cp);
        }
        else{
            const div = makeDiv([]);
            arg.replaceTerm(div);
            div.addArgs([arg, term_cp]);
        }


        eq.args[idx].colorName = "blue";
        renderKatexSub(div, eq.tex());
        await sleep(1000);
    }

    eq.allTerms().forEach(
        /**
         * @brief 列挙した各要素に処理を適用する。
         * @param x 数式の項の処理対象。
         */
        x => x.colorName = undefined);

    return eq;
}
