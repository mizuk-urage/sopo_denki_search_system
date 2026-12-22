# 更新と動作確認

## バージョンの規則

左から数えます。1.8.1 を例にすると次のようになります。

| 数字 | 増やす条件 | 次の版の例 |
| --- | --- | --- |
| 第1 | 所有者から明示的な指示があったときだけ | 2.0.0 |
| 第2 | 機能追加など大きめの変更 | 1.9.0 |
| 第3 | UI・文言の調整、小さな不具合修正 | 1.8.2 |

上位を増やしたら下位を0に戻します。版の据え置きが指定された場合はその指示を優先します。

## 本体を更新するとき

1. 本体と key の両方でローカルの変更と公開先の最新版を確認します。管理画面からのアップロードは key の main に直接入ります。編集中のファイルがあれば内容を保って統合してください。
2. 版を変更するときは README.md、ADMIN.md、index.html、search.html、tests/search.test.js を合わせ、CHANGELOG.md に記録します。検索画面や初期データを変えたら `node build-standalone.js` で単体版を再生成します。
3. 端末に保存されるファイルが変わったら service-worker.js の CACHE を更新します。アプリ版が同じでも必要です。新しい依存ファイルがあれば初回の保存対象にも加えます。
4. key の settings.json は本体の更新ごとに検証し、verifiedAppVersion に確認済みの版を記録します。独自の案内文や企画の修正を保持します。管理画面の公開時は settings-history.js が settings.json と history/ をまとめて更新します。履歴は公開後に書き換えず保管します。savedAt は管理画面のアップロード日時です。検証だけで書き換えません。
5. 下のテストを実行します。公開担当者が本体、続いて key を反映します。公開前に settings.json に競合記号がなく、JSON として読み込めることを確認してください。

## テスト

本体のルートで実行します。

```text
node tests/search.test.js
node tests/admin.test.js
node tests/project-tools.test.cjs
node tests/pdf-import.test.mjs
node tests/token-store.test.mjs
node tests/projects.browser.cjs
node tests/publishing.test.cjs
```

ブラウザーテストには Playwright と対応ブラウザーを使います。実資料の確認には隣の sopo_search_system_test_samples/data/pdfs/ を使います。テスト資料は公開フォルダーにコピーしません。公開処理のテストには模擬応答を使います。

## 資料や設定だけを更新するとき

- PDFは各端末の「資料の登録」で差し替えます。同じ枠の旧PDFは置き換わります。PDFを選ぶと自動登録され、登録画面に留まります。差し替え時だけ確認します。
- 管理画面の変更は「この端末に適用」で試し、「設定の共有」からアップロードします。画面を開き直すか「最新情報に更新」で取り込みます。読み取り範囲を変えると登録済みの電力シートを読み直します。
- 「最新バージョンを取得」は本体の更新確認です。利用者のPDFはそのまま残ります。運用前に機内モードでも再起動、検索、絞り込み、原本の表示を確認してください。

詳しい操作は [管理画面](ADMIN.md) と [配布手順](DISTRIBUTION.md) にまとめています。
