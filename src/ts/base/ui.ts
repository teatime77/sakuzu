/**
 * @file i18n/ts/ui.ts
 * @brief UIの位置・寸法・余白を表し、グリッドの最小寸法と配置を計算する。
 */

import { assert, last, msg, sum } from "./util";

import { Vec2 } from "./vector";


/**
 * @brief ブラウザー表示領域の寸法を取得する。
 * @return 取得・生成した二次元ベクトル。
 */
export function getDocumentSize() : Vec2 {
    const document_width  = document.documentElement.clientWidth;
    const document_height = document.documentElement.clientHeight;

    return Vec2.fromXY(document_width, document_height);
}

/**
 * @brief px指定の文字列をピクセル数へ変換する。
 * @param s 入力文字列または演算のスカラー値。
 * @return 取得・生成した数値。
 */
export function pixUI(s : string) : number {
    assert(s.endsWith("px"));
    return parseFloat(s.slice(0, -2));
}

/**
 * @brief パーセント指定を比率へ変換する。
 * @param s 入力文字列または演算のスカラー値。
 * @return 取得・生成した数値。
 */
function ratioUI(s: string) : number {
    assert(s.endsWith("%"));
    return parseFloat(s.slice(0, -1)) / 100;
}

/**
 * @brief パーセント指定の列・行の比率を合計する。
 * @param ratioes 各区画の比率指定。
 * @return 取得・生成した数値。
 */
function ratioSum(ratioes : string[]) : number {
    const pix_nums = ratioes.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した数値。
         */
        x => ratioUI(x));
    return sum(pix_nums);
}

/**
 * @brief 固定寸法と比率指定から必要な全体寸法を求める。
 * @param columns 列の幅指定。
 * @param pix_sum 固定指定の寸法の合計。単位はpx。
 * @param min_size 配置に必要な最小寸法。
 * @return 取得・生成した数値。
 */
function minTotalSize(columns : string[], pix_sum : number, min_size : number) : number {
    const ratio_columns = columns.filter(
        /**
         * @brief 条件を満たす要素を残す。
         * @param x X成分または演算の入力値。
         * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
         */
        x => x.endsWith("%"));
    if(ratio_columns.length == 0){
        return 0;
    }

    const ratio_sum = ratioSum(ratio_columns);

    if(min_size < pix_sum){
        return 0;
    }

    const ratio_pix = min_size - pix_sum;

    // grid-width * ratio_sum = ratio_pix
    return ratio_pix / ratio_sum;
}

/**
 * @brief UIの共通の余白・枠・占有セル属性を表す。
 */
export interface AbstractUIAttr {
    /**
     * @brief 内容領域の内側の余白。
     */
    padding? : number | [number, number] | [number, number, number, number];
    /**
     * @brief 占有する列数。
     */
    colSpan? : number;
    /**
     * @brief 占有する行数。
     */
    rowSpan? : number;
    /**
     * @brief 枠の太さ。単位はpx。
     */
    borderWidth? : number;
    /**
     * @brief 描画または文字の色。
     */
    color? : string;
}


/**
 * @brief 上下左右の余白を表す。
 */
export class Padding {
    /**
     * @brief 左側の余白。
     */
    left   : number;
    /**
     * @brief 右側の余白。
     */
    right  : number;
    /**
     * @brief 上側の余白。
     */
    top    : number;
    /**
     * @brief 下側の余白。
     */
    bottom : number;

    /**
     * @brief 上下左右の余白を初期化する。
     * @param left 左側の余白。
     * @param right 右側の余白。
     * @param top 上側の余白。
     * @param bottom 下側の余白。
     */
    constructor(left : number, right : number, top : number, bottom : number){
        this.left  = left;
        this.right  = right;
        this.top    = top;
        this.bottom = bottom;
    }

    /**
     * @brief 表示領域の横幅を取得する。
     * @return 取得・生成した数値。
     */
    width() : number {
        return this.left + this.right;
    }

    /**
     * @brief 表示領域の高さを取得する。
     * @return 取得・生成した数値。
     */
    height() : number {
        return this.top + this.bottom;
    }
}

