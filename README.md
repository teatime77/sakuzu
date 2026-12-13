# sakuzu

uroaの平面作図機能を独立したViteアプリとしてコピーしたものです。

```powershell
npm install
npm run dev
```

表示されたURLを開くと`plane/index.html?mode=edit`へ進み、最初に教材の関連図を表示します。教材をクリックするとその教材を再生します。「全教材を再生」「全教材を早送り」でJSONの並び順に連続再生し、「停止」で次の教材への進行も止めます。「教材グラフへ戻る」で再生を止めて関連図へ戻れます。

「作図画面へ」では従来の作図、属性編集、Save、Open JSON、Play、Fast forward、Stopを利用できます。日本語が初期値です。`text_lang=eng&voice_lang=eng`などをURLへ指定できます。画像・翻訳・KaTeXのCSSとフォント・Vizはローカルに配信し、CDNやuroaのサーバーへ依存しません。

教材本文は`public/movie/all-kyozai.json`です。このJSONには元のグラフ・セクション・サムネイルが含まれないため、教材名をノードとして表示し、記録された理由の選択と`plane`の既存の対応表から参照の矢印を作ります。各教材の再生完了後、その教材への矢印を実際に使った理由で更新します。矢印は数学的な証明済み状態を表しません。教材・関連図のクラウド読書きや認証は含みません。

```powershell
npm run build
npm run preview
```

`dist/`が静的配信用の成果物です。作図本体と、コピーした既存関数・メソッドの内容は変更していません。依存モジュールでは必要な宣言をコピーし、import/exportだけを整理しました。独立起動と画面接続は`app/main.ts`、ローカル教材とグラフは`app/lessons.ts`、再生の排他と停止は`app/playback-control.ts`が担当します。クラウド教材管理・認証・他アプリの起動は含みません。

既存の作図・推論・操作記録の制限も引き継ぎます。Open JSONは操作オブジェクト形式version 3以降を対象とし、すべての画面編集を保存・再現できるという意味ではありません。

コピー範囲と照合結果は[COPY_REPORT.md](COPY_REPORT.md)、コピーした宣言のハッシュは[copy-manifest.json](copy-manifest.json)を参照してください。もとの仕様資料は`plane/docs/`にあります。
