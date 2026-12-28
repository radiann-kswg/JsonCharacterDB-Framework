/** 画像の AI 除外指定を検証する純粋関数。表示・配色抽出の許否には使わない。 */
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * `<container>_<suffix>` の「フィールド名 → 元の文字列値の配列」マップを、合流済みフィールド定義と元の値に照合する。
 * 画像の AI 除外（`Images_AIOptout`）、AI 生成物の印（`Images_AIGeneration` / `VRMs_AIGeneration`）、
 * 進捗画像の印（`Images_WIP` / `VRMs_WIP`）が同じ形を使う。
 * @param {object} record 元レコード
 * @param {object[]} fields 合流済みのフィールド定義（`<container>.$type`）
 * @param {string} container 値を持つトップレベルのコンテナ名（`Images` / `VRMs`）
 * @param {string} mapKey 検証するマップのフィールド名
 * @throws {Error} 型不正、未宣言フィールド、元の値にない文字列
 */
function validateAssetMarks(record, fields, container, mapKey) {
  const marks = record[mapKey];
  if (marks == null) return;
  const fieldNoun = container === 'Images' ? '画像フィールド' : `${container} のフィールド`;
  const originNoun = container === 'Images' ? '元画像' : `元の ${container}`;
  if (!object(marks)) throw new Error(`${mapKey} は${fieldNoun}ごとのオブジェクトです`);
  const declared = new Set(fields.map(field => field.hashTag));
  const values = record[container];
  for (const [field, listed] of Object.entries(marks)) {
    if (!declared.has(field) || !object(values) || !own(values, field)) {
      throw new Error(`${mapKey}: 未定義の${fieldNoun} ${field}`);
    }
    if (!Array.isArray(listed) || !listed.length || listed.some(value => typeof value !== 'string' || !value)) {
      throw new Error(`${mapKey}.${field}: 空でない文字列配列が必要です`);
    }
    const original = Array.isArray(values[field]) ? values[field] : [values[field]];
    for (const value of listed) {
      if (!original.includes(value)) throw new Error(`${mapKey}.${field}: ${originNoun}にありません: ${value}`);
    }
  }
}

/**
 * アセットの AI 利用指定を検証する。レコードの権利指定は boolean、子フィールドの非推奨は null。
 * @param {object} record 元レコード
 * @param {object[]} fields 合流済みのフィールド定義
 * @param {{ container?: 'Images'|'VRMs' }} [options] 既定は `Images`
 * @throws {Error} 型不正、未宣言フィールド、元画像にない除外値
 */
export function validateAssetOptouts(record, fields, { container = 'Images' } = {}) {
  if (!object(record) || !Array.isArray(fields)) throw new Error('画像ポリシーの入力が不正です');
  if (own(record, 'AI_Optout') && typeof record.AI_Optout !== 'boolean') {
    throw new Error('レコードの AI_Optout は boolean で指定してください');
  }
  for (const field of fields) {
    if (!object(field) || (own(field, 'AI_Optout') && field.AI_Optout !== null && typeof field.AI_Optout !== 'boolean')) {
      throw new Error('アセットフィールドの AI_Optout は boolean または null で指定してください');
    }
  }
  if (container === 'Images') validateAssetMarks(record, fields, 'Images', 'Images_AIOptout');
}

export { validateAssetOptouts as validateImageOptouts };

/**
 * 表示用の印（AI 生成物・進捗画像）の宣言と指定値を検証する共通処理。
 * @param {object} record 元レコード
 * @param {object[]} fields 合流済みのフィールド定義（`<container>.$type`）
 * @param {string} flag フィールド定義側の宣言キー（`isAIGeneration` / `isWIP`）
 * @param {string} container 値を持つトップレベルのコンテナ名
 * @param {string} mapKey レコード側のファイル単位の印のキー
 * @param {string} noun エラー文に使う呼び名
 */
