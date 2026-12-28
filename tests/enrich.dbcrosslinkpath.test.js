/**
 * `_DBCrossLinkPath` 解決の基本テスト
 *
 * 目的:
 * - `#PNGFilePath`/`#PNGFileName` フィールド専用の DB/Work 横断パス参照が
 *   `_enrichment.images` へ正しく追記されること（`Images.*` 自体は非破壊のまま）
 * - `_DBLink`（レコード参照機構）とは異なり、対象レコードの検索・照合を行わないこと
 * - `Works_Hidden`/`DB_Hidden` の非公開制御が尊重されること
 *
 * NOTE:
 * - Service Worker 自体は起動せず、`EnrichmentProcessor` を直接呼びます（enrich.dblink.jump.merge.test.js と同パターン）。
 */
import { describe, it, expect } from 'vitest';

// data-common.js はブラウザ/SW向けにグローバル公開する設計だが、Node でも評価可能
import '../lib/data-common.js';
// クライアント側の解決ヘルパー（IIFE で globalThis.DBCrossLinkPathResolver を公開する）
import '../lib/section-renders/dbcrosslinkpath.js';
import { parseDbCrossLinkPath } from '../pkg/ai-image-policy.mjs';

/**
 * Node 用の最小 config スタブ（画像系の withRepoBase を満たす）
 */
const testConfig = {
  ORIGIN: 'http://localhost',
  withRepoBase: (p) => String(p || '')
};

/**
 * テスト用の最小 typedef。`Images` コンテナ配下に `arts_PNGPath` / `corefolder_PNGPath` の
 * 2フィールドを `#PNGFilePath[]` として宣言する（`_Field` の既定値/明示指定テストの両方で使う）。
 */
const IMAGE_TYPE_DEF = {
  $DefType: [
    {
      hashTag: 'Images',
      $type: [
        { hashTag: 'arts_PNGPath', $type: '#PNGFilePath[]', hashTag_JP: 'イラスト作品' },
        { hashTag: 'corefolder_PNGPath', $type: '#PNGFilePath[]', hashTag_JP: 'コアフォルダ画像' }
      ]
    }
  ]
};

/**
 * Node 用の最小 DataFetcher スタブ。
 * `_DBCrossLinkPath` の解決は対象レコードの検索を行わないため、`readDB` は不要。
 * 代わりに対象Workの typedef（readWorkType）・グローバルメタ（readGlobalMeta, Works_Hidden用）・
 * 作品別メタ（fetchJSON, DB_Hidden用）を提供する。
 */
class BaseDataFetcher {
  async readGlobalMeta() { return { CreationWorks: {} }; }
  async readGeneralVarsDefGlobal() { return {}; }
  async readGeneralVarsDefWork() { return {}; }
  async readGlobalType() { return {}; }
  async readWorkType() { return IMAGE_TYPE_DEF; }
  async fetchJSON() { return null; }
}

