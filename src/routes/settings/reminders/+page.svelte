<script lang="ts">
import {
	Badge,
	Button,
	Dialog,
	Field,
	Input,
	Select,
	Setting,
	Textarea
} from '@waifu/ui'
import { onMount } from 'svelte'
import {
	createReminder,
	deleteReminder,
	listReminders,
	setReminderEnabled,
	updateReminder
} from '$lib/backend/http'
import type {
	ReminderItem,
	ReminderKind,
	ReminderPayload
} from '$lib/backend/types'

type Repeat = 'once' | 'daily' | 'every' | 'cron'

const DAILY = /^(\d{1,2}) (\d{1,2}) \* \* \*$/

const repeatOptions = [
	{ value: 'once', label: '只提醒一次' },
	{ value: 'daily', label: '每天' },
	{ value: 'every', label: '每隔一段時間' },
	{ value: 'cron', label: '自訂（cron 表示式）' }
]

const kindOptions = [
	{ value: 'reminder', label: '提醒我' },
	{ value: 'llm', label: '請角色做一件事' }
]

let items = $state<ReminderItem[]>([])
let loading = $state(true)
let error = $state<string | null>(null)

let dialogOpen = $state(false)
let editing = $state<ReminderItem | null>(null)
let form = $state(emptyForm())
let formError = $state<string | null>(null)
let submitting = $state(false)

function emptyForm() {
	return {
		name: '',
		kind: 'reminder' as ReminderKind,
		command: '',
		repeat: 'once' as Repeat,
		at: '',
		time: '09:00',
		every: '1h',
		cron: ''
	}
}

function toLocalInput(iso: string): string {
	const date = new Date(iso)
	return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
		.toISOString()
		.slice(0, 16)
}

function dailyTime(item: ReminderItem): string | null {
	const match = item.schedule_type === 'cron' && DAILY.exec(item.schedule)
	return match
		? `${match[2].padStart(2, '0')}:${match[1].padStart(2, '0')}`
		: null
}

function describe(item: ReminderItem): string {
	const time = dailyTime(item)
	if (time) return `每天 ${time}`
	if (item.schedule_type === 'at')
		return new Date(item.schedule).toLocaleString()
	if (item.schedule_type === 'every') return `每隔 ${item.schedule}`
	return `cron：${item.schedule}`
}

function nextRun(item: ReminderItem): string {
	return item.next_run_at && item.schedule_type !== 'at'
		? `；下次 ${new Date(item.next_run_at).toLocaleString()}`
		: ''
}

function openCreate() {
	editing = null
	form = emptyForm()
	formError = null
	dialogOpen = true
}

function openEdit(item: ReminderItem) {
	const time = dailyTime(item)
	editing = item
	form = { ...emptyForm(), name: item.name, command: item.command }
	form.kind = item.kind as ReminderKind
	if (time) {
		form.repeat = 'daily'
		form.time = time
	} else if (item.schedule_type === 'at') {
		form.repeat = 'once'
		form.at = toLocalInput(item.schedule)
	} else {
		form.repeat = item.schedule_type
		form[item.schedule_type] = item.schedule
	}
	formError = null
	dialogOpen = true
}

function buildSchedule(): Pick<
	ReminderPayload,
	'schedule_type' | 'schedule'
> | null {
	if (form.repeat === 'once') {
		if (!form.at || new Date(form.at) <= new Date()) {
			formError = '請選擇未來的時間'
			return null
		}
		return { schedule_type: 'at', schedule: new Date(form.at).toISOString() }
	}
	if (form.repeat === 'daily') {
		if (!form.time) {
			formError = '請選擇時間'
			return null
		}
		const [hour, minute] = form.time.split(':').map(Number)
		return { schedule_type: 'cron', schedule: `${minute} ${hour} * * *` }
	}
	const schedule = form[form.repeat].trim()
	if (!schedule) {
		formError = '請輸入重複方式'
		return null
	}
	return { schedule_type: form.repeat, schedule }
}

async function refresh() {
	loading = true
	error = null
	try {
		items = await listReminders()
	} catch (e) {
		error = String(e)
	} finally {
		loading = false
	}
}

async function submit() {
	formError = null
	const name = form.name.trim()
	const command = form.command.trim()
	if (!name || !command) {
		formError = '請輸入名稱和內容'
		return
	}
	const schedule = buildSchedule()
	if (!schedule) return

	const payload: ReminderPayload = {
		kind: form.kind,
		command,
		...schedule,
		timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
	}
	submitting = true
	try {
		if (editing) await updateReminder(editing.id, payload)
		else await createReminder({ name, ...payload })
		dialogOpen = false
		await refresh()
	} catch (e) {
		formError = String(e)
	} finally {
		submitting = false
	}
}

