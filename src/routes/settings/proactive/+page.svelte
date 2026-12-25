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
	builtinHeartbeatEvents,
	defaultMoodConfig,
	findNumberError,
	pickTree,
	withDefaults
} from '$lib/backend/config'
import { batchUpdateConfig, getAllConfig } from '$lib/backend/http'
import type {
	HeartbeatEventConfig,
	HeartbeatKind,
	MoodConfig,
	WaifuConfig
} from '$lib/backend/types'

interface EventForm {
	event_name: string
	kind: HeartbeatKind
	prompt: string
	pool: string
}

const kindOptions = [
	{ value: 'llm', label: '由模型回應' },
	{ value: 'greeting_pool', label: '隨機挑一句台詞' },
	{ value: 'mood', label: '依心情決定是否開口' }
]

let mood = $state<MoodConfig>(structuredClone(defaultMoodConfig))
let customEvents = $state(false)
let events = $state<EventForm[]>(builtinHeartbeatEvents.map(eventToForm))
let loading = $state(true)
let saving = $state(false)
let error = $state<string | null>(null)
let saved = $state(false)

function eventToForm(event: HeartbeatEventConfig): EventForm {
	return {
		event_name: event.event_name,
		kind: event.kind,
		prompt: event.prompt ?? '',
		pool: (event.pool ?? []).join('\n')
	}
}

function applyConfig(config: Partial<WaifuConfig>) {
	mood = withDefaults(
		structuredClone(defaultMoodConfig),
		pickTree(config, 'mood') as Partial<MoodConfig> | null
	)
	const stored = config.heartbeat as HeartbeatEventConfig[] | undefined
	customEvents = stored !== undefined
	events = (stored ?? builtinHeartbeatEvents).map(eventToForm)
}

function findMoodError(): string | null {
	const invalid = findNumberError(mood, {
		baseline: { label: '基準心情' },
		user_response: { label: '回應時的變化' },
		no_response: { label: '沒回應時的變化' },
		response_timeout_s: { label: '等待回應', min: 1 },
		regression_per_min: { label: '每分鐘回復', min: 0 }
	})
	if (invalid) return invalid
	for (const band of mood.bands) {
		if (!band.name.trim()) return '請輸入心情區間名稱'
		const bandError = findNumberError(band, {
			min_score: { label: `「${band.name}」的最低心情` },
			interval_s: { label: `「${band.name}」的間隔`, min: 1 }
		})
		if (bandError) return bandError
	}
	return null
}

