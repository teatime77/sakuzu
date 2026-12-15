# 作図モジュールの配置と依存関係

2026年12月14日。Viteで利用するES modulesを維持し、処理と状態を機能ごとに配置した。

`all_functions.ts`、`factories.ts`、`inference.ts`、`type_guards.ts`は廃止した。関数の本体と型判定は、担当する機能のファイルへ移動した。内部のファイルから公開APIの`index.ts`を読み込まず、必要な機能を直接importする。

関連する小さなファイルは機能単位で統合している。再生・属性・文字表示・ツールは、本体と、下位のクラスからも参照する`*_context.ts`の2ファイルを基本とする。状態や接続口を本体へ統合すると、例えば`tool.ts`→`property.ts`→`tool.ts`のように依存が循環するため、この境界は残す。

## 機能の配置

| 機能 | ファイル |
|---|---|
| 図形とその生成・型判定 | `shape.ts` |
| 座標・角度の計算 | `geometry_math.ts`、`geometry_order.ts` |
| 所属Envの画面を使う座標変換と描画補助 | `canvas_coordinates.ts` |
| 幾何関係の登録・検索・補角の登録 | `relations.ts` |
| 関係の変更記録とundo/redo用コレクション | `relation_history.ts` |
| 制約、角と長さの表示記号 | `constraint.ts`、`dimension_symbol.ts` |
| 推論結果と、その条件判定・生成 | 対応する`deduction/*.ts` |
| 推論理由の説明・画像・教材参照 | `deduction/reasons.ts` |
| 数式を持つ要素の共通型と表示文字の生成 | `equation_text.ts` |
| 文字・数式の要素と編集イベント | `json.ts`、`text_block.ts` |
| 文字表示の接続口・DOM・スタイル | `text_block_context.ts` |
| 属性の編集部品・属性表示・編集ダイアログ | `property.ts` |
| 属性の状態・接続口・setter呼び出し | `property_context.ts` |
| 作図履歴の表示と選択 | `shape_history.ts` |
| ツール本体・選択・解除・リセット・クラス一覧 | `tool.ts` |
| ツールの状態・検索・選択ボタン・履歴からの接続 | `tool_context.ts` |
| 推論理由の選択 | `selection_dialog.ts` |
| 操作記録の形式・文字入力・JSON読込・保存 | `operation.ts` |
| 図形のプロパティJSON型 | `shape_json.ts` |
| プロパティJSONの保存・constructorによる復元 | `shape_storage.ts` |
| 定理開始の入力・作図と主張のメモリ内保存 | `theorem/theorem_start.ts` |
| 定理の主張の論理式と[id]参照の解釈 | `theorem/theorem_formula.ts` |
| 定理の成立判定・根拠の照合 | `theorem/theorem_checker.ts` |
| 定理JSONの形式・ファイル名検証・保存 | `theorem/theorem_document.ts` |
| 定理保存画面・自動表示・保存の制御 | `theorem/theorem_save.ts` |
| 定理一覧と保存済みJSONの検証・読込 | `theorem/theorem_library.ts` |
| 定理側と作図側のクリック対応・選択ツール | `theorem/theorem_correspondence.ts` |
| 定理の別画面表示・反転・回転 | `theorem/theorem_preview.ts` |
| 定理一覧画面と対応指定の制御 | `theorem/theorem_browser.ts` |
| 定理照合用の結合索引・順序比較・制約伝播・探索・結果表示 | `theorem/theorem_graph_matching.ts` |
| 操作記録の再生と要素の読み上げ・強調 | `playback.ts` |
| 再生状態・ポインター・待機 | `playback_context.ts` |
| 作図ごとの環境と、入力・再生対象の管理 | `env.ts` |
| 作図ごとの再生速度と音声サービスへの接続 | `play_mode.ts` |
| 理由と補助図形の読み上げ・強調 | `narration.ts` |
| 画面の構成・起動・イベント接続 | `plane_ui.ts`、`bootstrap.ts` |

型判定関数は対象のクラスと同じファイルにある。例えば`isAngle()`は`dimension_symbol.ts`、`isToolSelection()`は`operation.ts`、`isExprTransformBuilder()`は`tool.ts`からimportする。

## 状態の配置

