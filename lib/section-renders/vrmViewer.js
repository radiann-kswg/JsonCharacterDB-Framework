/**
 * [vrmViewer.js] - VRM(3Dアバター)専用のセクションレンダラー
 *
 * `VRMs.corefolder_VRMPath`（`#VRMFilePath[]`）を、キャラシート上で3Dビューアとして表示する。
 * - `vrmViewerSection`（`CharacterSectionRendererRegistry`）: `$display.sectionWrapper === 'vrmViewerSection'`
 *   宣言のフィールドを検出し、サムネイル + 起動ボタン + 3Dステージのカードを1エントリごとに描画する。
 * - three.js / `@pixiv/three-vrm`（`pages/vendor/` に同梱）は「3Dビューアを起動」ボタン押下時にのみ
 *   動的 import する。通常のページ閲覧・VRMを持たないキャラの表示・他フィールドの描画では一切ロードしない。
 * - URLの組み立ては `helpers.buildVrmAssetUrl`（`pages/characters.js`）に委譲し、本ファイルはパス規約を持たない
 *   （`TailsUnit_PNGName` に対する `helpers.buildTailsUnitImageUrl` と同じ役割分担）。
 * - AI 生成物の判定も `helpers.isAIGeneratedVrmAsset(fieldName, rawValue)` に任せる（宣言 `isAIGeneration` と
 *   レコードの `VRMs_AIGeneration` の照合は characters.js 側）。true のカードは右カラムの先頭に
 *   `helpers.createAIGenerationBadge` の「AI生成」バッジを置く。どちらかの helper が無ければバッジは出さない。
 * - 読み込んだファイルに glTF のアニメーション（変形モーション等）が入っていれば、ステージの下に再生操作
 *   （再生/一時停止・コマ送り・シークバー・クリップ選択）を出す。入っていなければ従来どおり静止表示のみ。
 *   自動再生はしない（閲覧者が再生を押すまで先頭の姿勢で止めておく）。
 * - 値が `.glb` で終わる要素は VRM ではなく glTF バイナリとして読む（例: "7274IS181/181-182-dock.glb"）。
 *
 * @author 100BeautiesLab.
 * @version 1.2.0
 * @dependencies CharacterSectionRendererRegistry (section-wrapper-common.js), pages/vendor/three, pages/vendor/three-vrm
 */
