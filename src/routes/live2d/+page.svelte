<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { emit, listen, type UnlistenFn } from '@tauri-apps/api/event';
	import { getCurrentWindow, PhysicalPosition, Window } from '@tauri-apps/api/window';
	import { check, type Update } from '@tauri-apps/plugin-updater';
	import { Chat, GalDialogue } from '@waifu/ui';
	import UpdateCard from '$lib/UpdateCard.svelte';
	import WaifuInstallCard, { shouldOfferInstall } from '$lib/WaifuInstallCard.svelte';
	import {
		isBackendConnected,
		onChunk,
		onConnected,
		onDisconnected,
		onDone,
		onEvent,
		onStopped,
		onStopRequested,
		onTranscript,
		sendLive2dSync,
		sendStop,
		sendUserEvent
	} from '$lib/backend/ws';
	import { decideApproval } from '$lib/backend/http';
	import { onConversationSelected, type ConversationSelection } from '$lib/backend/conversation';
	import type { ApprovalItem, ApprovalStatus } from '$lib/backend/types';
	import {
		getCurrentModelUrl,
		getLive2dTransform,
		getModelPath,
		openFloatChatWindow,
		openSettingsWindow,
		setModelPath
	} from '$lib/commands';
	import { vadStore } from '$lib/stores/vad.svelte';
	import {
		attachLipsyncToLast,
		destroyApp,
		getExpressionNames,
		getModelBounds,
		hitTestAt,
		initApp,
		loadModelFromUrl,
		needsBackendLipsync,
		onSpeakingChange,
		onSpeechSegment,
		playAudio,
		queueExpression,
		queueSubtitle,
		setFocus,
		setModelTransform,
		stopSpeaking
	} from '$lib/live2d/renderer';


	const STOP_ACK_TIMEOUT_MS = 5000;
	let speaking = $state(false);
	let chatGenerating = $state(false);
	let heartbeatGenerating = $state(false);
	const generating = $derived(chatGenerating || heartbeatGenerating);
	let floatChatVisible = $state(false);
	let turnDone = false;

	$effect(() => {
		emit('live2d-heartbeat', heartbeatGenerating).catch(console.warn);
	});

	function emitSpeechIdle() {
		turnDone = false;
		emit('speech-idle').catch(() => {});
	}

	let stopping = false;
	let stoppingTimer: ReturnType<typeof setTimeout> | null = null;
	let unlistenStop: UnlistenFn[] = [];

	function stopReply() {
		sendStop().catch(console.warn);
	}

	function finishStopping() {
		stopping = false;
		if (stoppingTimer !== null) clearTimeout(stoppingTimer);
		stoppingTimer = null;
	}

	const PET_WINDOW_MS = 1000;
	const PET_MIN_REVERSALS = 5;
	const PET_COOLDOWN_MS = 1500;
	const PET_MIN_DELTA_PX = 6;

	let petReversals: number[] = [];
	let petLastDir = 0;
	let petLastX = 0;
	let petCooldownUntil = 0;
	let isDragging = false;

	function onPetDetected(areas: string[]) {
		sendUserEvent('pet', { areas }).catch(() => {});
	}

	function handlePetMove(e: MouseEvent) {
		if (isDragging) return;
		const now = performance.now();
		const pixiX = e.clientX;
		const pixiY = e.clientY;

		const bounds = getModelBounds();
		const inBounds =
			!!bounds &&
			pixiX >= bounds.cx - bounds.hw &&
			pixiX <= bounds.cx + bounds.hw &&
			pixiY >= bounds.cy - bounds.hh &&
			pixiY <= bounds.cy + bounds.hh;

		if (!inBounds) return;

		const dx = pixiX - petLastX;
		petLastX = pixiX;
		if (Math.abs(dx) < PET_MIN_DELTA_PX) return;

		const dir = dx > 0 ? 1 : -1;
		if (petLastDir !== 0 && dir !== petLastDir) {
			petReversals.push(now);
		}
		petLastDir = dir;

		petReversals = petReversals.filter((t) => now - t < PET_WINDOW_MS);

		if (petReversals.length >= PET_MIN_REVERSALS && now > petCooldownUntil) {
			petCooldownUntil = now + PET_COOLDOWN_MS;
			petReversals = [];
			petLastDir = 0;
			onPetDetected(hitTestAt(pixiX, pixiY));
		}
	}

	let container: HTMLDivElement;
	let unlisten: (() => void) | null = null;
	let unlistenCursor: UnlistenFn | null = null;
	let unlistenEvent: UnlistenFn | null = null;
	let unlistenIdle: UnlistenFn | null = null;
	let unlistenTransform: UnlistenFn | null = null;

	let dialogueOpen = $state(false);
	let conversationName: string | null = null;
	let dialogue = $state<{ name?: string; text: string; typingSpeed?: number }>({ text: '' });
	let heartbeat = { text: '' };

	function showDialogue(value: typeof dialogue) {
		dialogue = value;
		dialogueOpen = true;
	}

	let approvals = $state<ApprovalItem[]>([]);
	let wsConnected = false;
	let lastInputAt = Date.now();
	let lastCursorX: number | null = null;
	let lastCursorY: number | null = null;
	let idleReportTimer: ReturnType<typeof setInterval> | null = null;
	let unlistenActivity: UnlistenFn[] = [];

	function markUserInput() {
		lastInputAt = Date.now();
	}

	function resolveApproval(id: string, status: ApprovalStatus) {
		const idx = approvals.findIndex((a) => a.id === id);
		if (idx === -1) return;
		approvals[idx] = { ...approvals[idx], status };
	}

	async function handleApprovalDecide(id: string, actionHash: string, approve: boolean) {
		const updated = await decideApproval(id, approve, actionHash);
		resolveApproval(updated.id, updated.status);
	}

	function dismissApproval(id: string) {
		approvals = approvals.filter((a) => a.id !== id);
	}

	function openSettings() {
		openSettingsWindow().catch(console.error);
	}

	function openChat() {
		openFloatChatWindow().catch(console.error);
	}

	function hideWindow() {
		getCurrentWindow().hide();
	}

	async function onDragMouseDown(e: MouseEvent) {
		if (e.button !== 0) return;
		isDragging = true;
		const win = getCurrentWindow();
		const pos = await win.outerPosition();
		const startWinX = pos.x;
		const startWinY = pos.y;
		const dpr = window.devicePixelRatio || 1;
		const startMouseX = e.screenX * dpr;
		const startMouseY = e.screenY * dpr;

		let rafId: number | null = null;
		let pendingX = startWinX;
		let pendingY = startWinY;

		function onMouseMove(ev: MouseEvent) {
			pendingX = Math.round(startWinX + ev.screenX * dpr - startMouseX);
			pendingY = Math.round(startWinY + ev.screenY * dpr - startMouseY);
			if (rafId !== null) return;
			rafId = requestAnimationFrame(() => {
				rafId = null;
				win.setPosition(new PhysicalPosition(pendingX, pendingY));
			});
		}

		function onMouseUp() {
			isDragging = false;
			if (rafId !== null) {
				cancelAnimationFrame(rafId);
				rafId = null;
			}
			window.removeEventListener('mousemove', onMouseMove);
			window.removeEventListener('mouseup', onMouseUp);
		}

		window.addEventListener('mousemove', onMouseMove);
		window.addEventListener('mouseup', onMouseUp);
	}

	let update = $state.raw<Update | null>(null);
	let offerInstall = $state(false);

	onMount(async () => {
		offerInstall = await shouldOfferInstall();
	});

	onMount(async () => {
		if (!import.meta.env.DEV) update = await check().catch(() => null);
	});

	onMount(async () => {
		await vadStore.init();

		function loadScript(src: string): Promise<void> {
			return new Promise((resolve, reject) => {
				const script = document.createElement('script');
				script.src = src;
				script.onload = () => resolve();
				script.onerror = () => reject(new Error(`Failed to load ${src}`));
				document.head.appendChild(script);
			});
		}

		await loadScript('/live2dcubismcore.min.js');

		await initApp(container);

		const savedTransform = await getLive2dTransform();
		setModelTransform(savedTransform.scale, savedTransform.offset_x, savedTransform.offset_y);

		unlistenTransform = await listen<{ scale: number; offset_x: number; offset_y: number }>(
			'set-live2d-transform',
			(event) => {
				setModelTransform(event.payload.scale, event.payload.offset_x, event.payload.offset_y);
			}
		);

		async function showModel(url: string | null) {
			await loadModelFromUrl(url);
			sendLive2dSync(getExpressionNames()).catch(console.warn);
		}

		unlisten = await listen<string | null>('load-model', (event) => showModel(event.payload));
		const savedUrl = await getCurrentModelUrl();
		if (savedUrl) {
			await showModel(savedUrl);
		} else {
			const savedPath = await getModelPath();
			if (savedPath) await setModelPath(savedPath);
		}

		unlistenCursor = await listen<{ x: number; y: number }>('cursor-pos', (event) => {
			setFocus(event.payload.x, event.payload.y);
			if (lastCursorX !== event.payload.x || lastCursorY !== event.payload.y) {
				lastCursorX = event.payload.x;
				lastCursorY = event.payload.y;
				markUserInput();
			}
		});

		wsConnected = await isBackendConnected();
		unlistenActivity = await Promise.all([
			onConnected(() => {
				wsConnected = true;
				sendLive2dSync(getExpressionNames()).catch(console.warn);
			}),
			onDisconnected(() => {
				wsConnected = false;
			}),
			onTranscript(() => {
				markUserInput();
			}),
			listen('user-activity', () => {
				markUserInput();
			})
		]);

		window.addEventListener('keydown', markUserInput);
		window.addEventListener('mousedown', markUserInput);
		window.addEventListener('mousemove', markUserInput);
		idleReportTimer = setInterval(() => {
			if (!wsConnected) return;
			const idleSeconds = Math.floor((Date.now() - lastInputAt) / 1000);
			sendUserEvent('idle', { idle_seconds: idleSeconds }).catch(console.warn);
		}, 60_000);

		onSpeakingChange((value) => {
			speaking = value;
			emit('live2d-speaking', value).catch(() => {});
			if (!value && turnDone) {
				emitSpeechIdle();
			}
		});

		onSpeechSegment((text, durationMs, segment) => {
			if (segment) {
				segment.heartbeat.text += text;
				showDialogue({ name: segment.name, text: segment.heartbeat.text, typingSpeed: 0 });
			} else {
				emit('speech-segment', { text, durationMs }).catch(console.warn);
			}
		});

		const floatChat = await Window.getByLabel('float-chat');
		floatChatVisible = !!floatChat && (await floatChat.isVisible()) && !(await floatChat.isMinimized());

		unlistenStop = await Promise.all([
			onConversationSelected((selection) => {
				conversationName = selection.name;
			}),
			listen<ConversationSelection>('conversation-profile', ({ payload }) => {
				conversationName = payload.name;
			}),
			listen('conversation-changing', () => {
				dialogueOpen = false;
				if (speaking || generating) stopReply();
			}),
			listen<boolean>('float-chat-visible', (e) => {
				floatChatVisible = e.payload;

				if (e.payload) {
					emit('live2d-speaking', speaking).catch(console.warn);
					emit('live2d-heartbeat', heartbeatGenerating).catch(console.warn);
				}
			}),
			onChunk(() => {
				chatGenerating = true;
				turnDone = false;
			}),
			onDone(() => {
				chatGenerating = false;
				turnDone = true;
				if (!speaking) {
					emitSpeechIdle();
				}
			}),
			onStopRequested(() => {
				stopping = true;
				chatGenerating = false;
				heartbeatGenerating = false;
				stopSpeaking();
				emitSpeechIdle();
				if (stoppingTimer !== null) clearTimeout(stoppingTimer);
				stoppingTimer = setTimeout(finishStopping, STOP_ACK_TIMEOUT_MS);
			}),
			onStopped(() => {
				stopSpeaking();
				chatGenerating = false;
				heartbeatGenerating = false;
				finishStopping();
			})
		]);

		unlistenEvent = await onEvent((msg) => {
			if (
				stopping &&
				['audio', 'lipsync', 'emotion', 'subtitle', 'dialogue', 'heartbeat_started'].includes(msg.event)
			) return;
			if (msg.event === 'heartbeat_started') {
				// Queued segments from the previous turn still reference their own text.
				heartbeat = { text: '' };
				heartbeatGenerating = true;
			} else if (msg.event === 'heartbeat_finished') {
				heartbeatGenerating = false;
			} else if (msg.event === 'emotion') {
				queueExpression(msg.data.emotion, msg.data.at);
			} else if (msg.event === 'audio' || msg.event === 'subtitle') {
				const { text, dialogue_name } = msg.data;
				const segment = dialogue_name === undefined ? undefined : {
					name: conversationName === null ? dialogue_name : conversationName,
					heartbeat
				};
				if (msg.event === 'audio') {
					playAudio(msg.data.audio, msg.data.format, text, msg.data.duration_ms, segment);
				} else {
					queueSubtitle(text, segment);
				}
			} else if (msg.event === 'lipsync' && needsBackendLipsync()) {
				attachLipsyncToLast(msg.data.visemes);
			} else if (msg.event === 'dialogue') {
				showDialogue({ name: conversationName === null ? msg.data.name : conversationName, text: msg.data.text });
			} else if (msg.event === 'approval_requested') {
				approvals.push({
					id: msg.data.id,
					tool: msg.data.tool,
					arguments: msg.data.arguments,
					action_hash: msg.data.action_hash,
					expires_at: msg.data.expires_at,
					status: 'pending'
				});
			} else if (msg.event === 'approval_resolved') {
				resolveApproval(msg.data.id, msg.data.status);
			}
		});

		unlistenIdle = (() => {
			let unlistenIdleEvt: (() => void) | null = null;
			let unlistenActiveEvt: (() => void) | null = null;
			let unlistenDialogueEvt: (() => void) | null = null;

			Promise.all([
				listen('user-idle', () => {
					import('@tauri-apps/api/event').then(({ emit }) => emit('user-idle-forward', {})).catch(() => {});
				}).then(fn => { unlistenIdleEvt = fn; }),
				listen('user-active', () => {
					markUserInput();
					import('@tauri-apps/api/event').then(({ emit }) => emit('user-active-forward', {})).catch(() => {});
				}).then(fn => { unlistenActiveEvt = fn; }),
				listen<{ name?: string; text: string }>('show-dialogue', (e) => {
					showDialogue(e.payload);
				}).then(fn => { unlistenDialogueEvt = fn; }),
			]);

			return () => {
				unlistenIdleEvt?.();
				unlistenActiveEvt?.();
				unlistenDialogueEvt?.();
			};
		})();

		// Pet detection: track horizontal oscillation over the model.
		window.addEventListener('mousemove', handlePetMove);
	});

	onDestroy(() => {
		unlisten?.();
		unlistenCursor?.();
		unlistenEvent?.();
		unlistenIdle?.();
		unlistenTransform?.();
		for (const fn of unlistenStop) fn();
		for (const fn of unlistenActivity) fn();
		if (idleReportTimer !== null) clearInterval(idleReportTimer);
		finishStopping();
		onSpeakingChange(null);
		onSpeechSegment(null);
		window.removeEventListener('keydown', markUserInput);
		window.removeEventListener('mousedown', markUserInput);
		window.removeEventListener('mousemove', markUserInput);
		window.removeEventListener('mousemove', handlePetMove);
		vadStore.stop();
		destroyApp();
	});
