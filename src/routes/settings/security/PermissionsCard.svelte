<script lang="ts">
import { Button, Field, Input, Setting, TagInput } from '@waifu/ui'
import { onMount } from 'svelte'
import {
	defaultPermissionsConfig,
	findNumberError,
	pickTree,
	withDefaults
} from '$lib/backend/config'
import { batchUpdateConfig, getAllConfig, listTools } from '$lib/backend/http'
import type { PermissionsConfig, WaifuConfig } from '$lib/backend/types'

interface SourceRule {
	source: string
	tools: string[]
}

let permissions = $state<PermissionsConfig>({ ...defaultPermissionsConfig })
let sourceRules = $state<SourceRule[]>([])
let toolNames = $state<string[]>([])
let loading = $state(true)
let saving = $state(false)
let error = $state<string | null>(null)
let saved = $state(false)

function applyConfig(config: Partial<WaifuConfig>) {
	permissions = withDefaults(
		defaultPermissionsConfig,
		pickTree(config, 'permissions') as Partial<PermissionsConfig> | null
	)
	sourceRules = Object.entries(permissions.source_tools).map(
		([source, tools]) => ({ source, tools })
	)
}

function cleanPermissions(): PermissionsConfig | null {
	error = findNumberError(permissions, {
		approval_timeout_s: { label: '確認逾時', min: 1 }
	})
	if (error) return null
	const sources = sourceRules.map((rule) => rule.source.trim())
	if (sources.some((source) => !source)) {
		error = '請輸入來源名稱，或移除空白的來源規則'
		return null
	}
	if (new Set(sources).size !== sources.length) {
		error = '來源名稱不可重複'
		return null
	}
	return {
		...permissions,
		source_tools: Object.fromEntries(
			sourceRules.map((rule, i) => [sources[i], rule.tools])
		)
	}
}

async function loadConfig() {
	loading = true
	error = null
	try {
		const [config, tools] = await Promise.all([getAllConfig(), listTools()])
		applyConfig(config)
		toolNames = tools.map((tool) => tool.name)
	} catch (e) {
		error = String(e)
	} finally {
		loading = false
	}
}

async function saveConfig() {
	error = null
	saved = false
	const cleaned = cleanPermissions()
	if (!cleaned) return

	saving = true
	try {
		applyConfig(await batchUpdateConfig({ permissions: cleaned }))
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
	title="權限"
	icon="icon-[material-symbols--admin-panel-settings-outline-rounded]"
	description="設定誰是主人、其他人能用哪些工具，以及哪些工具執行前要先確認；變更後需重新啟動後端"
>
	<div class="flex flex-col gap-3">
		{#if loading}
			<p class="text-muted-foreground text-xs">載入中…</p>
		{:else}
			<Field label="主人" hint="格式為「來源:使用者 ID」，例如 discord:123456789；主人可使用全部工具">
				<TagInput bind:value={permissions.owners} />
			</Field>
			<Field label="所有人可用的工具">
				<TagInput bind:value={permissions.public_tools} />
			</Field>
			<Field label="執行前需確認的工具" hint="移除後，角色執行該工具時不會再詢問">
				<TagInput bind:value={permissions.confirm_tools} />
			</Field>
			<Field label="確認逾時 (秒)" hint="超過時間未回應視為拒絕" required>
				<Input type="number" min="1" bind:value={permissions.approval_timeout_s} />
			</Field>

			<Field
				label="依來源開放工具"
				hint="額外開放給特定平台的非主人；工具名稱前加「-」代表禁止，「plugin:外掛名稱」代表該外掛的全部工具"
			>
				<div class="flex flex-col gap-2">
					{#each sourceRules as rule, i (rule)}
						<div class="flex items-start gap-2">
							<Input class="max-w-[140px]" bind:value={rule.source} placeholder="discord" />
							<TagInput class="min-w-0 flex-1" bind:value={rule.tools} />
							<Button variant="ghost" onclick={() => sourceRules.splice(i, 1)}>移除</Button>
						</div>
					{/each}
					<div>
						<Button variant="ghost" size="sm" onclick={() => sourceRules.push({ source: '', tools: [] })}>
							新增來源
						</Button>
					</div>
				</div>
			</Field>

			{#if toolNames.length > 0}
				<p class="text-muted-foreground text-xs">目前可用的工具：{toolNames.join('、')}</p>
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
