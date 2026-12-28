import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { globSync } from 'glob';
import { or } from '@radiann-kswg/trit-logic';
import { validateImageOptouts, isImageOptedOut, resolveAssetAIOptout, validateAIGenerationMarks, isAIGeneratedAsset, validateWIPMarks, isWIPAsset, canonicalAIImagePath, createImagePermissionIndex, filterAIImageReferences, filterCostumeOptouts } from '../pkg/ai-image-policy.mjs';

const fields = [
  { hashTag: 'concept_PNGName' },
  { hashTag: 'designAlt_PNGPath', AI_Optout: true },
  { hashTag: 'corefolder_PNGPath', AI_Optout: false },
];
const record = {
  Images: { concept_PNGName: 'sheet', designAlt_PNGPath: ['idol'], corefolder_PNGPath: ['61/a', '61/b'] },
  Images_AIOptout: { corefolder_PNGPath: ['61/b'] },
};

describe('画像単位の AI オプトアウト', () => {
  it('typedef と個別ファイルを合成し、false で除外を解除しない', () => {
    const source = structuredClone(record);
    validateImageOptouts(source, fields);
    expect(isImageOptedOut(source, fields, 'concept_PNGName', 'sheet')).toBe(false);
    expect(isImageOptedOut(source, fields, 'designAlt_PNGPath', 'idol')).toBe(true);
    expect(isImageOptedOut(source, fields, 'corefolder_PNGPath', '61/a')).toBe(false);
    expect(isImageOptedOut(source, fields, 'corefolder_PNGPath', '61/b')).toBe(true);
    expect(isImageOptedOut({ ...source, AI_Optout: true }, fields, 'concept_PNGName', 'sheet')).toBe(true);
    expect(isImageOptedOut({ ...source, AI_Optout: false }, fields, 'designAlt_PNGPath', 'idol')).toBe(true);
    expect(isImageOptedOut(source, fields, 'unknown', 'sheet')).toBe(true);
    expect(source).toEqual(record);
  });

  it.each([
    { bad: { typo: ['sheet'] } },
    { bad: { concept_PNGName: ['Sheet'] } },
    { bad: { concept_PNGName: ['sheet.png'] } },
    { bad: { concept_PNGName: 'sheet' } },
    { bad: { concept_PNGName: [] } },
    { bad: { concept_PNGName: [null] } },
    { bad: [] },
    { bad: true },
  ])('書き間違い・型不正を拒否する: $bad', ({ bad }) => {
    expect(() => validateImageOptouts({ ...record, Images_AIOptout: bad }, fields)).toThrow();
  });

  it('アセットの宣言では非推奨の null を受け付け、レコードの指定は boolean を要求する', () => {
    expect(() => validateImageOptouts({ ...record, AI_Optout: 'false' }, fields)).toThrow();
    expect(() => validateImageOptouts({ ...record, AI_Optout: null }, fields)).toThrow();
    expect(() => validateImageOptouts(record, [...fields, { hashTag: 'x', AI_Optout: 'null' }])).toThrow();
    expect(() => validateImageOptouts(record, [...fields, { hashTag: 'x', AI_Optout: null }])).not.toThrow();
  });

  it('非推奨の宣言・進捗・AI生成を null とし、明示的な除外を優先する', () => {
    const advisoryFields = [...fields, { hashTag: 'rough_PNGPath', AI_Optout: null }];
    const source = {
      ...record,
      Images_AIGeneration: { corefolder_PNGPath: ['61/b'] },
      Images_WIP: { concept_PNGName: ['sheet'] },
    };
    expect(resolveAssetAIOptout(source, advisoryFields, 'rough_PNGPath', 'draft')).toBeNull();
    expect(resolveAssetAIOptout(source, advisoryFields, 'concept_PNGName', 'sheet')).toBeNull();
    expect(resolveAssetAIOptout(source, advisoryFields, 'corefolder_PNGPath', '61/a')).toBe(false);
    expect(resolveAssetAIOptout(source, advisoryFields, 'corefolder_PNGPath', '61/b')).toBe(true);
    expect(resolveAssetAIOptout({ ...source, Images_AIOptout: {} }, advisoryFields, 'corefolder_PNGPath', '61/b')).toBeNull();
    expect(isImageOptedOut(source, advisoryFields, 'concept_PNGName', 'sheet')).toBe(false);
    expect(resolveAssetAIOptout({ ...source, AI_Optout: true }, advisoryFields, 'concept_PNGName', 'sheet')).toBe(true);
  });

  it('全組み合わせで trit-logic の or を層ごとに畳み込んだ結果と一致する', () => {
    // 層: レコードの AI_Optout / Images_AIOptout / フィールドの AI_Optout / 進捗 / AI 生成。省略は false として畳み込む
    for (const recordOptout of [true, false, undefined]) {
      for (const listed of [true, false]) {
        for (const fieldOptout of [true, null, false, undefined]) {
          for (const wip of [true, false]) {
            for (const generated of [true, false]) {
              const def = { hashTag: 'concept_PNGName', ...(fieldOptout !== undefined && { AI_Optout: fieldOptout }), ...(wip && { isWIP: true }) };
              const source = {
                Images: { concept_PNGName: 'sheet' },
                ...(recordOptout !== undefined && { AI_Optout: recordOptout }),
                ...(listed && { Images_AIOptout: { concept_PNGName: ['sheet'] } }),
                ...(generated && { Images_AIGeneration: { concept_PNGName: ['sheet'] } }),
              };
              const expected = [recordOptout ?? false, listed, fieldOptout === undefined ? false : fieldOptout, wip ? null : false, generated ? null : false].reduce(or, false);
              expect(resolveAssetAIOptout(source, [def], 'concept_PNGName', 'sheet'), JSON.stringify({ recordOptout, listed, fieldOptout, wip, generated })).toBe(expected);
            }
          }
        }
      }
    }
  });

  it('参照先フィールドと VRM の進捗・AI生成も非推奨として扱う', () => {
    const field = { hashTag: 'corefolder_PNGPath', AI_Optout: false };
    const link = { _DBCrossLinkPath: { _DB: 'Primary', _Field: 'rough_PNGPath', _IsoPath: '61/draft' } };
    const target = { hashTag: 'rough_PNGPath', isWIP: true };
    expect(resolveAssetAIOptout({}, [field], field.hashTag, link, { resolveTargetFields: () => [target] })).toBeNull();
    expect(resolveAssetAIOptout({}, [field], field.hashTag, link, {
      resolveTargetFields: () => [{ ...target, AI_Optout: true }],
    })).toBe(true);

    const vrm = { hashTag: 'corefolderWip_VRMPath' };
    expect(resolveAssetAIOptout({}, [{ ...vrm, isAIGeneration: true }], vrm.hashTag, '5/asset', { container: 'VRMs' })).toBeNull();
    expect(resolveAssetAIOptout({ VRMs_WIP: { [vrm.hashTag]: ['5/asset'] } }, [vrm], vrm.hashTag, '5/asset', { container: 'VRMs' })).toBeNull();
  });

  it('上位の不許可・連名画像の除外を読み取り順にかかわらず優先する', () => {
    for (const decisions of [[true, false], [false, true]]) {
      const index = createImagePermissionIndex();
      for (const allowed of decisions) index.add('data/Works_Test/Images/DB_Primary/arts/shared.png', allowed);
      expect(index.has('https://database.numbertales-radiann.net/data/Works_Test/Images/DB_Primary/arts/shared.png')).toBe(false);
      expect(index.paths()).toEqual([]);
      expect(index.has('data/Works_Test/Images/orphan.png')).toBe(false);
    }
  });

  it('既知の配信URLだけを正規化し、不明URLや親参照を拒否する', () => {
    expect(canonicalAIImagePath('https://radiann-kswg.github.io/100BeautiesLab_CreationsDB/data/a.png')).toBe('data/a.png');
    for (const value of ['https://example.com/data/a.png', 'data/../a.png', 'data/%2e%2e/a.png', 'data/a\\b.png', '%XX', null]) {
      expect(canonicalAIImagePath(value)).toBeNull();
    }
  });

  it('AIHints の入れ子・配列から除外参照だけを取り去り、本文とnullを保持する', () => {
    const source = { prompt: 'keep', forms: [{ reference_images: { main: null, gallery: ['yes', 'no'] }, other: 'keep' }] };
    expect(filterAIImageReferences(source, value => value === 'yes')).toEqual({
      prompt: 'keep', forms: [{ reference_images: { main: null, gallery: ['yes'] }, other: 'keep' }],
    });
    expect(source.forms[0].reference_images.gallery).toEqual(['yes', 'no']);
  });

  it('衣装辞書の拒否は外見・自由文・構造化AIHintsに適用し、元データを変えない', () => {
    const source = { AppearanceDetail: [{ Costume: 'stage', Attrs: [{ value_EN: 'special red vest' }] }, { Costume: 'usual' }],
      AIHints: { common: ['base design', 'special red vest (stage outfit)'], prompt: 'A character in stage costume',
        forms: [{ Costume: 'stage', detail: 'blocked' }, { Costume: 'usual', detail: 'keep' }] } };
    const filtered = filterCostumeOptouts(source, [{ Costume: 'stage', Costume_EN: 'Stage Costume', AI_Optout: true }]);
    expect(filtered.AppearanceDetail).toEqual([{ Costume: 'usual' }]);
    expect(filtered.AIHints).toEqual({ common: ['base design'], prompt: null, forms: [{ Costume: 'usual', detail: 'keep' }] });
    expect(source.AppearanceDetail).toHaveLength(2);
    expect(() => filterCostumeOptouts(source, [{ Costume: 'stage', AI_Optout: 'false' }])).toThrow();
  });

  it('AI 生成物の印はフィールド単位とファイル単位を合成し、AI 除外とは独立している', () => {
    const genFields = [
      { hashTag: 'concept_PNGName' },
      { hashTag: 'conceptWip_PNGPath', isAIGeneration: true },
      { hashTag: 'corefolder_PNGPath', isAIGeneration: false },
    ];
    const source = {
      Images: { concept_PNGName: 'sheet', conceptWip_PNGPath: ['wip/a'], corefolder_PNGPath: ['61/a', '61/b', { _DBCrossLinkPath: { _DB: 'Primary', _IsoPath: '61/c' } }] },
      Images_AIGeneration: { corefolder_PNGPath: ['61/b'] },
    };
    const snapshot = structuredClone(source);
    validateAIGenerationMarks(source, genFields);
    expect(isAIGeneratedAsset(source, genFields, 'concept_PNGName', 'sheet')).toBe(false);
    expect(isAIGeneratedAsset(source, genFields, 'conceptWip_PNGPath', 'wip/a')).toBe(true);
    expect(isAIGeneratedAsset(source, genFields, 'corefolder_PNGPath', '61/a')).toBe(false);
    expect(isAIGeneratedAsset(source, genFields, 'corefolder_PNGPath', '61/b')).toBe(true);
    expect(isAIGeneratedAsset(source, genFields, 'corefolder_PNGPath', source.Images.corefolder_PNGPath[2])).toBe(false);
    expect(isAIGeneratedAsset(source, genFields, 'unknown', 'sheet')).toBe(false);
    // 宣言が取れないとき（fields が空）は、ファイル単位の印があっても AI 生成物とはみなさない
    expect(isAIGeneratedAsset(source, [], 'corefolder_PNGPath', '61/b')).toBe(false);
    expect(isAIGeneratedAsset({ Images_AIGeneration: { undeclared_PNGName: ['x'] } }, genFields, 'undeclared_PNGName', 'x')).toBe(false);
    // AI 生成物の印は AI 利用の許否を変えない
    expect(isImageOptedOut(source, genFields, 'corefolder_PNGPath', '61/b')).toBe(false);
    expect(source).toEqual(snapshot);
  });

  it('進捗画像（WIP）の印は AI 生成物の印と独立に、同じ規則で読む', () => {
    const fields = [
      { hashTag: 'mechaWip_PNGPath', isAIGeneration: true, isWIP: true },
      { hashTag: 'concept_PNGName' },
      { hashTag: 'corefolder_PNGPath', isWIP: false },
    ];
    const source = {
      Images: { mechaWip_PNGPath: ['m/a'], concept_PNGName: 'sheet', corefolder_PNGPath: ['61/a', '61/b'] },
      Images_WIP: { corefolder_PNGPath: ['61/b'] },
    };
    validateWIPMarks(source, fields);
    expect(isWIPAsset(source, fields, 'mechaWip_PNGPath', 'm/a')).toBe(true);
    expect(isWIPAsset(source, fields, 'concept_PNGName', 'sheet')).toBe(false);
    expect(isWIPAsset(source, fields, 'corefolder_PNGPath', '61/a')).toBe(false);
    expect(isWIPAsset(source, fields, 'corefolder_PNGPath', '61/b')).toBe(true);
    // 進捗の印は AI 生成物の判定に影響しない（逆も同じ）
    expect(isAIGeneratedAsset(source, fields, 'corefolder_PNGPath', '61/b')).toBe(false);
    expect(isWIPAsset({ ...source, Images_WIP: undefined, Images_AIGeneration: { corefolder_PNGPath: ['61/a'] } }, fields, 'corefolder_PNGPath', '61/a')).toBe(false);
    // VRMs と _DBCrossLinkPath も同じ形
    const vrm = { VRMs: { corefolder_VRMPath: ['57/a'] }, VRMs_WIP: { corefolder_VRMPath: ['57/a'] } };
    const vrmFields = [{ hashTag: 'corefolder_VRMPath' }];
    validateWIPMarks(vrm, vrmFields, { container: 'VRMs' });
    expect(isWIPAsset(vrm, vrmFields, 'corefolder_VRMPath', '57/a', { container: 'VRMs' })).toBe(true);
    const link = { _DBCrossLinkPath: { _DB: 'Proxy', _Field: 'concept_PNGName', _IsoPath: 'x/a' } };
    const resolveTargetFields = () => [{ hashTag: 'concept_PNGName', isWIP: true }];
    expect(isWIPAsset({ Images: { arts_PNGPath: [link] } }, [], 'arts_PNGPath', link, { resolveTargetFields })).toBe(true);
    // 書き間違い・型不正は拒否する
    expect(() => validateWIPMarks({ ...source, Images_WIP: { corefolder_PNGPath: ['61/c'] } }, fields)).toThrow();
    expect(() => validateWIPMarks(source, [{ hashTag: 'corefolder_PNGPath', isWIP: 'true' }])).toThrow();
  });

  it('isWIP: null は欄では決めず、ファイル単位の印だけで判定する（isAIGeneration の null は拒否）', () => {
    const fields = [{ hashTag: 'concept_PNGName', AI_Optout: false, isWIP: null }];
    const source = { Images: { concept_PNGName: ['done', 'draft'] }, Images_WIP: { concept_PNGName: ['draft'] } };
    expect(() => validateWIPMarks(source, fields)).not.toThrow();
    expect(isWIPAsset(source, fields, 'concept_PNGName', 'done')).toBe(false);
    expect(isWIPAsset(source, fields, 'concept_PNGName', 'draft')).toBe(true);
    expect(resolveAssetAIOptout(source, fields, 'concept_PNGName', 'done')).toBe(false);
    expect(resolveAssetAIOptout(source, fields, 'concept_PNGName', 'draft')).toBeNull();
    expect(() => validateAIGenerationMarks(source, [{ hashTag: 'concept_PNGName', isAIGeneration: null }])).toThrow();
  });

  it('_DBCrossLinkPath は resolveTargetFields で参照先フィールドの宣言を見る', () => {
    const fields = [{ hashTag: 'arts_PNGPath' }];
    const link = { _DBCrossLinkPath: { _Work: '#Works_Other', _DB: 'Proxy', _Field: 'concept_PNGName', _IsoPath: 'x/a' } };
    const sameName = { _DBCrossLinkPath: { _Work: '#Works_Other', _DB: 'Proxy', _IsoPath: 'x/b' } };
    const source = { Images: { arts_PNGPath: ['own/a', link, sameName] } };
    const targets = {
      Proxy: [{ hashTag: 'concept_PNGName', isAIGeneration: true }, { hashTag: 'arts_PNGPath' }],
    };
    const seen = [];
    const resolveTargetFields = parsed => { seen.push(parsed); return targets[parsed.db] ?? null; };
    // 参照先の `_Field` が AI 生成物の宣言を持てば true。参照元の通常画像と、宣言の無い参照先フィールドは false
    expect(isAIGeneratedAsset(source, fields, 'arts_PNGPath', link, { resolveTargetFields })).toBe(true);
    expect(isAIGeneratedAsset(source, fields, 'arts_PNGPath', sameName, { resolveTargetFields })).toBe(false);
    expect(isAIGeneratedAsset(source, fields, 'arts_PNGPath', 'own/a', { resolveTargetFields })).toBe(false);
    expect(seen.map(parsed => [parsed.work, parsed.db, parsed.field])).toEqual([['#Works_Other', 'Proxy', 'concept_PNGName'], ['#Works_Other', 'Proxy', null]]);
    // 参照元が未宣言でも、参照先の宣言は読む（ページの未宣言キーのフォールバックと同じ）
    expect(isAIGeneratedAsset(source, [], 'arts_PNGPath', link, { resolveTargetFields })).toBe(true);
    // 参照先を引けない・resolveTargetFields が無いときは参照元の宣言だけで判定する
    expect(isAIGeneratedAsset(source, fields, 'arts_PNGPath', link, { resolveTargetFields: () => null })).toBe(false);
    expect(isAIGeneratedAsset(source, fields, 'arts_PNGPath', link)).toBe(false);
  });

  it('VRMs のファイル単位の印も同じ形で読む', () => {
    const vrmFields = [{ hashTag: 'corefolder_VRMPath' }];
    const source = { VRMs: { corefolder_VRMPath: ['57/a', '57/b'] }, VRMs_AIGeneration: { corefolder_VRMPath: ['57/b'] } };
    const options = { container: 'VRMs' };
    validateAIGenerationMarks(source, vrmFields, options);
    expect(isAIGeneratedAsset(source, vrmFields, 'corefolder_VRMPath', '57/a', options)).toBe(false);
    expect(isAIGeneratedAsset(source, vrmFields, 'corefolder_VRMPath', '57/b', options)).toBe(true);
    expect(isAIGeneratedAsset(source, vrmFields, 'corefolder_VRMPath', '57/b')).toBe(false);
    expect(() => validateAIGenerationMarks({ ...source, VRMs_AIGeneration: { corefolder_VRMPath: ['57/c'] } }, vrmFields, options)).toThrow();
  });

  it.each([
    { bad: { typo: ['sheet'] } },
    { bad: { concept_PNGName: ['sheet.png'] } },
    { bad: { concept_PNGName: 'sheet' } },
    { bad: { concept_PNGName: [] } },
    { bad: [] },
  ])('AI 生成物の印の書き間違い・型不正を拒否する: $bad', ({ bad }) => {
    expect(() => validateAIGenerationMarks({ ...record, Images_AIGeneration: bad }, fields)).toThrow();
  });

  it('boolean 以外の isAIGeneration を拒否する', () => {
    expect(() => validateAIGenerationMarks(record, [{ hashTag: 'concept_PNGName', isAIGeneration: 'true' }])).toThrow();
  });

  // NumberTales の実データ指定の回帰は tests/data.ai-image-policy-numbertales.test.js（下流の同期から除外できるよう分離）
  it('すべての作品 DB の宣言と指定値（AI 除外・AI 生成物の印・進捗の印）が一致する', () => {
    const global = JSON.parse(fs.readFileSync('data/db_type.json', 'utf8'));
    for (const file of globSync('data/Works_*/DataBases/db_*.json')) {
      if (/db_(meta|type|temp)\.json$/.test(file)) continue;
      const work = JSON.parse(fs.readFileSync(file.replace(/db_[^/\\]+\.json$/, 'db_type.json'), 'utf8'));
      const childrenOf = container => [...(global.$DefType ?? []), ...(work.$DefType ?? [])]
        .filter(def => def.hashTag === container).flatMap(def => Array.isArray(def.$type) ? def.$type : []);
      const definitions = childrenOf('Images');
      const vrmDefinitions = childrenOf('VRMs');
      const records = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const source of records) {
        expect(() => validateImageOptouts(source, definitions), file).not.toThrow();
        expect(() => validateAIGenerationMarks(source, definitions), file).not.toThrow();
        expect(() => validateAIGenerationMarks(source, vrmDefinitions, { container: 'VRMs' }), file).not.toThrow();
        expect(() => validateWIPMarks(source, definitions), file).not.toThrow();
        expect(() => validateWIPMarks(source, vrmDefinitions, { container: 'VRMs' }), file).not.toThrow();
      }
    }
  });

  it('作品・DB・カテゴリの AI_Optout は true / null / false のどれか（null は非推奨）', () => {
    const trit = [true, null, false];
    const works = JSON.parse(fs.readFileSync('data/db_meta.json', 'utf8')).CreationWorks ?? {};
    for (const [key, work] of Object.entries(works)) {
      if (Object.hasOwn(work, 'AI_Optout')) expect(trit, key).toContain(work.AI_Optout);
    }
    for (const file of globSync('data/Works_*/**/db_meta.json')) {
      for (const [key, entry] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')).Databases ?? {})) {
        for (const target of [entry, ...(entry._Secondaries ?? [])]) {
          if (Object.hasOwn(target, 'AI_Optout')) expect(trit, `${file} ${key}`).toContain(target.AI_Optout);
        }
      }
    }
  });
});
