/**
 * `deftype` / `meta` 系エンドポイントの `$VarsDef` 合成テスト
 *
 * db_meta.json と db_type.json に辞書が分散していても、
 * API 応答から一貫して参照できることを確認する。
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { globSync } from 'glob';
import { CreationsDBClient } from '../pkg/nodejs/index.mjs';
import { readMetaSync } from '../pkg/nodejs/vars-def.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = dirname(__dirname);

function loadText(relPath) {
  return readFileSync(join(repoRoot, relPath), 'utf-8');
}

function loadSwCommonIntoContext(overrides = {}) {
  const code = loadText('lib/sw-common.js');
  const context = {
    console,
    Response: globalThis.Response,
    Headers: globalThis.Headers,
    URL: globalThis.URL,
    fetch: globalThis.fetch,
    self: {
      location: { origin: 'https://example.invalid', pathname: '/' }
    },
    ...overrides
  };

  vm.runInNewContext(code, context, { filename: 'lib/sw-common.js' });
  return context;
}

describe('ApiEndpointHandlers merges vars defs across meta/type sources', () => {
  it('展開は非破壊で宣言順を保ち、不正パス・欠損・型違いの定義だけを省く', async () => {
    const calls = [];
    const ctx = loadSwCommonIntoContext({ fetch: async url => {
      const path = new URL(url).pathname;
      calls.push(path);
      return path.endsWith('dict_A.json') ? new Response('[{"a":1}]') : new Response('', { status: 404 });
    } });
    const reader = new ctx.self.DataFetcher(new ctx.self.SWConfig('/pages'));
    const meta = { Databases: { '#DB_Test': { DB_Hidden: true } }, General: { $VarsDef: {
      '#List_A': { varsDefFile: 'dict_A.json' },
      $Def_Inline: { $DefType: [] },
      $Def_Wrong: { varsDefFile: 'dict_A.json' },
      $Def_Missing: { varsDefFile: 'def_B.json' },
      $Def_Nested: { varsDefFile: 'VarsDef/dict_C.json' },
      $Def_Unsafe: { varsDefFile: '../dict_C.json' }
    } } };
    reader.beginRequestScope();
    const resolved = await reader.resolveVarsDefFiles(meta, '/data/Localization');
    reader.endRequestScope();
    expect(calls).toEqual(['/data/Localization/VarsDef/dict_A.json', '/data/Localization/VarsDef/def_B.json']);
    expect(Object.keys(resolved.General.$VarsDef)).toEqual(['#List_A', '$Def_Inline']);
    expect(resolved.General.$VarsDef['#List_A']).toEqual([{ a: 1 }]);
    expect(resolved.Databases['#DB_Test'].DB_Hidden).toBe(true);
    expect(meta.General.$VarsDef['#List_A'].varsDefFile).toBe('dict_A.json');
  });

  it('カタログだけなら辞書を読まず、展開結果の共有はリクエスト内に限る', async () => {
    const calls = [];
    const ctx = loadSwCommonIntoContext({ fetch: async url => {
      const path = new URL(url).pathname;
      calls.push(path);
      if (path === '/data/db_meta.json') {
        return Response.json({ General: { $VarsDef: { '#List_A': { varsDefFile: 'dict_A.json' } } } });
      }
      return Response.json(path.endsWith('dict_A.json') ? [1] : {});
    } });
    const reader = new ctx.self.DataFetcher(new ctx.self.SWConfig('/pages'));
    reader.beginRequestScope();
    const catalog = await reader.readGlobalMeta({ catalogOnly: true });
    expect(calls).toEqual(['/data/db_meta.json']);
    const [a, b] = await Promise.all([reader.readGlobalMeta(), reader.readGlobalMeta()]);
    reader.endRequestScope();
    expect(a).toBe(b);
    expect(a.General.$VarsDef['#List_A']).toEqual([1]);
    expect(catalog.General.$VarsDef['#List_A']).toEqual({ varsDefFile: 'dict_A.json' });
    expect(await reader.readGlobalMeta()).not.toBe(a);
  });

  it('行辞書も並行取得し、完了順にかかわらず共有リストを宣言順に連結する', async () => {
    const ctx = loadSwCommonIntoContext();
    const reader = new ctx.self.DataFetcher(new ctx.self.SWConfig('/pages'));
    const entry = { compatListKey: '#List_Class', scopeField: { id: 1 } };
    reader.readDictionaryMeta = async () => ({ Dictionaries: {
      '#Dict_A': { ...entry, dictFile: 'Class/dict_A.json' }, '#Dict_B': entry, '#Dict_C': entry
    } });
    const original = [];
    reader.readDictionaryType = async () => ({ $VarsDef: { '#List_Class': original } });
    const calls = [];
    reader.fetchJSON = async path => {
      calls.push(path);
      if (path.endsWith('/Class/dict_A.json')) {
        await Promise.resolve();
        return [{ parallel: calls.length === 3 }];
      }
      if (path.endsWith('dict_B.json')) throw new Error('missing');
      return [{ id: 3 }];
    };
    const { vars } = await reader.readDictionaryBundle('/data/Dictionaries');
    expect(vars['#List_Class']).toEqual([{ id: 1, parallel: true }, { id: 3 }]);
    expect(original).toEqual([]);
    expect(vars['#List_Class'][0]).not.toBe(vars['#Dict_A'][0]);
  });

  it('全スコープのフィールド別辞書を SW・Node・配信用メタで同じ形に復元する', async () => {
    const ctx = loadSwCommonIntoContext({ fetch: async url => {
      try { return new Response(loadText(new URL(url).pathname.slice(1))); }
      catch { return new Response('', { status: 404 }); }
    } });
    const reader = new ctx.self.DataFetcher(new ctx.self.SWConfig('/pages'));
    const handlers = new ctx.self.ApiEndpointHandlers(reader);
    const client = new CreationsDBClient(repoRoot, { includeHidden: true });
    const paths = globSync('data/**/db_meta.json', { cwd: repoRoot, posix: true });
    const files = [];
    for (const path of paths) {
      const declarations = JSON.parse(loadText(path)).General?.$VarsDef ?? {};
      const keys = Object.keys(declarations).filter(k => declarations[k]?.varsDefFile);
      if (!keys.length) continue;
      for (const key of keys) {
        const { varsDefFile } = declarations[key];
        const prefix = key.startsWith('$Def_') ? 'def' : key.startsWith('$EnumDef_') ? 'enum' : 'dict';
        expect(varsDefFile, path + ' ' + key).toBe(prefix + key.slice(key.indexOf('_')) + '.json');
        files.push(path.replace(/(?:DataBases\/)?db_meta\.json$/, 'VarsDef/' + varsDefFile));
      }
      const expected = readMetaSync(join(repoRoot, path));
      const scope = path.split('/')[1];
      if (scope === 'References' || scope === 'Localization') {
        const res = await handlers.routeCommonEndpoints(['layers', scope, 'meta']);
        expect(await res.json(), path).toEqual(expected);
        continue;
      }
      const global = scope === 'db_meta.json';
      const sw = global ? await reader.readGlobalMeta() : await reader.readWorkMeta('#' + scope);
      const node = global ? await client.getMeta() : await client.getWorkMeta(scope);
      for (const result of [sw, node]) {
        const vars = result.General.$VarsDef;
        expect(Object.keys(vars).filter(k => keys.includes(k)), path).toEqual(keys);
        for (const key of keys) expect(vars[key], path + ' ' + key).toEqual(expected.General.$VarsDef[key]);
      }
    }
    expect(files.sort()).toEqual(globSync('data/**/VarsDef/*.json', { cwd: repoRoot, posix: true }).sort());
    expect((await handlers.routeCommonEndpoints(['layers', '..', 'meta'])).status).toBe(404);
  });

  it('handleDeftypeGlobalEndpoint includes type-side enum definitions', async () => {
    const ctx = loadSwCommonIntoContext();
    const ApiEndpointHandlers = ctx?.self?.ApiEndpointHandlers;
    expect(ApiEndpointHandlers).toBeTypeOf('function');

    const stubFetcher = {
      readGlobalMeta: async () => ({
        General: {
          $VarsDef: {
            $EnumDef_GenderType: {
              '#Female': { GenderType: 'Female', GenderType_JP: '女性' }
            }
          }
        }
      }),
      readGlobalType: async () => ({
        $VarsDef: {
          $EnumDef_Decave: {
            '#Decave5': { Decave: '9xV', DecaveText_JP: 'クィントナイン(99.999%以上)' }
          }
        }
      })
    };

    const handlers = new ApiEndpointHandlers(stubFetcher);
    const res = await handlers.handleDeftypeGlobalEndpoint();

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json?.General?.$VarsDef?.$EnumDef_GenderType?.['#Female']?.GenderType).toBe('Female');
    expect(json?.General?.$VarsDef?.$EnumDef_Decave?.['#Decave5']?.Decave).toBe('9xV');
  });

  it('handleWorkMetaEndpoint includes work type vars defs inside meta response', async () => {
    const ctx = loadSwCommonIntoContext();
    const ApiEndpointHandlers = ctx?.self?.ApiEndpointHandlers;
    expect(ApiEndpointHandlers).toBeTypeOf('function');

    const stubFetcher = {
      readWorkMeta: async () => ({
        General: {
          $VarsDef: {
            '#List_RelationLabel': [
              { RelationLabel: 'allies', RelationLabel_JP: '味方' }
            ]
          }
        }
      }),
      readWorkType: async () => ({
        $VarsDef: {
          $EnumDef_Decave: {
            '#Decave3': { Decave: '99.9%+', DecaveText_JP: 'トリナイン(99.9%以上)' }
          }
        }
      })
    };

    const handlers = new ApiEndpointHandlers(stubFetcher);
    const res = await handlers.handleWorkMetaEndpoint('Works_PastDivers');

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.work).toBe('#Works_PastDivers');
    expect(Array.isArray(json?.meta?.General?.$VarsDef?.['#List_RelationLabel'])).toBe(true);
    expect(json?.meta?.General?.$VarsDef?.$EnumDef_Decave?.['#Decave3']?.Decave).toBe('99.9%+');
  });

  it('DataFetcher merges dictionary DBs into global meta vars defs', async () => {
    const jsonByPath = {
      '/data/db_meta.json': {
        General: {
          $VarsDef: {
            $EnumDef_GenderType: {
              '#Female': { GenderType: 'Female', GenderType_JP: '女性' }
            }
          }
        }
      },
      '/data/Dictionaries/db_meta.json': {
        Dictionaries: {
          '#Dict_Area': {
            keyField: 'Area',
            compatListKey: '#List_Area'
          },
          '#Dict_Faction': {
            keyField: 'Faction',
            compatListKey: '#List_Faction'
          }
        }
      },
      '/data/Dictionaries/db_type.json': {
        $VarsDef: {}
      },
      '/data/Dictionaries/dict_Area.json': [
        { Area: '九蓮国', Area_EN: 'LotusNinea' }
      ],
      '/data/Dictionaries/dict_Faction.json': [
        { Faction: '百花繚乱研究所', FactionsBaseArea: { Area: '九蓮国' } }
      ]
    };

    const fetchStub = async (url, opt = {}) => {
      const pathname = new URL(url).pathname;
      const body = jsonByPath[pathname];
      if ((opt?.method || 'GET').toUpperCase() === 'HEAD') {
        return new Response('', { status: body ? 200 : 404 });
      }
      if (!body) {
        return new Response('not found', { status: 404 });
      }
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' }
      });
    };

    const ctx = loadSwCommonIntoContext({ fetch: fetchStub });
    const SWConfig = ctx?.self?.SWConfig;
    const DataFetcher = ctx?.self?.DataFetcher;
    expect(SWConfig).toBeTypeOf('function');
    expect(DataFetcher).toBeTypeOf('function');

    const fetcher = new DataFetcher(new SWConfig('/pages'));
    const meta = await fetcher.readGlobalMeta();

    expect(Array.isArray(meta?.General?.$VarsDef?.['#Dict_Area'])).toBe(true);
    expect(Array.isArray(meta?.General?.$VarsDef?.['#List_Area'])).toBe(true);
    expect(meta?.General?.$VarsDef?.['#Dict_Faction']?.[0]?.FactionsBaseArea?.Area).toBe('九蓮国');
    expect(meta?.Dictionaries?.['#Dict_Area']?.file).toBeUndefined();
    expect(meta?.Dictionaries?.['#Dict_Area']?.keyField).toBe('Area');
    expect(meta?.Dictionaries?.['#Dict_Faction']?.keyField).toBe('Faction');
  });
});