</script>

<div bind:this={container}></div>

<div style="--gal-right-offset: 48px">
	<GalDialogue bind:open={dialogueOpen} {...dialogue} />
</div>

{#if approvals.length > 0 || update || offerInstall}
	<section class="approval-overlay">
		{#each approvals as approval (approval.id)}
			<article class="approval-item">
				<Chat.ApprovalCard
					tool={approval.tool}
					args={approval.arguments}
					status={approval.status}
					expiresAt={approval.expires_at}
					onDecide={(approve) => handleApprovalDecide(approval.id, approval.action_hash, approve)}
				/>
				{#if approval.status !== 'pending'}
					<button
						type="button"
						class="dismiss-btn"
						onclick={() => dismissApproval(approval.id)}
					>
						關閉
					</button>
				{/if}
			</article>
		{/each}
		{#if update}
			<article class="approval-item">
				<UpdateCard {update} onDismiss={() => (update = null)} />
			</article>
		{/if}
		{#if offerInstall}
			<article class="approval-item">
				<WaifuInstallCard onDismiss={() => (offerInstall = false)} />
			</article>
		{/if}
	</section>
{/if}

<aside class="sidebar">
	<button class="icon-btn drag-btn" title="拖動視窗" onmousedown={onDragMouseDown} style="margin-top: auto;">
		<span class="icon-[material-symbols--drag-pan-rounded]"></span>
	</button>
	{#if (speaking || generating) && !floatChatVisible}
		<button class="icon-btn stop-btn" title="停止回覆" onclick={stopReply}>
			<span class="icon-[material-symbols--stop-rounded]"></span>
		</button>
	{/if}
	<button class="icon-btn" title="開啟聊天" onclick={openChat}>
		<span class="icon-[material-symbols--chat-outline-rounded]"></span>
	</button>
	<button
		class="icon-btn"
		class:vad-active={vadStore.active}
		title={vadStore.active ? '停止語音偵測' : '開始語音偵測'}
		onclick={() => vadStore.toggle()}
		disabled={vadStore.busy}
	>
		<span class={vadStore.active ? 'icon-[material-symbols--mic]' : 'icon-[material-symbols--mic-off-outline-rounded]'}
		></span>
	</button>
	<button class="icon-btn" title="設定" onclick={openSettings}>
		<span class="icon-[material-symbols--settings-outline-rounded]"></span>
	</button>
	<button class="icon-btn close-btn" title="關閉" onclick={hideWindow}>
		<span class="icon-[material-symbols--close-rounded]"></span>
	</button>
</aside>

<style>
	:global(html, body) {
		background: transparent !important;
		margin: 0;
		padding: 0;
		overflow: hidden;
	}

	div {
		position: fixed;
		inset: 0;
		z-index: 0;
	}

	div :global(canvas) {
		width: 100% !important;
		height: 100% !important;
	}

	.sidebar {
		position: fixed;
		right: 0;
		top: 0;
		height: 100%;
		width: 48px;
		z-index: 10;
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 8px 0;
		gap: 6px;
	}

	.icon-btn {
		width: 34px;
		height: 34px;
		border-radius: 8px;
		border: none;
		background: rgba(255, 255, 255, 0.05);
		color: rgba(255, 255, 255, 0.7);
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 18px;
		transition:
			background 0.15s,
			color 0.15s;
	}

	.icon-btn:hover {
		background: rgba(255, 255, 255, 0.12);
		color: #fff;
	}

	.icon-btn.vad-active {
		background: rgba(239, 68, 68, 0.25);
		color: rgb(239, 68, 68);
	}

	.icon-btn.vad-active:hover {
		background: rgba(239, 68, 68, 0.4);
	}

	.stop-btn {
		background: rgba(239, 68, 68, 0.25);
		color: rgb(239, 68, 68);
	}

	.stop-btn:hover {
		background: rgba(239, 68, 68, 0.4);
		color: #fff;
	}

	.close-btn:hover {
		background: rgba(220, 60, 60, 0.4);
		color: #fff;
	}

	.drag-btn {
		cursor: grab;
	}

	.drag-btn:active {
		cursor: grabbing;
	}

	.approval-overlay {
		position: fixed;
		left: 12px;
		right: 56px;
		bottom: 12px;
		z-index: 20;
		display: flex;
		flex-direction: column;
		gap: 8px;
		max-height: 75vh;
		overflow-y: auto;
	}

	.approval-item {
		position: relative;
	}

	.dismiss-btn {
		position: absolute;
		top: 8px;
		right: 8px;
		border: none;
		border-radius: 4px;
		padding: 2px 6px;
		font-size: 11px;
		background: rgba(0, 0, 0, 0.35);
		color: #fff;
		cursor: pointer;
	}
</style>
