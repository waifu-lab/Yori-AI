<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { emit, listen, type UnlistenFn } from '@tauri-apps/api/event';
	import { FloatingChatLayout, Character, Chat } from '@waifu/ui';
	import { chatStore } from '$lib/stores/chat.svelte';
	import { sendChat, sendStop } from '$lib/backend/ws';
	import { decideApproval } from '$lib/backend/http';
	import { filesToAttachments } from '$lib/backend/attachments';

	let sending = $state(false);
	let layout = $state<ReturnType<typeof FloatingChatLayout.Root>>();
	const conversation = $derived(chatStore.conversation);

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
		const current = conversation;
		sending = true;
		try {
			const attachments = files?.length ? await filesToAttachments(files) : undefined;
			if (current !== conversation) return;
			const greeting = chatStore.greetings.length > 0 ? chatStore.greetingIndex : undefined;
			const requestId = await sendChat(value.trim(), true, attachments, greeting);
			if (current !== conversation) return;
			const localAtts = attachments?.map((a) => ({
				filename: a.filename,
				content_type: a.content_type,
				url: a.data ? `data:${a.content_type};base64,${a.data}` : a.url
			}));
			if (greeting !== undefined) {
				chatStore.addGreetingMessage(chatStore.greetings[greeting]);
			}
			chatStore.addUserMessage(requestId, value.trim(), localAtts);
			layout?.scrollToBottom(false);
		} finally {
			sending = false;
		}
	}
</script>

<FloatingChatLayout.Root bind:this={layout}>
	{#snippet header()}
		<div class="flex items-center gap-2 px-4 py-3">
			{#if conversation}
				<Character.Identity name={conversation.name} avatarUrl={conversation.avatarUrl} />
			{/if}
		</div>
	{/snippet}

	{#snippet messages()}
		<div class="space-y-4 px-4 py-4">
			{#if chatStore.error}
				<p class="text-danger text-xs">{chatStore.error}</p>
			{:else if chatStore.loading}
				<div class="text-faint flex h-32 items-center justify-center text-sm">載入對話中…</div>
			{:else if chatStore.greetings.length > 0}
				<Chat.GreetingSwipe greetings={chatStore.greetings} bind:index={chatStore.greetingIndex} />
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
		{#key conversation?.id}
			<Chat.SmartInput
				disabled={sending || chatStore.loading}
				placeholder="輸入訊息..."
				onSend={handleSend}
				busy={chatStore.busy || speaking || heartbeatGenerating}
				onStop={stopReply}
			/>
		{/key}
	{/snippet}
</FloatingChatLayout.Root>
