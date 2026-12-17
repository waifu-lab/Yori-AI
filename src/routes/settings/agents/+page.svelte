<script lang="ts">
import {
	Badge,
	Button,
	CheckboxGroup,
	Dialog,
	Field,
	Input,
	Select,
	Setting,
	Textarea
} from '@waifu/ui'
import { onMount } from 'svelte'
import {
	deleteAgent,
	getAgent,
	listAgents,
	listTools,
	reloadAgents,
	upsertAgent
} from '$lib/backend/http'
import type {
	AgentItem,
	AgentModel,
	AgentPayload,
	ToolInfo
} from '$lib/backend/types'

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const NO_VERIFIER = '__none__'

const modelOptions = [
	{ value: 'main', label: '主模型 (main)' },
	{ value: 'utility', label: '輔助模型 (utility)' }
]

let items = $state<AgentItem[]>([])
let availableTools = $state<ToolInfo[]>([])
let loading = $state(false)
let reloading = $state(false)
let error = $state<string | null>(null)
let notice = $state<string | null>(null)

let dialogOpen = $state(false)
let editingName = $state<string | null>(null)
let form = $state({
	name: '',
	description: '',
	model: 'main' as AgentModel,
	tools: [] as string[],
	max_iterations: 10,
	verifier: NO_VERIFIER,
	prompt: ''
})
let formError = $state<string | null>(null)
let submitting = $state(false)

const toolOptions = $derived(
	availableTools.map((t) => ({ value: t.name, label: t.name }))
)

const verifierOptions = $derived([
	{ value: NO_VERIFIER, label: '不使用' },
	...items
		.filter((a) => a.name !== editingName)
		.map((a) => ({ value: a.name, label: a.name }))
])

async function refresh() {
	loading = true
	error = null
	try {
		;[items, availableTools] = await Promise.all([listAgents(), listTools()])
	} catch (e) {
		error = String(e)
	} finally {
		loading = false
	}
}

function openCreateDialog() {
	editingName = null
	form = {
		name: '',
		description: '',
		model: 'main',
		tools: [],
		max_iterations: 10,
		verifier: NO_VERIFIER,
		prompt: ''
	}
	formError = null
	dialogOpen = true
}

async function openEditDialog(name: string) {
	error = null
	formError = null
	try {
		const agent = await getAgent(name)
		editingName = agent.name
		form = {
			name: agent.name,
			description: agent.description,
			model: agent.model,
			tools: [...agent.tools],
			max_iterations: agent.max_iterations,
			verifier: agent.verifier ?? NO_VERIFIER,
			prompt: agent.prompt
		}
		dialogOpen = true
	} catch (e) {
		error = String(e)
	}
}

async function onSubmit() {
	formError = null
	const name = form.name.trim()
	if (!NAME_RE.test(name)) {
		formError = '名稱必須符合 [A-Za-z0-9][A-Za-z0-9._-]*'
		return
	}
	const maxIterations = Number(form.max_iterations)
	if (!Number.isInteger(maxIterations) || maxIterations < 1) {
		formError = '最大迭代次數必須為正整數'
		return
	}

	const payload: AgentPayload = {
		description: form.description.trim(),
		model: form.model,
		tools: form.tools,
		max_iterations: maxIterations,
		verifier: form.verifier === NO_VERIFIER ? null : form.verifier,
		prompt: form.prompt
	}

	submitting = true
	try {
		await upsertAgent(name, payload)
		dialogOpen = false
		notice = null
		await refresh()
	} catch (e) {
		formError = String(e)
	} finally {
		submitting = false
	}
}

async function onDelete(item: AgentItem) {
	if (!confirm(`確認刪除子 Agent「${item.name}」？`)) return
	error = null
	notice = null
	try {
		await deleteAgent(item.name)
		await refresh()
	} catch (e) {
		error = String(e)
	}
}

async function onReload() {
	reloading = true
	error = null
	notice = null
	try {
		const res = await reloadAgents()
		items = await listAgents()
		notice = `已重新載入 ${res.count} 個子 Agent`
	} catch (e) {
		error = String(e)
	} finally {
		reloading = false
	}
}

onMount(refresh)
</script>