function validateFlagMarks(record, fields, flag, container, mapKey, noun) {
  if (!object(record) || !Array.isArray(fields)) throw new Error(`${noun}の入力が不正です`);
  // isWIP の null は「欄では決めず、ファイル単位の印に任せる」。判定は true だけを見るので未指定と同じ結果になる
  const nullable = flag === 'isWIP';
  for (const field of fields) {
    if (!object(field) || (own(field, flag) && typeof field[flag] !== 'boolean' && !(nullable && field[flag] === null))) {
      throw new Error(`${flag} は boolean${nullable ? ' または null ' : ' '}で指定してください`);
    }
  }
  validateAssetMarks(record, fields, container, mapKey);
}

/**
 * 1 つの値に表示用の印（AI 生成物・進捗画像）が付いているかを判定する共通処理。規則は isAIGeneratedAsset の説明を参照。
 * @param {string} flag フィールド定義側の宣言キー（`isAIGeneration` / `isWIP`）
 * @returns {boolean}
 */
function isFlaggedAsset(record, fields, fieldName, rawValue, flag, mapKey, resolveTargetFields) {
  if (!object(record) || !Array.isArray(fields)) return false;
  // `_DBCrossLinkPath` は参照先フィールドの宣言で判定する。参照元が未宣言でも、参照先の宣言は同じファイルについての指定なので読む
  if (typeof resolveTargetFields === 'function' && object(rawValue) && own(rawValue, '_DBCrossLinkPath')) {
    const link = parseDbCrossLinkPath(rawValue._DBCrossLinkPath);
    const targetFields = link ? resolveTargetFields(link) : null;
    const targetName = link?.field || fieldName;
    if (Array.isArray(targetFields) && targetFields.some(def => def?.hashTag === targetName && def[flag] === true)) return true;
  }
  // 宣言の無いフィールドは、ファイル単位の印があっても false（スキーマ未取得で fields が空のときも含む）
  const declared = fields.filter(def => def?.hashTag === fieldName);
  if (!declared.length) return false;
  if (declared.some(def => def[flag] === true)) return true;
  const listed = record[mapKey]?.[fieldName];
  return typeof rawValue === 'string' && Array.isArray(listed) && listed.includes(rawValue);
}

/**
 * AI 生成物の印を検証する。フィールド単位はフィールド定義の `isAIGeneration: true`、
 * ファイル単位はレコードの `<container>_AIGeneration`（例: `Images_AIGeneration` / `VRMs_AIGeneration`）で、
 * 形は `Images_AIOptout` と同じ「フィールド名 → 元の文字列値の配列」。
 * 公式デザイン参照の自動選定では非推奨として扱う。
 * @param {object} record 元レコード
 * @param {object[]} fields 合流済みのフィールド定義（`<container>.$type`）
 * @param {{ container?: string, mapKey?: string }} [options] 既定は `Images` / `Images_AIGeneration`
 * @throws {Error} 型不正、未宣言フィールド、元の値にない文字列
 */
export function validateAIGenerationMarks(record, fields, { container = 'Images', mapKey = `${container}_AIGeneration` } = {}) {
  validateFlagMarks(record, fields, 'isAIGeneration', container, mapKey, 'AI 生成表示');
}

/**
 * 1 つの値が AI 生成物か。フィールド定義の `isAIGeneration: true` か、`<container>_AIGeneration` に元の文字列が載っていれば true。
 * 宣言の無いフィールドは false（AI 除外と違い、不明なものを AI 生成物とはみなさない）。
 * `{ _DBCrossLinkPath: ... }` のような文字列以外の値はファイル単位の印に一致しないので、フィールド単位の印だけで判定する。
 * `resolveTargetFields` を渡すと、`_DBCrossLinkPath` の参照先フィールド（`_Field`、無ければ参照元と同じ名前）の
 * `isAIGeneration: true` も見る（ページの `targetAIGenerated` と同じ規則）。参照先は DB だけを指しレコードを特定しないので、
 * 参照先レコードのファイル単位の印は辿れない。
 * @param {object} record 元レコード
 * @param {object[]} fields 合流済みのフィールド定義（`<container>.$type`）
 * @param {string} fieldName フィールド名
 * @param {unknown} rawValue `<container>` に格納された未解決の値
 * @param {{ container?: string, mapKey?: string, resolveTargetFields?: (link: NonNullable<ReturnType<typeof parseDbCrossLinkPath>>) => (object[]|null|undefined) }} [options]
 *   既定は `Images` / `Images_AIGeneration`。`resolveTargetFields` は参照先 DB の合流済み `<container>.$type` を返す
 * @returns {boolean}
 */
