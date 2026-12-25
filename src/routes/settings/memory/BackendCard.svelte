<script lang="ts">
import {
	Button,
	Field,
	Input,
	Select,
	Setting,
	Switch,
	Textarea
} from '@waifu/ui'
import { onMount } from 'svelte'
import {
	defaultHistoryTreeConfig,
	findNumberError,
	pickTree,
	requiredString,
	withDefaults
} from '$lib/backend/config'
import { batchUpdateConfig, getAllConfig } from '$lib/backend/http'
import type {
	HistoryTreeMemoryConfig,
	MemoryBackend,
	WaifuConfig
} from '$lib/backend/types'

const backendOptions = [
	{ value: 'auto', label: '自動（預設，使用檔案）' },
	{ value: 'file', label: '檔案（Markdown）' },
	{ value: 'history_tree', label: 'HistoryTree' },
	{ value: 'plugin', label: '外掛提供' },
	{ value: 'none', label: '停用' }
]
const ingestGraphOptions = [
	{ value: 'world', label: 'world（關於世界與他人）' },
	{ value: 'self', label: 'self（關於角色自己）' }
]
const queryGraphOptions = [
	...ingestGraphOptions,
	{ value: 'all', label: 'all（全部）' }
]

let backend = $state<MemoryBackend>('auto')
let historyTree = $state<HistoryTreeMemoryConfig>({
	...defaultHistoryTreeConfig
})
let pluginName = $state('')
let pluginOptions = $state('{}')
let loading = $state(true)
let saving = $state(false)
let error = $state<string | null>(null)
let saved = $state(false)

function applyConfig(config: Partial<WaifuConfig>) {
	const { backend: current, ...fields } = pickTree(config, 'memory') ?? {}
	backend = (current as MemoryBackend | undefined) ?? 'auto'
	if (backend === 'history_tree') {
		historyTree = withDefaults(defaultHistoryTreeConfig, fields)
	} else if (backend === 'plugin') {
		pluginName = String(fields.name ?? '')
		pluginOptions = JSON.stringify(fields.options ?? {}, null, 2)
	}
}

function cleanMemory(): Record<string, unknown> | null {
	if (backend === 'history_tree') {
		const baseUrl = requiredString(historyTree.base_url)
		error = baseUrl
			? findNumberError(historyTree, {
					timeout_s: { label: '逾時', min: 1 },
					top_k: { label: '查詢筆數', min: 1, integer: true }
				})
			: '請輸入 HistoryTree 網址'
		return error ? null : { backend, ...historyTree, base_url: baseUrl }
	}
	if (backend === 'plugin') {
		const name = requiredString(pluginName)
		if (!name) {
			error = '請輸入外掛註冊的記憶後端名稱'
			return null
		}
		try {
			return { backend, name, options: JSON.parse(pluginOptions) }
		} catch {
			error = '外掛選項必須是合法的 JSON'
			return null
		}
	}
	return { backend }
}

async function loadConfig() {
	loading = true
	error = null
	try {
		applyConfig(await getAllConfig())
	} catch (e) {
		error = String(e)
	} finally {
		loading = false
	}
}

async function saveConfig() {
	error = null
	saved = false
	const memory = cleanMemory()
	if (!memory) return

	saving = true
	try {
		applyConfig(await batchUpdateConfig({ memory }))
		saved = true
	} catch (e) {
		error = String(e)
	} finally {
		saving = false
	}
}

onMount(loadConfig)
</script>

<Setting.Card
	title="記憶設定"
	icon="icon-[material-symbols--database-outline]"
	description="選擇長期記憶存放的位置；變更後需重新啟動後端，既有記憶不會自動搬移"
>
	<div class="flex flex-col gap-3">
		{#if loading}
			<p class="text-muted-foreground text-xs">載入中…</p>
		{:else}
			<Field label="記憶後端" required>
				<Select
					options={backendOptions}
					bind:value={backend}
					onValueChange={(value) => (backend = value as MemoryBackend)}
				/>
			</Field>

			{#if backend === 'history_tree'}
				<div class="grid gap-3 md:grid-cols-2">
					<Field label="網址" required>
						<Input bind:value={historyTree.base_url} placeholder="http://localhost:8000" />
					</Field>
					<Field label="逾時 (秒)" required>
						<Input type="number" min="1" bind:value={historyTree.timeout_s} />
					</Field>
					<Field label="查詢筆數 (Top K)" required>
						<Input type="number" min="1" bind:value={historyTree.top_k} />
					</Field>
					<Field label="查詢範圍">
						<Select
							options={queryGraphOptions}
							bind:value={historyTree.query_graph}
							onValueChange={(value) =>
								(historyTree.query_graph = value as HistoryTreeMemoryConfig['query_graph'])}
						/>
					</Field>
					<Field label="寫入範圍">
						<Select
							options={ingestGraphOptions}
							bind:value={historyTree.ingest_graph}
							onValueChange={(value) =>
								(historyTree.ingest_graph = value as HistoryTreeMemoryConfig['ingest_graph'])}
						/>
					</Field>
				</div>
				<Switch id="memory-rerank" label="重新排序查詢結果 (rerank)" bind:checked={historyTree.rerank} />
				<Switch id="memory-analyze" label="查詢前先分析問題" bind:checked={historyTree.analyze_query} />
			{:else if backend === 'plugin'}
				<Field label="後端名稱" hint="外掛註冊記憶後端時使用的名稱" required>
					<Input bind:value={pluginName} />
				</Field>
				<Field label="選項 (JSON)">
					<Textarea bind:value={pluginOptions} rows={5} />
				</Field>
			{/if}

			<div class="flex items-center gap-2">
				<Button variant="primary" onclick={saveConfig} disabled={saving}>
					{saving ? '儲存中…' : '儲存設定'}
				</Button>
				{#if saved}
					<span class="text-primary text-xs">已儲存，重新啟動後端後生效</span>
				{/if}
			</div>
		{/if}

		{#if error}
			<p class="text-danger text-xs">{error}</p>
		{/if}
	</div>
</Setting.Card>
