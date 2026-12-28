# CHANGELOG

## [Unreleased]

### Synced (2026-12-28) — 上流 `100BeautiesLab_CreationsDB` `60ed2c5` → `1f6311f`（[#37](https://github.com/radiann-kswg/JsonCharacterDB-Framework/issues/37)）

- キャラシートで VRM のアニメーション操作、GLB の表示、MP4 の再生に対応。`$display.placement: "images"` で画像欄に配置できる。`isWIP: null` ではファイル単位の印を使う。
- Cloudflare Worker に VRM・GLB・MP4 の配信処理を追加。R2 への同期と[メディアの軽量化](docs/media-compression.md)に使うツールを追加した。配信設定は各環境で管理する。
- バッジの `whenNotPrefixOf` で番号と重なる接頭辞を省けるようになった。分割前の DB への直リンクにも対応。サンプルデータとフレームワーク独自のスタイルは従来どおり。

### Synced (2026-12-20) — 上流 `100BeautiesLab_CreationsDB` `fccf0f5` → `60ed2c5`

- 上流 47 件を取り込み（ベンダーコミット `332aa12`）。目玉は上流 12-20 の「`$VarsDef` のフィールド別ファイル分割」で、SW（`lib/sw-common.js`・`pages/sw.js`）・キャラシート・各クライアント（`pkg/nodejs/vars-def.mjs` 新設・Python・C#）・R2 投入スクリプトが新しい定義ファイルを読む。ほかに会話シーンの逆引き（`lib/section-renders/scene-backlinks.js`）、用語の由来 wrapper（`lib/basic-renders/termOrigin.js`）、DB 一覧 API の存在確認の並列化（上流 #137/#140）。**61 ファイル 867 件 green**。
- **中流のデータも新形式へ**: `data/db_meta.json` の `General.$VarsDef` 21 定義を `data/VarsDef/`（`def_` 9・`enum_` 9・`dict_` 3）へ分け、索引を `{ "varsDefFile": "…" }` に置き換えた。`readMetaSync()` で展開した結果が分割前と完全一致することを確認。`Works_Sample` 側のメタには `$VarsDef` が無いので変更なし。従来のインライン形式も引き続き読める。
- **favicon は入れない（User 方針・12-18）**: 上流が `pages/characters.html` / `pages/relations.html` に足した Google S2 の `<link rel="icon">` を外した。`fonts.css` の読み込みと `api/index.html` のテーマ読み込みも従来どおり入れない（`asset-version` だけ上流に合わせた）。
- **番号チップのコントラスト修正を中流のスタイルにも適用**: 上流と同じく `.chip.accent` の文字色を `white` → `var(--bg)` に（`pages/characters.sass` と `.css` を 1 行ずつ）。中流の `--accent`（#5fd6ff）でも白文字は読みにくかったため。
- 取り込まない上流固有のもの: Works_NumberTales 前提の `tests/data.scenes-numbertales.test.js` を `exclude` に追加（データ非依存の `tests/data.scenes.test.js` は取り込む）。`tests/cloudflare-record-migration.test.js` は中流でも通るので取り込む。

### Synced (2026-12-07) — 上流 `100BeautiesLab_CreationsDB` `5f947a3` → `fccf0f5`

- 上流 75 件のうち、DB 処理・UI の機能面を取り込み（コンフリクト 0）。**59 ファイル 854 件 green**。PR #31 の週次点検レポートに対応。
- **スタイルシートは中流が持つ（User 判断）**: `pages/*.sass` / `*.css` / `*.css.map`・`api/stylesheet.*`・テーマ `pages/lab-theme.*`・同梱書体 `pages/fonts/**`（約 14.8MB）を `.sync/upstream.json` の `exclude` に追加。今回だけは上流 `fccf0f5` の `characters.sass` / `relations.sass`（DB タブ・詳細 2 欄・相関図の盤面など機能に伴う変更）を一度だけ写し、以後は中流で自由に変更する。テーマの代わりに DB タブ・作品/DB 情報の折りたたみ・インデックスバッジの最小スタイルを `characters.sass` 末尾に足した。
- **上流ブランド表示は入れない**: `pages/characters.html` / `pages/relations.html` から `lab-theme.css`・`fonts.css` の読み込みと「100BeautiesLab. Creations DB」のリンクを外し、`api/index.html` は中流版のまま（上流の変更がテーマだけだったため）。`pages/lab-motion.js` は `characters.js` が import するので取り込む（CSS が無ければ見た目は変わらない）。`tests/pages.relations.syntax.test.js` の読み込み順の検査を中流用（`characters` → `relations`）に書き換えた。
- **`@radiann-kswg/trit-logic` を devDependencies に追加**: DB の AI 学習除外ポリシー（`pkg/ai-image-policy.mjs`）の検査 `tests/ai-image-policy.test.js` が使うため。ライブラリ自体のテスト `tests/trit.test.js` は DB 処理と関係ないので取り込まない。
- **`CLAUDE.md` を上流と同じ「@ で取り込まない薄い入口」に変更**（`tests/agent-instructions.sync.test.js` に合わせる）。
- 取り込まない上流固有のもの: `tools/sync-roleplay-consumers.mjs` + `tools/roleplay-consumers.json` + 対のテスト、`tools/mirror/**`、実データ前提の `tests/cloudflare-composite-index.test.js`。

