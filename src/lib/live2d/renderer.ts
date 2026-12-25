import type { Application } from 'pixi.js';
import type { ExpressionManager, Live2DModel as Live2DModelType } from 'untitled-pixi-live2d-engine/cubism';
import type { Viseme } from '$lib/backend/types';
import { setLipsyncMode } from '$lib/commands';

let Application_: typeof import('pixi.js').Application;
let Live2DModel_: typeof Live2DModelType;

let app: Application | null = null;
let currentModel: Live2DModelType | null = null;
let modelLoad = 0;
let modelNaturalWidth = 0;
let modelNaturalHeight = 0;
let initialized = false;
let dprCleanup: (() => void) | null = null;

let userScale = 1.0;
let userOffsetX = 0.0;
let userOffsetY = 0.0;

/** Whether the loaded model has a formal LipSync parameter group. */
let hasNativeLipSync = false;

/** Active audio element for TTS playback. */
let activeAudio: HTMLAudioElement | null = null;

/** Scheduled lipsync animation frame ID. */
let lipsyncRafId: number | null = null;

interface QueuedExpression {
	name: string;
	at: number;
}

interface DialogueSegment {
	name: string;
	heartbeat: { text: string };
}

interface AudioQueueEntry {
	dataUrl?: string;
	text: string;
	dialogue?: DialogueSegment;
	durationMs?: number;
	visemes?: Viseme[];
	expressions: QueuedExpression[];
}
const audioQueue: AudioQueueEntry[] = [];
let audioPlaying = false;
/** Expressions received before their audio arrives; attached to the next clip. */
let pendingExpressions: QueuedExpression[] = [];
let expressionTimers: ReturnType<typeof setTimeout>[] = [];
const EXPRESSION_RESET_MS = 10_000;
let expressionResetTimer: ReturnType<typeof setTimeout> | undefined;
let pendingReset: ExpressionManager | undefined;

async function ensureLoaded() {
	if (initialized) return;
	const pixi = await import('pixi.js');
	Application_ = pixi.Application;

	// WebView2 (Chromium in Tauri) fails with createImageBitmap for cross-origin textures.
	// Force the legacy <img> loader instead.
	if (pixi.loadTextures.config) {
		pixi.loadTextures.config.preferCreateImageBitmap = false;
		pixi.loadTextures.config.preferWorkers = false;
	}

	const engine = await import('untitled-pixi-live2d-engine/cubism');
	Live2DModel_ = engine.Live2DModel;
	initialized = true;
}

export async function initApp(container: HTMLElement): Promise<Application> {
	await ensureLoaded();
	if (app) return app;

	app = new Application_();
	const { w: initW, h: initH } = logicalSize();
	await app.init({
		width: initW,
		height: initH,
		preference: 'webgl',
		backgroundAlpha: 0,
		autoDensity: true,
		antialias: true,
		resolution: window.devicePixelRatio || 1
	});

	window.addEventListener('resize', handleResize);

	watchDevicePixelRatio();

	container.appendChild(app.canvas);
	return app;
}

function handleResize() {
	if (!app) return;
	const { w, h } = logicalSize();
	app.renderer.resize(w, h);
	repositionModel();
}

function watchDevicePixelRatio() {
	const dpr = window.devicePixelRatio;
	const mql = window.matchMedia(`(resolution: ${dpr}dppx)`);

	function onChange() {
		const newDpr = window.devicePixelRatio || 1;

		if (app) {
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			(app.renderer as unknown as { resolution: number }).resolution = newDpr;
			const { w, h } = logicalSize();
			app.renderer.resize(w, h);
		}
		repositionModel();
		dprCleanup?.();
		dprCleanup = null;
		watchDevicePixelRatio();
	}
	mql.addEventListener('change', onChange);
	dprCleanup = () => mql.removeEventListener('change', onChange);
}

function logicalSize() {
	return { w: window.innerWidth, h: window.innerHeight };
}

function repositionModel() {
	if (!app || !currentModel || modelNaturalWidth === 0 || modelNaturalHeight === 0) return;
	const { w, h } = logicalSize();
	const baseScale = Math.min((w / modelNaturalWidth) * 0.9, (h / modelNaturalHeight) * 0.9);
	currentModel.scale.set(baseScale * userScale);
	currentModel.position.set(w / 2 + userOffsetX, h / 2 + userOffsetY);
}

export function setModelTransform(scale: number, offsetX: number, offsetY: number): void {
	userScale = scale;
	userOffsetX = offsetX;
	userOffsetY = offsetY;
	repositionModel();
}

