<script lang="ts">
import { relaunch } from '@tauri-apps/plugin-process'
import type { Update } from '@tauri-apps/plugin-updater'
import { Button } from '@waifu/ui'

interface Props {
	update: Update
	onDismiss: () => void
}

let { update, onDismiss }: Props = $props()

let installing = $state(false)
let percent = $state<number | null>(null)
let error = $state('')

async function install() {
	installing = true
	error = ''
	let total = 0
	let received = 0
	try {
		await update.downloadAndInstall((event) => {
			if (event.event === 'Started') total = event.data.contentLength ?? 0
			else if (event.event === 'Progress') {
				received += event.data.chunkLength
				if (total) percent = Math.round((received / total) * 100)
			}
		})
		await relaunch()
	} catch (e) {
		error = `更新失敗：${e}`
		installing = false
		percent = null
	}
}
</script>

<div class="bg-canvas text-foreground flex flex-col gap-3 rounded-lg border p-4 shadow-lg">
	<div class="flex items-center gap-3">
		<span class="icon-[material-symbols--deployed-code-update-outline-rounded] text-primary h-6 w-6 shrink-0"></span>
		<div>
			<p class="text-sm font-semibold">Yori {update.version} 推出了</p>
			<p class="text-muted-foreground text-xs">
				目前是 {update.currentVersion}，更新時會重新啟動
			</p>
		</div>
	</div>
	{#if error}
		<p class="text-danger text-xs">{error}</p>
	{/if}
	<div class="flex justify-end gap-2">
		<Button variant="ghost" onclick={onDismiss} disabled={installing}>稍後</Button>
		<Button variant="primary" onclick={install} disabled={installing}>
			{installing ? `更新中… ${percent === null ? '' : `${percent}%`}` : '更新'}
		</Button>
	</div>
</div>