### Docs (2026-12-07) — リポジトリトップ README を挿図入りに刷新

- `README.md` に見出し画像（`hero.svg`）・構成図（`architecture.svg`）・リポジトリ関係図（`lineage.svg`、#32 から統合）・キャラシート / 相関図のスクリーンショットを追加し、ナビゲーション・バッジ・GitHub の注記ブロックで読みやすく整理した。既存の説明文と表はすべて残している。
- 挿図は `.github/assets/readme/` に置く（`.github/**` は同期対象外なので、上流からの同期で上書きされず、下流へも波及しない）。SVG は手書きで、入場アニメーションは 1 回だけ・`prefers-reduced-motion` では動かない。スクリーンショットは同梱の `Works_Sample` を表示したもの。

### Changed (2026-11-28) — Claude Code Review の失敗で失敗通知を流さない

- `.github/workflows/claude-code-review.yml` の `review` / `review-push` ジョブに `continue-on-error: true` を付け、レビューが API 障害・トークン切れ等で落ちても run は成功扱いにする（レビューは参考情報で、失敗しても取り込みを止める理由にならないため）。代わりに `::warning::` の注記を残す。
- テスト（`test.yml`）・Pages デプロイ・CodeQL は本当に直すべき失敗なので、従来どおり失敗として通知する。

### Changed (2026-11-28) — Claude Code Review を develop への直接 push でも実行する

- `.github/workflows/claude-code-review.yml` に `review-push` ジョブを追加。`develop` への push ごとに、push 前の先端から push 後の先端までの差分を Claude がレビューし、結果を実行サマリーとそのコミットへのコメントに出す。PR では従来どおり行ごとのインラインコメント。
- PR のマージコミット（`Merge pull request` で始まる push）は PR 側でレビュー済みなので飛ばす。Secret `CLAUDE_CODE_OAUTH_TOKEN` が未登録なら従来どおり何もしない。
- `anthropics/claude-code-action@v1` は push イベント非対応（`Unsupported event type: push`）のため、push 側は Claude Code の CLI（`claude -p`）をヘッドレス実行し、最終応答をそのままレビュー結果にする。
- エージェントに渡すツールは `git diff` / `git log` / `git show` と読み取り系（Read / Grep / Glob）だけで、書き込みはできない。コメント投稿は後続のステップが `GITHUB_TOKEN` で行い、checkout には認証情報を残さない（`persist-credentials: false`）。

### Added (2026-11-28) — テスト用 CI（`.github/workflows/test.yml`）

- `develop` への push と `develop` 向け PR で `npm ci` → `npm test` を実行する。`pages.yml` の Test ステップは `ENABLE_PAGES` を設定した環境の push でしか動かず、PR ではテストが回っていなかったため。
- `.github/**` は同期対象外なので、上流・下流への波及はない。

### Synced (2026-11-28) — 上流 `100BeautiesLab_CreationsDB` `2b57c09` → `4a0534a`

- 2 ファイルを取り込み（コンフリクト 0）。**56 ファイル 805 件 green**。Issue #21（上流同期チェック）への対応。
- 上流から取り込んだ機能（下流へも波及）: **ロールプレイプロンプトに関係キャラへの一言を載せる**（上流 Issue #72）。`tools/build-roleplay-prompts.mjs` の `buildVars()` が `Relation.*[].Comments` から「」で始まる台詞だけを合成変数 `@RelationComments` に集める。相手の名前・関係性タグ・`Reply`・（※…）の地の文・`hideText` は載せない。`docs/roleplay-prompt-generation.md` に例外として追記。

### Synced (2026-11-24) — 上流 `100BeautiesLab_CreationsDB` `4f48192` → `aeb8833`

