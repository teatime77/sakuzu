# 作図・定理学習のデータ定義

作成日：2026年12月20日。形式の版：`version = 1`。

[実装計画](ai-geometry-training-plan.md)に従い、作品の保存物は次の4種類に限定する。

```text
作品フォルダー/
    statement.txt
    actions.json
    result.json
    images/
        0000.png
        0001.png
        ...
```

JSONは`actions.json`と`result.json`の2つだけである。型の正本は[geometry_data.d.ts](../automation/contracts/geometry_data.d.ts)。本書は型と説明を定義するもので、実行器・教師用位置APIを実装済みという意味ではない。

## 1. 主張テキストと画像

| 保存物 | 型・形式 | 内容 |
|---|---|---|
| `statement.txt` | UTF-8テキスト | 定理の主張。既知の定理は一文だけでよく、必要な場合だけ条件を補足する |
| `images/*.png` | PNG画像 | 初期状態と各操作後のキャンバス。補助線、点名、数式も含む |

例となる主張：

```text
二等辺三角形の底角は等しい。
```

この例で頂点にA・B・Cの名前を付けたり、前提と証明目標を文章で別に書いたりする必要はない。教師AIが主張を解釈し、二辺の等長を仮定として登録し、二つの底角を証明目標として選ぶ操作を生成する。アプリ内での仮定・目標の指定は必要だが、それは名前を付けずに図形・記号のクリックで行える。特殊な条件や解釈の曖昧さがある場合に限り、テキストを補足する。

登録情報・問題定義・観測・教師ラベル・トレースのための別JSONは作らない。必要な情報は操作データまたは実行結果へ含める。共通Python、ツール番号、UIコントロールの対応はプログラム側で管理する。

## 2. 記法と共通規則

- `T[]`はTの配列、`A | B`はどちらかの型。引用符付きの型は固定文字列を表す。
- 「必須」は省略不可。「省略可」はその項目を持たなくてもよい。
- `null`を許す項目は、その項目を省略せず「対象なし・未取得」を`null`で表す。
- 数値は全て有限数とする。ツール番号・画像寸法は1以上の整数、画像配列の添字は0以上の整数とする。
- 文字列のパスは区切り`/`の相対パスとし、絶対パスや`..`を含めない。
- 操作とクリック対象の座標は、指定ビューの左上を原点とする画像ピクセル。右向きx、下向きy。小数可。
- `ImageView`の座標だけは保存画像全体の左上を原点とする。
- 座標は対象領域内、幅・高さは正の値とする。画像を縮小する場合は教師座標も同じ比率で変換する。
- 定理側と作図側は別のID空間とする。生徒は図形IDではなく画像から位置を予測する。
- 未定義の操作や項目を追加する場合は、共通の契約を更新する。作品ごとに独自の操作を増やさない。

## 3. actions.json

型：`ActionsDocument`。Antigravityなどの教師AIが操作列を作成し、作品フォルダーの`actions.json`へ保存する。共通Pythonはこの保存済みファイルを読み込んで実行し、`result.json`と画像を保存する。

| 項目 | 型 | 必須 | 説明 |
|---|---|---|---|
| `version` | `1` | 必須 | 操作データ形式の版 |
| `name` | `string` | 必須 | 作図・定理の保存名。空文字列、パス、拡張子は不可 |
| `kind` | `"drawing"` または `"theorem"` | 必須 | 通常作図か定理か |
| `actions` | `Action[]` | 必須 | 順序付き操作列。一つ以上 |

作品の前提作図・目標入力も操作列で実行する。これらは教師AIが主張から組み立てるもので、人が前提・目標の別文書や頂点名を用意することを必須にしない。ツール選択とクリックは分け、始点と終点をクリックするたびにツールを選び直さない。操作列が終わったら、共通実行器が完成を検査して結果を保存する。保存用の別操作ファイルは設けない。

### 3.1 Action：操作の種類

`type`で操作を区別し、該当する型の項目だけを持つ。

| `type` | 型 | 内容 |
|---|---|---|
| `select_tool` | `SelectToolAction` | ツール選択 |
| `click` | `ClickAction` | 作図側・定理側のクリック |
| `input_text` | `InputTextAction` | 編集欄への文字入力 |
| `press_key` | `PressKeyAction` | キー入力 |
| `choose_control` | `ChooseControlAction` | 定理開始、理由選択、確定、探索、適用などのUI操作 |
| `open_theorem` | `OpenTheoremAction` | 保存済み定理の選択 |

上下反転・左右反転・回転の操作列は要求しない。異なる向きの図形は認識・照合側で扱う。

### 3.2 SelectToolAction

| 項目 | 型 | 必須 | 説明 |
|---|---|---|---|
| `type` | `"select_tool"` | 必須 | 操作種別 |
| `tool` | `number` | 必須 | 固定ツール番号。1以上の整数。DOM順や画像番号とは別 |

### 3.3 ClickAction

| 項目 | 型 | 必須 | 説明 |
|---|---|---|---|
| `type` | `"click"` | 必須 | 操作種別 |
| `view` | `"drawing"` または `"theorem"` | 必須 | 座標が属するビュー |
| `x` | `number` | 必須 | ビュー左端からの横位置 |
| `y` | `number` | 必須 | ビュー上端からの縦位置 |

