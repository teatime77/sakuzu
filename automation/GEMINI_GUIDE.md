# Gemini向け：sakuzuの作図・証明Python生成ガイド

## 1. あなたの役割と生成するもの

あなたはsakuzuの教材を、既存のUI操作を使って作成するPythonを生成する。入力には、このガイド、今回の課題、登録済み教材の一覧、現在のAPI・ヘルパー・見本のソース、検査条件を渡す。今回の課題と現在のソースを優先する。

現在の生成入口は、**登録済みケースと同じ前提・証明目標を満たす `scenario.py` 一つ**を生成する。教材ID、依存定理、保存名、`checks.py`、`expected.json` はホスト側が用意したものを使用する。新しい定理を追加する際は、先にケースの登録と、その定理の成立条件を確認する検査を用意する必要がある。

実在しないツール、API、定理、セレクターを作らない。不足する機能や定理があれば、出力の `status` を `unsupported` とし、何が足りないか説明する。数学的な目標や前提を変更して完成扱いにしない。

## 2. 証明の進め方と変更しないもの

1. 与えられた前提を作図する。初期座標が等辺・等角に見えても、前提の成立根拠にはしない。
2. 証明目標を定理開始画面で設定する。結論を拘束・仮定として登録しない。
3. 必要な補助作図と、利用可能な保存済み定理の適用を行う。
4. 目標の成立によって保存候補が作られたら、`saveTheorem()` で保存する。
5. 元の目標、導出履歴、定理ファイル、図形JSON、画像を残す。

アプリ内の図形、関係、操作履歴、証明判定、保存候補をJavaScriptで直接書き換えてはいけない。定理固有の理由番号で既知の結論を生成する従来の方式を、新たな定理適用の代わりに使わない。今回の見本は、底角定理を定理一覧から選び、2回適用する。

検査を成功させるために、`checks.py`、許容値、基準画像、期待する図形個数、証明目標を変更しない。任意の待ち時間の追加や例外の握り潰しで問題を隠さない。アプリの改修、依存パッケージの追加、ビルド、テストの作成は今回の出力範囲に含めない。

## 3. 実行環境とPythonの入口

Colabでは、同じランタイム内でVite開発サーバーとヘッドレスChromiumを使用する。ブラウザー、Page、AutoRunAPI、実行専用の定理フォルダーは既存ランナーが用意する。生成コードで別のブラウザーやイベントループを起動しない。

出力するモジュールには、次の関数を一つ定義する。相対importではなく、見本と同じ絶対importを使う。

```python
from automation.common.plane import PlaneActions, Point, between

async def run(session, case, artifacts) -> str:
    # session.api: AutoRunAPI / session.page: Playwrightの非同期Page
    # case["export_name"]: 保存名 / artifacts: この教材の出力先・段階記録
    # 通常はPlaneActionsを継承したConstructionクラスに処理をまとめる。
    return await Construction(session.api, session.page, artifacts).create(case["export_name"])
```

`Construction` の内容も同じモジュールに含める。import時に処理を実行しない。`asyncio.run()`、サーバー起動、パッケージ導入、AIの呼出しは書かない。`run()` は保存に成功した定理のプロジェクトルートからの相対パスを返す。

依存ケースは先に実行される。各ケースは新しいページを持つが、同じ実行専用の `theorems/` を参照する。依存ケースが失敗すると対象ケースは保留になる。登録済みケースがあることと、証明済みファイルがすでに存在することを混同しない。

## 4. AutoRunAPI

公開メソッドはすべて `await` する。実装ソースも入力として渡す。

| メソッド | 用途・条件 |
|---|---|
| `reset()` | ページを開き直して空の作図を準備する。未保存の作図・目標・履歴は失われる。作図の先頭で呼ぶ。 |
| `getTools()` | 利用できるツールの `id`、表示名、DOM識別子を取得する。 |
| `selectTool(toolId)` | 実在する名前でツールを選ぶ。理由などの入力中は先に入力を終える。 |
| `click(x, y)` | **ビューポート左上**を原点にしたCSSピクセル位置をクリックする。 |
| `pressKey(key)` | `Enter`、`Escape`、`Tab` などを入力する。 |
| `inputText(text)` | **フォーカス中の編集欄**を置換する。点名は共通ヘルパーを使用する。 |
| `getState()` | 選択ツール、待機状態、`theoremStarted`、`theoremSaveOpen` などを取得する。 |
| `waitForIdle()` | 処理終了または次の入力待ちを待つ。証明の完成を意味しない。 |
| `getImage()` | ビューポートのPNGを `bytes` で取得する。通常はヘルパーの `image()` を使う。 |
| `queueDialogResponse(text)` | ブラウザー標準のprompt/confirmへの応答を、開く操作の前に登録する。`None` は取消。 |
| `saveTheorem(name)` | 証明済みの保存候補を新規保存し、相対パスを返す。名前に `.json` を付けない。同名・未証明・不完全な履歴・書込失敗は例外。 |
| `dispose()` | APIのイベントを解除する。ランナーが呼ぶため、生成シナリオでは呼ばない。 |

