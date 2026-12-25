<script lang="ts">
import { Badge, Button, Dialog, Field, Select, Setting } from '@waifu/ui'
import { onMount } from 'svelte'
import {
	archiveMemoryFact,
	type ConversationItem,
	clearConversationMemory,
	getMemoryFactHistory,
	getMemoryInfo,
	HttpError,
	listConversations,
	listMemoryConflicts,
	listMemoryFacts
} from '$lib/backend/http'
import type {
	MemoryConflict,
	MemoryFact,
	MemoryFactHistoryEntry,
	MemoryInfo
} from '$lib/backend/types'
import BackendCard from './BackendCard.svelte'

let info = $state<MemoryInfo | null>(null)
let unsupported = $state(false)
let conversations = $state<ConversationItem[]>([])
let selectedKey = $state('')

let facts = $state<MemoryFact[]>([])
let conflicts = $state<MemoryConflict[]>([])
let loading = $state(false)
let error = $state<string | null>(null)

let historyOpen = $state(false)
let historyFact = $state<MemoryFact | null>(null)
let historyItems = $state<MemoryFactHistoryEntry[]>([])
let historyLoading = $state(false)
let historyError = $state<string | null>(null)

const conversationOptions = $derived(
	conversations.map((c) => ({
		value: c.id,
		label: c.title ? `${c.title} (${c.id.slice(0, 8)})` : c.id
	}))
)

async function loadInitial() {
	loading = true
	error = null
	unsupported = false
	try {
		const [memInfo, convs] = await Promise.all([
			getMemoryInfo(),
			listConversations(50)
		])
		info = memInfo
		conversations = convs
		if (convs.length > 0 && !selectedKey) {
			selectedKey = convs[0].id
		}
		if (selectedKey) {
			await loadConversationMemory(selectedKey)
		}
	} catch (e) {
		if (e instanceof HttpError && e.status === 501) {
			unsupported = true
		} else {
			error = String(e)
		}
	} finally {
		loading = false
	}
}

async function loadConversationMemory(key: string) {
	if (!key) {
		facts = []
		conflicts = []
		return
	}
	loading = true
	error = null
	try {
		const [factsRes, conflictList] = await Promise.all([
			listMemoryFacts(key, 'ACTIVE', 50),
			listMemoryConflicts(key)
		])
		facts = factsRes.facts
		conflicts = conflictList
	} catch (e) {
		if (e instanceof HttpError && e.status === 501) {
			unsupported = true
			facts = []
			conflicts = []
		} else {
			error = String(e)
		}
	} finally {
		loading = false
	}
}

async function openHistory(fact: MemoryFact) {
	historyFact = fact
	historyItems = []
	historyError = null
	historyLoading = true
	historyOpen = true
	try {
		historyItems = await getMemoryFactHistory(selectedKey, fact.id)
	} catch (e) {
		historyError = String(e)
	} finally {
		historyLoading = false
	}
}

async function onArchiveFact(fact: MemoryFact) {
	error = null
	try {
		await archiveMemoryFact(selectedKey, fact.id)
		await loadConversationMemory(selectedKey)
	} catch (e) {
		error = String(e)
	}
}

async function onClearMemory() {
	if (!selectedKey) return
	if (!confirm('確認清除此對話的所有記憶？此操作無法復原。')) return
	error = null
	try {
		await clearConversationMemory(selectedKey)
		await loadConversationMemory(selectedKey)
	} catch (e) {
		error = String(e)
	}
}

onMount(loadInitial)
</script>

