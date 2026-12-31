import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import axios from 'axios'

import type {
	AdminState,
	AgentItem,
	AgentPayload,
	ApprovalItem,
	Attachment,
	CharacterCardData,
	CharacterDetail,
	CharacterImportResult,
	CharacterListItem,
	CharacterRelationship,
	ConfigSetResult,
	ConfigUpdate,
	ConversationItem,
	EventMessage,
	GatewayRuntimeConfig,
	MemoryConflict,
	MemoryFactHistoryEntry,
	MemoryFactsResponse,
	MemoryInfo,
	MemoryMode,
	MoodState,
	PluginItem,
	ReminderItem,
	ReminderPayload,
	StatusData,
	ToolCallAuditItem,
	ToolInfo,
	WaifuConfig,
	WorkerStatus
} from './types'

export type { Attachment, ConversationItem, PluginItem }

function toHttpBase(wsUrl: string): string {
	const trimmed = wsUrl.replace(/\/ws\/?$/, '').replace(/\/$/, '')
	return trimmed.startsWith('wss://')
		? trimmed.replace('wss://', 'https://')
		: trimmed.replace('ws://', 'http://')
}

let _httpBase: string | null = null

let watchingBackendUrl = false
function watchBackendUrl() {
	if (watchingBackendUrl) return
	watchingBackendUrl = true
	void listen('backend-url-changed', () => {
		_httpBase = null
		void getHttpBase()
	})
}

async function getHttpBase(): Promise<string> {
	if (!_httpBase) {
		watchBackendUrl()
		const wsUrl = await invoke<string>('backend_get_url')
		_httpBase = toHttpBase(wsUrl)
	}
	return _httpBase
}

export function resolveAttachmentUrl(url: string | undefined): string {
	if (!url) return ''
	if (/^(?:https?:|data:|blob:)/i.test(url)) return url
	if (!_httpBase) return url
	return url.startsWith('/') ? `${_httpBase}${url}` : `${_httpBase}/${url}`
}

export interface HistoryMessage {
	id: string
	role: 'user' | 'assistant' | 'tool'
	content: string
	parts?: unknown[]
	created_at?: string
	[key: string]: unknown
}

export interface StreamChatCallbacks {
	onChunk: (content: string) => void
	onDone: (content: string, conversationId?: string) => void
	onError: (code: string, message: string) => void
	onEvent?: (event: EventMessage) => void
}

export async function listConversations(
	limit = 20,
	q?: string,
	character?: string
): Promise<ConversationItem[]> {
	const base = await getHttpBase()
	const params = new URLSearchParams({ limit: String(limit) })
	if (q) params.set('q', q)
	if (character !== undefined) params.set('character', character)
	const res = await fetch(`${base}/conversations/?${params}`)
	if (!res.ok) throw new Error(`HTTP ${res.status}`)
	return res.json()
}

export async function getConversationMessages(
	id: string,
	limit = 100
): Promise<HistoryMessage[]> {
	const base = await getHttpBase()
	const res = await fetch(`${base}/conversations/${id}/messages?limit=${limit}`)
	if (!res.ok) throw new Error(`HTTP ${res.status}`)
	return res.json()
}

/** 以 code point 計算（對齊後端 Python 字串長度）丟棄尾端 n 個字元 */
export function dropTail(text: string, n: number): string {
	if (!n || n <= 0) return text
	const chars = Array.from(text)
	return chars.slice(0, Math.max(0, chars.length - n)).join('')
}

function parseSseLines(
	text: string,
	buf: { value: string },
	accumulatedContent: { value: string },
	doneSignalled: { value: boolean },
	callbacks: StreamChatCallbacks
) {
	buf.value += text

	const lines = buf.value.split('\n')
	buf.value = lines.pop() ?? ''

	for (const raw of lines) {
		const line = raw.replace(/\r$/, '')
		if (!line.startsWith('data: ')) continue
		const data = line.slice(6).trim()
		if (!data) continue

		if (data === '[DONE]') {
			if (!doneSignalled.value) {
				doneSignalled.value = true
				callbacks.onDone(accumulatedContent.value)
			}
			continue
		}

		try {
			const evt = JSON.parse(data) as Record<string, unknown>
			const type = evt.type as string | undefined
			const evtContent = (evt.content as string) ?? ''
			const convId = evt.conversation_id as string | undefined

			if (type === 'chunk' || (!type && evtContent)) {
				accumulatedContent.value += evtContent
				callbacks.onChunk(evtContent)
			} else if (type === 'done') {
				doneSignalled.value = true
				callbacks.onDone(evtContent || accumulatedContent.value, convId)
			} else if (type === 'error') {
				callbacks.onError(
					(evt.code as string) ?? 'error',
					(evt.message as string) ?? evtContent
				)
			} else if (type === 'event') {
				const event = evt as unknown as EventMessage
				if (event.event === 'stream_reset') {
					accumulatedContent.value = dropTail(
						accumulatedContent.value,
						event.data.discard
					)
				}
				callbacks.onEvent?.(event)
			}
		} catch {
			// ignore malformed SSE lines
		}
	}
}