/**
 * @brief UIの既定の内側余白。単位はpx。
 */
const UI_padding : Padding = new Padding(5, 5, 5, 5);
/**
 * @brief UIの既定の枠幅。単位はpx。
 */
const UI_borderWidth : number = 5;

/**
 * @brief UIの寸法・配置の共通部分を表す。
 */
export abstract class AbstractUI {
    /**
     * @brief 占有する列数。
     */
    colSpan? : number;
    /**
     * @brief 占有する行数。
     */
    rowSpan? : number;
    /**
     * @brief 配置先の列番号。
     */
    colIdx!  : number;
    /**
     * @brief 配置先の行番号。
     */
    rowIdx!  : number;
    /**
     * @brief 明示的に指定された寸法。
     */
    fixedSize? : Vec2;
    /**
     * @brief 子部品と属性から求めた最小寸法。
     */
    minSize  : Vec2 = Vec2.zero();
    /**
     * @brief 余白と枠を除く内容の寸法。
     */
    netSize  : Vec2 = Vec2.zero();
    /**
     * @brief レイアウト計算後の絶対位置。
     */
    absPos?  : Vec2;
    /**
     * @brief 枠の太さ。単位はpx。
     */
    borderWidth? : number;
    /**
     * @brief 内容領域の内側の余白。
     */
    padding? : Padding;
    /**
     * @brief 描画または文字の色。
     */
    color? : string;

    /**
     * @brief 端の付近と判断する許容幅。
     */
    static nearMargin = 10;
    /**
     * @brief 対象の配置位置を取得する。
     * @return 取得・生成した二次元ベクトル。
     */
    abstract getPosition() : Vec2;

    /**
     * @brief 子部品と属性から必要な最小寸法を設定するための拡張点を提供する。既定では何もしない。
     */
    setMinSize() : void {        
    }

    /**
     * @brief 指定された位置を対象の座標へ設定する。
     * @param position 位置を表す二次元座標。
     */
    setPosition(position : Vec2) : void {
        this.absPos = position.copy();
    }

    /**
     * @brief 指定領域内で部品の位置と寸法を決めるための拡張点を提供する。既定では何もしない。
     * @param position 位置を表す二次元座標。
     * @param size 幅と高さを表す二次元の寸法。
     * @param nest 診断表示の階層の深さ。
     */
    layout(position : Vec2, size : Vec2, nest : number = 0) : void {        
    }

    /**
     * @brief 部品が占有する列数を取得する。
     * @return 取得・生成した数値。
     */
    getColSpan() : number {
        return this.colSpan ?? 1;
    }

    /**
     * @brief 部品が占有する行数を取得する。
     * @return 取得・生成した数値。
     */
    getRowSpan() : number {
        return this.rowSpan ?? 1;
    }

    /**
     * @brief 余白・枠・セル占有数などの共通属性を取り込む。
     * @param data 渡す初期値または処理対象の値。
     */
    copyFromUIAttr(data : AbstractUIAttr){
        if(data.padding !== undefined){
            if(typeof data.padding == "number"){
                this.padding = new Padding(data.padding, data.padding, data.padding, data.padding);
            }
            else if(data.padding.length == 2){
                this.padding = new Padding(data.padding[0], data.padding[0], data.padding[1], data.padding[1]);
            }
            else{
                this.padding = new Padding(... data.padding);
            }
        }
    }

    /**
     * @brief 明示値または既定の余白を取得する。
     * @return 取得・生成した上下左右の余白。
     */
    getPadding() : Padding {
        return this.padding ?? UI_padding;
    }

    /**
     * @brief 明示値または既定の枠幅を取得する。
     * @return 取得・生成した数値。
     */
    getBorderWidth() : number {
        return this.borderWidth !== undefined ? this.borderWidth : UI_borderWidth;
    }

