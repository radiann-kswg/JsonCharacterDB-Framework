/**
 * vars-def.mjs — メタのフィールド別辞書を読み込む。行辞書・typedef の合流は呼び出し側で行う。
 * @author 100BeautiesLab.
 */
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

/** 参照はスコープ内の辞書ファイルへの相対パスだけを許可する。 */
function dictionaryPath(dir, file) {
  if (typeof file !== 'string' || !/^[A-Za-z0-9_]+\.json$/.test(file)) {
    throw new Error('Invalid VarsDef varsDefFile: ' + file);
  }
  return join(dir, 'VarsDef', file);
}

/** 行の配列とキー付きの定義を区別し、誤ったファイルの配信を防ぐ。 */
function parseDefinition(key, text) {
  const value = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value) !== key.startsWith('#List_')) {
    throw new Error('Invalid VarsDef dictionary: ' + key);
  }
  return value;
}

/**
 * 検証・編集ツールと R2 投入用。参照不備はその場で例外とし、不完全な状態で書き込まない。
 * @param {string} file db_meta.json のパス
 * @returns {Object} General.$VarsDef 展開済みのメタ
 */
export function readMetaSync(file) {
  const meta = JSON.parse(readFileSync(file, 'utf8'));
  const dir = dirname(file);
  const base = basename(dir) === 'DataBases' ? dirname(dir) : dir;
  for (const [key, value] of Object.entries(meta?.General?.$VarsDef ?? {})) {
    if (!value || !Object.hasOwn(value, 'varsDefFile')) continue;
    const source = dictionaryPath(base, value.varsDefFile);
    meta.General.$VarsDef[key] = parseDefinition(key, readFileSync(source, 'utf8'));
  }
  return meta;
}

/** 閲覧用。欠損時も他の定義・カタログを残し、並列読み込みの完了順に依存しない。 */
export async function resolveVarsDefFiles(meta, dir) {
  const vars = meta?.General?.$VarsDef;
  if (!vars || typeof vars !== 'object' || Array.isArray(vars)) return meta;
  const entries = await Promise.all(Object.entries(vars).map(async ([key, value]) => {
    if (!value || !Object.hasOwn(value, 'varsDefFile')) return [key, value];
    try {
      const source = dictionaryPath(dir, value.varsDefFile);
      return [key, parseDefinition(key, await readFile(source, 'utf8'))];
    } catch {
      return null;
    }
  }));
  return { ...meta, General: { ...meta.General, $VarsDef: Object.fromEntries(entries.filter(Boolean)) } };
}