- 19 ファイルを取り込み（コンフリクト 0）。**55 ファイル 790 件 green**。上流 CHANGELOG の 11-15〜11-24 の各エントリに対応。
- **fix: キャラシートの初期表示作品**（上流 `aeb8833`）: `pages/characters.js` の `populateWorks()` で、作品指定なしのとき `endsWith('')` が全作品に一致して末尾の作品が選ばれていた。指定なしなら `data/db_meta.json` の `CreationWorks` で最初に宣言された創作タイトル（`Works_Shared` を除く）を表示する。下流へも波及。
- そのほか: 構造化 `scopeField` の解決 fix、`pkg/*` クライアントの `dictFile` 宣言準拠、外見の着脱タグ表示（`appearanceDetail.js`）、画像単位の AI 除外の検証モジュール（`pkg/ai-image-policy.mjs`）、Cloudflare 同期先の取り違えガード（`migrate-common.mjs` / `migrate.mjs`）、関連 docs。
- `.sync/upstream.json` の `exclude` に 5 件を追加: NumberTales 固有の `tools/inventory-numbertales-art.mjs` とその対のテスト、上流の実データや `Detachable` 宣言を前提とする `tests/ai-image-policy.test.js` / `tests/appearance-state-data.test.js` / `tests/appearance-detail-detachable.test.js`。
- 同日の続き（上流 `aeb8833` → `2b57c09`）: 上流で `tests/ai-image-policy.test.js` から NumberTales の実データ検証 1 件が `tests/data.ai-image-policy-numbertales.test.js` へ分離された。除外をその新ファイルへ差し替え、`pkg/ai-image-policy.mjs` の純粋関数テスト 15 件を取り込んだ。**56 ファイル 805 件 green**。

### Changed (2026-11-23) — GitHub Pages の公開物をサイトに必要なファイルだけに絞る

- `.github/workflows/pages.yml` に `Stage site` ステップを追加し、`index.html` `README.md` `LICENSE` `api/` `docs/` `pages/` `lib/` `svc/` `data/` だけを `_site/` に集めて配信する（`upload-pages-artifact` の `path: .` → `path: _site`）。
- 理由: `path: .` では `node_modules/`（約 92 MB）・`tests/`・`tools/`・`_work_in_progress/`・`package.json`・`AGENTS.md` まで公開サイトから配信されていた（2026-11-23 の定期点検で HTTP 200 を確認）。`docs/` と `README.md` / `LICENSE` は `index.html` からリンクしているので残す。
- フォークして使う場合も、サイトが新しいトップレベルのファイルやディレクトリを参照するようになったら `Stage site` の一覧に足すこと（`docs/deploy-howto.md` にも記載）。
- `.github/` と `docs/deploy-howto.md` は同期対象外なので、下流への波及はない（下流 `RadianNs_SecondaryWorksDB` は同日に同じ方式へ変更済み）。

### Synced (2026-11-02 その5) — 上流 `100BeautiesLab_CreationsDB` `52c1f24` → `dc5e513`

- 5 ファイルを取り込み（コンフリクト 0。`tests/enrich.dblink-clone.test.js` 新規）。**54 ファイル 787 件 green**。
- 上流から取り込んだ内容（下流へも波及）: **fix: SW の裏再取得が 404 のとき Cache API から消す／`_DBLink` 参照先の切り離しをテストで固定**（上流 `dc5e513`。高速化 4 コミット分のコードレビューで出た 2 点）。
  - `lib/sw-common.js` `_revalidateInBackground()`: 404 なら `cache.delete(url)`。`data/` から消した・改名した JSON が「キャッシュ/SWリセット」まで直リンクで居座り、`fileExists()` も true のままだった。ネットワーク失敗時は従来どおり残す。
  - `lib/data-common.js` `cloneLinkedRecord()`: `structuredClone` 1 行に（JSON フォールバックは走らない）。
  - `tests/sw.datafetcher-memo.test.js` に 404 で消えるケース、`tests/enrich.dblink-clone.test.js` に `resolveDbLinkSuffixRef` / `resolveDbLinkPrimaryRecord` の切り離し 2 ケース。`docs/api-sw-spec.md` §2.2 追記。
- これで 2026-11-02 の軽量化・高速化対応（その1〜その4 ＋ レビュー修正）はいったん区切り。上流本番の 2 回目以降は characters 675/426ms、relations の bootstrap 437〜586ms で性能予算（1000ms 未満）内。

### Synced (2026-11-02 その4) — 上流 `100BeautiesLab_CreationsDB` `0b26d82` → `52c1f24`

- 1 ファイル（`lib/sw-common.js`）を取り込み（コンフリクト 0）。**53 ファイル 784 件 green**。
- 上流から取り込んだ機能（下流へも波及）: **perf: `bootstrap` の作品 / DB 収集を並行化**（上流 `52c1f24`）。
  `handleBootstrapEndpoint()` で作品ごと・作品内 DB ごとの収集を `Promise.all` に。`works` / `databases` の順序とレスポンス形状は不変。
  上流の実測: Cache API が空の状態からの相関図 `bootstrap` 20.7 秒 → 数秒（開発環境 1056 → 578ms）。
- `AGENTS.md` に上流の「GitHub Pages の軽量化・高速化（恒常対応）」節をミラー（性能予算 = 2 回目以降 1000ms 未満、`DataFetcher._fetchTextShared()` 経由の義務、
  `readDBShared()` 読み取り専用、鮮度の約束）。本リポジトリ向けに対象 URL と経緯レポートの所在だけ言い換え。`.github/copilot-instructions.md` は `agents:build` で再生成。