    /**
     * @brief 余白と枠が占める寸法を求める。
     * @return 取得・生成した二次元ベクトル。
     */
    getPaddingBorderSize() : Vec2 {
        const padding = this.getPadding();
        const borderWidth = this.getBorderWidth();

        const width  = padding.width()  + 2 * borderWidth;
        const height = padding.height() + 2 * borderWidth;
        return Vec2.fromXY(width, height);
    }

    /**
     * @brief 外側の余白と枠を除いた内容領域の寸法を求める。
     * @return 取得・生成した二次元ベクトル。
     */
    getContentSize() : Vec2 {
        const padding_border_size = this.getPaddingBorderSize();
        return this.netSize.sub(padding_border_size);
    }

    /**
     * @brief 部品の右端の座標を求める。
     * @return 取得・生成した数値。
     */
    getRightUI() : number {
        assert(this.absPos != undefined);
        return this.absPos!.x + this.netSize.x;
    }

    /**
     * @brief 指定位置が部品の領域内にあるか調べる。
     * @param pos 判定または変換する位置。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    includePos(pos:Vec2) : boolean {
        if(this.absPos != undefined){
            return this.absPos.x <= pos.x && pos.x < this.absPos.x + this.netSize.x
                && this.absPos.y <= pos.y && pos.y < this.absPos.y + this.netSize.y;
        }

        return false;
    }

    /**
     * @brief 指定位置のY座標が部品の範囲内にあるか調べる。
     * @param pos 判定または変換する位置。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    inY(pos:Vec2) : boolean {
        if(this.absPos != undefined){
            return this.absPos.y <= pos.y && pos.y < this.absPos.y + this.netSize.y;
        }

        return false;
    }

    /**
     * @brief 指定位置が部品の左端付近にあるか調べる。
     * @param pos 判定または変換する位置。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    nearLeft(pos:Vec2) : boolean {
        if(this.inY(pos)){
            return Math.abs(this.absPos!.x - pos.x) < AbstractUI.nearMargin;
        }

        return false;
    }

    /**
     * @brief 指定位置が部品の右端付近にあるか調べる。
     * @param pos 判定または変換する位置。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    nearRight(pos:Vec2) : boolean {
        if(this.inY(pos)){
            return Math.abs(this.absPos!.x + this.netSize.x - pos.x) < AbstractUI.nearMargin;
        }

        return false;
    }

    /**
     * @brief 指定位置が左右どちらかの端付近にあるか調べる。
     * @param pos 判定または変換する位置。
     * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
     */
    nearLeftRight(pos:Vec2) : boolean {
        if(this.inY(pos)){
            return Math.abs(this.absPos!.x - pos.x) < 10 || Math.abs(this.absPos!.x + this.netSize.x - pos.x) < AbstractUI.nearMargin;
        }

        return false;
    }
}

/**
 * @brief グリッド配置の計算に必要な値を表す。
 */
export interface IGrid {
    /**
     * @brief 列の幅指定。px・%・*の表記を使う。
     */
    columns : string[];
    /**
     * @brief 行の高さ指定、またはテキスト入力の行数。
     */
    rows    : string[];
    /**
     * @brief 列数。
     */
    numCols : number;
    /**
     * @brief 行数。
     */
    numRows : number;
    /**
     * @brief 計算後の列幅。単位はpx。
     */
    columnsPix : number[];
    /**
     * @brief 計算後の行高。単位はpx。
     */
    rowsPix    : number[];

    /**
     * @brief 絶対配置の対象となる子部品を列挙する。
     * @return 取得・生成したUIの寸法・配置の共通部分の配列。
     */
    absChildren() : AbstractUI[];
}

/**
 * @brief グリッド配置の共通部分を表す。
 */
type AbstractGrid = AbstractUI & IGrid;

/**
 * @brief 列・行指定を分解してグリッドの配置情報を準備する。
 * @param grid 配置先のグリッド。
 * @param columns 列の幅指定。
 * @param rows 行の高さ指定。
 */
