# 作図モジュールの配置と依存関係

2026年12月14日。Viteで利用するES modulesを維持し、処理と状態を機能ごとに配置した。

`all_functions.ts`、`factories.ts`、`inference.ts`、`type_guards.ts`は廃止した。関数の本体と型判定は、担当する機能のファイルへ移動した。内部のファイルから公開APIの`index.ts`を読み込まず、必要な機能を直接importする。

関連する小さなファイルは機能単位で統合している。再生・属性・文字表示・ツールは、本体と、下位のクラスからも参照する`*_context.ts`の2ファイルを基本とする。状態や接続口を本体へ統合すると、例えば`tool.ts`→`property.ts`→`tool.ts`のように依存が循環するため、この境界は残す。

## 機能の配置

| 機能 | フォルダ / ファイル |
|---|---|
| 公開API・初期化配線 | `index.ts`、`bootstrap.ts` |
| 基盤・環境・定数・基底・2D数学 | `core/`（`env.ts`、`enums.ts`、`display_settings.ts`、`json.ts`、`matrix.ts`、`geometry_math.ts`） |
| 幾何関係・同値類ストア・変更履歴 | `relations/`（`relations.ts`、`equivalence_store.ts`、`relation_history.ts`） |
| 図形・派生図形・寸法記号・記述・制約・場合分け | `entities/`（`shape.ts`、`geometry.ts`、`dimension_symbol.ts`、`statement.ts`、`constraint.ts`、`case_tree.ts`） |
| 疑似数式・量代数推論（生成・代数消去・描画・理由説明） | `deduction/`（`pseudo_equation.ts`、`pseudo_equation_deduction.ts`、`pseudo_equation_render.ts`、`algebra_deduction.ts`、`reasons.ts`） |
| 幾何述語レジストリ・定理照合/適用・証明目標評価・依存グラフ剪定 | `theorem/`（`predicate_types.ts`、`entity_mapping.ts`、`predicates.ts`、`theorem_matching.ts`、`theorem_apply.ts`、`theorem_goal.ts`、`proof_pruner.ts`） |
| 不変性質発見・ランダム幾何問題生成 | `discovery/`（`property_discovery.ts`、`random_problem_generator.ts`） |
| 操作記録・再生・ツール・理由選択ダイアログ | `interaction/`（`operation.ts`、`playback_context.ts`、`playback.ts`、`tool_context.ts`、`tool.ts`、`selection_dialog.ts`） |
| Canvas描画ビュー・画面部品・属性/履歴パネル | `ui/`（`view.ts`、`plane_ui.ts`、`property_context.ts`、`property.ts`、`shape_history.ts`） |
| AI専用ワークスペース描画・ターゲット変換・ヒント | `ai/`（`ai_render.ts`、`ai_target_map.ts`、`ai_workspace.ts`） |

型判定関数は対象のクラスと同じファイルにある。例えば`isAngle()`は`entities/dimension_symbol.ts`、`isToolSelection()`は`interaction/operation.ts`、`isPseudoEquationBuilder()`は`interaction/tool.ts`からimportする。

## 状態の配置

| 状態 | 所有するファイル |
|---|---|
| 図形IDの対応表 | `Env.idMap` |
| 識別子・図形の依存順序・色の採番 | `Env.entity`（`EntityState`のインスタンス） |
| 画面・表示半径・途中の点 | `Env.view`、`Env.plane`、`Env.pointRadius`、`Env.angleRadius`、`Env.tempPoints` |
| 現在のツール・選択補助 | `Env.tool` |
| 再生状態・位置・操作列 | `Env.playback`、`Env.playMode` |
| 文字・属性編集・ドラッグ中の対象 | `Env.textBlockEvent`、`Env.property`、`Env.usedPropertyNames`、`Env.capturedShape` |
| 幾何関係の集合と対応表 | `Env.relations`（`Relations`のインスタンス） |
| 理由の使用記録 | `Env.usedReasons` |
| 入力対象・音声を伴う再生の対象 | `Sys.activeEnv`、`Sys.playbackEnv` |
| 共通の線幅・色・記号の初期設定 | `display_settings.ts` |

`ViewState`は廃止した。`Widget`、図形、操作記録、Builder、Selectorは所属する`Env`を保持する。状態を使う関数は第1引数でEnvを受け取り、描画・登録・検索・操作再生ではそのEnvだけを参照する。`Sys.activeEnv`はキーボードの入力先を選ぶために使い、図形や再生処理の所有先を決めるためには使わない。

`MySet`、`MyArray`、`MyMap`もEnvを受け取り、変更を所属EnvのViewの`relationLogs`へ記録する。入れ子の関係集合にも同じEnvを渡す。作図Aと作図Bで同じ図形IDを使っても、ID検索と幾何関係はそれぞれ独立する。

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

図形の生成は`new Point(env, {position: new Vec2(x, y)})`のように行う。操作履歴のAPIも`loadOperationsJSON(env, data)`、`getOperationsText(env)`、`playBack(env, mode)`のように対象Envを明示する。JSONにEnvやDOMの接頭辞は含めず、操作履歴はversion 4形式（公理・定理適用と`AlgebraBuilder`）を採用する。図形のプロパティJSONによる復元はまだ追加していない。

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