export function isAIGeneratedAsset(record, fields, fieldName, rawValue, { container = 'Images', mapKey = `${container}_AIGeneration`, resolveTargetFields } = {}) {
  return isFlaggedAsset(record, fields, fieldName, rawValue, 'isAIGeneration', mapKey, resolveTargetFields);
}

/**
 * 進捗画像（WIP）の印を検証する。フィールド単位は `isWIP: true`（`null` は欄では決めない）、ファイル単位はレコードの `<container>_WIP`
 * （例: `Images_WIP` / `VRMs_WIP`）。形と規則は AI 生成物の印と同じで、公式デザイン参照の自動選定では非推奨として扱う。
 * @param {object} record 元レコード
 * @param {object[]} fields 合流済みのフィールド定義（`<container>.$type`）
 * @param {{ container?: string, mapKey?: string }} [options] 既定は `Images` / `Images_WIP`
 * @throws {Error} 型不正、未宣言フィールド、元の値にない文字列
 */
export function validateWIPMarks(record, fields, { container = 'Images', mapKey = `${container}_WIP` } = {}) {
  validateFlagMarks(record, fields, 'isWIP', container, mapKey, '進捗表示');
}

/**
 * 1 つの値が進捗画像（WIP）か。判定の規則は isAIGeneratedAsset と同じで、宣言キーが `isWIP`、印が `<container>_WIP`。
 * @param {object} record 元レコード
 * @param {object[]} fields 合流済みのフィールド定義（`<container>.$type`）
 * @param {string} fieldName フィールド名
 * @param {unknown} rawValue `<container>` に格納された未解決の値
 * @param {{ container?: string, mapKey?: string, resolveTargetFields?: (link: NonNullable<ReturnType<typeof parseDbCrossLinkPath>>) => (object[]|null|undefined) }} [options]
 * @returns {boolean}
 */
export function isWIPAsset(record, fields, fieldName, rawValue, { container = 'Images', mapKey = `${container}_WIP`, resolveTargetFields } = {}) {
  return isFlaggedAsset(record, fields, fieldName, rawValue, 'isWIP', mapKey, resolveTargetFields);
}

/**
 * アセットの AI 利用指定を解決する。上位の不許可や共有ファイルの拒否は呼出元で合成する。
 * 判定は Strong Kleene の or を層ごとに畳み込んだ結果と同じ（除外 true ＞ 非推奨 null ＞ 通常 false）。
 * 作品・DB・カテゴリの `AI_Optout`（true / null / false）も呼出元で同じ or により合成する。null は非推奨で、利用は許可する。
 * @param {object} record 元レコード
 * @param {object[]} fields 合流済みのフィールド定義
 * @param {string} fieldName アセットのフィールド名
 * @param {unknown} rawValue コンテナに格納された未解決の値
 * @param {{ container?: 'Images'|'VRMs', resolveTargetFields?: (link: NonNullable<ReturnType<typeof parseDbCrossLinkPath>>) => (object[]|null|undefined) }} [options]
 * @returns {boolean|null} true は除外、null は非推奨、false は通常。除外を優先する。
 */