export function initGrid(grid : AbstractGrid, columns? : string, rows? : string){
    if(columns !== undefined){

        grid.columns = columns.split(" ");

        grid.numCols = grid.columns.length;
    }
    else{
        if(rows == "*"){

            grid.numCols = grid.absChildren().length;
            grid.columns = new Array(grid.numCols).fill("*");
        }
        else{
            grid.columns = ["*"];
            grid.numCols = 1;
        }
    }

    setRowColIdxOfChildren(grid);

    if(rows !== undefined){

        grid.rows = rows.split(" ");
        grid.numRows = grid.rows.length;
    }
    else{
        if(grid.absChildren().length == 0){

            grid.numRows = 0;
            grid.rows    = [];
        }
        else{

            grid.numRows = Math.max(... grid.absChildren().map(
                /**
                 * @brief 各要素を出力用の値へ変換する。
                 * @param x X成分または演算の入力値。
                 * @return 取得・生成した数値。
                 */
                x => x.rowIdx + x.getRowSpan()));
            grid.rows    = new Array(grid.numRows).fill("*");
        }
    }
}

/**
 * @brief 子部品へ開始セルと占有セル数を割り当てる。
 * @param grid 配置先のグリッド。
 */
export function setRowColIdxOfChildren(grid : AbstractGrid){
    let col_idx = 0;
    let row_idx = 0;
    for(const child of grid.absChildren()){
        child.colIdx = col_idx;
        child.rowIdx = row_idx;

        col_idx += child.getColSpan();
        if(grid.numCols <= col_idx){
            col_idx = 0;
            row_idx++;
        }
    }

    if(grid.rows != undefined && grid.rows.length < row_idx){
        while(grid.rows.length < row_idx){
            grid.rows.push("*");
        }

        grid.numRows = row_idx;
        msg(`add rows to grid.`);
    }
}


/**
 * @brief 列指定を実際の幅へ換算する。
 * @param grid 配置先のグリッド。
 * @return 取得・生成した数値の配列。
 */
function getColumnsPix(grid : AbstractGrid){
    const pix_columns = new Array(grid.numCols).fill(0) as number[];

    for(const [col_idx, col] of grid.columns.entries()){
        if(col.endsWith("px")){
            pix_columns[col_idx] = pixUI(col);
        }
        else if(col == "*"){
            const col_children = grid.absChildren().filter(
                /**
                 * @brief 条件を満たす要素を残す。
                 * @param x X成分または演算の入力値。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x.colIdx == col_idx && x.getColSpan() == 1);

            if(col_children.length != 0){
                pix_columns[col_idx] = Math.max(...col_children.map(
                    /**
                     * @brief 各要素を出力用の値へ変換する。
                     * @param x X成分または演算の入力値。
                     * @return 取得・生成した数値。
                     */
                    x => x.minSize.x));
            }
        }
    }

    return pix_columns;
}

/**
 * @brief 行指定を実際の高さへ換算する。
 * @param grid 配置先のグリッド。
 * @return 取得・生成した数値の配列。
 */
function getRowsPix(grid : AbstractGrid){
    const pix_rows = new Array(grid.numRows).fill(0) as number[];

    for(const [row_idx, row] of grid.rows.entries()){
        if(row.endsWith("px")){
            pix_rows[row_idx] = pixUI(row);
        }
        else if(row == "*"){
            const row_children = grid.absChildren().filter(
                /**
                 * @brief 条件を満たす要素を残す。
                 * @param x X成分または演算の入力値。
                 * @return 説明した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x.rowIdx == row_idx && x.getRowSpan() == 1);

            if(row_children.length != 0){
                pix_rows[row_idx] = Math.max(...row_children.map(
                    /**
                     * @brief 各要素を出力用の値へ変換する。
                     * @param x X成分または演算の入力値。
                     * @return 取得・生成した数値。
                     */
                    x => x.minSize.y));
            }
        }
    }

    return pix_rows;
}

/**
 * @brief 子部品の必要寸法からグリッドの最小寸法を計算する。
 * @param grid 配置先のグリッド。
 */
