<script lang="ts">
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { Badge, Button, Dialog, Setting, Switch } from '@waifu/ui'
import { onDestroy, onMount } from 'svelte'
import { onConnected, onDisconnected } from '$lib/backend/ws'
import {
	getWaifuLogs,
	getWaifuNewerVersion,
	getWaifuStatus,
	installWaifu,
	setWaifuAutostart,
	startWaifu,
	stopWaifu,
	uninstallWaifu,
	updateWaifu,
	type WaifuState,
	type WaifuStatus
} from '$lib/commands'
import SetupForm from './SetupForm.svelte'

const MAX_LOG_LINES = 500

type Action =
	| 'install'
	| 'setup'
	| 'start'
	| 'restart'
	| 'check'
	| 'update'
	| 'uninstall'

let status = $state<WaifuStatus | null>(null)
let action = $state<Action | null>(null)
let stopping = $state(false)
let error = $state('')
let updateMessage = $state('')
let newerVersion = $state<string | null>(null)
let confirmUninstall = $state(false)
let logs = $state<string[]>([])
let logEl = $state<HTMLDivElement | null>(null)

const stateBadge = $derived.by(
	(): { label: string; variant: 'primary' | 'danger' | 'muted' } | null => {
		if (!status) return null
		if (status.external) return { label: '執行中', variant: 'primary' }
		if (!status.installed) return { label: '未安裝', variant: 'muted' }
		if (status.state === 'running')
			return { label: '執行中', variant: 'primary' }
		if (status.state === 'starting')
			return { label: '啟動中', variant: 'muted' }
		if (status.state === 'failed')
			return { label: '異常結束', variant: 'danger' }
		return { label: '已停止', variant: 'muted' }
	}
)

const description = $derived.by(() => {
	if (!status) return ''
	if (status.external) return '由其他程式啟動，Yori 不會控制它'
	if (!status.installed)
		return 'Yori 的對話、記憶與語音都由 waifu 提供，需要先安裝'
	if (!status.version) return '無法取得版本，安裝可能已損壞，可以重新安裝'
	return `版本 ${status.version}`
})

$effect(() => {
	if (logs.length && logEl) logEl.scrollTop = logEl.scrollHeight
})

async function refresh() {
	status = await getWaifuStatus()
}

async function run(name: Action, task: () => Promise<void>) {
	action = name
	error = ''
	try {
		await task()
	} catch (e) {
		error = String(e)
	} finally {
		action = null
		await refresh()
	}
}

const install = () => run('install', installWaifu)
const start = () => run('start', startWaifu)
const setupDone = () => run('setup', startWaifu)

const restart = () =>
	run('restart', async () => {
		await stopWaifu()
		await startWaifu()
	})

async function stop() {
	stopping = true
	await stopWaifu()
	stopping = false
	await refresh()
}

const checkUpdate = () =>
	run('check', async () => {
		updateMessage = ''
		newerVersion = await getWaifuNewerVersion()
		if (!newerVersion) updateMessage = '已是最新版本'
	})

const update = () =>
	run('update', async () => {
		await updateWaifu()
		newerVersion = null
		updateMessage = '更新完成'
	})

function uninstall() {
	confirmUninstall = false
	void run('uninstall', uninstallWaifu)
}

async function setAutostart(enabled: boolean) {
	try {
		await setWaifuAutostart(enabled)
	} catch (e) {
		error = String(e)
	}
	await refresh()
}

let unlisten: UnlistenFn[] = []

onMount(async () => {
	unlisten = await Promise.all([
		listen<WaifuState>('waifu-state', (e) => {
			if (status) status.state = e.payload
			void refresh()
		}),
		onConnected(() => void refresh()),
		onDisconnected(() => void refresh()),
		listen<string>('waifu-log', (e) => {
			logs = [...logs, e.payload].slice(-MAX_LOG_LINES)
		})
	])
	logs = await getWaifuLogs()
	await refresh()
})

onDestroy(() => {
	for (const off of unlisten) off()
})
</script>

<svelte:window onfocus={refresh} />

