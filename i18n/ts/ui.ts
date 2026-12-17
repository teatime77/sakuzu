/**
 * @file i18n/ts/ui.ts
 * @brief 表示部品に依存しない余白・最小寸法・グリッドの配置計算を行う。
 */

import { assert, last, msg, sum } from "./util";

import { Vec2 } from "./vector";


/**
 * @brief 文書の表示領域の幅と高さをピクセルで返す。
 * @return 文書の表示領域の幅と高さ。単位はピクセル。
 */
export function getDocumentSize() : Vec2 {
    const document_width  = document.documentElement.clientWidth;
    const document_height = document.documentElement.clientHeight;

    return Vec2.fromXY(document_width, document_height);
}

/**
 * @brief pxで終わる寸法文字列を数値へ変換する。
 * @param s 処理対象の文字列。
 * @return 計算または取得した数値。
 */
export function pixUI(s : string) : number {
    assert(s.endsWith("px"));
    return parseFloat(s.slice(0, -2));
}

/**
 * @brief %で終わる比率文字列を0〜1を基準とする数値へ変換する。
 * @param s 処理対象の文字列。
 * @return 計算または取得した数値。
 */
function ratioUI(s: string) : number {
    assert(s.endsWith("%"));
    return parseFloat(s.slice(0, -1)) / 100;
}

/**
 * @brief パーセント指定の列・行の比率を合計する。
 * @param ratioes 各行または列の寸法指定。
 * @return 計算または取得した数値。
 */
function ratioSum(ratioes : string[]) : number {
    const pix_nums = ratioes.map(
        /**
         * @brief %で終わる比率文字列を0〜1を基準とする数値へ変換する。
         * @param x 1番目の比較・演算対象。
         * @return 計算または取得した数値。
         */
        x => ratioUI(x));
    return sum(pix_nums);
}

/**
 * @brief 固定幅を除いた領域へ比率指定の最小寸法を収めるための全体寸法を求める。
 * @param columns 各列の幅指定。
 * @param pix_sum 割り当てるピクセル数の合計。
 * @param min_size 最小寸法。単位はピクセル。
 * @return 計算または取得した数値。
 */