<div class="flex flex-col gap-3">
	<div class="flex items-center justify-between">
		<p class="text-muted-foreground text-xs">管理可委派任務的子 Agent</p>
		<div class="flex gap-2">
			<Button variant="ghost" onclick={refresh} disabled={loading}>重新整理</Button>
			<Button variant="ghost" onclick={onReload} disabled={reloading}>
				{reloading ? '載入中…' : '重新載入'}
			</Button>
			<Button variant="primary" onclick={openCreateDialog}>新增</Button>
		</div>
	</div>

	{#if error}
		<p class="text-danger text-xs">{error}</p>
	{/if}

	{#if notice}
		<p class="text-primary text-xs">{notice}</p>
	{/if}

	{#if items.length === 0 && !loading}
		<Setting.Card
			title="尚未設定任何子 Agent"
			icon="icon-[material-symbols--groups-outline-rounded]"
		/>
	{/if}

	{#each items as item (item.name)}
		<Setting.Card
			title={item.name}
			description={item.description}
			icon="icon-[material-symbols--groups-outline-rounded]"
		>
			{#snippet control()}
				<div class="flex items-center gap-2">
					<Badge variant={item.model === 'main' ? 'primary' : 'muted'}>
						{item.model === 'main' ? '主模型' : '輔助模型'}
					</Badge>
					<Button variant="ghost" onclick={() => openEditDialog(item.name)}>編輯</Button>
					<Button variant="danger" onclick={() => onDelete(item)}>刪除</Button>
				</div>
			{/snippet}

			<div class="flex flex-wrap items-center gap-2 text-xs">
				<span class="text-muted-foreground">最大迭代：{item.max_iterations}</span>
				{#if item.verifier}
					<span class="text-muted-foreground">驗證者：{item.verifier}</span>
				{/if}
				{#each item.tools as tool (tool)}
					<Badge variant="muted">{tool}</Badge>
				{/each}
			</div>
		</Setting.Card>
	{/each}
</div>

<Dialog
	bind:open={dialogOpen}
	title={editingName ? `編輯子 Agent：${editingName}` : '新增子 Agent'}
	size="lg"
>
	<div class="agent-form-scroll flex max-h-[calc(100vh-200px)] flex-col gap-3 overflow-y-scroll pr-2">
		<div class="grid grid-cols-2 gap-3">
			<Field label="名稱" hint="限英數字開頭，可含 . _ -" required>
				<Input
					bind:value={form.name}
					placeholder="researcher"
					disabled={editingName !== null}
				/>
			</Field>

			<Field label="模型" required>
				<Select options={modelOptions} bind:value={form.model} />
			</Field>
		</div>

		<Field label="說明">
			<Input bind:value={form.description} placeholder="負責資料查詢與整理" />
		</Field>

		<Field label="系統提示詞">
			<Textarea
				bind:value={form.prompt}
				rows={6}
				class="overflow-y-auto"
				placeholder="輸入子 Agent 的指示與角色設定…"
			/>
		</Field>

		<div class="grid grid-cols-2 gap-3">
			<Field label="最大迭代次數" required>
				<Input type="number" min="1" bind:value={form.max_iterations} />
			</Field>

			<Field label="驗證者">
				<Select options={verifierOptions} bind:value={form.verifier} />
			</Field>
		</div>

		<Field label="允許工具">
			{#if toolOptions.length > 0}
				<CheckboxGroup
					options={toolOptions}
					bind:value={form.tools}
					orientation="horizontal"
				/>
			{:else}
				<p class="text-muted-foreground text-xs">尚無可用工具</p>
			{/if}
		</Field>

		{#if formError}
			<p class="text-danger text-xs">{formError}</p>
		{/if}
	</div>

	{#snippet footer()}
		<Button variant="ghost" onclick={() => (dialogOpen = false)} disabled={submitting}>取消</Button>
		<Button variant="primary" onclick={onSubmit} disabled={submitting}>
			{submitting ? '儲存中…' : editingName ? '儲存' : '新增'}
		</Button>
	{/snippet}
</Dialog>

<style>
	.agent-form-scroll {
		scrollbar-gutter: stable;
	}

	.agent-form-scroll::-webkit-scrollbar {
		width: 8px;
	}

	.agent-form-scroll::-webkit-scrollbar-track {
		background: color-mix(in srgb, var(--color-elevated) 60%, transparent);
		border-radius: 9999px;
	}

	.agent-form-scroll::-webkit-scrollbar-thumb {
		background: var(--color-border-hover);
		border-radius: 9999px;
	}

	.agent-form-scroll::-webkit-scrollbar-thumb:hover {
		background: var(--color-muted-foreground);
	}
</style>
