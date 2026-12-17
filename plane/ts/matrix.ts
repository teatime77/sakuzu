/**
 * @file plane/ts/matrix.ts
 * @brief 少数の連立一次方程式を解く行列計算。
 */
import { range, Vec2 } from "@i18n";

/**
 * @brief 数値の行列を保持する基底。実際の行列寸法は派生クラスが定める。
 */
export class Mat {
    /**
     * @brief 行ごとの数値配列。外側が行、内側が列。
     */
    dt: (number[])[];

    /**
     * @brief Matの初期状態を、定義に必要な引数と参照から設定する。
     * @param dt 行列の各行の値。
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
     * @brief 基底では寸法が決まらないため、行数・列数としてNaNを返す。
     * @return 計算または取得した数値の配列。
     */
    dim(){
        return [ NaN, NaN];
    }

    /**
     * @brief 同じ行列寸法を持つ0の二次元配列を生成する。
     * @return 処理対象の要素を並べた配列。
     */
    zeroDt(){
        let [nrow, ncol] = this.dim();
        return range(nrow).map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param x 1番目の比較・演算対象。
             * @return 計算または取得した数値の配列。
             */
            x => range(ncol).map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param y 1番目の比較・演算対象。
             * @return 計算または取得した数値。
             */
            y => 0) );
    }

    /**
     * @brief 同じ寸法の0配列からMat2を生成する。
     * @return 演算結果の行列。
     */
    zeros() : Mat {
        return new Mat2(this.zeroDt());
    }

    /**
     * @brief 現在値を持つ独立したコピーを作る。
     * @return 演算結果の二行二列の行列。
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
     * @brief スカラーなら全成分への積、行列なら行列積を新しい行列として返す。
     * @param x 演算対象の行列。
     * @return 演算結果の行列。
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
 * @brief 二行二列の行列。行列式・逆行列・ベクトルとの積を扱う。
 */
export class Mat2 extends Mat {
    /**
     * @brief 行数2・列数2の組を返す。
     * @return 計算または取得した数値の配列。
     */
    dim(){
        return [2,2];
    }

    /**
     * @brief 二行二列の行列式を返す。
     * @return 二行二列の行列式。
     */
    det(){
        return this.dt[0][0] * this.dt[1][1] - this.dt[0][1] * this.dt[1][0];
    }

    /**
     * @brief この行列を指定した二次元ベクトルへ掛ける。
     * @param v 演算対象の二次元座標またはベクトル。
     * @return 計算または生成した二次元ベクトル。
     */
    dot(v:Vec2) : Vec2{
        return new Vec2(this.dt[0][0] * v.x + this.dt[0][1] * v.y, this.dt[1][0] * v.x + this.dt[1][1] * v.y);
    }

    /**
     * @brief 行列式を使って逆行列を生成する。非零条件はconsole.assertで確認する。
     * @return 演算結果の二行二列の行列。
     */
    inv() : Mat2 {
        const det = this.det();
        console.assert(det != 0);

        return new Mat2([[this.dt[1][1] / det, - this.dt[0][1] / det], [- this.dt[1][0] / det, this.dt[0][0] / det]])
    }
}


console.log(`Loaded: matrix`);
