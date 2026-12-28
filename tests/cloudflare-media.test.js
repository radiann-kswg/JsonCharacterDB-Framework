/**
 * cloudflare-media.test.js — VRM / GLB / MP4 の R2 配信（media.js）と同期（sync-media.mjs）の検査
 *
 * @description
 *   R2 と Cloudflare API は模擬し、外部へは接続しない。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import worker from '../pkg/cloudflare/worker.js';
import { mediaTypeOf } from '../pkg/cloudflare/media.js';
import {
	createR2Client,
	encodeMedia,
	listTrackedMedia,
	pruneMedia,
	syncMedia
} from '../pkg/cloudflare/scripts/sync-media.mjs';

const repoRoot = join(import.meta.dirname, '..');
const MP4 = 'data/Works_UnauthedLogica/MP4s/DB_PrimaryMobs/transform/a,b.mp4';
const VRM = 'data/Works_NumberTales/VRMs/DB_Primary/corefolder/16/a.vrm';
const JSON_KEY = 'data/Works_NumberTales/DataBases/db_Primary.json';

/** R2 バインディングの最小の模擬 */
function makeBucket(files) {
	const meta = (key) => {
		const { body, md5 } = encodeMedia(key, Buffer.from(files[key]));
		return { bytes: body, size: body.length, etag: md5, httpEtag: `"${md5}"` };
	};
	return {
		head: vi.fn(async (key) => (key in files ? meta(key) : null)),
		get: vi.fn(async (key, { range, onlyIf } = {}) => {
			if (!(key in files)) return null;
			const { bytes, ...object } = meta(key);
			if (onlyIf?.etagDoesNotMatch === object.etag) return object;
			if (!range) return { ...object, body: bytes };
			const [, from, to] = range.get('Range').match(/^bytes=(\d*)-(\d*)$/);
			const offset = from ? Number(from) : object.size - Number(to);
			if (offset >= object.size) throw new Error('get: The requested range is not satisfiable (10039)');
			const end = from && to ? Math.min(Number(to) + 1, object.size) : object.size;
			return { ...object, body: bytes.subarray(offset, end), range: { offset, length: end - offset } };
		})
	};
}

const request = (key, init) =>
	new Request(`https://example.invalid/${key.split('/').map(encodeURIComponent).join('/')}`, init);

/** GitHub Pages への受け渡しを模擬する */
function stubPages(status = 200) {
	const pages = vi.fn(async () => new Response('from pages', { status }));
	vi.stubGlobal('fetch', pages);
	return pages;
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('R2 からの配信', () => {
	it('MP4 は全体と、指定された範囲を返す', async () => {
		const env = { BUCKET: makeBucket({ [MP4]: '0123456789' }) };
		const full = await worker.fetch(request(MP4), env, {});
		expect(full.status).toBe(200);
		expect(full.headers.get('Content-Type')).toBe('video/mp4');
		expect(full.headers.get('Accept-Ranges')).toBe('bytes');
		expect(await full.text()).toBe('0123456789');

		for (const [range, contentRange, text] of [
			['bytes=2-4', 'bytes 2-4/10', '234'],
			['bytes=0-', 'bytes 0-9/10', '0123456789'],
			['bytes=-3', 'bytes 7-9/10', '789']
		]) {
			const res = await worker.fetch(request(MP4, { headers: { Range: range } }), env, {});
			expect(res.status, range).toBe(206);
			expect(res.headers.get('Content-Range')).toBe(contentRange);
			expect(await res.text()).toBe(text);
		}
	});

	it('範囲外の Range は 416、複数範囲は全体、If-Range の版違いは全体を返す', async () => {
		const env = { BUCKET: makeBucket({ [MP4]: '0123456789' }) };
		const get = (headers) => worker.fetch(request(MP4, { headers }), env, {});
		const out = await get({ Range: 'bytes=10-' });
		expect(out.status).toBe(416);
		expect(out.headers.get('Content-Range')).toBe('bytes */10');
		expect((await get({ Range: 'bytes=0-1,3-4' })).status).toBe(200);

		const etag = (await get({})).headers.get('ETag');
		expect((await get({ Range: 'bytes=0-1', 'If-Range': etag })).status).toBe(206);
		const stale = await get({ Range: 'bytes=0-1', 'If-Range': '"old"' });
		expect(stale.status).toBe(200);
		expect(await stale.text()).toBe('0123456789');
	});

	it('VRM は gzip 済みの中身をそのまま返し、変わっていなければ 304 を返す', async () => {
		const env = { BUCKET: makeBucket({ [VRM]: 'glTF' }) };
		const res = await worker.fetch(request(VRM), env, {});
		expect(res.headers.get('Content-Type')).toBe('application/octet-stream');
		expect(res.headers.get('Content-Encoding')).toBe('gzip');
		expect(gunzipSync(Buffer.from(await res.arrayBuffer())).toString()).toBe('glTF');

		// 途中で圧縮形式が変わると ETag に W/ が付く
		const again = await worker.fetch(
			request(VRM, { headers: { 'If-None-Match': `W/${res.headers.get('ETag')}` } }),
			env,
			{}
		);
		expect(again.status).toBe(304);
	});

	it('HEAD は本文なしで大きさを返す', async () => {
		const env = { BUCKET: makeBucket({ [MP4]: '0123456789' }) };
		const res = await worker.fetch(request(MP4, { method: 'HEAD' }), env, {});
		expect(res.status).toBe(200);
		expect(res.headers.get('Content-Length')).toBe('10');
		expect(env.BUCKET.get).not.toHaveBeenCalled();
	});

	it('R2 に無いものとサムネイルは GitHub Pages へ渡す', async () => {
		const pages = stubPages();
		const env = { BUCKET: makeBucket({}) };
		expect(await (await worker.fetch(request(VRM), env, {})).text()).toBe('from pages');
		env.BUCKET.get.mockClear();
		await worker.fetch(request(VRM.replace(/vrm$/, 'png')), env, {});
		expect(env.BUCKET.get).not.toHaveBeenCalled();
		expect(pages).toHaveBeenCalledTimes(2);
	});

	it('同じバケットの JSON と AI 許可表は R2 から返さない', async () => {
		stubPages(404);
		const env = { BUCKET: makeBucket({}) };
		for (const key of [JSON_KEY, 'data/Works_NumberTales/VRMs/../DataBases/db_Primary.json', 'policy/ai-image-policy.json']) {
			await worker.fetch(request(key), env, {});
			await worker.fetch(new Request(`https://example.invalid/data/Works_NumberTales/VRMs/${encodeURIComponent(`../${key}`)}`), env, {});
		}
		expect(env.BUCKET.get).not.toHaveBeenCalled();
	});

	it('R2 の障害時は GitHub Pages の版を返し、無ければ 503 にする', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const env = { BUCKET: { get: async () => { throw new Error('internal error (10001)'); } } };
		stubPages();
		expect((await worker.fetch(request(VRM), env, {})).status).toBe(200);
		stubPages(404);
		expect((await worker.fetch(request(VRM), env, {})).status).toBe(503);
	});
});

