/**
 * media.js — VRM / GLB / MP4 を R2 から配信する
 *
 * @description
 *   `wrangler.toml` の `/data/Works_<作品>/VRMs/*`・`/MP4s/*` ルートで受けたリクエストのうち、
 *   MEDIA_TYPES の拡張子だけを R2 から返す。R2 に無いもの・サムネイル等は GitHub Pages（オリジン）へ渡す。
 *   R2 のキーはリポジトリ内のパスと同じ（投入は `scripts/sync-media.mjs`）。
 *
 *   VRM / GLB は gzip 済みの中身を R2 に置き、そのまま返す（GitHub Pages も gzip で返しており、
 *   無圧縮にすると転送量が約 2.6 倍になるため）。MP4 は無圧縮で置き、Range（途中再生）に応える。
 *
 * @author 100BeautiesLab.
 * @version 1.0.0
 */

/** 拡張子 → 配信時の Content-Type と、R2 に gzip 済みで置くか */
export const MEDIA_TYPES = {
  vrm: { contentType: "application/octet-stream", gzip: true },
  glb: { contentType: "model/gltf-binary", gzip: true },
  mp4: { contentType: "video/mp4", gzip: false },
};

/** R2 から返してよいキー。同じバケットの JSON（非公開レコードを含む）や AI 許可表へは届かせない */
const MEDIA_KEY_RE = /^data\/Works_[A-Za-z0-9_]+\/(?:VRMs|MP4s)\/.+\.(vrm|glb|mp4)$/;

/** ブラウザキャッシュ（GitHub Pages と同じ 10 分。以後は ETag で確認する） */
const CACHE_CONTROL = "public, max-age=600";

/**
 * R2 のキーから配信設定を引く。対象外なら null
 * @param {string} key
 * @returns {{ contentType: string, gzip: boolean } | null}
 */
export function mediaTypeOf(key) {
  const m = MEDIA_KEY_RE.exec(key);
  return m ? MEDIA_TYPES[m[1]] : null;
}

/** `/data/...` のパス → R2 のキー（不正なパーセント表記は null） */
function keyFromPathname(pathname) {
  try {
    return decodeURIComponent(pathname.slice(1));
  } catch {
    return null;
  }
}

/** ヘッダー値から ETag の中身（R2 の MD5）を取り出す。`W/` の有無は問わない */
function etagOf(value) {
  return value?.match(/"([^"]+)"/)?.[1];
}

/**
 * R2 から取得する。範囲外の Range は 416 を表す `{ size }` だけを返す
 * @returns {Promise<{ object?: object|null, size?: number }>}
 */
async function getObject(bucket, key, range, etagDoesNotMatch) {
  const options = {};
  if (range) options.range = new Headers({ Range: range });
  if (etagDoesNotMatch) options.onlyIf = { etagDoesNotMatch };
  try {
    return { object: await bucket.get(key, options) };
  } catch (err) {
    // 10039 = 範囲外の Range（https://developers.cloudflare.com/r2/api/error-codes/）
    if (!range || !String(err?.message).includes("(10039)")) throw err;
    const head = await bucket.head(key);
    return head ? { size: head.size } : { object: null };
  }
}

/**
 * `/data/...` のリクエストに応答する
 * @param {Request} request
 * @param {object} env - Workers バインディング (BUCKET)
 * @returns {Promise<Response>}
 */
export async function handleMediaRequest(request, env) {
  const key  = keyFromPathname(new URL(request.url).pathname);
  const type = key && mediaTypeOf(key);
  if (!type || (request.method !== "GET" && request.method !== "HEAD")) return fetch(request);

  try {
    const headers = new Headers({
      "Content-Type": type.contentType,
      "Cache-Control": CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
    });
    if (type.gzip) headers.set("Content-Encoding", "gzip");
    else headers.set("Accept-Ranges", "bytes");
    // gzip 済みの中身を二重に圧縮させない
    const init = { headers, ...(type.gzip ? { encodeBody: "manual" } : {}) };

    if (request.method === "HEAD") {
      const head = await env.BUCKET.head(key);
      if (!head) return fetch(request);
      headers.set("ETag", head.httpEtag);
      if (!type.gzip) headers.set("Content-Length", String(head.size));
      return new Response(null, init);
    }

    // 単一範囲の Range だけを扱う（複数範囲・書式外は RFC 9110 に従い無視して全体を返す）
    const rangeHeader = request.headers.get("Range") ?? "";
    let range = !type.gzip && /^bytes=(?:\d+-\d*|-\d+)$/.test(rangeHeader) ? rangeHeader : null;
    const ifNoneMatch = etagOf(request.headers.get("If-None-Match"));
    let { object, size } = await getObject(env.BUCKET, key, range, ifNoneMatch);

    // If-Range の版が今の版と違うときは、途中からではなく全体を返す
    const ifRange = request.headers.get("If-Range");
    if (range && ifRange && object !== null && (!object || etagOf(ifRange) !== object.etag)) {
      range = null;
      ({ object, size } = await getObject(env.BUCKET, key, null, ifNoneMatch));
    }

    if (size !== undefined) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    }
    if (!object) return fetch(request);

    headers.set("ETag", object.httpEtag);
    if (!object.body) {
      headers.delete("Content-Encoding");
      return new Response(null, { status: 304, headers });
    }
    if (range) {
      const { offset, length } = object.range;
      headers.set("Content-Range", `bytes ${offset}-${offset + length - 1}/${object.size}`);
      return new Response(object.body, { status: 206, headers });
    }
    return new Response(object.body, init);
  } catch (err) {
    // R2 の障害時は GitHub Pages に残っている版を返す。無ければ 404 ではなく 503 にする（404 は長くキャッシュされるため）
    console.error("[Media]", key, err);
    const fallback = await fetch(request);
    return fallback.status === 404 ? new Response("Media temporarily unavailable", { status: 503 }) : fallback;
  }
}