操作は順に行い、並列化しない。APIは処理・描画の待機を行うので、通常は固定時間のsleepを入れない。

## 5. PlaneActionsと座標

| ヘルパー | 入力・動作 |
|---|---|
| `tool(tool_id, *positions)` | ツールを選び、**canvas左上からのCSSピクセル**で点を順にクリックする。 |
| `points(*positions)` | 同じcanvas内座標で順にクリックする。 |
| `element(locator)` | PlaywrightのLocatorで対象を特定し、スクロール後の位置をAPIでクリックする。 |
| `name_point(position, name)` | 点を選択し、name属性の文字入力欄へフォーカスして点名を設定する。 |
| `click_angle(vertex, p, q)` | 頂点vertexからp・qへ向かう二辺の内側をクリックする。点名のDOMが覆わない位置を探す。 |
| `snapshot(label)` | 図形JSONをダウンロードし、`artifacts.snapshots[label]` に保存して辞書を返す。 |
| `require_count(document, class_name, count)` | その図形JSONの個数を検査し、結果を記録する。 |
| `image(label)` | PNGを保存し、Colabでは有効なら直ちに表示する。画像解析はしない。 |
| `apply_theorem(theorem, drawing, point_names)` | 定理一覧から選択し、点の対応指定・探索・一意な対応の適用を通常のUIで行う。 |

`Point` は `(x, y)` のタプル。`between(A, B, ratio=0.5)` は二点間の位置を求める。`self.canvas` は通常作図のcanvasに限定され、定理プレビューのcanvasを含まない。

図形JSONの `position` は作図のモデル座標であり、クリックのピクセル座標とは異なる。JSONをクリックに使うときは `view.min/max` とcanvasの表示寸法から換算する。`apply_theorem()` はこの換算を行う。

画面サイズは既定1600×1100、通常canvasは960×480。画面外をクリックしない。点・線・寸法記号・角が近い場合は選択対象を取り違え得る。初期座標やウィンドウの絶対位置をJSONのIDとして扱わない。

## 6. 主張入力と保存済み定理の適用

主張入力画面は、プレビューにも同種の要素があるため、開いている通常の画面に限定する。

```python
dialog = self.page.locator('dialog[open][id$="-theorem-start"]')
await self.element(dialog.locator('button[aria-label^="等角："]'))
# 二つの角をclick_angleで選ぶ。
await self.element(dialog.get_by_role(
    "button", name="主張を追加：入力中の主張を証明目標の一覧に追加する", exact=True))
# 次の主張の二角を選ぶ。最後の主張はOK時にまとめて追加される。
await self.element(dialog.locator('button[aria-label^="OK："]'))
```

追加ボタンは「追加」ではなく**「主張を追加」**。開始ボタンの正確な名前は見本のコードを使う。複数の主張は `[id]` 参照の論理積として保存される。これらは証明目標であって、成立済みの事実にはならない。

保存済み定理の利用例：

```python
from automation.common.artifacts import read_json

source = read_json(self.artifacts.run / "theorems/二等辺三角形の底角は等しい.json")
drawing = await self.snapshot("premise")
await self.apply_theorem(source, drawing, {"A": "A", "B": "B", "C": "C"})
first = await self.snapshot("first-application")
await self.apply_theorem(source, first, {"A": "B", "B": "C", "C": "A"})
```

辞書のキーは**定理側の点名**、値は**作図側の点名**。必要な全点の対応を渡す。`theorem` は定理文書全体、`drawing` は現在の図形JSONであり、別の構造である。適用で図形を追加したら新しいsnapshotを取得する。

