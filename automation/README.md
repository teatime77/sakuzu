# 教材の自動作成とリグレッション確認

底角定理のPythonプログラムを教材単位の構成へ移した。教材IDは `geometry.isosceles_base_angles`。作図・証明の手順は `cases/geometry/isosceles_base_angles/scenario.py` に一つだけ置き、教材生成とリグレッション確認で共用する。

保存済みの底角定理を使う教材として `geometry.equilateral_triangle_angles`（正三角形の三つの角は等しい）を追加した。

底角定理はユーザーによる実行で全体成功の報告を受けている。今回追加した正三角形の教材については、Pythonプログラム・Chrome・テスト・ビルドを実行していない。

## Geminiによる作図・証明Pythonの生成

Geminiへ渡す説明は [GEMINI_GUIDE.md](GEMINI_GUIDE.md) にまとめた。ガイド・課題・現在のAutoRunAPIとPlaneActionsのソース・見本のPython・ケースの検査条件を、`gemini.py` が文字列としてプロンプトへ組み込む。文書のパスだけをモデルに渡す方式ではない。

最初の課題は `gemini_tasks/equilateral_triangle_angles.json`。登録済みの「正三角形の三つの角は等しい」と同じ前提・目標を満たす `scenario.py` を生成する。依存する底角定理を2回適用し、既存の `checks.py` と0.5 CSSピクセルのラベル許容値をそのまま使う。生成対象は作図手順一つで、新しい定理の登録・検査条件の自動作成は今回の入口に含めていない。

### Colabから生成・実行する

PCで `python -m automation.colab_package` を使って最新のZIPを作り、[gemini_generate.ipynb](gemini_generate.ipynb) をColabで開く。ガイド、課題、応答スキーマ、生成用PythonもZIPへ自動的に含まれる。準備セルの後に利用可能モデルを確認し、生成セルを実行する。既定モデルは、ユーザーの利用可能一覧で確認した `google/gemini-3.8-flash`。利用可能モデルは変わり得るため、ノートブックの一覧に合わせて `MODEL` を指定する。

```python
from automation.gemini import generate_scenario, run_generated

generation = generate_scenario(model_name="google/gemini-3.8-flash")
print(generation.directory)
print(generation.scenario_path.read_text(encoding="utf-8")
      if generation.scenario_path else generation.reason)
```

`google.colab.ai.generate_text()` を1回呼び、入力とモデル応答を保存する。生成候補の状態 `ready` は、JSONの形式・Pythonの構文・`async def run(session, case, artifacts)` の入口を確認できた状態であり、証明成功を意味しない。アプリの対応範囲で扱えない場合は `unsupported` と理由を記録する。応答不正は `invalid_output`、呼出し失敗は `service_error` として記録し、自動でモデルを切り替えたり再試行したりはしない。

候補は通常のPythonモジュールで、実行時にはimport時のコードも動作する。構文確認は実行内容の安全性や数学的な正しさの確認ではない。生成セルでは候補を保存・表示し、別の実行セルで次の関数を呼ぶ。

```python
result = await run_generated(generation.directory, show_images=True)
```

元のケースを上書きせず、依存ケースには既存の手順を使い、対象ケースのscenarioだけを候補へ差し替える。成立条件の検査、保存・再読込、途中画像の表示、要約・HTMLレポートは元のランナーで行う。実行結果の `generated/` に、実際に使った候補、入力プロンプト、モデル応答、課題、生成記録を複製する。`run.json` の `scenario_override` に元の候補パスと実行時のSHA-256を記録する。基準や正式ライブラリへ採用する際、候補が実行後に変わっていたら再実行が必要。

失敗時は、別の生成呼出しで修正候補を作れる。

```python
revised = generate_scenario(
    model_name="google/gemini-3.8-flash",
    previous=generation.directory,
    feedback_run=result.run_dir,
)
```

前回の応答に加え、ケースの失敗段階・例外・不一致の数値・通信警告・最新の図形JSON・実行した候補を渡す。画像は読み込まず、モデルにも送らない。長い警告ログや図形JSONは長さを制限して抜粋する。修正候補の実行は、もう一度別セルで `await run_generated(revised.directory)` と呼ぶ。自動反復は行わない。

