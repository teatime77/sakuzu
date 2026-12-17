/**
 * @file tools/test-theorem-graph-matching.mjs
 * @brief 定理の図形照合の手動実行用検証スクリプト。ソース読込用フックと小さな作図データを用意する。
 */
// 実際の図形・関係・探索モジュールをNodeで検査する。DOMと描画は起動しない。
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {registerHooks} from "node:module";
import {fileURLToPath, pathToFileURL} from "node:url";
import ts from "typescript";

/**
 * @brief 処理の起点となるルート。
 */
const root = fileURLToPath(new URL("../", import.meta.url));
/**
 * @brief 検証スクリプトで解決するTypeScriptのモジュール別名。
 */
const aliases = {"@i18n": "i18n/ts", "@parser": "parser/ts", "@algebra": "algebra/ts", "@layout": "layout/ts"};
registerHooks({
    /**
     * @brief 別名と相対importをローカルのTypeScriptパスへ解決するNodeの読込フック。
     * @param specifier Nodeが解決するimportの指定子。
     * @param context 次のNode読込フックへ渡す実行コンテキスト。
     * @param next 解決や読込を引き継ぐ次のNodeフック。
     * @return 解決したモジュールURLとフック処理の完了指定。
     */
    resolve(specifier, context, next) {
        let file;
        for (const [alias, directory] of Object.entries(aliases)) if (specifier === alias) file = path.join(root, directory, "index.ts");
        if (!file && specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
            const base = fileURLToPath(new URL(specifier, context.parentURL));
            file = [base, base + ".ts", base.replace(/\.js$/, ".ts"), path.join(base, "index.ts")].find(
                /**
                 * @brief 検索条件に一致する要素を判定する。
                 * @param candidate 処理対象の文字列。
                 * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
                 */
                candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
        }
        return file ? {url: pathToFileURL(file).href, shortCircuit: true} : next(specifier, context);
    },
    /**
     * @brief TypeScriptを実行用JavaScriptへ変換してNodeのローダーへ返す検証用フック。
     * @param url 参照するURL。
     * @param context 次のNode読込フックへ渡す実行コンテキスト。
     * @param next 解決や読込を引き継ぐ次のNodeフック。
     * @return 実行用JavaScriptのソースとモジュール形式。
     */
    load(url, context, next) {
        if (!url.endsWith(".ts")) return next(url, context);
        const source = ts.transpileModule(fs.readFileSync(fileURLToPath(url), "utf8"), {
            compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}, fileName: fileURLToPath(url),
        }).outputText;
        return {format: "module", source, shortCircuit: true};
    },
});

/**
 * @brief 検証用の作図環境クラス。
 */
const {Env} = await import("../plane/ts/env.ts");
/**
 * @brief 検証データの生成と図形関係の登録に使うクラス・関数。
 */
const {Point, LineByPoints} = await import("../plane/ts/shape.ts");
/**
 * @brief 検証データの生成と図形関係の登録に使うクラス・関数。
 */
const {Angle, LengthSymbol} = await import("../plane/ts/dimension_symbol.ts");
/**
 * @brief 検証用の点と直線の所属登録処理。
 */
const {addPointOnLines} = await import("../plane/ts/relations.ts");
/**
 * @brief 検証用の二次元座標の値。
 */
const {Vec2} = await import("../i18n/ts/vector.ts");
/**
 * @brief 図形照合の状態・伝播・判定・表示と検証に使う公開API。
 */
const {TheoremGraphMatcher, TheoremMatchingOrder, TheoremMatchState, TheoremMatchPropagator,
    TheoremMatchingPresenter, createTheoremMatchingGraph, validateTheoremMatchSolution} = await import("../plane/ts/theorem/theorem_graph_matching.ts");
/**
 * @brief 表示変換を加えない単位アフィン変換。
 */
const identity = [1,0,0,1,0,0];
/**
 * @brief 各入力例を照合する判定器。
 */
const matcher = new TheoremGraphMatcher();

/**
 * @brief DOMの代わりに小さなビューを持つ作図環境と、点・直線の生成関数を用意する。
 * @return 作図環境と検証用の点・直線・角・寸法記号の生成関数。
 */
