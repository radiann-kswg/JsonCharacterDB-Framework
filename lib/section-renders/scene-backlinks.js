import '../section-wrapper-common.js';

/** 会話シーンの DB 名（References レイヤーの `#Ref_Scene`） */
const SCENE_DB_NAME = 'Scene';
/** `$Def_DBLinkRef` のうち参照先を指すメタキー（レコードとの照合には使わない） */
const SCENE_LINK_META_KEYS = new Set(['_DB', '_Work', 'label_JP', 'label_EN']);

/** 参照の値がレコードの値と一致するか（オブジェクトは参照側のキーだけで部分一致） */
function sceneLinkValueMatches(recordValue, refValue) {
	if (refValue && typeof refValue === 'object') {
		return !!recordValue && typeof recordValue === 'object'
			&& Object.keys(refValue).every((key) => sceneLinkValueMatches(recordValue[key], refValue[key]));
	}
	return recordValue !== undefined && recordValue !== null && String(recordValue) === String(refValue);
}

/**
 * 会話シーンの中から、このレコードが登場人物（`Participants_DBLink`）に入っている公開シーンを選ぶ
 * - 参照の `_Work` が無ければシーンと同じ作品、`_DB` は必須（シーンは References レイヤーにあるため）
 * - 参照の非メタキー（`Num` など）がすべてレコードと一致したときに登場とみなす
 * @param {Array} scenes - Scene DB のレコード
 * @param {Object} rec - 表示中のレコード
 * @param {string} workId - 表示中の作品キー
 * @param {string} dbName - 表示中の DB 名
 * @param {Object} helpers - 作品キー正規化と公開判定
 * @returns {Array} 登場するシーン（元の並び順）
 */
export function findScenesForRecord(scenes, rec, workId, dbName, { normalizeWorkKey, isPublicCharacterRecord }) {
	const work = normalizeWorkKey(workId || '');
	const db = String(dbName || '').trim();
	if (!Array.isArray(scenes) || !rec || typeof rec !== 'object' || !db || db === SCENE_DB_NAME) return [];
	return scenes.filter((scene) => {
		if (!scene || typeof scene !== 'object' || !isPublicCharacterRecord(scene)) return false;
		const refs = Array.isArray(scene.Participants_DBLink) ? scene.Participants_DBLink : [];
		return refs.some((ref) => {
			if (!ref || typeof ref !== 'object' || Array.isArray(ref)) return false;
			if (normalizeWorkKey(ref._Work || work) !== work) return false;
			if (String(ref._DB || '').trim() !== db) return false;
			const keys = Object.keys(ref).filter((key) => !SCENE_LINK_META_KEYS.has(key));
			return keys.length > 0 && keys.every((key) => sceneLinkValueMatches(rec[key], ref[key]));
		});
	});
}

/**
 * 「登場する会話シーン」セクション（#51）。作品に公開中の Scene DB が無ければ何も取得しない
 * @param {Object} rec - 表示中のレコード
 * @param {string} workId - 作品キー
 * @param {string} dbName - DB 名
 * @param {Object} helpers - キャラシートの API・表示・画面遷移を呼び出すための関数
 * @returns {Promise<HTMLElement|null>}
 */
async function renderSceneBacklinksSection(rec, workId, dbName, helpers) {
	const { listWorkDBs, fetchDB, normalizeWorkKey, isPublicCharacterRecord, getCurrentPageLanguage,
		buildViewerNavigationHref, openViewerNavigation, el, createDetailTagGrid, title: sectionTitle } = helpers;
	if (String(dbName || '').trim() === SCENE_DB_NAME) return null;
	try {
		const dbs = await listWorkDBs(workId);
		if (!dbs.some((entry) => entry?.key === SCENE_DB_NAME)) return null;
		const res = await fetchDB(workId, SCENE_DB_NAME, { resolve: false });
		const scenes = findScenesForRecord(res?.records, rec, workId, dbName, { normalizeWorkKey, isPublicCharacterRecord });
		const lang = getCurrentPageLanguage();
		const nodes = scenes.map((scene) => {
			const sceneId = String(scene.SceneId ?? '').trim();
			if (!sceneId) return null;
			const title = String((lang === 'en'
				? (scene.Title_EN || scene.Title_JP)
				: (scene.Title_JP || scene.Title_EN)) || sceneId).trim();
			const options = { idx: sceneId, idxKey: 'SceneId', q: '' };
			return el('div', { class: 'tag' }, [
				el('a', {
					href: buildViewerNavigationHref(workId, SCENE_DB_NAME, options),
					onclick: async (event) => {
						event.preventDefault();
						event.stopPropagation();
						await openViewerNavigation(workId, SCENE_DB_NAME, options);
					}
				}, [title])
			]);
		}).filter(Boolean);
		if (!nodes.length) return null;
		return el('div', { class: 'section' }, [
			el('h3', {}, [sectionTitle]),
			createDetailTagGrid(nodes)
		]);
	} catch (error) {
		console.warn('会話シーンの取得に失敗しました', error);
		return null;
	}
}

globalThis.CharacterSectionRendererRegistry?.registerSectionRenderer('sceneBacklinksSection', {
	render: (record, context) => renderSceneBacklinksSection(record, context.workId, context.dbName, context.helpers.sceneApi)
});