function minTotalSize(columns : string[], pix_sum : number, min_size : number) : number {
    const ratio_columns = columns.filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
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
 * @brief 余白・罫線・占有行列数などの共通レイアウト属性。
 */
export interface AbstractUIAttr {
    /**
     * @brief 内容と外枠の間の余白。
     */
    padding? : number | [number, number] | [number, number, number, number];
    /**
     * @brief 子要素が占める列数。
     */
    colSpan? : number;
    /**
     * @brief 子要素が占める行数。
     */
    rowSpan? : number;
    /**
     * @brief 外枠の太さ。
     */
    borderWidth? : number;
    /**
     * @brief 描画に用いる色。
     */
    color? : string;
}


/**
 * @brief 上下左右の余白を保持する。
 */
export class Padding {
    /**
     * @brief 左側の余白または位置。
     */
    left   : number;
    /**
     * @brief 右側の余白または位置。
     */
    right  : number;
    /**
     * @brief 上側の余白または位置。
     */
    top    : number;
    /**
     * @brief 下側の余白または位置。
     */
    bottom : number;

    /**
     * @brief Paddingの初期状態を、定義に必要な引数と参照から設定する。
     * @param left 左端の位置。
     * @param right 右端の位置。
     * @param top 上端の位置。
     * @param bottom 下端の位置。
     */
    constructor(left : number, right : number, top : number, bottom : number){
        this.left  = left;
        this.right  = right;
        this.top    = top;
        this.bottom = bottom;
    }

    /**
     * @brief 左右の余白の合計を返す。
     * @return 左右の余白の合計。
     */
    width() : number {
        return this.left + this.right;
    }

    /**
     * @brief 上下の余白の合計を返す。
     * @return 上下の余白の合計。
     */
    height() : number {
        return this.top + this.bottom;
    }
}

/**
 * @brief 共通UI部品の既定の上下左右余白。
 */
const UI_padding : Padding = new Padding(5, 5, 5, 5);
/**
 * @brief 共通UI部品の既定の枠幅。
 */
const UI_borderWidth : number = 5;

/**
 * @brief 表示位置・寸法とレイアウト計算の共通インターフェース。
 */
export abstract class AbstractUI {
    /**
     * @brief 子要素が占める列数。
     */
    colSpan? : number;
    /**
     * @brief 子要素が占める行数。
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
     * @brief 明示的に指定した固定寸法。
     */
    fixedSize? : Vec2;
    /**
     * @brief 内容を収めるための最小寸法。
     */
    minSize  : Vec2 = Vec2.zero();
    /**
     * @brief レイアウトで割り当てた実際の寸法。
     */
    netSize  : Vec2 = Vec2.zero();
    /**
     * @brief 親からの配置計算で求めた位置。
     */
    absPos?  : Vec2;
    /**
     * @brief 外枠の太さ。
     */
    borderWidth? : number;
    /**
     * @brief 内容と外枠の間の余白。
     */
    padding? : Padding;
    /**
     * @brief 描画に用いる色。
     */
    color? : string;

    /**
     * @brief 枠の近傍と判定する距離。
     */
    static nearMargin = 10;
    /**
     * @brief 対象の現在位置を返す。
     * @return 現在の位置。
     */
    abstract getPosition() : Vec2;

    /**
     * @brief 最小寸法計算の拡張点。基底では処理しない。
     */
    setMinSize() : void {
    }

    /**
     * @brief 指定した位置を対象へ反映する。
     * @param position 対象位置の二次元座標。
     */
    setPosition(position : Vec2) : void {
        this.absPos = position.copy();
    }

    /**
     * @brief 配置処理の拡張点。基底では処理しない。
     * @param position 対象位置の二次元座標。
     * @param size 横幅と高さ。
     * @param nest 再帰処理または表示のネストの深さ。
     */
    layout(position : Vec2, size : Vec2, nest : number = 0) : void {
    }

    /**
     * @brief 占有列数を返す。指定がなければ1列。
     * @return 占有列数。
     */
    getColSpan() : number {
        return this.colSpan ?? 1;
    }

    /**
     * @brief 占有行数を返す。指定がなければ1行。
     * @return 占有行数。
     */
    getRowSpan() : number {
        return this.rowSpan ?? 1;
    }

    /**
     * @brief 余白・罫線・占有行列数などの共通属性を取り込む。
     * @param data 生成する画面部品の属性とイベント処理。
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
     * @brief 指定した余白を返す。未指定なら共通の余白を使う。
     * @return 指定した余白。
     */
    getPadding() : Padding {
        return this.padding ?? UI_padding;
    }

    /**
     * @brief 指定した枠幅を返す。未指定なら共通の枠幅を使う。
     * @return 指定した枠幅。
     */
    getBorderWidth() : number {
        return this.borderWidth !== undefined ? this.borderWidth : UI_borderWidth;
    }

    /**
     * @brief 左右・上下の余白と枠幅を合計した寸法を返す。
     * @return 左右・上下の余白と枠幅を合計した寸法。
     */
    getPaddingBorderSize() : Vec2 {
        const padding = this.getPadding();
        const borderWidth = this.getBorderWidth();

        const width  = padding.width()  + 2 * borderWidth;
        const height = padding.height() + 2 * borderWidth;
        return Vec2.fromXY(width, height);
    }

    /**
     * @brief 割当寸法から枠と余白を除いた内容領域の寸法を返す。
     * @return 割当寸法から枠と余白を除いた内容領域の寸法。
     */
    getContentSize() : Vec2 {
        const padding_border_size = this.getPaddingBorderSize();
        return this.netSize.sub(padding_border_size);
    }

    /**
     * @brief この部品の右端の横座標を返す。
     * @return この部品の右端の横座標。
     */
    getRightUI() : number {
        assert(this.absPos != undefined);
        return this.absPos!.x + this.netSize.x;
    }

    /**
     * @brief 指定位置が部品の矩形内にあるかを判定する。
     * @param pos 対象位置の二次元座標。
     * @return 指定位置が部品の矩形内にあるかを表す真偽値。
     */
    includePos(pos:Vec2) : boolean {
        if(this.absPos != undefined){
            return this.absPos.x <= pos.x && pos.x < this.absPos.x + this.netSize.x
                && this.absPos.y <= pos.y && pos.y < this.absPos.y + this.netSize.y;
        }

        return false;
    }

    /**
     * @brief 指定位置が部品の縦方向の範囲内にあるかを判定する。
     * @param pos 対象位置の二次元座標。
     * @return 指定位置が部品の縦方向の範囲内にあるかを表す真偽値。
     */
    inY(pos:Vec2) : boolean {
        if(this.absPos != undefined){
            return this.absPos.y <= pos.y && pos.y < this.absPos.y + this.netSize.y;
        }

        return false;
    }

    /**
     * @brief 指定位置が左端の近傍にあるかを判定する。
     * @param pos 対象位置の二次元座標。
     * @return 指定位置が左端の近傍にあるかを表す真偽値。
     */
    nearLeft(pos:Vec2) : boolean {
        if(this.inY(pos)){
            return Math.abs(this.absPos!.x - pos.x) < AbstractUI.nearMargin;
        }

        return false;
    }

    /**
     * @brief 指定位置が右端の近傍にあるかを判定する。
     * @param pos 対象位置の二次元座標。
     * @return 指定位置が右端の近傍にあるかを表す真偽値。
     */
    nearRight(pos:Vec2) : boolean {
        if(this.inY(pos)){
            return Math.abs(this.absPos!.x + this.netSize.x - pos.x) < AbstractUI.nearMargin;
        }

        return false;
    }

    /**
     * @brief 指定位置が左右いずれかの端の近傍にあるかを判定する。
     * @param pos 対象位置の二次元座標。
     * @return 指定位置が左右いずれかの端の近傍にあるかを表す真偽値。
     */
    nearLeftRight(pos:Vec2) : boolean {
        if(this.inY(pos)){
            return Math.abs(this.absPos!.x - pos.x) < 10 || Math.abs(this.absPos!.x + this.netSize.x - pos.x) < AbstractUI.nearMargin;
        }

        return false;
    }
}

/**
 * @brief 行列ごとの寸法と子要素を使うグリッドの契約。
 */
export interface IGrid {
    /**
     * @brief 各列の幅指定。px・%・内容に応じる*を使う。
     */
    columns : string[];
    /**
     * @brief 各行の高さ指定。px・%・内容に応じる*を使う。
     */
    rows    : string[];
    /**
     * @brief グリッドの列数。
     */
    numCols : number;
    /**
     * @brief グリッドの行数。
     */
    numRows : number;
    /**
     * @brief 各列へ割り当てる固定幅。
     */
    columnsPix : number[];
    /**
     * @brief 各行へ割り当てる固定高さ。
     */
    rowsPix    : number[];

    /**
     * @brief レイアウト計算の対象となる子部品を返す。
     * @return 対象の配置要素の配列。
     */
    absChildren() : AbstractUI[];
}

/**
 * @brief 共通UI状態とグリッド配置機能を併せ持つ対象。
 */
type AbstractGrid = AbstractUI & IGrid;

/**
 * @brief 行列の指定と子要素数からグリッドの初期構成を設定する。
 * @param grid 対象の行・列と配置領域を持つグリッド。
 * @param columns 各列の幅指定。
 * @param rows 各行の高さ指定。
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
                 * @brief 各要素を対応する値へ変換する。
                 * @param x 1番目の比較・演算対象。
                 * @return 計算または取得した数値。
                 */
                x => x.rowIdx + x.getRowSpan()));
            grid.rows    = new Array(grid.numRows).fill("*");
        }
    }
}