### Synced (2026-11-02 その3) — 上流 `100BeautiesLab_CreationsDB` `b9197d8` → `0b26d82`

- 7 ファイルを取り込み（コンフリクト 0。`tests/data-common.reference-resolver.test.js` 新規）。**53 ファイル 784 件 green**。
- 上流から取り込んだ機能（下流へも波及）: **perf: SW / UI の CPU コスト削減**（上流 `61101b8` + `0b26d82`。相関図 bootstrap 1.0s → 0.4s、一覧描画 814ms → 270ms）。
  - `lib/sw-common.js`: `DataFetcher.readDBShared(workId, dbName)` を追加（`readDB()` のリクエストスコープ・メモ化版。読み取り専用）。
  - `lib/data-common.js`: `_DBLink` / `$enrich` の参照先ルックアップが `readDBShared()` 経由になり、取り出した 1 件は `structuredClone` で切り離す。
    `ReferenceResolver.resolveAllInAny()` は `#` 参照キーが無ければ引数をそのまま返す。`_DBLink` マージの出力は不変。
  - `lib/basic-renders/type-common.js`: `findNestedKey` / `findDictNameInSchema` を `WeakMap` でメモ化。
  - `pages/characters.js`: `getQS()` / `getWorkIndexAliasDefs()` をメモ化。`pages/characters.html` の `asset-version` を `2026.11.02.2` へ。
- `pkg/nodejs` は `readDBShared` を持たないため従来経路（`readDB`）へ自動フォールバック。

### Synced (2026-11-02 その2) — 上流 `100BeautiesLab_CreationsDB` `2663133` → `b9197d8`

- 3 ファイルを取り込み（コンフリクト 0）。**52 ファイル 781 件 green**（`tests/sw.datafetcher-memo.test.js` の SWR 5 件増）。
- 上流から取り込んだ機能（下流へも波及）: **perf: SW の `data/**` 取得を Cache API の stale-while-revalidate へ**（上流 `b9197d8`）。
  - `DataFetcher._fetchTextShared()`: Cache API（既存の `CACHE_NAME`）に本文があれば即返し、無ければネットワーク → 200 を保存。
    命中時は `_revalidateInBackground()` が裏で `fetch(url, { cache: 'no-cache' })` して差し替え（SW 生存中は URL ごとに 1 回）。
  - `fileExists()`: 本文がキャッシュ済みなら `HEAD` を省く。`caches` が無い環境（Node / Vitest）では従来どおりネットワークだけ。
  - 上流の実測: 10 分超の再訪で 304 が直列 45 本以上出て 10 秒へ戻っていたのを解消。warm リロードで JSON 要求 0 本。
- **鮮度の約束が変わる**: `data/` push 後、最初のロードは旧データ（裏で更新）、次のロードから新データ。即時反映は UI の
  「キャッシュ/SWリセット」（`caches` 全削除）。詳細は `docs/api-sw-spec.md` §2.2。

### Synced (2026-11-02) — 上流 `100BeautiesLab_CreationsDB` `e0dd24f` → `2663133`

- 9 ファイルを取り込み（コンフリクト 0）。**52 ファイル 776 件 green**（前回 772 件）。
- 上流から取り込んだ機能（下流へも波及）:
  - **perf: GitHub Pages のページロード短縮**（上流 `76a58a5`）。SW の `DataFetcher.fetchJSON()` / `fileExists()` が
    `cache: 'no-store'` をやめてブラウザ HTTP キャッシュに従い、進行中の同一 URL フェッチをモジュールレベル
    `INFLIGHT_FETCH` で 1 本へ束ねる（`lib/sw-common.js` の `_fetchTextShared()`。共有は本文文字列まで、パースは利用側ごと）。
    `ensureApiSW()` の `reg.update()` を await しない（`lib/page-api-bridge.js`）。`pages/characters.js` の
    `page-api-bridge.js?v=` と `pages/characters.html` の `asset-version` を `2026.11.02.1` へ。`docs/api-sw-spec.md` §2.2 新設。
    上流の本番実測: 2 回目以降 4〜11 秒 → 0.9 秒、初回 17 秒 → 2.4 秒。
  - 相関図ファセットが `$IndexDef` 子要素の `$alt` を解釈（上流 `a141ed8`・2026-10-28。`lib/graph/graph-facets.js` / `pages/relations.js`）。
- **挙動の変化**: `data/` を push した直後、最大 10 分は旧データが見える可能性がある（GitHub Pages の `max-age=600`。
  HTML / JS と同じルール）。「キャッシュ/SWリセット」ボタンは HTTP キャッシュには触れない。

