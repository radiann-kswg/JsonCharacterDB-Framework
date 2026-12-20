/**
 * migrate-common.mjs — D1 マイグレーションスクリプト共通ユーティリティ
 *
 * @description
 *   `migrate.mjs`（R2 ミラー + records/works/dbs 投入）と、AIHints 拡張側の
 *   `migrate-aihints.mjs`（aihints テーブル投入）が共有する処理をまとめる。
 *
 *   両スクリプトは元々ヘルパーを丸ごとコピーして持っており、`d1Execute()` に
 *   後から入った修正（wrangler config の明示・Windows の shell 対応・SQL パスの
 *   相対化）が片側にしか入らず乖離していた。wrangler の起動条件は
 *   **このファイル 1 箇所** に置き、コピーが再発しないようにする。
 *
 * @author 100BeautiesLab.
 * @version 1.0.0
 */

import { readFileSync, readdirSync, statSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ─────────────────────────────────────────────────────────────────────────────
// wrangler 起動条件（呼び出し側からは触らせない）
// ─────────────────────────────────────────────────────────────────────────────

/** wrangler 実行コマンド。
 *  Windows (Node v22+) では .cmd を execFileSync で直接起動できないため
 *  shell オプションを使用する（WRANGLER_CMD は "npx" のまま、shell: true で解決）。
 *  R2 アップロード（migrate.mjs 固有）からも使うため export する。 */
export const WRANGLER_CMD = "npx";
export const WRANGLER_BASE_ARGS = ["wrangler"];

/** Windows では shell: true が必要（.cmd 解決 + パスのスペース対応） */
export const SPAWN_OPTS_BASE = process.platform === "win32" ? { shell: true } : {};

/**
 * 同期的に指定ミリ秒だけ待つ（リトライのバックオフ用）。
 * migrate は逐次処理のスクリプトであり、await へ書き換えずに済ませるため Atomics.wait を使う。
 * @param {number} ms
 */
export function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** wrangler d1 execute の一時エラー（fetch failed 等）に備えた試行回数 */
const D1_MAX_ATTEMPTS = 3;

/** AI 向け許可表を先に無効化し、同期途中・失敗時に古い許可を使わせない。 */
export function invalidateAIImagePolicy({ repoRoot, bucket, dryRun }) {
  if (!/^[a-z0-9-]+$/.test(bucket)) throw new Error("Invalid R2 bucket name");
  const key = "policy/ai-image-policy.json";
  if (dryRun) {
    console.log(`[R2 dry-run] invalidate ${bucket}/${key}`);
    return;
  }
  const file = ".cache/cloudflare/ai-image-policy-invalid.json";
  mkdirSync(join(repoRoot, ".cache/cloudflare"), { recursive: true });
  writeFileSync(join(repoRoot, file), JSON.stringify({ version: 1, complete: false, paths: [], references: [], records: {} }));
  execFileSync(WRANGLER_CMD, [...WRANGLER_BASE_ARGS, "r2", "object", "put", `${bucket}/${key}`,
    "--file", file, "--content-type", "application/json", "--remote"],
    { stdio: "pipe", cwd: repoRoot, ...SPAWN_OPTS_BASE });
}

/** D1 操作時に wrangler.toml の場所を明示するための相対パス（repoRoot 基準）。
 *  cwd を repoRoot に固定しているため wrangler が pkg/cloudflare/ を自動探索できず、
 *  database_id（UUID）を解決できない問題を防ぐ。 */
const WRANGLER_CONFIG_REL = "pkg/cloudflare/wrangler.toml";

/** D1 投入に使う SQL ファイル 1 本あたりの既定文数。 */
const DEFAULT_D1_BATCH_SIZE = 10;

// ─────────────────────────────────────────────────────────────────────────────
// 引数パース
// ─────────────────────────────────────────────────────────────────────────────

/**
 * D1 同期と許可表の更新が別の環境を指していれば、書き込み前に停止する。
 *
 * @param {string[]} argv - `process.argv.slice(2)` 相当
 * @param {{allowPartialSync?: boolean}} options - R2 のみ・D1 のみを実装する呼出元だけが指定する
 */
export function parseCommonArgs(argv, { allowPartialSync = false } = {}) {
  const { values } = parseArgs({ args: argv, options: {
    "dry-run": { type: "boolean" }, clean: { type: "boolean" },
    "repo-root": { type: "string" }, "db-id": { type: "string" }, bucket: { type: "string" },
    ...(allowPartialSync && { "r2-only": { type: "boolean" }, "d1-only": { type: "boolean" } }),
  } });
  const r2Only = values["r2-only"] === true;
  const d1Only = values["d1-only"] === true;
  if (r2Only && d1Only) throw new Error("--r2-only と --d1-only は同時に指定できません");

  // wrangler.toml の本番 D1 は名前・binding・UUID のいずれで指定しても同じ同期先。
  const productionDb = "creationsdb-d1";
  const productionBucket = "creationsdb-data";
  const dbId = values["db-id"] ?? productionDb;
  const bucket = values.bucket ?? productionBucket;
  if (!/^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(dbId)) throw new Error("--db-id の値が不正です");
  if (!/^[a-z0-9-]+$/.test(bucket)) throw new Error("--bucket の値が不正です");
  if (dbId.toLowerCase() === productionDb && dbId !== productionDb) {
    throw new Error(`本番 --db-id の表記は ${productionDb} です`);
  }
  const isProductionDb = dbId === "DB" || dbId === productionDb ||
    dbId.toLowerCase() === "b8bf7187-1966-4831-88d2-2b8906cfa745";
  if (!r2Only && isProductionDb !== (bucket === productionBucket)) {
    throw new Error("D1 と R2 の環境が一致しません。検証用の --db-id と --bucket は対で指定してください");
  }
  return {
    getArg: name => values[name.slice(2)], // addon-ai-tag の呼出元でも同じ解析結果を使う
    dryRun: values["dry-run"] === true, clean: values.clean === true,
    r2Only, d1Only, dbId, bucket,
    repoRoot: resolve(values["repo-root"] ?? join(__dirname, "../../..")),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// ファイル・値のユーティリティ
// ─────────────────────────────────────────────────────────────────────────────

/**
 * JSON ファイルを読み込んでパース。失敗時は null を返す。
 *
 * @param {string} filepath
 * @param {string} [tag] - 警告ログの接頭辞（"migrate" / "aihints"）
 * @returns {unknown}
 */
export function readJson(filepath, tag = "migrate") {
  try {
    return JSON.parse(readFileSync(filepath, "utf8"));
  } catch {
    console.warn(`[${tag}] ⚠️  JSON 読み込み失敗: ${filepath}`);
    return null;
  }
}

/**
 * ディレクトリを再帰的に探索して .json ファイルを列挙する。
 *
 * @param {string} dir
 * @param {string[]} result
 * @returns {string[]}
 */
export function findJsonFiles(dir, result = []) {
  if (!existsSync(dir)) return result;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      findJsonFiles(full, result);
    } else if (entry.endsWith(".json")) {
      result.push(full);
    }
  }
  return result;
}

/**
 * SQL 文字列エスケープ（シングルクォートを重ねる）
 *
 * @param {string|null|undefined} s
 * @returns {string}
 */
export function esc(s) {
  if (s == null) return "NULL";
  return `'${String(s).replace(/'/g, "''")}'`;
}

/**
 * $IndexDef から主インデックスキー（ドット記法）を解決する。
 * フラット型: hashTag そのもの
 * ネスト型（$type が配列）: #IndexListKey > #Number > 先頭要素 の優先順で子を選択
 *
 * @param {object|undefined} indexDef
 * @returns {string}
 */
export function resolveIdxKey(indexDef) {
  if (!indexDef) return "Num";
  const root  = indexDef.hashTag ?? "Num";
  const types = indexDef.$type;

  if (!Array.isArray(types)) return root;  // フラット型

  // ネスト型: 子要素から主インデックスを選ぶ
  const findChild = (pred) => types.find((t) => typeof t.$type === "string" && pred(t.$type));
  const primary =
    findChild((t) => t.includes("#IndexListKey")) ??
    findChild((t) => t.includes("#Number"))       ??
    types[0];

  return primary ? `${root}.${primary.hashTag}` : root;
}

/**
 * $IndexDef から D1 の `idx_key` と、複合インデックスの子キー一覧を解決する。
 *
 * @description
 *   ネスト型（`$type` が配列）の `$IndexDef` は、子 1 つ（`resolveIdxKey()` が選ぶ `#IndexListKey`）だけでは
 *   レコードを区別できない（例: UnauthedLogica `#DB_PrimaryMobs` は 13 件が `LogicSeries: "74x"`、
 *   FLInvestigator78 は 12 件が `Suit: "Major"`）。そこで `idx_key` をルート名（`Logic` / `Card`）にし、
 *   `idx_value` を子の値を並べた複合トークン（`buildIdxValue()`）にする。
 *   `$slot` を宣言した子（`Num_Badge` のような派生表示用の値）は他の子から決まるため含めない。
 *   フラット型は従来どおり `resolveIdxKey()` の値と `subKeys: null` を返す。
 *
 * @param {object|undefined} indexDef
 * @returns {{ idxKey: string, subKeys: string[]|null }}
 * @example
 * resolveIdxSpec({ hashTag: 'Logic', $type: [{ hashTag: 'LogicSeries' }, { hashTag: 'Num' }] })
 * // => { idxKey: 'Logic', subKeys: ['LogicSeries', 'Num'] }
 */
export function resolveIdxSpec(indexDef) {
  const types = indexDef?.$type;
  if (!Array.isArray(types)) return { idxKey: resolveIdxKey(indexDef), subKeys: null };
  const subKeys = types
    .filter((t) => t && typeof t.hashTag === "string" && !t.$slot)
    .map((t) => t.hashTag);
  return { idxKey: indexDef.hashTag ?? "Num", subKeys };
}

/**
 * 複合トークンの値に含まれる区切り文字（`,` / `:`）と `%` をパーセント表記にする。
 * Worker の `parseCompositeIdxToken()` が `decodeIdxTokenPart()` で戻すので往復できる。
 * 区切り文字を含む値でも migrate を止めない（`--clean` 後に途中で止まると D1 が部分的に空になるため）。
 * @param {string} str
 * @returns {string}
 */
export function encodeIdxTokenPart(str) {
  return String(str).replace(/[%,:]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * 複合インデックスの子の値をトークンに入れる文字列にする。
 *
 * @description
 *   子の型は `#Number_withAbout[]` のように配列や `{ value, about }` を許すことがある。
 *   スカラーはそのまま、要素 1 つの配列はその要素、`{ value }` は `value` を使い、
 *   それ以外（複数要素の配列・`value` の無いオブジェクト）は識別に使えないので null を返す（その子を省く）。
 * @param {unknown} v
 * @returns {string|null}
 */
function idxScalar(v) {
  if (v == null || v === "") return null;
  if (Array.isArray(v)) return v.length === 1 ? idxScalar(v[0]) : null;
  if (typeof v === "object") return "value" in v ? idxScalar(v.value) : null;
  return String(v);
}

/**
 * レコードから D1 の `idx_value` を組み立てる。
 *
 * @description
 *   フラット型は主インデックスの値をそのまま文字列にする（従来どおり）。
 *   ネスト型は `子キー:値` を `$IndexDef` の宣言順に `,` で連結する（値が空・スカラーにできない子は省く）。
 *   値の区切り文字は `encodeIdxTokenPart()` でパーセント表記にする。
 *   形式はキャラシート直リンクの複合インデックス（`lib/viewer-locator.js` の `Suit:Major,SuitNum:16`）と同じ。
 *   Worker の単件取得はこのトークンに対して部分一致（指定した子がすべて一致する 1 件）で引く。
 *
 * @param {object} rec
 * @param {{ idxKey: string, subKeys: string[]|null }} spec - `resolveIdxSpec()` の戻り値
 * @returns {string}
 */
export function buildIdxValue(rec, spec) {
  if (!spec.subKeys) return String(getByPath(rec, spec.idxKey) ?? "");
  const obj = rec?.[spec.idxKey];
  const parts = [];
  for (const key of spec.subKeys) {
    const str = idxScalar(obj?.[key]);
    if (str == null) continue;
    parts.push(`${key}:${encodeIdxTokenPart(str)}`);
  }
  return parts.join(",");
}

/**
 * ドット記法でオブジェクトから値を取得する。
 *
 * @param {object} obj
 * @param {string} path - 例: "Card.Num", "Num"
 * @returns {unknown}
 */
export function getByPath(obj, path) {
  return path.split(".").reduce((cur, k) => cur?.[k], obj);
}

// ─────────────────────────────────────────────────────────────────────────────
// DB 名の解決
// ─────────────────────────────────────────────────────────────────────────────

/** DB ファイル名候補（worker.js の resolveAndFetchDb と同じ優先順） */
export const CONVENTIONAL_FILES = {
  Primary:       "db_Primary.json",
  Secondary:     "db_Secondary.json",
  SemiPrimary:   "db_SemiPrimary.json",
  SelfSecondary: "db_SelfSecondary.json",
  Proxy:         "db_Proxy.json",
  Mobs:          "db_Mobs.json",
};

/**
 * `#DB_Primary` / `#Ref_Society` 等のメタキーから DB 名部分だけを取り出す。
 *
 * @param {string|null|undefined} s
 * @returns {string}
 */
export function stripDbPrefix(s) {
  return (s || "").replace(/^#?(DB|Ref)_/i, "").replace(/^#/, "");
}

/**
 * 先頭 1 文字を大文字化する（DB 名の正規化用）。
 *
 * @param {string} s
 * @returns {string}
 */
export function capitalize(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

// ─────────────────────────────────────────────────────────────────────────────
// 作品ディレクトリの解決
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 作品IDから物理ディレクトリ名を解決する（`Works_Dir` オーバーライド対応）。
 * 物理ディレクトリ名が既定の `Works_<id>` と異なる作品（共通資料の疑似作品等）向け。
 *
 * @param {string} workKey - '#Works_XXX' 形式
 * @param {object} creationWorksMap - グローバル CreationWorks
 * @returns {string}
 */
export function resolveWorkDirForMigrate(workKey, creationWorksMap) {
  const info = creationWorksMap?.[workKey];
  const override = (info && typeof info.Works_Dir === "string") ? info.Works_Dir.trim() : "";
  if (override) return override;
  return workKey.replace(/^#Works_/, "Works_");
}

/**
 * 作品ベースファイル（db_meta.json / db_type.json）を読み込む。
 * `DataBases/` サブフォルダが無ければ直下の同名ファイルを試す
 * （`Works_Dir` オーバーライドで `DataBases/` を持たない作品向け。未検出は想定内のため警告を出さない）。
 *
 * @param {string} dataDir - `data/` の絶対パス
 * @param {string} workDir - 物理ディレクトリ名
 * @param {string} filename - "db_meta.json" | "db_type.json"
 * @param {string} [tag] - 警告ログの接頭辞
 * @returns {object|null}
 */
export function readWorkBaseFile(dataDir, workDir, filename, tag = "migrate") {
  const nestedPath = join(dataDir, workDir, "DataBases", filename);
  if (existsSync(nestedPath)) return readJson(nestedPath, tag);
  return readJson(join(dataDir, workDir, filename), tag);
}

/**
 * DB ファイルを探す基準ディレクトリを解決する。
 * `layer` が `workDir` 自身と一致する場合（`Works_Dir` オーバーライドで workDir と
 * DB_Layer が同名になる共通資料の疑似作品等）はレイヤーセグメントを畳み込み、
 * 二重ディレクトリ（`data/X/X/`）を避ける。
 *
 * @param {string} dataDir - `data/` の絶対パス
 * @param {string} workDir - 物理ディレクトリ名
 * @param {string} layer - `DB_Layer`（既定 "DataBases"）
 * @returns {string}
 */
export function resolveDbBasePath(dataDir, workDir, layer) {
  return (layer && layer !== workDir)
    ? join(dataDir, workDir, layer)
    : join(dataDir, workDir);
}

// ─────────────────────────────────────────────────────────────────────────────
// D1 投入ユーティリティ
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 同じレコードをバッチ再試行で二重投入しない INSERT 文を組み立てる。
 * 索引値が同じ別レコードや、元データにある同一レコードの出現数を維持する。
 * SQLITE_TOOBIG を避けるため、JSON のサイズにかかわらず 1 レコードを 1 文で処理する。
 * @param {string[]} valueParts - 作品・DB・索引・公開区分・検索テキスト・JSON の VALUES 行
 * @returns {string[]}
 */
export function buildRecordInserts(valueParts) {
  const columns = "work_key, db_name, idx_key, idx_value, is_private, searchable_text, data_json";
  const occurrences = new Map();
  return valueParts.map((values) => {
    const occurrence = (occurrences.get(values) ?? 0) + 1;
    occurrences.set(values, occurrence);
    return `WITH incoming (${columns}) AS (VALUES
${values})
INSERT INTO records (${columns})
SELECT * FROM incoming
WHERE (
  SELECT COUNT(*) FROM records AS existing
  WHERE existing.work_key = incoming.work_key
    AND existing.db_name = incoming.db_name
    AND existing.idx_key = incoming.idx_key
    AND existing.idx_value IS incoming.idx_value
    AND existing.is_private = incoming.is_private
    AND existing.searchable_text IS incoming.searchable_text
    AND existing.data_json = incoming.data_json
) < ${occurrence};`;
  });
}

/**
 * D1 への SQL 実行関数を生成する。
 * `dryRun` / `dbId` / 一時 SQL の出力先はスクリプトごとに異なるため、
 * モジュールスコープの定数ではなくここで束ねる。
 *
 * @param {object} opts
 * @param {string} opts.repoRoot - リポジトリルート（wrangler の cwd になる）
 * @param {string} opts.dbId - D1 データベース名
 * @param {boolean} [opts.dryRun] - true なら SQL を実行せず内容だけ出力
 * @param {string} [opts.tmpDirName] - `.cache/<name>/` に一時 SQL を書き出す
 * @param {number} [opts.batchSize] - 1 ファイルあたりの SQL 文数
 */
export function createD1Runner({
  repoRoot,
  dbId,
  dryRun = false,
  tmpDirName = "migrate",
  batchSize = DEFAULT_D1_BATCH_SIZE,
}) {
  /** 一時 SQL ファイルの出力先 */
  const tmpSqlDir = join(repoRoot, ".cache", tmpDirName);

  /**
   * SQL ファイルを wrangler d1 execute で実行する。
   * @param {string} label - ログ表示用ラベル
   * @param {string} sql
   */
  function d1Execute(label, sql) {
    if (!sql.trim()) return;
    if (dryRun) {
      console.log(`[D1 dry-run] ${label}\n${sql.slice(0, 200)}...`);
      return;
    }
    mkdirSync(tmpSqlDir, { recursive: true });
    const tmpFile = join(tmpSqlDir, `${label.replace(/\W+/g, "_")}.sql`);
    writeFileSync(tmpFile, sql, "utf8");
    // --clean で全削除した後の投入途中に 1 回の瞬断（wrangler の "fetch failed"）で落ちると、
    // D1 が欠けたまま残る。呼び出し側は、投入後に応答を受け取れず
    // 同じバッチを実行した場合も結果が変わらない SQL を渡す。
    for (let attempt = 1; ; attempt++) {
      try {
        execFileSync(
          WRANGLER_CMD,
          [...WRANGLER_BASE_ARGS, "--config", WRANGLER_CONFIG_REL, "d1", "execute", dbId, "--file", relative(repoRoot, tmpFile).replace(/\\/g, "/"), "--remote", "--yes"],
          { stdio: "inherit", cwd: repoRoot, ...SPAWN_OPTS_BASE }
        );
        console.log(`[D1] ✓ ${label}`);
        return;
      } catch (err) {
        if (attempt >= D1_MAX_ATTEMPTS) {
          console.error(`[D1] ✗ ${label}: ${err.message}`);
          throw err;
        }
        console.warn(`[D1] ⟳ retry ${attempt}/${D1_MAX_ATTEMPTS - 1}: ${label}`);
        sleepSync(5000 * attempt); // 5s, 10s の線形バックオフ
      }
    }
  }

  /**
   * SQL 文を batchSize 件ごとに分割して実行する。
   * @param {string[]} statements - 再実行可能な SQL 文
   * @param {string} labelPrefix - ログと SQL ファイル名の接頭辞
   */
  function d1ExecuteBatches(statements, labelPrefix) {
    for (let i = 0; i < statements.length; i += batchSize) {
      const chunk = statements.slice(i, i + batchSize);
      d1Execute(`${labelPrefix} [${i + 1}-${i + chunk.length}]`, chunk.join("\n"));
    }
  }

  /**
   * 主キーで置換可能なテーブルへ INSERT 文を分割して実行する。
   * @param {string} table
   * @param {string} columns
   * @param {string[]} valueParts - 各行の VALUES(...) 部分
   * @param {string} labelPrefix
   */
  function d1BatchInsert(table, columns, valueParts, labelPrefix) {
    const statements = valueParts.map((values) =>
      `INSERT OR REPLACE INTO ${table} (${columns}) VALUES\n${values};`
    );
    d1ExecuteBatches(statements, labelPrefix);
  }

  return { d1Execute, d1ExecuteBatches, d1BatchInsert };
}