async function run(action: () => Promise<unknown>) {
	try {
		await action()
		await refresh()
	} catch (e) {
		error = String(e)
	}
}

function isExpired(item: ReminderItem): boolean {
	return item.schedule_type === 'at' && new Date(item.schedule) <= new Date()
}

function remove(item: ReminderItem) {
	if (!confirm(`確認刪除「${item.name}」？`)) return
	run(() => deleteReminder(item.id))
}

onMount(refresh)
</script>

<div class="flex flex-col gap-3">
	<div class="flex items-center justify-between">
		<p class="text-muted-foreground text-xs">
			時間到了由角色提醒你；也可以直接在聊天中請角色設定
		</p>
		<div class="flex gap-2">
			<Button variant="ghost" onclick={refresh} disabled={loading}>重新整理</Button>
			<Button variant="primary" onclick={openCreate}>新增提醒</Button>
		</div>
	</div>

	{#if error}
		<p class="text-danger text-xs">{error}</p>
	{/if}
	{#if loading && items.length === 0}
		<p class="text-muted-foreground text-xs">載入中…</p>
	{:else if items.length === 0 && !error}
		<Setting.Card title="還沒有任何提醒" icon="icon-[material-symbols--alarm-outline-rounded]" />
	{/if}

	{#each items as item (item.id)}
		<Setting.Card
			title={item.name}
			description={`${describe(item)}${nextRun(item)}`}
			icon="icon-[material-symbols--alarm-outline-rounded]"
		>
			{#snippet control()}
				<div class="flex items-center gap-2">
					<Badge variant={item.enabled ? 'primary' : 'muted'}>
						{item.enabled ? '啟用' : isExpired(item) ? '已結束' : '停用'}
					</Badge>
					{#if item.kind !== 'shell'}
						<Button variant="ghost" onclick={() => openEdit(item)}>編輯</Button>
					{/if}
					{#if item.enabled}
						<Button variant="ghost" onclick={() => run(() => setReminderEnabled(item.id, false))}>
							停用
						</Button>
					{:else if item.kind !== 'shell' && !isExpired(item)}
						<Button variant="ghost" onclick={() => run(() => setReminderEnabled(item.id, true))}>
							啟用
						</Button>
					{/if}
					<Button variant="danger" onclick={() => remove(item)}>刪除</Button>
				</div>
			{/snippet}
			<p class="text-muted-foreground text-xs whitespace-pre-wrap">{item.command}</p>
			{#if item.kind === 'shell'}
				<p class="text-muted-foreground text-xs">
					這是電腦指令排程，只能用 waifu cron 指令修改或啟用
				</p>
			{/if}
		</Setting.Card>
	{/each}
</div>

<Dialog bind:open={dialogOpen} title={editing ? '編輯提醒' : '新增提醒'} size="md">
	<div class="flex flex-col gap-3">
		<Field label="名稱" hint={editing ? '建立後不能改名' : undefined} required>
			<Input bind:value={form.name} placeholder="喝水" disabled={editing !== null} />
		</Field>
		<Field label="類型" required>
			<Select
				options={kindOptions}
				bind:value={form.kind}
				onValueChange={(value) => (form.kind = value as ReminderKind)}
			/>
		</Field>
		<Field label="內容" required>
			<Textarea bind:value={form.command} rows={3} placeholder="該起來喝水了" />
		</Field>
		<Field label="重複" required>
			<Select
				options={repeatOptions}
				bind:value={form.repeat}
				onValueChange={(value) => (form.repeat = value as Repeat)}
			/>
		</Field>
		{#if form.repeat === 'once'}
			<Field label="時間" required>
				<Input type="datetime-local" bind:value={form.at} />
			</Field>
		{:else if form.repeat === 'daily'}
			<Field label="時間" required>
				<Input type="time" bind:value={form.time} />
			</Field>
		{:else if form.repeat === 'every'}
			<Field label="間隔" hint="例如 30m（分）、2h（時）、1d（天）、1h30m" required>
				<Input bind:value={form.every} />
			</Field>
		{:else}
			<Field label="cron 表示式" hint="分 時 日 月 星期，例如 0 9 * * 1-5 是平日早上 9 點" required>
				<Input bind:value={form.cron} placeholder="0 9 * * 1-5" />
			</Field>
		{/if}
		{#if formError}
			<p class="text-danger text-xs">{formError}</p>
		{/if}
	</div>

	{#snippet footer()}
		<Button variant="ghost" onclick={() => (dialogOpen = false)} disabled={submitting}>取消</Button>
		<Button variant="primary" onclick={submit} disabled={submitting}>
			{submitting ? '儲存中…' : '儲存'}
		</Button>
	{/snippet}
</Dialog>
