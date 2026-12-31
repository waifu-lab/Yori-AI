import type {
	ConfigUpdate,
	ContextConfig,
	DeepLConfig,
	GatewayConfig,
	GPTSoVITSTTSConfig,
	GroupBatchConfig,
	HeartbeatEventConfig,
	HistoryTreeMemoryConfig,
	HooksConfig,
	MoodConfig,
	NarrationMode,
	OpenAITTSConfig,
	PermissionsConfig,
	ProviderConfig,
	STTConfig,
	TTSBackend,
	TTSConfig,
	VoiceConfig,
	WaifuConfig,
	WaifuNodeConfig
} from './types'

export const defaultGatewayConfig: GatewayConfig = {
	host: 'localhost',
	port: 8765,
	session_ttl: 3600,
	lane_max_queue: 10
}

export const defaultContextConfig: ContextConfig = {
	builtin_prompt: true,
	system_prompt_template: '',
	max_history_messages: 20,
	history_strategy: 'summary',
	context_token_budget: null,
	compact_threshold: 0.85,
	compact_keep_messages: 6
}

export const defaultHooksConfig: HooksConfig = {
	emotion: true,
	tts: true,
	logging: true,
	rate_limit_rpm: null
}

export const providerOptions = [
	{ value: 'openai', label: 'OpenAI' },
	{ value: 'anthropic', label: 'Claude (Anthropic)' },
	{ value: 'google', label: 'Gemini (Google)' },
	{ value: 'openai_compatible', label: 'OpenAI 相容（DeepSeek、OpenRouter 等）' },
	{ value: 'ollama', label: 'Ollama' }
]

export const defaultProviderConfig: ProviderConfig = {
	provider: '',
	api_key: '',
	base_url: null,
	model: '',
	temperature: null,
	max_tokens: null,
	reasoning_effort: null
}

export const defaultSTTConfig: STTConfig = {
	api_key: '',
	base_url: 'https://api.openai.com/v1/audio/transcriptions',
	model: 'whisper-1',
	language: null,
	temperature: 0.0
}

export const defaultOpenAITTSConfig: OpenAITTSConfig = {
	backend: 'openai',
	api_key: '',
	base_url: 'https://api.openai.com/v1/audio/speech',
	model: 'tts-1',
	voice: 'nova',
	response_format: 'mp3',
	speed: 1.0,
	timeout_retries: 1,
	retry_backoff_s: 0.1,
	max_concurrency: 2,
	first_clause_min_chars: 4
}

export const defaultGPTSoVITSTTSConfig: GPTSoVITSTTSConfig = {
	backend: 'gptsovits',
	base_url: 'http://127.0.0.1:9880',
	ref_audio_path: '',
	prompt_text: '',
	prompt_lang: 'zh',
	text_lang: 'zh',
	text_split_method: 'cut5',
	batch_size: 1,
	speed_factor: 1.0,
	streaming_mode: 0,
	top_k: 15,
	top_p: 1.0,
	temperature: 1.0,
	timeout: 60.0,
	timeout_retries: 1,
	retry_backoff_s: 0.1,
	max_concurrency: 2,
	first_clause_min_chars: 4
}

export const defaultTTSConfigs: Record<TTSBackend, TTSConfig> = {
	openai: defaultOpenAITTSConfig,
	gptsovits: defaultGPTSoVITSTTSConfig
}

export const defaultDeepLConfig: DeepLConfig = {
	api_key: '',
	target_lang: 'JA'
}

export const defaultVoiceConfig: VoiceConfig = {
	stt: null,
	tts: null,
	narration: 'skip_asterisks',
	lipsync_fps: 20,
	translation: null
}

export const defaultNodeConfig: WaifuNodeConfig = {
	enabled: true,
	path: '/node',
	token: '',
	invoke_timeout_ms: 10000,
	ping_interval_s: 30
}

export const defaultGroupBatchConfig: GroupBatchConfig = {
	enabled: false,
	window_s: 15,
	max_reply: 3,
	prefix: '#',
	max_buffer: 30
}

export const defaultHistoryTreeConfig: HistoryTreeMemoryConfig = {
	base_url: 'http://localhost:8000',
	timeout_s: 10,
	top_k: 5,
	rerank: false,
	analyze_query: true,
	query_graph: 'world',
	ingest_graph: 'world'
}