<div class="flex flex-col gap-3">
	<BackendCard />

	{#if info}
		{@const backend = info.backend}
		<Setting.Card
			title="記憶後端"
			description={`目前使用：${backend}`}
			icon="icon-[material-symbols--psychology-outline-rounded]"
		>
			{#snippet control()}
				<div class="flex items-center gap-2">
					<Badge variant="primary">{backend}</Badge>
					<Button variant="ghost" size="sm" onclick={loadInitial} disabled={loading}>
						重新整理
					</Button>
				</div>
			{/snippet}
		</Setting.Card>
	{/if}

	{#if unsupported}
		<Setting.Card
			title="目前記憶後端不支援"
			description="記憶管理僅在使用 HistoryTree 後端時可用"
			icon="icon-[material-symbols--psychology-outline-rounded]"
		/>
	{:else}
		{#if error}
			<p class="text-danger text-xs">{error}</p>
		{/if}

		<Setting.Card
			title="選擇對話"
			description="選擇對話以檢視其記憶事實與衝突"
			icon="icon-[material-symbols--fact-check-outline-rounded]"
		>
			<div class="flex items-end gap-2">
				<div class="min-w-0 flex-1">
					<Field label="對話">
						{#if conversationOptions.length > 0}
							<Select
								options={conversationOptions}
								bind:value={selectedKey}
								onValueChange={(v) => void loadConversationMemory(v)}
							/>
						{:else}
							<p class="text-muted-foreground text-xs">尚無對話紀錄</p>
						{/if}
					</Field>
				</div>
				<Button
					variant="ghost"
					size="sm"
					class="shrink-0 whitespace-nowrap"
					disabled={!selectedKey || loading}
					onclick={() => void loadConversationMemory(selectedKey)}
				>
					重新載入
				</Button>
				<Button
					variant="danger"
					size="sm"
					class="shrink-0 whitespace-nowrap"
					disabled={!selectedKey || loading}
					onclick={onClearMemory}
				>
					清除記憶
				</Button>
			</div>
		</Setting.Card>

		{#if selectedKey}
			<Setting.Card
				title="事實列表"
				description="目前有效（ACTIVE）的記憶事實"
				icon="icon-[material-symbols--fact-check-outline-rounded]"
			>
				{#snippet control()}
					<Badge variant="muted">{facts.length} 筆</Badge>
				{/snippet}

				{#if facts.length === 0 && !loading}
					<p class="text-muted-foreground text-xs">此對話尚無記憶事實</p>
				{:else}
					<div class="flex flex-col gap-2">
						{#each facts as fact (fact.id)}
							<div class="bg-canvas/70 border-border flex items-start justify-between gap-3 rounded-md border px-3 py-2.5">
								<div class="min-w-0 flex-1 space-y-1">
									<div class="flex flex-wrap items-center gap-1.5 text-xs">
										<span class="text-foreground font-semibold">{fact.subject}</span>
										<span class="text-muted-foreground">{fact.predicate}</span>
										<span class="text-foreground font-semibold">{fact.object}</span>
										<Badge variant="primary">{fact.status}</Badge>
										<Badge variant="muted">信心 {Math.round(fact.confidence * 100)}%</Badge>
									</div>
									{#if fact.description}
										<p class="text-muted-foreground text-xs">{fact.description}</p>
									{/if}
								</div>
								<div class="flex shrink-0 items-center gap-1.5">
									<Button variant="ghost" size="sm" onclick={() => openHistory(fact)}>
										歷史
									</Button>
									<Button variant="danger" size="sm" onclick={() => onArchiveFact(fact)}>
										封存
									</Button>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</Setting.Card>

			<Setting.Card
				title="衝突"
				description="此對話中偵測到的記憶衝突"
				icon="icon-[material-symbols--warning-outline-rounded]"
				variant={conflicts.length > 0 ? 'danger' : 'default'}
			>
				{#snippet control()}
					<Badge variant={conflicts.length > 0 ? 'danger' : 'muted'}>
						{conflicts.length} 筆
					</Badge>
				{/snippet}

				{#if conflicts.length === 0}
					<p class="text-muted-foreground text-xs">沒有記憶衝突</p>
				{:else}
					<div class="flex flex-col gap-2">
						{#each conflicts as conflict, i (conflict.id ?? i)}
							<div class="bg-canvas/70 border-border rounded-md border px-3 py-2 text-xs">
								{#if conflict.subject || conflict.predicate || conflict.description}
									<p class="text-foreground font-medium">
										{[conflict.subject, conflict.predicate].filter(Boolean).join(' / ')}
									</p>
									{#if conflict.description}
										<p class="text-muted-foreground mt-0.5">{conflict.description}</p>
									{/if}
									{#if conflict.facts?.length}
										<ul class="text-muted-foreground mt-1 list-disc pl-4">
											{#each conflict.facts as f (f.id)}
												<li>{f.subject} {f.predicate} {f.object}（{f.status}）</li>
											{/each}
										</ul>
									{/if}
								{:else}
									<pre class="text-muted-foreground overflow-x-auto font-mono text-xs"><code>{JSON.stringify(conflict, null, 2)}</code></pre>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			</Setting.Card>
		{/if}
	{/if}
</div>

<Dialog bind:open={historyOpen} title="事實歷史" size="lg">
	{#if historyFact}
		<p class="text-muted-foreground mb-3 text-xs">
			{historyFact.subject} {historyFact.predicate} {historyFact.object}
		</p>
	{/if}

	{#if historyLoading}
		<p class="text-muted-foreground text-xs">載入中…</p>
	{:else if historyError}
		<p class="text-danger text-xs">{historyError}</p>
	{:else if historyItems.length === 0}
		<p class="text-muted-foreground text-xs">尚無歷史紀錄</p>
	{:else}
		<div class="flex max-h-80 flex-col gap-2 overflow-y-auto">
			{#each historyItems as entry, i (entry.id ?? i)}
				<div class="bg-canvas/70 border-border rounded-md border px-3 py-2 text-xs">
					{#if entry.subject || entry.predicate || entry.object || entry.status || entry.action}
						<div class="flex flex-wrap items-center gap-1.5">
							{#if entry.action}
								<Badge variant="muted">{entry.action}</Badge>
							{/if}
							{#if entry.status}
								<Badge variant="primary">{entry.status}</Badge>
							{/if}
							{#if entry.subject || entry.predicate || entry.object}
								<span class="text-foreground font-medium">
									{[entry.subject, entry.predicate, entry.object].filter(Boolean).join(' ')}
								</span>
							{/if}
							{#if entry.confidence !== undefined}
								<span class="text-muted-foreground">信心 {Math.round(entry.confidence * 100)}%</span>
							{/if}
						</div>
						{#if entry.description}
							<p class="text-muted-foreground mt-1">{entry.description}</p>
						{/if}
						{#if entry.timestamp || entry.created_at}
							<p class="text-faint mt-1 font-mono text-[11px]">
								{entry.timestamp ?? entry.created_at}
							</p>
						{/if}
					{:else}
						<pre class="text-muted-foreground overflow-x-auto font-mono text-xs"><code>{JSON.stringify(entry, null, 2)}</code></pre>
					{/if}
				</div>
			{/each}
		</div>
	{/if}

	{#snippet footer()}
		<Button variant="ghost" onclick={() => (historyOpen = false)}>關閉</Button>
	{/snippet}
</Dialog>
