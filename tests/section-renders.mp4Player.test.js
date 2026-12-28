/**
 * lib/section-renders/mp4Player.js の最小回帰テスト（動画の描画とループ指定）
 */
import { existsSync, readFileSync } from 'node:fs';
import { globSync } from 'glob';
import { beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(async () => {
  await import('../lib/section-wrapper-common.js');
  await import('../lib/section-renders/mp4Player.js');
});

const el = (tag, props = {}, children = []) => ({ tag, props, children });

function render(value, asset = {}, display = {}) {
  const result = globalThis.CharacterSectionRendererRegistry.renderWithRegisteredSectionRenderer(
    { key: 'MP4s', value, display: { sectionWrapper: 'mp4PlayerSection', ...display } },
    {
      helpers: {
        el,
        isPlainObject: (v) => v != null && typeof v === 'object' && !Array.isArray(v),
        getCurrentPageLanguage: () => 'jp',
        resolveMp4Asset: (field, raw) => ({ url: `/mock/${field}/${raw}.mp4`, label: '変形', ...asset }),
        createAIGenerationBadge: () => 'AI',
        createWIPBadge: () => 'WIP',
        wrapStandaloneSection: (item, children) => ({ children })
      }
    }
  );
  return result?.children?.[0]?.children ?? null;
}

describe('mp4PlayerSection', () => {
  it('*_MP4Path の文字列だけを、自動再生しない動画として1件ずつ描画する', () => {
    const players = render({ transformWip_MP4Path: ['05/a', { hideText: 'x' }, '05/b'], other: ['c'] });
    expect(players.map((p) => p.children[0].props.src)).toEqual([
      '/mock/transformWip_MP4Path/05/a.mp4',
      '/mock/transformWip_MP4Path/05/b.mp4'
    ]);
    const { props } = players[0].children[0];
    expect(props).toMatchObject({ controls: '', preload: 'metadata', 'aria-label': '変形 (1/2)' });
    expect(props).not.toHaveProperty('autoplay');
  });

  it('$display.$loop が true のときだけループし、欄の指定が全体の指定より優先される', () => {
    const loops = (fieldLoop, containerLoop) =>
      'loop' in render({ a_MP4Path: 'x' }, { display: { $loop: fieldLoop } }, { $loop: containerLoop })[0].children[0].props;
    expect(loops(true)).toBe(true);
    expect(loops(false)).toBe(false);
    expect(loops(undefined)).toBe(false);
    expect(loops(undefined, true)).toBe(true);
    expect(loops(false, true)).toBe(false);
  });

  it('$display.$loopWait の秒数だけ終わりで待ってから再生し直し、待つ間の操作があれば取り消す', () => {
    const propsOf = (display, container) => render({ a_MP4Path: 'x' }, { display }, container)[0].children[0].props;
    expect(propsOf({ $loop: true, $loopWait: 0 }, { $loopWait: 2 })).toHaveProperty('loop');
    expect(propsOf({ $loop: false, $loopWait: 2 })).not.toHaveProperty('onended');

    vi.useFakeTimers();
    const props = propsOf({ $loop: true }, { $loopWait: 1.25 });
    expect(props).not.toHaveProperty('loop');
    const currentTarget = { isConnected: true, play: vi.fn(async () => {}) };
    props.onended({ currentTarget });
    vi.advanceTimersByTime(1249);
    expect(currentTarget.play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(currentTarget.play).toHaveBeenCalledTimes(1);
    props.onended({ currentTarget });
    props.onseeking();
    vi.advanceTimersByTime(5000);
    expect(currentTarget.play).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('AI 生成・進捗のバッジを欄の名前の前に置く', () => {
    expect(render({ a_MP4Path: 'x' }, { aiGenerated: true, wip: true })[0].children[2].children).toEqual(['AI', 'WIP', '変形']);
  });

  it('動画が無ければ何も出さない', () => {
    expect(render({ a_MP4Path: [] })).toBeNull();
  });
});

describe('登録データ', () => {
  it('登録した動画は実ファイルがある', () => {
    for (const file of globSync('data/Works_*/DataBases/db_*.json')) {
      const [, work, db] = /(Works_[^/\\]+)[/\\]DataBases[/\\]db_(.+)\.json$/.exec(file);
      if (/^(meta|type|temp)$|_temp$/.test(db)) continue;
      for (const { MP4s } of JSON.parse(readFileSync(file, 'utf8'))) {
        for (const [field, value] of Object.entries(MP4s ?? {})) {
          for (const rel of [value].flat().filter((v) => typeof v === 'string')) {
            const path = `data/${work}/MP4s/DB_${db}/${field.replace(/_MP4Path$/, '')}/${rel}.mp4`;
            expect(existsSync(path), path).toBe(true);
          }
        }
      }
    }
  });
});
