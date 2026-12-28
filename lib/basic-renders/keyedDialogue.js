/**
 * [keyedDialogue.js] - キー付き台詞リスト（`$Def_MotifCommentary` / `$Def_TouchReaction` / `$Def_SceneLine`）の共通整形
 *
 * @description
 *   「辞書コードのキー項目 ＋ 和英の台詞本文 ＋ 補足」という形の配列要素を、
 *   `キー：台詞（補足）` の 1 行テキストへ整形するための純関数群です。DOM には触れません。
 *
 *   同じ整形関数が `ConversationPattern.DialogueExamples`（キー項目を持たない従来型）にも使われます。
 *   キー項目が無い要素は接頭辞を付けずに返すため、既存フィールドの表示は変わりません。
 *
 *   **field 名に依存した分岐は持ちません**。どの子要素がキーかは schema 側の宣言だけで決まります。
 *
 *   - `$display.role: "dialogueKey"`      … 辞書コードを持つキー項目（`$dict` で辞書名を宣言）
 *   - `$display.role: "dialogueSpeaker"`  … 話し手（`$Def_DBLinkRef`）。`dialogueKey` が無いとき、
 *                                           `label_JP` / `label_EN` をキーにする（会話シーンの台詞用）
 *   - `$display.role: "dialogueKeyValue"` … キーへ連結する数値・識別子（例: ライフパス「3」）
 *   - `$display.role: "dialogueRank"`     … キーの後ろへ `［S］` で付ける評価（`$EnumDef_Rank` の `{ Rank }`）。
 *                                           本文が空でも評価があれば `キー［S］` の行を出す
 *   - `value_JP` / `value_EN`             … 台詞・解説の本文（ページ言語で選択）
 *   - `about_JP` / `about_EN`             … 補足（本文の後ろへ `（…）` で付記）
 *
 * @author 100BeautiesLab.
 * @version 1.2.0
 * @dependencies DefObjectRenderer (basic-renders/def-object-common.js), CharacterValueWrapperRegistry (wrapper-common.js) — registry は任意
 * @see docs/wrapper-summary-registry.md（keyedDialogueSummary）
 */
