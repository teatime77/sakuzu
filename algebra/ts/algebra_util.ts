/**
 * @file algebra/ts/algebra_util.ts
 * @brief 演算ノードの生成と、簡約時に項の構造を照合するための識別値を管理する。
 */

import { MyError } from "@i18n";

import { App, ConstNum, operator, Rational, RefVar, Term } from "@parser";


/**
 * @brief 指定した項の配列を複製し、加算ノードを生成する。
 * @param trms 演算に渡す項の配列。
 * @return 取得・生成した演算・関数適用の数式ノード。
 */
export function makeAdd(trms : Term[]) : App {
    return new App(operator("+"), trms.slice());
}

/**
 * @brief 指定した項の配列を複製し、乗算ノードを生成する。
 * @param trms 演算に渡す項の配列。
 * @return 取得・生成した演算・関数適用の数式ノード。
 */
export function makeMul(trms : Term[]) : App {
    return new App(operator("*"), trms.slice());
}

/**
 * @brief 指定した項の配列を複製し、除算ノードを生成する。
 * @param trms 演算に渡す項の配列。
 * @return 取得・生成した演算・関数適用の数式ノード。
 */
export function makeDiv(trms : Term[]) : App {
    return new App(operator("/"), trms.slice());
}

/**
 * @brief 指定した項の配列を複製し、等式ノードを生成する。
 * @param trms 演算に渡す項の配列。
 * @return 取得・生成した演算・関数適用の数式ノード。
 */
export function makeEq(trms : Term[]) : App {
    return new App(operator("=="), trms.slice());
}


/**
 * @brief 文字列と位置から得た構造照合用の識別値のキャッシュ。
 */
let hashMap : Map<string, bigint> ;

/**
 * @brief 項の構造照合に使う識別値の辞書を初期化する。
 */
export function initHashTerm(){
    hashMap = new Map<string, bigint>();
}

/**
 * @brief 木の位置と文字列に対応する構造照合用の識別値を得る。
 * @param positions 項の木内位置を表す添字列。
 * @param text 表示・解析・読み上げに使う文字列。
 * @return 取得・生成した構造照合用の整数。
 */
function hashText(positions : number[], text : string) : bigint {
    const key = `${positions.join(".")}:${text}`
    let value = hashMap.get(key);
    if(value == undefined){
        if(hashMap.size < 64){

            value = 2n ** BigInt(hashMap.size);
        }
        else{

            value = BigInt(Math.random() * (2 ** 50));
        }
        // msg(`hash ${value.toString(2)} ${key}`);
        hashMap.set(key, value);
    }

    return value;
}

/**
 * @brief 有理数係数を照合用の文字列へ変換する。
 * @param r 演算する有理数係数。
 * @return 取得・生成した文字列。
 */
function hashRational(r : Rational) : string {
    if(r.denominator == 1){
        if(r.numerator == 1){
            return "";
        }
        else{
            return `${r.numerator}:`;
        }
    }
    else{
        return `${r.numerator}/${r.denominator}:`;
    }
}


/**
 * @brief 数式木をたどって構造照合用の識別値を設定する。
 * @param positions 項の木内位置を表す添字列。
 * @param term 対象となる数式の項。
 * @return 取得・生成した構造照合用の整数。
 */
export function setHashTerm(positions : number[], term : Term) : bigint {
    let hash : bigint;

    let value_str : string;
    if(positions.length == 0){
        value_str = "";
    }
    else{
        value_str = hashRational(term.value);
    }
    
    if(term instanceof ConstNum){

        hash = hashText(positions, value_str);
    }
    else if(term instanceof RefVar){
        hash = hashText(positions, value_str + term.name);
    }
    else if(term instanceof App){
        hash = hashText(positions, value_str + term.fncName);

        const positions_cp = positions.slice();
        if(term.isAdd() || term.isMul()){
            positions_cp.push(0);
            term.args.forEach(
                /**
                 * @brief 各要素へ表示・状態の更新を適用する。
                 * @param x X成分または演算の入力値。
                 * @return 取得・生成した構造照合用の整数。
                 */
                x => hash += setHashTerm(positions_cp, x));
        }
        else{
            for(const [idx, arg] of term.args.entries()){
                positions_cp.push(idx);

                hash += setHashTerm(positions_cp, arg);

                positions_cp.pop();
            }
        }
        
    }
    else{
        throw new MyError();
    }

    term.hash = hash;
    return term.hash;
}
