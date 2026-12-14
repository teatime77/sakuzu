# 作図モジュールの配置と依存関係

2026年12月14日。Viteで利用するES modulesを維持し、処理と状態を機能ごとに配置した。

`all_functions.ts`、`factories.ts`、`inference.ts`、`type_guards.ts`は廃止した。関数の本体と型判定は、担当する機能のファイルへ移動した。内部のファイルから公開APIの`index.ts`を読み込まず、必要な機能を直接importする。

## 機能の配置

| 機能 | ファイル |
|---|---|
| 図形とその生成・型判定 | `shape.ts` |
| 座標・角度の計算 | `geometry_math.ts`、`geometry_order.ts` |
| 現在の画面を使う座標変換と描画補助 | `canvas_coordinates.ts` |
| 幾何関係の登録・検索・補角の登録 | `relations.ts` |
| 関係の変更記録とundo/redo用コレクション | `relation_history.ts` |
| 制約、角と長さの表示記号 | `constraint.ts`、`dimension_symbol.ts` |
| 推論結果と、その条件判定・生成 | 対応する`deduction/*.ts` |
| 推論理由の説明・画像・教材参照 | `deduction/reasons.ts` |
| 数式を持つ要素の共通型と表示文字の生成 | `equation_text.ts` |
| 文字の表示・編集イベント | `json.ts`、`text_block_controller.ts`、`text_block_dom.ts` |
| 属性部品・setter呼び出し・属性画面 | `property.ts`、`property_access.ts`、`property_panel.ts` |
| 作図履歴の表示と選択 | `shape_history.ts` |
| ツール本体・選択・解除・リセット | `tool.ts` |
| 使用するツールと図形クラスの一覧 | `tool_catalog.ts` |
| 登録済みツールの検索とボタン生成 | `tool_registry.ts` |
| 理由の選択と文字入力の記録・再生 | `selection_dialog.ts`、`operation_input.ts` |
| 操作記録の読込・保存・再生 | `operation*.ts`、`playback.ts` |
| 再生時の表示・ポインター・待機 | `playback_presentation.ts`、`playback_pointer.ts`、`playback_timing.ts` |
| 理由と補助図形の読み上げ・強調 | `narration.ts` |
| 画面の構成・起動・イベント接続 | `plane_ui.ts`、`bootstrap.ts` |

型判定関数は対象のクラスと同じファイルにある。例えば`isAngle()`は`dimension_symbol.ts`、`isToolSelection()`は`operation.ts`、`isExprTransformBuilder()`は`tool.ts`からimportする。

## 状態の配置

| 状態 | 所有するファイル |
|---|---|
| 識別子・クラス別連番・図形の依存順序 | `entity_state.ts` |
| 現在の画面・表示半径・途中の点 | `view_state.ts` |
| 現在のツール・選択補助 | `tool_state.ts` |
| 再生中かどうか・再生位置・操作列 | `playback_state.ts` |
| 線幅・強調色・角や長さの記号設定 | `display_settings.ts` |
| 属性選択部品への接続 | `property_services.ts` |
| 幾何関係の集合と対応表 | `relations.ts` |
| 理由の使用記録 | `deduction/reasons.ts` |

状態の初期値と利用時の更新処理は維持している。`MySet`、`MyArray`、`MyMap`は変更を現在の画面の`relationLogs`へ記録するため、汎用コレクションではなく関係の変更履歴として扱う。

## 起動と機能間の接続

アプリは`initializePlaneServices()`を呼び、続いて`Plane`を生成し、レイアウト設定後に`initPlane()`を呼ぶ。`app/main.ts`に呼び出し例がある。`index.ts`をimportしただけでは接続処理を実行しない。

`bootstrap.ts`は次の接続を担当する。

- `tool_catalog.ts`のクラス一覧を`tool_registry.ts`へ登録する。
- `TextBlock`から文字の編集・内容取得へ接続する`textBlockServices`を登録する。
- ツールと履歴から属性表示へ接続する`propertyServices`を登録する。
- 履歴の選択からツール切り替えへ接続する`toolActions`を登録する。
- 関係検索に必要な三つの型判定を`relations.ts`へ登録する。

これらの接続は、基底クラスや関係の保管処理が派生クラス・画面全体を実行時にimportする循環を避けるために残す。通常の図形生成・推論・型判定は直接呼び出し、全機能を集めたサービス一覧を作らない。

`ViewState`などの状態ファイルで上位クラスの型が必要な場合は`import type`を使う。座標計算やsetter呼び出しのような補助処理から、画面全体や属性編集部品を読み込まない。

## 依存関係の確認

```powershell
npm run typecheck
npm run check:cycles
npm run build
```

`tools/check-module-cycles.mjs`はTypeScriptの出力から型だけの依存を除き、実行時の静的なimport/exportを解析する。既定では`plane/ts`が関わる循環を報告する。動的importや画面操作を実行するツールではない。

`npm run check:cycles -- .`でプロジェクト全体を調べられる。作図以外では、従来からある`parser/ts/lex.ts`と`parser/ts/parser.ts`の相互参照が報告される。この整理ではparserを変更していない。

クラス名・ツール名は操作記録や画像の対応に使われるため維持する。既存の作図・推論・保存形式の制限も引き継ぐ。コピー時のハッシュや検証記録は当時の記録であり、今回の配置変更後のファイルとの一致を示すものではない。
