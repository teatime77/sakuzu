# Pythonからの作図・定理作成API

`tools/auto_run_api.py` の `AutoRunAPI` は、Playwrightの非同期 `Page` を受け取り、Chromeの画面を操作する。メソッド名は元のAPI案に合わせたcamelCaseである。型と成立条件は [API契約](../app/theorem_collection_api.d.ts) に記載する。Pythonでは各メソッドを `await` し、PNGは `bytes` として受け取る。

## 準備と実行

プロジェクトルートで、Python 3.12の仮想環境とPlaywrightを準備する。アプリのビルドは不要である。この環境には `.venv` とPlaywrightを導入済みであり、以下の導入コマンドは環境を作り直す場合に使用する。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r tools/requirements-autorun.txt
```

既定ではインストール済みのGoogle Chromeを `channel="chrome"` で起動する。このPCでは `C:\Program Files\Google\Chrome\Application\chrome.exe` の存在を確認した。Chrome用にはPlaywright付属のChromiumを追加ダウンロードする必要はない。既存のChromeのタブへ接続する方式ではなく、Playwright専用の新しいブラウザーを起動する。

開発サーバーを起動する。

```powershell
npm.cmd run dev -- --port 5175 --strictPort
```

実行結果を書き込むプロジェクト直下の `tmp/` は、Viteのファイル監視対象から除外しています。Windowsで書込中のJSONなどを監視し、`EBUSY` でサーバーが停止することを避ける設定です。ファイル監視の設定は [Viteのserver.watch](https://vite.dev/config/server-options#server-watch) を使用します。

別の端末から、Chromeの画面を表示して作図を実行する。

```powershell
.\.venv\Scripts\python.exe -m tools.autorun_example --headed
```

この例は空の作図に点を一つ作り、ビューポートのPNGを `tmp/autorun.png` へ保存する。定理は作成・保存しない。`--url` で開発サーバーのURL、`--image` でPNGの出力先を指定できる。`--headed` を省くと画面を開かずに実行する。ブラウザーとページの作成・終了は呼出元が担当し、APIの `dispose()` は登録したイベントだけを解除する。

Playwright付属のChromiumを使う場合だけ、次の準備と指定を行う。

```powershell
.\.venv\Scripts\python.exe -m playwright install chromium
.\.venv\Scripts\python.exe -m tools.autorun_example --headed --browser chromium
```

今回の導入ではパッケージ情報とPythonの構文・importを確認した。PlaywrightのドライバーやChromeを起動する動作確認は実施していない。

## 操作の例

```python
from tools.auto_run_api import AutoRunAPI

