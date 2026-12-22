# データ形式

通常の配布では `data/data.json` の `records` は空です。以下は共通データを同梱する場合の例です。ファイルはUTF-8のJSONです。企画番号・テント番号は数値ではなく文字列にしてください。先頭ゼロや英字を保持できます。

```json
{
  "schemaVersion": 1,
  "dataset": "2026 第一エリア",
  "records": [{
    "id": "indoor-0012",
    "projectNumber": "0012",
    "projectName": "企画名",
    "organization": "団体名",
    "area": "indoor",
    "location": "教室・場所",
    "tentNumber": "",
    "approvedPower": "449W",
    "keywords": ["検索語", "別表記"],
    "otherText": "検索対象にしたい補足",
    "references": [{"label":"屋内電力シート", "file":"pdfs/indoor-power-sheet.pdf", "page":1}]
  }]
}
```

`area` は `indoor` または `outdoor`。未確認項目は空文字列や空配列にし、推測値を入れません。`references` の `file` は `data/` からの相対パス（例：`pdfs/indoor-power-sheet.pdf`）、`page` は1始まりのPDFページ番号です。参照するPDFはそのパスに配置してください。ファイル名に決まった規則はありませんが、配布・更新時に混乱しないよう、年度・資料種別が分かる英数字とハイフンの名前をおすすめします（例：`2026-indoor-power-sheet.pdf`）。`approvedPower` は桁区切りや注記を含めて文字列で保存します。

Service Workerは `references` に登録されたPDFを自動でキャッシュするため、新しい資料ごとにJavaScriptのファイル一覧を編集する必要はありません。追加したPDFをオフラインでも最初から読めるようにするには、JSONとPDFを配置し、Service Workerの `CACHE` 名を更新して再配布します。

画面から登録した資料は企画JSONとは別にブラウザー内で管理します。配線図は屋内・屋外各1件です。電力シートは屋内・屋外ごとに「エリア別に複数ファイル」または「全体を1ファイル」を選べます。屋内の複数ファイル項目は第三エリア、第二エリア、第一エリア、体芸エリア、その他です。屋外は第二・第三エリア、石の広場周辺、第一エリア、松美池周辺、会館エリア、体芸エリア、その他です。項目ごとにファイル名を表示し、再登録は差し替えです。PDF.jsで全ファイルから企画情報を抽出し、屋内外・番号・企画名の一致を確認して検索文字と出典ページを統合します。スキャンPDFはOCRしません。登録資料はその端末の検索対象です。全員へ共有する資料は `data/` に置いて `references` を編集します。

電力シートPDFから作成した端末内レコードには `localReferences` と `searchText` が加わります。`localReferences` は元PDFのIndexedDB内IDと企画ごとの開始・終了ページ、`searchText` は同じページ範囲から抽出した検索用の文字列です。これらは配布用 `data/data.json` へ手動コピーしないでください。共有用データへ移す場合は、元PDFを `data/pdfs/` に配置し、通常の `references` 形式で登録します。

## 共有設定と個人データ

key の `settings.json` では `schema` が設定形式、`savedAt` が設定のアップロード日時です。`verifiedAppVersion` は本体との照合時に記録する任意の版番号で、設定の新旧判定には使いません。PDF本体と配線図の検索用テキストは IndexedDB、生成した企画と個人の旗は localStorage、検索中の条件は sessionStorage に保存します。

設定JSONの省略可能な `projects` に旗名 flags、属性 attributes、修正 changes と絞り込みの表示設定を保存します。changes のキーは [indoor または outdoor, 企画番号文字列] の JSON.stringify 結果です。複数選択の値は選択肢IDの配列、自由記述の値は文字列です。自由記述はキーワード検索だけに使い、絞り込みの候補には含めません。屋外の複数選択項目 `outdoorCircuit` は初期値として66個の選択肢を持ちます。`projects.outdoorPresetVersion` が未設定の旧設定では初回のみ項目を追加し、既存の同名の屋外複数選択項目は空の場合だけ補完します。値が1の設定では未使用かつ未変更の催事-G〜Jのみを取り除き、2に更新します。個人の旗は localStorage に3ビットで保存します。

旧形式の先頭の年度は照合時に無視します。修正行には `_source: {name, fields}` を保存します。name は元の企画名、fields は修正対象ごとの比較元の値です。旧形式で元の名前がない場合は同じ屋内外・番号の候補が一意の場合だけ適用し、比較元がない修正値とシートの値が異なるときは競合とします。

`versionName` は公開時に指定する任意の名前です。現行版は key 直下の `settings.json`、履歴は `history/YYYY-MM-DD_HH-mm-ss-SSS_名前.json` に同じ形式で保存します。同名の場合は連番を追加します。読み込み先は管理画面の下書きです。公開操作で日時を更新します。
