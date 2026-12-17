<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { invoke } from '@tauri-apps/api/core';
	import { emit } from '@tauri-apps/api/event';
	import { AppShell, Chat, ConversationList, ToolPanel } from '@waifu/ui';
	import { chatHttpStore } from '$lib/stores/chatHttp.svelte';
	import { decideApproval } from '$lib/backend/http';
	import { filesToAttachments } from '$lib/backend/attachments';

	let inputValue = $state('');
	let toolPanelOpen = $state(false);

	function reportActivity() {
		emit('user-activity').catch(() => {});
	}

	onMount(() => {
		chatHttpStore.loadConversations();
		window.addEventListener('keydown', reportActivity);
		window.addEventListener('mousedown', reportActivity);
	});

	onDestroy(() => {
		window.removeEventListener('keydown', reportActivity);
		window.removeEventListener('mousedown', reportActivity);
	});

	async function handleSend(value: string, files?: File[]) {
		if ((!value.trim() && !files?.length) || chatHttpStore.sending) return;
		reportActivity();
		const attachments = files?.length ? await filesToAttachments(files) : undefined;
		await chatHttpStore.send(value.trim(), attachments);
	}

	async function handleApprovalDecide(id: string, actionHash: string, approve: boolean) {
		const updated = await decideApproval(id, approve, actionHash);
		chatHttpStore.resolveApproval(updated.id, updated.status);
	}

	function handleNewConversation() {
		chatHttpStore.newConversation();
	}

	const conversations = $derived(
		chatHttpStore.conversations.map((c) => ({
			id: c.id,
			title: (c.title as string) || '對話',
			preview: '',
			timestamp: c.updated_at ? new Date(c.updated_at as string).toLocaleDateString('zh-TW') : ''
		}))
	);
</script>

<AppShell.Root>
	<AppShell.Sidebar class="w-[240px]">
		<ConversationList
			{conversations}
			activeId={chatHttpStore.activeConversationId ?? ''}
			onSelect={(id) => chatHttpStore.selectConversation(id)}
			onNew={handleNewConversation}
			onSettings={() => invoke('open_settings_window')}
		/>
	</AppShell.Sidebar>

	<AppShell.Content>
		<Chat.Layout hasMessages={chatHttpStore.messages.length > 0}>
			{#snippet header()}
				<div class="flex w-full items-center justify-end">
					<button
						type="button"
						onclick={() => (toolPanelOpen = true)}
						class="text-muted-foreground hover:bg-elevated hover:text-foreground flex h-8 items-center
							 rounded-md text-xs font-medium transition-colors"
						title="工具記錄"
					>
						<svg class="h-4 w-4" viewBox="0 0 16 16" fill="none">
							<rect x="2" y="3" width="12" height="2" rx="1" fill="currentColor" />
							<rect x="2" y="7" width="8" height="2" rx="1" fill="currentColor" />
							<rect x="2" y="11" width="10" height="2" rx="1" fill="currentColor" />
						</svg>
					</button>
				</div>
			{/snippet}

			{#snippet empty()}
				<div class="text-faint flex h-full items-center justify-center text-sm">開始一段對話吧</div>
			{/snippet}

			{#snippet messages()}
				{#each chatHttpStore.messages as msg (msg.id)}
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
			{/snippet}

			{#snippet input()}
				<Chat.SmartInput
					bind:value={inputValue}
					disabled={chatHttpStore.sending}
					placeholder="輸入訊息..."
					models={[
						{ value: 'gpt-4o', label: 'GPT-4o' },
						{ value: 'claude-3-5', label: 'Claude 3.5 Sonnet' },
						{ value: 'gemini-1-5', label: 'Gemini 1.5 Pro' }
					]}
					selectedModel="gpt-4o"
					onSend={handleSend}
				/>
			{/snippet}
		</Chat.Layout>
	</AppShell.Content>
</AppShell.Root>

<ToolPanel open={toolPanelOpen} title="工具記錄" onClose={() => (toolPanelOpen = false)}>
	<div class="space-y-3">
		<p class="text-muted-foreground text-xs">此次對話使用的工具與產生的檔案會顯示在這裡。</p>
	</div>
</ToolPanel>