| 状態 | 所有するファイル |
|---|---|
| 図形IDの対応表 | `Env.idMap` |
| 識別子・図形の依存順序・色の採番 | `Env.entity`（`EntityState`のインスタンス） |
| 画面・表示半径・途中の点 | `Env.view`、`Env.plane`、`Env.pointRadius`、`Env.angleRadius`、`Env.tempPoints` |
| 現在のツール・選択補助 | `Env.tool`、各Selectorのインスタンス |
| 再生状態・位置・操作列 | `Env.playback`、`Env.playMode` |
| 文字・属性編集・ドラッグ中の対象 | `Env.textBlockEvent`、`Env.property`、`Env.usedPropertyNames`、`Env.capturedShape` |
| 幾何関係の集合と対応表 | `Env.relations`（`Relations`のインスタンス） |
| 理由の使用記録 | `Env.usedReasons` |
| 定理開始の入力と確定データ | `Env.theoremStart` |
| 名前付き作図の次回保存名 | `Env.drawingName` |
| 定理の成立判定と保存画面 | `Env.theoremSave` |
| 定理一覧と現在の対応指定 | `Env.theoremBrowser`、`Env.theoremCorrespondence` |
| 読取専用画面とポインターの逆変換 | `Env.readOnly`、`Env.canvasPixelFromEvent` |
| 入力対象・音声を伴う再生の対象 | `Sys.activeEnv`、`Sys.playbackEnv` |
| 共通の線幅・色・記号の初期設定 | `display_settings.ts` |

`ViewState`は廃止した。`Widget`、図形、操作記録、Builder、Selectorは所属する`Env`を保持する。状態を使う関数は第1引数でEnvを受け取り、描画・登録・検索・操作再生ではそのEnvだけを参照する。`Sys.activeEnv`はキーボードの入力先を選ぶために使い、図形や再生処理の所有先を決めるためには使わない。

`MySet`、`MyArray`、`MyMap`もEnvを受け取り、変更を所属EnvのViewの`relationLogs`へ記録する。入れ子の関係集合にも同じEnvを渡す。作図Aと作図Bで同じ図形IDを使っても、ID検索と幾何関係はそれぞれ独立する。

Undoは対象の関係ログを逆順に取り消し、Redoは正順に再適用する。全Undoでもコレクションを初期化せず、ログの参照先を維持する。新しい操作または図形を追加した場合はRedoの履歴を破棄する。作図の消去・読込では従来どおり関係を初期化する。

`createTheoremMatchingGraph(env)`は現在の作図に含まれる点・線・角度・寸法記号を取り出し、登録済みの点と線の結合を読み取り専用の索引へコピーする。交点や2点を通る線は候補一覧として返し、数値座標から図形を生成しない。索引は取得後の変更に追従しないため、作図の変更後は作り直す。

`TheoremBrowserController.captureMatchingDisplay()`は両画面のモデル座標から表示座標への変換と、クリックで指定した事前対応を固定する。定理側はCSSによる反転・回転・倍率と画面中央まわりの平行移動も含む。返り値の`isCurrent()`は表示・事前対応・選択中の定理の変更を確認するもので、図形モデルの変更は検査しない。

`TheoremGraphMatcher.search(input)`は点・線の結合と順序を固定点まで伝播し、残る候補をバックトラックで探索する。角度・寸法記号の指定がない部分は構成要素を一組として候補を作り、これらの記号にも単射を要求する。相異なる完全解だけを最終検査に通し、`invalid_input`・`no_match`・`unique`・`ambiguous`を返す。図形の数値上の長さ・角度の一致を証明に用いず、既存の関係や操作履歴を変更しない。

定理ポップアップの「対応を探索」から`searchGraph()`を実行する。複数解があれば共通の点・線の対応を同じ色で表示し、対応先が異なる点の追加指定を待つ。候補点は、仮指定と制約伝播で新たに確定する図形数の平均を比較して選ぶ。Escで追加指定を取り消せる。点が全解で共通なら点指定では解消できないことを表示する。反転・回転・ホイール・リサイズ・事前対応の変更・画面終了では結果と待機を取り消す。結合グラフの対応が一意に決まっても、定理の前提の証明や主張の適用は別処理であり、この探索では証明済みにしない。

型判定の接続、ツールのクラス一覧、理由・画像・教材の対応表は共有する。ツールボタンの作成では一覧へ追記せず、その画面に必要な一覧を取得する。

## 起動と機能間の接続

