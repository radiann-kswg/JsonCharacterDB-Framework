/**
 * pages/characters.js の画像別クレジット（Images_Credits）表示テスト
 *
 * 依頼イラスト等、CC BY-NC 4.0 の対象外となる画像のキャプションに、
 * 作者名・作品 URL・対象外の注記が日英で付くことと、クレジットの無い画像は
 * 従来どおりのキャプションになることを確認する。
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const loadJson = (rel) => JSON.parse(readFileSync(join(repoRoot, rel), 'utf-8'));

const FIELD = 'commissioned_PNGPath';

/** テスト用の架空レコード（実データの作者名に依存しない） */
const record = {
	Num: 999,
	Name: 'テスト',
	Images: { [FIELD]: ['credited', 'jp-only', 'en-only', 'uncredited'] },
	Images_Credits: {
		[FIELD]: {
			credited: { Artist_JP: '作者甲', Artist_EN: 'Artist Ko', URL: 'https://example.com/works/1' },
			'jp-only': { Artist_JP: '作者乙' },
			'en-only': { Artist_EN: 'Artist Otsu', URL: 'https://example.com/works/2' }
		}
	}
};

function createDom(lang) {
	return new JSDOM('<!DOCTYPE html><html lang="ja"><body></body></html>', {
		url: `http://127.0.0.1:5500/pages/characters.html?c=NumberTales/Primary/Num:999&lang=${lang}`
	});
}

function installDomGlobals(dom) {
	globalThis.window = dom.window;
	globalThis.document = dom.window.document;
	globalThis.location = dom.window.location;
	globalThis.Node = dom.window.Node;
	globalThis.HTMLElement = dom.window.HTMLElement;
	globalThis.sessionStorage = dom.window.sessionStorage;
	globalThis.localStorage = dom.window.localStorage;
	globalThis.URL = dom.window.URL;
	globalThis.URLSearchParams = dom.window.URLSearchParams;
	Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
	globalThis.fetch = async () => {
		throw new Error('Unexpected fetch in pages.characters.image-credits.test.js');
	};
}

let mod;
let dom;

beforeAll(async () => {
	globalThis.__CHARACTERS_TEST_MODE__ = true;
	dom = createDom('jp');
	installDomGlobals(dom);
	mod = await import(`${pathToFileURL(join(repoRoot, 'pages/characters.js')).href}?image-credits-test=${Date.now()}`);
});

beforeEach(() => {
	mod.__resetCharactersTestState();
	mod.__setCharactersTestState({ globalMeta: loadJson('data/db_meta.json') });
});

afterEach(() => {
	mod.__resetCharactersTestState();
});

afterAll(() => {
	delete globalThis.__CHARACTERS_TEST_MODE__;
	if (dom) dom.window.close();
});

describe('formatImageCredit', () => {
	it('日本語は作者名・URL・対象外の注記を全角括弧で付ける', () => {
		expect(mod.__formatImageCreditForTest(record, FIELD, 'credited', 'jp'))
			.toBe('絵: 作者甲（https://example.com/works/1）／CC BY-NC 対象外');
	});

	it('英語は Artist_EN を使い、半角括弧と英語の注記を付ける', () => {
		expect(mod.__formatImageCreditForTest(record, FIELD, 'credited', 'en'))
			.toBe('Art: Artist Ko (https://example.com/works/1) / not covered by CC BY-NC');
	});

	it('片方の言語の作者名が無ければもう一方へフォールバックし、URL が無ければ省く', () => {
		expect(mod.__formatImageCreditForTest(record, FIELD, 'jp-only', 'en'))
			.toBe('Art: 作者乙 / not covered by CC BY-NC');
		expect(mod.__formatImageCreditForTest(record, FIELD, 'en-only', 'jp'))
			.toBe('絵: Artist Otsu（https://example.com/works/2）／CC BY-NC 対象外');
	});

	it('クレジットの無い画像・別フィールド・文字列以外の値は空文字を返す', () => {
		expect(mod.__formatImageCreditForTest(record, FIELD, 'uncredited', 'jp')).toBe('');
		expect(mod.__formatImageCreditForTest(record, 'arts_PNGPath', 'credited', 'jp')).toBe('');
		expect(mod.__formatImageCreditForTest(record, FIELD, { _DBCrossLinkPath: {} }, 'jp')).toBe('');
		expect(mod.__formatImageCreditForTest({ Images: record.Images }, FIELD, 'credited', 'jp')).toBe('');
	});
});

describe('shared 層の built-in helper', () => {
	it('整形本体は lib/wrapper-common.js のレジストリにあり、pages 側は委譲するだけ', () => {
		const registry = globalThis.CharacterValueWrapperRegistry;
		expect(typeof registry?.formatImageCredit).toBe('function');
		for (const [raw, lang] of [['credited', 'jp'], ['credited', 'en'], ['jp-only', 'en'], ['uncredited', 'jp']]) {
			expect(mod.__formatImageCreditForTest(record, FIELD, raw, lang))
				.toBe(registry.formatImageCredit(record, FIELD, raw, lang));
		}
	});
});

describe('buildImageGallery のキャプション', () => {
	const imageFields = [{ field: FIELD, type: '#PNGFileName[]', labelJP: '依頼イラスト', labelEN: 'Commissioned', category: 'commissioned', order: 0 }];

	it('クレジット付きの画像だけキャプションに作者表示が付き、無い画像は従来どおり', async () => {
		const gallery = await mod.__buildImageGalleryForTest('#Works_NumberTales', record, imageFields, 'Primary');
		const captions = gallery.map((item) => item.caption);
		expect(captions).toHaveLength(4);
		expect(captions[0]).toBe('依頼イラスト (1/4) 絵: 作者甲（https://example.com/works/1）／CC BY-NC 対象外');
		expect(captions[1]).toBe('依頼イラスト (2/4) 絵: 作者乙／CC BY-NC 対象外');
		expect(captions[3]).toBe('依頼イラスト (4/4)');
	});
});
