<script lang="ts">
import { emit } from '@tauri-apps/api/event'
import {
	Button,
	Character,
	Dialog,
	Field,
	Input,
	Setting,
	TagInput,
	Textarea
} from '@waifu/ui'
import { onMount } from 'svelte'
import {
	activateCharacter,
	createCharacter,
	deactivateCharacter,
	deleteCharacter,
	exportCharacter,
	getCharacter,
	importCharacterCard,
	listCharacterRelationships,
	listCharacters,
	updateCharacter,
	updateCharacterRelationship,
	uploadCharacterAvatar
} from '$lib/backend/http'
import type {
	CharacterBookEntry,
	CharacterCardData,
	CharacterDetail,
	CharacterListItem,
	CharacterRelationship,
	MemoryMode
} from '$lib/backend/types'

type EditorTab =
	| 'basic'
	| 'greetings'
	| 'examples'
	| 'advanced'
	| 'worldinfo'
	| 'relationships'

const editorTabs: { id: EditorTab; label: string }[] = [
	{ id: 'basic', label: '基本' },
	{ id: 'greetings', label: '開場白' },
	{ id: 'examples', label: '範例對話' },
	{ id: 'advanced', label: '進階' },
	{ id: 'worldinfo', label: 'World Info' },
	{ id: 'relationships', label: '關係' }
]

function emptyCard(): CharacterCardData {
	return {
		name: '',
		description: '',
		personality: '',
		scenario: '',
		first_mes: '',
		mes_example: '',
		creator_notes: '',
		system_prompt: '',
		post_history_instructions: '',
		alternate_greetings: [],
		tags: [],
		creator: '',
		character_version: '',
		character_book: null,
		extensions: {}
	}
}

function emptyWorldInfoEntry(): CharacterBookEntry {
	return {
		keys: [],
		secondary_keys: [],
		content: '',
		enabled: true,
		constant: false,
		selective: false,
		insertion_order: 100,
		case_sensitive: false,
		position: 'before_char'
	}
}

async function imageFileToPng(file: File): Promise<Blob> {
	const url = URL.createObjectURL(file)
	try {
		const img = await new Promise<HTMLImageElement>((resolve, reject) => {
			const el = new Image()
			el.onload = () => resolve(el)
			el.onerror = () => reject(new Error('無法讀取圖片'))
			el.src = url
		})
		const canvas = document.createElement('canvas')
		canvas.width = img.naturalWidth
		canvas.height = img.naturalHeight
		const ctx = canvas.getContext('2d')
		if (!ctx) throw new Error('無法建立畫布')
		ctx.drawImage(img, 0, 0)
		return await new Promise<Blob>((resolve, reject) => {
			canvas.toBlob((blob) => {
				if (blob) resolve(blob)
				else reject(new Error('圖片轉換 PNG 失敗'))
			}, 'image/png')
		})
	} finally {
		URL.revokeObjectURL(url)
	}
}

let items = $state<CharacterListItem[]>([])
let loading = $state(false)
let error = $state<string | null>(null)
let notice = $state<string | null>(null)
let searchQuery = $state('')

let dragging = $state(false)
let importing = $state(false)
let importInput = $state<HTMLInputElement | null>(null)
let overwriteQueue = $state<{ file: File; name: string }[]>([])
let overwriteBusy = $state(false)

let deleteTarget = $state<CharacterListItem | null>(null)
let deleting = $state(false)

let editorOpen = $state(false)
let activeTab = $state<EditorTab>('basic')
let editingId = $state<string | null>(null)
let draftCard = $state<CharacterCardData>(emptyCard())
let memoryMode = $state<MemoryMode>('companion')
let savedSnapshot = $state('')
let avatarPreview = $state<string | null>(null)
let pendingAvatarBlob = $state<Blob | null>(null)
let avatarUploading = $state(false)
let avatarInput = $state<HTMLInputElement | null>(null)
let saving = $state(false)
let editorError = $state<string | null>(null)
let discardConfirmOpen = $state(false)

let relationships = $state<CharacterRelationship[]>([])
let relationshipsLoading = $state(false)
let savingRelUserId = $state<string | null>(null)

const filteredItems = $derived.by(() => {
	const q = searchQuery.trim().toLowerCase()
	if (!q) return items
	return items.filter(
		(c) =>
			c.name.toLowerCase().includes(q) ||
			c.tags.some((t) => t.toLowerCase().includes(q))
	)
})

function editorSnapshot() {
	return JSON.stringify({ draftCard, memoryMode })
}

