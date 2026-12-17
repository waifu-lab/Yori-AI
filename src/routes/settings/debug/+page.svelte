<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { listen, emit, type UnlistenFn } from '@tauri-apps/api/event';
	import { Badge, Button, Input, Select, Setting } from '@waifu/ui';
	import { getMood, listConversations, type ConversationItem } from '$lib/backend/http';
	import type { MoodState } from '$lib/backend/types';

	let moodConversations = $state<ConversationItem[]>([]);
	let moodConversationId = $state('');
	let mood = $state<MoodState | null>(null);
	let moodLoading = $state(false);
	let moodError = $state<string | null>(null);

	const moodConversationOptions = $derived(
		moodConversations.map((c) => ({
			value: c.id,
			label: c.title ? `${c.title} (${c.id.slice(0, 8)})` : c.id
		}))
	);

	async function loadMood(id: string) {
		const target = id.trim();
		if (!target) return;
		moodLoading = true;
		moodError = null;
		try {
			mood = await getMood(target);
		} catch (e) {
			mood = null;
			moodError = String(e);
		} finally {
			moodLoading = false;
		}
	}

	async function loadMoodConversations() {
		try {
			moodConversations = await listConversations(50);
			if (!moodConversationId && moodConversations.length > 0) {
				moodConversationId = moodConversations[0].id;
				await loadMood(moodConversationId);
			}
		} catch (e) {
			moodError = String(e);
		}
	}

	let dialogueName = $state('Yori');
	let dialogueText = $state('嗨！這是一個測試對話框。點擊可以關閉或跳過打字動畫。');

	async function triggerDialogue() {
		await emit('show-dialogue', { name: dialogueName || undefined, text: dialogueText });
	}

	let db = $state(-100);
	// Map dB range [-60, 0] to [0, 100]
	const dbToPercent = (v: number) => Math.max(0, Math.min(100, ((v + 60) / 60) * 100));
	const volumePercent = $derived(dbToPercent(db));
	const volumeColor = $derived(volumePercent > 80 ? '#ef4444' : volumePercent > 50 ? '#f59e0b' : '#22c55e');

	interface LogEntry {
		time: string;
		msg: string;
	}
	const MAX_LOGS = 200;
	let logs = $state<LogEntry[]>([]);
	let logEl = $state<HTMLDivElement | null>(null);
	let autoScroll = $state(true);

	function pushLog(msg: string) {
		const now = new Date();
		const time = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}.${now.getMilliseconds().toString().padStart(3, '0')}`;
		logs = [{ time, msg }, ...logs].slice(0, MAX_LOGS);
	}

	$effect(() => {
		if (autoScroll && logEl) {
			logEl.scrollTop = 0;
		}
	});

	let unlistenVolume: UnlistenFn | null = null;
	let unlistenLog: UnlistenFn | null = null;

	onMount(async () => {
		void loadMoodConversations();
		unlistenVolume = await listen<number>('vad-debug-volume', (e) => {
			db = e.payload;
		});
		unlistenLog = await listen<string>('vad-debug-log', (e) => {
			pushLog(e.payload);
		});
	});

	onDestroy(() => {
		unlistenVolume?.();
		unlistenLog?.();
	});
</script>

<div class="flex flex-col gap-3">
	<Setting.Card
		title="心情狀態"
		icon="icon-[material-symbols--sentiment-satisfied-outline-rounded]"
		description="查詢指定對話的即時心情分數與區間（band）"
	>
		{#snippet control()}
			<Button
				variant="ghost"
				size="sm"
				disabled={moodLoading || !moodConversationId.trim()}
				onclick={() => void loadMood(moodConversationId)}
			>
				重新整理
			</Button>
		{/snippet}

		<div class="flex flex-col gap-2.5">
			<div class="flex items-center gap-2">
				{#if moodConversationOptions.length > 0}
					<div class="w-56 shrink-0">
						<Select
							size="sm"
							options={moodConversationOptions}
							bind:value={moodConversationId}
							onValueChange={(v) => void loadMood(v)}
						/>
					</div>
				{/if}
				<Input
					size="sm"
					class="min-w-0 flex-1"
					bind:value={moodConversationId}
					placeholder="輸入 conversation_id"
					onkeydown={(e) => {
						if (e.key === 'Enter') void loadMood(moodConversationId);
					}}
				/>
				<Button
					variant="primary"
					size="sm"
					class="shrink-0 whitespace-nowrap"
					disabled={moodLoading || !moodConversationId.trim()}
					onclick={() => void loadMood(moodConversationId)}
				>
					查詢
				</Button>
			</div>

			{#if moodError}
				<p class="text-danger text-xs">{moodError}</p>
			{:else if mood}
				<div class="flex flex-wrap items-center gap-3 text-xs">
					<span class="text-muted-foreground">
						分數：<strong class="text-foreground font-mono">{mood.score}</strong>
					</span>
					<span class="text-muted-foreground">
						區間：<Badge variant="primary">{mood.band}</Badge>
					</span>
					<Badge variant={mood.awaiting_response ? 'primary' : 'muted'}>
						{mood.awaiting_response ? '等待回應中' : '非等待回應'}
					</Badge>
				</div>
			{/if}
		</div>
	</Setting.Card>

	<Setting.Card
		title="對話框測試"
		icon="icon-[material-symbols--chat-bubble-outline-rounded]"
		description="發送測試對話到 Live2D 視窗"
	>
		<div class="flex flex-col gap-2">
			<div class="flex gap-2">
				<input
					class="bg-surface text-foreground border-border focus:border-primary flex-1 rounded-md border px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary/20"
					placeholder="角色名稱（可留空）"
					bind:value={dialogueName}
				/>
			</div>
			<textarea
				class="bg-surface text-foreground border-border focus:border-primary w-full resize-none rounded-md border px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary/20"
				rows="2"
				placeholder="對話內容"
				bind:value={dialogueText}
			></textarea>
			<button
				class="bg-primary hover:brightness-110 flex items-center gap-1.5 self-end rounded-md px-3 py-1.5 text-sm font-semibold text-white transition-all"
				onclick={triggerDialogue}
			>
				<span class="icon-[material-symbols--play-arrow-rounded]"></span>
				顯示對話
			</button>
		</div>
	</Setting.Card>

	<Setting.Card
		title="麥克風音量"
		icon="icon-[material-symbols--graphic-eq-rounded]"
		description="即時顯示麥克風輸入音量（需先開啟語音偵測）"
	>
		<div class="flex flex-col gap-2">
			<div class="flex items-center gap-3">
				<div class="bg-surface-raised h-4 flex-1 overflow-hidden rounded-full">
					<div
						class="h-full rounded-full transition-all duration-75"
						style="width: {volumePercent}%; background-color: {volumeColor};"
					></div>
				</div>
				<span class="text-muted-foreground w-16 text-right font-mono text-xs">
					{db > -99 ? `${db.toFixed(1)} dB` : '-∞ dB'}
				</span>
			</div>
			<div class="text-muted-foreground flex justify-between text-xs">
				<span>-60 dB</span>
				<span>-30 dB</span>
				<span>0 dB</span>
			</div>
		</div>
	</Setting.Card>

	<Setting.Card
		title="VAD Log"
		icon="icon-[material-symbols--terminal-rounded]"
		description="語音活動偵測事件記錄（最多 {MAX_LOGS} 筆，最新在上）"
	>
		<div class="flex items-center justify-between pb-1">
			<label class="text-muted-foreground flex items-center gap-1.5 text-xs">
				<input type="checkbox" bind:checked={autoScroll} class="h-3 w-3" />
				自動捲動
			</label>
			<button class="text-muted-foreground hover:text-foreground text-xs transition-colors" onclick={() => (logs = [])}>
				清除
			</button>
		</div>
		<div bind:this={logEl} class="bg-surface-raised h-64 overflow-y-auto rounded-md p-2 font-mono text-xs">
			{#if logs.length === 0}
				<p class="text-muted-foreground italic">等待事件...</p>
			{:else}
				{#each logs as entry (entry.time + entry.msg)}
					<div class="flex gap-2 leading-5">
						<span class="text-muted-foreground shrink-0">{entry.time}</span>
						<span
							class:text-green-400={entry.msg.startsWith('[SPEECH')}
							class:text-yellow-400={entry.msg.startsWith('[UTTERANCE')}
							class:text-zinc-400={entry.msg.startsWith('[SILENCE')}>{entry.msg}</span
						>
					</div>
				{/each}
			{/if}
		</div>
	</Setting.Card>
</div>
