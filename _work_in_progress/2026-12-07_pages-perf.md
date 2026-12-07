# 2026-12-07 GitHub Pages 軽量化・高速化の点検（定期・クラウド実行・読み取り専用）

> **`git merge` と `data/` の変更は行っていない。Pages の設定・ワークフロー・Cloudflare 設定も変更していない（点検と提案のみ）。**

## 1. 公開物の中身（`pages.yml`）

| リポジトリ | 組み立て | 判定 |
| --- | --- | --- |
| 上流 | `jekyll-gh-pages.yml`（ビルドとテストを別ジョブ化済み） | 問題なし（前回どおり） |
| 中流 | `npm ci` → `npm test` → `mkdir _site && cp -r index.html README.md LICENSE api docs pages lib svc data _site/` → `path: _site` | ホワイトリスト化済み。`node_modules/`・`.cache/`・`tests/`・`tools/` は載らない |
| 下流 | 同じく `cp -r index.html CNAME LICENCE pages lib data _site/` → `path: _site` | ホワイトリスト化済み |

## 2. 公開サイズ

`github-pages` アーティファクトは中流・下流とも保持期限切れで API から取れなかった（`total_count: 0`）。代わりにワークフローと同じ `cp -r` の対象をクローン上で数えた。

| リポジトリ | 基準コミット | サイズ | 前回 | 変化 |
| --- | --- | --- | --- | --- |
| 上流 | `fccf0f5`（12-06 09:24 UTC のアーティファクト） | 143.7 MB（143,719,997 B） | 前回レポートに同じ定義の値なし | 参考値として記録 |
| 中流 | `c0f1439`（最終デプロイ 12-01） | **3.40 MB / 114 ファイル** | 11-24 のホワイトリスト化で約 4.9 MB → 縮小済み | 変化なし |
| 中流（今回分 merge 後の見込み） | 試し merge | **約 18.2 MB** | — | **+14.8 MB**（`pages/fonts/` の書体 20 ファイル） |
| 下流 | `f108488`（最終デプロイ 12-01） | 43.2 MB / 269 ファイル | 11-23: 43.2 MB / 269 ファイル | 変化なし |

中流の増加は上流 12-05 の共通テーマ（源石ゴシックP Medium/Bold/Heavy の分割 WOFF2 と PenchantManufacture）による。`unicode-range` で分割されており、初回に実際に読まれるのは表示中の字形を含むファイルだけ。上流の計測では SW 制御下の 2 回目以降が一覧 392〜487 ms・相関図 528〜691 ms で予算（1000 ms 未満）内に収まっている（上流 `_work_in_progress/2026-12-05_progress_pages-design-renewal.md`）。

## 3. 退行チェック（コード）

| 観点 | 中流 | 下流 |
| --- | --- | --- |
| `data/**` 取得の `DataFetcher._fetchTextShared()` 経由 | 維持 | 維持 |
| `cache: 'no-store'` | `lib/page-api-bridge.js` と `pages/characters.js` のページ側 3 箇所のみ。**上流と同じ箇所**で SW のデータ取得経路ではない | 同左 |
| `DataFetcher` を迂回する直 `fetch` | 増えていない（上流と同数） | 増えていない |
| `ensureApiSW()` の `reg.update()` | await していない（`.catch()` のみ） | 同左 |
| `tests/sw.datafetcher-memo.test.js` | 存在・21 件通過 | 存在・21 件通過 |
| 全テスト | 57 ファイル / 807 通過（1 skip） | 31 ファイル / 264 通過（1 skip） |
| 今回の上流差分（`lib/` `pages/` `svc/` SW） | `no-store`・直 `fetch`・`reg.update` の追加なし | — |

## 4. キャッシュ設定（実サイト）

**未計測（Windows 側シェルで要計測）。** クラウドコンテナからは github.io と独自ドメインに届かない。前回までの実測と既知の課題を引き継ぐ。

- 下流 `https://secondary-work.numbertales-radiann.jp/` の `/pages/characters.js`・`.css` が `max-age=600`（上流は 14400）。11-16 検出・11-23 も継続。提案は Cloudflare のキャッシュルールで `/pages/*.js` `/pages/*.css` を 14400 に（リポジトリ外設定）。
- 中流が書体を取り込んだ場合、`/pages/fonts/*.woff2` も同じルールに含めたい（GitHub Pages の既定は `max-age=600` で、書体は版を変えない限り中身が変わらない）。

## 5. 提案

1. 中流で今回の上流分を merge するなら、書体の受け入れ（+14.8 MB）を User が判断する。受け入れる場合は merge 後に Windows 側で `pages/characters.html?c=Sample/Primary` と `pages/relations.html` の 2 回目以降の初期化時間を計測し、1000 ms 未満を確認する。
2. 下流の JS/CSS `max-age` は前回からの持ち越し（User 側の Cloudflare 設定）。
3. `relations.html` の初期化（11-02 時点 1.3 秒）は上流の今回の刷新で 528〜691 ms まで下がった計測が出ている。中流が merge すれば同じ改善が入る見込み。
