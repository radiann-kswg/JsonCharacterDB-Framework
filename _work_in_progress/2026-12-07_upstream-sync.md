# 2026-12-07 上流同期点検（定期・クラウド実行）

> **`git merge` と `data/` の変更は行っていない（`sync:update` までの読み取り中心の調査と提案）。**
> `.sync/upstream.json`・Pages ワークフローも変更していない。以下の「exclude 候補」はすべて提案。

## 1. 点検の概要

| 項目 | 値 |
| --- | --- |
| 点検日時 | 2026-12-07 09:40〜 JST（Claude Code クラウドセッション） |
| 上流 | `radiann-kswg/100BeautiesLab_CreationsDB` @ `develop` = `fccf0f5` |
| 比較基準 | 取り込み済みベンダーコミット `3b6a158`（上流 `5f947a3`）※接ぎ木は正常（「比較基準: HEAD」ではない） |
| 同期対象ファイル数 | 213 |
| 未取り込み | **75 件**（M 41 / A 34 / D 0） |
| 試し merge（`git merge-tree` と使い捨て worktree） | **コンフリクト 0** |
| 試し merge 後の `npm test` | **5 ファイル / 3 テスト + 2 ファイル読み込み失敗**（下記 §3） |
| `sync:update` | 実行済み。ベンダーブランチ `upstream/creationsdb` を `5dc64ed`（上流 `fccf0f5`）へ進めた |
| ベンダーブランチの push | **していない**（クラウドから push できるのは作業ブランチだけ）。ローカルで `npm run sync:update` を実行すれば、上流 `fccf0f5` から同じ `5dc64ed` 相当が作られる |
| 下流 `RadianNs_SecondaryWorksDB` | `sync:check` **0 件**（比較基準 `d5d61de` / 上流 `00aba29`）。中流が今回分を merge すると下流側にも差分が出る |

12-05 時点（上流 `f2d3666`・38 件）から、上流 12-05〜12-06 の UI 全面刷新・ガイドライン整備・ロールプレイ写し同期ツール拡張で 75 件に増えた。

## 2. 分類

### 取り込むべき（65 件・テストも通る。うち `pages/` の見た目と書体は下の要相談も参照）

| ファイル | 判断理由 |
| --- | --- |
| `lib/data-common.js` / `lib/wrapper-common.js` / `lib/basic-renders/keyedDialogue.js` / `lib/section-renders/dbcrosslinkpath.js` / `lib/section-renders/vrmViewer.js` | 上流の共通処理の機能追加・バグ修正（画像クレジット継承・AI 生成/進捗の印・`_DBCrossLinkPath` の配列対応・和英併記の見出し二重付け修正）。中流の固有差分と重ならない |
| `pkg/ai-image-policy.mjs` | `resolveAssetAIOptout()` / `isWIPAsset()` 等の追加。外部依存なし |
| `pkg/cloudflare/worker.js` / `scripts/migrate.mjs` / `scripts/migrate-common.mjs` / `schema/d1-init.sql` / `README.md` | ネスト型 `$IndexDef` の D1 複合キー化・リトライ。中流で Workers を使うときに必要 |
| `tools/roleplay/render.mjs` / `tools/build-roleplay-prompts.mjs` / `tests/roleplay-render.test.js` | 本文なしの枠の判定修正。テスト通過 |
| `tests/enrich.dbcrosslinkpath.test.js` / `tests/section-renders.vrmViewer.test.js` / `tests/pages.relations.syntax.test.js` / `tests/data.commissioned-credits.test.js` / `tests/pages.characters.image-credits.test.js` | 上記の回帰テスト。`Works_Sample` だけでも通る |
| `docs/*.md`（12 件） | 上記仕様の追記。`docs/third-party-policy.md` は AI 生成物・依頼イラストの扱いの追記（ガイドライン本文ではない技術文書） |
| `pages/characters.js` / `pages/relations.js` / `pages/*.sass` / `*.css` / `*.css.map` / `pages/lab-motion.js` / `pages/lab-theme.*` / `pages/fonts/**` / `pages/*.html` / `api/index.html` | 上流 12-05「研究端末モチーフの共通テーマ」。機能面（DB タブ・詳細の 2 欄・相関図の盤面・進捗バー）は取り込む価値が高い。merge は自動で通り、中流の固有差分（画像名ガード等）も残る。ただし**見た目と公開サイズは §2 要相談 1・2 を参照** |