export async function streamChat(
	content: string,
	conversationId: string,
	callbacks: StreamChatCallbacks,
	attachments?: Attachment[],
	greeting?: number
): Promise<void> {
	const base = await getHttpBase()
	const buf = { value: '' }
	const accumulatedContent = { value: '' }
	const doneSignalled = { value: false }
	let processedLength = 0

	try {
		await axios.post(
			`${base}/chat/`,
			{
				conversation_id: conversationId,
				content,
				...(attachments?.length ? { attachments } : {}),
				...(greeting !== undefined ? { greeting } : {})
			},
			{
				responseType: 'text',
				headers: {
					'Content-Type': 'application/json',
					Accept: 'text/event-stream'
				},
				onDownloadProgress: (progressEvent) => {
					const responseText = (
						progressEvent.event?.target as XMLHttpRequest | undefined
					)?.responseText
					if (typeof responseText !== 'string') return

					const newText = responseText.slice(processedLength)
					processedLength = responseText.length
					parseSseLines(
						newText,
						buf,
						accumulatedContent,
						doneSignalled,
						callbacks
					)
				}
			}
		)
	} catch (e: unknown) {
		if (!doneSignalled.value) {
			callbacks.onError('request_error', String(e))
			return
		}
	}

	if (!doneSignalled.value) {
		callbacks.onDone(accumulatedContent.value)
	}
}

export async function getStatus(): Promise<StatusData> {
	const base = await getHttpBase()
	return jsonOrThrow<StatusData>(await fetch(`${base}/status`))
}

export async function getAllConfig(): Promise<WaifuConfig> {
	const base = await getHttpBase()
	return jsonOrThrow<WaifuConfig>(await fetch(`${base}/config/`))
}

/**
 * 依序寫入每個 key（後端逐一驗證整份設定，失敗時回 400 且先前的 key 已寫入），
 * 完成後重新取得整份設定
 */
export async function batchUpdateConfig(
	updates: ConfigUpdate
): Promise<WaifuConfig> {
	const base = await getHttpBase()
	await jsonOrThrow<Record<string, ConfigSetResult>>(
		await fetch(`${base}/config/`, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(updates)
		})
	)
	return getAllConfig()
}

export async function getConfig(key: string): Promise<unknown> {
	const base = await getHttpBase()
	const res = await jsonOrThrow<{ key: string; value: unknown }>(
		await fetch(`${base}/config/${encodeURIComponent(key)}`)
	)
	return res.value
}

export async function setConfig(
	key: string,
	value: unknown
): Promise<ConfigSetResult> {
	const base = await getHttpBase()
	return jsonOrThrow<ConfigSetResult>(
		await fetch(`${base}/config/${encodeURIComponent(key)}`, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ value })
		})
	)
}

export async function getGatewayConfig(): Promise<GatewayRuntimeConfig> {
	const base = await getHttpBase()
	const res = await jsonOrThrow<{ config: GatewayRuntimeConfig }>(
		await fetch(`${base}/gateway/config`)
	)
	return res.config
}

/** 內容會與現有設定合併，需重新啟動後端才會生效 */
export async function updateGatewayConfig(
	patch: GatewayRuntimeConfig
): Promise<GatewayRuntimeConfig> {
	const base = await getHttpBase()
	const res = await jsonOrThrow<{ config: GatewayRuntimeConfig }>(
		await fetch(`${base}/gateway/config`, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(patch)
		})
	)
	return res.config
}