(() => {
	const sectionRegistry = globalThis.CharacterSectionRendererRegistry;
	if (!sectionRegistry?.registerSectionRenderer) return;

	// three.js / three-vrm の動的import結果をモジュールスコープでキャッシュする。
	// 同一ページに複数のVRMカードがあっても、実際のimport/ネットワーク要求は1回だけにする。
	let threeModulesPromise = null;

	/**
	 * three本体・GLTFLoader・OrbitControls・three-vrm を動的importする。
	 * @returns {Promise<{THREE:Object, GLTFLoader:Function, OrbitControls:Function, VRM:Object}>}
	 */
	function loadThreeModules() {
		if (!threeModulesPromise) {
			threeModulesPromise = Promise.all([
				import('three'),
				import('three/addons/loaders/GLTFLoader.js'),
				import('three/addons/controls/OrbitControls.js'),
				import('@pixiv/three-vrm')
			]).then(([THREE, gltfMod, controlsMod, VRM]) => ({
				THREE,
				GLTFLoader: gltfMod.GLTFLoader,
				OrbitControls: controlsMod.OrbitControls,
				VRM
			}));
		}
		return threeModulesPromise;
	}

	/** コマ送り 1 回ぶんの秒数（制作側の書き出しが 24fps のため） */
	const FRAME_STEP_SECONDS = 1 / 24;

	/**
	 * 再生位置を delta 秒だけ進める。末尾（または先頭）に達したら止める。ループはしない
	 * （変形は「収納 → 展開 → 再収納」で 1 往復が完結するため、勝手に繰り返さない）。
	 * @param {number} time - 現在の再生位置（秒）
	 * @param {number} delta - 進める秒数（負なら戻す）
	 * @param {number} duration - クリップの長さ（秒）
	 * @returns {{time:number, ended:boolean}} ended は端に達したとき true
	 */
	function advancePlaybackTime(time, delta, duration) {
		const total = Number.isFinite(duration) && duration > 0 ? duration : 0;
		const next = (Number.isFinite(time) ? time : 0) + (Number.isFinite(delta) ? delta : 0);
		if (next >= total) return { time: total, ended: true };
		if (next <= 0) return { time: 0, ended: delta < 0 };
		return { time: next, ended: false };
	}

	/**
	 * 再生位置の表示用文字列（例: "3.4 / 8.5 s"）を返す。
	 * @param {number} time @param {number} duration
	 * @returns {string}
	 */
	function formatPlaybackTime(time, duration) {
		const fix = (v) => (Number.isFinite(v) && v > 0 ? v : 0).toFixed(1);
		return `${fix(time)} / ${fix(duration)} s`;
	}

	/**
	 * glTF アニメーションの再生制御を作る。AnimationMixer の時間は自前で持ち、
	 * アクションは常に paused のまま `action.time` を直接動かす（シークとコマ送りを同じ経路にするため）。
	 * @param {Object} THREE @param {Object} root - アニメーション対象のルート（gltf.scene）
	 * @param {Array<Object>} clips - gltf.animations
	 * @returns {{clips:Array<{name:string,duration:number}>, select:Function, seek:Function, step:Function,
	 *   play:Function, pause:Function, update:Function, getState:Function, onChange:Function}}
	 */
	function createPlayback(THREE, root, clips) {
		const mixer = new THREE.AnimationMixer(root);
		const listeners = [];
		let action = null;
		let index = 0;
		let time = 0;
		let playing = false;

		const duration = () => clips[index]?.duration || 0;
		const notify = () => listeners.forEach((fn) => fn());
		const apply = () => {
			if (!action) return;
			action.time = time;
			mixer.update(0);
		};

		const api = {
			clips: clips.map((clip, i) => ({ name: clip.name || `#${i + 1}`, duration: clip.duration || 0 })),
			/** @param {number} nextIndex - 再生するクリップの番号 */
			select(nextIndex) {
				if (!clips[nextIndex]) return;
				if (action) action.stop();
				index = nextIndex;
				action = mixer.clipAction(clips[index]);
				action.play();
				action.paused = true;
				time = 0;
				playing = false;
				apply();
				notify();
			},
			/** @param {number} seconds - 移動先の再生位置（秒） */
			seek(seconds) {
				time = Math.min(Math.max(Number(seconds) || 0, 0), duration());
				apply();
				notify();
			},
			/** @param {number} frames - 進めるコマ数（負なら戻す）。コマ送りは再生を止める */
			step(frames) {
				playing = false;
				api.seek(time + frames * FRAME_STEP_SECONDS);
			},
			play() {
				// 末尾で止まっているときは先頭から再生し直す
				if (time >= duration()) time = 0;
				playing = true;
				apply();
				notify();
			},
			pause() {
				playing = false;
				notify();
			},
			/** レンダリングループから毎フレーム呼ぶ。@param {number} delta - 前フレームからの秒数 */
			update(delta) {
				if (!playing) return;
				const next = advancePlaybackTime(time, delta, duration());
				time = next.time;
				if (next.ended) playing = false;
				apply();
				notify();
			},
			getState: () => ({ index, time, duration: duration(), playing }),
			/** @param {Function} fn - 状態が変わるたびに呼ぶ */
			onChange: (fn) => listeners.push(fn)
		};
		api.select(0);
		return api;
	}

	/**
	 * three.js シーンを初期化し、VRMを読み込んでレンダリングループを開始する。
	 * `renderDetail`（characters.js）が別キャラの描画で `#detail` を丸ごと差し替えると、
	 * ここで作った canvas はDOMから切り離されるが、rAFループ自体は自動停止しない。
	 * そのため毎フレーム `canvas.isConnected` を確認し、切断されたらループを止めて破棄する
	 * （呼び出し側 = characters.js 本体の改修は不要な自己完結型のクリーンアップ）。
	 * @param {{stage: HTMLElement, vrmUrl: string}} opts
	 * @returns {Promise<Object|null>} glTF アニメーションがあれば再生制御（createPlayback の戻り値）、無ければ null
	 */
	async function initViewer({ stage, vrmUrl }) {
		const { THREE, GLTFLoader, OrbitControls, VRM } = await loadThreeModules();

		const width = stage.clientWidth || 320;
		const height = stage.clientHeight || 320;

		const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
		renderer.setSize(width, height);
		renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		stage.appendChild(renderer.domElement);

		const scene = new THREE.Scene();
		const camera = new THREE.PerspectiveCamera(30, width / height, 0.1, 20);
		camera.position.set(0, 1.3, 2.2);

		scene.add(new THREE.AmbientLight(0xffffff, 1.2));
		const dirLight = new THREE.DirectionalLight(0xffffff, 1.0);
		dirLight.position.set(1, 1, 1);
		scene.add(dirLight);

		const controls = new OrbitControls(camera, renderer.domElement);
		controls.target.set(0, 1.0, 0);
		controls.enableDamping = true;
		controls.update();

		const loader = new GLTFLoader();
		loader.register((parser) => new VRM.VRMLoaderPlugin(parser));

		const gltf = await new Promise((resolve, reject) => {
			loader.load(vrmUrl, resolve, undefined, reject);
		});

		const vrm = gltf.userData.vrm || null;
		// VRM 拡張の無い glTF（複数機体の合体モーション等の `.glb`）は gltf.scene をそのまま表示する
		const root = vrm ? vrm.scene : gltf.scene || null;
		if (vrm) VRM.VRMUtils.rotateVRM0(vrm);
		if (root) {
			scene.add(root);
			// 固定カメラ位置は等身の低いモデルで下に沈むため、実寸のバウンディングボックス中心へフィットさせる
			const box = new THREE.Box3().setFromObject(root);
			const center = box.getCenter(new THREE.Vector3());
			const size = box.getSize(new THREE.Vector3());
			const fov = THREE.MathUtils.degToRad(camera.fov);
			const dist = (Math.max(size.y, size.x / camera.aspect) / 2) / Math.tan(fov / 2) * 1.4;
			camera.position.set(center.x, center.y, center.z + dist);
			controls.target.copy(center);
			controls.update();
		}

		// 変形モーション等の glTF アニメーション。VRM として読めなかった場合も gltf.scene を表示して再生する
		const clips = Array.isArray(gltf.animations) ? gltf.animations.filter((clip) => clip?.duration > 0) : [];
		const playback = clips.length && gltf.scene ? createPlayback(THREE, gltf.scene, clips) : null;
		// three-vrm は毎フレーム正規化ボーンの姿勢を実ボーンへ書き戻す。アニメーションは実ボーンを直接動かすので、
		// 再生対象があるモデルでは書き戻しを止める（止めないとヒューマノイドのボーンだけ動かなくなる）
		if (playback && vrm?.humanoid) vrm.humanoid.autoUpdateHumanBones = false;

		const canvas = renderer.domElement;
		const clock = new THREE.Clock();

		const handleResize = () => {
			const w = stage.clientWidth || width;
			const h = stage.clientHeight || height;
			renderer.setSize(w, h);
			camera.aspect = w / h;
			camera.updateProjectionMatrix();
		};
		window.addEventListener('resize', handleResize);

		const tick = () => {
			if (!canvas.isConnected) {
				window.removeEventListener('resize', handleResize);
				controls.dispose();
				renderer.dispose();
				return;
			}
			const delta = clock.getDelta();
			if (playback) playback.update(delta);
			if (vrm) vrm.update(delta);
			controls.update();
			renderer.render(scene, camera);
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
		return playback;
	}

	/**
	 * 再生操作（再生/一時停止・コマ送り・シークバー・クリップ選択・時間表示）を組み立てる。
	 * @param {Object} playback - createPlayback の戻り値
	 * @param {Function} el - characters.js の DOM helper
	 * @param {string} lang - 'jp' | 'en'
	 * @returns {HTMLElement}
	 */
	function buildTransport(playback, el, lang) {
		const t = lang === 'en'
			? { play: 'Play', pause: 'Pause', prev: 'Previous frame', next: 'Next frame', seek: 'Playback position', clip: 'Motion' }
			: { play: '再生', pause: '一時停止', prev: '1コマ戻す', next: '1コマ進める', seek: '再生位置', clip: 'モーション' };

		const playBtn = el('button', { type: 'button', class: 'model-viewer__transport-btn model-viewer__transport-btn--play',
			onclick: () => (playback.getState().playing ? playback.pause() : playback.play()) }, [t.play]);
		const prevBtn = el('button', { type: 'button', class: 'model-viewer__transport-btn', 'aria-label': t.prev, title: t.prev,
			onclick: () => playback.step(-1) }, ['◀']);
		const nextBtn = el('button', { type: 'button', class: 'model-viewer__transport-btn', 'aria-label': t.next, title: t.next,
			onclick: () => playback.step(1) }, ['▶']);
		const seek = el('input', { type: 'range', class: 'model-viewer__seek', min: '0', step: '0.001', value: '0', 'aria-label': t.seek,
			// pause() の通知でシークバーが現在位置へ書き戻されるので、先に値を読んでおく
			oninput: (ev) => { const target = Number(ev.currentTarget.value); playback.pause(); playback.seek(target); } }, []);
		const time = el('span', { class: 'model-viewer__time' }, ['']);

		const clipSelect = playback.clips.length > 1
			? el('select', { class: 'model-viewer__clip', 'aria-label': t.clip,
				onchange: (ev) => playback.select(Number(ev.currentTarget.value)) },
			playback.clips.map((clip, i) => el('option', { value: String(i) }, [clip.name])))
			: null;

		const sync = () => {
			const state = playback.getState();
			playBtn.textContent = state.playing ? t.pause : t.play;
			playBtn.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
			seek.max = String(state.duration);
			// ドラッグ中の値を上書きしないよう、差があるときだけ書き戻す
			if (Math.abs(Number(seek.value) - state.time) > 0.0005) seek.value = String(state.time);
			time.textContent = formatPlaybackTime(state.time, state.duration);
		};
		playback.onChange(sync);
		sync();

		const row = el('div', { class: 'model-viewer__transport-row' }, [prevBtn, playBtn, nextBtn, time]);
		return el('div', { class: 'model-viewer__transport' }, [clipSelect, row, seek].filter(Boolean));
	}

	// 単体テスト用（three.js を読み込まずに再生位置の計算だけ確かめる）
	globalThis.CharacterVrmViewerInternals = { advancePlaybackTime, formatPlaybackTime, FRAME_STEP_SECONDS };

	/**
	 * 1件のVRMエントリを「サムネイル（左）+ 起動ボタン/3Dステージ（右）」の2カラムカードとして描画する。
	 * 狭い画面では SASS 側（.model-viewer）のメディアクエリで縦積みにフォールバックする。
	 * @param {string} relPath - `<category>_VRMPath` の1要素（例: "16/vrm_corefolder16"）
	 * @param {string} folderHint - カテゴリフォルダ名（例: "corefolder"。フィールド名 `corefolder_VRMPath` から導出）
	 * @param {Object} helpers - characters.js から渡される DOM/format helper 群
	 * @param {string} lang - 'jp' | 'en'
	 * @param {string} [fieldName] - `VRMs` 内のフィールド名（例: "corefolder_VRMPath"）。AI 生成物・進捗の判定に使う
	 * @returns {HTMLElement|null}
	 */
	function buildViewerCard(relPath, folderHint, helpers, lang, fieldName = '') {
		const { el, buildVrmAssetUrl, isAIGeneratedVrmAsset, isWIPVrmAsset, createAIGenerationBadge, createWIPBadge } = helpers;
		if (typeof el !== 'function' || typeof buildVrmAssetUrl !== 'function') return null;

		// 値が `.glb` で終わるときだけ glTF バイナリとして読む（VRM にできない合体モーション等）。サムネイルは同名の `.png`
		const isGlb = /\.glb$/i.test(relPath);
		const stem = isGlb ? relPath.replace(/\.glb$/i, '') : relPath;
		const vrmUrl = buildVrmAssetUrl(stem, isGlb ? '.glb' : '.vrm', folderHint);
		if (!vrmUrl) return null;
		const thumbUrl = buildVrmAssetUrl(stem, '.png', folderHint);
		// AI 生成物の判定は characters.js 側に任せる。helper が渡されなければバッジは出さない
		const aiGenerated = typeof isAIGeneratedVrmAsset === 'function'
			&& typeof createAIGenerationBadge === 'function'
			&& isAIGeneratedVrmAsset(fieldName, relPath) === true;
		// 進捗（WIP）の判定も同じく characters.js 側に任せる
		const wip = typeof isWIPVrmAsset === 'function'
			&& typeof createWIPBadge === 'function'
			&& isWIPVrmAsset(fieldName, relPath) === true;
		const notesEn = [aiGenerated ? 'AI-generated' : '', wip ? 'WIP' : ''].filter(Boolean).join(', ');
		const notesJp = [aiGenerated ? 'AI生成' : '', wip ? '進捗' : ''].filter(Boolean).join('・');

		const launchLabel = lang === 'en' ? 'Launch 3D Viewer' : '3Dビューアを起動';
		const loadingLabel = lang === 'en' ? 'Loading…' : '読み込み中…';
		const errorLabel = lang === 'en'
			? 'Failed to load the 3D viewer. Your browser may not support WebGL.'
			: '3Dビューアの読み込みに失敗しました。ブラウザがWebGLに対応していない可能性があります。';
		const hintLabel = lang === 'en' ? 'Drag to rotate / Scroll to zoom' : 'ドラッグで回転 / スクロールで拡大縮小';

		const stage = el('div', { class: 'model-viewer__stage', hidden: true }, []);
		const hint = el('div', { class: 'model-viewer__hint', hidden: true }, [hintLabel]);
		const errorBox = el('div', { class: 'model-viewer__error', hidden: true }, []);

		let started = false;
		const launchBtn = el('button', {
			type: 'button',
			class: 'model-viewer__launch-btn',
			onclick: async () => {
				if (started) return;
				started = true;
				launchBtn.disabled = true;
				launchBtn.textContent = loadingLabel;
				errorBox.hidden = true;
				stage.hidden = false;
				try {
					const playback = await initViewer({ stage, vrmUrl });
					// アニメーション入りのモデルだけ、ステージの直下に再生操作を足す
					if (playback) hint.before(buildTransport(playback, el, lang));
					hint.hidden = false;
					launchBtn.remove();
				} catch (err) {
					console.error('VRMビューアの初期化に失敗しました:', err);
					stage.hidden = true;
					errorBox.hidden = false;
					errorBox.textContent = errorLabel;
					launchBtn.disabled = false;
					launchBtn.textContent = launchLabel;
					started = false;
				}
			}
		}, [launchLabel]);

		const poster = thumbUrl
			? el('img', {
				class: 'model-viewer__poster',
				src: thumbUrl,
				alt: lang === 'en'
					? `3D avatar preview${notesEn ? ` (${notesEn})` : ''}`
					: `3Dアバターのプレビュー画像${notesJp ? `（${notesJp}）` : ''}`,
				loading: 'lazy',
				// サムネイル未登録（404）時は壊れた画像を出さず、ビューアのみのカードへフォールバック
				onerror: (ev) => ev.currentTarget.closest('.model-viewer__media')?.remove()
			}, [])
			: null;

		// ポスター画像（左カラム）と 起動ボタン/ステージ（右カラム）を分離し、
		// 3Dビューアがイメージ画像の右隣に並ぶレイアウトにする（SASS: .model-viewer__media / __body）
		const media = poster ? el('div', { class: 'model-viewer__media' }, [poster]) : null;
		// バッジはサムネイル（未登録なら消える）ではなく右カラムの先頭に置き、サムネイルの有無に関わらず残す
		const badge = aiGenerated ? createAIGenerationBadge('ai-generation-badge--inline') : null;
		const wipBadge = wip ? createWIPBadge('wip-badge--inline') : null;
		const body = el('div', { class: 'model-viewer__body' }, [badge, wipBadge, launchBtn, stage, hint, errorBox].filter(Boolean));
		const viewerClass = ['model-viewer', aiGenerated ? 'model-viewer--ai-generated' : '', wip ? 'model-viewer--wip' : ''].filter(Boolean).join(' ');
		return el('div', { class: viewerClass }, [media, body].filter(Boolean));
	}

	sectionRegistry.registerSectionRenderer('vrmViewerSection', {
		match: (context) => {
			const display = context?.display ?? context?.item?.display ?? {};
			return display?.sectionWrapper === 'vrmViewerSection';
		},

		/** @param {object} item @param {object} context */
		render: (item, context) => {
			const helpers = context?.helpers || {};
			const { wrapStandaloneSection, getCurrentPageLanguage, el, isPlainObject } = helpers;
			if (typeof el !== 'function') return null;

			// `VRMs` は `Images` と同様、`<category>_VRMPath` を複数持てるコンテナオブジェクト。
			// フォルダ名（"corefolder" 等）はフィールド名の接頭辞から導出する（corefolder_PNGPath と同じ規約）。
			const categories = isPlainObject?.(item?.value) ? item.value : null;
			if (!categories) return null;

			const lang = typeof getCurrentPageLanguage === 'function' ? getCurrentPageLanguage() : 'jp';
			const cards = [];
			for (const [key, value] of Object.entries(categories)) {
				const match = /^(.+)_VRMPath$/.exec(key);
				if (!match) continue;
				const folderHint = match[1];
				const list = Array.isArray(value) ? value : (typeof value === 'string' ? [value] : []);
				for (const relPath of list) {
					if (typeof relPath !== 'string') continue;
					const card = buildViewerCard(relPath, folderHint, helpers, lang, key);
					if (card) cards.push(card);
				}
			}
			if (!cards.length) return null;

			const listEl = el('div', { class: 'model-viewer-list' }, cards);
			return typeof wrapStandaloneSection === 'function' ? wrapStandaloneSection(item, [listEl]) : listEl;
		}
	});
})();