### 要注意（merge でテストが落ちる・中流の意図的な差と重なる）

| ファイル | 判断理由 |
| --- | --- |
| `tests/agent-instructions.sync.test.js` | 上流 12-05 で「`CLAUDE.md` に `@` 取り込み行が無いこと」を検査するようになった。中流の `CLAUDE.md` は `@AGENTS.md` で正典を取り込んでいるため**落ちる**。中流 `CLAUDE.md` を上流と同じ「取り込まない薄い入口」に合わせるか、このテストを exclude するかの二択（`CLAUDE.md` は同期対象外なので merge では直らない） |
| `tests/cloudflare-composite-index.test.js` | 前半の純関数テストは通るが、後半「実データ: ネスト型 DB の idx_value は一意 › 対象の DB がある」が `cases.length > 5` を要求し、`Works_Sample` だけの中流では 0 件で**落ちる**。上流で実データ部分を別ファイルへ分ける（`ai-image-policy` で 11-22 にやった形）よう依頼するのが筋。それまでは exclude |

### 要相談（依存不足・上流固有・方針判断）

| ファイル | 判断理由 |
| --- | --- |
| `tests/trit.test.js`（新規）/ `tests/ai-image-policy.test.js`（変更） | どちらも `@radiann-kswg/trit-logic` を import する。中流の `package.json` に無い（`package.json` は同期対象外）ため**読み込みで落ちる**。`ai-image-policy.test.js` は 11-24 に「純関数テストなので取り込む」と決めたファイルで、今回 trit-logic の `or` との一致検査が足された。**推奨は中流 `devDependencies` に上流と同じ `@radiann-kswg/trit-logic`（codeload の tarball 指定）を足すこと**（テストを失わずに済む）。足さないなら 2 ファイルとも exclude |
| `tools/sync-roleplay-consumers.mjs` + `tools/roleplay-consumers.json` + `tests/sync-roleplay-consumers.test.js`（新規 3 件） | 上流の「扇一春」ほかロールプレイ正本を下流リポジトリへ配る上流固有のツール。テストが上流の `.github/_roleplay-datas/roleplay-prompt.md` の実在を要求し**落ちる**。ツール・対応表・テストを**対で exclude** を推奨 |
| `tools/mirror/**`（新規 3 件） | 上流の誕生日カレンダーを Google ドライブへミラーするスクリプト。中流は `tools/build-calendar-ics.mjs` 等のカレンダー系を既に exclude 済みで、上流 CHANGELOG も「下流への波及: なし」。テストは無いので merge しても落ちないが、使わない上流固有ツールなので **exclude 推奨** |
| `pages/fonts/**`（新規 20 件・約 **14.8 MB**） | 公開物（`_site`）が **3.40 MB → 18.2 MB** になる。`unicode-range` 分割と `font-display: swap` で初回に読まれるのは基本ファイル中心だが、それでも見出し＋本文で 2 MB 前後。上流の計測（SW 制御下 2 回目以降 392〜487 ms）では性能予算内。ライセンス（PenchantManufacture = CC BY 4.0 / 源石ゴシック = OFL 1.1）は同梱済みで再配布は問題ない。汎用フレームワークとしてこの書体を既定にするかは User 判断 |
| `pages/characters.html` / `pages/relations.html` / `api/index.html` / `pages/lab-theme.*` | ヘッダーに `100BeautiesLab. Creations DB` のブランドリンクと上流の配色が固定で入る。中流の `api/index.html` と `relations.html` の `<title>` には元々上流名が残っているので新しい問題ではないが、今回キャラシートにも入る。汎用フレームワークとして残すか、中流固有差分として外すか（外すと今後の UI 同期でコンフリクト面積が増える）は User 判断 |

### 補足: `data/` の宣言

