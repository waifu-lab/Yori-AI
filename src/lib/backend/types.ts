export type HistoryStrategy = 'sliding' | 'summary' | 'full';

export interface GatewayConfig {
	host: string;
	port: number;
	session_ttl: number;
	lane_max_queue: number;
}

export interface ContextConfig {
	builtin_prompt: boolean;
	system_prompt_template: string;
	max_history_messages: number;
	history_strategy: HistoryStrategy;
	context_token_budget?: number | null;
	compact_threshold: number;
	compact_keep_messages: number;
}

export interface HooksConfig {
	emotion: boolean;
	tts: boolean;
	logging: boolean;
	rate_limit_rpm?: number | null;
}

export interface ProviderConfig {
	provider: string;
	api_key: string;
	base_url?: string | null;
	model: string;
	temperature?: number | null;
	max_tokens?: number | null;
	reasoning_effort?: string | null;
}

export interface STTConfig {
	api_key: string;
	base_url: string;
	model: string;
	language?: string | null;
	temperature: number;
}

export type TTSBackend = 'openai' | 'gptsovits';

interface TTSBackendConfig {
	timeout_retries: number;
	retry_backoff_s: number;
	max_concurrency: number;
	first_clause_min_chars: number;
}

export interface OpenAITTSConfig extends TTSBackendConfig {
	backend: 'openai';
	api_key: string;
	base_url: string;
	model: string;
	voice: string;
	response_format: string;
	speed: number;
}

export interface GPTSoVITSTTSConfig extends TTSBackendConfig {
	backend: 'gptsovits';
	base_url: string;
	ref_audio_path: string;
	prompt_text: string;
	prompt_lang: string;
	text_lang: string;
	text_split_method: string;
	batch_size: number;
	speed_factor: number;
	streaming_mode: number; // 0=停用; 1=最佳品質; 2=中; 3=最快
	top_k: number;
	top_p: number;
	temperature: number;
	timeout: number;
}

export type TTSConfig = OpenAITTSConfig | GPTSoVITSTTSConfig;

export interface DeepLConfig {
	api_key: string;
	target_lang: string;
}

export type NarrationMode = 'skip_asterisks' | 'quotes_only' | 'all';

export interface VoiceConfig {
	stt?: STTConfig | null;
	tts?: TTSConfig | null;
	narration: NarrationMode;
	lipsync_fps: number;
	translation?: DeepLConfig | null;
}

export interface WaifuNodeConfig {
	enabled: boolean;
	path: string;
	token: string;
	invoke_timeout_ms: number;
	ping_interval_s: number;
}

export interface GroupBatchConfig {
	enabled: boolean;
	window_s: number;
	max_reply: number;
	prefix: string;
	max_buffer: number;
}

export type MemoryBackend = 'auto' | 'none' | 'file' | 'history_tree' | 'plugin';

export interface HistoryTreeMemoryConfig {
	base_url: string;
	timeout_s: number;
	top_k: number;
	rerank: boolean;
	analyze_query: boolean;
	query_graph: 'world' | 'self' | 'all';
	ingest_graph: 'world' | 'self';
}

export type HeartbeatKind = 'llm' | 'greeting_pool' | 'mood';

export interface HeartbeatEventConfig {
	event_name: string;
	kind: HeartbeatKind;
	prompt?: string | null;
	pool?: string[] | null;
}

export interface MoodBandConfig {
	name: string;
	min_score: number;
	interval_s: number;
}

export interface MoodConfig {
	enabled: boolean;
	baseline: number;
	user_response: number;
	no_response: number;
	response_timeout_s: number;
	regression_per_min: number;
	bands: MoodBandConfig[];
	prompt: string;
}

export interface PermissionsConfig {
	owners: string[];
	public_tools: string[];
	source_tools: Record<string, string[]>;
	confirm_tools: string[];
	approval_timeout_s: number;
}

export type WorkerKind = 'claude_code' | 'codex' | 'command';

export interface WorkerConfig {
	name: string;
	kind: WorkerKind;
	description: string;
	command?: string | null;
	args: string[];
	cwd?: string | null;
	timeout_s: number;
}

export interface WorkerStatus {
	name: string;
	available: boolean;
}

export type AdapterConfig = Record<string, unknown>;

export interface GatewayRuntimeConfig {
	adapters: Record<string, AdapterConfig>;
}