<div class="flex flex-col gap-3">
	{#if error}
		<p class="text-danger text-xs">{error}</p>
	{/if}

	<Setting.Card title="Waifu 後端" {description} icon="icon-[material-symbols--dns-outline]">
		{#snippet control()}
			<div class="flex items-center gap-2">
				{#if stateBadge}
					<Badge variant={stateBadge.variant}>{stateBadge.label}</Badge>
				{/if}
				{#if status && !status.external}
					{#if !status.installed || !status.version}
						<Button onclick={install} loading={action === 'install'} disabled={action !== null}>
							{status.installed ? '重新安裝' : '安裝'}
						</Button>
					{:else if status.state === 'running' || status.state === 'starting'}
						{#if status.state === 'running'}
							<Button variant="ghost" onclick={restart} loading={action === 'restart'} disabled={action !== null}>
								重新啟動
							</Button>
						{/if}
						<Button variant="secondary" onclick={stop} loading={stopping}>停止</Button>
					{:else if status.configured}
						{#if status.state === 'failed'}
							<Button variant="ghost" onclick={install} loading={action === 'install'} disabled={action !== null}>
								重新安裝
							</Button>
						{/if}
						<Button onclick={start} loading={action === 'start'} disabled={action !== null}>啟動</Button>
					{/if}
				{/if}
			</div>
		{/snippet}
		{#if action === 'install'}
			<p class="text-muted-foreground text-xs">正在下載並安裝，第一次可能需要幾分鐘，進度請看下方記錄</p>
		{/if}
	</Setting.Card>

	{#if status?.installed && !status.configured && !status.external}
		<Setting.Card
			title="首次設定"
			description="選擇要使用的 AI 模型，之後可以在「AI 模型」頁修改"
			icon="icon-[material-symbols--smart-toy-outline-rounded]"
		>
			<SetupForm disabled={action !== null} onDone={setupDone} />
		</Setting.Card>
	{/if}

	{#if status?.installed}
		<Setting.Card
			title="隨 Yori 啟動"
			description="開啟 Yori 時自動啟動 waifu；由 Yori 啟動的 waifu 會跟著 Yori 一起關閉"
			icon="icon-[material-symbols--rocket-launch-outline-rounded]"
		>
			{#snippet control()}
				<Switch checked={status?.autostart} onCheckedChange={setAutostart} />
			{/snippet}
		</Setting.Card>

		{#if status.version}
			<Setting.Card
				title="更新"
				description={newerVersion
					? `waifu ${newerVersion} 推出了，更新時會重新啟動 waifu`
					: '檢查 waifu 是否有新版本'}
				icon="icon-[material-symbols--deployed-code-update-outline-rounded]"
			>
				{#snippet control()}
					{#if newerVersion}
						<Button onclick={update} loading={action === 'update'} disabled={action !== null}>更新</Button>
					{:else}
						<Button variant="ghost" onclick={checkUpdate} loading={action === 'check'} disabled={action !== null}>
							檢查更新
						</Button>
					{/if}
				{/snippet}
				{#if updateMessage}
					<p class="text-muted-foreground text-xs">{updateMessage}</p>
				{/if}
			</Setting.Card>
		{/if}
	{/if}

	<Setting.Card
		title="記錄"
		description="安裝過程與 waifu 的輸出（最多 {MAX_LOG_LINES} 行）"
		icon="icon-[material-symbols--terminal-rounded]"
	>
		<div
			bind:this={logEl}
			class="bg-surface-raised h-56 overflow-auto rounded-md p-2 font-mono text-xs leading-5 whitespace-pre select-text"
		>
			{#if logs.length === 0}
				<p class="text-muted-foreground">還沒有記錄</p>
			{:else}
				{logs.join('\n')}
			{/if}
		</div>
	</Setting.Card>

	{#if status?.installed}
		<Setting.Card
			variant="danger"
			title="解除安裝"
			description="移除 waifu 程式，保留設定、對話與記憶"
			icon="icon-[material-symbols--delete-outline-rounded]"
		>
			{#snippet control()}
				<Button
					variant="danger"
					onclick={() => (confirmUninstall = true)}
					loading={action === 'uninstall'}
					disabled={action !== null}
				>
					解除安裝
				</Button>
			{/snippet}
		</Setting.Card>
	{/if}
</div>

<Dialog bind:open={confirmUninstall} title="解除安裝 waifu？" size="sm">
	終端機的 <code>waifu</code> 指令也會一起移除。設定、對話與記憶會保留，重新安裝後可以繼續使用。
	{#snippet footer()}
		<Button variant="ghost" onclick={() => (confirmUninstall = false)}>取消</Button>
		<Button variant="danger" onclick={uninstall}>解除安裝</Button>
	{/snippet}
</Dialog>