api = AutoRunAPI(page, "http://127.0.0.1:5175/plane/index.html?text_lang=jpn&voice_lang=jpn")
await api.reset()
print(await api.getTools())
await api.selectTool("PointBuilder")
await api.click(400, 240)
image = await api.getImage()
print(await api.getState())
# 証明目標の設定と正式な導出を行い、保存候補ができてから呼び出す。
# path = await api.saveTheorem("作成した定理名")
await api.dispose()
```

`reset()` はURLに `autorun=1&mode=edit` を設定してページを開き直し、初期化と教材読込が終わった後で教材グラフを閉じる。図形・目標・途中入力・操作履歴が初期化されるため、未保存の作図は失われる。URLを省略した場合は現在のページURLを使う。定理ファイルの書込中には初期化しない。

`selectTool()` は `PointBuilder`、`LineSegmentBuilder` など、既存ツールの名前で指定する。番号は割り当てず、利用できる名前は `getTools()` で調べる。ツール選択は画面のボタンを経由し、通常と同じ操作履歴を残す。理由・属性・定理入力などの画面が開いている場合は、その入力を終えるか取り消してから別のツールを選ぶ。

`click()` はビューポート左上からのCSSピクセル座標である。`getImage()` は同じビューポートを `scale="css"` で撮影するので、PNGの1ピクセルがクリックの1 CSSピクセルに対応する。スクロール位置・画面サイズを変えた後は座標を取り直す。画面外の領域とブラウザーの枠は撮影しない。canvasだけを撮影する方式ではないため、ツールバーやDOM内の理由・定理ダイアログも含まれる。

`inputText()` はフォーカス中の編集可能な入力欄を置換し、input/changeイベントを送って属性編集へ反映する。文字の追記は、現在の値と組み合わせた文字列を渡す。`pressKey()` は `Enter`、`Escape`、`Control+A` などPlaywrightの表記を使う。DOM内の入力画面と、ブラウザー標準のpromptは扱いが異なる。

標準のprompt/confirmを開く操作では、先に応答を登録する。promptの文字列は既存の `TextPrompt` として通常どおり記録される。

```python
await api.queueDialogResponse("入力する数式")
# 続いて、標準promptを開くツール選択・クリックなどを実行する。
```

`None` は取消である。複数登録した応答は順番に使う。未登録のprompt/confirmと、エラー通知用のalertは自動的に閉じてPythonの例外として報告する。これらの標準ダイアログはページのPNGには含まれない。他のdialogハンドラーや、別のAutoRunAPIを同じPageへ同時に登録しない。

## 完了・入力待ち・失敗

UIの非同期処理は `runUIAction` で追跡する。理由選択・属性画面・対応点の追加指定など、人の次の入力を待つPromiseは `waitForUIInput` で区別する。全体の入力を完了させるまで一操作を待ち続けることはせず、入力画面を表示したところで次の操作を受け付ける。Escapeで閉じた理由・属性画面は、待機中のPromiseも解除する。

各操作は処理の完了または次の入力待ちを待ち、描画フレームの後に状態を再確認する。既定の待機上限は30秒で、コンストラクターの `timeout_ms` で変更できる。操作同士は直列化される。自動操作と同時に手動操作を行わない。

`getState()` は選択ツール、入力待ち、目標の有無、定理保存画面などを返す。保存画面が開いたことだけでは、証明成立や保存成功を保証しない。数学的な不成立や入力検証の結果は画面のメッセージも確認する。未処理のJavaScript例外とalertはPythonへ例外として返す。新しい非同期のUI機能を追加するときも、処理と入力待ちを同じ追跡へ接続する。

## 定理の保存条件

`saveTheorem(name)` は、通常の正式な導出から作られた保存候補に限って保存する。現在の証明目標について既存の主張判定をもう一度行い、完全な操作履歴を保存できることも検査する。ファイルには証明完了時に固定した候補を使う。保存画面を取り消した後や、未証明・未対応の主張を残した状態から候補を作り直す機能はない。

保存先は `public/theorems/名前.json` である。名前には拡張子を含めず、既存のファイル名検証に従う。親フォルダーがない場合は事前に作成する。

教材の自動実行では `AutoRunAPI(page, url, theorem_folder="tmp/autorun/<実行ID>/theorems")` と指定できる。保存と定理一覧の参照先が同じフォルダーになる。親フォルダーはPython側で先に作成する。指定を省略した既存コードの保存先は変わらない。[教材単位のランナー](../automation/README.md)が実行IDとフォルダーを管理する。

```powershell
New-Item -ItemType Directory -Force -Path public/theorems
```

新規保存にはVite開発サーバーのローカルファイルAPIを使う。`If-None-Match: *` を付けたPUTに対し、サーバーは `wx` で排他的に新規作成し、同名ならHTTP 409を返す。存在確認後に通常の書込みを行う方式ではなく、同時保存でも同名を上書きしない。通常画面からの既存の上書き保存はそのまま利用できる。書込処理が成功したHTTP応答の後に相対パスを返し、失敗時は候補を保持する。通信切断時など成功を確認できなかった場合は例外となるため、再実行前に保存先も確認する。

Playwrightの入力・撮影方法は [Page API](https://playwright.dev/python/docs/api/class-page) と [Keyboard API](https://playwright.dev/python/docs/api/class-keyboard) を参照。