/**
 * Load a Live2D model from a URL served by the local file server.
 * Sub-resources (moc3, textures, etc.) are resolved relatively by the engine.
 */
export async function loadModelFromUrl(url: string | null): Promise<void> {
	if (!app) throw new Error('PixiJS app not initialised');

	const load = ++modelLoad;
	if (currentModel) {
		stopSpeaking();
		cancelExpressionReset();
		app.stage.removeChild(currentModel as Parameters<typeof app.stage.removeChild>[0]);
		currentModel.destroy({ texture: true, baseTexture: true });
		currentModel = null;
	}
	if (url === null) {
		hasNativeLipSync = false;
		await setLipsyncMode(true);
		return;
	}

	const model = await Live2DModel_.from(url, {
		autoHitTest: false,
		autoFocus: false
	} as Parameters<typeof Live2DModel_.from>[1]);

	if (load !== modelLoad) {
		model.destroy({ texture: true, baseTexture: true });
		return;
	}

	model.anchor.set(0.5);
	modelNaturalWidth = model.width;
	modelNaturalHeight = model.height;
	const baseScale = Math.min((app.screen.width / modelNaturalWidth) * 0.9, (app.screen.height / modelNaturalHeight) * 0.9);
	model.scale.set(baseScale * userScale);
	model.position.set(app.screen.width / 2 + userOffsetX, app.screen.height / 2 + userOffsetY);

	app.stage.addChild(model as any);
	currentModel = model;

	// Detect whether the model has formal LipSync parameter ids.
	// CubismMotionManager.lipSyncIds is populated from the model3.json Groups[].Ids
	// when the group Name is 'LipSync'.
	const lipSyncIds: string[] =
		(model as Live2DModelType & { internalModel: { motionManager: { lipSyncIds: string[] } } }).internalModel
			?.motionManager?.lipSyncIds ?? [];
	hasNativeLipSync = lipSyncIds.length > 0;

	// Notify Rust backend: if no native LipSync, backend should compute viseme data.
	setLipsyncMode(!hasNativeLipSync).catch((e) => console.warn('[live2d] setLipsyncMode failed:', e));
}

/** Returns true when the loaded model has no native LipSync and requires backend visemes. */
export function needsBackendLipsync(): boolean {
	return !hasNativeLipSync;
}

/** Returns the list of expression names defined by the currently loaded model. */
export function getExpressionNames(): string[] {
	if (!currentModel) return [];
	const mgr = (
		currentModel as Live2DModelType & {
			internalModel?: { motionManager?: { expressionManager?: { definitions: { Name?: string; name?: string }[] } } };
		}
	).internalModel?.motionManager?.expressionManager;
	if (!mgr) return [];
	// definitions is ExpressionSpec[], each has a Name field (Cubism4) or name field (Cubism2)
	return (mgr.definitions as { Name?: string; name?: string }[]).map((d) => d.Name ?? d.name ?? '').filter(Boolean);
}

export function setExpression(name: string): void {
	if (!currentModel) return;
	clearTimeout(expressionResetTimer);
	pendingReset = currentModel.internalModel.motionManager.expressionManager;
	currentModel.expression(name).then(scheduleExpressionReset);
}

function cancelExpressionReset(): void {
	clearTimeout(expressionResetTimer);
	pendingReset = undefined;
}

function scheduleExpressionReset(): void {
	clearTimeout(expressionResetTimer);
	const manager = pendingReset;
	if (audioPlaying || !manager) return;
	expressionResetTimer = setTimeout(() => {
		// resetExpression alone retains the old selection and blocks reapplying it.
		manager.currentExpression = manager.defaultExpression;
		manager.resetExpression();
		pendingReset = undefined;
	}, EXPRESSION_RESET_MS);
}

/**
 * Returns the model's current bounding region in Pixi (logical) pixel coordinates.
 * cx/cy is the model centre; hw/hh are the half-dimensions of the model bounding box.
 * Returns null if no model is loaded.
 */
export function getModelBounds(): { cx: number; cy: number; hw: number; hh: number } | null {
	if (!app || !currentModel || modelNaturalWidth === 0 || modelNaturalHeight === 0) return null;
	const { w, h } = logicalSize();
	const baseScale = Math.min((w / modelNaturalWidth) * 0.9, (h / modelNaturalHeight) * 0.9);
	const scale = baseScale * userScale;
	return {
		cx: w / 2 + userOffsetX,
		cy: h / 2 + userOffsetY,
		hw: (modelNaturalWidth / 2) * scale,
		hh: (modelNaturalHeight / 2) * scale
	};
}

/**
 * Hit-test a point in Pixi/CSS pixel coordinates against the model's named hit areas.
 * Returns an array of hit-area names (e.g. ["Head", "Body"]).
 */