export const defaultMoodConfig: MoodConfig = {
	enabled: false,
	baseline: 80,
	user_response: 5,
	no_response: -10,
	response_timeout_s: 60,
	regression_per_min: 1,
	bands: [
		{ name: 'excited', min_score: 90, interval_s: 300 },
		{ name: 'normal', min_score: 80, interval_s: 900 },
		{ name: 'low', min_score: 60, interval_s: 2700 }
	],
	prompt: '請根據上下文，自然地主動找使用者聊點什麼。'
}

/** 後端未設定 heartbeat 時使用的內建事件，作為自訂時的起始內容 */
export const builtinHeartbeatEvents: HeartbeatEventConfig[] = [
	{
		event_name: 'active',
		kind: 'llm',
		prompt: '使用者回到電腦前了，請自然地打個招呼。'
	},
	{
		event_name: 'pet',
		kind: 'llm',
		prompt: '使用者剛剛摸了你，請用可愛的方式回應這個互動。'
	}
]

export const defaultPermissionsConfig: PermissionsConfig = {
	owners: [],
	public_tools: ['websearch', 'webfetch'],
	source_tools: {},
	confirm_tools: ['shell', 'write', 'file_edit', 'file_patch'],
	approval_timeout_s: 300
}

export function withDefaults<T extends object>(
	defaults: T,
	value: Partial<T> | null | undefined
): T {
	return { ...defaults, ...(value ?? {}) }
}

/** 取出 flatten 後 `prefix.*` 的直接子欄位；沒有任何欄位時回傳 null */
export function pickSection(
	config: Partial<WaifuConfig>,
	prefix: string
): Record<string, unknown> | null {
	const section: Record<string, unknown> = {}
	const head = `${prefix}.`
	for (const [key, value] of Object.entries(config)) {
		if (!key.startsWith(head)) continue
		const leaf = key.slice(head.length)
		if (!leaf.includes('.')) section[leaf] = value
	}
	return Object.keys(section).length ? section : null
}

/** 還原 flatten 後 `prefix.*` 的巢狀內容；沒有任何欄位時回傳 null */
export function pickTree(
	config: Partial<WaifuConfig>,
	prefix: string
): Record<string, unknown> | null {
	const tree: Record<string, unknown> = {}
	const head = `${prefix}.`
	for (const [key, value] of Object.entries(config)) {
		if (!key.startsWith(head)) continue
		const parents = key.slice(head.length).split('.')
		const leaf = parents.pop() as string
		let node = tree
		for (const name of parents) {
			node[name] ??= {}
			node = node[name] as Record<string, unknown>
		}
		node[leaf] = value
	}
	return Object.keys(tree).length ? tree : null
}

export interface NumberRule {
	label: string
	min?: number
	max?: number
	integer?: boolean
}

/** 依規則檢查數字欄位，回傳第一個不合格欄位的錯誤訊息 */
export function findNumberError<T extends object>(
	values: T,
	rules: Partial<Record<keyof T, NumberRule>>
): string | null {
	for (const [key, rule] of Object.entries(rules) as [keyof T, NumberRule][]) {
		const value: unknown = values[key]
		if (typeof value !== 'number' || !Number.isFinite(value))
			return `${rule.label}必須是數字`
		if (rule.integer && !Number.isInteger(value))
			return `${rule.label}必須是整數`
		if (rule.min !== undefined && value < rule.min)
			return `${rule.label}不可小於 ${rule.min}`
		if (rule.max !== undefined && value > rule.max)
			return `${rule.label}不可大於 ${rule.max}`
	}
	return null
}

export function configToGateway(config: Partial<WaifuConfig>): GatewayConfig {
	return withDefaults(defaultGatewayConfig, {
		host: config['gateway.host'],
		port: config['gateway.port'],
		session_ttl: config['gateway.session_ttl'],
		lane_max_queue: config['gateway.lane_max_queue']
	})
}

export function gatewayToConfig(gateway: GatewayConfig): ConfigUpdate {
	return {
		'gateway.host': gateway.host,
		'gateway.port': gateway.port,
		'gateway.session_ttl': gateway.session_ttl,
		'gateway.lane_max_queue': gateway.lane_max_queue
	}
}

export function configToContext(config: Partial<WaifuConfig>): ContextConfig {
	return withDefaults(
		defaultContextConfig,
		pickSection(config, 'context') as Partial<ContextConfig> | null
	)
}

export function contextToConfig(context: ContextConfig): ConfigUpdate {
	return {
		'context.builtin_prompt': context.builtin_prompt,
		'context.system_prompt_template': context.system_prompt_template,
		'context.max_history_messages': context.max_history_messages,
		'context.history_strategy': context.history_strategy,
		'context.context_token_budget': context.context_token_budget,
		'context.compact_threshold': context.compact_threshold,
		'context.compact_keep_messages': context.compact_keep_messages
	}
}