function drawing() {
    const env = new Env();
    env.view = {shapes: [], relationLogs: [], changed: new Set(),
        /**
         * @brief 検証用ビューで所有される要素も集め、重複を除いて返す。
         * @return 取得または生成した値の配列。
         */
        allShapes() {
        const result = []; this.shapes.forEach(
            /**
             * @brief 自身と所有する数学的要素を指定配列へ追加する。
             * @param shape 処理対象の図形。
             */
            shape => shape.getAllShapes(result)); return [...new Set(result)];
    }};
    /**
     * @brief 検証用の図形をビューへ追加して返す。
     * @param shape 処理対象の図形。
     * @return 取得または生成した値。
     */
    const add = shape => {env.view.shapes.push(shape); return shape;};
    return {env,
        /**
         * @brief 検証用の点を作図環境へ追加して返す。
         * @param x 横方向の座標成分。
         * @param y 縦方向の座標成分。
         * @return 取得または生成した値。
         */
        point: (x,y) => add(new Point(env, {position: new Vec2(x,y)})),
        /**
         * @brief 検証用の二点を結ぶ直線を追加し、所属関係を登録して返す。
         * @param a 一つ目の端点。
         * @param b 二つ目の端点。
         * @return 取得または生成した値。
         */
        line: (a,b) => {const line = add(new LineByPoints(env, {pointA: a, pointB: b, lineKind: 0})); line.setRelations(); return line;},
        /**
         * @brief 検証用の二直線と腕の向きから角を追加して返す。
         * @param a 一つ目の支持線。
         * @param da 一つ目の支持線に沿う角の腕の向き。
         * @param b 二つ目の支持線。
         * @param db 二つ目の支持線に沿う角の腕の向き。
         * @return 取得または生成した値。
         */
        angle: (a,da,b,db) => add(new Angle(env, {angleMark: 1, lineA: a, directionA: da, lineB: b, directionB: db})),
        /**
         * @brief 検証用の二点間の寸法記号を追加して返す。
         * @param a 一つ目の端点。
         * @param b 二つ目の端点。
         * @return 取得または生成した値。
         */
        length: (a,b) => add(new LengthSymbol(env, {pointA: a, pointB: b, lengthKind: 0})),
    };
}
/**
 * @brief 二つの検証用作図から、グラフと事前対応をまとめた探索入力を作る。
 * @param a 定理側として使う検証用作図。
 * @param b 対応先として使う検証用作図。
 * @param anchors 探索開始前に固定する図形IDの対応。
 * @param transforms 定理側と作図側の表示変換。
 * @return 二つのグラフ・固定対応・表示順序をまとめた照合入力。
 */
function input(a,b,anchors = [], transforms = [identity,identity]) {
    return {graphA: createTheoremMatchingGraph(a.env), graphB: createTheoremMatchingGraph(b.env), anchors,
        order: new TheoremMatchingOrder(...transforms)};
}
/**
 * @brief 定理側と作図側の図形IDを一組の事前対応として記録する。
 * @param a 定理側の図形。
 * @param b 作図側の対応する図形。
 * @param kind 事前対応する図形の種別。
 * @return 定理側と作図側のIDと図形種別を持つ固定対応。
 */
const anchor = (a,b,kind = "point") => ({kind,theoremId:a.id,drawingId:b.id});
/**
 * @brief 向きを必要に応じて反転させた、三点三辺の検証データを生成する。
 * @param mirror 三角形の左右を反転して作るかどうか。
 * @return 三点・三辺を持つ検証用作図。
 */
function triangle(mirror = false) {
    const d = drawing(), a = d.point(0,0), b = d.point(mirror ? -3 : 3,0), c = d.point(mirror ? -1 : 1,2);
    const ab = d.line(a,b), ac = d.line(a,c), bc = d.line(b,c);
    return {...d,a,b,c,ab,ac,bc};
}
/**
 * @brief 対象の整合条件を確認する。
 * @param result 検査対象の照合結果。
 * @param data 処理対象の入力データ。
 * @return 取得または生成した値。
 */
function verify(result, data) {
    const solutions = result.status === "unique" ? [result.solution] : result.status === "ambiguous" ? result.solutions : [];
    solutions.forEach(
        /**
         * @brief 列挙した各要素に処理を適用する。
         * @param solution 検査または表示する一つの図形対応の解。
         */
        solution => assert.deepEqual(validateTheoremMatchSolution(data,solution),[]));
    return result;
}