function cleanEvents(): HeartbeatEventConfig[] | null {
	const cleaned: HeartbeatEventConfig[] = []
	for (const event of events) {
		const name = event.event_name.trim()
		const pool = event.pool
			.split('\n')
			.map((line) => line.trim())
			.filter(Boolean)
		if (!name) {
			error = '請輸入事件名稱'
			return null
		}
		if (cleaned.some((item) => item.event_name === name)) {
			error = `事件「${name}」重複`
			return null
		}
		if (event.kind === 'llm' && !event.prompt.trim()) {
			error = `請輸入事件「${name}」的提示`
			return null
		}
		if (event.kind === 'greeting_pool' && pool.length === 0) {
			error = `事件「${name}」至少需要一句台詞`
			return null
		}
		cleaned.push(
			event.kind === 'greeting_pool'
				? { event_name: name, kind: event.kind, pool }
				: {
						event_name: name,
						kind: event.kind,
						...(event.prompt.trim() ? { prompt: event.prompt } : {})
					}
		)
	}
	return cleaned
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
	saved = false
	error = findMoodError()
	if (error) return
	const heartbeat = customEvents ? cleanEvents() : null
	if (error) return

	saving = true
	try {
		applyConfig(await batchUpdateConfig({ mood, heartbeat }))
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

	<Setting.Card
		title="心情與主動聊天"
		icon="icon-[material-symbols--mood-outline-rounded]"
		description="你一段時間沒互動時，角色會依心情決定要不要主動開口；目前由 Live2D 視窗回報閒置時間"
	>
		<div class="flex flex-col gap-3">
			{#if loading}
				<p class="text-muted-foreground text-xs">載入中…</p>
			{:else}
				<Switch id="mood-enabled" label="啟用主動聊天" bind:checked={mood.enabled} />
				{#if mood.enabled}
					<Field label="主動聊天提示" required>
						<Textarea bind:value={mood.prompt} rows={3} />
					</Field>
					<div class="grid gap-3 md:grid-cols-2">
						<Field label="基準心情" hint="心情會慢慢回到這個分數" required>
							<Input type="number" bind:value={mood.baseline} />
						</Field>
						<Field label="每分鐘回復" required>
							<Input type="number" min="0" step="0.1" bind:value={mood.regression_per_min} />
						</Field>
						<Field label="有回應時的變化" required>
							<Input type="number" bind:value={mood.user_response} />
						</Field>
						<Field label="沒回應時的變化" hint="負數代表心情變差" required>
							<Input type="number" bind:value={mood.no_response} />
						</Field>
						<Field label="等待回應 (秒)" hint="主動開口後，多久沒理會算沒回應" required>
							<Input type="number" min="1" bind:value={mood.response_timeout_s} />
						</Field>
					</div>

					<Field label="心情區間" hint="心情達到最低分數時，每隔多久可以開口一次；低於所有區間就不會主動開口">
						<div class="flex flex-col gap-2">
							<div class="text-muted-foreground grid grid-cols-3 gap-2 pr-16 text-xs">
								<span>名稱</span>
								<span>最低心情</span>
								<span>間隔（秒）</span>
							</div>
							{#each mood.bands as band, i (band)}
								<div class="flex items-center gap-2">
									<Input bind:value={band.name} placeholder="名稱" />
									<Input type="number" bind:value={band.min_score} aria-label="最低心情" placeholder="最低心情" />
									<Input type="number" min="1" bind:value={band.interval_s} aria-label="間隔秒數" placeholder="間隔秒數" />
									<Button variant="ghost" class="shrink-0 whitespace-nowrap" onclick={() => mood.bands.splice(i, 1)}>移除</Button>
								</div>
							{/each}
							<div>
								<Button
									variant="ghost"
									size="sm"
									onclick={() => mood.bands.push({ name: '', min_score: 0, interval_s: 3600 })}
								>
									新增區間
								</Button>
							</div>
						</div>
					</Field>
				{/if}
			{/if}
		</div>
	</Setting.Card>

	<Setting.Card
		title="互動事件"
		icon="icon-[material-symbols--notifications-active-outline-rounded]"
		description="回到電腦前（active）、摸摸角色（pet）、閒置（idle）等事件發生時的反應"
	>
		<div class="flex flex-col gap-3">
			{#if !loading}
				<Switch id="heartbeat-custom" label="自訂事件（關閉則使用內建反應）" bind:checked={customEvents} />
				{#if customEvents}
					{#each events as event, i (event)}
						<div class="bg-canvas/70 border-border flex flex-col gap-3 rounded-md border p-3">
							<div class="flex items-end gap-2">
								<Field label="事件" class="flex-1" required>
									<Input bind:value={event.event_name} placeholder="active" />
								</Field>
								<Field label="反應方式" class="flex-1" required>
									<Select
										options={kindOptions}
										bind:value={event.kind}
										onValueChange={(value) => (event.kind = value as HeartbeatKind)}
									/>
								</Field>
								<Button variant="ghost" onclick={() => events.splice(i, 1)}>移除</Button>
							</div>
							{#if event.kind === 'greeting_pool'}
								<Field label="台詞" hint="一行一句" required>
									<Textarea bind:value={event.pool} rows={4} />
								</Field>
							{:else}
								<Field
									label="提示"
									hint={event.kind === 'mood' ? '空白代表使用上方的主動聊天提示' : undefined}
									required={event.kind === 'llm'}
								>
									<Textarea bind:value={event.prompt} rows={3} />
								</Field>
							{/if}
						</div>
					{/each}
					<div>
						<Button
							variant="ghost"
							size="sm"
							onclick={() => events.push({ event_name: '', kind: 'llm', prompt: '', pool: '' })}
						>
							新增事件
						</Button>
					</div>
				{/if}
			{/if}
		</div>
	</Setting.Card>

	<div class="flex items-center gap-2">
		<Button variant="primary" onclick={saveConfig} disabled={loading || saving}>
			{saving ? '儲存中…' : '儲存設定'}
		</Button>
		{#if saved}
			<span class="text-primary text-xs">已儲存，重新啟動後端後生效</span>
		{/if}
	</div>
</div>