describe('wrangler.toml のルート', () => {
	const toml = readFileSync(join(repoRoot, 'pkg/cloudflare/wrangler.toml'), 'utf8');
	const routes = [...toml.matchAll(/^\s*\{ pattern = "database\.numbertales-radiann\.net\/(data\/[^"]*)\*"/gm)].map((m) => m[1]);

	it('Git 管理下の VRM・GLB・MP4 がすべて R2 配信のルートに入る', () => {
		// addon-ai-tag の Worker（creationsdb-api-ai）が同じルートを持つと取り合いになるので、本体だけが持つ
		if (!toml.includes('name = "creationsdb-api"\n') && !toml.includes('name = "creationsdb-api"\r\n')) {
			expect(routes).toEqual([]);
			return;
		}
		const missing = listTrackedMedia(repoRoot).filter((key) => !routes.some((r) => key.startsWith(r)));
		expect(missing).toEqual([]);
	});
});

describe('R2 への同期', () => {
	/** Cloudflare API の模擬。一覧は 1 件ずつページを分ける */
	function makeApi(initial, { corrupt = false, failures = 0 } = {}) {
		const store = new Map(Object.entries(initial));
		const calls = [];
		const fetchImpl = async (url, init = {}) => {
			const method = init.method ?? 'GET';
			if (failures-- > 0) return new Response('busy', { status: 503 });
			const { pathname, searchParams } = new URL(url);
			if (method === 'GET') {
				const at = Number(searchParams.get('cursor') ?? 0);
				const entries = [...store].slice(at, at + 1);
				return Response.json({
					result: entries.map(([key, etag]) => ({ key, etag })),
					result_info: at + 1 < store.size ? { cursor: String(at + 1) } : {}
				});
			}
			const key = decodeURIComponent(pathname.split('/objects/')[1]);
			calls.push([method, key, init.headers['Content-Encoding']]);
			if (method === 'DELETE') store.delete(key);
			else store.set(key, corrupt ? 'broken' : encodeMedia(key, Buffer.from('new')).md5);
			return Response.json({ result: {} });
		};
		return {
			calls,
			store,
			client: createR2Client({ accountId: 'acc', token: 'tok', bucket: 'bkt', fetchImpl, retryMs: 0 })
		};
	}
	const read = () => Buffer.from('new');
	const log = () => {};

	it('中身が違うものだけを送り、一時エラーは再試行する', async () => {
		const api = makeApi({ [JSON_KEY]: 'x', [MP4]: encodeMedia(MP4, read()).md5 }, { failures: 1 });
		const { uploaded, stale } = await syncMedia({ client: api.client, keys: [MP4, VRM], read, log });
		expect(uploaded).toEqual([VRM]);
		expect(stale).toEqual([]);
		expect(api.calls).toEqual([['PUT', VRM, 'gzip']]);
	});

	it('dry-run は書き込まず、送ったあとの照合が合わなければ失敗する', async () => {
		const dry = makeApi({});
		expect((await syncMedia({ client: dry.client, keys: [VRM], read, log, dryRun: true })).uploaded).toEqual([VRM]);
		expect(dry.calls).toEqual([]);
		const bad = makeApi({}, { corrupt: true });
		await expect(syncMedia({ client: bad.client, keys: [VRM], read, log })).rejects.toThrow('一致しません');
	});

	it('prune は Git に無い VRM・動画だけを消し、対象が 0 件なら中止する', async () => {
		const old = VRM.replace('a.vrm', 'old.vrm');
		const api = makeApi({ [JSON_KEY]: 'x', [VRM]: 'y', [old]: 'z' });
		await expect(pruneMedia({ client: api.client, keys: [], log })).rejects.toThrow('0 件');
		expect(await pruneMedia({ client: api.client, keys: [VRM], log })).toEqual([old]);
		expect([...api.store.keys()]).toEqual([JSON_KEY, VRM]);
		expect(() => api.client.remove(JSON_KEY)).toThrow('対象外');
	});

	it('対象の判定は VRMs / MP4s 配下の 3 種類だけ', () => {
		expect(mediaTypeOf(JSON_KEY)).toBeNull();
		expect(mediaTypeOf('data/Works_NumberTales/Images/a.mp4')).toBeNull();
		expect(mediaTypeOf(VRM.replace(/vrm$/, 'png'))).toBeNull();
	});
});