// 関係の登録済み交点から残りの点・線を確定する。図形数値の一致は不要。
{
    const a = triangle(), b = triangle(); b.c.position = new Vec2(1.2,4); b.ac.calc(); b.bc.calc();
    const data = input(a,b,[anchor(a.a,b.a),anchor(a.b,b.b)]), before = b.env.view.relationLogs.length;
    const result = verify(matcher.search(data),data);
    assert.equal(result.status,"unique"); assert.equal(result.solution.pointPairs.get(a.c),b.c);
    assert.equal(b.env.view.relationLogs.length,before); assert.equal(typeof result.solution.pointPairs.set,"undefined");
    const forged = {...result.solution,pointPairs:new Map([[a.a,b.a],[a.b,b.c],[a.c,b.b]])};
    assert.ok(validateTheoremMatchSolution(data,forged).length);
    const presenter = new TheoremMatchingPresenter(a.env,b.env), previous=a.a.mode, color=a.a.color;
    presenter.showSolutions([result.solution]); assert.equal(a.a.mode,b.a.mode); assert.equal(a.a.color,color);
    presenter.clear(); assert.equal(a.a.mode,previous); presenter.dispose();
}
// 全域の鏡映は探索しない。ユーザーが反転した行列を渡した場合だけ、同じ対応を認める。
{
    const a = triangle(), b = triangle(true), anchors = [anchor(a.a,b.a),anchor(a.b,b.b),anchor(a.c,b.c)];
    assert.equal(matcher.search(input(a,b,anchors)).status,"no_match");
    const data = input(a,b,anchors,[[-1,0,0,1,0,0],identity]);
    assert.equal(verify(matcher.search(data),data).status,"unique");
}
// 登録されていない交点を座標から生成しない。
{
    const a = drawing(), p = a.point(-1,0), q = a.point(1,0), r = a.point(0,-1), s = a.point(0,1), x = a.point(0,0);
    const l = a.line(p,q), m = a.line(r,s); addPointOnLines(a.env,x,l); addPointOnLines(a.env,x,m);
    const b = drawing(), pp=b.point(-1,0),qq=b.point(1,0),rr=b.point(0,-1),ss=b.point(0,1); b.line(pp,qq); b.line(rr,ss);
    assert.equal(matcher.search(input(a,b,[anchor(p,pp),anchor(q,qq),anchor(r,rr),anchor(s,ss)])).status,"no_match");
}
// GBに余分な点がある場合の部分列と、逆順の拒否。
{
    const a = drawing(), p=a.point(0,0),q=a.point(1,0),r=a.point(2,0),l=a.line(p,r); addPointOnLines(a.env,q,l);
    const b = drawing(), pp=b.point(0,0),qq=b.point(1,0),rr=b.point(2,0),extra=b.point(1.5,0),m=b.line(pp,rr);
    addPointOnLines(b.env,qq,m); addPointOnLines(b.env,extra,m);
    const data = input(a,b,[anchor(p,pp),anchor(r,rr)]), result=verify(matcher.search(data),data);
    assert.equal(result.status,"ambiguous"); assert.equal(result.solutions.length,2); assert.equal(result.pointRequest.theorem,q);
    assert.equal(matcher.resume(data,{theorem:q,drawing:qq}).status,"unique");
    assert.equal(matcher.search(input(a,b,[anchor(p,pp),anchor(q,rr),anchor(r,qq)])).status,"no_match");
    const state = new TheoremMatchState(data), clone = state.clone(); clone.bindPoint({theorem:q,drawing:qq});
    assert.equal(state.pointPairs.has(q),false); assert.equal(new TheoremMatchPropagator(data).propagate(clone),"stable");
}
// 同じ2点を通る線オブジェクトが複数あれば、線だけの曖昧さとして残す。
{
    const a=drawing(),p=a.point(0,0),q=a.point(1,0); a.line(p,q);
    const b=drawing(),pp=b.point(0,0),qq=b.point(1,0); b.line(pp,qq); b.line(pp,qq);
    const result=matcher.search(input(a,b,[anchor(p,pp),anchor(q,qq)]));
    assert.equal(result.status,"ambiguous"); assert.equal(result.solutions.length,2); assert.equal(result.pointRequest,undefined);
}
// 未指定の角度・寸法記号も探索する。逆向きの半直線・端点の不整合を拒否する。
{
    const a=triangle(),b=triangle(),angleA=a.angle(a.ab,1,a.ac,1),angleB=b.angle(b.ab,1,b.ac,1);
    const lengthA=a.length(a.a,a.b),lengthB=b.length(b.b,b.a);
    const data=input(a,b,[anchor(angleA,angleB,"angle"),anchor(lengthA,lengthB,"length_symbol")]);
    const result=verify(matcher.search(data),data); assert.equal(result.status,"unique");
    assert.equal(result.solution.lengthPairs.get(lengthA),lengthB);
    assert.equal(matcher.search(input(a,b)).status,"unique");
    angleB.directionA=-1; assert.equal(matcher.search(input(a,b,data.anchors)).status,"no_match");
}
// 鏡映された角度の弧は、反転行列と腕の順を同時に照合する。
{
    const a=triangle(),b=triangle(true),aa=a.angle(a.ab,1,a.ac,1),bb=b.angle(b.ac,1,b.ab,1);
    const anchors=[anchor(a.a,b.a),anchor(a.b,b.b),anchor(a.c,b.c),anchor(aa,bb,"angle")];
    const data=input(a,b,anchors,[[-1,0,0,1,0,0],identity]);
    assert.equal(verify(matcher.search(data),data).status,"unique");
}
// 寸法の端点は作成順では決めない。単独の寸法で向きを決められなければ2解を残す。
{
    const a=drawing(),p=a.point(0,0),q=a.point(1,0),la=a.length(p,q);
    const b=drawing(),pp=b.point(0,0),qq=b.point(0,2),lb=b.length(qq,pp);
    const data=input(a,b,[anchor(la,lb,"length_symbol")]),result=verify(matcher.search(data),data);
    assert.equal(result.status,"ambiguous"); assert.equal(result.solutions.length,2);
    assert.equal(matcher.resume(data,{theorem:p,drawing:pp}).status,"unique");
}
// 頂点を通る線の循環順序。4本のうち一部だけを逆転した対応を拒否する。
{
    /**
     * @brief 一つの中心と四本の辺を持つ検証データを生成する。
     * @return 中心点・四つの端点・四本の線を持つ検証用作図。
     */
    function star() {
        const d=drawing(),center=d.point(0,0),tips=[[2,0],[2,1],[0,2],[-1,2]].map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param arg1 列挙したキーと値、または添字と要素の組。
             * @return 取得または生成した値。
             */
            ([x,y])=>d.point(x,y));
        const lines=tips.map(
            /**
             * @brief 各要素を対応する値へ変換する。
             * @param tip コールバックに渡された対象の要素。
             * @return 取得または生成した値。
             */
            tip=>d.line(center,tip)); return {...d,center,tips,lines};
    }
    const a=star(),b=star(),anchors=[anchor(a.center,b.center),...a.tips.map(
        /**
         * @brief リンクやダウンロードに用いるa要素。
         * @param tip コールバックに渡された対象の要素。
         * @param i 処理対象の数値または添字。
         * @return リンクやダウンロードに用いるa要素結果。
         */
        (tip,i)=>anchor(tip,b.tips[i]))];
    assert.equal(matcher.search(input(a,b,anchors)).status,"unique");
    const invalid=[anchor(a.center,b.center),...a.tips.map(
        /**
         * @brief リンクやダウンロードに用いるa要素。
         * @param tip コールバックに渡された対象の要素。
         * @param i 処理対象の数値または添字。
         * @return リンクやダウンロードに用いるa要素結果。
         */
        (tip,i)=>anchor(tip,b.tips[[0,2,1,3][i]]))];
    assert.equal(matcher.search(input(a,b,invalid)).status,"no_match");
}
// 記号も単射。点・線が同じでも記号の対応が違えば相異なる完全解に数える。
{
    const a=drawing(),p=a.point(0,0),q=a.point(1,0); a.length(p,q); a.length(p,q);
    const b=drawing(),pp=b.point(0,0),qq=b.point(1,0); b.length(pp,qq); b.length(pp,qq);
    const data=input(a,b,[anchor(p,pp),anchor(q,qq)]),result=verify(matcher.search(data),data);
    assert.equal(result.status,"ambiguous"); assert.equal(result.solutions.length,2); assert.equal(result.pointRequest,undefined);
    b.env.view.shapes.pop(); assert.equal(matcher.search(input(a,b,data.anchors)).status,"no_match");
}
// 孤立点・非連結成分も探索し、矛盾する入力と失敗を区別する。
{
    const a=drawing(),p=a.point(0,0),q=a.point(2,0),b=drawing(),pp=b.point(0,1),qq=b.point(1,2);
    const data=input(a,b),result=verify(matcher.search(data),data);
    assert.equal(result.status,"ambiguous"); assert.equal(result.solutions.length,2);
    assert.equal(matcher.search(input(a,b,[anchor(p,pp),anchor(q,pp)])).status,"invalid_input");
    assert.equal(matcher.resume(data,{theorem:p,drawing:qq}).status,"unique");
    a.point(3,3); assert.equal(matcher.search(input(a,b)).status,"no_match");
}
// 検索後に結合を変更した古い索引は受け付けない。
{
    const a=triangle(),b=triangle(),data=input(a,b);
    addPointOnLines(b.env,b.c,b.ab);
    assert.equal(matcher.search(data).status,"invalid_input");
}
// 角度の数値や各線の絶対方向が変わっても、結合・腕・順序が同じなら認める。
{
    const a=triangle(),b=triangle(); b.c.position=new Vec2(-4,1); b.ac.calc(); b.bc.calc();
    const aa=a.angle(a.ab,1,a.ac,1),bb=b.angle(b.ab,1,b.ac,1);
    const data=input(a,b,[anchor(a.a,b.a),anchor(aa,bb,"angle")]);
    assert.equal(verify(matcher.search(data),data).status,"unique");
}