describe('_DBCrossLinkPath resolution (in-process)', () => {
  it('同一Work・別DB（_DB指定のみ）を解決し、対象DB自身のfolderHintで絶対パスを構築する', async () => {
    const dataFetcher = new BaseDataFetcher();
    const proc = new globalThis.EnrichmentProcessor(dataFetcher, testConfig);

    const rec = {
      Num: 22,
      Images: {
        arts_PNGPath: [
          'corefolders/autumnMoon/art_autumnMoon2023',
          { _DBCrossLinkPath: { _DB: 'SemiPrimary', _IsoPath: 'corefolders/autumnMoon/art_autumnMoon2025' } }
        ]
      }
    };

    const out = await proc.enrichRecords([rec], '#Works_XLPMain', 'Primary');
    const images = out[0]._enrichment?.images ?? [];
    const crossLinked = images.find((img) => img.url?.includes('art_autumnMoon2025'));

    expect(crossLinked).toBeTruthy();
    expect(crossLinked.url).toBe('/data/Works_XLPMain/Images/DB_SemiPrimary/arts/corefolders/autumnMoon/art_autumnMoon2025.png');
    // 非破壊: Images.* の生値は書き換えられていない
    expect(out[0].Images.arts_PNGPath[1]).toEqual({
      _DBCrossLinkPath: { _DB: 'SemiPrimary', _IsoPath: 'corefolders/autumnMoon/art_autumnMoon2025' }
    });
  });

  it('別Work（_Work指定）を解決し、参照元とは異なる作品ディレクトリの絶対パスを構築する', async () => {
    const dataFetcher = new BaseDataFetcher();
    const proc = new globalThis.EnrichmentProcessor(dataFetcher, testConfig);

    const rec = {
      Num: 1,
      Images: {
        arts_PNGPath: [
          { _DBCrossLinkPath: { _Work: 'XLPOther', _DB: 'Primary', _IsoPath: 'shared/art_shared' } }
        ]
      }
    };

    const out = await proc.enrichRecords([rec], '#Works_XLPMain', 'Primary');
    const images = out[0]._enrichment?.images ?? [];

    expect(images).toHaveLength(1);
    expect(images[0].url).toBe('/data/Works_XLPOther/Images/DB_Primary/arts/shared/art_shared.png');
  });

  it('_DB が欠落している場合は解決失敗し、例外も発生しない', async () => {
    const dataFetcher = new BaseDataFetcher();
    const proc = new globalThis.EnrichmentProcessor(dataFetcher, testConfig);

    const rec = { Num: 1, Images: { arts_PNGPath: [{ _DBCrossLinkPath: { _IsoPath: 'foo/bar' } }] } };
    const out = await proc.enrichRecords([rec], '#Works_XLPMain', 'Primary');

    expect(out[0]._enrichment?.images ?? []).toHaveLength(0);
  });

  it('_IsoPath が欠落・空文字列の場合は解決失敗する', async () => {
    const dataFetcher = new BaseDataFetcher();
    const proc = new globalThis.EnrichmentProcessor(dataFetcher, testConfig);

    const rec = {
      Num: 1,
      Images: { arts_PNGPath: [{ _DBCrossLinkPath: { _DB: 'SemiPrimary' } }, { _DBCrossLinkPath: { _DB: 'SemiPrimary', _IsoPath: '  ' } }] }
    };
    const out = await proc.enrichRecords([rec], '#Works_XLPMain', 'Primary');

    expect(out[0]._enrichment?.images ?? []).toHaveLength(0);
  });

  it('_Field 省略時は wrapper が出現したフィールドと同名を対象にする（folderHint=arts）', async () => {
    const dataFetcher = new BaseDataFetcher();
    const proc = new globalThis.EnrichmentProcessor(dataFetcher, testConfig);

    const rec = {
      Num: 1,
      Images: { arts_PNGPath: [{ _DBCrossLinkPath: { _DB: 'SemiPrimary', _IsoPath: 'foo/bar' } }] }
    };
    const out = await proc.enrichRecords([rec], '#Works_XLPMain', 'Primary');
    const images = out[0]._enrichment?.images ?? [];

    expect(images).toHaveLength(1);
    expect(images[0].url).toBe('/data/Works_XLPMain/Images/DB_SemiPrimary/arts/foo/bar.png');
  });

  it('_Field を明示指定すると、その画像フィールドのfolderHintで解決する（folderHint=corefolder）', async () => {
    const dataFetcher = new BaseDataFetcher();
    const proc = new globalThis.EnrichmentProcessor(dataFetcher, testConfig);

    const rec = {
      Num: 1,
      Images: {
        arts_PNGPath: [
          { _DBCrossLinkPath: { _DB: 'SemiPrimary', _Field: 'corefolder_PNGPath', _IsoPath: '22/emstk_corefolder22-1' } }
        ]
      }
    };
    const out = await proc.enrichRecords([rec], '#Works_XLPMain', 'Primary');
    const images = out[0]._enrichment?.images ?? [];

    expect(images).toHaveLength(1);
    expect(images[0].url).toBe('/data/Works_XLPMain/Images/DB_SemiPrimary/corefolder/22/emstk_corefolder22-1.png');
  });

  it('Works_Hidden: true の対象Workへの参照は解決失敗する', async () => {
    class HiddenWorkDataFetcher extends BaseDataFetcher {
      async readGlobalMeta() {
        return { CreationWorks: { '#Works_XLPHiddenTarget': { Works_Hidden: true } } };
      }
    }
    const dataFetcher = new HiddenWorkDataFetcher();
    const proc = new globalThis.EnrichmentProcessor(dataFetcher, testConfig);

    const rec = {
      Num: 1,
      Images: {
        arts_PNGPath: [
          { _DBCrossLinkPath: { _Work: 'XLPHiddenTarget', _DB: 'Primary', _IsoPath: 'foo/bar' } }
        ]
      }
    };
    const out = await proc.enrichRecords([rec], '#Works_XLPMain', 'Primary');

    expect(out[0]._enrichment?.images ?? []).toHaveLength(0);
  });

  it('DB_Hidden: true の対象DBへの参照は解決失敗する', async () => {
    class HiddenDbDataFetcher extends BaseDataFetcher {
      async fetchJSON(url) {
        if (String(url).endsWith('/Works_XLPMain/DataBases/db_meta.json')) {
          return { Databases: { '#DB_Secret': { DB_Hidden: true } } };
        }
        return null;
      }
    }
    const dataFetcher = new HiddenDbDataFetcher();
    const proc = new globalThis.EnrichmentProcessor(dataFetcher, testConfig);

    const rec = {
      Num: 1,
      Images: { arts_PNGPath: [{ _DBCrossLinkPath: { _DB: 'Secret', _IsoPath: 'foo/bar' } }] }
    };
    const out = await proc.enrichRecords([rec], '#Works_XLPMain', 'Primary');

    expect(out[0]._enrichment?.images ?? []).toHaveLength(0);
  });

  it('未宣言フィールド（対象Workのschemaで画像型として宣言されていない）への参照は解決失敗する', async () => {
    class UndeclaredFieldDataFetcher extends BaseDataFetcher {
      async readWorkType() {
        return { $DefType: [{ hashTag: 'Images', $type: [{ hashTag: 'arts_PNGPath', $type: '#PNGFilePath[]' }] }] };
      }
    }
    const dataFetcher = new UndeclaredFieldDataFetcher();
    const proc = new globalThis.EnrichmentProcessor(dataFetcher, testConfig);

    const rec = {
      Num: 1,
      Images: {
        arts_PNGPath: [
          { _DBCrossLinkPath: { _DB: 'SemiPrimary', _Field: 'notDeclared_PNGPath', _IsoPath: 'foo/bar' } }
        ]
      }
    };
    const out = await proc.enrichRecords([rec], '#Works_XLPMain', 'Primary');

    expect(out[0]._enrichment?.images ?? []).toHaveLength(0);
  });

  it('_IsoPath を配列で書くと 1 wrapper から複数の画像を返し、path は元の配列位置を指す', async () => {
    const dataFetcher = new BaseDataFetcher();
    const proc = new globalThis.EnrichmentProcessor(dataFetcher, testConfig);

    const rec = {
      Num: 1,
      Images: {
        arts_PNGPath: [
          'own/art_own',
          { _DBCrossLinkPath: { _DB: 'SemiPrimary', _IsoPath: ['shared/a', '  ', 'shared/b'] } }
        ]
      }
    };
    const out = await proc.enrichRecords([rec], '#Works_XLPMain', 'Primary');
    const crossLinked = (out[0]._enrichment?.images ?? []).filter((img) => img.path?.includes('_IsoPath'));

    expect(crossLinked.map((img) => img.url)).toEqual([
      '/data/Works_XLPMain/Images/DB_SemiPrimary/arts/shared/a.png',
      '/data/Works_XLPMain/Images/DB_SemiPrimary/arts/shared/b.png'
    ]);
    expect(crossLinked.map((img) => img.path)).toEqual([
      'Images.arts_PNGPath[1]._DBCrossLinkPath._IsoPath[0]',
      'Images.arts_PNGPath[1]._DBCrossLinkPath._IsoPath[2]'
    ]);
  });

  it('_DB を省略して _Work だけを書くと、現在作品の DB 名として読む（カタログにある場合）', async () => {
    class CatalogDataFetcher extends BaseDataFetcher {
      async fetchJSON(url) {
        if (String(url).endsWith('/Works_XLPMain/DataBases/db_meta.json')) {
          return { Databases: { '#DB_Primary': {}, '#DB_PrimaryMobs': {} } };
        }
        return null;
      }
    }
    const proc = new globalThis.EnrichmentProcessor(new CatalogDataFetcher(), testConfig);

    const rec = {
      Num: 1,
      Images: {
        arts_PNGPath: [{ _DBCrossLinkPath: { _Work: 'PrimaryMobs', _IsoPath: ['comics/p1', 'comics/p2'] } }]
      }
    };
    const out = await proc.enrichRecords([rec], '#Works_XLPMain', 'Primary');

    expect((out[0]._enrichment?.images ?? []).map((img) => img.url)).toEqual([
      '/data/Works_XLPMain/Images/DB_PrimaryMobs/arts/comics/p1.png',
      '/data/Works_XLPMain/Images/DB_PrimaryMobs/arts/comics/p2.png'
    ]);
  });

  it('_Work を DB 名として読み替えても、現在作品のカタログに無ければ解決しない', async () => {
    class CatalogDataFetcher extends BaseDataFetcher {
      async fetchJSON(url) {
        if (String(url).endsWith('/Works_XLPMain/DataBases/db_meta.json')) {
          return { Databases: { '#DB_Primary': {} } };
        }
        return null;
      }
    }
    const proc = new globalThis.EnrichmentProcessor(new CatalogDataFetcher(), testConfig);

    const rec = { Num: 1, Images: { arts_PNGPath: [{ _DBCrossLinkPath: { _Work: 'XLPOther', _IsoPath: 'foo/bar' } }] } };
    const out = await proc.enrichRecords([rec], '#Works_XLPMain', 'Primary');

    expect(out[0]._enrichment?.images ?? []).toHaveLength(0);
  });

  it('_DB を省略して作品名の書式（Works_ / #Works_）の _Work を書いた場合は解決しない', async () => {
    class CatalogDataFetcher extends BaseDataFetcher {
      async fetchJSON() {
        return { Databases: { '#DB_Works_XLPOther': {}, '#DB_Primary': {} } };
      }
    }
    const proc = new globalThis.EnrichmentProcessor(new CatalogDataFetcher(), testConfig);

    const rec = {
      Num: 1,
      Images: {
        arts_PNGPath: [
          { _DBCrossLinkPath: { _Work: 'Works_XLPOther', _IsoPath: 'foo/bar' } },
          { _DBCrossLinkPath: { _Work: '#Works_XLPOther', _IsoPath: 'foo/baz' } }
        ]
      }
    };
    const out = await proc.enrichRecords([rec], '#Works_XLPMain', 'Primary');

    expect(out[0]._enrichment?.images ?? []).toHaveLength(0);
  });
});

