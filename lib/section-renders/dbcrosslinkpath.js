/**
 * @fileoverview `_DBCrossLinkPath` ラッパー解決ヘルパー
 *
 * `#PNGFilePath`/`#PNGFileName` フィールド専用の、DB/Work横断「パス参照」機構。
 * `_DBLink`（対象レコードをインデックスで検索してフィールド値を穴埋めするレコード参照機構）とは異なり、
 * `_DBCrossLinkPath` は対象Work/DBの画像フォルダ内の相対パスを直接指すだけで、対象レコードの検索・照合を
 * 一切行わない。そのため fetch/セッションキャッシュ/曖昧一致ガード/isPrivateレコード除外といった
 * レコード照合まわりの仕組みは本ファイルには存在しない。
 *
 * `{ "_DBCrossLinkPath": { "_DB": "...", "_Work": "...", "_Field": "...", "_IsoPath": "..." } }` の形で、
 * `#PNGFilePath[]` 等の配列要素、または単体フィールドの値として出現する（$type 自体は変更しない値レベルの
 * ダックタイピング）。
 *
 * 読み方は typedef `data/db_type.json` の `$Def_DBCrossLinkPath` に宣言してある:
 * - `_IsoPath` は 1 件の文字列か文字列の配列（`#PNGFilePath|#PNGFilePath[]`）。配列なら 1 wrapper で複数画像を指す。
 * - `_DB` を省略して `_Work` だけを書いた場合は、`_Work` の値を「同じ作品の DB 名」として読む
 *   （`_DB` の `$fallbackFrom: "_Work"`）。`#Works_` / `Works_` で始まる値は作品名なので読み替えない。
 *   読み替えた DB が現在作品のカタログに無ければ解決しない（`ctx.hasTargetDB`）。
 *
 * 画像ギャラリー/ポスター構築（pages/characters.js の buildImageGallery / resolveImageFromFields）は
 * CharacterSectionRendererRegistry の汎用フィールドdispatchを経由しないハードコード実装のため、
 * 本ファイルは registry へ登録せず globalThis.DBCrossLinkPathResolver として直接公開し、
 * pages/characters.js から呼び出される。
 */