export interface WaifuConfig {
	'gateway.host': string;
	'gateway.port': number;
	'gateway.session_ttl': number;
	'gateway.lane_max_queue': number;
	'context.builtin_prompt'?: boolean;
	'context.system_prompt_template': string;
	'context.max_history_messages': number;
	'context.history_strategy': HistoryStrategy;
	'context.context_token_budget'?: number | null;
	'context.compact_threshold': number;
	'provider.provider': string;
	'provider.api_key': string;
	'provider.base_url'?: string | null;
	'provider.model': string;
	'provider.temperature'?: number | null;
	'provider.max_tokens'?: number | null;
	'provider.reasoning_effort'?: string | null;
	'utility_provider.provider'?: string | null;
	'utility_provider.api_key'?: string | null;
	'utility_provider.base_url'?: string | null;
	'utility_provider.model'?: string | null;
	'utility_provider.temperature'?: number | null;
	'utility_provider.max_tokens'?: number | null;
	'utility_provider.reasoning_effort'?: string | null;
	'voice.lipsync_fps'?: number | null;
	'hooks.emotion'?: boolean;
	'hooks.tts'?: boolean;
	'hooks.logging'?: boolean;
	'hooks.rate_limit_rpm'?: number | null;
	'node.enabled'?: boolean | null;
	'node.path'?: string | null;
	'node.token'?: string | null;
	'node.invoke_timeout_ms'?: number | null;
	'node.ping_interval_s'?: number | null;
	// 巢狀設定（voice.stt.* 等）以 flatten 後的 key 回傳
	[key: string]: unknown;
}

/**
 * PUT /config 的寫入內容：key 可為葉節點或子樹（如 'voice.tts'），
 * 子樹以物件整批取代、以 null 移除；後端每個 key 都會驗證整份設定
 */
export type ConfigUpdate = Record<string, unknown>;

export interface ConfigSetResult {
	key: string;
	status: string;
	path?: string;
	note?: string;
}

export interface ConnectedMessage {
	type: 'connected';
	session_token: string;
	tts?: boolean;
}

export interface Attachment {
	id?: string;
	filename: string;
	content_type: string;
	data?: string; // base64 (outgoing only)
	url?: string;
	size_bytes?: number;
}

/** IncomingRequest.features 的已知旗標 */
export type Feature = 'live2d' | 'lipsync';

export interface ChatMessage {
	type: 'chat';
	conversation_id?: string;
	request_id?: string;
	content: string;
	attachments?: Attachment[];
	features?: Feature[];
	greeting?: number;
}

export interface VoiceMessage {
	type: 'voice';
	conversation_id?: string;
	request_id?: string;
	audio: string; // base64
	format: 'webm';
}

export type ClientMessage = ChatMessage | VoiceMessage | Live2dSyncMessage | StopMessage;

export interface TranscriptMessage {
	type: 'transcript';
	request_id: string;
	content: string;
}

export interface ChunkMessage {
	type: 'chunk';
	request_id: string;
	content: string;
}

export interface DoneMessage {
	type: 'done';
	request_id: string;
	content: string;
}

export interface Viseme {
	time_ms: number;
	value: number; // 0–1 mouth open amount
}

export interface EmotionEventMessage {
	type: 'event';
	event: 'emotion';
	data: { emotion: string; at: number };
}

export interface HeartbeatStartedEventMessage {
	type: 'event';
	event: 'heartbeat_started';
	data: { event: string };
}

export interface HeartbeatFinishedEventMessage {
	type: 'event';
	event: 'heartbeat_finished';
	data: { event: string };
}

export interface AudioEventMessage {
	type: 'event';
	event: 'audio';
	data: {
		audio: string;
		format: string;
		text: string;
		dialogue_name?: string;
		duration_ms?: number;
		emotion?: string;
	};
}

export interface SubtitleEventMessage {
	type: 'event';
	event: 'subtitle';
	data: { text: string; dialogue_name?: string };
}

export interface SpeechSegmentEvent {
	text: string;
	durationMs: number;
}

export interface Live2dSyncMessage {
	type: 'live2dsync';
	expressions: string[];
}

export interface Live2dSyncAckMessage {
	type: 'live2dsync_ack';
	count: number;
}

export interface LipsyncEventMessage {
	type: 'event';
	event: 'lipsync';
	data: { visemes: Viseme[] };
}

