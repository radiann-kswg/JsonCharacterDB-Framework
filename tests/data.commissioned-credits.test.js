/**
 * 依頼イラスト（他作家）のクレジット整合
 *
 * @description `Images.commissioned_PNGPath` は CC BY-NC 対象外の他作家の作品。
 * 表示時に作家クレジットを必ず添えるため、全値に `Images_Credits.commissioned_PNGPath[<値>]` があることを検証する。
 * 逆向き（クレジットだけ先にある）は画像の配置待ちとして許容する。
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const FIELD = 'commissioned_PNGPath';

/** data/Works_*\/DataBases/db_*.json のレコード配列を列挙する */
function* records() {
	const dataRoot = join(repoRoot, 'data');
	for (const work of readdirSync(dataRoot)) {
		const dbDir = join(dataRoot, work, 'DataBases');
		if (!work.startsWith('Works_') || !existsSync(dbDir)) continue;
		for (const file of readdirSync(dbDir)) {
			if (!/^db_.+\.json$/.test(file) || /^db_(meta|type)\.json$/.test(file) || /_temp\.json$/.test(file)) continue;
			const json = JSON.parse(readFileSync(join(dbDir, file), 'utf-8'));
			if (!Array.isArray(json)) continue;
			for (const rec of json) yield { where: `${work}/${file}`, rec };
		}
	}
}

describe('依頼イラストのクレジット', () => {
	it('commissioned_PNGPath の全値に作家クレジット（Artist_JP / URL）がある', () => {
		const missing = [];
		for (const { where, rec } of records()) {
			const vals = rec?.Images?.[FIELD];
			if (!vals) continue;
			for (const v of Array.isArray(vals) ? vals : [vals]) {
				const c = rec?.Images_Credits?.[FIELD]?.[v];
				if (!c || !String(c.Artist_JP || c.Artist_EN || '').trim() || !String(c.URL || '').trim()) {
					missing.push(`${where} Num=${rec.Num}: "${v}"`);
				}
			}
		}
		expect(missing, `クレジット欠落:\n${missing.join('\n')}`).toHaveLength(0);
	});

	it('Images_Credits の各エントリは Artist_JP か Artist_EN と URL を持つ', () => {
		const bad = [];
		for (const { where, rec } of records()) {
			const credits = rec?.Images_Credits;
			if (!credits) continue;
			for (const [field, byVal] of Object.entries(credits)) {
				for (const [val, c] of Object.entries(byVal || {})) {
					if (!c || !(c.Artist_JP || c.Artist_EN) || !c.URL) bad.push(`${where} Num=${rec.Num}: ${field}/${val}`);
				}
			}
		}
		expect(bad, bad.join('\n')).toHaveLength(0);
	});
});
