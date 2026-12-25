<script lang="ts">
import type { UnlistenFn } from '@tauri-apps/api/event'
import { Badge, Button, Chat, Input, Setting, Switch } from '@waifu/ui'
import { onDestroy, onMount } from 'svelte'
import {
	decideApproval,
	getAdminState,
	listPendingApprovals,
	listToolCallAudits,
	pauseAdmin,
	resumeAdmin
} from '$lib/backend/http'
import type { ApprovalItem, ToolCallAuditItem } from '$lib/backend/types'
import { onEvent } from '$lib/backend/ws'
import PermissionsCard from './PermissionsCard.svelte'

let paused = $state(false)
let pauseBusy = $state(false)
let approvals = $state<ApprovalItem[]>([])
let audits = $state<ToolCallAuditItem[]>([])
let conversationFilter = $state('')
let loading = $state(false)
let error = $state<string | null>(null)
let unlistenEvent: UnlistenFn | null = null

async function refreshAll() {
	loading = true
	error = null
	try {
		const [adminState, pending, auditItems] = await Promise.all([
			getAdminState(),
			listPendingApprovals(),
			listToolCallAudits(conversationFilter.trim() || undefined, 50)
		])
		paused = adminState.paused
		approvals = pending
		audits = auditItems
	} catch (e) {
		error = String(e)
	} finally {
		loading = false
	}
}

async function refreshAudits() {
	error = null
	try {
		audits = await listToolCallAudits(
			conversationFilter.trim() || undefined,
			50
		)
	} catch (e) {
		error = String(e)
	}
}

async function setPaused(nextPaused: boolean) {
	pauseBusy = true
	error = null
	try {
		const state = nextPaused ? await pauseAdmin() : await resumeAdmin()
		paused = state.paused
	} catch (e) {
		error = String(e)
	} finally {
		pauseBusy = false
	}
}

async function handleApprovalDecide(item: ApprovalItem, approve: boolean) {
	const updated = await decideApproval(item.id, approve, item.action_hash)
	approvals = approvals.map((a) => (a.id === updated.id ? updated : a))
	await refreshAudits()
}

function decisionVariant(
	decision: string
): 'primary' | 'danger' | 'muted' | 'default' {
	if (decision === 'allow' || decision === 'approved') return 'primary'
	if (decision === 'deny' || decision === 'rejected' || decision === 'blocked')
		return 'danger'
	return 'muted'
}

onMount(async () => {
	await refreshAll()
	unlistenEvent = await onEvent((msg) => {
		if (
			msg.event === 'approval_requested' ||
			msg.event === 'approval_resolved'
		) {
			void refreshAll()
		}
	})
})

onDestroy(() => {
	unlistenEvent?.()
})
</script>