export function resolveAssetAIOptout(record, fields, fieldName, rawValue, { container = 'Images', resolveTargetFields } = {}) {
  const declared = fields.filter(def => def.hashTag === fieldName);
  if (!declared.length || record.AI_Optout === true
    || (container === 'Images' && record.Images_AIOptout?.[fieldName]?.includes(rawValue))) return true;

  const link = rawValue?._DBCrossLinkPath && parseDbCrossLinkPath(rawValue._DBCrossLinkPath);
  const targetFields = link ? resolveTargetFields?.(link) ?? [] : [];
  const target = targetFields.filter(def => def.hashTag === (link.field || fieldName));
  const definitions = [...declared, ...target];
  if (definitions.some(def => def.AI_Optout === true)) return true;
  if (definitions.some(def => def.AI_Optout === null || def.isAIGeneration === true || def.isWIP === true)
    || isAIGeneratedAsset(record, declared, fieldName, rawValue, { container })
    || isWIPAsset(record, declared, fieldName, rawValue, { container })) return null;
  return false;
}

/** 画像を AI 利用から除外するか。非推奨だけの画像は利用許諾を維持する。 */
export function isImageOptedOut(record, imageFields, fieldName, rawValue) {
  return resolveAssetAIOptout(record, imageFields, fieldName, rawValue) === true;
}

/**
 * `Images.*` の `{ _DBCrossLinkPath: {...} }` の中身を、Node 側（ツール・CreationsAI）で同じ規則に読むための正規化。
 * 規則は typedef `data/db_type.json` の `$Def_DBCrossLinkPath` に宣言してあり、ブラウザ/SW 側の
 * `lib/section-renders/dbcrosslinkpath.js` / `lib/data-common.js` と揃える。
 * - `_IsoPath` は文字列か文字列配列。空要素を除いて 1 件も残らなければ null。
 * - `_DB` が無く `_Work` だけがある場合は、`_Work` を同じ作品の DB 名として読む（`work: null`・`dbFromWork: true`）。
 *   `#Works_` / `Works_` で始まる値は作品名なので null。
 * 参照先 DB が実在するか・公開されているかは呼出元がカタログで確かめる。
 * @param {unknown} entry `value._DBCrossLinkPath`
 * @returns {{ work: string|null, db: string, field: string|null, isoPaths: string[], dbFromWork: boolean }|null}
 */