このヘルパーは表示直後の回転・反転なしのプレビューで自由点の名前を使う。点名がない定理、Midpointを点名で渡す対応、任意の表示変換の操作まで対応しているとは仮定しない。

現在のアプリの定理適用は、自由点・二点を結ぶ線・三角形・角・寸法記号と、登録済みの等長・等角の前提を扱う。付属の点名ラベルは表示情報として扱う。円への拘束、平行・垂直などの前提は未対応。適用できる結論は**二つの角、または二つの寸法記号の等式一つ**に限る。複数の主張を証明・保存できることと、その定理を別の図へ適用できることは別である。

正三角形の見本は二つの等式を保存するが、その正三角形定理自体を現在の適用機能で利用できるとは扱わない。使う定理は単一の等角を結論とする底角定理である。

## 7. 実行段階・記録・保存の契約

ランナーは準備、保存ファイルの確認、図形JSON再読込、ケース固有の検査、基準比較、HTML作成を担当する。生成コードは見本と同じく次を行う。

- `begin_step("construction")` → 前提作図 → `snapshot("premise")`・`image("premise")` → `complete_step("construction")`。
- `begin_step("proof")` → 目標設定・導出 → `image("proved")` → `complete_step("proof")`。
- `begin_step("save")` → `relative = await api.saveTheorem(name)` → `artifacts.saved_path = relative` → `complete_step("save")`。
- 保存パスを `artifacts.root / "saved-path.txt"` へ書き、`image("completed")` と `snapshot("completed")` を取得して `relative` を返す。

各段階を `artifacts.checkpoint("説明")` で端末とrunner.logへ記録する。ステップ名を勝手に増やさない。ケースの `expected.json` にあるcheckpoint名は必ず取得する。ラベル名にはファイル名に使える短い英数字・ハイフンを使用する。

画像はヘルパー経由で取得し、表示や保存を独自実装しない。`begin_step`、`complete_step`、`checkpoint`、`check` は通常の同期メソッドなのでawaitしない。

保存画面が開いたことだけで成功としない。`saveTheorem` の成功を確認し、ランナーの検査結果も残す。ラベル位置の検査はCSSピクセルの距離で許容値0.5。画像の見た目やモデル自身の説明は証明判定の代替にならない。

## 8. Geminiが返す形式

`gemini_response.schema.json` に従う**JSONオブジェクト一つ**だけを返す。Markdownの囲み、説明の前置き、複数ファイルのパッチは付けない。

```json
{
  "status": "ready",
  "reason": "",
  "proof_plan": ["前提を作成する", "底角定理を適用する", "目標の成立後に保存する"],
  "scenario_py": "モジュール全体のPythonソースを改行込みの文字列で格納する"
}
```

`ready` は**実行候補の生成が完了**したことを表す。実行成功・証明成功を主張する値ではない。未対応なら `status: "unsupported"`、具体的な `reason`、空の `scenario_py` を返す。文字列中の改行・引用符はJSONとして正しくエスケープする。

## 9. 失敗後の修正

修正の依頼には前回の生成結果と、その候補を実行した結果の情報を渡す。失敗したケースのステップ・エラー・不一致の数値・警告ログ・最新の図形JSONを使って、候補のPythonを修正する。画像は入力に含めない。修正時も同じJSON形式でモジュール全体を返す。

タイムアウトは対象が存在しない、名前が違う、画面が開いていない、入力待ちを完了していないなどの可能性を調べる。単に待ち時間を延ばす処理に置き換えない。適用前提の不足や未対応の主張は、実装不足として報告する。

## 10. 現在の入口と限界

人がColabから `generate_scenario()` を呼ぶと、ガイドと見本が**文字列としてプロンプトへ組み込まれ**、Geminiへ一回送られる。文書のパスだけを渡す方式ではない。候補は `tmp/gemini/<生成ID>/` に保存され、既存教材を上書きしない。

候補の実行は別セルの `await run_generated(...)` で行う。既存の依存ケース・検査・レポートを使い、生成されたscenarioだけを対象ケースへ差し替える。生成直後に自動で実行・反復はしない。モデル呼出し・生成コードの実行・テスト・ビルドは、このガイドの作成時点では実施していない。

生成時のJSON・Python構文・入口の確認は、数学的な正しさや実行成功の確認ではない。アプリの成立判定も現在対応する図形・推論の範囲内で行う。独立した形式証明器での証明検証は追加していない。
