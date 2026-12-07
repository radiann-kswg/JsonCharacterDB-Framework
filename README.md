<p align="center">
  <img src="./.github/assets/readme/hero.svg" width="100%" alt="JsonCharacterDB-Framework — JSON で書いたキャラクター設定を、キャラシート・相関図・疑似 API として公開する">
</p>

<p align="center">
  <b>JSON でキャラクター設定を管理し、GitHub Pages 上でキャラシート・相関図・疑似 API として公開する静的サイトフレームワーク</b>
</p>

<p align="center">
  <a href="#クイックスタート">クイックスタート</a> ·
  <a href="./docs/json-db-implementation-guide.md">実装ガイド</a> ·
  <a href="#ドキュメント">ドキュメント</a> ·
  <a href="#ライセンスと利用条件">ライセンス</a>
</p>

<p align="center">
  <img alt="License: CC BY-NC 4.0" src="https://img.shields.io/badge/license-CC%20BY--NC%204.0-3a86e0?style=flat-square">
  <img alt="Node.js >= 22.19" src="https://img.shields.io/badge/node-%E2%89%A522.19-2bd4a0?style=flat-square">
  <img alt="No build step" src="https://img.shields.io/badge/build-none-5fd6ff?style=flat-square">
  <img alt="Tests: Vitest" src="https://img.shields.io/badge/tests-vitest-9be9ff?style=flat-square">
</p>

ビルド不要・依存ゼロ（Vanilla JS + Service Worker）。`data/` に JSON を置くだけで、
スキーマ（`db_type.json`）に従って UI が自動生成されます。