export function parseDbCrossLinkPath(entry) {
  if (!object(entry)) return null;
  const rawDB = typeof entry._DB === 'string' ? entry._DB.trim() : '';
  const rawWork = typeof entry._Work === 'string' ? entry._Work.trim() : '';
  let db = rawDB, work = rawWork || null, dbFromWork = false;
  if (!db) {
    if (!rawWork || /^#?Works_/.test(rawWork)) return null;
    db = rawWork; work = null; dbFromWork = true;
  }
  const isoPaths = (Array.isArray(entry._IsoPath) ? entry._IsoPath : [entry._IsoPath])
    .filter(value => typeof value === 'string').map(value => value.trim()).filter(Boolean);
  if (!isoPaths.length) return null;
  const field = typeof entry._Field === 'string' && entry._Field.trim() ? entry._Field.trim() : null;
  return { work, db, field, isoPaths, dbFromWork };
}

/** 公開配信URLも同じ画像キーへ正規化し、未知のオリジン・親参照は許可しない。 */
export function canonicalAIImagePath(value) {
  if (typeof value !== 'string') return null;
  let candidate = value;
  if (/^https?:\/\//i.test(candidate)) {
    let url;
    try { url = new URL(candidate); } catch { return null; }
    if (url.origin === 'https://database.numbertales-radiann.net') candidate = url.pathname.slice(1);
    else if (url.origin === 'https://radiann-kswg.github.io') candidate = url.pathname.replace(/^\/100BeautiesLab_CreationsDB\//, '');
    else return null;
  }
  try { candidate = decodeURIComponent(candidate); } catch { return null; }
  candidate = candidate.replace(/^creations-db\//, '');
  return candidate.startsWith('data/') && !candidate.split('/').some(p => p === '..' || p === '.') && !candidate.includes('\\')
    ? candidate : null;
}

/** 連名画像は読み取り順にかかわらず拒否を優先し、根拠のない画像も除外する。 */
export function createImagePermissionIndex() {
  const allowed = new Set();
  const denied = new Set();
  return {
    add(value, permitted) {
      const key = canonicalAIImagePath(value);
      if (key) (permitted === true ? allowed : denied).add(key);
    },
    has(value) {
      const key = canonicalAIImagePath(value);
      return key !== null && allowed.has(key) && !denied.has(key);
    },
    paths() {
      return [...allowed].filter(key => !denied.has(key));
    },
  };
}

/** AIHintsの本文は保ち、reference_imagesだけを確定した許可集合で絞る。 */
export function filterAIImageReferences(hints, permitted) {
  const references = value => {
    if (value === null) return null;
    if (typeof value === 'string') return permitted(value) ? value : undefined;
    if (Array.isArray(value)) return value.map(references).filter(v => v !== undefined);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value)
      .map(([key, child]) => [key, references(child)]).filter(([, child]) => child !== undefined));
    return undefined;
  };
  if (Array.isArray(hints)) return hints.map(v => filterAIImageReferences(v, permitted));
  if (!hints || typeof hints !== 'object') return hints;
  return Object.fromEntries(Object.entries(hints).map(([key, value]) => [key,
    key === 'reference_images' ? (references(value) ?? null) : filterAIImageReferences(value, permitted),
  ]));
}


/** 辞書で除外した衣装の構造化項目と、その衣装を示すAIHintsの文を除く。 */
export function filterCostumeOptouts(record, costumeRows) {
  for (const row of costumeRows) {
    if (Object.hasOwn(row, 'AI_Optout') && typeof row.AI_Optout !== 'boolean') throw new Error('Costume.AI_Optout は boolean が必要です');
  }
  const rejected = costumeRows.filter(row => row.AI_Optout === true);
  if (!rejected.length) return record;
  if (rejected.some(row => typeof row.Costume !== 'string' || !row.Costume)) throw new Error('除外するCostumeのコードがありません');
  const normalize = value => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  const codes = new Set(rejected.map(row => row.Costume));
  const appearance = Array.isArray(record.AppearanceDetail) ? record.AppearanceDetail : [];
  const attrText = entries => entries.flatMap(entry => (entry.Attrs ?? []).flatMap(attr =>
    Object.entries(attr).filter(([key, value]) => /_(JP|EN)$/.test(key) && typeof value === 'string').map(([, value]) => normalize(value))));
  const commonText = new Set(attrText(appearance.filter(entry => !codes.has(entry.Costume))));
  const phrases = new Set(attrText(appearance.filter(entry => codes.has(entry.Costume)))
    .filter(text => text.length >= 8 && !commonText.has(text)));
  for (const row of rejected) {
    for (const value of [row.Costume_JP, row.Costume_EN]) if (typeof value === 'string' && value.trim()) phrases.add(normalize(value));
    for (const value of [row.Costume, row.Costume_EN]) {
      if (typeof value !== 'string') continue;
      const base = normalize(value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+(costume|outfit)$/i, ''));
      phrases.add(`${base} costume`); phrases.add(`${base} outfit`);
    }
  }
  const blockedText = value => {
    const text = normalize(value);
    return [...phrases].some(phrase => text.includes(phrase))
      || [...codes].some(code => text === normalize(code) || text.includes(`(${normalize(code)})`));
  };
  const filter = value => {
    if (typeof value === 'string') return blockedText(value) ? undefined : value;
    if (Array.isArray(value)) return value.map(filter).filter(item => item !== undefined);
    if (!value || typeof value !== 'object') return value;
    if (codes.has(value.Costume) || codes.has(value.costume)) return undefined;
    return Object.fromEntries(Object.entries(value).filter(([key]) => !codes.has(key))
      .map(([key, item]) => [key, filter(item) ?? null]));
  };
  const result = { ...record };
  if (Array.isArray(record.AppearanceDetail)) result.AppearanceDetail = appearance.filter(entry => !codes.has(entry.Costume));
  if (record.AIHints) result.AIHints = filter(record.AIHints) ?? null;
  return result;
}