### Synced (2026-10-22) — 上流 `100BeautiesLab_CreationsDB` `3a645ff` → `2e8414d`

- 18 ファイルを取り込み（コンフリクトは `tests/meta.catalog.schema.test.js` の 1 件のみ）。**52 ファイル 772 件 green**。
- 上流から取り込んだ機能（下流へも波及）:
  - cross-work enrich で `$alt` の primary に現 DB の値がある場合、参照先の代替キーを持ち込まない（`lib/data-common.js`）。
  - キャラシート UI 改善（`pages/characters.*`、`asset-version` 更新）、`wrapper-common` の eraSummary 調整、
    `tools/extract-palette.mjs` の改修、`docs/localization-en-rules.md` の全面改訂。
- `tests/meta.catalog.schema.test.js` を **実データ非依存に書き換えた**（`data/Works_*` を走査し、作品名・年代の実値を
  書かない）。上流がデータを更新するたびにコンフリクトしていた根本原因の解消。同じ内容を上流へも適用（上流 / 中流 / 下流で
  同一ファイルになるので以後コンフリクトしない）。
- `.sync/upstream.json` の `exclude` に `tests/data.story-era.test.js` を追加（上流の実データ暦 `General.StoryEraEpochs`
  前提で、`Works_Sample` では通らない）。暦定義の柔軟化は Issue で追跡。
- 上流の Skill `localize-proofread`（`.agents/skills/` + 生成物 `.claude/skills/`）を手動ミラーし、
  `docs/deepl-localization.md` のリンク切れを解消。`agents:check` 一致。

### Synced (2026-09-28) — 上流 `100BeautiesLab_CreationsDB` `5e8fc7e` → `3a645ff`

- 6 ファイルをコンフリクトなしで取り込み。**52 ファイル 769 件 green**（テストファイルは 1 件も降りてこないため件数不変）。
  同 `## [Unreleased]` の `### Changed (2026-09-28)` で `docs/api-sw-spec.md` / `docs/schema-meta-processing.md` を
  上流版へ先行追従させたため、この merge では docs が差分に現れず**対象は 8 件 → 6 件**になった。
- 上流から取り込んだ機能（下流へも波及）:
  - **cross-work enrich の 2 段ガード**（`lib/data-common.js`）。`$enrich: true` の `*_DBLink`
    （`$Def_DBLinkRef`）経路に meta ガードを追加し、参照元作品の `db_meta.json($DetailLayout)`
    （`headerPills` + `basicFields` + `subFields`、`$alt` 代替キーとベース名 ↔ `_JP`/`_EN` 展開を含む）に
    列挙された項目だけを持ち込む。従来は typedef ガードだけで、グローバル `data/db_type.json($DefType)` を
    含むため実質「全項目許可」となり `$DetailLayout` 未宣言の項目まで流れ込んでいた。
    `$DetailLayout` を持たない作品は従来どおりスキップ（欠損耐性）。
  - **`$enrich: false` を enrich 禁止宣言として一般化**。従来は `*_DBLink` の解決可否のみに作用していたが、
    通常フィールドにも適用され、同一 Work / cross-work の双方に効く。
  - `mergeFromLinkedRecord()` の meta 許可リストを `subFieldKeys` → `allowKeys` へ一本化し、
    ルート `_DBLink` 経路にも `fieldEntriesByKey` を渡すようにした。`stripLangSuffix()` を新設。
  - **キャラクター一覧の進捗グループ並び替え**（`pages/characters.js` `renderList()` / `.sass` / `.css` / `.html`）。
    `$DefType` の `$display.listOrder` を宣言したフィールドの辞書（`$EnumDef_<field>`）順に並べ、
    `isListTop: true` 以外はコードごとの `<details class="list-group">`（既定は閉じる）へ入れる。
    `pages/characters.html` の `asset-version` は `2026.09.24.3` へ。
- `tools/build-roleplay-prompts.mjs` の `enrichRecordFromLinks()` は同じ enrich 規則を独立実装しており、
  **上流でも今回の 2 段ガードへ未追従**。正典（`docs/api-sw-spec.md` §8.2）は先に上流仕様へ揃えてあるが、
  実装の追従は上流の修正を待つ（下流で直すと次回同期で跳ね返るため）。
- ローカル差分は全て温存された（`lib/data-common.js` の `'sub'` セクション、`pages/characters.js` の
  `$DefType` フォールバック・画像 null ガード・`$DetailLayout.headerPills` の二重表示抑止）。
- `sync:check` = **0 件 / exit 0**。
- 点検レポート: [`_work_in_progress/2026-09-28_upstream-sync.md`](./_work_in_progress/2026-09-28_upstream-sync.md)

### Changed (2026-09-28) — `Progress` へ `$display.listOrder` を宣言し、docs を上流 `3a645ff` へ先行追従

