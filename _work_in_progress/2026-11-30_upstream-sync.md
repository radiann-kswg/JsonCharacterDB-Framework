# 2026-11-30 上流同期の定期点検（JsonCharacterDB-Framework）

> **`git merge` と `data/` の変更は行っていない**（`npm run sync:update` までの読み取り中心の調査と提案）。
> コード・ワークフロー・`.sync/upstream.json` も書き換えていない。

## 点検の前提

| 項目 | 値 |
| --- | --- |
| 点検日時 | 2026-11-30 01:00 頃 UTC（scheduled task `weekly-fork-sync-pages-check`） |
| 上流 | `100BeautiesLab_CreationsDB` @ develop `2e593e2` |
| 比較基準 | 取り込み済みベンダーコミット `2901f0e`（上流 `4a0534a`）※接ぎ木は健在（「比較基準: HEAD」ではない） |
| 同期対象ファイル数 | 178 |
| 未取り込み | **2 件**（M 2） |
| ベンダーブランチ | `upstream/creationsdb` を `15c42a2`（上流 `2e593e2` を取り込み）へ更新済み |

## 差分 2 件の分類

上流の由来はどちらも `2e593e2 docs(roleplay): @RelationComments の対象に RelationTo_* / RelationOriginalTo_* を明記`（2026-11-28）。
上流 `CHANGELOG.md` の理由: 関係を別 DB 宛てフィールドへ付け替えたキャラの一言がロールプレイプロンプトから落ちるのを防ぐため。

### 取り込むべき — 2 件

| ファイル | 変更 | 判断理由 |
| --- | --- | --- |
| `tools/build-roleplay-prompts.mjs` | `@RelationComments` が `Relation` に加えて `RelationTo_*` / `RelationOriginalTo_*` の台詞も拾う（+7/−2 行） | 上流のバグ修正。拾う範囲は `lib/section-renders/relation.js` の match と同じで整合する。中流に意図的な差分は無く（`git diff upstream/creationsdb develop` が空）、このファイルを import するテストも中流には無いので `npm test` への影響は無い見込み |
| `docs/roleplay-prompt-generation.md` | 上記の挙動を 1 行追記 | ツール変更と対になる説明。中流に意図的な差分なし |

### 要注意 — 0 件

### 要相談 — 0 件

## Dependabot open PR（radiann-kswg 3 リポジトリ・2026-11-30 01:10 UTC 時点）

| リポジトリ | PR | 内容 | 作成 |
| --- | --- | --- | --- |
| 100BeautiesLab_CreationsDB | #81 | vitest 5.1.1 → 5.1.2（dev-minor-patch） | 2026-11-30 |
| 100BeautiesLab_CreationsDB | #80 | actions/checkout 6 → 7（actions-all） | 2026-11-30 |
| JsonCharacterDB-Framework | #25 | vitest 5.1.1 → 5.1.2 | 2026-11-30 |
| JsonCharacterDB-Framework | #24 | actions/checkout 6 → 7 | 2026-11-30 |
| RadianNs_SecondaryWorksDB | — | コネクタからは 0 件（private のため見えていない可能性あり） | — |

どれも今朝作られたもので、放置されている PR は無い。checkout v7 は `pull_request_target` / `workflow_run` での fork PR チェックアウトを既定で拒否する破壊的変更を含むが、
Pages / テストのワークフローは `push` / `pull_request` 起点なので影響は無い見込み。

## GitHub Pages 軽量化・高速化の点検

計測値は `./.cache/pages-perf/latest.json`（前回分は `prev.json`）。前回は 2026-11-23 03:46 UTC。

| 指標 | 今回 | 前回比 |
| --- | --- | --- |
| 追跡ファイル数 / 合計 | 262 / 4.99 MB | +9 / +99 KB |
| `pages/characters.js` 静的 import グラフ | 28 モジュール / 176.3 KB gzip | −1 / **−5.3 KB** |
| `pages/relations.js` 静的 import グラフ | 14 モジュール / 116.0 KB gzip | ±0 / +0.2 KB |
| `index.html` + CSS | 1.0 KB + 10.3 KB gzip | ±0 |
| Service Worker（`svc/sw.js`） | 0.7 KB gzip | ±0 |
| 実サイト `/`（`radiann-kswg.github.io/JsonCharacterDB-Framework/`） | 200 / TTFB 0.34 s / 989 B gzip / `max-age=600` | ほぼ同じ |
| 公開物への混入（`/tests/…` `/tools/…` `/AGENTS.md`） | **404** | 前回 200 → 解消 |
| `/docs/api-sw-spec.md` | 200 | 変化なし（`pages.yml` の `cp` で意図的に載せている） |
| `/node_modules/vitest/package.json` | 404 | — |

- 2026-11-23 に入れた `_site` へのホワイトリスト方式（`cp -r index.html README.md LICENSE api docs pages lib svc data _site/`）が効いていて、開発用ファイルは公開物から消えている。
- 大きいファイル上位は `pages/vendor/cytoscape/cytoscape.esm.min.js`（434 KB）・`pages/vendor/three/build/three.core.min.js`（385 KB）・`pages/characters.js`（373 KB）。前者 2 つは操作時の動的 `import()` なので初回表示には乗らない。

**改善案: 新規なし。** 悪化した値も無い。

## 次にやるべき 1 手

```powershell
git merge upstream/creationsdb
```

```powershell
npm.cmd test
```

コンフリクト見込みのファイルは無い（2 件とも中流に意図的な差分なし）。merge 後は下流で `npm run sync:check` を回すと、`docs/roleplay-prompt-generation.md` の追記 1 行が下流の未取り込みに加わる
（`tools/build-roleplay-prompts.mjs` は下流で exclude 済みなので降りない）。