export async function listWorkers(): Promise<WorkerStatus[]> {
	const base = await getHttpBase()
	return jsonOrThrow<WorkerStatus[]>(await fetch(`${base}/workers`))
}

export async function listReminders(): Promise<ReminderItem[]> {
	const base = await getHttpBase()
	return jsonOrThrow<ReminderItem[]>(await fetch(`${base}/cron`))
}

export async function createReminder(
	payload: ReminderPayload & { name: string }
): Promise<ReminderItem> {
	const base = await getHttpBase()
	return jsonOrThrow<ReminderItem>(
		await fetch(`${base}/cron`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload)
		})
	)
}

export async function updateReminder(
	id: string,
	payload: ReminderPayload
): Promise<ReminderItem> {
	const base = await getHttpBase()
	return jsonOrThrow<ReminderItem>(
		await fetch(`${base}/cron/${encodeURIComponent(id)}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload)
		})
	)
}

export async function setReminderEnabled(
	id: string,
	enabled: boolean
): Promise<ReminderItem> {
	const base = await getHttpBase()
	return jsonOrThrow<ReminderItem>(
		await fetch(
			`${base}/cron/${encodeURIComponent(id)}/${enabled ? 'enable' : 'disable'}`,
			{ method: 'POST' }
		)
	)
}

export async function deleteReminder(id: string): Promise<void> {
	const base = await getHttpBase()
	await throwIfNotOk(
		await fetch(`${base}/cron/${encodeURIComponent(id)}`, { method: 'DELETE' })
	)
}

export interface MCPServerItem {
	name: string
	type: string
	enabled: boolean
}

export interface AddMCPPayload {
	name: string
	type: 'stdio' | 'sse'
	command?: string[]
	url?: string
	env?: Record<string, string>
	headers?: Record<string, string>
}

export class HttpError extends Error {
	status: number

	constructor(status: number, message: string) {
		super(message)
		this.status = status
	}
}

async function throwIfNotOk(res: Response): Promise<void> {
	if (res.ok) return
	let detail = `HTTP ${res.status}`
	try {
		const body = await res.json()
		if (body?.detail) detail = String(body.detail)
	} catch {
		// ignore
	}
	throw new HttpError(res.status, detail)
}

async function jsonOrThrow<T>(res: Response): Promise<T> {
	await throwIfNotOk(res)
	if (res.status === 204) return undefined as T
	return res.json() as Promise<T>
}

export async function listMCP(): Promise<MCPServerItem[]> {
	const base = await getHttpBase()
	return jsonOrThrow<MCPServerItem[]>(await fetch(`${base}/mcp/`))
}

export async function addMCP(
	payload: AddMCPPayload
): Promise<{ status: string; name: string }> {
	const base = await getHttpBase()
	return jsonOrThrow(
		await fetch(`${base}/mcp/`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload)
		})
	)
}

export async function enableMCP(
	name: string
): Promise<{ status: string; name: string }> {
	const base = await getHttpBase()
	return jsonOrThrow(
		await fetch(`${base}/mcp/${encodeURIComponent(name)}/enable`, {
			method: 'POST'
		})
	)
}

export async function disableMCP(
	name: string
): Promise<{ status: string; name: string }> {
	const base = await getHttpBase()
	return jsonOrThrow(
		await fetch(`${base}/mcp/${encodeURIComponent(name)}/disable`, {
			method: 'POST'
		})
	)
}

export async function removeMCP(
	name: string
): Promise<{ status: string; name: string }> {
	const base = await getHttpBase()
	return jsonOrThrow(
		await fetch(`${base}/mcp/${encodeURIComponent(name)}`, { method: 'DELETE' })
	)
}

export interface AvailablePluginItem {
	name: string
	version?: string
	description?: string
	config_schema?: Record<string, unknown>
}

export async function listPlugins(): Promise<PluginItem[]> {
	const base = await getHttpBase()
	return jsonOrThrow<PluginItem[]>(await fetch(`${base}/plugins/`))
}

export async function listAvailablePlugins(): Promise<AvailablePluginItem[]> {
	const base = await getHttpBase()
	return jsonOrThrow<AvailablePluginItem[]>(
		await fetch(`${base}/plugins/available`)
	)
}

export async function installPlugin(
	plugin_name: string,
	config?: Record<string, unknown>
): Promise<{ status: string; name: string }> {
	const base = await getHttpBase()
	return jsonOrThrow(
		await fetch(`${base}/plugins/`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ plugin_name, config })
		})
	)
}

export async function updatePluginConfig(
	name: string,
	config: Record<string, unknown>
): Promise<{ status: string; name: string }> {
	const base = await getHttpBase()
	return jsonOrThrow(
		await fetch(`${base}/plugins/${encodeURIComponent(name)}/config`, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ config })
		})
	)
}

export async function enablePlugin(
	name: string
): Promise<{ status: string; name: string }> {
	const base = await getHttpBase()
	return jsonOrThrow(
		await fetch(`${base}/plugins/${encodeURIComponent(name)}/enable`, {
			method: 'POST'
		})
	)
}

export async function disablePlugin(
	name: string
): Promise<{ status: string; name: string }> {
	const base = await getHttpBase()
	return jsonOrThrow(
		await fetch(`${base}/plugins/${encodeURIComponent(name)}/disable`, {
			method: 'POST'
		})
	)
}

export async function uninstallPlugin(
	name: string
): Promise<{ status: string; name: string }> {
	const base = await getHttpBase()
	return jsonOrThrow(
		await fetch(`${base}/plugins/${encodeURIComponent(name)}`, {
			method: 'DELETE'
		})
	)
}

export interface SkillItem {
	name: string
	version?: string
	description?: string
	[key: string]: unknown
}

export async function listSkills(): Promise<SkillItem[]> {
	const base = await getHttpBase()
	return jsonOrThrow<SkillItem[]>(await fetch(`${base}/skill/`))
}

export async function installSkill(
	source: string,
	overwrite = false
): Promise<Record<string, unknown>> {
	const base = await getHttpBase()
	return jsonOrThrow(
		await fetch(`${base}/skill/install`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ source, overwrite })
		})
	)
}

export async function uninstallSkill(
	name: string
): Promise<{ status: string; name: string }> {
	const base = await getHttpBase()
	return jsonOrThrow(
		await fetch(`${base}/skill/${encodeURIComponent(name)}`, {
			method: 'DELETE'
		})
	)
}

export async function reloadSkills(): Promise<{
	status: string
	count: number
}> {
	const base = await getHttpBase()
	return jsonOrThrow(await fetch(`${base}/skill/reload`, { method: 'POST' }))
}

export async function listPendingApprovals(): Promise<ApprovalItem[]> {
	const base = await getHttpBase()
	return jsonOrThrow<ApprovalItem[]>(
		await fetch(`${base}/approvals?status=pending`)
	)
}

export async function decideApproval(
	id: string,
	approve: boolean,
	actionHash: string
): Promise<ApprovalItem> {
	const base = await getHttpBase()
	return jsonOrThrow<ApprovalItem>(
		await fetch(`${base}/approvals/${encodeURIComponent(id)}/decide`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ approve, action_hash: actionHash })
		})
	)
}

export async function listTools(): Promise<ToolInfo[]> {
	const base = await getHttpBase()
	return jsonOrThrow<ToolInfo[]>(await fetch(`${base}/tools`))
}

export async function listAgents(): Promise<AgentItem[]> {
	const base = await getHttpBase()
	return jsonOrThrow<AgentItem[]>(await fetch(`${base}/agents`))
}

export async function getAgent(name: string): Promise<AgentItem> {
	const base = await getHttpBase()
	return jsonOrThrow<AgentItem>(
		await fetch(`${base}/agents/${encodeURIComponent(name)}`)
	)
}

export async function upsertAgent(
	name: string,
	payload: AgentPayload
): Promise<AgentItem> {
	const base = await getHttpBase()
	return jsonOrThrow<AgentItem>(
		await fetch(`${base}/agents/${encodeURIComponent(name)}`, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload)
		})
	)
}

export async function deleteAgent(name: string): Promise<void> {
	const base = await getHttpBase()
	await jsonOrThrow<unknown>(
		await fetch(`${base}/agents/${encodeURIComponent(name)}`, {
			method: 'DELETE'
		})
	)
}

export async function reloadAgents(): Promise<{
	status: string
	count: number
}> {
	const base = await getHttpBase()
	return jsonOrThrow(await fetch(`${base}/agents/reload`, { method: 'POST' }))
}

export async function getAdminState(): Promise<AdminState> {
	const base = await getHttpBase()
	return jsonOrThrow<AdminState>(await fetch(`${base}/admin/state`))
}

export async function pauseAdmin(): Promise<AdminState> {
	const base = await getHttpBase()
	return jsonOrThrow<AdminState>(
		await fetch(`${base}/admin/pause`, { method: 'POST' })
	)
}

export async function resumeAdmin(): Promise<AdminState> {
	const base = await getHttpBase()
	return jsonOrThrow<AdminState>(
		await fetch(`${base}/admin/resume`, { method: 'POST' })
	)
}

export async function listToolCallAudits(
	conversationId?: string,
	limit = 50
): Promise<ToolCallAuditItem[]> {
	const base = await getHttpBase()
	const params = new URLSearchParams({ limit: String(limit) })
	if (conversationId) params.set('conversation_id', conversationId)
	return jsonOrThrow<ToolCallAuditItem[]>(
		await fetch(`${base}/audit/tool-calls?${params}`)
	)
}

export async function getMemoryInfo(): Promise<MemoryInfo> {
	const base = await getHttpBase()
	return jsonOrThrow<MemoryInfo>(await fetch(`${base}/memory/`))
}

export async function listMemoryFacts(
	key: string,
	status = 'ACTIVE',
	limit = 50
): Promise<MemoryFactsResponse> {
	const base = await getHttpBase()
	const params = new URLSearchParams({ status, limit: String(limit) })
	return jsonOrThrow<MemoryFactsResponse>(
		await fetch(`${base}/memory/${encodeURIComponent(key)}?${params}`)
	)
}

export async function listMemoryConflicts(
	key: string
): Promise<MemoryConflict[]> {
	const base = await getHttpBase()
	const data = await jsonOrThrow<
		MemoryConflict[] | { conflicts: MemoryConflict[] }
	>(await fetch(`${base}/memory/${encodeURIComponent(key)}/conflicts`))
	return Array.isArray(data) ? data : data.conflicts
}

export async function getMemoryFactHistory(
	key: string,
	factId: string
): Promise<MemoryFactHistoryEntry[]> {
	const base = await getHttpBase()
	const data = await jsonOrThrow<
		MemoryFactHistoryEntry[] | { history: MemoryFactHistoryEntry[] }
	>(
		await fetch(
			`${base}/memory/${encodeURIComponent(key)}/facts/${encodeURIComponent(factId)}/history`
		)
	)
	return Array.isArray(data) ? data : data.history
}

export async function archiveMemoryFact(
	key: string,
	factId: string
): Promise<void> {
	const base = await getHttpBase()
	await jsonOrThrow<unknown>(
		await fetch(
			`${base}/memory/${encodeURIComponent(key)}/facts/${encodeURIComponent(factId)}`,
			{ method: 'DELETE' }
		)
	)
}

export async function clearConversationMemory(key: string): Promise<void> {
	const base = await getHttpBase()
	await jsonOrThrow<unknown>(
		await fetch(`${base}/memory/${encodeURIComponent(key)}`, {
			method: 'DELETE'
		})
	)
}

export async function getMood(conversationId: string): Promise<MoodState> {
	const base = await getHttpBase()
	return jsonOrThrow<MoodState>(
		await fetch(`${base}/mood/${encodeURIComponent(conversationId)}`)
	)
}

function resolveAvatarUrl(base: string, url: string | null): string | null {
	return url === null ? null : `${base}${url}`
}

export async function listCharacters(): Promise<CharacterListItem[]> {
	const base = await getHttpBase()
	const items = await jsonOrThrow<CharacterListItem[]>(
		await fetch(`${base}/characters/`)
	)
	return items.map((item) => ({
		...item,
		avatar_url: resolveAvatarUrl(base, item.avatar_url)
	}))
}

export async function getActiveCharacter(): Promise<CharacterDetail | null> {
	const base = await getHttpBase()
	const detail = await jsonOrThrow<CharacterDetail | null>(
		await fetch(`${base}/characters/active`)
	)
	if (detail === null) return null
	return { ...detail, avatar_url: resolveAvatarUrl(base, detail.avatar_url) }
}

export async function getCharacter(id: string): Promise<CharacterDetail> {
	const base = await getHttpBase()
	const detail = await jsonOrThrow<CharacterDetail>(
		await fetch(`${base}/characters/${encodeURIComponent(id)}`)
	)
	return { ...detail, avatar_url: resolveAvatarUrl(base, detail.avatar_url) }
}

export async function createCharacter(
	card: CharacterCardData
): Promise<CharacterDetail> {
	const base = await getHttpBase()
	const detail = await jsonOrThrow<CharacterDetail>(
		await fetch(`${base}/characters/`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ card })
		})
	)
	return { ...detail, avatar_url: resolveAvatarUrl(base, detail.avatar_url) }
}

export async function updateCharacter(
	id: string,
	card: CharacterCardData,
	memoryMode: MemoryMode
): Promise<CharacterDetail> {
	const base = await getHttpBase()
	const detail = await jsonOrThrow<CharacterDetail>(
		await fetch(`${base}/characters/${encodeURIComponent(id)}`, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ card, memory_mode: memoryMode })
		})
	)
	return { ...detail, avatar_url: resolveAvatarUrl(base, detail.avatar_url) }
}

export async function deleteCharacter(id: string): Promise<void> {
	const base = await getHttpBase()
	await jsonOrThrow<unknown>(
		await fetch(`${base}/characters/${encodeURIComponent(id)}`, {
			method: 'DELETE'
		})
	)
}

export async function activateCharacter(id: string): Promise<void> {
	const base = await getHttpBase()
	await jsonOrThrow<unknown>(
		await fetch(`${base}/characters/${encodeURIComponent(id)}/activate`, {
			method: 'POST'
		})
	)
}

export async function deactivateCharacter(): Promise<void> {
	const base = await getHttpBase()
	await jsonOrThrow<unknown>(
		await fetch(`${base}/characters/deactivate`, { method: 'POST' })
	)
}

export async function uploadCharacterAvatar(
	id: string,
	pngBlob: Blob
): Promise<void> {
	const base = await getHttpBase()
	const form = new FormData()
	form.append('file', pngBlob, 'avatar.png')
	await jsonOrThrow<unknown>(
		await fetch(`${base}/characters/${encodeURIComponent(id)}/avatar`, {
			method: 'PUT',
			body: form
		})
	)
}

export async function exportCharacter(
	id: string,
	format: 'png' | 'json',
	filename: string
): Promise<void> {
	const base = await getHttpBase()
	const res = await fetch(
		`${base}/characters/${encodeURIComponent(id)}/export?format=${format}`
	)
	await throwIfNotOk(res)
	const blob = await res.blob()
	const url = URL.createObjectURL(blob)
	const a = document.createElement('a')
	a.href = url
	a.download = filename
	document.body.appendChild(a)
	a.click()
	a.remove()
	URL.revokeObjectURL(url)
}

export async function importCharacterCard(
	file: File,
	overwrite: boolean
): Promise<CharacterImportResult> {
	const base = await getHttpBase()
	const form = new FormData()
	form.append('file', file)
	form.append('overwrite', String(overwrite))
	return jsonOrThrow<CharacterImportResult>(
		await fetch(`${base}/characters/import-card/upload`, {
			method: 'POST',
			body: form
		})
	)
}

export async function listCharacterRelationships(
	id: string
): Promise<CharacterRelationship[]> {
	const base = await getHttpBase()
	return jsonOrThrow<CharacterRelationship[]>(
		await fetch(`${base}/characters/${encodeURIComponent(id)}/relationships`)
	)
}

export async function updateCharacterRelationship(
	id: string,
	userId: string,
	body: { display_name?: string; notes?: string }
): Promise<CharacterRelationship> {
	const base = await getHttpBase()
	return jsonOrThrow<CharacterRelationship>(
		await fetch(
			`${base}/characters/${encodeURIComponent(id)}/relationships/${encodeURIComponent(userId)}`,
			{
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			}
		)
	)
}

export function getCharacterGreetings(
	character: CharacterDetail | null
): string[] {
	if (character === null) return []
	const { first_mes, alternate_greetings } = character.card
	if (!first_mes && alternate_greetings.length === 0) return []
	return [first_mes, ...alternate_greetings].map((text) =>
		text
			.replace(/\{\{char\}\}/gi, character.name)
			.replace(/\{\{user\}\}/gi, 'User')
	)
}