- **`data/db_type.json` の `Progress.$display` へ `"listOrder": true` を宣言し、`data/db_meta.json` の
  `$EnumDef_Progress` 13 行へ `isListTop`（3 値）/ `listOrderNum` を追加した。**
  上流 `100BeautiesLab_CreationsDB` の同名宣言と値・キー順まで一致させてある（照合済み）。
  `listOrder` はデータ側の宣言が無いと完全に無効なため、これを入れるまでフレームワークの
  一覧グルーピング機能は本リポジトリで動作しなかった。
  - `isListTop: true` = 1 つのグループとして最上位（畳まない）/ `null`・未指定 = 中間 / `false` = 末尾
  - 同じ段の中は `listOrderNum`（小さいほど前。未指定は辞書の宣言順）
  - `Works_Sample` の 2 レコードはいずれも `Progress: "released"`（最上位段）なので、
    **一覧の見え方は従来と変わらない**。折りたたみグループは生成されない
- **`docs/api-sw-spec.md` / `docs/schema-meta-processing.md` を上流 `3a645ff` 版へ差し替えた**
  （`$display.listOrder` の使用方法、cross-work enrich の 2 段ガード（typedef + meta）、
  `$enrich: false` を enrich 禁止宣言として一般化した仕様）。
  - どちらも同期対象かつ**未取り込み 8 件に含まれる**ため、独自の文言を書くと merge で同じ行が衝突する。
    差し替え前の内容が上流 `5e8fc7e` 版とバイト単位で一致していることを確認したうえで上流版をそのまま当てたので、
    **結果は `git merge upstream/creationsdb` が生成するツリーと完全に同一**（index の blob OID が
    `upstream/creationsdb` 側と一致）。merge 時に差分として現れず衝突しない
  - `tools/build-roleplay-prompts.mjs` の `enrichRecordFromLinks()` は同じ enrich 規則を独立実装しており、
    上流でも**今回の 2 段ガードへ未追従**。ドキュメント側（正典）を先に上流仕様へ揃えたうえで、
    実装の追従は上流の修正を待つ（下流で直すと次回同期で跳ね返るため）
  - **注意**: ドキュメントだけ先行しているため、`git merge upstream/creationsdb` が済むまでは
    `lib/data-common.js` / `pages/characters.js` の実装が記載に追いついていない
- 検証: `npm test` = 52 files / 769 tests green / `npm run data:order:check` = exit 0
- 点検レポート: [`_work_in_progress/2026-09-28_upstream-sync.md`](./_work_in_progress/2026-09-28_upstream-sync.md)

### Synced (2026-09-21) — 上流 `100BeautiesLab_CreationsDB` `74cfc58` → `5e8fc7e`

- 21 ファイルをコンフリクトなしで取り込み（`lib/data-common.js` / `pages/characters.js` は
  中流のローカル差分と行が離れており `ort` が自動解決）。**52 ファイル 769 件 green**。
- 上流から取り込んだ機能（下流へも波及）:
  - **獣爾騎兵の旧綴り作品ID 別名解決を全経路へ横展開**（`ShouArRiders` → `ShauErRiders`）。
    `lib/sw-common.js` `DataUtils.toWorkKey()` / `lib/data-common.js` `normalizeLegacyWorkKey()`（新設）/
    `lib/viewer-locator.js` `parseViewerLocator()` / `pages/characters.js` `getQS()` `normalizeWorkKey()` /
    `pkg/cloudflare` `pkg/nodejs` `pkg/python` `pkg/csharp` の 4 クライアント。シグネチャは不変。
    **エイリアス表は SSOT を持たず 7 ファイルへ独立に書かれているため、今後の改名時は同時更新すること**
  - `tools/build-roleplay-prompts.mjs` の enrich 補填。`$enrich: true` を宣言した `*_DBLink` の参照先から
    生成対象レコードの空フィールドを穴埋めする（規則は `lib/data-common.js` `mergeFromLinkedRecord()` に準拠）。
    補填件数はサマリ行の `enriched=N` に出力
  - `tools/clean-cache.mjs`（新規）— `.cache/` 直下の古いエントリを掃除するユーティリティ。
    ディレクトリは**配下で最も新しい mtime** を代表値に取る。plan がデフォルトで、削除は `--write` 時のみ
  - `tests/clean-cache.test.js`（新規・`os.tmpdir()` 上で完結）
- `.sync/upstream.json` の `exclude` に、上流の実データを前提とする新規テスト 2 本を追加
  （`tests/legacy-shauer-work-alias.test.js` / `tests/pkg.client-alias-parity.test.js`）。
  どちらも `data/Works_ShauErRiders` や `db_meta.json` の `CreationWorks` の実在を要求するため、
  `Works_Sample` しか持たない中流では通らない。既に除外済みの `tests/legacy-work-alias.test.js`（Proxies 版）/
  `tests/pkg.nodejs.test.js` と同じ性質。**対応する `lib/**` `pkg/**` の修正自体は取り込んでいる**。