(() => {
	'use strict';
	const root = typeof globalThis !== 'undefined' ? globalThis : self;
	const D = root.DefObjectRenderer;
	if (!D) return;

	const WRAPPER_NAME = 'keyedDialogueSummary';
	const { isPlainObject, trimStr, stripArraySuffix } = D;

	/** 日本語文字（ひらがな/カタカナ/漢字）を含むか。和英が混在した生文字列の振り分けに使う */
	const hasJapaneseChars = (text) => /[\u3040-\u30ff\u3400-\u9fff]/.test(String(text || ''));

	/**
	 * `$Def_*` コンテナの子要素を `$display.role` で引く
	 * @param {Object|null} container - `$Def_*` コンテナ
	 * @param {string} role - 探す role 名
	 * @returns {Object|null}
	 */
	function findEntryByRole(container, role) {
		const entries = Array.isArray(container?.$DefType) ? container.$DefType : [];
		return entries.find((entry) => trimStr(entry?.$display?.role) === role) || null;
	}

	/**
	 * `{ hideText }` のマスク値を `#List_hideText` の辞書ラベルへ解決する
	 * - 辞書に無いコードは生値のまま返す（`？？？` 等の表記ゆれを落とさないため）
	 * @param {any} value - `{ hideText }` または任意の値
	 * @param {Object} context - wrapper context
	 * @param {string} pageLang - `'jp'` / `'en'`
	 * @returns {string} 解決済みラベル（マスク値でなければ空文字）
	 */
	function resolveHideText(value, context, pageLang) {
		if (!isPlainObject(value)) return '';
		const code = trimStr(value.hideText);
		if (!code) return '';
		const row = D.resolveDictRow('hideText', code, context);
		return trimStr(D.pickDictLabel(row, 'hideText', code, pageLang)) || code;
	}

	/**
	 * 評価（`$display.role: "dialogueRank"` の子要素）をテキストにする
	 * - `{ Rank: 'S' }` → `S`、`'S'` → `S`、`{ Rank: { hideText } }` → マスク辞書のラベル
	 * @param {any} item - 配列 1 要素
	 * @param {Object|null} container - `$Def_*` コンテナ
	 * @param {Object} context - wrapper context
	 * @param {string} pageLang - `'jp'` / `'en'`
	 * @returns {string} 評価テキスト（評価項目が無ければ空文字）
	 */
	function buildRankText(item, container, context, pageLang) {
		if (!isPlainObject(item) || !container) return '';
		const rankEntry = findEntryByRole(container, 'dialogueRank');
		if (!rankEntry) return '';
		const raw = item[trimStr(rankEntry.hashTag)];
		if (raw === null || raw === undefined || raw === '') return '';
		const inner = (isPlainObject(raw) && 'Rank' in raw) ? raw.Rank : raw;
		if (isPlainObject(inner)) return resolveHideText(inner, context, pageLang);
		return trimStr(inner);
	}

	/**
	 * 補足（`about_JP` / `about_EN`）をテキストにする。`{ hideText }` はマスク辞書で解決する
	 * @param {any} value - 補足の値
	 * @param {Object} context - wrapper context
	 * @param {string} pageLang - `'jp'` / `'en'`
	 * @returns {string}
	 */
	function aboutText(value, context, pageLang) {
		if (isPlainObject(value)) return resolveHideText(value, context, pageLang);
		return trimStr(value);
	}

	/** `$Def_DBLinkRef` の参照先を示すメタキー（話し手ラベルの代わりには使わない） */
	const LINK_SENTINEL_KEYS = new Set(['_DB', '_Work', 'label_JP', 'label_EN']);

	/**
	 * 話し手（`$display.role: "dialogueSpeaker"` の `$Def_DBLinkRef`）をキー接頭辞にする
	 * - ページ言語の `label_*` → もう一方の `label_*` → 参照キーの値（例: `{ Num: 8 }` → `8`）の順で使う
	 * @param {any} item - 配列 1 要素
	 * @param {Object|null} container - `$Def_*` コンテナ
	 * @param {Object} context - wrapper context
	 * @returns {string} 話し手ラベル（話し手項目が無ければ空文字）
	 */
	function buildSpeakerLabel(item, container, context) {
		const speakerEntry = findEntryByRole(container, 'dialogueSpeaker');
		if (!speakerEntry) return '';
		const ref = item[trimStr(speakerEntry.hashTag)];
		if (!isPlainObject(ref)) return trimStr(ref);
		const isEn = String(context?.pageLang || 'jp').toLowerCase() === 'en';
		const label = isEn
			? (trimStr(ref.label_EN) || trimStr(ref.label_JP))
			: (trimStr(ref.label_JP) || trimStr(ref.label_EN));
		if (label) return label;
		const id = Object.entries(ref).find(([key]) => !LINK_SENTINEL_KEYS.has(key))?.[1];
		const idText = (value) => typeof value === 'number' ? String(value) : trimStr(value);
		return isPlainObject(id) ? Object.values(id).map(idText).filter(Boolean).join('/') : idText(id);
	}

	/**
	 * キー接頭辞（辞書ラベル ＋ 付随する値）を組み立てる
	 * - 例: `{ Topic: 'LifePath', TopicValue: 3 }` → `ライフパス3` / `Life Path 3`
	 * - 例: `{ Action: 'pat' }` → `なでる` / `Pat`
	 * @param {any} item - 配列 1 要素
	 * @param {Object|null} container - `$Def_*` コンテナ
	 * @param {Object} context - wrapper context（typeSources / workMeta / globalDefType / pageLang）
	 * @returns {string} キー接頭辞（キー項目が無ければ空文字）
	 */
	function buildKeyLabel(item, container, context) {
		if (!isPlainObject(item) || !container) return '';

		const keyEntry = findEntryByRole(container, 'dialogueKey');
		if (!keyEntry) return buildSpeakerLabel(item, container, context);

		// 本文は `mix`（和英併記）でも JP 優先で 1 本だけ出るため、接頭辞も JP へ寄せて 1 行の言語を揃える
		// （辞書ラベルの既定は mix で `JP / EN` 併記だが、ここで併記すると `なでる / Pat：<JPの台詞>` になる）
		const pageLang = String(context?.pageLang || 'jp').toLowerCase() === 'en' ? 'en' : 'jp';
		const keyName = trimStr(keyEntry.hashTag);
		const code = trimStr(item[keyName]);
		if (!code) return '';

		const dictName = trimStr(keyEntry.$dict) || keyName;
		const row = D.resolveDictRow(dictName, code, context);
		const label = D.pickDictLabel(row, dictName, code, pageLang);
		if (!label) return '';

		// キーへ連結する値（ライフパス「3」など）。EN はラベルと数値の間に半角スペースを入れる
		const valueEntry = findEntryByRole(container, 'dialogueKeyValue');
		if (!valueEntry) return label;
		const rawValue = item[trimStr(valueEntry.hashTag)];
		if (rawValue === null || rawValue === undefined || rawValue === '') return label;

		const isEn = String(pageLang).toLowerCase() === 'en';
		return `${label}${isEn ? ' ' : ''}${String(rawValue).trim()}`;
	}

	/**
	 * 台詞リストの 1 要素を「キー：本文（補足）」形式のテキストへ整形する
	 *
	 * 対応する要素の形は 3 通り（`DialogueExamples` の実データに合わせる）:
	 *   1. 生文字列 … ページ言語と日本語文字の有無で採否を決める
	 *   2. `{ value, about }` … 移行途上の旧形式
	 *   3. `{ value_JP, value_EN, about_JP, about_EN }`（＋ キー項目）
	 *
	 * @param {any} item - 配列 1 要素
	 * @param {Object} context - `{ pageLang, schemaType, defName, typeSources, workMeta, globalDefType, fallbackFormat }`
	 * @returns {string} 整形済みテキスト（表示対象外なら空文字）
	 */
	function formatKeyedDialogueItem(item, context = {}) {
		if (item === null || item === undefined || item === '') return '';

		const lang = String(context?.pageLang || 'jp').toLowerCase();

		// 1) 生文字列 … ページ言語に合う方だけを残す（和英が要素単位で混在する旧データ向け）
		if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
			const text = String(item).trim();
			if (!text) return '';
			if (lang === 'jp') return hasJapaneseChars(text) ? text : '';
			if (lang === 'en') return hasJapaneseChars(text) ? '' : text;
			return text;
		}

		if (!isPlainObject(item)) return '';

		// `{ hideText }` は意図的マスクなので、この整形では扱わず呼び出し側の表示に委ねる
		if (trimStr(item.hideText)) return '';

		// キー接頭辞は schema 宣言（`$Def_*` コンテナ）がある場合だけ付く
		let container = null;
		for (const defName of D.collectDefNames(context)) {
			const found = D.resolveContainer(defName, context);
			if (found) {
				container = found;
				break;
			}
		}
		const labelLang = lang === 'en' ? 'en' : 'jp';
		const keyLabel = buildKeyLabel(item, container, context);
		const rankText = buildRankText(item, container, context, labelLang);
		// 評価はキーの後ろへ付ける（キーが無ければ評価だけを見出しにする）
		const heading = rankText
			? (labelLang === 'en' ? `${keyLabel}${keyLabel ? ' ' : ''}[${rankText}]` : `${keyLabel}［${rankText}］`)
			: keyLabel;
		const withKey = (body) => {
			if (!body) return '';
			if (!heading) return body;
			return lang === 'en' ? `${heading}: ${body}` : `${heading}：${body}`;
		};
		// 本文が空でも評価があれば見出しだけの行を出す（評価だけを収録した要素のため）。
		// 評価も無ければ従来どおり行を作らない
		const headingOnly = (about) => {
			if (!rankText) return '';
			if (!about) return heading;
			return labelLang === 'en' ? `${heading} (${about})` : `${heading}（${about}）`;
		};

		const valueJP = trimStr(item.value_JP);
		const valueEN = trimStr(item.value_EN);
		const valueRaw = trimStr(item.value);
		const aboutJP = aboutText(item.about_JP, context, 'jp');
		const aboutEN = aboutText(item.about_EN, context, 'en');
		// 場面の発言順を保つため、表示言語の訳がなければ収録済みの本文を使う。
		const sceneSpeaker = findEntryByRole(container, 'dialogueSpeaker');

		if (lang === 'jp') {
			const base = valueJP || (hasJapaneseChars(valueRaw) ? valueRaw : '') || (sceneSpeaker ? valueEN || valueRaw : '');
			if (!base) return headingOnly(aboutJP);
			return withKey(aboutJP ? `${base}（${aboutJP}）` : base);
		}

		if (lang === 'en') {
			const base = valueEN || (!hasJapaneseChars(valueRaw) ? valueRaw : '') || (sceneSpeaker ? valueJP || valueRaw : '');
			if (!base) return headingOnly(aboutEN);
			return withKey(aboutEN ? `${base} (${aboutEN})` : base);
		}

		// mix（和英併記）は呼び出し側の汎用整形へ委ねる。キー接頭辞だけこちらで付ける。
		// 本文が無い要素は汎用整形もこの wrapper を経由して見出しを返すため、先に見出しだけを返す（二重付与を避ける）
		if (!valueJP && !valueEN && !valueRaw) return headingOnly(aboutJP);
		const fallback = (typeof context?.fallbackFormat === 'function') ? trimStr(context.fallbackFormat(item)) : '';
		if (!fallback) return headingOnly(aboutJP);
		return withKey(fallback);
	}

	/**
	 * 「キー付き台詞リスト」として整形すべき配列型かを schema 宣言から判定する
	 * - `#Dialogue` を含む配列型（`ConversationPattern.DialogueExamples`）
	 * - `$display.wrapper: "keyedDialogueSummary"` を宣言した `$Def_*` の配列型
	 * @param {any} schemaType - 子要素の `$type`
	 * @param {Object} context - `$Def_*` 解決用 context（typeSources / workMeta / globalDefType）
	 * @returns {boolean}
	 */
	function isKeyedDialogueListType(schemaType, context = {}) {
		if (typeof schemaType !== 'string') return false;
		if (!/\[\]/.test(schemaType)) return false;
		if (schemaType.includes('#Dialogue')) return true;

		for (const token of schemaType.split('|')) {
			const name = stripArraySuffix(token);
			if (!name.startsWith('$Def_')) continue;
			const container = D.resolveContainer(name, { ...context, defName: name });
			if (trimStr(container?.$display?.wrapper) === WRAPPER_NAME) return true;
		}
		return false;
	}

	// 値 wrapper としても登録しておく（`value_JP` を持たない部分入力の要素は
	// `formatValueForDisplay` の bilingual 分岐に掛からず、この registry 経由で整形される）
	const registry = root.CharacterValueWrapperRegistry;
	if (registry && typeof registry.registerWrapper === 'function') {
		registry.registerWrapper(WRAPPER_NAME, {
			match: (context) => D.collectDefNames(context)
				.some((name) => trimStr(D.resolveContainer(name, context)?.$display?.wrapper) === WRAPPER_NAME),
			format: (value, context = {}) => {
				let container = null;
				for (const defName of D.collectDefNames(context)) {
					const found = D.resolveContainer(defName, context);
					if (found) {
						container = found;
						break;
					}
				}
				if (!container) return '';
				return D.joinByArrayLayout(value, container, (fitem) => formatKeyedDialogueItem(fitem, context));
			}
		});
	}

	root.KeyedDialogueRenderer = {
		WRAPPER_NAME,
		formatKeyedDialogueItem,
		isKeyedDialogueListType,
		buildKeyLabel,
		buildRankText,
	};
})();
