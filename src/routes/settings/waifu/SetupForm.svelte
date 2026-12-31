<script lang="ts">
import { Button, Field, Input, Select } from '@waifu/ui'
import {
	nullableString,
	providerOptions,
	requiredString
} from '$lib/backend/config'
import { setupWaifu } from '$lib/commands'

interface Props {
	disabled: boolean
	onDone: () => void
}

let { disabled, onDone }: Props = $props()

let provider = $state('openai')
let apiKey = $state('')
let baseUrl = $state('')
let model = $state('')
let saving = $state(false)
let error = $state('')

const needsApiKey = $derived(
	!['ollama', 'openai_compatible'].includes(provider)
)
const needsBaseUrl = $derived(provider === 'openai_compatible')
const complete = $derived(
	!!requiredString(model) &&
		(!needsApiKey || !!requiredString(apiKey)) &&
		(!needsBaseUrl || !!requiredString(baseUrl))
)

async function submit(e: SubmitEvent) {
	e.preventDefault()
	saving = true
	error = ''
	try {
		await setupWaifu({
			provider,
			api_key: requiredString(apiKey),
			base_url: nullableString(baseUrl),
			model: requiredString(model)
		})
		onDone()
	} catch (err) {
		error = String(err)
	} finally {
		saving = false
	}
}
</script>

<form class="flex flex-col gap-3" onsubmit={submit}>
	<div class="grid gap-3 md:grid-cols-2">
		<Field label="Provider" required>
			<Select options={providerOptions} bind:value={provider} />
		</Field>
		<Field label="Model" required>
			<Input bind:value={model} placeholder="模型名稱" />
		</Field>
		<Field label="API Key" required={needsApiKey}>
			<Input type="password" autocomplete="off" bind:value={apiKey} />
		</Field>
		<Field label="Base URL" required={needsBaseUrl}>
			<Input bind:value={baseUrl} placeholder={needsBaseUrl ? 'https://…' : '留空使用預設'} />
		</Field>
	</div>
	{#if error}
		<p class="text-danger text-xs">{error}</p>
	{/if}
	<div>
		<Button type="submit" loading={saving} disabled={disabled || !complete}>儲存並啟動</Button>
	</div>
</form>