- `package.json` は同期対象外のため、上流と同じ `cache:clean` / `cache:clean:write` スクリプトを手で追加した
  （`tools/clean-cache.mjs` の呼び出し口。上流とパリティを保つ）。
- 点検レポート: [`_work_in_progress/2026-09-21_upstream-sync.md`](./_work_in_progress/2026-09-21_upstream-sync.md)

### Synced (2026-09-07) — 上流 `100BeautiesLab_CreationsDB` `e11412c` → `74cfc58`

- **ベンダーブランチ `upstream/creationsdb` の初回接ぎ木を実施**。フォーク元の上流コミット `e11412c`
  （2026-08-22）でベンダーブランチを作り `git merge -s ours` で履歴を接いだうえで、上流 `74cfc58`
  （2026-09-07）まで進めて通常の 3-way merge を行った。中流が意図的に持つ差（`'sub'` セクション、
  `$Def_Day` の `year`、`Works_Sample` 前提のテスト、CI の wall-clock 予算など）はコンフリクトなく温存。
  以後は `npm run sync:update` → `git merge upstream/creationsdb` だけで追従できる。
- 上流から取り込んだ機能（下流へも波及）:
  - 相関図の圧縮ロケータ `?r=NTS/100BL`（`lib/relations-locator.js` / `pages/relations.js`）。
    辞書行の `$display.facet.codeFrom` を `lib/graph/graph-facets.js` が読む。旧 `m` / `d` は読み取り互換
  - キャラシートの短縮リンク `?b=NTS-57`（`lib/viewer-locator.js` / `pages/characters.js` / `#btn-copy-short`）
  - `mapDbNameToImageDir` の `#Ref_Vocabulary` 追従と `Loc_` 素通し（`Works_Sample` の References 画像が解決できるようになった）
  - `pages/relations.js` `loadAll()` が同名 `#List_*` を後勝ちで潰していたバグの修正
  - `vrmViewer.js` のカメラフィット修正とサムネイル 404 フォールバック
  - `specStats.js` の `SpecLevel` タググリッド描画
  - `tools/deepl/build-glossary-source.mjs` の併記形ペアリング修正
  - `tests/data.bodypart-enum.test.js`（`$EnumDef_DesignBodyPart` の不変条件。中流でも通る）
- `.sync/upstream.json` の `exclude` に、上流の実データ（`Works_NumberTales` 等）を前提とするテスト 17 本と、
  中流で意図的に書き換えている `docs/fork-sync.md` / `docs/deploy-howto.md` を追加。
  `sync:check` の出力が「中流の意図的な差」だけになり、点検のノイズが消えた。
- `vitest` を `^5.0.0` へ（上流と同じ。PR #4 と同内容）。50 ファイル 764 件 green。
- **`tools/sync-upstream.mjs` の差分比較基準を HEAD → 「develop の履歴に取り込み済みの最新ベンダーコミット」へ変更**。
  従来は下流が意図的に持つ差（`'sub'` セクション等 11 件）が毎回 `M` として出続け、CI の
  `upstream-sync-check` が永久に Issue を開いたままになる構造だった。以後は**上流で新しく変わって
  まだ取り込んでいないものだけ**が出る（`D` は上流削除／`exclude` 追加）。ベンダーコミットは
  commit-tree のトレーラ `Upstream-Repo:` で履歴から見つけるため、`upstream/<name>` ブランチが無い
  fresh clone でも `sync:update` が初回プロンプトを出さず続きを作る（clone で動作確認済み）。
  これに伴い `.github/workflows/upstream-sync-check.yml` の checkout を `fetch-depth: 0` に変更。
  履歴にベンダーコミットが無い（未接ぎ木の）リポジトリでは従来どおり HEAD と比べる。

### Added

- **上流 `100BeautiesLab_CreationsDB` との同期の仕組みを実装**（正典: `docs/fork-sync.md`）。
  3 リポジトリは GitHub 上のフォークではなく履歴が無関係な独立リポジトリのため、`git subtree` も
  素の `git merge` も使えない。マニフェストで絞り込んだ**ベンダーブランチ `upstream/creationsdb` を経由**して
  通常の `git merge` で取り込む方式を採用した（1 回接げば以後は普通の 3-way merge になる）。
  - `.sync/upstream.json` — 同期対象のマニフェスト（`include` / `exclude`）。運用の調整ノブはここだけで、
    スクリプト本体を触る必要はない
  - `tools/sync-upstream.mjs` — ベンダーブランチの更新と差分報告。`git read-tree` / `write-tree` を
    一時 index 上で使うため**作業ツリーに触れず**、上流の blob をそのまま使うので
    上流 CRLF / 下流 LF の改行差で偽の差分が出ない。`develop` への merge は行わない
  - npm scripts: `sync:check`（差分ありで exit 1）/ `sync:check:offline` / `sync:update`
  - `tests/sync-upstream.manifest.test.js` — glob マッチャとマニフェストの健全性を固定。
    `data/**` や生成物が同期対象へ入らないこと、**除外したツールとそのテストが対で除外されている**ことを検査する
