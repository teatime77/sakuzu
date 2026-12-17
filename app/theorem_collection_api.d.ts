/**
 * @file theorem_collection_api.d.ts
 * @brief Pythonのtools.auto_run_api.AutoRunAPIの非同期契約をTypeScript型で表す。
 * @details この型からJavaScriptのクラスは生成しない。実装はPythonのPlaywrightと
 *          app/auto-run.tsのwindow.sakuzuAutoRunを組み合わせる。
 *          PythonではPromiseはawait、Uint8Arrayはbytes、nullはNoneに対応する。
 */

/** 起動中の画面で選択できるツール。固定の番号は割り当てない。 */
export interface AutoRunTool {
    /** PointBuilder、LineSegmentBuilderなど、既存ツールのクラス名。 */
    id: string;
    /** 現在の言語でのツール説明。 */
    title: string;
    /** 既存のツールボタンのDOM識別子。 */
    elementId: string;
}

/** 処理の完了と数学的な導出の成立は別である。 */
export interface AutoRunState {
    /** 非同期UI処理が終了したか、次の入力を待つ状態である。 */
    idle: boolean;
    /** 理由選択・属性画面・追加対応の入力を待っている。 */
    waitingForInput: boolean;
    /** 通常のツール選択が可能である。 */
    canSelectTool: boolean;
    /** 定理ファイルを書き込んでいる。 */
    saving: boolean;
    /** 選択した既存のツール名。 */
    tool: string | null;
    /** 確定済みの証明目標がある。 */
    theoremStarted: boolean;
    /** 証明候補の保存画面が開いている。失敗表示の場合もあり、成立の保証ではない。 */
    theoremSaveOpen: boolean;
    /** UI処理で発生した未報告の例外。Python側で例外を通知した後に解除する。 */
    errors: string[];
}

/**
 * 教師AIからの操作API。PythonでAutoRunAPI(page, url, timeout_ms=30000,
 * theorem_folder=None)を生成する。theorem_folderはキーワード引数で、プロジェクト内の既存フォルダー。
 * 指定時は保存先と定理一覧の参照先をそろえ、省略時はpublic/theoremsを使う。
 * 操作は直列に実行し、処理と描画が完了するか、次の入力待ちになってから返す。
 * 自動操作中の手動操作や、複数のAPIインスタンスによる同時操作は行わない。
 * 各メソッドの失敗は例外として返す。数学的な不成立は画面や状態でも確認する。
 */
export interface AutoRunAPI {
    /**
     * ページを開き直し、図形・目標・入力途中状態・操作履歴を初期化する。
     * autorun=1とmode=editをURLへ設定し、起動後の教材グラフを閉じる。
     * 未保存の作図は失われる。定理ファイルの書込中は拒否する。
     */
    reset(): Promise<void>;
    /** 実在するツールと表示名を取得する。 */
    getTools(): Promise<AutoRunTool[]>;
    /** 既存のツール名を指定する。通常の選択ボタンを経由し、操作履歴を記録する。 */
    selectTool(toolId: string): Promise<void>;
    /** ビューポート左上からのCSSピクセル座標をクリックする。画面外の座標は拒否する。 */
    click(x: number, y: number): Promise<void>;
    /** Enter、Escape、Control+Aなど、Playwrightのキー表記で押して離す。 */
    pressKey(key: string): Promise<void>;
    /** フォーカス中の編集欄を置換し、input/changeイベントによる属性更新を行う。 */
    inputText(text: string): Promise<void>;
    /**
     * ビューポート全体のPNG。ツールバーとDOM内のダイアログを含む。
     * 画像の1ピクセルはclickの1 CSSピクセル。画面外とブラウザーの枠は含めない。
     */
    getImage(): Promise<Uint8Array>;
    /**
     * 拡張子を含まない名前で証明済み候補を保存し、ルート相対パスを返す。
     * 既存の主張判定・完全な操作履歴・保存候補を検査する。
     * Vite開発サーバーと指定保存先（省略時public/theorems）が必要。同名は原子的に拒否する。
     * 書込成功の応答後に解決し、失敗時は例外を返して候補を保持する。
     */
    saveTheorem(name: string): Promise<string>;
    /** 処理と描画を待ち、選択ツール・入力待ち・定理開始・保存画面の状態を返す。 */
    getState(): Promise<AutoRunState>;
    /** 処理と描画の完了、または次の入力待ちを待つ。 */
    waitForIdle(): Promise<void>;
    /**
     * 次のブラウザー標準prompt/confirmへの応答を、起動する操作より先に登録する。
     * 文字列なら受諾、nullなら取消。未登録の標準ダイアログとalertは例外として通知する。
     */
    queueDialogResponse(text: string | null): Promise<void>;
    /** 登録したイベントを解除する。PageとChromiumは呼出元が閉じる。 */
    dispose(): Promise<void>;
}