### Geminiを呼ばずに入力だけ確認する

PCでも次を実行できる。AI・ブラウザー・生成コードは実行せず、入力ファイルだけを作る。

```powershell
.\.venv\Scripts\python.exe -m automation.gemini
```

`--task` で別の課題JSONを指定できる。課題の `case_id` は既存ケース、`available_theorems` はそのケースの `requires` に合わせる。見本は `reference_cases` の教材IDで指定する。ガイド・実装・検査条件を変更した場合も、その時点の内容を読み直して新しい入力を作る。未登録の定理を作りたい場合は、まずケース・依存関係・成立条件の検査を用意する。

生成記録は上書きせず、毎回次のフォルダーを作る。

```text
tmp/gemini/<生成ID>/
    task.json
    prompt.txt
    generation.json     # 状態、モデル、入力ソースのハッシュ、前回候補・実行の参照
    response.txt        # モデルの元の応答
    response.json       # JSONとして読めた応答
    plan.md             # モデルが提案した証明手順
    scenario.py         # 生成された候補。元の教材は上書きしない
```

生成だけでもノートブックのダウンロードセルから候補一式をZIPで持ち帰れる。実行後の結果ZIPには、HTML・PNG・JSON・定理・ログと `generated/` が含まれる。失敗や未対応では、まだ作成されていないファイルは存在しない。