アプリは`initializePlaneServices()`を一度呼び、作図ごとに`new Env()`と`new Plane(env)`を生成する。レイアウト設定後に`initPlane(env, plane, root)`を呼ぶ。rootはその作図の画面部品だけを含むGridとする。`app/main.ts`に単一画面の呼び出し例がある。`index.ts`をimportしただけでは接続処理を実行しない。

複数画面を表示するときも、`Layout.initLayout()`は一度呼び、各作図のGridを共通のLayout内へ並べる。例:

```ts
import { $grid, Layout } from "@layout";
import { Env, Plane, initializePlaneServices, initPlane } from "@plane";

initializePlaneServices();
function makePane() {
    const env = new Env();
    const plane = new Plane(env);
    const root = $grid({
        rows: "36px 720px 96px",
        children: [
            plane.menu_block,
            $grid({
                columns: "80px 960px 44px 300px",
                children: [
                    plane.tool_block,
                    $grid({rows: "480px 240px", children: [plane.canvas_block, plane.text_block]}),
                    plane.shapes_block,
                    plane.property_block,
                ],
            }),
            plane.narration_box,
        ],
    });
    return {env, plane, root};
}
const drawing = makePane();
const theorem = makePane();
Layout.initLayout($grid({columns: "1384px 1384px", children: [drawing.root, theorem.root]}));
await initPlane(drawing.env, drawing.plane, drawing.root);
await initPlane(theorem.env, theorem.plane, theorem.root);
```

図形の生成は`new Point(env, {position: new Vec2(x, y)})`のように行う。操作履歴のAPIも`loadOperationsJSON(env, data)`、`getOperationsText(env)`、`playBack(env, mode)`のように対象Envを明示する。JSONにEnvやDOMの接頭辞は含めず、操作履歴のversion 3形式は維持する。

プロパティJSONは`getShapeDocument(env)`または`getShapesText(env)`で保存し、`loadShapesJSON(env, data)`で復元する。constructorは変更せず、読込側で参照解決・生成順序・所有要素のID・関係登録を扱う。対応範囲は[shape-json.md](shape-json.md)を参照する。読込後は`Env.operationHistoryComplete`をfalseにし、不完全な操作履歴の保存・再生を拒否する。

DOMのIDは`env.domId()`で作図ごとの接頭辞を付ける。ラベル削除・属性画面の検索はその画面内に限定する。各Envはダイアログの表示先、案内表示、再生ポインターを持つ。音声の字幕出力先と再生速度も生成時にEnvへ固定する。音声を伴う操作再生は一度に一つとし、他のEnvでの再生開始は拒否する。

画面を閉じるときは`env.dispose()`を呼ぶ。対象Viewのイベントと描画ループ、待機中のダイアログ入力、案内のタイマー、所有するDOMを片付ける。別のEnvのID・関係集合・図形は変更しない。

`bootstrap.ts`は次の接続を担当する。

- `tool.ts`のクラス一覧を`tool_context.ts`へ登録する。
- `TextBlock`から文字の編集・内容取得へ接続する`textBlockServices`を登録する。
- ツールと履歴から属性表示へ接続する`propertyServices`を登録する。
- 履歴の選択からツール切り替えへ接続する`toolActions`を登録する。
- 関係検索に必要な型判定を`relations.ts`へ登録する。

これらの接続は、基底クラスや関係の保管処理が派生クラス・画面全体を実行時にimportする循環を避けるために残す。通常の図形生成・推論・型判定は直接呼び出し、全機能を集めたサービス一覧を作らない。

Envの型だけが必要な箇所では`import type { Env }`を使う。`*_context.ts`の共有サービスも呼出元のEnvを引数に受け取る。座標計算やsetter呼び出しのような補助処理から、画面全体や属性編集部品を読み込まない。

## 依存関係の確認

```powershell
npm run typecheck
npm run check:cycles
npm run build
```

`tools/check-module-cycles.mjs`はTypeScriptの出力から型だけの依存を除き、実行時の静的なimport/exportを解析する。既定では`plane/ts`が関わる循環を報告する。動的importや画面操作を実行するツールではない。

`npm run check:cycles -- .`でプロジェクト全体を調べられる。作図以外では、従来からある`parser/ts/lex.ts`と`parser/ts/parser.ts`の相互参照が報告される。この整理ではparserを変更していない。

クラス名・ツール名は操作記録や画像の対応に使われるため維持する。既存の作図・推論・保存形式の制限も引き継ぐ。コピー時のハッシュや検証記録は当時の記録であり、今回の配置変更後のファイルとの一致を示すものではない。