上流は今回 `data/db_type.json` に `Images_WIP` / `Images_AIGeneration` / `Images_Credits` 等を宣言している。`data/` は同期対象外なので中流には降りない。**宣言が無くても中流のテストは通る**（試し merge で確認）。中流の `Works_Sample` でこれらの印を使いたくなったときに宣言を足せばよい（今回は `data/` に手を入れていない）。

## 3. 試し merge の `npm test`（使い捨て worktree・Node 22）

```
Test Files  5 failed | 57 passed (62)
     Tests  3 failed | 866 passed | 1 skipped (870)
```

| 失敗 | 原因 |
| --- | --- |
| `tests/trit.test.js`（読み込み失敗） | `@radiann-kswg/trit-logic` 未導入 |
| `tests/ai-image-policy.test.js`（読み込み失敗） | 同上 |
| `tests/agent-instructions.sync.test.js` › 正典が単一ファイルであることの明示 | 中流 `CLAUDE.md` の `@AGENTS.md` |
| `tests/cloudflare-composite-index.test.js` › 対象の DB がある | 実データ前提（`Works_Sample` では 0 件） |
| `tests/sync-roleplay-consumers.test.js` › 正本のパスがすべて実在する | 上流固有の正本ファイルが無い |

merge 前の `develop`（`c0f1439`）は `57 passed / 807 passed | 1 skipped` で全通過。

## 4. 提案する `.sync/upstream.json` の変更（未適用）

```jsonc
// exclude への追加候補
"tools/sync-roleplay-consumers.mjs",
"tools/roleplay-consumers.json",
"tests/sync-roleplay-consumers.test.js",
"tools/mirror/**",
"tests/cloudflare-composite-index.test.js"   // 上流で実データ部分が分離されたら外す
// trit-logic を devDependencies に足さない場合のみ
"tests/trit.test.js",
"tests/ai-image-policy.test.js"
// CLAUDE.md を @ 取り込みのまま残す場合のみ
"tests/agent-instructions.sync.test.js"      // ※外すと指示書ズレの検出も失うので、CLAUDE.md を合わせる方を推奨
```

## 5. Dependabot

| リポジトリ | open PR | 更新ジョブ |
| --- | --- | --- |
| 上流 | [#117](https://github.com/radiann-kswg/100BeautiesLab_CreationsDB/pull/117)（playwright 1.65.2）・[#118](https://github.com/radiann-kswg/100BeautiesLab_CreationsDB/pull/118)（glob 15.0.0・メジャー）いずれも本日作成 | 12-07 00:11 UTC の 3 ジョブ success |
| 中流 | [#29](https://github.com/radiann-kswg/JsonCharacterDB-Framework/pull/29)（playwright 1.65.2）・[#30](https://github.com/radiann-kswg/JsonCharacterDB-Framework/pull/30)（glob 15.0.0・メジャー）いずれも本日作成 | 12-07 00:11 UTC の 3 ジョブ success |
| 下流 | 0 件 | **11-16 以降すべて cancelled**（最終 12-01 17:39 UTC）。本日 12-07 の週次ジョブはまだ記録に無い。原因は前回からの見立てどおり「Dependabot on self-hosted runners」設定とみている（User 側の設定待ち） |

放置されている PR は無い。glob 15 はメジャー更新なので、merge 前に `npm test` の通過を確認したい。

## 6. Pages 軽量化（要点。詳細は同日の `_pages-perf.md`）

- 中流: `pages.yml` は `_site` ホワイトリスト（変化なし）。現 `develop` の公開物は 3.40 MB。今回分を merge すると書体同梱で **約 18.2 MB** に増える見込み。
- 下流: 変化なし（`_site` ホワイトリスト・43.2 MB / 269 ファイル・同期差分 0）。

## 7. 次にやるべき 1 手

1. 上の要相談 3 点（trit-logic を devDependencies に足すか / `CLAUDE.md` を上流と同じ薄い入口にするか / 書体・ブランド表示を受け入れるか）を決める。
2. 決まった exclude を `.sync/upstream.json` に足したら **`npm run sync:update` を再実行**（ベンダーブランチ `5dc64ed` には全 75 件が入ったまま）。
3. `git merge upstream/creationsdb` → `npm test`。コンフリクト見込みは **0 件**（`merge-tree` 実測）。テストが落ちる見込みのファイルは §3 の 5 件。