describe('_DBCrossLinkPath の読み方（クライアント・pkg の一致）', () => {
  const CASES = [
    { _DB: 'SemiPrimary', _IsoPath: 'a/b' },
    { _Work: 'XLPOther', _DB: 'Primary', _Field: 'arts_PNGPath', _IsoPath: ['a', 'b'] },
    { _Work: 'PrimaryMobs', _Field: 'comics_PNGPath', _IsoPath: ['cmc_01', ' ', 'cmc_02'] },
    { _Work: 'Works_X', _IsoPath: 'a' },
    { _Work: '#Works_X', _IsoPath: 'a' },
    { _IsoPath: 'a' },
    { _DB: 'Primary', _IsoPath: [] },
    { _DB: 'Primary', _IsoPath: ['  ', 3] },
    { _DB: '  ', _Work: 'PrimaryMobs', _IsoPath: 'a' }
  ];

  it.each(CASES.map((entry) => [JSON.stringify(entry), entry]))('%s', (_label, entry) => {
    const client = globalThis.DBCrossLinkPathResolver.extractCrossLinkEntry(entry);
    const pkg = parseDbCrossLinkPath(entry);
    if (client === null) {
      expect(pkg).toBeNull();
      return;
    }
    expect(pkg).toEqual({
      work: client.targetWork,
      db: client.targetDB,
      field: client.targetField,
      isoPaths: client.isoPaths,
      dbFromWork: client.dbFromWork
    });
  });

  it('クライアントの resolveDBCrossLinkPathAll は、_Work を DB 名に読み替えたときカタログ確認を要求する', async () => {
    const resolver = globalThis.DBCrossLinkPathResolver;
    const baseCtx = {
      currentWorkId: '#Works_XLPMain',
      currentDbName: 'Primary',
      currentFieldName: 'comics_PNGPath',
      isTargetHidden: async () => false,
      resolveTargetImageField: async () => ({ folderHint: 'comics', type: 'image', category: 'comics', layer: 'DataBases' }),
      buildPath: (workId, db, meta, isoPath) => `${workId}/${db}/${meta.folderHint}/${isoPath}`
    };
    const wrapper = { _DBCrossLinkPath: { _Work: 'PrimaryMobs', _IsoPath: ['p1', 'p2'] } };

    expect(await resolver.resolveDBCrossLinkPathAll(wrapper, baseCtx)).toEqual([]);
    expect(await resolver.resolveDBCrossLinkPathAll(wrapper, { ...baseCtx, hasTargetDB: async () => false })).toEqual([]);
    expect(await resolver.resolveDBCrossLinkPathAll(wrapper, { ...baseCtx, hasTargetDB: async () => true })).toEqual([
      '#Works_XLPMain/PrimaryMobs/comics/p1',
      '#Works_XLPMain/PrimaryMobs/comics/p2'
    ]);
    expect(await resolver.resolveDBCrossLinkPath(wrapper, { ...baseCtx, hasTargetDB: async () => true })).toBe(
      '#Works_XLPMain/PrimaryMobs/comics/p1'
    );
  });
});
