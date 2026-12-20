/**
 * [data.scenes.test.js] - 会話シーン（References `ref_Scene.json`, #51）のデータ整合
 *
 * - `SceneId` が空でなく、作品内で重複しない
 * - 登場人物（`Participants_DBLink`）が 2 人以上で、`_DB` を持ち、参照先 DB に 1 件だけ一致する
 * - 発言が 1 行以上あり、各行に本文と参加者を指す話し手がいる
 *
 * いまは場面が 0 件でも通る。User が場面を入れたときの入力ミスをここで止める。
 * 作品の実データに依存する検査（ナンバーテールズに場面ファイルがあること）は
 * `data.scenes-numbertales.test.js` に分けてある。本ファイルは `Works_Sample` しか持たない
 * 下流（JsonCharacterDB-Framework 等）でもそのまま通る。
 * 照合規則は会話シーンの逆引きと同じ（参照の非メタキーがすべて一致）。
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workKeyForURL } from '../lib/viewer-locator.js';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataRoot = join(repoRoot, 'data');
const META_KEYS = new Set(['_DB', '_Work', 'label_JP', 'label_EN']);

const valueMatches = (recordValue, refValue) => {
	if (refValue && typeof refValue === 'object') {
		return !!recordValue && typeof recordValue === 'object'
			&& Object.keys(refValue).every((key) => valueMatches(recordValue[key], refValue[key]));
	}
	return recordValue !== undefined && recordValue !== null && String(recordValue) === String(refValue);
};

/** 参照から DB 内の実レコードを特定し、同一人物を識別するキーを返す。 */
function resolvePerson(workDir, ref, loadDb) {
	if (!ref || typeof ref !== 'object' || Array.isArray(ref) || !ref._DB) return { key: null, matches: 0 };
	const work = ref._Work ? `Works_${workKeyForURL(ref._Work)}` : workDir;
	const db = String(ref._DB).trim();
	const keys = Object.keys(ref).filter((key) => !META_KEYS.has(key));
	const matches = [];
	for (const [index, record] of (loadDb(work, db) || []).entries()) {
		if (keys.length && keys.every((key) => valueMatches(record?.[key], ref[key]))) matches.push(index);
	}
	return { key: matches.length === 1 ? JSON.stringify([work, db, matches[0]]) : null, matches: matches.length };
}

/** 1 作品ぶんの場面を検査し、問題の一覧を返す（`loadDb(workDir, db)` は参照先 DB のレコードか null） */
function checkScenes(workDir, scenes, loadDb) {
	const problems = [];
	if (!Array.isArray(scenes)) return [`${workDir}: ref_Scene.json が配列ではない`];
	const seen = new Set();
	for (const [i, scene] of scenes.entries()) {
		const id = String(scene?.SceneId ?? '').trim();
		const where = `${workDir} scenes[${i}] ${id || '(SceneId なし)'}`;
		if (!id) problems.push(`${where}: SceneId が空`);
		else if (seen.has(id)) problems.push(`${where}: SceneId が重複`);
		seen.add(id);

		const refs = Array.isArray(scene?.Participants_DBLink) ? scene.Participants_DBLink : [];
		const participantKeys = new Set();
		for (const ref of refs) {
			if (!ref?._DB) {
				problems.push(`${where}: 登場人物に _DB が無い`);
				continue;
			}
			const { key, matches } = resolvePerson(workDir, ref, loadDb);
			if (!key) problems.push(`${where}: 登場人物 ${JSON.stringify(ref)} の一致が ${matches} 件`);
			else if (participantKeys.has(key)) problems.push(`${where}: 登場人物が重複`);
			else participantKeys.add(key);
		}
		if (participantKeys.size < 2) problems.push(`${where}: 登場人物が 2 人未満`);

		const lines = Array.isArray(scene?.Lines) ? scene.Lines : [];
		if (!lines.length) problems.push(`${where}: Lines が空`);
		for (const [j, line] of lines.entries()) {
			if (typeof line?.hideText === 'string' && line.hideText.trim()) continue;
			if (!participantKeys.has(resolvePerson(workDir, line?.Speaker, loadDb).key)) {
				problems.push(`${where}: Lines[${j}] の話し手が登場人物にいない`);
			}
			if (![line?.value_JP, line?.value_EN].some((value) => typeof value === 'string' && value.trim())) {
				problems.push(`${where}: Lines[${j}] の本文が空`);
			}
		}
	}
	return problems;
}

const loadRealDb = (workDir, db) => {
	const file = join(dataRoot, workDir, 'DataBases', `db_${db}.json`);
	return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
};

describe('会話シーンのデータ整合（#51）', () => {
	const sceneFiles = readdirSync(dataRoot)
		.filter((dir) => dir.startsWith('Works_'))
		.map((dir) => ({ workDir: dir, file: join(dataRoot, dir, 'References', 'ref_Scene.json') }))
		.filter(({ file }) => existsSync(file));

	it('実データの場面に問題が無い', () => {
		const problems = sceneFiles.flatMap(({ workDir, file }) =>
			checkScenes(workDir, JSON.parse(readFileSync(file, 'utf8')), loadRealDb));
		expect(problems).toEqual([]);
	});

	it('検査は架空の入力ミスを見つける', () => {
		const people = [{ Num: 1, Name_JP: 'fixture-a' }, { Num: 2 }];
		const loadDb = (_work, db) => (db === 'Primary' ? people : null);
		const a = { _DB: 'Primary', Num: 1 };
		const b = { _DB: 'Primary', Num: 2 };
		expect(checkScenes('Works_Test', [{ SceneId: 's1', Participants_DBLink: [a, b], Lines: [
			{ Speaker: { ...b, Num: '2', label_JP: 'B' }, value_JP: 'fixture' }, { hideText: 'fixture-mask' }
		] }], loadDb)).toEqual([]);
		const bad = checkScenes('Works_Test', [
			{ SceneId: 's1', Participants_DBLink: [a, b] },
			{ SceneId: 's1', Participants_DBLink: [a, { Num: 'x2' }], Lines: [{ Speaker: { _DB: 'Primary', Num: 'x3' } }] },
			{ SceneId: '', Participants_DBLink: [{ _DB: 'Primary', Num: 'nobody' }] },
			{ SceneId: 's2', Participants_DBLink: [a, { _DB: 'Primary', Name_JP: 'fixture-a' }], Lines: [{ value_EN: 'fixture' }] }
		], loadDb);
		expect(bad.join('\n')).toMatch(/SceneId が重複/);
		expect(bad.join('\n')).toMatch(/_DB が無い/);
		expect(bad.join('\n')).toMatch(/話し手が登場人物にいない/);
		expect(bad.join('\n')).toMatch(/SceneId が空/);
		expect(bad.join('\n')).toMatch(/2 人未満/);
		expect(bad.join('\n')).toMatch(/一致が 0 件/);
		expect(bad.join('\n')).toMatch(/登場人物が重複/);
		expect(bad.join('\n')).toMatch(/Lines が空/);
		expect(bad.join('\n')).toMatch(/本文が空/);
	});
});