const isDirty = $derived(editorOpen && (editorSnapshot() !== savedSnapshot || pendingAvatarBlob !== null))

const currentOverwrite = $derived(overwriteQueue[0] ?? null)

async function refresh() {
	loading = true
	error = null
	try {
		items = await listCharacters()
	} catch (e) {
		error = String(e)
	} finally {
		loading = false
	}
}

async function onToggleActive(item: CharacterListItem) {
	error = null
	notice = null
	try {
		if (item.active) await deactivateCharacter()
		else await activateCharacter(item.id)
		await emit('active-character-changed')
		await refresh()
	} catch (e) {
		error = String(e)
	}
}

async function onExport(item: CharacterListItem, format: 'png' | 'json') {
	error = null
	try {
		await exportCharacter(item.id, format, `${item.name}.${format}`)
	} catch (e) {
		error = String(e)
	}
}

async function onConfirmDelete() {
	if (!deleteTarget) return
	deleting = true
	error = null
	try {
		await deleteCharacter(deleteTarget.id)
		if (deleteTarget.active) await emit('active-character-changed')
		deleteTarget = null
		await refresh()
	} catch (e) {
		error = String(e)
	} finally {
		deleting = false
	}
}

async function handleImportFiles(fileList: FileList | File[]) {
	const files = Array.from(fileList)
	if (files.length === 0) return
	importing = true
	error = null
	notice = null
	const skipped: { file: File; name: string }[] = []
	let createdCount = 0
	let updatedCount = 0
	try {
		for (const file of files) {
			const res = await importCharacterCard(file, false)
			if (res.status === 'skipped') {
				skipped.push({ file, name: res.name })
			} else if (res.status === 'created') {
				createdCount++
			} else {
				updatedCount++
			}
		}
		if (createdCount > 0 || updatedCount > 0) {
			notice = `已匯入 ${createdCount} 個新角色、更新 ${updatedCount} 個角色`
			await refresh()
		}
		if (skipped.length > 0) {
			overwriteQueue = [...overwriteQueue, ...skipped]
		}
	} catch (e) {
		error = String(e)
	} finally {
		importing = false
	}
}

async function resolveOverwrite(overwrite: boolean) {
	const item = overwriteQueue[0]
	if (!item) return
	if (!overwrite) {
		overwriteQueue = overwriteQueue.slice(1)
		return
	}
	overwriteBusy = true
	error = null
	try {
		await importCharacterCard(item.file, true)
		overwriteQueue = overwriteQueue.slice(1)
		notice = `已覆寫角色「${item.name}」`
		await refresh()
	} catch (e) {
		error = String(e)
	} finally {
		overwriteBusy = false
	}
}

function openCreateEditor() {
	editingId = null
	draftCard = emptyCard()
	memoryMode = 'companion'
	savedSnapshot = editorSnapshot()
	avatarPreview = null
	pendingAvatarBlob = null
	relationships = []
	activeTab = 'basic'
	editorError = null
	editorOpen = true
}

async function openEditEditor(item: CharacterListItem) {
	error = null
	editorError = null
	try {
		const detail = await getCharacter(item.id)
		editingId = detail.id
		draftCard = structuredClone(detail.card)
		memoryMode = detail.memory_mode
		savedSnapshot = editorSnapshot()
		avatarPreview = detail.avatar_url
			? `${detail.avatar_url}?t=${Date.now()}`
			: null
		pendingAvatarBlob = null
		activeTab = 'basic'
		editorOpen = true
		void loadRelationships(detail.id)
	} catch (e) {
		error = String(e)
	}
}

async function loadRelationships(id: string) {
	relationshipsLoading = true
	try {
		relationships = await listCharacterRelationships(id)
	} catch (e) {
		editorError = String(e)
	} finally {
		relationshipsLoading = false
	}
}

function requestCloseEditor() {
	if (isDirty) {
		discardConfirmOpen = true
		return
	}
	closeEditorImmediately()
}

function closeEditorImmediately() {
	discardConfirmOpen = false
	editorOpen = false
	if (pendingAvatarBlob && avatarPreview?.startsWith('blob:')) {
		URL.revokeObjectURL(avatarPreview)
	}
	pendingAvatarBlob = null
}