/**
 * @brief 子部品の占有列数を使い、各部品へ行・列番号を割り当てる。
 * @param grid 対象の行・列と配置領域を持つグリッド。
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

    const requiredRows = grid.absChildren().reduce(
        (count, child) => Math.max(count, child.rowIdx + child.getRowSpan()), 0);
    if(grid.rows != undefined && grid.rows.length < requiredRows){
        while(grid.rows.length < requiredRows){
            grid.rows.push("*");
        }

        grid.numRows = grid.rows.length;
        msg(`add rows to grid.`);
    }
}


/**
 * @brief 固定幅と内容の最小寸法から各列の必要幅を求める。
 * @param grid 対象の行・列と配置領域を持つグリッド。
 * @return 計算または取得した数値の配列。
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
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param x 1番目の比較・演算対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x.colIdx == col_idx && x.getColSpan() == 1);

            if(col_children.length != 0){
                pix_columns[col_idx] = Math.max(...col_children.map(
                    /**
                     * @brief 横方向の座標成分を取り出す。
                     * @param x 1番目の比較・演算対象。
                     * @return 計算または取得した数値。
                     */
                    x => x.minSize.x));
            }
        }
    }

    return pix_columns;
}

/**
 * @brief 固定高さと内容の最小寸法から各行の必要高さを求める。
 * @param grid 対象の行・列と配置領域を持つグリッド。
 * @return 計算または取得した数値の配列。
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
                 * @brief 抽出条件を満たす要素を判定する。
                 * @param x 1番目の比較・演算対象。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                x => x.rowIdx == row_idx && x.getRowSpan() == 1);

            if(row_children.length != 0){
                pix_rows[row_idx] = Math.max(...row_children.map(
                    /**
                     * @brief 縦方向の座標成分を取り出す。
                     * @param x 1番目の比較・演算対象。
                     * @return 計算または取得した数値。
                     */
                    x => x.minSize.y));
            }
        }
    }

    return pix_rows;
}