- **定期点検を 2 系統で設置**。
  - `.github/workflows/upstream-sync-check.yml` — 毎週月曜 09:00 JST。差分があれば `upstream-sync`
    ラベルの Issue を起票/上書き更新し、解消で自動クローズ。上流が public のため**PAT 不要**
  - Cowork の週次タスク — 差分の中身を判断し `_work_in_progress/YYYY-MM-DD_upstream-sync.md` へレポート
- **`.github/dependabot.yml` を新規追加**（npm: リポジトリ直下 / `pkg/mcp`、GitHub Actions。毎週月曜 09:00 JST）。
  上流にも存在しなかったため新規導入（従来動いていたのは設定不要の security updates のみ）。
  `_work_in_progress/2026-08-26_github-triage.md` §3-2 の Node20 deprecation（actions v4 → v5）は
  これで自動追従される。

### Changed

- **必要な Node.js を 18.0.0 以上 → 22.19.0 以上へ引き上げ**（`package.json` の `engines`、
  CI 全ワークフローの `node-version: "22"`、`AGENTS.md` / `docs/json-db-implementation-guide.md`）。
  dependabot が入れた `jsdom@30` の依存 `undici@8` が `>=22.19.0` を要求し、Node 20 の CI では
  `TypeError: webidl.util.markAsUncloneable is not a function` で jsdom 系テストが collect 段階から
  落ちていた（`npm ci` 後の `npm test` は 49 ファイル 742 件すべて green を確認）。
  `pkg/{nodejs,mcp}` は jsdom に依存しない独立パッケージのため Node 18 対応のまま据え置き。

- **GitHub Pages への配信（`.github/workflows/pages.yml`）をオプトイン制へ変更**。
  Actions Variables に `ENABLE_PAGES=true` がある場合のみ push で走る（`cf-api-sync.yml` と同じ
  「配布時は動かさない」方針に揃えた）。未設定のクローン/フォークではジョブが skip され、
  Pages 未設定リポジトリで赤い失敗ログが溜まらない。手動実行（`workflow_dispatch`）は
  変数なしでも動くので、お試しデプロイの導線は残る。手順は `docs/deploy-howto.md`。

- `AGENTS.md` §1 に「1-1. フォーク同期」を追加。エージェントは `sync:update` まで行ってよいが、
  **`git merge` は User の判断**とすることを明文化した。

## [0.1.0] - 2026-08-25

### Added

- `radiann-kswg/100BeautiesLab_CreationsDB` の `develop` ブランチから、汎用フレームワーク部分を切り出して初期化。
  - キャラシート UI（`pages/characters.*`）／相関図 UI（`pages/relations.*`）／疑似 API（`pages/sw.js`, `svc/`, `api/`）
  - スキーマ駆動レンダラ（`lib/`）
  - クライアントライブラリ（`pkg/`）と英訳補助（`tools/deepl*`）
- 動作確認用のサンプル作品 `data/Works_Sample/` を追加。
- `docs/json-db-implementation-guide.md`（JSON DB 実装ガイド）を新規作成。
- `.agents/roleplay/ROLEPLAY.template.md` を追加し、エージェントの人格を差し替え可能にした。

### Fixed

- `$DetailLayout.headerPills` に載せたキーが基本情報テーブルへ二重表示される不具合を修正
  （`Progress` 決め打ちだった抑止ロジックを headerPills 宣言駆動へ）。
- `$Def_Day` の `year` ロールを `formatDaySummary()` が解釈するようにした（年を持たない宣言は従来どおり）。
- `$display.section: "sub"` が `lib/data-common.js` のホワイトリストから漏れ、`_enrichment.displaySections` で
  `profile` に落ちていた不具合を修正。
- 画像フィールドが空配列のときに `undefined.png` を参照していた不具合を修正（6 箇所）。
- グローバル `data/Dictionaries/` を持たない構成（辞書が作品スコープのみ）で `fetchGlobalDefType()` の
  妥当性判定が false になり、`$dict` 参照が解決できなくなる不具合を修正。

### Changed

- ライセンスを **CC BY-NC 4.0** に変更（`LICENSE`）。
- `AGENTS.md` から特定作品・特定人格への依存を除去し、汎用の技術・運用ルールへ再構成。

### Removed

- 上流固有の創作データ（`data/Works_*` の実データ、辞書・ローカライズ・参照資料）。
- 上流固有の運用資産（カレンダー同期、会話パターン注入、独自ドメインの `CNAME`、移行スクリプト）。