`shapeId`による直接選択は入れない。教師APIで正解位置を取得した場合も、生徒が予測した場合も、同じ座標クリックを実行する。

### 3.4 InputTextAction

| 項目 | 型 | 必須 | 説明 |
|---|---|---|---|
| `type` | `"input_text"` | 必須 | 操作種別 |
| `text` | `string` | 必須 | フォーカス中の編集欄を置換する文字列。空文字列も可 |

### 3.5 PressKeyAction

| 項目 | 型 | 必須 | 説明 |
|---|---|---|---|
| `type` | `"press_key"` | 必須 | 操作種別 |
| `key` | `string` | 必須 | Playwright形式。例：Enter、Escape、Tab |

### 3.6 ChooseControlAction

| 項目 | 型 | 必須 | 説明 |
|---|---|---|---|
| `type` | `"choose_control"` | 必須 | 操作種別 |
| `control` | `string` | 必須 | 共通実行器に登録する安定ID。自由なCSSセレクターは不可 |

IDの例は`start_theorem`、`claim_equal_angle`、`claim_equal_length`、`add_claim`、`confirm`、`cancel`、`search_correspondence`、`apply_theorem`。これらの具体的なUI接続と一般規則の理由選択IDは実装時に確定する。追加の設定JSONは作らない。

### 3.7 OpenTheoremAction

| 項目 | 型 | 必須 | 説明 |
|---|---|---|---|
| `type` | `"open_theorem"` | 必須 | 操作種別 |
| `theorem` | `string` | 必須 | `library/`を基準とする定理の作品フォルダー。例：`theorems/geometry/isosceles_base_angles` |

指定先の`result.json`が成功した定理であり、`theorem`が非nullであることを検査して利用する。角・寸法記号の対応はその後のクリックで指定し、必要な場合だけ点を追加指定する。全bindingsを操作データから注入しない。

### 3.8 操作データの例

番号`1`は説明用の仮番号であり、現在の実装に割当て済みという意味ではない。

```json
{
  "version": 1,
  "name": "点の作図",
  "kind": "drawing",
  "actions": [
    {"type": "select_tool", "tool": 1},
    {"type": "click", "view": "drawing", "x": 320, "y": 180}
  ]
}
```

## 4. result.json

型：`ResultDocument`。共通実行器が生成し、ステップ記録・画像参照・必要な教師情報・完成文書を一つにまとめる。

| 項目 | 型 | 必須 | 説明 |
|---|---|---|---|
| `version` | `1` | 必須 | 実行結果形式の版 |
| `name` | `string` | 必須 | `actions.name`と同じ保存名 |
| `kind` | `"drawing"` または `"theorem"` | 必須 | `actions.kind`と同じ作品種別 |
| `status` | `"succeeded"` または `"failed"` | 必須 | 操作と作品の完了確認を含む成否 |
| `error` | `string` または `null` | 必須 | 全体の失敗理由。成功時はnull |
| `images` | `ImageRecord[]` | 必須 | 保存画像。初期画像を先頭に置く。撮影前に失敗した場合は空配列 |
| `steps` | `StepResult[]` | 必須 | 実行を試みた操作と前後画像の対応。未実行なら空配列 |
| `theorem` | `TheoremDocumentJSON` または `null` | 必須 | 検査済みの完成定理。通常作図または未完了ならnull |
| `drawing` | `ShapeDocumentJSON` または `null` | 必須 | 完成した通常作図。定理または未完了ならnull |

定理の成功には既存の主張判定・証明済み候補・完全履歴の検査を通す。結果に定理文書を入れるために判定を省略しない。画像取得や記録に失敗した場合も、その理由を残す。

成功した定理は`theorem`が非nullで`drawing`はnull、成功した通常作図はその逆とする。`error`は成功ならnull、失敗なら空でない理由とする。

### 4.1 StepResult

| 項目 | 型 | 必須 | 説明 |
|---|---|---|---|
| `action` | `Action` | 必須 | 実際に実行を試みた操作。生徒の予測位置を自動補正しない |
| `before` | `number` | 必須 | 操作前画像の`images`内の0始まりの添字 |
| `after` | `number` または `null` | 必須 | 操作後画像の添字。取得できなかった場合はnull |
| `status` | `"succeeded"` または `"failed"` | 必須 | 操作自体の成否。証明全体の成立とは別 |
| `error` | `string` または `null` | 必須 | 操作の失敗理由。成功時はnull |

配列の順序が実行順となる。添字は実在する画像を参照し、成功操作は操作後画像も持つ。成功した操作列では前の`after`を次の`before`に使える。生徒が次の操作を学ぶ入力は`before`の画像である。

各ステップの`error`も成功ならnull、失敗なら空でない理由とする。`after`がnullのステップは成功扱いにしない。

### 4.2 ImageRecord

