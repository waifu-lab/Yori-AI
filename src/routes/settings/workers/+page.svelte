<script lang="ts">
import {
	Badge,
	Button,
	Field,
	Input,
	Select,
	Setting,
	Textarea
} from '@waifu/ui'
import { onMount } from 'svelte'
import { findNumberError, nullableString } from '$lib/backend/config'
import { batchUpdateConfig, getAllConfig, listWorkers } from '$lib/backend/http'
import type {
	WaifuConfig,
	WorkerConfig,
	WorkerKind,
	WorkerStatus
} from '$lib/backend/types'

interface WorkerForm {
	name: string
	kind: WorkerKind
	description: string
	command: string
	args: string
	cwd: string
	timeout_s: number
}

const kindOptions = [
	{ value: 'claude_code', label: 'Claude Code' },
	{ value: 'codex', label: 'Codex' },
	{ value: 'command', label: '自訂指令' }
]

let workers = $state<WorkerForm[]>([])
let statuses = $state<WorkerStatus[]>([])
let loading = $state(true)
let saving = $state(false)
let error = $state<string | null>(null)
let saved = $state(false)

function applyConfig(config: Partial<WaifuConfig>) {
	workers = ((config.workers as WorkerConfig[] | undefined) ?? []).map(
		(worker) => ({
			...worker,
			command: worker.command ?? '',
			cwd: worker.cwd ?? '',
			args: worker.args.join('\n')
		})
	)
}

function cleanWorkers(): Partial<WorkerConfig>[] | null {
	const cleaned: Partial<WorkerConfig>[] = []
	for (const worker of workers) {
		const name = worker.name.trim()
		const command = nullableString(worker.command)
		const cwd = nullableString(worker.cwd)
		if (!name) {
			error = '請輸入 Worker 名稱'
			return null
		}
		if (cleaned.some((item) => item.name === name)) {
			error = `Worker「${name}」重複`
			return null
		}
		if (worker.kind === 'command' && !command) {
			error = `請輸入 Worker「${name}」的指令`
			return null
		}
		error = findNumberError(worker, {
			timeout_s: { label: `Worker「${name}」的逾時`, min: 1, integer: true }
		})
		if (error) return null
		cleaned.push({
			name,
			kind: worker.kind,
			description: worker.description,
			...(command ? { command } : {}),
			args: worker.args
				.split('\n')
				.map((line) => line.trim())
				.filter(Boolean),
			...(cwd ? { cwd } : {}),
			timeout_s: worker.timeout_s
		})
	}
	return cleaned
}

async function loadConfig() {
	loading = true
	error = null
	try {
		const [config, items] = await Promise.all([getAllConfig(), listWorkers()])
		applyConfig(config)
		statuses = items
	} catch (e) {
		error = String(e)
	} finally {
		loading = false
	}
}

async function saveConfig() {
	error = null
	saved = false
	const cleaned = cleanWorkers()
	if (!cleaned) return

	saving = true
	try {
		applyConfig(await batchUpdateConfig({ workers: cleaned }))
		saved = true
	} catch (e) {
		error = String(e)
	} finally {
		saving = false
	}
}

onMount(loadConfig)
</script>

<div class="flex flex-col gap-3">
	<p class="text-muted-foreground text-xs">
		角色可以把寫程式等工作交給電腦上的其他工具執行；變更後需重新啟動後端
	</p>

	{#if error}
		<p class="text-danger text-xs">{error}</p>
	{/if}
	{#if loading}
		<p class="text-muted-foreground text-xs">載入中…</p>
	{:else if workers.length === 0}
		<Setting.Card title="尚未設定任何 Worker" icon="icon-[material-symbols--engineering-outline-rounded]" />
	{/if}

	{#each workers as worker, i (worker)}
		{@const status = statuses.find((item) => item.name === worker.name)}
		<Setting.Card
			title={worker.name || '新的 Worker'}
			icon="icon-[material-symbols--engineering-outline-rounded]"
		>
			{#snippet control()}
				<div class="flex items-center gap-2">
					{#if status}
						<Badge variant={status.available ? 'primary' : 'danger'}>
							{status.available ? '可使用' : '找不到程式'}
						</Badge>
					{/if}
					<Button variant="danger" onclick={() => workers.splice(i, 1)}>移除</Button>
				</div>
			{/snippet}

			<div class="flex flex-col gap-3">
				<div class="grid gap-3 md:grid-cols-2">
					<Field label="名稱" required>
						<Input bind:value={worker.name} placeholder="coder" />
					</Field>
					<Field label="類型" required>
						<Select
							options={kindOptions}
							bind:value={worker.kind}
							onValueChange={(value) => (worker.kind = value as WorkerKind)}
						/>
					</Field>
					<Field
						label="程式"
						hint={worker.kind === 'command' ? undefined : '空白代表自動尋找'}
						required={worker.kind === 'command'}
					>
						<Input bind:value={worker.command} />
					</Field>
					<Field label="工作資料夾">
						<Input bind:value={worker.cwd} />
					</Field>
					<Field label="逾時 (秒)" required>
						<Input type="number" min="1" bind:value={worker.timeout_s} />
					</Field>
				</div>
				<Field label="說明" hint="角色會依這段說明決定何時派工">
					<Input bind:value={worker.description} />
				</Field>
				<Field
					label="參數"
					hint={worker.kind === 'command'
						? '一行一個；{prompt} 會換成工作內容，沒有寫時改由標準輸入傳入'
						: '一行一個'}
				>
					<Textarea bind:value={worker.args} rows={3} />
				</Field>
			</div>
		</Setting.Card>
	{/each}

	<div class="flex items-center gap-2">
		<Button
			variant="ghost"
			disabled={loading}
			onclick={() =>
				workers.push({
					name: '',
					kind: 'claude_code',
					description: '',
					command: '',
					args: '',
					cwd: '',
					timeout_s: 3600
				})}
		>
			新增 Worker
		</Button>
		<Button variant="primary" onclick={saveConfig} disabled={loading || saving}>
			{saving ? '儲存中…' : '儲存設定'}
		</Button>
		{#if saved}
			<span class="text-primary text-xs">已儲存，重新啟動後端後生效</span>
		{/if}
	</div>
</div>
