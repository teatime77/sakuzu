/**
 * @file algebra/ts/algebra_util.ts
 * @brief 式の生成と、項の構造を比較するハッシュ計算を提供する。
 */

import { MyError } from "@i18n";

import { App, ConstNum, operator, Rational, RefVar, Term } from "@parser";


/**
 * @brief 引数配列をコピーし、加算を表すAppを生成する。
 * @param trms 処理対象の数式の項の並び。
 * @return 引数配列のコピーを持つ加算式。
 */
export function makeAdd(trms : Term[]) : App {
    return new App(operator("+"), trms.slice());
}

/**
 * @brief 引数配列をコピーし、乗算を表すAppを生成する。
 * @param trms 処理対象の数式の項の並び。
 * @return 引数配列のコピーを持つ乗算式。
 */
export function makeMul(trms : Term[]) : App {
    return new App(operator("*"), trms.slice());
}

/**
 * @brief 引数配列をコピーし、除算を表すAppを生成する。
 * @param trms 処理対象の数式の項の並び。
 * @return 引数配列のコピーを持つ除算式。
 */
export function makeDiv(trms : Term[]) : App {
    return new App(operator("/"), trms.slice());
}

/**
 * @brief 引数配列をコピーし、等式を表すAppを生成する。
 * @param trms 処理対象の数式の項の並び。
 * @return 引数配列のコピーを持つ等式。
 */
export function makeEq(trms : Term[]) : App {
    return new App(operator("=="), trms.slice());
}


/**
 * @brief 項の位置と文字列表現に対応するハッシュ値を保持する。
 */
let hashMap : Map<string, bigint> ;

/**
 * @brief 一回の項比較に使うハッシュ対応表を空にする。
 */
export function initHashTerm(){
    hashMap = new Map<string, bigint>();
}

/**
 * @brief 位置と文字列をキーにハッシュ値を割り当て、同じキーの値を再利用する。
 * @param positions ルートから対象項までの引数位置の列。
 * @param text 処理対象の文字列。
 * @return 同じ位置・文字列の組に割り当てたハッシュ値。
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
 * @brief 係数をハッシュキー用の文字列へ変換する。係数1は空文字列。
 * @param r 演算対象の有理数。
 * @return ハッシュキーに使う係数文字列。係数1は空文字列。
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
 * @brief 位置・係数・子の構造から項のハッシュを計算し、その項へ保存する。
 * @param positions ルートから対象項までの引数位置の列。
 * @param term 処理対象の数式の項。
 * @return 対象項へ保存した構造比較用のハッシュ値。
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
                 * @brief 列挙した各要素に処理を適用する。
                 * @param x 数式の項の処理対象。
                 * @return 計算したハッシュ値。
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
