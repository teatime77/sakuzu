/**
 * @file plane/ts/core/matrix.ts
 * @brief 二次元幾何の連立計算に使う行列と逆行列の演算を提供する。
 */
import { range, Vec2 } from "@i18n";

/**
 * @brief 行列の共通演算を表す。
 */
export class Mat {
    /**
     * @brief 行、列の順に添字を付ける数値の二次元配列。
     */
    dt: (number[])[];

    /**
     * @brief 行列の共通演算を初期化する。
     * @param dt 行、列の順に数値を保持する二次元配列。
     */
    constructor(dt: (number[])[] | undefined = undefined){
        this.dt = this.zeroDt();

        if(dt == undefined){
            return;
        }
        for(let i = 0; i < dt.length; i++){
            for(let j = 0; j < dt[0].length; j++){
                this.dt[i][j] = dt[i][j];
            }
        }
    }

    /**
     * @brief 行列の次元を取得する。
     * @return 取得・生成した数値の配列。
     */
    dim(){
        return [ NaN, NaN];
    }

    /**
     * @brief ゼロ要素を持つ行列データを生成する。
     * @return 取得・生成した数値の配列の配列。
     */
    zeroDt(){
        let [nrow, ncol] = this.dim();
        return range(nrow).map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param x 乗算する行列またはスカラー。
             * @return 取得・生成した数値の配列。
             */
            x => range(ncol).map(
            /**
             * @brief 各要素を出力用の値へ変換する。
             * @param y Y成分または演算の入力値。
             * @return 取得・生成した数値。
             */
            y => 0) );
    }

    /**
     * @brief 同じ次元のゼロ行列を生成する。
     * @return 取得・生成した行列の共通演算。
     */
    zeros() : Mat {
        return new Mat2(this.zeroDt());
    }

    /**
     * @brief 各成分を新しい二行二列の行列へコピーする。
     * @return 取得・生成した二行二列の行列。
     */
    copy() : Mat2{
        let [nrow, ncol] = this.dim();
        let m : Mat2 = new Mat2();

        for(let r = 0; r < nrow; r++){
            for(let c = 0; c < ncol; c++){
                m.dt[r][c] = this.dt[r][c];
            }
        }

        return m;
    }

    /**
     * @brief スカラー倍または行列同士の積を求める。
     * @param x 乗算する行列またはスカラー。
     * @return 取得・生成した行列の共通演算。
     */
    mul(x : Mat | number) : Mat {
        let [nrow, ncol] = this.dim();

        if(typeof(x) == "number"){
            let m = this.copy();
            for(let r = 0; r < nrow; r++){
                for(let c = 0; c < ncol; c++){
                    m.dt[r][c] *= x;
                }
            }
    
            return m;
        }
        else{
            let m = this.zeros();

            for(let r = 0; r < nrow; r++){
                for(let c = 0; c < ncol; c++){
                    let sum = 0;

                    for(let k = 0; k < ncol; k++){
                        sum += this.dt[r][k] * x.dt[k][c];
                    }

                    m.dt[r][c] = sum;
                }
            }
    
            return m;
        }
    }
}

/**
 * @brief 二行二列の行列を表す。
 */
export class Mat2 extends Mat {
    /**
     * @brief 行列の次元を取得する。
     * @return 取得・生成した数値の配列。
     */
    dim(){
        return [2,2];
    }

    /**
     * @brief 二次行列の行列式を求める。
     * @return 取得・生成した数値。
     */
    det(){
        return this.dt[0][0] * this.dt[1][1] - this.dt[0][1] * this.dt[1][0];
    }

    /**
     * @brief 行列と二次元ベクトルの積を求める。
     * @param v 演算するベクトルまたはコレクションの要素。
     * @return 取得・生成した二次元ベクトル。
     */
    dot(v:Vec2) : Vec2{
        return new Vec2(this.dt[0][0] * v.x + this.dt[0][1] * v.y, this.dt[1][0] * v.x + this.dt[1][1] * v.y);
    }

    /**
     * @brief 二次行列の逆行列を求める。
     * @return 取得・生成した二行二列の行列。
     */
    inv() : Mat2 {
        const det = this.det();
        console.assert(det != 0);

        return new Mat2([[this.dt[1][1] / det, - this.dt[0][1] / det], [- this.dt[1][0] / det, this.dt[0][0] / det]])
    }
}


console.log(`Loaded: matrix`);