(() => {
	/**
	 * `$Def_DBCrossLinkPath` エントリにおける「センチネルキー」（それ以外は将来拡張用に無視する）
	 */
	const SENTINEL_KEYS = new Set(['_DB', '_Work', '_Field', '_IsoPath']);

	/**
	 * worksTitle の各種形式を '#Works_XXX' の workKey 形式に正規化（lib/section-renders/dblink.js と同一パターン）
	 * @param {string} title
	 * @returns {string}
	 */
	function normalizeWorkKey(title) {
		const s = String(title || '').trim();
		if (!s) return '';
		if (s.startsWith('#Works_')) return s;
		if (s.startsWith('Works_')) return `#${s}`;
		return `#Works_${s}`;
	}

	/**
	 * 値が `{ _DBCrossLinkPath: {...} }` ラッパーかを判定
	 * @param {*} value
	 * @returns {boolean}
	 */
	function isDBCrossLinkPathWrapper(value) {
		if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
		const entry = value._DBCrossLinkPath;
		return !!entry && typeof entry === 'object' && !Array.isArray(entry);
	}

	/**
	 * `_IsoPath` の値（文字列 or 文字列配列）を、空要素を除いた文字列配列へ正規化する。
	 * @param {*} raw
	 * @returns {string[]}
	 */
	function normalizeIsoPaths(raw) {
		const list = Array.isArray(raw) ? raw : [raw];
		return list
			.filter((v) => typeof v === 'string')
			.map((v) => v.trim())
			.filter(Boolean);
	}

	/**
	 * `_Work` の値が作品名の書式（`#Works_` / `Works_` 始まり）かを判定する。
	 * `_DB` 省略時の読み替え（`_Work` を同じ作品の DB 名として読む）から作品名を除外するために使う。
	 * @param {string} value
	 * @returns {boolean}
	 */
	function looksLikeWorkKey(value) {
		return /^#?Works_/.test(String(value || ''));
	}

	/**
	 * `_DBCrossLinkPath` の中身から解決に必要な情報を取り出す。
	 * - `_DB` があればそれを参照先 DB、`_Work` を参照先作品とする。
	 * - `_DB` が無く `_Work` だけがある場合は、`_Work` を「同じ作品の DB 名」として読む
	 *   （`targetWork: null`・`dbFromWork: true`）。作品名の書式なら DB が決まらないので null。
	 * - `_IsoPath` は文字列か文字列配列。空要素を除いて 1 件も残らなければ null。
	 * @param {Object} entry - `value._DBCrossLinkPath`
	 * @returns {{targetWork:string|null, targetDB:string, targetField:string|null, isoPaths:string[], isoPath:string, dbFromWork:boolean}|null}
	 *   `isoPath` は `isoPaths[0]`（単一パスを前提にした既存の呼び出し側との互換用）
	 */
	function extractCrossLinkEntry(entry) {
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;

		const rawDB = typeof entry._DB === 'string' ? entry._DB.trim() : '';
		const rawWork = typeof entry._Work === 'string' ? entry._Work.trim() : '';

		let targetDB = rawDB;
		let targetWork = rawWork || null;
		let dbFromWork = false;
		if (!targetDB) {
			if (!rawWork || looksLikeWorkKey(rawWork)) return null;
			targetDB = rawWork;
			targetWork = null;
			dbFromWork = true;
		}

		const isoPaths = normalizeIsoPaths(entry._IsoPath);
		if (!isoPaths.length) return null;

		const targetField = typeof entry._Field === 'string' && entry._Field.trim() ? entry._Field.trim() : null;

		return { targetWork, targetDB, targetField, isoPaths, isoPath: isoPaths[0], dbFromWork };
	}

	/**
	 * `_DBCrossLinkPath` wrapper を解決し、`_IsoPath` の各パスに対応する絶対画像URLの配列を返す
	 * （解決できなければ空配列）。
	 * - `_Work` 省略時は現在Work、`_Field` 省略時は wrapper が出現したフィールドと同名を対象とする。
	 * - `_DB` を省略して `_Work` だけを書いた場合は、現在Workの DB 名として読む。その DB が
	 *   `ctx.hasTargetDB` で見つからなければ解決しない（作品名の書き間違いを DB として扱わないため）。
	 * - `ctx.isTargetHidden` で `Works_Hidden`/`DB_Hidden` を確認し、非公開なら解決しない。
	 * - `ctx.resolveTargetImageField` で対象フィールドが対象Workの schema で画像型として宣言されているかを
	 *   検証し（未宣言なら安全側で解決しない）、folderHint 等のメタを取得する。
	 * - 最終的な絶対パス構築は `ctx.buildPath` に委譲する（クライアント側/SW側で実装が異なるため）。
	 * @param {Object} wrapperValue - `{ _DBCrossLinkPath: {...} }`
	 * @param {Object} ctx
	 * @param {string} ctx.currentWorkId - wrapper が出現しているレコードの作品ID（'#Works_XXX'形式）
	 * @param {string} ctx.currentDbName - wrapper が出現しているレコードのDB名
	 * @param {string} ctx.currentFieldName - wrapper が出現しているフィールド名（`_Field` 省略時の既定値）
	 * @param {(targetWorkId:string, targetDB:string, targetField:string) => Promise<{folderHint:string|null,type:string,category:string,layer:string}|null>} ctx.resolveTargetImageField
	 *   対象フィールドの画像型宣言を検証し、folderHint 等に加え対象DB自身のレイヤー（References等）も返す
	 * @param {(targetWorkId:string, targetDB:string) => Promise<boolean>} ctx.isTargetHidden
	 * @param {(targetWorkId:string, targetDB:string) => Promise<boolean>} [ctx.hasTargetDB]
	 *   `_Work` を DB 名として読み替えたときだけ呼ぶ。対象作品のカタログにその DB があるか
	 * @param {(targetWorkId:string, targetDB:string, fieldMeta:Object, isoPath:string, layer:string) => string} ctx.buildPath
	 * @returns {Promise<string[]>}
	 */
	async function resolveDBCrossLinkPathAll(wrapperValue, ctx) {
		if (!isDBCrossLinkPathWrapper(wrapperValue)) return [];
		const parsed = extractCrossLinkEntry(wrapperValue._DBCrossLinkPath);
		if (!parsed) return [];

		const targetWorkId = parsed.targetWork ? normalizeWorkKey(parsed.targetWork) : ctx.currentWorkId;
		const targetField = parsed.targetField || ctx.currentFieldName;
		if (!targetWorkId || !targetField) return [];

		if (parsed.dbFromWork) {
			if (typeof ctx.hasTargetDB !== 'function') return [];
			const exists = await ctx.hasTargetDB(targetWorkId, parsed.targetDB);
			if (!exists) return [];
		}

		if (typeof ctx.isTargetHidden === 'function') {
			const hidden = await ctx.isTargetHidden(targetWorkId, parsed.targetDB);
			if (hidden) return [];
		}

		if (typeof ctx.resolveTargetImageField !== 'function') return [];
		const fieldMeta = await ctx.resolveTargetImageField(targetWorkId, parsed.targetDB, targetField);
		if (!fieldMeta) return [];

		if (typeof ctx.buildPath !== 'function') return [];
		return parsed.isoPaths
			.map((isoPath) => ctx.buildPath(targetWorkId, parsed.targetDB, fieldMeta, isoPath, fieldMeta.layer || ''))
			.filter(Boolean);
	}

	/**
	 * `_DBCrossLinkPath` wrapper を解決し、先頭の絶対画像URLを返す（解決できなければ null）。
	 * ポスター（代表画像 1 枚）用。ギャラリーは `resolveDBCrossLinkPathAll` を使う。
	 * @param {Object} wrapperValue - `{ _DBCrossLinkPath: {...} }`
	 * @param {Object} ctx - `resolveDBCrossLinkPathAll` と同じ
	 * @returns {Promise<string|null>}
	 */
	async function resolveDBCrossLinkPath(wrapperValue, ctx) {
		const urls = await resolveDBCrossLinkPathAll(wrapperValue, ctx);
		return urls[0] || null;
	}

	globalThis.DBCrossLinkPathResolver = {
		isDBCrossLinkPathWrapper,
		extractCrossLinkEntry,
		resolveDBCrossLinkPath,
		resolveDBCrossLinkPathAll
	};
})();