モデルの呼出し方法は [Google Colab公式サンプル](https://colab.research.google.com/github/googlecolab/colabtools/blob/main/notebooks/Getting_started_with_google_colab_ai.ipynb) に基づく。この追加では、モデル呼出し・生成コード・ノートブック・テスト・ビルドは実行していない。

## Google Colabでの実行

`colab_autorun.ipynb` をColabへアップロードし、CPUランタイムで上から順に実行する。現在のソースを持ち込むため、先にPCのリポジトリールートで次のコマンドを実行する。

```powershell
.\.venv\Scripts\python.exe -m automation.colab_package
```

`tmp/sakuzu-colab.zip` を生成する。作図に必要なソースと `public/` の資材をまとめ、未コミットの変更も含める。`.git`、仮想環境、`node_modules`、過去の実行結果、ドットで始まる設定ファイルは含めない。ZIPの作成先を変える場合は `--output` を指定する。

ノートブックの各セルは、ZIPのアップロード・展開、Node.js 22／npm依存パッケージ／Playwright／Chromium／日本語フォントの導入、教材実行、結果ZIPのダウンロードを行う。ViteとブラウザーはColab内の同じ環境で動作し、PC側の開発サーバーは不要。ビルドも不要。

```python
from automation.colab import run_case, archive_results

result = await run_case("geometry.equilateral_triangle_angles", show_images=True)
```

画像を取得するたびに教材ID・画像名とPNGをセル出力へ追加表示する。`premise`、`proved`、`completed`、正三角形の `first-application` に加え、失敗時に取得できた `error` も表示する。保存済み画像の表示だけで、AIによる解析は行わない。`show_images=False` で画像表示を省略できる。Colabはイベントループが動作中なので、セルでは `asyncio.run()` や `!python` を使わず、上記の `await` で実行する。

実行終了時は既存の端末要約に相当するテキストとHTMLを生成し、起動したViteを停止する。結果は `result.run_dir` に保存する。最後のセルでZIPをダウンロードし、展開後の `index.html` を開けば、HTMLと画像・JSON・ログへのリンクを利用できる。Colabの一時ディスクから結果を持ち帰るため、ランタイム終了前にダウンロードする。

同じランタイムで教材実行セルを繰り返すと別の結果フォルダーへ保存する。ソースZIPを更新するときはランタイムを再起動して、準備からやり直す。ColabのChromiumとWindowsのChromeは別の表示環境として記録する。リグレッション比較にはColabで採用した基準を使う。`run_case(..., mode="regression")` で実行できる。Colabでの実行確認はまだ行っていない。

## 人が実行結果を確認する方法

ランナーの終了時に、教材ごとの結果、作図・証明・保存・図形JSON再読込・検査・基準比較の成否を端末へ表示する。検査に失敗した場合は、対象・期待値・実際の値・差・許容値も表示する。保存に成功して後の検査で失敗した場合も、保存の完了と全体の失敗を分けて表示する。

各実行フォルダーへ `summary.txt` と `report.html` を生成し、過去の実行一覧を `tmp/autorun/index.html` へ保存する。端末に表示された `report.html` をブラウザーで開けば、失敗箇所、検査の詳細、通信エラー、定理JSON・途中のJSON・画像・ログへのリンクを一か所で確認できる。例外の全文と実行環境は折り畳んで表示する。

HTMLに画像を埋め込んで自動表示する処理や、AIで画像を解析する処理はない。HTMLでは画像を必要な場合だけリンクから人が開いて確認する。Colabでは別途、取得時の画像表示を選べる。既存のローカルPythonによる画像差分比較は、regressionモードで引き続き利用できる。

過去の実行結果からも、教材やChromeを再実行せずにレポートだけ生成できる。

```powershell
# 最新の保存済み結果
.\.venv\Scripts\python.exe -m automation.report

# 実行フォルダーを指定
.\.venv\Scripts\python.exe -m automation.report --run tmp/autorun/<実行ID>
```

旧形式の結果に段階別の成否や期待値・実際の値が記録されていない場合は「未記録」と表示する。保存済みの結果を推測で成功へ変更したり、検査を再実行して埋めたりはしない。レポート生成は既存JSONとログの読取り、およびHTML・要約の書込みだけを行う。

## 準備と教材生成

リポジトリールートで依存パッケージを導入する。画像比較にはPillowを使う。

```powershell
.\.venv\Scripts\python.exe -m pip install -r automation/requirements.txt
npm.cmd run dev -- --port 5175 --strictPort
```

別の端末で実行する。既定ではヘッドレス。`--headed` で画面を表示する。

```powershell
.\.venv\Scripts\python.exe -m automation.run --case geometry.isosceles_base_angles --headed
```

`--url`、`--timeout-ms`、一教材の場合は `--name` を指定できる。URLは、このリポジトリーを配信するローカルのVite開発サーバーを指定する。保存先の分離を使うため、変更後のサーバーを使うこと。ビルドは不要。

通常のブラウザーはChrome。Playwright付属のChromiumを使う場合は `--browser chromium` を指定する。Colab用の入口ではChromiumを自動選択する。

## 底角定理を使う正三角形の教材

```powershell
.\.venv\Scripts\python.exe -m automation.run --case geometry.equilateral_triangle_angles --headed
```

依存する底角定理を先に作成・保存し、続いて新しいページで三角形ABCと前提AB=AC、AB=BCを作る。証明目標は「∠ABC=∠BCA かつ ∠BCA=∠CAB」。定理一覧から、この実行で保存した底角定理を選び、次の点の対応を指定して2回適用する。

| 適用 | 定理側A・B・Cに対応する作図側の点 | 導く等式 |
|---|---|---|
| 1回目 | A・B・C | ∠ABC=∠BCA |
| 2回目 | B・C・A | ∠BCA=∠CAB |

定理の選択・点の対応指定・探索・適用は通常のUIを経由する。2回の適用を終えて保存画面が開いたら、「正三角形の三つの角は等しい.json」を実行専用の `theorems/` に保存する。正三角形の座標は描画の初期配置に使い、前提の等長は明示的な拘束として登録する。

定理適用では、図形の `caption` から参照される付属ラベルを表示情報として扱う。単独のテキスト・数式を前提に持つ定理への対応は追加していない。

教材の実行時には、前提と結論に加え、`apply-theorem` の履歴が2回あること、使用した底角定理の開始図形・主張・証明操作と点の対応が保存されていることを検査する。結果は既存の端末要約とHTMLへまとめる。途中画像には `first-application.png` も残す。この教材のプログラムはまだ実行していない。

このコマンドは依存教材を含むため `--name` は使えない。リグレッション確認では `--mode regression` を追加できるが、先に両教材の成功結果を確認し、教材ごとに `automation.baseline` で基準を採用する必要がある。

## 配置と責任

| 配置 | 内容 |
|---|---|
| `common/session.py` | 教材ごとのChromeとPage、画面設定、保存先の接続 |
| `common/plane.py` | 点名、角の選択、図形JSON・画像の取得 |
| `common/checks.py` | 共通のラベル検査とCSSピクセル単位の記録 |
| `common/artifacts.py` | 実行IDと出力、ソースと環境の記録 |
| `common/comparison.py` | ID参照の正規化、構造と画像の比較 |
| `report.py` | 端末要約、HTMLレポート、過去の実行一覧の生成 |
| `colab_autorun.ipynb` | Colab用の準備・途中画像表示・実行・ダウンロードの入口 |
| `colab.py` | ノートブックからawaitで実行、Viteの起動・停止、画像表示と結果ZIPの作成 |
| `colab_package.py` | 現在のソースをColabへアップロードするZIPの作成 |
| `GEMINI_GUIDE.md` | Geminiに読ませる操作契約・証明手順・対応範囲・出力形式 |
| `gemini.py` | 入力作成、モデル呼出し、候補保存、実行結果のフィードバックと候補実行 |
| `gemini_generate.ipynb` | Geminiによる生成・候補表示・実行・ダウンロードのColab入口 |
| `gemini_tasks/*.json` | 教材ID、前提、証明目標、利用できる依存定理、見本 |
| `gemini_response.schema.json` | 生成候補と未対応理由を返すJSONの形式 |
| `cases/.../case.json` | 教材ID、題名、保存名、移行元、依存定理、実装状態 |
| `cases/.../scenario.py` | 教材ごとの前提作図、目標設定、証明操作、保存 |
| `cases/.../checks.py` | 教材ごとの前提・結論・導出履歴、ラベルと再読込の検査 |
| `catalogs/legacy.json` | 既存22教材との対応。現在はID 3だけ実装済み |
| `catalogs/school.json` | 学校数学の分類。現在は底角定理と正三角形の教材を登録 |
| `catalogs/euclid/book_01.json` | 今後対応範囲を確認して登録するための空の一覧 |
| `suites/*.json` | 実行対象のまとまり。底角定理と、それを適用する正三角形の教材 |
| `baselines/<教材ID>/expected.json` | 人が記述する成立条件と比較許容値 |
| `baselines/<教材ID>/baseline.json` 等 | 確認した実行結果を明示的に採用した画像・構造・環境 |

`requires` は教材IDの配列。依存順に実行し、循環・未登録の依存はエラーにする。依存教材が失敗した場合は後続を `blocked` にする。実行する全教材は同じ実行専用定理フォルダーを参照するが、Pageとブラウザーは教材ごとに独立する。前提が足りない定理を成功扱いにする機能はない。

## 実行結果

実行ごとに `tmp/autorun/YYYYMMDD-HHMMSS_UUID/` を新規作成する。日本時間で命名し、既存の実行結果を上書きしない。

```text
tmp/autorun/<実行ID>/
    run.json
    summary.json
    summary.txt
    report.html
    runner.log
    theorems/二等辺三角形の底角は等しい.json
    cases/geometry.isosceles_base_angles/
        result.json
        console.log
        saved-path.txt
        canvas-sizes.json
        structure.json
        shapes/01-premise.json
        shapes/02-auxiliary.json
        shapes/03-congruence.json
        shapes/04-completed.json
        shapes/01-restored.json
        images/premise.png
        images/proved.png
        images/completed.png
        images/error.png          # 失敗した場合、取得できれば保存
        diff/                    # 基準との相違
```

`run.json` は対象、URL、モード、Gitコミット・未コミット差分のハッシュ、自動実行ソースのハッシュ、Python/Playwright/Chromeのバージョンと表示条件を保存する。`result.json` は教材ごとの成否、失敗段階、例外と経過時間、保存パス、検査と基準比較の結果。`summary.json` は全体を集計する。各実行が独立するため、以前のerror.pngが今回の結果へ混ざらない。`console.log` にはブラウザーのメッセージの発生位置と、HTTP 400以上の応答のステータス・メソッド・URL、通信失敗のURLも記録する。

`result.json` の `steps` は段階別の成否、`check_details` は実施した検査の対象・期待値・実際の値・許容値を記録する。途中で失敗しても、それまでの成功と不一致の詳細は要約とHTMLに残る。親フォルダーの `tmp/autorun/index.html` から各実行のレポートを開ける。

ラベルの基準位置は、専用設定 `label_position_tolerance_css_px`（既定0.5）で検査する。各取得時のcanvasのCSS幅・高さを `canvas-sizes.json` へ記録し、図形JSONの表示範囲と合わせて座標差をCSSピクセルへ換算する。X/Yの差から求めた平面上の距離が0.5 CSSピクセル以内なら成功とする。拡大率や表示寸法に応じた判定になり、端末要約・HTMLには座標、ピクセル単位の差・距離・許容値を記録する。

生成した定理は常にこの実行専用の `theorems/` へ保存し、定理一覧も同じフォルダーを参照する。普段の `public/theorems` にある作品は変更しない。既存のAutoRunAPIは、追加の `theorem_folder` を省略すれば従来の保存先を使う。

保存後は図形JSONをOpen JSONで再読込し、属性と参照関係を確認する。これは図形状態の再読込であり、操作履歴の再生や、保存済み証明の独立した再検証ではない。元の操作履歴と目標は保存した定理JSONに保持する。

## 基準の採用とリグレッション

初回の `generate` は教材固有の成立条件と保存・再読込を検査し、過去の画像との比較はしない。`expected.json` の検査は初回から行う。実行結果の `baseline.status` は `not_requested` となる。

生成結果のJSONと画像を確認してから、次のコマンドで基準を採用する。このコマンドはブラウザーを起動しない。

```powershell
.\.venv\Scripts\python.exe -m automation.baseline --run tmp/autorun/<実行ID> --case geometry.isosceles_base_angles
```

成功した教材だけを採用できる。実行後にプログラム・設定が変わっていたら再実行が必要。既存基準を置き換える場合は `--replace` を明示する。`baseline.json`、`structure.json`、`premise.png`、`completed.png` をGitへ登録すると比較基準の履歴が残る。エラー時に基準を自動更新する処理はない。

```powershell
.\.venv\Scripts\python.exe -m automation.run --suite regression --headed
```

`regression` は同じシナリオと成立条件を実行した後、基準のJSON・画像と比較する。基準なし・表示環境違いも失敗として記録する。基準採用時と同じ `--headed` 条件で実行する。Chrome、Playwright、OS、画面サイズ、倍率、言語、タイムゾーンの違いは画像差分の判定前に記録する。

JSONの参照IDは最終図形の順序から対応を作り、参照関係を保持して正規化する。座標は小数7桁で比較する。画像はRGB各成分の差と変更画素の割合で比較し、失敗画像の差分PNGも残す。点名・角・線を比較対象から除外するマスクは使わない。`expected.json` の許容値変更は意図を確認して行う。

```powershell
.\.venv\Scripts\python.exe -m automation.run --suite smoke --headed
.\.venv\Scripts\python.exe -m automation.run --catalog legacy --headed
```

`smoke` の既定モードはgenerate。画像比較する場合は `--mode regression` を追加する。`--catalog legacy` は未移行21教材も `blocked` として記録するため、全体結果は成功にならない。空の原論一覧は実行対象なしとしてエラーにする。終了コードは全件成功0、教材失敗・保留1、指定不備2。

## 正式採用と配信用コピー

確認した成功結果の定理を正式ライブラリへ採用する場合：

```powershell
.\.venv\Scripts\python.exe -m automation.promote --run tmp/autorun/<実行ID> --case geometry.isosceles_base_angles
```

`library/theorems/geometry.isosceles_base_angles.json` へ保存する。`--publish` を指定した場合だけ、配信用の `public/theorems/定理名.json` にも複製する。既存ファイルは `--replace` を明示しなければ上書きしない。画像比較基準の採用と、定理の正式採用は別の操作である。

## 既存プログラム

`tmp/python/create_isosceles_base_angles.py` は新ランナーを呼ぶ互換入口に置き換えた。旧コマンドの `--name`、`--url`、`--headless` は引き続き使える。出力先は実行ごとの `tmp/autorun` になり、旧 `--output` は廃止した。以前の画像・JSON・正式定理は削除していない。API全機能の旧テストプログラムは今回の移行範囲に含めず、`tmp/python/test_auto_run_api.py` に残している。