<div class="flex flex-col gap-4">
	{#if paused}
		<div class="bg-danger-surface border-danger/40 flex items-center justify-between gap-3 rounded-md border px-4 py-3">
			<div class="flex items-center gap-2.5">
				<span class="icon-[material-symbols--warning-outline-rounded] text-danger h-5 w-5 shrink-0"></span>
				<div>
					<p class="text-danger text-sm font-semibold">代理目前暫停中</p>
					<p class="text-muted-foreground text-xs">已暫停所有新任務與工具執行，請在確認安全後恢復。</p>
				</div>
			</div>
			<Button variant="primary" size="sm" disabled={pauseBusy} onclick={() => setPaused(false)}>
				恢復執行
			</Button>
		</div>
	{/if}

	<Setting.Card
		title="緊急暫停開關"
		description="開啟後立即暫停代理執行與工具呼叫"
		icon="icon-[material-symbols--pause-circle-outline-rounded]"
		variant={paused ? 'danger' : 'default'}
	>
		{#snippet control()}
			<div class="flex items-center gap-3">
				<Badge variant={paused ? 'danger' : 'primary'}>
					{paused ? '暫停中' : '運行中'}
				</Badge>
				<Switch
					checked={paused}
					disabled={pauseBusy}
					onCheckedChange={(checked) => setPaused(checked)}
				/>
			</div>
		{/snippet}
	</Setting.Card>

	{#if error}
		<p class="text-danger text-xs">{error}</p>
	{/if}

	<PermissionsCard />

	<Setting.Card
		title="待確認工具呼叫"
		description="等待使用者允許或拒絕的敏感工具請求"
		icon="icon-[material-symbols--shield-outline-rounded]"
	>
		{#snippet control()}
			<div class="flex items-center gap-2">
				<Badge variant={approvals.length > 0 ? 'primary' : 'muted'}>
					{approvals.length} 筆
				</Badge>
				<Button variant="ghost" size="sm" onclick={refreshAll} disabled={loading}>
					重新整理
				</Button>
			</div>
		{/snippet}

		{#if approvals.length === 0}
			<p class="text-muted-foreground text-xs">目前沒有待確認的請求</p>
		{:else}
			<div class="flex flex-col gap-2">
				{#each approvals as item (item.id)}
					<Chat.ApprovalCard
						tool={item.tool}
						args={item.arguments}
						status={item.status}
						expiresAt={item.expires_at}
						onDecide={(approve) => handleApprovalDecide(item, approve)}
					/>
				{/each}
			</div>
		{/if}
	</Setting.Card>

	<Setting.Card
		title="工具呼叫稽核紀錄"
		description="最近 50 筆工具執行與權限判斷紀錄"
		icon="icon-[material-symbols--policy-outline-rounded]"
	>
		<div class="mb-3 flex items-center gap-2">
			<Input
				bind:value={conversationFilter}
				placeholder="依 conversation_id 篩選（留空顯示全部）"
				size="sm"
				class="min-w-0 flex-1"
				onkeydown={(e) => {
					if (e.key === 'Enter') void refreshAudits()
				}}
			/>
			<Button variant="primary" size="sm" class="shrink-0 whitespace-nowrap" onclick={refreshAudits}>篩選</Button>
			{#if conversationFilter}
				<Button
					variant="ghost"
					size="sm"
					class="shrink-0 whitespace-nowrap"
					onclick={() => {
						conversationFilter = ''
						void refreshAudits()
					}}
				>
					清除
				</Button>
			{/if}
		</div>

		{#if audits.length === 0}
			<p class="text-muted-foreground text-xs">尚無稽核紀錄</p>
		{:else}
			<div class="border-border overflow-x-auto rounded-md border">
				<table class="w-full border-collapse text-left text-xs">
					<thead class="bg-elevated/60 text-muted-foreground">
						<tr>
							<th class="px-2.5 py-2 font-medium">時間</th>
							<th class="px-2.5 py-2 font-medium">工具</th>
							<th class="px-2.5 py-2 font-medium">決定</th>
							<th class="px-2.5 py-2 font-medium">耗時</th>
							<th class="px-2.5 py-2 font-medium">對話 ID</th>
							<th class="px-2.5 py-2 font-medium">參數雜湊</th>
							<th class="px-2.5 py-2 font-medium">錯誤</th>
						</tr>
					</thead>
					<tbody class="divide-border divide-y">
						{#each audits as row (`${row.request_id}-${row.created_at}-${row.args_sha256}`)}
							<tr class="hover:bg-elevated/30">
								<td class="text-muted-foreground whitespace-nowrap px-2.5 py-2 font-mono">
									{new Date(row.created_at).toLocaleString('zh-TW')}
								</td>
								<td class="text-foreground whitespace-nowrap px-2.5 py-2 font-mono font-medium">
									{row.tool}
								</td>
								<td class="whitespace-nowrap px-2.5 py-2">
									<Badge variant={decisionVariant(row.decision)}>{row.decision}</Badge>
								</td>
								<td class="text-muted-foreground whitespace-nowrap px-2.5 py-2 font-mono">
									{row.latency_ms} ms
								</td>
								<td
									class="text-muted-foreground max-w-[140px] truncate px-2.5 py-2 font-mono"
									title={row.conversation_id}
								>
									{row.conversation_id}
								</td>
								<td
									class="text-muted-foreground whitespace-nowrap px-2.5 py-2 font-mono"
									title={row.args_sha256}
								>
									{row.args_sha256.slice(0, 12)}
								</td>
								<td class="text-danger max-w-[180px] truncate px-2.5 py-2" title={row.error ?? ''}>
									{row.error ?? ''}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</Setting.Card>
</div>
