/**
 * sync-media.mjs — VRM / GLB / MP4 を R2 へ同期する
 *
 * @description
 *   Git 管理下の VRM / GLB / MP4 のうち、R2 と中身が違うものだけを送り、送ったあとに全件を照合する。
 *   1 件でも一致しなければ終了コード 1 で終わる。JSON と AI 許可表には触れない（`migrate.mjs` の担当）。
 *   VRM / GLB は gzip してから送る（配信側は `../media.js`）。照合には R2 の ETag（MD5）を使う。
 *
 *   使い方（環境変数 CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID が必要）:
 *     node pkg/cloudflare/scripts/sync-media.mjs [--dry-run] [--prune] [--bucket <名前>] [--repo-root <パス>]
 *       --dry-run  R2 の一覧との差だけを表示する（書き込まない）
 *       --prune    送信はせず、Git から消えた VRM / GLB / MP4 を R2 から消す
 *
 * @author 100BeautiesLab.
 * @version 1.0.0
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { mediaTypeOf } from "../media.js";

const MAX_ATTEMPTS = 3;

/**
 * Git 管理下の対象ファイル（= R2 のキー）を列挙する。
 * 拡張子は合うのに配信対象の置き場所にないものは、公開サイトから見えなくなるので止める。
 * @param {string} repoRoot
 * @returns {string[]}
 */
export function listTrackedMedia(repoRoot) {
  const files = execFileSync("git", ["ls-files", "-z", "--", "data"], { cwd: repoRoot, maxBuffer: 1 << 28 })
    .toString("utf8").split("\0").filter((f) => /\.(vrm|glb|mp4)$/i.test(f));
  const unknown = files.filter((f) => !mediaTypeOf(f));
  if (unknown.length) throw new Error(`配信対象の置き場所・拡張子ではありません:\n${unknown.join("\n")}`);
  return files;
}

/** R2 に置く中身と、その MD5 */
export function encodeMedia(key, raw) {
  const body = mediaTypeOf(key).gzip ? gzipSync(raw, { level: 9 }) : raw;
  return { body, md5: createHash("md5").update(body).digest("hex") };
}

/** Cloudflare REST API の R2 オブジェクト操作（一時エラーは再試行する） */
export function createR2Client({ accountId, token, bucket, fetchImpl = fetch, retryMs = 2000 }) {
  const base = `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${bucket}/objects`;
  // キーの "/" はそのまま、ほかの予約文字だけをエスケープする
  const objectUrl = (key) => `${base}/${key.split("/").map(encodeURIComponent).join("/")}`;

  async function call(url, init = {}) {
    for (let attempt = 1; ; attempt++) {
      let failure;
      let retryable = true;
      try {
        const res = await fetchImpl(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
        if (res.ok) return await res.json();
        failure = `HTTP ${res.status} ${(await res.text()).slice(0, 300)}`;
        retryable = res.status === 429 || res.status >= 500;
      } catch (err) {
        failure = String(err?.cause ?? err);
      }
      if (!retryable || attempt >= MAX_ATTEMPTS) throw new Error(`R2 API ${init.method ?? "GET"} に失敗: ${failure}`);
      await sleep(retryMs * attempt);
    }
  }

  return {
    /** R2 にある対象ファイルの `Map<キー, MD5>`（JSON などは含めない） */
    async list() {
      const found = new Map();
      let cursor;
      do {
        const query = new URLSearchParams({ prefix: "data/", per_page: "1000", ...(cursor ? { cursor } : {}) });
        const page = await call(`${base}?${query}`);
        for (const o of page.result) if (mediaTypeOf(o.key)) found.set(o.key, o.etag.replaceAll('"', ""));
        cursor = page.result_info?.cursor;
      } while (cursor);
      return found;
    },
    put(key, body) {
      const type = mediaTypeOf(key);
      return call(objectUrl(key), {
        method: "PUT",
        body,
        headers: { "Content-Type": type.contentType, ...(type.gzip ? { "Content-Encoding": "gzip" } : {}) },
      });
    },
    remove(key) {
      if (!mediaTypeOf(key)) throw new Error(`対象外のキーは消せません: ${key}`);
      return call(objectUrl(key), { method: "DELETE" });
    },
  };
}

/**
 * 差分だけを送り、送ったあとに全件を照合する
 * @returns {Promise<{ uploaded: string[], stale: string[] }>} stale は Git に無く R2 に残っているキー
 */
export async function syncMedia({ client, keys, read, dryRun = false, log = console.log }) {
  const remote = await client.list();
  const expected = new Map();
  const uploaded = [];
  for (const key of keys) {
    const { body, md5 } = encodeMedia(key, read(key));
    expected.set(key, md5);
    if (remote.get(key) === md5) continue;
    uploaded.push(key);
    log(`[R2] ${dryRun ? "送信予定" : "送信"} ${key} (${(body.length / 1048576).toFixed(1)} MB)`);
    if (!dryRun) await client.put(key, body);
  }
  const stale = [...remote.keys()].filter((key) => !expected.has(key));
  if (!dryRun && uploaded.length) {
    const after = await client.list();
    const broken = keys.filter((key) => after.get(key) !== expected.get(key));
    if (broken.length) throw new Error(`R2 の中身が一致しません:\n${broken.join("\n")}`);
  }
  return { uploaded, stale };
}

/** Git から消えたファイルを R2 からも消す */
export async function pruneMedia({ client, keys, dryRun = false, log = console.log }) {
  if (!keys.length) throw new Error("Git 管理下の対象ファイルが 0 件です。全削除を避けるため中止します");
  const tracked = new Set(keys);
  const stale = [...(await client.list()).keys()].filter((key) => !tracked.has(key));
  for (const key of stale) {
    log(`[R2] ${dryRun ? "削除予定" : "削除"} ${key}`);
    if (!dryRun) await client.remove(key);
  }
  return stale;
}

async function main() {
  const { values } = parseArgs({
    options: {
      "dry-run": { type: "boolean", default: false },
      prune: { type: "boolean", default: false },
      bucket: { type: "string", default: "creationsdb-data" },
      "repo-root": { type: "string", default: "." },
    },
  });
  const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: accountId } = process.env;
  if (!token || !accountId) throw new Error("CLOUDFLARE_API_TOKEN と CLOUDFLARE_ACCOUNT_ID が必要です");

  const repoRoot = resolve(values["repo-root"]);
  const client = createR2Client({ accountId, token, bucket: values.bucket });
  const keys = listTrackedMedia(repoRoot);
  const dryRun = values["dry-run"];
  if (values.prune) {
    const stale = await pruneMedia({ client, keys, dryRun });
    console.log(`完了: ${dryRun ? "削除予定" : "削除"} ${stale.length} 件`);
    return;
  }
  const { uploaded, stale } = await syncMedia({ client, keys, dryRun, read: (key) => readFileSync(join(repoRoot, key)) });
  console.log(`完了: 対象 ${keys.length} 件、${dryRun ? "送信予定" : "送信"} ${uploaded.length} 件、Git に無い R2 のファイル ${stale.length} 件`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