export function hitTestAt(pixiX: number, pixiY: number): string[] {
	if (!currentModel) return [];
	try {
		return (currentModel as unknown as { hitTest(x: number, y: number): string[] }).hitTest(pixiX, pixiY) ?? [];
	} catch {
		return [];
	}
}

/** Feed an external cursor position (normalised -1..1) to the model's eye-tracking. */
export function setFocus(x: number, y: number): void {
	if (!currentModel) return;
	(currentModel as Live2DModelType & { focus(x: number, y: number): void }).focus(x, y);
}

/**
 * Enqueue a base64-encoded audio clip for sequential playback.
 * Attach viseme data via `attachLipsyncToLast` before the entry starts playing.
 */
export function playAudio(
	audioB64: string,
	format: string,
	text: string,
	durationMs?: number,
	dialogue?: DialogueSegment
): void {
	audioQueue.push({
		dataUrl: `data:audio/${format};base64,${audioB64}`,
		text,
		dialogue,
		durationMs,
		expressions: pendingExpressions
	});
	pendingExpressions = [];
	if (!audioPlaying) playNextAudio();
}

/** Enqueue a subtitle-only entry (TTS failed) into the same playback queue to preserve order. */
export function queueSubtitle(text: string, dialogue?: DialogueSegment): void {
	audioQueue.push({
		text,
		dialogue,
		expressions: pendingExpressions
	});
	pendingExpressions = [];
	if (!audioPlaying) playNextAudio();
}

/**
 * Apply an expression in sync with TTS playback.
 * The backend sends each sentence's emotions right before its audio, with `at` in [0, 1]
 * indicating where in the clip to switch.
 */
export function queueExpression(name: string, at: number): void {
	if (audioPlaying || at > 0) {
		pendingExpressions.push({ name, at });
	} else {
		setExpression(name);
	}
}

/**
 * Attach viseme data to the most recently enqueued audio entry.
 * If the queue is empty the current audio is already playing — schedule immediately.
 */
export function attachLipsyncToLast(visemes: Viseme[]): void {
	if (audioQueue.length > 0) {
		audioQueue[audioQueue.length - 1].visemes = visemes;
	} else {
		scheduleLipsync(visemes);
	}
}

/** Bumped by `stopSpeaking` so callbacks of a cut-off clip can't advance the next one. */
let playbackGen = 0;
let speakingListener: ((speaking: boolean) => void) | null = null;
type SegmentListener = (text: string, durationMs: number, dialogue?: DialogueSegment) => void;
let segmentListener: SegmentListener | null = null;

function setAudioPlaying(playing: boolean): void {
	if (audioPlaying === playing) return;
	audioPlaying = playing;
	scheduleExpressionReset();
	speakingListener?.(playing);
}

/** Notified when TTS playback starts / ends (including via `stopSpeaking`). */
export function onSpeakingChange(cb: ((speaking: boolean) => void) | null): void {
	speakingListener = cb;
}

/** Notified when each speech segment (audio or subtitle) starts playing. */
export function onSpeechSegment(cb: SegmentListener | null): void {
	segmentListener = cb;
}

/** Cut the current clip and drop everything queued. */
export function stopSpeaking(): void {
	playbackGen++;
	audioQueue.length = 0;
	pendingExpressions = [];
	cancelLipsync();
	stopAudio();
	const model = currentModel as any;
	model?.stopSpeaking?.();
	// Manual lipsync leaves the mouth at the last viseme value; close it.
	const lipSyncIds: string[] = model?.internalModel?.motionManager?.lipSyncIds ?? [];
	try {
		model?.internalModel?.coreModel?.setParameterValueById(lipSyncIds[0] ?? 'ParamMouthOpenY', 0);
	} catch {
		// Parameter not found — silently skip.
	}
	setAudioPlaying(false);
}

function clearExpressionTimers(): void {
	for (const id of expressionTimers) clearTimeout(id);
	expressionTimers = [];
}

function scheduleExpressions(expressions: QueuedExpression[], totalDurationMs: number): void {
	for (const expr of expressions) {
		if (expr.at > 0) {
			expressionTimers.push(setTimeout(() => setExpression(expr.name), expr.at * totalDurationMs));
		}
	}
}

