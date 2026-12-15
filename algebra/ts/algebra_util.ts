/**
 * 式の生成と、項の構造を比較するハッシュ計算を提供する。
 */

import { MyError } from "@i18n";

import { App, ConstNum, operator, Rational, RefVar, Term } from "@parser";


/**
 * 引数配列をコピーし、加算を表すAppを生成する。
 */
export function makeAdd(trms : Term[]) : App {
    return new App(operator("+"), trms.slice());
}

/**
 * 引数配列をコピーし、乗算を表すAppを生成する。
 */
export function makeMul(trms : Term[]) : App {
    return new App(operator("*"), trms.slice());
}

/**
 * 引数配列をコピーし、除算を表すAppを生成する。
 */
export function makeDiv(trms : Term[]) : App {
    return new App(operator("/"), trms.slice());
}

/**
 * 引数配列をコピーし、等式を表すAppを生成する。
 */
export function makeEq(trms : Term[]) : App {
    return new App(operator("=="), trms.slice());
}


/**
 * 項の位置と文字列表現に対応するハッシュ値を保持する。
 */
let hashMap : Map<string, bigint> ;

/**
 * 一回の項比較に使うハッシュ対応表を空にする。
 */
export function initHashTerm(){
    hashMap = new Map<string, bigint>();
}

/**
 * 位置と文字列をキーにハッシュ値を割り当て、同じキーの値を再利用する。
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
 * 係数をハッシュキー用の文字列へ変換する。係数1は空文字列。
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
 * 位置・係数・子の構造から項のハッシュを計算し、その項へ保存する。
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
            term.args.forEach(x => hash += setHashTerm(positions_cp, x));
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
