/**
 * @file algebra/ts/simplifier.ts
 * @brief 既存の数式木を段階的に簡約し、途中の表示を更新する。
 */

import { Speech, sleep, assert, remove } from "@i18n";

import { Term, App, ConstNum, renderKatexSub } from "@parser";


/**
 * @brief 再生速度に合わせて簡約の途中表示を待つ。
 */
async function sleepAlgebra(){
    await sleep(200);
}

/*
    x * c1 * c2 * y = (c1*c2) ・ x * y
*/
/**
 * @brief 数値定数の係数をまとめる。
 * @param speech 説明の読み上げに使う音声。
 * @param ele 操作するDOM要素。
 * @param root 操作する数式木の根。
 * @return 取得・生成した数式の項。非同期の完了時に返す。
 */
async function simplifyConstNumMultiplier(speech : Speech, ele : HTMLElement, root : Term){
    // 引数に定数を含む乗算のリスト
    const const_muls = root.allTerms().filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.isMul() && (x as App).args.some(
        /**
         * @brief 条件を満たす要素があるか調べるための判定を行う。
         * @param y Y成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        y => y instanceof ConstNum)) as App[];

    while(const_muls.length != 0){
        // 引数に定数を含む乗算に対し
        const mul = const_muls.pop()!;

        // 引数内の定数のリスト
        const nums = mul.args.filter(
            /**
             * @brief 条件を満たす要素を残す。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x instanceof ConstNum);

        for(const num of nums){
            // 乗算の係数に、引数内の定数の積をかける。
            mul.value.setmul(num.value);
            num.canceled = true;
            renderKatexSub(ele, root.tex());
            await sleepAlgebra();

            // 引数内の定数を取り除く。
            num.remArg();
            renderKatexSub(ele, root.tex());
            await sleepAlgebra();
        }
    }

    return root;
}

/**
 * @brief 入れ子の加算の項と係数を親の加算へ移す。
 * @param add_child 子の表示も追加する場合はtrue。
 * @details 加算の中の加算を、親の加算にまとめる。 a + (b + c) = a + b + c
 */
async function simplifyNestedAdd(add_child : App){
    const add : App = add_child.parent as App;
    assert(add != null && add.isAdd());

    // 引数の中の加算の位置
    const idx = add.args.indexOf(add_child);
    assert(idx != -1);

    // 引数の中の加算を削除する。
    add_child.remArg();

    // 引数の中の加算の引数に係数をかける。
    add_child.args.forEach(
        /**
         * @brief 各要素へ表示・状態の更新を適用する。
         * @param x X成分または演算の入力値。
         */
        x => x.value.setmul(add_child.value));

    // 引数の中の加算の引数を元の加算の引数に入れる。
    add.insArgs(add_child.args, idx);
}


/**
 * @brief 数式内の入れ子の加算を順に平坦化する。
 * @param speech 説明の読み上げに使う音声。
 * @param ele 操作するDOM要素。
 * @param root 操作する数式木の根。
 * @return 取得・生成した数式の項。非同期の完了時に返す。
 * @details 加算の中の加算を、親の加算にまとめる。
 */
export async function simplifyNestedAddAll(speech : Speech, ele : HTMLElement, root : Term){
    // すべての加算のリスト
    const add_terms = root.allTerms().filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.isAdd()) as App[];

    while(add_terms.length != 0){
        // 未処理の加算がある場合

        const add = add_terms.pop()!;
        // msg(`root:${root.str()} add:[${add.str()}]`);

        while(true){
            // 加算の引数の中の加算を探す。
            const add_child = add.args.find(
                /**
                 * @brief 検索対象の要素が条件を満たすか調べる。
                 * @param x X成分または演算の入力値。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x.isAdd()) as App;
            if(add_child == undefined){
                // ない場合

                break;
            }
            root.verifyParent(root.parent);

            // 加算の中の加算を、親の加算にまとめる。
            // msg(`root1:${root.str()} add-child:[${add_child.str()}]`);
            simplifyNestedAdd(add_child);

            // msg(`root2:${root.str()}`);

            remove(add_terms, add_child, false);

            renderKatexSub(ele, root.tex());
            await sleepAlgebra();
        }
    }

    return root;
}


/**
 * @brief 加算に共通する定数因子を係数へまとめる。
 * @param speech 説明の読み上げに使う音声。
 * @param ele 操作するDOM要素。
 * @param root 操作する数式木の根。
 * @return 取得・生成した数式の項。非同期の完了時に返す。
 * @details 加算の中の引数の係数が同じならまとめる。 c x + c y = c (x + y)
 */
export async function simplifyCommonConstFactorInAdd(speech : Speech, ele : HTMLElement, root : Term){
    // すべての加算のリスト
    const add_terms = root.allTerms().filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.isAdd()) as App[];

    for(const add of add_terms){
        // 最初の項の係数
        const value = add.args[0].value;

        if(add.args.slice(1).every(
            /**
             * @brief すべての要素に要求する条件を判定する。
             * @param x X成分または演算の入力値。
             * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
             */
            x => x.value.eq(value))){
            // 次項以降も同じ係数の場合

            add.value.setmul(value);
            add.args.forEach(
                /**
                 * @brief 各要素へ表示・状態の更新を適用する。
                 * @param x X成分または演算の入力値。
                 */
                x => x.value.set(1));

            renderKatexSub(ele, root.tex());
            await sleepAlgebra();
        }
    }

    return root;
}

/**
 * @brief 構造が一致する同類項の係数をまとめる。
 * @param speech 説明の読み上げに使う音声。
 * @param ele 操作するDOM要素。
 * @param root 操作する数式木の根。
 * @return 取得・生成した数式の項。非同期の完了時に返す。
 * @details 加算の中の同類項の係数をまとめる。 c1 x + c2 x = (c1 + c2) x
 */
export async function combineLikeTerms(speech : Speech, ele : HTMLElement, root : Term) {
    // すべての加算のリスト
    const add_terms = root.allTerms().filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.isAdd()) as App[];

    while(add_terms.length != 0){
        // 未処理の加算がある場合

        const add = add_terms.pop()!;
        let idx = 0;
        const map = new Map<string, Term>();
        while(idx < add.args.length){
            const term = add.args[idx];
            assert(!term.isAdd());

            const str2 = term.str2();
            const like_term = map.get(str2);
            if(like_term == undefined){
                map.set(str2, term);
                idx++;
            }
            else{
                like_term.value.addRational(term.value);
                term.remArg();

                renderKatexSub(ele, root.tex());
                await sleepAlgebra();
            }
        }

        if(add.args.length == 1){
            add.oneArg();
        }
    }

    return root;
}

/**
 * @brief 分数の係数と共通因子を整理する。
 * @param speech 説明の読み上げに使う音声。
 * @param ele 操作するDOM要素。
 * @param root 操作する数式木の根。
 * @return 取得・生成した数式の項。非同期の完了時に返す。
 * @details 約分する。
 */
async function reduceFraction(speech : Speech, ele : HTMLElement, root : Term){
    // すべての除算のリスト
    const div_terms = root.allTerms().filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.isDiv()) as App[];

    while(div_terms.length != 0){
        // 未処理の除算がある場合

        const div = div_terms.pop()!;
        const dividend = div.dividend();
        const divisor  = div.divisor();
        if(divisor instanceof ConstNum){

            if(dividend.isAdd()){

                const add = dividend as App;
                if(add.args.every(
                    /**
                     * @brief すべての要素に要求する条件を判定する。
                     * @param x X成分または演算の入力値。
                     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                     */
                    x => divisor.value.isDivisor(x.value))){
                    add.args.forEach(
                        /**
                         * @brief 各要素へ表示・状態の更新を適用する。
                         * @param x X成分または演算の入力値。
                         */
                        x => x.value.setdiv(divisor.value));
                    div.replaceTerm(add);

                    renderKatexSub(ele, root.tex());
                    await sleepAlgebra();    
                }
            }
            else{

                if(divisor.value.isDivisor(dividend.value)){
                    dividend.value.setdiv(divisor.value);
                    div.replaceTerm(dividend);

                    renderKatexSub(ele, root.tex());
                    await sleepAlgebra();
                }
            }
        }
    }

    return root;

}

/**
 * @brief 式の構造が変わらなくなるまで既存の簡約規則を適用する。
 * @param speech 説明の読み上げに使う音声。
 * @param ele 操作するDOM要素。
 * @param root 操作する数式木の根。
 * @return 取得・生成した数式の項。非同期の完了時に返す。
 */
export async function simplify(speech : Speech, ele : HTMLElement, root : Term){
    root.verifyParent2();
    while(true){
        let root2 : Term;
        const strid = root.strid();
        root2 = await simplifyConstNumMultiplier(speech, ele, root);
        root2 = await simplifyNestedAddAll(speech, ele, root);
        root2 = await simplifyCommonConstFactorInAdd(speech, ele, root);
        root2 = await combineLikeTerms(speech, ele, root);
        root2 = await reduceFraction(speech, ele, root);

        if(strid == root.strid()){
            break;
        }
    }
    root.verifyParent2();

    return root;
}