function playNextAudio(): void {
	clearExpressionTimers();
	const entry = audioQueue.shift();
	if (!entry) {
		setAudioPlaying(false);
		// Expressions with no audio after them (e.g. TTS failed) still take effect.
		if (pendingExpressions.length > 0) {
			setExpression(pendingExpressions[pendingExpressions.length - 1].name);
			pendingExpressions = [];
		}
		return;
	}
	setAudioPlaying(true);
	const { dataUrl, text, dialogue, durationMs, visemes, expressions } = entry;
	if (!dataUrl) {
		for (const expr of expressions) setExpression(expr.name);
		segmentListener?.(text, 0, dialogue);
		playNextAudio();
		return;
	}

	const gen = playbackGen;
	let advanced = false;
	let segmentEmitted = false;
	function emitSegment(ms: number) {
		if (segmentEmitted || advanced || gen !== playbackGen) return;
		segmentEmitted = true;
		segmentListener?.(text, ms, dialogue);
	}
	function advance() {
		if (advanced || gen !== playbackGen) return;
		advanced = true;
		playNextAudio();
	}

	if (hasNativeLipSync && currentModel) {
		const model = currentModel;
		const probe = new Audio(dataUrl);
		probe.addEventListener(
			'loadedmetadata',
			async () => {
				if (gen !== playbackGen) return;
				const ms = probe.duration * 1000;
				for (const expr of expressions) {
					if (expr.at === 0) setExpression(expr.name);
				}
				scheduleExpressions(expressions, ms);
				await model.speak(dataUrl, { resetExpression: false });
				if (gen !== playbackGen) {
					model.stopSpeaking();
					return;
				}
				emitSegment(ms);
				setTimeout(advance, ms + 200);
			},
			{ once: true }
		);
		probe.addEventListener(
			'error',
			() => {
				emitSegment(0);
				advance();
			},
			{ once: true }
		);
		if (durationMs) setTimeout(advance, durationMs + 100);
	} else {
		stopAudio();
		const audio = new Audio(dataUrl);
		activeAudio = audio;
		audio.addEventListener(
			'loadedmetadata',
			() => {
				if (gen !== playbackGen) return;
				const ms = audio.duration * 1000;
				for (const expr of expressions) {
					if (expr.at === 0) setExpression(expr.name);
				}
				scheduleExpressions(expressions, ms);
				if (visemes) scheduleLipsync(visemes);
				audio.play()
					.then(() => emitSegment(ms))
					.catch((e) => console.warn('[live2d] audio play failed:', e));
			},
			{ once: true }
		);
		audio.addEventListener('ended', advance, { once: true });
		audio.addEventListener(
			'error',
			() => {
				emitSegment(0);
				advance();
			},
			{ once: true }
		);
		if (durationMs) setTimeout(advance, durationMs + 100);
	}
}

function stopAudio(): void {
	clearExpressionTimers();
	if (activeAudio) {
		activeAudio.pause();
		activeAudio = null;
	}
}

/**
 * Schedule manual lipsync viseme animation.
 * `visemes` is an array of `{ time_ms, value }` where `value` is 0–1 mouth open.
 * Requires the model to expose a "ParamMouthOpenY" (or similar) core parameter.
 */
export function scheduleLipsync(visemes: Viseme[]): void {
	if (!currentModel || visemes.length === 0) return;
	cancelLipsync();

	const coreModel = (currentModel as any).internalModel?.coreModel;
	if (!coreModel) return;

	// Use the LipSync parameter id from motionManager if available,
	// otherwise fall back to the standard Cubism 4 / Cubism 2 name.
	const lipSyncIds: string[] = (currentModel as any).internalModel?.motionManager?.lipSyncIds ?? [];
	const paramId: string = lipSyncIds[0] ?? 'ParamMouthOpenY';

	const startTime = performance.now();
	let index = 0;

	function frame() {
		if (!currentModel) return;
		const elapsed = performance.now() - startTime;

		// Advance index to the current viseme.
		while (index + 1 < visemes.length && visemes[index + 1].time_ms <= elapsed) {
			index++;
		}

		const value = visemes[index].value;
		try {
			coreModel.setParameterValueById(paramId, value);
		} catch {
			// Parameter not found — silently skip.
		}

		if (index < visemes.length - 1) {
			lipsyncRafId = requestAnimationFrame(frame);
		} else {
			lipsyncRafId = null;
		}
	}

	lipsyncRafId = requestAnimationFrame(frame);
}

function cancelLipsync(): void {
	if (lipsyncRafId !== null) {
		cancelAnimationFrame(lipsyncRafId);
		lipsyncRafId = null;
	}
}

export function destroyApp(): void {
	modelLoad++;
	window.removeEventListener('resize', handleResize);
	dprCleanup?.();
	dprCleanup = null;
	cancelLipsync();
	stopAudio();
	cancelExpressionReset();
	currentModel = null;
	if (app) {
		app.destroy(true, { children: true });
		app = null;
	}
}