// 小さいグラフでは全単射を列挙し、探索で有効な完全解を落としていないことを確認する。
/**
 * @brief 少数の点や直線の全単射候補を列挙し、探索結果との照合に使う。
 * @param sources 対応元の候補の並び。
 * @param targets 対応先の候補の並び。
 * @param pairs 確定済みの一対一対応。
 * @return 取得または生成した値。
 */
function* injections(sources,targets,pairs=[]) {
    if (!sources.length) {yield new Map(pairs); return;}
    for (const target of targets) yield* injections(sources.slice(1),targets.filter(
        /**
         * @brief 抽出条件を満たす要素を判定する。
         * @param x 1番目の比較・演算対象。
         * @return 記載した条件を満たす場合はtrue、それ以外はfalse。
         */
        x=>x!==target),[...pairs,[sources[0],target]]);
}
/**
 * @brief 点と直線のID対応を整列し、解の比較用の文字列表現を返す。
 * @param solution 検査または表示する一つの図形対応の解。
 * @return 解の比較用の文字列表現。
 */
const key = solution => JSON.stringify([solution.pointPairs,solution.linePairs].map(
    /**
     * @brief 各要素を対応する値へ変換する。
     * @param pairs 確定済みの一対一対応。
     * @return 処理対象の要素を並べた配列。
     */
    pairs=>[...pairs].map(
    /**
     * @brief 各要素を対応する値へ変換する。
     * @param arg1 列挙したキーと値、または添字と要素の組。
     * @return 取得または生成した値の配列。
     */
    ([a,b])=>[a.id,b.id]).sort()));
