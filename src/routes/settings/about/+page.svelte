<script lang="ts">
import { getVersion } from '@tauri-apps/api/app'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { Button, Setting } from '@waifu/ui'
import { onMount } from 'svelte'
import UpdateCard from '$lib/UpdateCard.svelte'

let version = $state('')
let checking = $state(false)
let message = $state('')
let update = $state.raw<Update | null>(null)

async function checkUpdate() {
	checking = true
	message = ''
	try {
		update = await check()
		if (!update) message = '已是最新版本'
	} catch (e) {
		message = `檢查更新失敗：${e}`
	} finally {
		checking = false
	}
}

onMount(async () => {
	version = await getVersion()
})
</script>

<div class="flex flex-col gap-3">
	<Setting.Card
		title="Yori AI"
		description={version && `版本 ${version}`}
		icon="icon-[material-symbols--info-outline-rounded]"
	>
		{#snippet control()}
			<Button variant="ghost" onclick={checkUpdate} disabled={checking}>
				{checking ? '檢查中…' : '檢查更新'}
			</Button>
		{/snippet}
		{#if message}
			<p class="text-muted-foreground text-xs">{message}</p>
		{/if}
	</Setting.Card>
	{#if update}
		<UpdateCard {update} onDismiss={() => (update = null)} />
	{/if}
</div>
