/**
 * lib/section-renders/vrmViewer.js の最小回帰テスト
 *
 * three.js / @pixiv/three-vrm はビューア起動ボタン押下時にのみ動的 import されるため、
 * このテストではボタンを押さない（= import() を発火させない）範囲でのみ検証する。
 * つまりテストが three.js 無しで完走すること自体が「クリックまで無関係にロードしない」
 * 設計の裏付けになる。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = dirname(__dirname);

beforeAll(async () => {
  const ts = Date.now();
  const wrapperUrl = `${pathToFileURL(join(repoRoot, 'lib/section-wrapper-common.js')).href}?vrm-viewer-test=${ts}`;
  await import(wrapperUrl);
  const vrmViewerUrl = `${pathToFileURL(join(repoRoot, 'lib/section-renders/vrmViewer.js')).href}?vrm-viewer-test=${ts}`;
  await import(vrmViewerUrl);
});

/** テスト用の最小 DOM-likeモック el() ヘルパー（real DOM を必要としない） */
function el(tag, props = {}, children = []) {
  return { tag, props, children: Array.isArray(children) ? children : [children] };
}

describe('vrmViewerSection', () => {
  it('registers itself into CharacterSectionRendererRegistry', () => {
    const registry = globalThis.CharacterSectionRendererRegistry;
    const names = registry.getRegisteredSectionRenderers().map((r) => r.name);
    expect(names).toContain('vrmViewerSection');
  });

  it('resolves by $display.sectionWrapper declaration', () => {
    const registry = globalThis.CharacterSectionRendererRegistry;
    expect(registry.resolveSectionRendererName({
      display: { sectionWrapper: 'vrmViewerSection' }
    })).toBe('vrmViewerSection');
  });

  it('returns null when corefolder_VRMPath is empty', () => {
    const registry = globalThis.CharacterSectionRendererRegistry;
    const result = registry.renderWithRegisteredSectionRenderer(
      { key: 'VRMs', value: { corefolder_VRMPath: [] }, display: { sectionWrapper: 'vrmViewerSection' } },
      { helpers: { el, buildVrmAssetUrl: () => '/mock.vrm', wrapStandaloneSection: (item, children) => ({ wrapped: item.key, children }) } }
    );
    expect(result).toBeNull();
  });

  it('builds a poster + launch button card without importing three.js', () => {
    const registry = globalThis.CharacterSectionRendererRegistry;
    // folderHint（フィールド名 `corefolder_VRMPath` の接頭辞由来）がURL構築へ正しく渡ることも検証する
    const buildVrmAssetUrl = (relPath, ext, folderHint) => `/mock/${folderHint}/${relPath}${ext}`;

    const result = registry.renderWithRegisteredSectionRenderer(
      {
        key: 'VRMs',
        value: { corefolder_VRMPath: ['16/vrm_corefolder16'] },
        display: { sectionWrapper: 'vrmViewerSection' }
      },
      {
        isStandaloneSubField: true,
        helpers: {
          el,
          buildVrmAssetUrl,
          getCurrentPageLanguage: () => 'jp',
          isPlainObject: (v) => v != null && typeof v === 'object' && !Array.isArray(v),
          wrapStandaloneSection: (item, children) => ({ wrapped: item.key, children })
        }
      }
    );

    expect(result?.wrapped).toBe('VRMs');
    const listEl = result?.children?.[0];
    expect(listEl?.props?.class).toBe('model-viewer-list');
    const card = listEl?.children?.[0];
    expect(card?.props?.class).toBe('model-viewer');

    // 2カラム構造: ポスター画像（__media）の右隣に起動ボタン/ステージ（__body）が並ぶ
    const media = card?.children?.find((c) => c?.props?.class === 'model-viewer__media');
    const poster = media?.children?.find((c) => c?.props?.class === 'model-viewer__poster');
    expect(poster?.props?.src).toBe('/mock/corefolder/16/vrm_corefolder16.png');

    const body = card?.children?.find((c) => c?.props?.class === 'model-viewer__body');
    const launchBtn = body?.children?.find((c) => c?.props?.class === 'model-viewer__launch-btn');
    expect(launchBtn?.children?.[0]).toBe('3Dビューアを起動');
    expect(typeof launchBtn?.props?.onclick).toBe('function');
    // AI 生成の判定 helper が無いときはバッジを出さない
    expect(body?.children?.some((c) => String(c?.props?.class || '').includes('ai-generation-badge'))).toBe(false);
  });

  /**
   * AI 生成物の判定（isAIGeneratedVrmAsset）と「AI生成」バッジの描画を回帰確認する。
   * 判定そのものは characters.js 側にあるので、ここでは helper へ渡す引数とバッジの置き場所だけを見る。
   */
  function renderVrmCards(paths, extraHelpers = {}) {
    const registry = globalThis.CharacterSectionRendererRegistry;
    const result = registry.renderWithRegisteredSectionRenderer(
      {
        key: 'VRMs',
        value: { corefolder_VRMPath: paths },
        display: { sectionWrapper: 'vrmViewerSection' }
      },
      {
        isStandaloneSubField: true,
        helpers: {
          el,
          buildVrmAssetUrl: (relPath, ext, folderHint) => `/mock/${folderHint}/${relPath}${ext}`,
          getCurrentPageLanguage: () => 'jp',
          isPlainObject: (v) => v != null && typeof v === 'object' && !Array.isArray(v),
          wrapStandaloneSection: (item, children) => ({ wrapped: item.key, children }),
          ...extraHelpers
        }
      }
    );
    return result?.children?.[0]?.children || [];
  }

  it('puts an AI-generation badge at the top of the body column for AI-generated VRMs only', () => {
    const calls = [];
    const isAIGeneratedVrmAsset = (fieldName, rawValue) => {
      calls.push([fieldName, rawValue]);
      return rawValue === '16/vrm_corefolder16_ai';
    };
    const createAIGenerationBadge = (extraClass) => el('span', { class: `ai-generation-badge ${extraClass}` }, ['AI生成']);

    const [aiCard, plainCard] = renderVrmCards(['16/vrm_corefolder16_ai', '16/vrm_corefolder16'], {
      isAIGeneratedVrmAsset,
      createAIGenerationBadge
    });

    // 判定 helper には「フィールド名」と「レコードに書かれた生の値」を渡す
    expect(calls).toEqual([
      ['corefolder_VRMPath', '16/vrm_corefolder16_ai'],
      ['corefolder_VRMPath', '16/vrm_corefolder16']
    ]);

    expect(aiCard?.props?.class).toBe('model-viewer model-viewer--ai-generated');
    const aiBody = aiCard?.children?.find((c) => c?.props?.class === 'model-viewer__body');
    expect(aiBody?.children?.[0]?.props?.class).toBe('ai-generation-badge ai-generation-badge--inline');
    const aiPoster = aiCard?.children
      ?.find((c) => c?.props?.class === 'model-viewer__media')
      ?.children?.find((c) => c?.props?.class === 'model-viewer__poster');
    expect(aiPoster?.props?.alt).toContain('（AI生成）');

    expect(plainCard?.props?.class).toBe('model-viewer');
    const plainBody = plainCard?.children?.find((c) => c?.props?.class === 'model-viewer__body');
    expect(plainBody?.children?.some((c) => String(c?.props?.class || '').includes('ai-generation-badge'))).toBe(false);
  });

  it('puts a WIP badge after the AI badge and joins both notes in the poster alt', () => {
    const createAIGenerationBadge = (extraClass) => el('span', { class: `ai-generation-badge ${extraClass}` }, ['AI生成']);
    const createWIPBadge = (extraClass) => el('span', { class: `wip-badge ${extraClass}` }, ['進捗']);
    const [bothCard, wipCard] = renderVrmCards(['16/vrm_both', '16/vrm_wip'], {
      isAIGeneratedVrmAsset: (_f, v) => v === '16/vrm_both',
      isWIPVrmAsset: () => true,
      createAIGenerationBadge,
      createWIPBadge
    });

    expect(bothCard?.props?.class).toBe('model-viewer model-viewer--ai-generated model-viewer--wip');
    const bothBody = bothCard?.children?.find((c) => c?.props?.class === 'model-viewer__body');
    expect(bothBody?.children?.[0]?.props?.class).toBe('ai-generation-badge ai-generation-badge--inline');
    expect(bothBody?.children?.[1]?.props?.class).toBe('wip-badge wip-badge--inline');
    const bothPoster = bothCard?.children
      ?.find((c) => c?.props?.class === 'model-viewer__media')
      ?.children?.find((c) => c?.props?.class === 'model-viewer__poster');
    expect(bothPoster?.props?.alt).toContain('（AI生成・進捗）');

    expect(wipCard?.props?.class).toBe('model-viewer model-viewer--wip');
    const wipBody = wipCard?.children?.find((c) => c?.props?.class === 'model-viewer__body');
    expect(wipBody?.children?.[0]?.props?.class).toBe('wip-badge wip-badge--inline');
  });

  it('does not show a badge when the badge helper is missing', () => {
    const [card] = renderVrmCards(['16/vrm_corefolder16'], { isAIGeneratedVrmAsset: () => true });
    expect(card?.props?.class).toBe('model-viewer');
  });
});
