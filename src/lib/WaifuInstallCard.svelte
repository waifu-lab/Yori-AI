<script module lang="ts">
import { isBackendConnected } from '$lib/backend/ws'
import { getWaifuStatus } from '$lib/commands'

const DISMISSED_KEY = 'waifu-install-dismissed'

export async function shouldOfferInstall(): Promise<boolean> {
	if (localStorage.getItem(DISMISSED_KEY)) return false
	const status = await getWaifuStatus()
	return !status.installed && !status.external && !(await isBackendConnected())
}
</script>

<script lang="ts">
import { Button } from '@waifu/ui'
import { openSettingsWindow } from '$lib/commands'

interface Props {
	onDismiss: () => void
}

let { onDismiss }: Props = $props()

function dismiss() {
	localStorage.setItem(DISMISSED_KEY, '1')
	onDismiss()
}

async function open() {
	await openSettingsWindow('/settings/waifu')
	onDismiss()
}
</script>

<div class="bg-canvas text-foreground flex flex-col gap-3 rounded-lg border p-4 shadow-lg">
	<div class="flex items-center gap-3">
		<span class="icon-[material-symbols--dns-outline] text-primary h-6 w-6 shrink-0"></span>
		<div>
			<p class="text-sm font-semibold">還沒有安裝 waifu</p>
			<p class="text-muted-foreground text-xs">Yori 需要它才能對話，可以直接在設定裡安裝</p>
		</div>
	</div>
	<div class="flex justify-end gap-2">
		<Button variant="ghost" onclick={dismiss}>不再提醒</Button>
		<Button variant="primary" onclick={open}>前往安裝</Button>
	</div>
</div>
