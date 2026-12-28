# 2026-12-28 上流同期の競合解消（[#37](https://github.com/radiann-kswg/JsonCharacterDB-Framework/issues/37)）

## 目的と範囲

main の `develop`（`b9b1803e`）で進行中だった `upstream/creationsdb`（`b466f834`）のマージを対象に、競合 18 件を解消し、ステージした。新たなマージやコミットは行っていない。

- [同期手順](../docs/fork-sync.md)と[マニフェスト](../.sync/upstream.json)に従い、Issue 掲載の上流 `44b93b6` と現在の取り込み元 `1f6311f` を照合した。両者とも同期対象 186 ファイルのパス・モード・内容がベンダー版と一致する。
- Git の共通祖先は `3b6a1580`（上流 `5f947a3`）。[前回](2026-12-20_upstream-sync.md)取り込んだ `332aa125`（上流 `60ed2c5`）より古く、既に解決したテーマやスタイルの変更も再びマージ対象になった。
- `332aa125` から `b466f834` までの 26 ファイルが今回の同期差分。ステージしたファイル名と変更種別の一致を確認した。これに中流の [CHANGELOG](../CHANGELOG.md) と本ログを加えた。`data/`、マニフェスト、依存定義、配信設定に変更はない。

## 解消内容

| 対象 | 判断 |
| --- | --- |
| `api/index.html`・`api/stylesheet.*`、`pages/characters.*`・`pages/relations.*` のスタイル、相関図 HTML と構成テスト | 中流版を保持。自動適用されていた API 用スタイルの削除とテーマ参照も取り消した。 |
| `pages/characters.html`・`pages/characters.js` | `asset-version` を `2026.12.28.1` に更新。前回からの JS 差分だけを適用し、辞書なし構成の判定、画像の空値対策、`headerPills` の重複抑止を保持した。 |
| `lib/graph/`・`lib/section-renders/`・`pkg/`・`tools/`・`docs/` | バッジ、VRM・GLB・MP4、WIP 判定、R2 配信、圧縮、配色取得を同期。圧縮手順と Cloudflare の README は中流で使えるコマンドに合わせた。 |
| `tests/` | バッジとメディア用スロットは小さな定義で検証。上流作品の VRM 宣言値を照合する 1 件は該当作品が存在する環境で実行する。再生制御・拡張子・AI 生成と WIP の表示テストは常時実行。 |

## 検証

- `git ls-files -u` は空で、`git diff --cached --check`、`npm run agents:check`、`npm run data:order:check` は成功。`node tools/compress-media.mjs` は対象 0 件。
- `npm test` は 64 ファイルで 903 件成功、2 件スキップ（既存の実年齢照合、上流作品の VRM 宣言）。空の DOM で読み込む `pages.characters.value-format.test.js` の初期化エラー出力は、変更前にも同じ条件で再現し、前後とも 27 件成功。
- ローカル HTTP と Chrome で Sample/Primary の一覧、該当なしと名前一致の絞り込み、詳細と一覧の往復、相関図の描画と検索、API ページのスタイルを確認。ページ例外なし。

| 初期化の測定対象 | 変更前の初回 / 再訪 3 回（ms） | 解消後の初回 / 再訪 3 回（ms） | サーバーで観測した data JSON の GET 数（初回 / 再訪、前後同数） |
| --- | --- | --- | --- |
| キャラシートの初期化完了ログ | 284.6 / 58.1・55.3・60.0 | 189.9 / 49.9・48.7・47.8 | 39 / 4 |
| 相関図の遷移開始から統計表示・読み込み表示解除まで | 410.0 / 135.4・124.6・165.5 | 296.7 / 126.4・124.4・150.4 | 42 / 4 |

相関図には同名の完了ログがないため DOM で測定した。再訪時はすべて SW 制御下で 1,000 ms 未満。各最終回は CPU プロファイルを採取した。初回のグローバルメタ再取得と、サンプルにない Localization / Dictionaries の任意 JSON への重複要求・404 は変更前後で同じだった。

## 残件

- マージコミットは未作成。`npm run sync:check:offline` は HEAD の履歴を比較するため、現段階では `332aa125` 基準の 26 件を報告する（終了コード 1）。`origin/develop` の先行 2 コミットは依存更新で、今回のマージに含めていない。
- Cloudflare への反映、実メディアを使った再生、公開環境での確認は未実施。
