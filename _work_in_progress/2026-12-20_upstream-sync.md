# 2026-12-20 上流同期（`$VarsDef` 分割ほか・取り込み実施）

> User 依頼「上流のフレームワーク大幅更新を中流・下流へ」による取り込み。クラウドの Claude Code セッションで実施し、作業ブランチ `claude/project-thread-gav34q` の PR として出す。

## 1. 概要

| 項目 | 値 |
| --- | --- |
| 上流 | `radiann-kswg/100BeautiesLab_CreationsDB` @ `develop` = `60ed2c5`（12-20「DB・API構造大幅整備」） |
| 比較基準 | 取り込み済みベンダーコミット `911ffdc`（上流 `fccf0f5`） |
| 未取り込み | 47 件（`data.scenes-numbertales` の exclude 追加前） |
| ベンダーコミット | `332aa12`（ローカル専用。クラウドから push できないため、ローカルで `npm run sync:update` すると上流 `60ed2c5` から同等のものが作られる） |
| merge | ベンダーブランチを作業ブランチへ merge（コンフリクト 4 件を手で解消・下記） |
| `npm test` | **61 ファイル 867 件 green**（1 skip は従来どおり）。`data:order:check`・`agents:check` も成功 |

## 2. 取り込んだ主な内容

- **`$VarsDef` のフィールド別ファイル分割**（上流 12-20）: `General.$VarsDef` の値を `{ "varsDefFile": "enum_Rarity.json" }` の索引にし、実体を各ルートの `VarsDef/` に置く。SW は必要なときだけ辞書を展開し、同じリクエスト内で合成済みメタを共有する。`pkg/nodejs/vars-def.mjs`（`readMetaSync()`）を新設し、Node.js・Python・C# クライアントと R2 投入スクリプトが展開に対応。インライン形式も読める（後方互換）。
- 入れ子の `$EnumLink` の親名解決、単一キー直リンク生成の全件走査の省略（1,000 件で 4.9 秒 → 1.1 秒・上流計測）。
- 会話シーンの逆引き（`lib/section-renders/scene-backlinks.js`）、用語の由来 wrapper（`lib/basic-renders/termOrigin.js`）。
- DB 一覧 API の存在確認 `HEAD` の並列化（上流 #137/#140）。

## 3. コンフリクトと中流固有の扱い

| ファイル | 解消 |
| --- | --- |
| `api/index.html` | 中流版のまま（上流の差はテーマ・書体の読み込みだけ） |
| `pages/characters.html` / `pages/relations.html` | `asset-version` は上流の値、`fonts.css` は入れない。**上流が足した Google S2 の favicon（`<link rel="icon">`）は外した**（12-18 User 方針） |
| `pages/characters.js` | 中流の画像名ガードの注釈を残した（処理は上流と同一） |

## 4. 中流のデータを新形式へ移行

- `data/db_meta.json` の `General.$VarsDef` 21 定義を `data/VarsDef/` に分割（`def_` 9・`enum_` 9・`dict_` 3）。ファイル名の接頭辞は上流の規則（`$Def_*`→`def_`、`$EnumDef_*`→`enum_`、`#List_*`/`$EnumLink_*`→`dict_`）どおり。
- `readMetaSync()` で展開した結果が分割前の `data/db_meta.json` と JSON として完全一致することを確認。
- `Works_Sample` の作品メタ・資料メタは `$VarsDef` を持たないので変更なし。

## 5. スタイル

- 上流が直した番号チップ（`.chip.accent`）の文字色 `white` → `var(--bg)` を中流の `characters.sass` / `.css` にも 1 行ずつ適用（中流の `--accent` #5fd6ff でも白文字は低コントラストだったため）。スタイルシート自体は引き続き同期対象外。

## 6. マニフェスト

- `exclude` に `tests/data.scenes-numbertales.test.js` を追加（Works_NumberTales 前提）。データ非依存の `tests/data.scenes.test.js` は取り込んだ。
- `tests/cloudflare-record-migration.test.js` は中流でも通るので取り込んだ（下流では exclude 予定）。

## 7. 未確認

- ブラウザでの実表示とロード性能の計測（性能予算 1000ms）はクラウドから未実施。上流の計測では初回はファイル分割でリクエストが増え、再訪は 1 秒未満。中流は定義 21 本なので増分は小さい見込み。