| 項目 | 型 | 必須 | 説明 |
|---|---|---|---|
| `file` | `string` | 必須 | 作品フォルダー基準のPNG相対パス。例：`images/0000.png` |
| `width` | `number` | 必須 | 画像全体の幅。1以上の整数 |
| `height` | `number` | 必須 | 画像全体の高さ。1以上の整数 |
| `views` | `ImageView[]` | 必須 | drawing領域と、定理適用中はtheorem領域 |
| `targets` | `ClickTarget[]` | 省略可 | 同じ画像に対応する教師用位置・検出ラベル。別ファイルへ出さない |

画像には点名・数式も含める。必要な目標・選択ツール・途中入力などは画像内で見えるようにする。定理適用時は両図を同じPNGへ含めるか合成し、各領域を`views`へ記録する。

### 4.3 ImageView

| 項目 | 型 | 必須 | 説明 |
|---|---|---|---|
| `view` | `"drawing"` または `"theorem"` | 必須 | ビューの種類。同じ画像内で重複不可 |
| `x` | `number` | 必須 | 画像全体の左端からの領域位置 |
| `y` | `number` | 必須 | 画像全体の上端からの領域位置 |
| `width` | `number` | 必須 | 領域の幅 |
| `height` | `number` | 必須 | 領域の高さ |

### 4.4 ClickTarget

教師用APIの位置情報と、必要な場合の画像内の教師ラベルに共通で使う。API利用のために別JSONファイルを作らない。

| 項目 | 型 | 必須 | 説明 |
|---|---|---|---|
| `view` | `"drawing"` または `"theorem"` | 必須 | 対象が属するビュー |
| `id` | `string` | 必須 | そのビュー内の実行時図形ID |
| `kind` | `TargetKind` | 必須 | point、line、angle、length_symbol、triangle、circle、arc、textのいずれか |
| `name` | `string` または `null` | 必須 | 表示名・対象の説明。名前がなければnull |
| `bounds` | `PixelRect` または `null` | 必須 | ビュー内で可視な描画部分の境界。可視部分なしはnull |
| `click_points` | `PixelPoint[]` | 必須 | 通常の選択判定で対象を選べるビュー内座標。選べなければ空配列 |

教師はこの位置を使って通常のクリック操作を生成できる。生徒には正解位置や内部IDを入力として渡さない。表示が変わった後に古い位置を使わず、画像と同じ状態から再取得する。

### 4.5 共通の座標型

| 型・項目 | 型 | 必須 | 説明 |
|---|---|---|---|
| `PixelPoint.x` | `number` | 必須 | 領域左端からの横位置 |
| `PixelPoint.y` | `number` | 必須 | 領域上端からの縦位置 |
| `PixelRect.x` | `number` | 必須 | 矩形左端の位置 |
| `PixelRect.y` | `number` | 必須 | 矩形上端の位置 |
| `PixelRect.width` | `number` | 必須 | 正の幅 |
| `PixelRect.height` | `number` | 必須 | 正の高さ |

### 4.6 実行結果の例

前節の操作列で、ツール選択後にページが閉じられ、クリックに失敗した場合の構造例。成功した定理の内容は、既存型を使って`theorem`へ格納する。

```json
{
  "version": 1,
  "name": "点の作図",
  "kind": "drawing",
  "status": "failed",
  "error": "ページが閉じられ、クリックを実行できませんでした。",
  "images": [
    {
      "file": "images/0000.png", "width": 960, "height": 520,
      "views": [{"view": "drawing", "x": 0, "y": 40, "width": 960, "height": 480}]
    },
    {
      "file": "images/0001.png", "width": 960, "height": 520,
      "views": [{"view": "drawing", "x": 0, "y": 40, "width": 960, "height": 480}]
    }
  ],
  "steps": [
    {
      "action": {"type": "select_tool", "tool": 1},
      "before": 0, "after": 1, "status": "succeeded", "error": null
    },
    {
      "action": {"type": "click", "view": "drawing", "x": 320, "y": 180},
      "before": 1, "after": null, "status": "failed",
      "error": "ページが閉じられ、クリックを実行できませんでした。"
    }
  ],
  "theorem": null,
  "drawing": null
}
```

## 5. 結果内の定理・作図データ

`theorem`には[既存のTheoremDocumentJSON](../plane/ts/theorem/theorem_document.ts)、`drawing`には[既存のShapeDocumentJSON](../plane/ts/shape_json.ts)を入れる。既存のクラス別属性をこの文書で再定義しない。

| 格納先 | 主な項目 | 内容 |
|---|---|---|
| `result.theorem` | `version`、`name`、`operations`、`start` | 完成定理の操作履歴、証明開始図形、主張。内部のversionは既存形式の3 |
| `result.drawing` | `type`、`version`、`roots`、`entities`、`view`、必要なら`math` | 完成した図形の既存形式。typeはsakuzu-shapes、versionは1 |

既存型の全項目の型と説明は上記リンク先を参照する。定理文書を利用する側は`result.status`と`result.kind`を確認して`result.theorem`を読む。このラッパーから取り出す接続は新規実装が必要であり、現在の定理一覧へそのまま渡せるという意味ではない。

定理の単独ファイル、配信用コピー、別の採用履歴ファイルはこの構成の必須保存物にしない。ステップ画像と実行結果を合わせて確認できる形を維持する。
