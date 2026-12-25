<script lang="ts">
import { Button, Field, Input, Setting, Switch } from '@waifu/ui'
import { onMount } from 'svelte'
import {
	defaultGroupBatchConfig,
	findNumberError,
	pickTree,
	withDefaults
} from '$lib/backend/config'
import {
	batchUpdateConfig,
	getAllConfig,
	getGatewayConfig,
	updateGatewayConfig
} from '$lib/backend/http'
import type {
	AdapterConfig,
	GatewayRuntimeConfig,
	GroupBatchConfig,
	WaifuConfig
} from '$lib/backend/types'

const platformLabels: Record<string, string> = {
	discord: 'Discord',
	telegram: 'Telegram'
}
const fieldLabels: Record<string, string> = {
	enabled: '啟用',
	token: 'Bot Token',
	trigger_command: '群組觸發指令',
	stream_edit: '邊產生邊更新訊息',
	group_sessions_per_user: '群組中每個人各自一段對話'
}
// 後端固定啟用，沒有可調整的項目
const alwaysOn = ['websocket', 'http']

let adapters = $state<[string, AdapterConfig][]>([])
let batch = $state<GroupBatchConfig>({ ...defaultGroupBatchConfig })
let loading = $state(true)
let saving = $state(false)
let error = $state<string | null>(null)
let saved = $state(false)

function applyConfig(
	runtime: GatewayRuntimeConfig,
	config: Partial<WaifuConfig>
) {
	adapters = Object.entries(runtime.adapters).filter(
		([name]) => !alwaysOn.includes(name)
	)
	batch = withDefaults(
		defaultGroupBatchConfig,
		pickTree(config, 'gateway.group_batch') as Partial<GroupBatchConfig> | null
	)
}

function findError(): string | null {
	for (const [name, config] of adapters) {
		if (config.enabled && 'token' in config && !String(config.token).trim())
			return `啟用 ${platformLabels[name] ?? name} 前請先填 Bot Token`
	}
	return findNumberError(batch, {
		window_s: { label: '等待時間', min: 0 },
		max_reply: { label: '最多回覆則數', min: 1, integer: true },
		max_buffer: { label: '最多累積則數', min: 1, integer: true }
	})
}

async function loadConfig() {
	loading = true
	error = null
	try {
		const [runtime, config] = await Promise.all([
			getGatewayConfig(),
			getAllConfig()
		])
		applyConfig(runtime, config)
	} catch (e) {
		error = String(e)
	} finally {
		loading = false
	}
}

async function saveConfig() {
	saved = false
	error = findError()
	if (error) return

	saving = true
	try {
		const config = await batchUpdateConfig({ 'gateway.group_batch': batch })
		const runtime = await updateGatewayConfig({
			adapters: Object.fromEntries(adapters)
		})
		applyConfig(runtime, config)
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
	{#if error}
		<p class="text-danger text-xs">{error}</p>
	{/if}
	{#if loading}
		<p class="text-muted-foreground text-xs">載入中…</p>
	{/if}

	{#each adapters as [name, config] (name)}
		<Setting.Card
			title={platformLabels[name] ?? name}
			icon="icon-[material-symbols--forum-outline-rounded]"
			description={name in platformLabels ? '需先在後端安裝對應的選用套件' : undefined}
		>
			<div class="flex flex-col gap-3">
				{#each Object.keys(config) as key (key)}
					{@const label = fieldLabels[key] ?? key}
					{#if typeof config[key] === 'boolean'}
						<Switch
							id={`${name}-${key}`}
							{label}
							checked={config[key]}
							onCheckedChange={(checked) => (config[key] = checked)}
						/>
					{:else if typeof config[key] === 'number'}
						<Field {label}>
							<Input
								type="number"
								value={config[key]}
								onchange={(e) => (config[key] = e.currentTarget.valueAsNumber)}
							/>
						</Field>
					{:else if typeof config[key] === 'string'}
						<Field {label}>
							<Input
								type={key.includes('token') ? 'password' : 'text'}
								value={config[key]}
								oninput={(e) => (config[key] = e.currentTarget.value)}
							/>
						</Field>
					{/if}
				{/each}
			</div>
		</Setting.Card>
	{/each}

	{#if !loading}
		<Setting.Card
			title="群組訊息批次處理"
			icon="icon-[material-symbols--groups-outline-rounded]"
			description="先累積一段時間的群組訊息，再由輔助模型挑出值得回覆的，不必每則都標記角色"
		>
			<div class="flex flex-col gap-3">
				<Switch id="group-batch" label="啟用批次處理" bind:checked={batch.enabled} />
				{#if batch.enabled}
					<div class="grid gap-3 md:grid-cols-2">
						<Field label="等待時間 (秒)" required>
							<Input type="number" min="0" bind:value={batch.window_s} />
						</Field>
						<Field label="每批最多回覆則數" required>
							<Input type="number" min="1" bind:value={batch.max_reply} />
						</Field>
						<Field label="最多累積則數" required>
							<Input type="number" min="1" bind:value={batch.max_buffer} />
						</Field>
						<Field label="立即回覆前綴" hint="以此開頭的訊息不必等待，會直接回覆">
							<Input bind:value={batch.prefix} placeholder="#" />
						</Field>
					</div>
				{/if}
			</div>
		</Setting.Card>
	{/if}

	<div class="flex items-center gap-2">
		<Button variant="primary" onclick={saveConfig} disabled={loading || saving}>
			{saving ? '儲存中…' : '儲存設定'}
		</Button>
		{#if saved}
			<span class="text-primary text-xs">已儲存，重新啟動後端後生效</span>
		{/if}
	</div>
</div>