async function onAvatarPicked(e: Event) {
	const input = e.currentTarget as HTMLInputElement
	const file = input.files?.[0]
	input.value = ''
	if (!file) return
	editorError = null
	avatarUploading = true
	try {
		const pngBlob = await imageFileToPng(file)
		if (editingId) {
			await uploadCharacterAvatar(editingId, pngBlob)
			const detail = await getCharacter(editingId)
			avatarPreview = detail.avatar_url
				? `${detail.avatar_url}?t=${Date.now()}`
				: null
			await refresh()
		} else {
			if (avatarPreview?.startsWith('blob:')) {
				URL.revokeObjectURL(avatarPreview)
			}
			pendingAvatarBlob = pngBlob
			avatarPreview = URL.createObjectURL(pngBlob)
		}
	} catch (err) {
		editorError = String(err)
	} finally {
		avatarUploading = false
	}
}

async function onSaveEditor() {
	editorError = null
	if (!draftCard.name.trim()) {
		editorError = '請輸入角色名稱'
		activeTab = 'basic'
		return
	}
	saving = true
	try {
		let saved: CharacterDetail
		if (editingId) {
			saved = await updateCharacter(editingId, draftCard, memoryMode)
		} else {
			saved = await createCharacter(draftCard)
			editingId = saved.id
			if (saved.memory_mode !== memoryMode) {
				saved = await updateCharacter(saved.id, draftCard, memoryMode)
			}
			if (pendingAvatarBlob) {
				await uploadCharacterAvatar(saved.id, pendingAvatarBlob)
				if (avatarPreview?.startsWith('blob:')) {
					URL.revokeObjectURL(avatarPreview)
				}
				pendingAvatarBlob = null
			}
		}
		await emit('character-updated', saved.id)
		draftCard = structuredClone(saved.card)
		savedSnapshot = editorSnapshot()
		editorOpen = false
		await refresh()
	} catch (e) {
		editorError = String(e)
	} finally {
		saving = false
	}
}

function addAlternateGreeting() {
	draftCard.alternate_greetings = [...draftCard.alternate_greetings, '']
}

function removeAlternateGreeting(index: number) {
	draftCard.alternate_greetings = draftCard.alternate_greetings.filter(
		(_, i) => i !== index
	)
}

function moveAlternateGreeting(index: number, delta: -1 | 1) {
	const nextIndex = index + delta
	if (nextIndex < 0 || nextIndex >= draftCard.alternate_greetings.length) return
	const next = [...draftCard.alternate_greetings]
	;[next[index], next[nextIndex]] = [next[nextIndex], next[index]]
	draftCard.alternate_greetings = next
}

function ensureBook() {
	if (draftCard.character_book === null) {
		draftCard.character_book = { entries: [] }
	}
	return draftCard.character_book
}

function addWorldInfoEntry() {
	const book = ensureBook()
	book.entries = [...book.entries, emptyWorldInfoEntry()]
}

function updateWorldInfoEntry(index: number, entry: CharacterBookEntry) {
	const book = ensureBook()
	book.entries = book.entries.map((item, i) => (i === index ? entry : item))
}

function deleteWorldInfoEntry(index: number) {
	if (draftCard.character_book === null) return
	draftCard.character_book.entries = draftCard.character_book.entries.filter(
		(_, i) => i !== index
	)
}

function setScanDepth(raw: string) {
	const book = ensureBook()
	const trimmed = raw.trim()
	book.scan_depth = trimmed === '' ? undefined : Number(trimmed)
}

async function onSaveRelationship(rel: CharacterRelationship) {
	if (!editingId) return
	savingRelUserId = rel.user_id
	editorError = null
	try {
		const updated = await updateCharacterRelationship(editingId, rel.user_id, {
			display_name: rel.display_name,
			notes: rel.notes
		})
		relationships = relationships.map((r) =>
			r.user_id === updated.user_id ? updated : r
		)
	} catch (e) {
		editorError = String(e)
	} finally {
		savingRelUserId = null
	}
}

onMount(refresh)
</script>

<div
	class="flex flex-col gap-3 rounded-md transition-colors {dragging ? 'ring-primary bg-primary-bloom/40 ring-2' : ''}"
	role="region"
	aria-label="角色管理"
	ondragover={(e) => {
		e.preventDefault()
		dragging = true
	}}
	ondragleave={(e) => {
		if (e.currentTarget === e.target) dragging = false
	}}
	ondrop={(e) => {
		e.preventDefault()
		dragging = false
		if (e.dataTransfer?.files.length) {
			void handleImportFiles(e.dataTransfer.files)
		}
	}}
