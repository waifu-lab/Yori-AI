<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { emit, listen, type UnlistenFn } from '@tauri-apps/api/event';
	import { FloatingChatLayout, Chat } from '@waifu/ui';
	import { chatStore } from '$lib/stores/chat.svelte';
	import { sendChat, sendStop } from '$lib/backend/ws';
	import { decideApproval, getActiveCharacter, getCharacterGreetings } from '$lib/backend/http';
	import type { CharacterDetail } from '$lib/backend/types';
	import { filesToAttachments } from '$lib/backend/attachments';

	let inputValue = $state('');
	let sending = $state(false);
	let activeCharacter = $state<CharacterDetail | null>(null);
	let greetingIndex = $state(0);
	let characterError = $state<string | null>(null);

	const greetings = $derived(getCharacterGreetings(activeCharacter));

	async function loadActiveCharacter() {
		characterError = null;
		try {
			activeCharacter = await getActiveCharacter();
			greetingIndex = 0;
		} catch (e) {
			characterError = String(e);
		}
	}

	let speaking = $state(false);
	let heartbeatGenerating = $state(false);
	let unlistenLive2d: UnlistenFn[] = [];


	function reportActivity() {
		emit('user-activity').catch(() => {});
	}

	function reportVisible(visible: boolean) {
		emit('float-chat-visible', visible).catch(() => {});
	}

	function onVisibilityChange() {
		reportVisible(document.visibilityState === 'visible');
	}

	onMount(async () => {
		await chatStore.init();
		void loadActiveCharacter();
		unlistenLive2d = await Promise.all([
			listen<boolean>('live2d-speaking', (e) => {
				speaking = e.payload;
			}),
			listen<boolean>('live2d-heartbeat', (e) => {
				heartbeatGenerating = e.payload;
			})
		]);
		document.addEventListener('visibilitychange', onVisibilityChange);
		window.addEventListener('keydown', reportActivity);
		window.addEventListener('mousedown', reportActivity);
		onVisibilityChange();
	});
	onDestroy(() => {
		chatStore.destroy();
		for (const fn of unlistenLive2d) fn();
		document.removeEventListener('visibilitychange', onVisibilityChange);
		window.removeEventListener('keydown', reportActivity);
		window.removeEventListener('mousedown', reportActivity);
		reportVisible(false);
	});

	async function handleApprovalDecide(id: string, actionHash: string, approve: boolean) {
		const updated = await decideApproval(id, approve, actionHash);
		chatStore.resolveApproval(updated.id, updated.status);
	}

	function stopReply() {
		sendStop().catch(console.warn);
	}

	async function handleSend(value: string, files?: File[]) {
		if ((!value.trim() && !files?.length) || sending) return;
		reportActivity();
		sending = true;
		try {
			const attachments = files?.length ? await filesToAttachments(files) : undefined;
			const isFirst = chatStore.messages.length === 0 && greetings.length > 0;
			const greeting = isFirst ? greetingIndex : undefined;
			const requestId = await sendChat(value.trim(), true, attachments, greeting);
			const localAtts = attachments?.map((a) => ({
				filename: a.filename,
				content_type: a.content_type,
				url: a.data ? `data:${a.content_type};base64,${a.data}` : a.url
			}));
			if (isFirst) {
				chatStore.addGreetingMessage(greetings[greetingIndex]);
			}
			chatStore.addUserMessage(requestId, value.trim(), localAtts);
		} finally {
			sending = false;
		}
	}
</script>

<FloatingChatLayout.Root>
	{#snippet header()}
		<div class="flex items-center gap-2 px-4 py-3">
			<div class="bg-primary-bloom flex h-6 w-6 items-center justify-center rounded-md">
				<svg class="text-primary h-3.5 w-3.5" viewBox="0 0 16 16" fill="currentColor">
					<circle cx="8" cy="8" r="5" />
				</svg>
			</div>
			<span class="text-foreground text-sm font-semibold">Yori AI</span>
		</div>
	{/snippet}

	{#snippet messages()}
		<div class="space-y-4 px-4 py-4">
			{#if characterError}
				<p class="text-danger text-xs">{characterError}</p>
			{/if}
			{#if chatStore.messages.length === 0 && greetings.length > 0}
				<Chat.GreetingSwipe {greetings} bind:index={greetingIndex} />
			{:else if chatStore.messages.length === 0}
				<div class="text-faint flex h-32 items-center justify-center text-sm">開始對話吧</div>
			{/if}
			{#each chatStore.messages as msg (msg.id)}
				{#if msg.role === 'user'}
					<div class="flex justify-end">
						<Chat.UserBubble content={msg.content} attachments={msg.attachments} />
					</div>
				{:else if msg.role === 'tool' && msg.approval}
					{@const approval = msg.approval}
					<Chat.ApprovalCard
						tool={msg.name}
						args={msg.args}
						status={approval.status}
						expiresAt={approval.expires_at}
						agent={msg.agent}
						running={msg.pending}
						result={msg.result}
						error={msg.error}
						class="max-w-[85%]"
						onDecide={(approve) => handleApprovalDecide(approval.id, approval.action_hash, approve)}
					/>
				{:else if msg.role === 'tool'}
					<Chat.ToolCall
						name={msg.name}
						agent={msg.agent}
						status={msg.status}
						args={msg.args}
						result={msg.result}
						error={msg.error}
					/>
				{:else if msg.role === 'delegate'}
					<Chat.DelegateStatus
						agent={msg.agent}
						status={msg.status}
						title={msg.status === 'running' ? msg.task : msg.outcome}
					/>
				{:else}
					<Chat.AiResult content={msg.content} isStreaming={msg.pending} />
				{/if}
			{/each}
		</div>
	{/snippet}

	{#snippet input()}
		<Chat.SmartInput
			bind:value={inputValue}
			disabled={sending}
			placeholder="輸入訊息..."
			onSend={handleSend}
			busy={chatStore.busy || speaking || heartbeatGenerating}
			onStop={stopReply}
		/>
	{/snippet}
</FloatingChatLayout.Root>
