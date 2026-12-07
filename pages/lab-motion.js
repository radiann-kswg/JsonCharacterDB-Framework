const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const frames = new WeakMap();

/**
 * 見出しの読み上げ・選択用テキストを保持し、疑似要素の文字だけを約 180 ms で切り替える。
 * @param {HTMLElement|null} target - 見出しまたはインデックスバッジ
 */
export function scrambleText(target) {
	const text = target?.textContent;
	if (!text?.trim() || !window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) return;
	if (frames.has(target)) cancelAnimationFrame(frames.get(target));

	const letters = [...text];
	const start = performance.now();
	let lastStep = -1;
	const tick = (time) => {
		const step = Math.floor(Math.max(0, time - start) / 45);
		if (step >= 4 || !target.isConnected || target.textContent !== text) {
			delete target.dataset.scrambling;
			frames.delete(target);
			return;
		}
		if (step !== lastStep) {
			lastStep = step;
			const visible = Math.ceil(letters.length * step / 4);
			target.dataset.scrambling = letters.map((letter, index) =>
				index < visible || !/[\p{L}\p{N}]/u.test(letter)
					? letter
					: GLYPHS[Math.floor(Math.random() * GLYPHS.length)]
			).join('');
		}
		frames.set(target, requestAnimationFrame(tick));
	};
	frames.set(target, requestAnimationFrame(tick));
}

globalThis.document?.querySelectorAll('[data-scramble]').forEach(scrambleText);
