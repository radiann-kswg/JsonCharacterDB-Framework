/**
 * [mp4Player.js] - 動画（MP4）専用のセクションレンダラー
 *
 * `MP4s.<category>_MP4Path`（`#MP4FilePath[]`）を、キャラシート上でブラウザ標準の動画プレーヤーとして表示する。
 * - `mp4PlayerSection`（`CharacterSectionRendererRegistry`）: `$display.sectionWrapper === 'mp4PlayerSection'`
 *   宣言のフィールドを検出し、動画を1件ごとに描画する。
 * - URL の組み立てと、宣言・レコードの印（AI生成 / 進捗）の照合は `helpers.resolveMp4Asset`
 *   （`pages/characters.js`）に委譲する。本ファイルはパス規約を持たない（vrmViewer.js と同じ役割分担）。
 * - ループ再生は `$display.$loop`（true / false）で指定する。欄の宣言が `MP4s` 全体の宣言より優先で、未指定は false。
 * - `$display.$loopWait`（秒）を指定すると、終わりのコマで止まって待ってから先頭へ戻る。優先順は `$loop` と同じで、未指定は 0。
 * - 自動再生はしない。`preload="metadata"` で先頭のコマだけを見せ、本体は再生するまで読み込まない。
 *
 * @author 100BeautiesLab.
 * @version 1.0.0
 * @dependencies CharacterSectionRendererRegistry (section-wrapper-common.js)
 */
(() => {
	const sectionRegistry = globalThis.CharacterSectionRendererRegistry;
	if (!sectionRegistry?.registerSectionRenderer) return;

	/**
	 * 1件の動画を「動画 + 説明（バッジ・欄の名前）」として描画する
	 * @param {{url: string, label?: string, aiGenerated?: boolean, wip?: boolean}} asset
	 * @param {boolean} loop - ループ再生するか
	 * @param {number} loopWait - ループの折り返しで待つ秒数（0 なら待たない）
	 * @param {string} number - 欄の名前に添える番号（1件だけなら空文字）
	 * @param {Object} helpers - characters.js から渡される DOM helper 群
	 * @param {string} lang - 'jp' | 'en'
	 * @returns {HTMLElement}
	 */
	function buildPlayer(asset, loop, loopWait, number, helpers, lang) {
		const { el, createAIGenerationBadge, createWIPBadge } = helpers;
		const label = `${asset.label || (lang === 'en' ? 'Video' : '動画')}${number}`;
		const error = el('p', { class: 'mp4-player__error', role: 'alert', hidden: true }, [
			lang === 'en' ? 'Could not load the video. Reload the page to try again.' : '動画を読み込めませんでした。ページを再読み込みしてください。'
		]);
		// 待つときは標準の loop 属性を使わない（付けると ended が起きず、終わりで止まれない）
		const waits = loop && loopWait > 0;
		let timer;
		const cancelWait = () => clearTimeout(timer);
		const video = el('video', {
			class: 'mp4-player__video',
			src: asset.url,
			controls: '',
			playsinline: '',
			preload: 'metadata',
			'aria-label': label,
			...(loop && !waits ? { loop: '' } : {}),
			...(waits ? {
				onended: ({ currentTarget }) => {
					timer = setTimeout(() => {
						if (currentTarget.isConnected) currentTarget.play().catch(() => {});
					}, loopWait * 1000);
				},
				// 待っている間に再生やシークをしたら、その操作を優先する
				onplay: cancelWait,
				onseeking: cancelWait
			} : {}),
			onerror: (ev) => {
				ev.currentTarget.hidden = true;
				error.hidden = false;
			}
		}, []);
		const caption = el('figcaption', { class: 'mp4-player__caption' }, [
			asset.aiGenerated ? createAIGenerationBadge?.('ai-generation-badge--inline') : null,
			asset.wip ? createWIPBadge?.('wip-badge--inline') : null,
			label
		].filter(Boolean));
		return el('figure', { class: 'mp4-player' }, [video, error, caption]);
	}

	sectionRegistry.registerSectionRenderer('mp4PlayerSection', {
		match: (context) => {
			const display = context?.display ?? context?.item?.display ?? {};
			return display?.sectionWrapper === 'mp4PlayerSection';
		},

		/** @param {object} item @param {object} context */
		render: (item, context) => {
			const helpers = context?.helpers || {};
			const { wrapStandaloneSection, getCurrentPageLanguage, el, isPlainObject, resolveMp4Asset } = helpers;
			if (typeof el !== 'function' || typeof resolveMp4Asset !== 'function' || !isPlainObject?.(item?.value)) return null;

			const lang = getCurrentPageLanguage?.() || 'jp';
			const players = [];
			for (const [fieldName, value] of Object.entries(item.value)) {
				if (!/._MP4Path$/.test(fieldName)) continue;
				const paths = [value].flat().filter((v) => typeof v === 'string' && v.trim());
				for (const [i, relPath] of paths.entries()) {
					const asset = resolveMp4Asset(fieldName, relPath, lang);
					const loop = (asset.display?.$loop ?? item.display?.$loop) === true;
					const loopWait = Number(asset.display?.$loopWait ?? item.display?.$loopWait) || 0;
					// 同じ欄に複数あるときは、画像ギャラリーと同じ「(1/2)」で見分ける
					const number = paths.length > 1 ? ` (${i + 1}/${paths.length})` : '';
					players.push(buildPlayer(asset, loop, loopWait, number, helpers, lang));
				}
			}
			if (!players.length) return null;

			const listEl = el('div', { class: 'mp4-player-list' }, players);
			return typeof wrapStandaloneSection === 'function' ? wrapStandaloneSection(item, [listEl]) : listEl;
		}
	});
})();