export interface ToolCallEventMessage {
	type: 'event';
	event: 'tool_call';
	data: { name: string; arguments: string; id?: string; agent?: string };
}

export interface ToolResultEventMessage {
	type: 'event';
	event: 'tool_result';
	data: { name?: string; id?: string; result?: unknown; error?: string; agent?: string };
}

export interface ToolErrorEventMessage {
	type: 'event';
	event: 'tool_error';
	data: { name: string; error: string; agent?: string };
}

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired' | 'cancelled';

export interface ApprovalRequestedEventMessage {
	type: 'event';
	event: 'approval_requested';
	data: {
		id: string;
		tool: string;
		arguments: Record<string, unknown>;
		action_hash: string;
		expires_at: number;
	};
}

export interface ApprovalResolvedEventMessage {
	type: 'event';
	event: 'approval_resolved';
	data: {
		id: string;
		status: Exclude<ApprovalStatus, 'pending'>;
	};
}

export interface DelegateStartedEventMessage {
	type: 'event';
	event: 'delegate_started';
	data: { agent: string; task: string };
}

export interface DelegateFinishedEventMessage {
	type: 'event';
	event: 'delegate_finished';
	data: { agent: string; outcome: string };
}

/** 串流中斷後重跑該輪：從目前輸出尾端丟棄 discard 個字元 */
export interface StreamResetEventMessage {
	type: 'event';
	event: 'stream_reset';
	data: { discard: number };
}

export interface DialogueEventMessage {
	type: 'event';
	event: 'dialogue';
	data: { name?: string; text: string };
}

export interface TitleUpdateEventMessage {
	type: 'event';
	event: 'title_update';
	data: { conversation_id: string; title: string };
}

export type EventMessage =
	| EmotionEventMessage
	| HeartbeatStartedEventMessage
	| HeartbeatFinishedEventMessage
	| AudioEventMessage
	| SubtitleEventMessage
	| LipsyncEventMessage
	| ToolCallEventMessage
	| ToolResultEventMessage
	| ToolErrorEventMessage
	| ApprovalRequestedEventMessage
	| ApprovalResolvedEventMessage
	| DelegateStartedEventMessage
	| DelegateFinishedEventMessage
	| StreamResetEventMessage
	| DialogueEventMessage
	| TitleUpdateEventMessage;

export interface ErrorMessage {
	type: 'error';
	request_id?: string;
	code: string;
	message: string;
}

export interface StopMessage {
	type: 'stop';
	conversation_id?: string;
}

export interface StoppedMessage {
	type: 'stopped';
	request_id: string | null;
}

export type ServerMessage =
	| TranscriptMessage
	| ChunkMessage
	| DoneMessage
	| EventMessage
	| ErrorMessage
	| StoppedMessage;

export interface ChatEntry {
	id: string;
	role: 'user' | 'assistant';
	content: string;
	pending: boolean;
	attachments?: Attachment[];
}

export interface ToolApproval {
	id: string;
	action_hash: string;
	expires_at: number;
	status: ApprovalStatus;
}

export interface ToolEntry {
	id: string;
	role: 'tool';
	name: string;
	agent?: string;
	status: 'running' | 'success' | 'error';
	args?: string;
	result?: unknown;
	error?: string;
	approval?: ToolApproval;
	pending: boolean;
}

export interface DelegateEntry {
	id: string;
	role: 'delegate';
	agent: string;
	task: string;
	outcome?: string;
	status: 'running' | 'done';
	pending: boolean;
}

export type MessageEntry = ChatEntry | ToolEntry | DelegateEntry;

export interface ToolInfo {
	name: string;
	description: string;
	parameters: Record<string, unknown>;
}

export interface ApprovalItem {
	id: string;
	tool: string;
	arguments: Record<string, unknown>;
	action_hash: string;
	expires_at: number;
	status: ApprovalStatus;
	conversation_id?: string;
}

export type AgentModel = 'main' | 'utility';

export interface AgentPayload {
	description: string;
	model: AgentModel;
	tools: string[];
	max_iterations: number;
	verifier: string | null;
	prompt: string;
}

export interface AgentItem extends AgentPayload {
	name: string;
}

export interface AdminState {
	paused: boolean;
}

export interface ToolCallAuditItem {
	request_id: string;
	conversation_id: string;
	tool: string;
	args_sha256: string;
	decision: string;
	approval_id: string | null;
	latency_ms: number;
	error: string | null;
	created_at: string;
}