export function setMinSizeGrid(grid : AbstractGrid) : void {
    assert(!isNaN(grid.numCols) && !isNaN(grid.numRows));

    grid.absChildren().forEach(
        /**
         * @brief 各要素へ表示・状態の更新を適用する。
         * @param x X成分または演算の入力値。
         */
        x => x.setMinSize());

    if(grid.fixedSize !== undefined){

        grid.minSize.copyFrom(grid.fixedSize);
    }
    else{

        const padding_border_size : Vec2 = grid.getPaddingBorderSize();

        let max_grid_ratio_width  = 0;
        let max_grid_ratio_height = 0;

        grid.columnsPix = getColumnsPix(grid);
        grid.rowsPix    = getRowsPix(grid);

        for(const child of grid.absChildren()){
            const columns = grid.columns.slice(child.colIdx, child.colIdx + child.getColSpan());
            const pix_col_sum = sum(grid.columnsPix.slice(child.colIdx, child.colIdx + child.getColSpan()));
            max_grid_ratio_width = Math.max(max_grid_ratio_width, minTotalSize(columns, pix_col_sum, child.minSize.x));

            const rows = grid.rows.slice(child.rowIdx, child.rowIdx + child.getRowSpan());
            const pix_row_sum = sum(grid.rowsPix.slice(child.rowIdx, child.rowIdx + child.getRowSpan()));
            max_grid_ratio_height = Math.max(max_grid_ratio_height, minTotalSize(rows, pix_row_sum, child.minSize.y));
        }

        const grid_pix_width  = sum(grid.columnsPix);
        const grid_pix_height = sum(grid.rowsPix);

        grid.minSize.x = grid_pix_width  + max_grid_ratio_width  + padding_border_size.x;
        grid.minSize.y = grid_pix_height + max_grid_ratio_height + padding_border_size.y;
    }

    grid.netSize.copyFrom(grid.minSize);
}


/**
 * @brief 列幅と行高に従ってグリッドの子部品を配置する。
 * @param grid 配置先のグリッド。
 * @param position 位置を表す二次元座標。
 * @param size 幅と高さを表す二次元の寸法。
 */
export function layoutGrid(grid : AbstractGrid, position : Vec2, size : Vec2) : void {
    const content_size = grid.getContentSize();
    const columns_ratio_all = content_size.x - sum(grid.columnsPix);
    let rows_ratio_all    = content_size.y - sum(grid.rowsPix);
    if(Math.abs(rows_ratio_all) < 1.0e7){
        rows_ratio_all = 0;
    }
    assert(0 <= columns_ratio_all && 0 <= rows_ratio_all, `grid:layout: content:${content_size}\n  col:${grid.columnsPix.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した数値。
         */
        x => Math.floor(x))}\n  row:${grid.rowsPix.map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した数値。
         */
        x => Math.floor(x))}\n  doc-size:${getDocumentSize()}`);
    const columns_pix = Array.from(grid.columns.entries()).map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した数値。
         */
        x => x[1].endsWith("%") ? ratioUI(x[1]) * columns_ratio_all : grid.columnsPix[x[0]]);
    const rows_pix    = Array.from(grid.rows.entries()).map(
        /**
         * @brief 各要素を出力用の値へ変換する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した数値。
         */
        x => x[1].endsWith("%") ? ratioUI(x[1]) * rows_ratio_all : grid.rowsPix[x[0]]);

    const column_pos : number[] = [0];
    columns_pix.forEach(
        /**
         * @brief 各要素へ表示・状態の更新を適用する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した数値。
         */
        x => column_pos.push( last(column_pos) + x ));

    const row_pos : number[] = [0];
    rows_pix.forEach(
        /**
         * @brief 各要素へ表示・状態の更新を適用する。
         * @param x X成分または演算の入力値。
         * @return 取得・生成した数値。
         */
        x => row_pos.push( last(row_pos) + x ));

    for(const child of grid.absChildren()){
        const x = column_pos[child.colIdx];
        const y = row_pos[child.rowIdx];

        const width  = sum(columns_pix.slice(child.colIdx, child.colIdx + child.getColSpan()));
        const height = sum(rows_pix.slice(child.rowIdx, child.rowIdx + child.getRowSpan()));

        child.layout(new Vec2(x, y), new Vec2(width, height));
    }
}