>
	<div class="flex flex-wrap items-center justify-between gap-2">
		<Input
			size="sm"
			class="min-w-[180px] flex-1"
			bind:value={searchQuery}
			placeholder="搜尋角色名稱或標籤…"
		/>
		<div class="flex shrink-0 items-center gap-2">
			<Button variant="ghost" size="sm" onclick={refresh} disabled={loading}>重新整理</Button>
			<Button
				variant="secondary"
				size="sm"
				disabled={importing}
				onclick={() => importInput?.click()}
			>
				{importing ? '匯入中…' : '匯入角色卡'}
			</Button>
			<Button variant="primary" size="sm" onclick={openCreateEditor}>新增角色</Button>
		</div>
	</div>

	<input
		bind:this={importInput}
		type="file"
		multiple
		accept=".png,.json,.charx,.yaml,.yml"
		class="hidden"
		onchange={(e) => {
			const input = e.currentTarget
			if (input.files?.length) {
				void handleImportFiles(input.files)
				input.value = ''
			}
		}}
	/>

	<p class="text-muted-foreground text-xs">
		支援拖放或選擇多份角色卡（.png / .json / .charx / .yaml / .yml）直接匯入。
	</p>

	{#if error}
		<p class="text-danger text-xs">{error}</p>
	{/if}

	{#if notice}
		<p class="text-primary text-xs">{notice}</p>
	{/if}

	{#if filteredItems.length === 0 && !loading}
		<Setting.Card
			title={items.length === 0 ? '尚未建立任何角色' : '找不到符合條件的角色'}
			icon="icon-[material-symbols--id-card-outline-rounded]"
		/>
	{:else}
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
			{#each filteredItems as item (item.id)}
				<Character.Card
					name={item.name}
					avatarUrl={item.avatar_url}
					tags={item.tags}
					creator={item.creator}
					version={item.character_version}
					descriptionPreview={item.description_preview}
					active={item.active}
					onToggleActive={() => void onToggleActive(item)}
					onEdit={() => void openEditEditor(item)}
					onExportPng={() => void onExport(item, 'png')}
					onExportJson={() => void onExport(item, 'json')}
					onDelete={() => (deleteTarget = item)}
				/>
			{/each}
		</div>
	{/if}
</div>

<Dialog
	open={editorOpen}
	onOpenChange={(open) => {
		if (!open) requestCloseEditor()
	}}
	title={editingId ? `編輯角色：${draftCard.name}` : '新增角色'}
	size="lg"
>
	<div class="flex flex-col gap-3">
		<div class="border-border flex flex-wrap gap-1 border-b pb-2">
			{#each editorTabs as tab (tab.id)}
				<button
					type="button"
					onclick={() => (activeTab = tab.id)}
					class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors {activeTab === tab.id
						? 'bg-primary-bloom text-primary'
						: 'text-muted-foreground hover:bg-elevated hover:text-foreground'}"
				>
					{tab.label}
				</button>
			{/each}
		</div>

		<div class="char-editor-scroll flex max-h-[calc(100vh-250px)] flex-col gap-3 overflow-y-scroll pr-2">
			{#if activeTab === 'basic'}
				<div class="flex items-center gap-4">
					<button
						type="button"
						class="bg-elevated border-border hover:border-primary relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-md border transition-colors"
						disabled={avatarUploading}
						onclick={() => avatarInput?.click()}
						title="點擊更換頭像"
					>
						{#if avatarPreview}
							<img src={avatarPreview} alt="角色頭像" class="h-full w-full object-cover" />
						{:else}
							<span class="icon-[material-symbols--person-outline-rounded] text-muted-foreground h-9 w-9"></span>
						{/if}
					</button>
					<div class="flex flex-col gap-1">
						<Button
							variant="secondary"
							size="sm"
							disabled={avatarUploading}
							onclick={() => avatarInput?.click()}
						>
							{avatarUploading ? '上傳中…' : '更換頭像'}
						</Button>
						<p class="text-muted-foreground text-xs">任何圖片格式都會自動轉成 PNG 上傳</p>
					</div>
					<input
						bind:this={avatarInput}
						type="file"
						accept="image/*"
						class="hidden"
						onchange={onAvatarPicked}
					/>
				</div>

				<Field label="名稱" required>
					<Input bind:value={draftCard.name} placeholder="輸入角色名稱" />
				</Field>

				<Character.MemoryMode bind:value={memoryMode} />

				<Field label="描述 (description)">
					<Textarea bind:value={draftCard.description} rows={4} class="overflow-y-auto" placeholder="外貌、背景與設定…" />
				</Field>

				<Field label="個性 (personality)">
					<Textarea bind:value={draftCard.personality} rows={3} class="overflow-y-auto" placeholder="性格特徵、說話風格…" />
				</Field>

				<Field label="情境 (scenario)">
					<Textarea bind:value={draftCard.scenario} rows={3} class="overflow-y-auto" placeholder="角色與使用者互動的場景背景…" />
				</Field>
			{:else if activeTab === 'greetings'}
				<Field label="主要開場白 (first_mes)" hint="可使用 {'{{char}}'} 與 {'{{user}}'} 巨集">
					<Textarea bind:value={draftCard.first_mes} rows={5} class="overflow-y-auto" placeholder="輸入角色的第一句開場白…" />
				</Field>

				<div class="flex items-center justify-between pt-1">
					<span class="text-foreground text-xs font-medium">
						備用開場白（{draftCard.alternate_greetings.length}）
					</span>
					<Button variant="secondary" size="sm" onclick={addAlternateGreeting}>新增備用開場白</Button>
				</div>

				{#each draftCard.alternate_greetings as _, i (i)}
					<div class="border-border bg-canvas/60 flex flex-col gap-2 rounded-md border p-2.5">
						<div class="flex items-center justify-between">
							<span class="text-muted-foreground text-xs font-medium">備用 #{i + 1}</span>
							<div class="flex items-center gap-1">
								<Button
									variant="ghost"
									size="sm"
									disabled={i === 0}
									onclick={() => moveAlternateGreeting(i, -1)}
									title="上移"
								>
									上移
								</Button>
								<Button
									variant="ghost"
									size="sm"
									disabled={i === draftCard.alternate_greetings.length - 1}
									onclick={() => moveAlternateGreeting(i, 1)}
									title="下移"
								>
									下移
								</Button>
								<Button variant="danger" size="sm" onclick={() => removeAlternateGreeting(i)}>
									刪除
								</Button>
							</div>
						</div>
						<Textarea
							bind:value={draftCard.alternate_greetings[i]}
							rows={3}
							class="overflow-y-auto"
							placeholder="輸入備用開場白…"
						/>
					</div>
				{/each}
			{:else if activeTab === 'examples'}
				<Field
					label="範例對話 (mes_example)"
					hint="以 <START> 分段，並使用 {'{{char}}'} 與 {'{{user}}'} 巨集表示角色與使用者。"
				>
					<Textarea
						bind:value={draftCard.mes_example}
						rows={12}
						class="overflow-y-auto font-mono text-xs"
						placeholder={'<START>\n{{user}}: 你好！\n{{char}}: 嗨，今天過得好嗎？'}
					/>
				</Field>
			{:else if activeTab === 'advanced'}
				<Field label="系統提示詞 (system_prompt)">
					<Textarea bind:value={draftCard.system_prompt} rows={4} class="overflow-y-auto" />
				</Field>

				<Field label="歷史後指示 (post_history_instructions)">
					<Textarea bind:value={draftCard.post_history_instructions} rows={3} class="overflow-y-auto" />
				</Field>

				<Field label="作者備註 (creator_notes)">
					<Textarea bind:value={draftCard.creator_notes} rows={3} class="overflow-y-auto" />
				</Field>

				<Field label="標籤 (tags)">
					<TagInput bind:value={draftCard.tags} placeholder="輸入標籤按 Enter" />
				</Field>

				<div class="grid grid-cols-2 gap-3">
					<Field label="作者 (creator)">
						<Input bind:value={draftCard.creator} placeholder="作者名稱" />
					</Field>

					<Field label="版本 (character_version)">
						<Input bind:value={draftCard.character_version} placeholder="1.0" />
					</Field>
				</div>
			{:else if activeTab === 'worldinfo'}
				<div class="flex items-end justify-between gap-3">
					<Field label="掃描深度 (scan_depth)" class="w-48">
						<Input
							size="sm"
							type="number"
							min="0"
							value={draftCard.character_book?.scan_depth ?? ''}
							placeholder="預設"
							oninput={(e) => setScanDepth(e.currentTarget.value)}
						/>
					</Field>
					<Button variant="secondary" size="sm" onclick={addWorldInfoEntry}>新增條目</Button>
				</div>

				{#if !draftCard.character_book || draftCard.character_book.entries.length === 0}
					<p class="text-muted-foreground text-xs">尚無 World Info 條目</p>
				{:else}
					<div class="flex flex-col gap-2.5">
						{#each draftCard.character_book.entries as entry, i (entry.id ?? i)}
							<Character.WorldInfoEntryRow
								{entry}
								onChange={(next) => updateWorldInfoEntry(i, next)}
								onDelete={() => deleteWorldInfoEntry(i)}
							/>
						{/each}
					</div>
				{/if}
			{:else}
				{#if !editingId}
					<p class="text-muted-foreground text-xs">請先儲存角色後再管理關係。</p>
				{:else if relationshipsLoading}
					<p class="text-muted-foreground text-xs">載入中…</p>
				{:else if relationships.length === 0}
					<p class="text-muted-foreground text-xs">尚無任何使用者關係紀錄。</p>
				{:else}
					<div class="flex flex-col gap-2.5">
						{#each relationships as rel, i (rel.user_id)}
							<div class="border-border bg-canvas/60 flex flex-col gap-2 rounded-md border p-3">
								<div class="flex items-center justify-between gap-2">
									<span class="text-muted-foreground font-mono text-xs">{rel.user_id}</span>
									<Button
										variant="primary"
										size="sm"
										disabled={savingRelUserId === rel.user_id}
										onclick={() => void onSaveRelationship(rel)}
									>
										{savingRelUserId === rel.user_id ? '儲存中…' : '儲存關係'}
									</Button>
								</div>
								<Field label="顯示名稱">
									<Input size="sm" bind:value={relationships[i].display_name} />
								</Field>
								<Field label="關係備註 (notes)">
									<Textarea rows={3} bind:value={relationships[i].notes} class="overflow-y-auto" />
								</Field>
							</div>
						{/each}
					</div>
				{/if}
			{/if}
		</div>

		{#if editorError}
			<p class="text-danger text-xs">{editorError}</p>
		{/if}
	</div>

	{#snippet footer()}
		<Button variant="ghost" onclick={requestCloseEditor} disabled={saving}>取消</Button>
		<Button variant="primary" onclick={onSaveEditor} disabled={saving}>
			{saving ? '儲存中…' : '儲存'}
		</Button>
	{/snippet}
</Dialog>

<Dialog
	open={deleteTarget !== null}
	onOpenChange={(open) => {
		if (!open) deleteTarget = null
	}}
	title="確認刪除角色"
	size="sm"
>
	{#if deleteTarget}
		<p class="text-muted-foreground text-sm">
			確定要刪除角色「{deleteTarget.name}」嗎？此操作無法復原。
		</p>
	{/if}

	{#snippet footer()}
		<Button variant="ghost" onclick={() => (deleteTarget = null)} disabled={deleting}>取消</Button>
		<Button variant="danger" onclick={onConfirmDelete} disabled={deleting}>
			{deleting ? '刪除中…' : '刪除'}
		</Button>
	{/snippet}
</Dialog>

<Dialog
	open={currentOverwrite !== null}
	onOpenChange={(open) => {
		if (!open) void resolveOverwrite(false)
	}}
	title="角色已存在"
	size="sm"
>
	{#if currentOverwrite}
		<p class="text-muted-foreground text-sm">
			同名角色「{currentOverwrite.name}」已存在，是否覆寫？
		</p>
	{/if}

	{#snippet footer()}
		<Button variant="ghost" onclick={() => void resolveOverwrite(false)} disabled={overwriteBusy}>
			略過
		</Button>
		<Button variant="primary" onclick={() => void resolveOverwrite(true)} disabled={overwriteBusy}>
			{overwriteBusy ? '覆寫中…' : '覆寫'}
		</Button>
	{/snippet}
</Dialog>

<Dialog bind:open={discardConfirmOpen} title="放棄未儲存變更？" size="sm">
	<p class="text-muted-foreground text-sm">角色編輯內容尚未儲存，確定要關閉並放棄變更嗎？</p>

	{#snippet footer()}
		<Button variant="ghost" onclick={() => (discardConfirmOpen = false)}>繼續編輯</Button>
		<Button variant="danger" onclick={closeEditorImmediately}>放棄變更</Button>
	{/snippet}
</Dialog>

<style>
	.char-editor-scroll {
		scrollbar-gutter: stable;
	}

	.char-editor-scroll::-webkit-scrollbar {
		width: 8px;
	}

	.char-editor-scroll::-webkit-scrollbar-track {
		background: color-mix(in srgb, var(--color-elevated) 60%, transparent);
		border-radius: 9999px;
	}

	.char-editor-scroll::-webkit-scrollbar-thumb {
		background: var(--color-border-hover);
		border-radius: 9999px;
	}

	.char-editor-scroll::-webkit-scrollbar-thumb:hover {
		background: var(--color-muted-foreground);
	}
</style>