export interface MemoryInfo {
	backend: string;
	[key: string]: unknown;
}

export interface MemoryFact {
	id: string;
	subject: string;
	predicate: string;
	object: string;
	description: string;
	status: string;
	confidence: number;
	created_at?: string;
	updated_at?: string;
}

export interface MemoryFactsResponse {
	facts: MemoryFact[];
}

export interface MemoryConflict {
	id?: string;
	subject?: string;
	predicate?: string;
	facts?: MemoryFact[];
	description?: string;
	[key: string]: unknown;
}

export interface MemoryFactHistoryEntry {
	id?: string;
	fact_id?: string;
	action?: string;
	status?: string;
	subject?: string;
	predicate?: string;
	object?: string;
	description?: string;
	confidence?: number;
	timestamp?: string;
	created_at?: string;
	[key: string]: unknown;
}

export interface MoodState {
	conversation_id: string;
	score: number;
	band: string;
	awaiting_response: boolean;
}

export interface PluginItem {
	name: string;
	version?: string;
	description?: string;
	enabled?: boolean;
	state?: string;
	error?: string;
	config?: Record<string, unknown>;
	[key: string]: unknown;
}

export interface GatewayAdapterStatus {
	name: string;
	enabled: boolean;
	configured: boolean;
	registered: boolean;
}

export interface StatusData {
	uptime_seconds: number;
	active_sessions: number;
	active_conversations: number;
	plugins_loaded: string[];
	mcp_servers: { name: string; enabled: boolean }[];
	character: string | null;
	provider: {
		model: string | null;
		base_url: string | null;
	};
	gateway: {
		host: string | null;
		port: number | null;
		adapters: GatewayAdapterStatus[];
	};
	voice: {
		enabled: boolean;
		stt_enabled: boolean;
		tts_enabled: boolean;
	};
}

export interface CharacterBookEntry {
	id?: number;
	name?: string;
	comment?: string;
	keys: string[];
	secondary_keys: string[];
	content: string;
	enabled: boolean;
	constant: boolean;
	selective: boolean;
	insertion_order: number;
	case_sensitive: boolean;
	position: 'before_char' | 'after_char';
}

export interface CharacterBook {
	name?: string;
	scan_depth?: number;
	token_budget?: number;
	recursive_scanning?: boolean;
	entries: CharacterBookEntry[];
}

export interface CharacterCardData {
	name: string;
	description: string;
	personality: string;
	scenario: string;
	first_mes: string;
	mes_example: string;
	creator_notes: string;
	system_prompt: string;
	post_history_instructions: string;
	alternate_greetings: string[];
	tags: string[];
	creator: string;
	character_version: string;
	character_book: CharacterBook | null;
	extensions: Record<string, unknown>;
}

export interface ConversationItem {
	id: string;
	character: string | null;
	title?: string;
	created_at?: string;
	updated_at?: string;
	message_count?: number;
}

export type MemoryMode = 'companion' | 'story';

export interface CharacterListItem {
	id: string;
	name: string;
	memory_mode: MemoryMode;
	live2d_dir: string | null;
	avatar_url: string | null;
	tags: string[];
	creator: string;
	character_version: string;
	description_preview: string;
	active: boolean;
}

export interface CharacterDetail {
	id: string;
	name: string;
	memory_mode: MemoryMode;
	live2d_dir: string | null;
	avatar_url: string | null;
	active: boolean;
	card: CharacterCardData;
}

export type ReminderKind = 'reminder' | 'llm';
export type ReminderScheduleType = 'at' | 'every' | 'cron';

export interface ReminderItem {
	id: string;
	name: string;
	kind: ReminderKind | 'shell';
	command: string;
	schedule_type: ReminderScheduleType;
	schedule: string;
	timezone: string | null;
	next_run_at: string | null;
	source: string | null;
	enabled: boolean;
}

export interface ReminderPayload {
	kind: ReminderKind;
	command: string;
	schedule_type: ReminderScheduleType;
	schedule: string;
	timezone: string;
}

export interface CharacterImportResult {
	id: string;
	name: string;
	status: 'created' | 'updated' | 'skipped';
}

export interface CharacterRelationship {
	user_id: string;
	display_name: string;
	notes: string;
	[key: string]: unknown;
}