/**
 * @brief 子部品の最小寸法と余白からグリッドの最小寸法を更新する。
 * @param grid 対象の行・列と配置領域を持つグリッド。
 */
export function setMinSizeGrid(grid : AbstractGrid) : void {
    // 属性欄・履歴などで子が増減した後も、最小寸法を求める前に配置番号を更新する。
    setRowColIdxOfChildren(grid);
    assert(!isNaN(grid.numCols) && !isNaN(grid.numRows));

    grid.absChildren().forEach(
        /**
         * @brief 最小寸法計算の拡張点。
         * @param x 1番目の比較・演算対象。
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
 * @brief 割り当てた領域を行列へ配分し、子部品を配置する。
 * @param grid 対象の行・列と配置領域を持つグリッド。
 * @param position 対象位置の二次元座標。
 * @param size 横幅と高さ。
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
         * @brief 各要素を対応する値へ変換する。
         * @param x 1番目の比較・演算対象。
         * @return 計算または取得した数値。
         */
        x => Math.floor(x))}\n  row:${grid.rowsPix.map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param x 1番目の比較・演算対象。
         * @return 計算または取得した数値。
         */
        x => Math.floor(x))}\n  doc-size:${getDocumentSize()}`);
    const columns_pix = Array.from(grid.columns.entries()).map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param x 1番目の比較・演算対象。
         * @return 計算または取得した数値。
         */
        x => x[1].endsWith("%") ? ratioUI(x[1]) * columns_ratio_all : grid.columnsPix[x[0]]);
    const rows_pix    = Array.from(grid.rows.entries()).map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param x 1番目の比較・演算対象。
         * @return 計算または取得した数値。
         */
        x => x[1].endsWith("%") ? ratioUI(x[1]) * rows_ratio_all : grid.rowsPix[x[0]]);

    const column_pos : number[] = [0];
    columns_pix.forEach(
        /**
         * @brief 列挙した各要素に処理を適用する。
         * @param x 1番目の比較・演算対象。
         * @return 計算または取得した数値。
         */
        x => column_pos.push( last(column_pos) + x ));

    const row_pos : number[] = [0];
    rows_pix.forEach(
        /**
         * @brief 列挙した各要素に処理を適用する。
         * @param x 1番目の比較・演算対象。
         * @return 計算または取得した数値。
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
