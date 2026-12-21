# sakuzu

外部のAIが画面操作で作図集・定理集を作る場合は、[AI向け操作マニュアル](AI_OPERATION_MANUAL.md)を参照してください。

教師AIの操作データ生成と、生徒AIの画像・操作学習に向けた変更案は、[実装計画](docs/ai-geometry-training-plan.md)にまとめています。現行機能、追加する機能、段階ごとの完了条件を区別しています。

作品の保存物は主張テキスト・操作データ・実行結果・キャンバス画像の4種類です。操作データと実行結果の2つのJSONの項目・型・説明は、[JSONデータ定義](docs/ai-geometry-data-format.md)を参照してください。

PythonのPlaywrightから操作する場合は、[AutoRunAPIの使い方](docs/autorun-api.md)を参照してください。作図ツールの選択、クリック・キー・文字入力、画面PNG、証明済み定理の新規保存を提供します。

Google Colabで教材の自動作成と途中画像の表示を行う場合は、[自動実行の手順](automation/README.md#google-colabでの実行)と [Colab用ノートブック](automation/colab_autorun.ipynb)を参照してください。

Geminiに作図・証明用Pythonを生成させる場合は、[Gemini向けガイド](automation/GEMINI_GUIDE.md)、[生成・実行の手順](automation/README.md#geminiによる作図証明pythonの生成)、[生成用ノートブック](automation/gemini_generate.ipynb)を参照してください。

教材単位の作成・実行履歴・リグレッション確認は[自動実行プログラム](automation/README.md)を参照してください。底角定理を移行済みです。

作図画面の「図形JSON保存」でプロパティを保存し、「Open JSON」で復元できます。従来の操作履歴JSONもOpen JSONから読み込めます。プロパティJSONには作図手順がないため、読込後は「図形JSON保存」で再保存します。対応クラスと未対応の構成は[図形JSONの仕様](plane/docs/plane_spec.md#shape-json)を参照してください。

「全教材を再生」「全教材を早送り」では、各教材の再生完了後にメモリ内の図形JSONへ保存し、constructorで復元して再描画してから次へ進みます。未対応要素などで図形JSONの保存・復元に失敗した場合は、教材ID・名前と原因をコンソールへ出力し、次の教材へ進みます。

uroaの平面作図機能を独立したViteアプリとしてコピーしたものです。

```powershell
npm install
npm run dev
```

表示されたURLを開くと`plane/index.html?mode=edit`へ進み、最初に教材の関連図を表示します。教材をクリックするとその教材を再生します。「全教材を再生」「全教材を早送り」でJSONの並び順に連続再生し、「停止」で次の教材への進行も止めます。「教材グラフへ戻る」で再生を止めて関連図へ戻れます。

「作図画面へ」では従来の作図、属性編集、Save、Open JSON、Play、Fast forward、Stopを利用できます。作図画面・教材グラフ・教材再生バーの音声と字幕のアイコンから、それぞれ12言語を選択できます。選択はCookieに保存し、次回も使用します。未選択時は日本語が初期値です。`text_lang=eng&voice_lang=eng`などをURLへ指定すると保存値より優先します。画像・翻訳・KaTeXのCSSとフォント・Vizはローカルに配信し、CDNやuroaのサーバーへ依存しません。

教材本文は`public/movie/all-kyozai.json`です。このJSONには元のグラフ・セクション・サムネイルが含まれないため、教材ごとのアイコンをノードとして表示し、名前をツールチップなどで示します。記録された理由の選択と`plane`の既存の対応表から参照の矢印を作ります。各教材の再生完了後、その教材への矢印を実際に使った理由で更新します。矢印は数学的な証明済み状態を表しません。教材・関連図のクラウド読書きや認証は含みません。

```powershell
npm run build
npm run preview
```

`dist/`が静的配信用の成果物です。独立起動と画面接続は`app/main.ts`、ローカル教材とグラフは`app/lessons.ts`、再生の排他と停止は`app/playback-control.ts`が担当します。クラウド教材管理・認証・他アプリの起動は含みません。

開発サーバー起動中は、`app/local-files.ts`の関数でサーバーPCのファイルを操作できます。

「作図を保存」で名前だけを入力し、定理でない作図も`public/drawings/作図名.json`に保存できます。「作図一覧」で選んで読み込み、編集後に名前を変えて保存できます。同名は上書きします。既存の図形JSON形式を使い、操作履歴は含めません。手順と対応範囲は[名前付き作図の保存と読込](plane/docs/plane_spec.md#drawing-save)を参照してください。保存・一覧には開発サーバーが必要です。

「定理開始」で指定した主張が証明されると、名前だけを入力する保存画面を自動表示します。OKで`public/theorems/定理名.json`に保存します。説明の入力は不要です。保存には開発サーバーが必要です。形式と判定範囲は[定理の判定と保存](plane/docs/plane_spec.md#theorem-save)を参照してください。

「定理一覧」では保存済みの定理を選び、別画面の開始図形と作図中の寸法記号・角度・点をクリックで対応指定できます。定理の画面には上下反転・左右反転と、中央を軸にしたドラッグ回転があります。[定理一覧と対応指定](plane/docs/plane_spec.md#theorem-browser)に操作と対応データを記載しています。

```ts
import { listFiles, readTextFile, writeTextFile } from "./local-files";

const names = await listFiles("tmp");
const text = await readTextFile("tmp/メモ.txt");
await writeTextFile("tmp/保存.txt", text);
```

パスはプロジェクトルート基準の相対パス、またはルート内の絶対パスです。`listFiles`は直下の通常ファイル名だけを名前順で返し、サブフォルダーやシンボリックリンクは含めません。読書きはUTF-8で、保存は新規作成・上書きに対応します。親フォルダーは事前に作成してください。失敗時はPromiseが例外で終了します。`tools/local-files-plugin.ts`がAPIを提供し、ルート外へのアクセスと別オリジンからの要求を拒否します。このAPIは`npm run dev`専用で、ビルド成果物や`npm run preview`では利用できません。

作図の関数・状態は機能ごとに配置しています。推論の判定・生成は`plane/ts/deduction/`の対応するファイル、座標計算は`geometry_math.ts`、属性編集は`property.ts`、履歴表示は`shape_history.ts`、再生制御と再生時の表示は`playback.ts`、操作記録の入力・読込・保存は`operation.ts`にあります。再生・属性・文字表示・ツールは、本体と、下位のクラスからも使う状態・接続・補助処理の`*_context.ts`にまとめています。`bootstrap.ts`の`initializePlaneServices()`で文字表示・属性画面・ツール・関係検索を接続してから、`Plane`を生成します。作図内部のimportは機能のファイルを直接参照し、`index.ts`はアプリ向けの公開APIをまとめます。配置と依存関係は[モジュール配置と組込みAPI](plane/docs/plane_spec.md#modules)を参照してください。

`npm run check:cycles`は、型だけの依存を除いた実行時のimport/exportを解析し、`plane/ts`が関わる循環参照を確認します。`npm run check:cycles -- .`ではプロジェクト全体を対象にします。これはソースの依存解析であり、画面や教材再生の動作確認ではありません。

作図ごとの状態は`Env`に保持します。複数画面を組み込む場合は、それぞれ`new Env()`、`new Plane(env)`、`initPlane(env, plane, root)`で生成し、一つのLayout内へ配置します。図形ID・幾何関係・ツール・編集・再生状態はEnvごとに独立し、キーボードは選択中の画面へ送ります。既存の起動画面は一つのEnvを使います。複数画面の組込例とAPIは[モジュール配置と組込みAPI](plane/docs/plane_spec.md#modules)にあります。閉じるときは`env.dispose()`を呼びます。

既存の作図・推論・操作記録の制限も引き継ぎます。Open JSONは操作オブジェクト形式version 3以降を対象とし、すべての画面編集を保存・再現できるという意味ではありません。

初回コピーの範囲と照合結果は[COPY_REPORT.md](COPY_REPORT.md)、当時の宣言のハッシュは[copy-manifest.json](copy-manifest.json)を参照してください。現行仕様は[統合仕様書](plane/docs/plane_spec.md)にまとめています。