export function configToHooks(config: Partial<WaifuConfig>): HooksConfig {
	return withDefaults(
		defaultHooksConfig,
		pickSection(config, 'hooks') as Partial<HooksConfig> | null
	)
}

export function hooksToConfig(hooks: HooksConfig): ConfigUpdate {
	return {
		'hooks.emotion': hooks.emotion,
		'hooks.tts': hooks.tts,
		'hooks.logging': hooks.logging,
		'hooks.rate_limit_rpm': hooks.rate_limit_rpm
	}
}

export function configToProvider(
	config: Partial<WaifuConfig>,
	prefix: 'provider' | 'utility_provider'
): ProviderConfig {
	return withDefaults(
		defaultProviderConfig,
		pickSection(config, prefix) as Partial<ProviderConfig> | null
	)
}

/** 主要 provider 逐欄寫入，model / temperature / max_tokens / reasoning_effort 可即時生效 */
export function providerToConfig(provider: ProviderConfig): ConfigUpdate {
	return {
		'provider.provider': provider.provider,
		'provider.api_key': provider.api_key,
		'provider.base_url': provider.base_url,
		'provider.model': provider.model,
		'provider.temperature': provider.temperature,
		'provider.max_tokens': provider.max_tokens,
		'provider.reasoning_effort': provider.reasoning_effort
	}
}

/** 輔助 provider 以子樹整批寫入（逐欄寫入時中途狀態會驗證失敗），null 代表停用 */
export function utilityProviderToConfig(
	provider: ProviderConfig | null
): ConfigUpdate {
	return { utility_provider: provider }
}

export function configToVoice(config: Partial<WaifuConfig>): VoiceConfig {
	const stt = pickSection(config, 'voice.stt')
	const tts = pickSection(config, 'voice.tts')
	const translation = pickSection(config, 'voice.translation')
	const backend: TTSBackend = tts?.backend === 'gptsovits' ? 'gptsovits' : 'openai'

	return {
		stt: stt ? withDefaults(defaultSTTConfig, stt as Partial<STTConfig>) : null,
		tts: tts
			? ({ ...defaultTTSConfigs[backend], ...tts, backend } as TTSConfig)
			: null,
		narration:
			(config['voice.narration'] as NarrationMode | undefined) ??
			defaultVoiceConfig.narration,
		lipsync_fps:
			(config['voice.lipsync_fps'] as number | null | undefined) ??
			defaultVoiceConfig.lipsync_fps,
		translation: translation
			? withDefaults(defaultDeepLConfig, translation as Partial<DeepLConfig>)
			: null
	}
}

/** stt / tts / translation 以子樹整批寫入，null 代表停用 */
export function voiceToConfig(voice: VoiceConfig): ConfigUpdate {
	return {
		'voice.narration': voice.narration,
		'voice.lipsync_fps': voice.lipsync_fps,
		'voice.stt': voice.stt ?? null,
		'voice.tts': voice.tts ?? null,
		'voice.translation': voice.translation ?? null
	}
}

/** 沒有 node 設定時後端視為停用 */
export function configToNode(config: Partial<WaifuConfig>): WaifuNodeConfig {
	const node = pickSection(config, 'node') as Partial<WaifuNodeConfig> | null
	return withDefaults(defaultNodeConfig, node ?? { enabled: false })
}

export function nodeToConfig(node: WaifuNodeConfig): ConfigUpdate {
	return {
		'node.enabled': node.enabled,
		'node.path': node.path,
		'node.token': node.token,
		'node.invoke_timeout_ms': node.invoke_timeout_ms,
		'node.ping_interval_s': node.ping_interval_s
	}
}

export function nullableString(
	value: string | null | undefined
): string | null {
	const trimmed = value?.trim() ?? ''
	return trimmed ? trimmed : null
}

export function requiredString(value: string | null | undefined): string {
	return value?.trim() ?? ''
}

export function nullableNumber(
	value: string | number | null | undefined
): number | null {
	if (value === null || value === undefined || value === '') return null
	const numberValue = Number(value)
	return Number.isFinite(numberValue) ? numberValue : null
}

export function numberValue(
	value: string | number | null | undefined,
	fallback = 0
): number {
	if (value === null || value === undefined || value === '') return fallback
	const parsed = Number(value)
	return Number.isFinite(parsed) ? parsed : fallback
}