> [!NOTE]
> 本リポジトリは [radiann-kswg/100BeautiesLab_CreationsDB](https://github.com/radiann-kswg/100BeautiesLab_CreationsDB)（`develop`）から
> 創作データを除いた汎用部分を切り出したものです。派生実装の例に `radiann-kswg/RadianNs_SecondaryWorksDB`（二次創作作品DB / Private）があります。

<p align="center">
  <img src="./.github/assets/readme/lineage.svg" width="100%" alt="リポジトリの関係: 上流 100BeautiesLab_CreationsDB → 本リポジトリ → 派生 RadianNs_SecondaryWorksDB（同期は一方向）">
</p>

フレームワークの修正は上流で行い、マニフェストで絞り込んで一方向に同期します（[`docs/fork-sync.md`](./docs/fork-sync.md)）。

---

## 何ができるか

<table>
  <tr>
    <td width="58%" valign="top">
      <img src="./.github/assets/readme/screenshot-characters.png" width="100%" alt="キャラシート UI の詳細画面。キャラクター名・画像ギャラリー・基本情報テーブルがスキーマに従って並ぶ">
    </td>
    <td width="42%" valign="top">
      <h3>キャラシート UI</h3>
      <p><code>pages/characters.html</code></p>
      <p>スキーマ駆動でキャラクター詳細を描画します。検索・ファセット絞り込み・直リンク（<code>?c=作品/DB/ID</code>）に対応。表示項目・順序・ラベルは <code>db_type.json</code> の <code>$DefType</code> が決めます。</p>
      <h3>相関図 UI</h3>
      <p><code>pages/relations.html</code></p>
      <p>キャラクター同士の <code>Relation</code> や <code>_DBLink</code> を、三角格子レイアウトのグラフで描画します（cytoscape 同梱）。</p>
    </td>
  </tr>
</table>

| 機能 | 実体 | 説明 |
| --- | --- | --- |
| **キャラシート UI** | `pages/characters.html` | スキーマ駆動でキャラクター詳細を描画。検索・ファセット絞り込み・直リンク対応 |
| **相関図 UI** | `pages/relations.html` | キャラ間の関係を三角格子レイアウトのグラフで描画（cytoscape 同梱） |
| **疑似 API** | `pages/sw.js` + `svc/` + `api/` | Service Worker が `/api/v1/...` を JSON で返す。サーバ不要 |
| **実 API（任意）** | `pkg/cloudflare/` | Cloudflare Workers + R2 + D1(FTS5) で外部公開する場合の実装 |
| **クライアントライブラリ** | `pkg/{nodejs,python,csharp,mcp}/` | DB を外部プログラムから読むための薄いクライアント |
| **英訳補助** | `tools/deepl/`, `tools/deepl_py/` | DeepL 用語集の生成・同期と対訳ドラフト |
| **JSON DB 管理ツール** | `tools/*.mjs` | フィールド順の正規化・列挙値の辞書化・パレット抽出 |

<details>
<summary><b>相関図 UI のスクリーンショット</b></summary>
<br>
<img src="./.github/assets/readme/screenshot-relations.png" width="100%" alt="相関図 UI。左に絞り込みパネル、中央に作品ノードのグラフ、右に詳細パネル">
</details>

---

## しくみ

<p align="center">
  <img src="./.github/assets/readme/architecture.svg" width="100%" alt="構成図。data 配下の db_type.json・db_meta.json・作品別 JSON を Service Worker 疑似 API が読み、参照解決してキャラシート UI と相関図 UI へ返す。任意で Cloudflare Workers 実 API へ同期し、pkg の外部クライアントから読める">
</p>

- **ブラウザ経由（完全 enrich）**: UI → Service Worker（`/pages/v1/`）→ 静的 JSON 読み込み + `_DBLink` / `_Jump` 解決 → キャッシュ → UI
- **外部クライアント経由（軽量 API）**: クライアント → Cloudflare Workers（`/api/v1/`）→ R2（JSON）/ D1（検索）→ レスポンス

仕様の詳細は [`docs/api-sw-spec.md`](./docs/api-sw-spec.md) と [`docs/schema-meta-processing.md`](./docs/schema-meta-processing.md) にあります。

---

## クイックスタート

```bash
git clone https://github.com/radiann-kswg/JsonCharacterDB-Framework.git
cd JsonCharacterDB-Framework
npm install
npx serve .          # 任意の静的サーバで OK
# → http://localhost:3000/pages/characters.html
```

同梱の `data/Works_Sample/` がそのまま表示されれば動作確認は完了です。

### 自分の作品DBを作る

1. `data/Works_Sample/` を `data/Works_<あなたの作品ID>/` へコピーする
2. `data/db_meta.json` の `CreationWorks` に `#Works_<あなたの作品ID>` を追加する
3. `data/Works_<ID>/DataBases/db_type.json` に作品固有フィールドを定義する
4. `data/Works_<ID>/DataBases/db_Primary.json` にキャラクターを追加する
5. `npm test` で整合性を確認する

> [!TIP]
> 詳しい手順とスキーマの書き方は **[docs/json-db-implementation-guide.md](./docs/json-db-implementation-guide.md)** を読んでください。

---

## ドキュメント

| ファイル | 内容 |
| --- | --- |
| [`docs/json-db-implementation-guide.md`](./docs/json-db-implementation-guide.md) | **JSON DB 実装ガイド**（まずここ）。ディレクトリ構成・スキーマ・型・表示制御 |
| [`docs/db-update-guidelines.md`](./docs/db-update-guidelines.md) | データ更新時の運用ルール |
| [`docs/schema-meta-processing.md`](./docs/schema-meta-processing.md) | `db_meta.json` / `db_type.json` の処理仕様 |
| [`docs/viewer-guide.md`](./docs/viewer-guide.md) | キャラシート UI の使い方 |
| [`docs/relations-graph.md`](./docs/relations-graph.md) | 相関図のレイアウト仕様 |
| [`docs/api-sw-spec.md`](./docs/api-sw-spec.md) | 疑似 API のエンドポイント仕様 |
| [`docs/pkg-client-libraries.md`](./docs/pkg-client-libraries.md) | クライアントライブラリの使い方 |
| [`docs/deepl-localization.md`](./docs/deepl-localization.md) | 英訳補助のワークフロー |
| [`docs/deploy-howto.md`](./docs/deploy-howto.md) | GitHub Pages / Cloudflare へのデプロイ |
| [`AGENTS.md`](./AGENTS.md) | AI エージェント向けの正典（技術・運用ルール、ロールプレイ設定） |

---

## AI エージェントと一緒に使う

`AGENTS.md` を正典とした指示書構成に対応しています（Claude / Codex / Copilot）。

- 人格（ロールプレイ）を持たせたい場合は `.agents/roleplay/ROLEPLAY.template.md` を
  `ROLEPLAY.md` にコピーして書き換えてください。既定はロールプレイなしです。
- `npm run agents:build` で `.github/copilot-instructions.md` と `.claude/skills/**` を再生成します。

---

## ライセンスと利用条件

本フレームワークのコード・ドキュメントは **CC BY-NC 4.0** で提供します。

- ✅ 非商用であれば自由に利用・改変・再配布できます（クレジット表記が必要）
- ❌ 商用利用は許可していません

> [!IMPORTANT]
> **`data/` に置くあなたの創作データは、このライセンスの対象外です。**
> データのライセンスはあなた自身が決めて、リポジトリ内に別途明記してください。
> 特に二次創作データを扱う場合は、原作の権利者が定めるガイドラインに従ってください。

同梱している第三者ライブラリのライセンスは [`pages/vendor/THIRD_PARTY_NOTICES.md`](./pages/vendor/THIRD_PARTY_NOTICES.md) を参照してください。

<sub>README の挿図は <code>.github/assets/readme/</code> にあります（SVG は手書き、スクリーンショットは同梱の <code>Works_Sample</code> を表示したもの）。</sub>
