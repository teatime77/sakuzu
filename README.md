# sakuzu

uroaの平面作図機能を独立したViteアプリとしてコピーしたものです。

```powershell
npm install
npm run dev
```

表示されたURLを開くと`plane/index.html?mode=edit`へ進みます。作図、属性編集、Save、Open JSON、Play、Fast forward、Stopを利用できます。日本語が初期値です。`text_lang=eng&voice_lang=eng`などをURLへ指定できます。画像・翻訳・KaTeXのCSSとフォントはローカルに配信し、CDNやuroaのサーバーへ依存しません。

```powershell
npm run build
npm run preview
```

`dist/`が静的配信用の成果物です。作図本体と、既存関数・メソッドの内容は変更していません。依存モジュールでは必要な宣言をコピーし、import/exportだけを整理しました。独立起動、画面配置、ファイル選択、再生ボタンの接続は`app/main.ts`で追加しています。クラウド教材管理・認証・他アプリの起動は含みません。

既存の作図・推論・操作記録の制限も引き継ぎます。Open JSONは操作オブジェクト形式version 3以降を対象とし、すべての画面編集を保存・再現できるという意味ではありません。

コピー範囲と照合結果は[COPY_REPORT.md](COPY_REPORT.md)、コピーした宣言のハッシュは[copy-manifest.json](copy-manifest.json)を参照してください。もとの仕様資料は`plane/docs/`にあります。