for (let sample=0;sample<8;sample++) {
    const a=drawing(),b=drawing(),pa=[[0,0],[2,0],[0,2]].map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param arg1 列挙したキーと値、または添字と要素の組。
         * @return 取得または生成した値。
         */
        ([x,y])=>a.point(x,y)),pb=[[0,0],[3,0],[0,3],[2,2]].map(
        /**
         * @brief 各要素を対応する値へ変換する。
         * @param arg1 列挙したキーと値、または添字と要素の組。
         * @return 取得または生成した値。
         */
        ([x,y])=>b.point(x,y));
    a.line(pa[0],pa[1]); if(sample&1)a.line(pa[0],pa[2]); if(sample&2)a.line(pa[1],pa[2]);
    b.line(pb[0],pb[1]); b.line(pb[0],pb[2]); b.line(pb[1],pb[2]); if(sample&4)b.line(pb[1],pb[3]);
    const data=input(a,b),expected=new Set();
    for (const pointPairs of injections(data.graphA.points,data.graphB.points)) for (const linePairs of injections(data.graphA.lines,data.graphB.lines)) {
        for(let mask=0;mask<2**linePairs.size;mask++) {
            const solution={pointPairs,linePairs,lineDirections:new Map([...linePairs.keys()].map(
                /**
                 * @brief 各要素を対応する値へ変換する。
                 * @param line 処理対象の直線。
                 * @param i 処理対象の数値または添字。
                 * @return 処理結果を定義された順序で格納した組。
                 */
                (line,i)=>[line,mask&(1<<i)?-1:1])),rayPairs:[],anglePairs:new Map(),lengthPairs:new Map()};
            if(!validateTheoremMatchSolution(data,solution).length){expected.add(key(solution));break;}
        }
    }
    const result=matcher.search(data),actual=result.status==="unique"?[result.solution]:result.status==="ambiguous"?result.solutions:[];
    assert.deepEqual(new Set(actual.map(key)),expected,`brute-force comparison ${sample}`);
}
console.log("PASS: theorem graph matching regression checks");
