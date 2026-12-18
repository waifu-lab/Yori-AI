import { emit } from '@tauri-apps/api/event';
import type { ConversationSelection } from '$lib/backend/conversation';
import { loadHistory } from '$lib/backend/history';
import { dropTail, listConversations, resolveAttachmentUrl, streamChat } from '$lib/backend/http';
import type {
	ApprovalRequestedEventMessage, ApprovalStatus, Attachment, ChatEntry, ConversationItem,
	DelegateEntry, MessageEntry, ToolEntry
} from '$lib/backend/types';

export type { ChatEntry, ConversationItem, DelegateEntry, MessageEntry, ToolEntry };

// History requests and stream callbacks belong to the session that started them.
class ChatSession {
	id = $state('');
	characterName = $state<string | null>(null);
	avatarUrl = $state<string | null>(null);
	greetings = $state<string[]>([]);
	greetingIndex = $state(0);
	messages = $state<MessageEntry[]>([]);
	sending = $state(false);
	error = $state<string | null>(null);

	updateProfile(selection: ConversationSelection) {
		this.characterName = selection.name;
		this.avatarUrl = selection.avatarUrl;
		this.greetings = selection.greetings === null ? [] : selection.greetings;
		this.greetingIndex = 0;
	}

	async open(selection: ConversationSelection) {
		this.updateProfile(selection);
		if (selection.greetings === null) await this.reload(selection.id);
		this.id = selection.id;
	}

	async reload(id: string) {
		this.greetings = [];
		this.messages = await loadHistory(id);
	}

	private upsertToolCall(data: { name: string; arguments: string; id?: string; agent?: string }) {
		const id = data.id ?? `tool-${crypto.randomUUID()}`;
		const entry: ToolEntry = {
			id,
			role: 'tool',
			name: data.name,
			agent: data.agent,
			status: 'running',
			args: data.arguments,
			pending: true
		};
		this.messages.push(entry);
	}

	private resolveToolResult(data: { name?: string; id?: string; result?: unknown; error?: string; agent?: string }) {
		let idx = -1;
		if (data.id) {
			idx = this.messages.findIndex((m) => m.role === 'tool' && m.id === data.id);
		}
		if (idx === -1) {
			for (let i = this.messages.length - 1; i >= 0; i--) {
				const m = this.messages[i];
				if (m.role === 'tool' && m.pending && (!data.name || m.name === data.name) && (!data.agent || m.agent === data.agent)) {
					idx = i;
					break;
				}
			}
		}
		if (idx === -1) {
			const entry: ToolEntry = {
				id: data.id ?? `tool-${crypto.randomUUID()}`,
				role: 'tool',
				name: data.name ?? 'tool',
				agent: data.agent,
				status: data.error ? 'error' : 'success',
				result: data.result,
				error: data.error,
				pending: false
			};
			this.messages.push(entry);
			return;
		}
		const prev = this.messages[idx] as ToolEntry;
		const error = data.error ?? prev.error;
		this.messages[idx] = {
			...prev,
			agent: data.agent ?? prev.agent,
			status: error ? 'error' : 'success',
			result: data.result,
			error,
			pending: false
		};
	}

	// tool_error 先於 tool_result 送達；先記下錯誤，由 tool_result 結束該工具
	private markToolError(data: { name: string; error: string; agent?: string }) {
		for (let i = this.messages.length - 1; i >= 0; i--) {
			const m = this.messages[i];
			if (m.role === 'tool' && m.pending && m.name === data.name && (!data.agent || m.agent === data.agent)) {
				this.messages[i] = { ...m, error: data.error };
				return;
			}
		}
	}

	private attachApproval(data: ApprovalRequestedEventMessage['data']) {
		for (let i = this.messages.length - 1; i >= 0; i--) {
			const m = this.messages[i];
			if (m.role === 'tool' && m.pending && m.name === data.tool) {
				this.messages[i] = {
					...m,
					args: JSON.stringify(data.arguments),
					approval: {
						id: data.id,
						action_hash: data.action_hash,
						expires_at: data.expires_at,
						status: 'pending'
					}
				};
				return;
			}
		}
	}

	resolveApproval(id: string, status: ApprovalStatus) {
		for (let i = this.messages.length - 1; i >= 0; i--) {
			const m = this.messages[i];
			if (m.role === 'tool' && m.approval && m.approval.id === id) {
				this.messages[i] = {
					...m,
					approval: { ...m.approval, status },
					pending: status === 'pending' || status === 'approved' ? m.pending : false
				};
				return;
			}
		}
	}

	private startDelegate(data: { agent: string; task: string }) {
		const entry: DelegateEntry = {
			id: `delegate-${crypto.randomUUID()}`,
			role: 'delegate',
			agent: data.agent,
			task: data.task,
			status: 'running',
			pending: true
		};
		this.messages.push(entry);
	}

	private finishDelegate(data: { agent: string; outcome: string }) {
		for (let i = this.messages.length - 1; i >= 0; i--) {
			const m = this.messages[i];
			if (m.role === 'delegate' && m.pending && m.agent === data.agent) {
				this.messages[i] = { ...m, status: 'done', outcome: data.outcome, pending: false };
				return;
			}
		}
	}

	async send(content: string, attachments?: Attachment[]) {
		if (this.sending) return;

		this.sending = true;

		let greeting: number | undefined;
		if (this.greetings.length > 0) {
			greeting = this.greetingIndex;
			this.messages.push({ id: crypto.randomUUID(), role: 'assistant', content: this.greetings[greeting], pending: false });
		}
		this.greetings = [];

		const userMsgId = crypto.randomUUID();
		this.messages.push({
			id: userMsgId,
			role: 'user',
			content,
			pending: false,
			attachments: attachments?.length
				? attachments.map((a) => ({
						...a,
						data: undefined,
						url: a.url ? resolveAttachmentUrl(a.url) : a.data ? `data:${a.content_type};base64,${a.data}` : undefined
					}))
				: undefined
		});

		let currentAsstId: string | null = crypto.randomUUID();
		this.messages.push({ id: currentAsstId, role: 'assistant', content: '', pending: true });

		const finalizeCurrentAsst = () => {
			if (!currentAsstId) return;
			const idx = this.messages.findIndex((m) => m.id === currentAsstId);
			if (idx !== -1) {
				const entry = this.messages[idx] as ChatEntry;
				if (entry.content.length === 0) {
					this.messages.splice(idx, 1);
				} else {
					this.messages[idx] = { ...entry, pending: false };
				}
			}
			currentAsstId = null;
		};

		const ensureCurrentAsst = () => {
			if (currentAsstId) return currentAsstId;
			currentAsstId = crypto.randomUUID();
			this.messages.push({ id: currentAsstId, role: 'assistant', content: '', pending: true });
			return currentAsstId;
		};

		await streamChat(content, this.id, {
			onChunk: (chunk) => {
				const id = ensureCurrentAsst();
				const idx = this.messages.findIndex((m) => m.id === id);
				if (idx !== -1) {
					const entry = this.messages[idx] as ChatEntry;
					this.messages[idx] = { ...entry, content: entry.content + chunk };
				}
			},
			onDone: (full) => {
				if (currentAsstId) {
					const idx = this.messages.findIndex((m) => m.id === currentAsstId);
					if (idx !== -1) {
						// full 為所有段落的累積文字；工具呼叫後已拆成多段，僅在本段無內容時採用
						const entry = this.messages[idx] as ChatEntry;
						this.messages[idx] = { ...entry, content: entry.content || full, pending: false };
					}
				} else if (full) {
					this.messages.push({ id: crypto.randomUUID(), role: 'assistant', content: full, pending: false });
				}
				currentAsstId = null;
				this.sending = false;
				chatHttpStore.loadConversations();
				void emit('conversation-saved', { id: this.id, source: 'http' });
			},
			onError: (code, message) => {
				console.error('[http-chat]', code, message);
				if (currentAsstId) {
					const idx = this.messages.findIndex((m) => m.id === currentAsstId);
					if (idx !== -1) {
						this.messages[idx] = { ...this.messages[idx], pending: false } as ChatEntry;
					}
				}
				currentAsstId = null;
				this.sending = false;
			},
			onEvent: (evt) => {
				if (evt.event === 'tool_call') {
					finalizeCurrentAsst();
					this.upsertToolCall(evt.data);
				} else if (evt.event === 'tool_result') {
					this.resolveToolResult(evt.data);
				} else if (evt.event === 'tool_error') {
					this.markToolError(evt.data);
				} else if (evt.event === 'approval_requested') {
					this.attachApproval(evt.data);
				} else if (evt.event === 'approval_resolved') {
					this.resolveApproval(evt.data.id, evt.data.status);
				} else if (evt.event === 'delegate_started') {
					finalizeCurrentAsst();
					this.startDelegate(evt.data);
				} else if (evt.event === 'delegate_finished') {
					this.finishDelegate(evt.data);
				} else if (evt.event === 'stream_reset') {
					const idx = currentAsstId ? this.messages.findIndex((m) => m.id === currentAsstId) : -1;
					if (idx !== -1) {
						const entry = this.messages[idx] as ChatEntry;
						this.messages[idx] = { ...entry, content: dropTail(entry.content, evt.data.discard) };
					}
				} else if (evt.event === 'title_update') {
					chatHttpStore.updateConversationTitle(evt.data.conversation_id, evt.data.title);
				}
			}
		}, attachments, greeting);
	}
}

class ChatHttpStore {
	conversations = $state<ConversationItem[]>([]);
	session = $state(new ChatSession());

	async loadConversations() {
		this.conversations = await listConversations(50);
	}

	clear() {
		this.session = new ChatSession();
	}

	open(selection: ConversationSelection) {
		const session = new ChatSession();
		this.session = session;
		return session.open(selection).catch((error) => (session.error = String(error)));
	}

	selectConversation(id: string) {
		if (id !== this.session.id) {
			return emit('open-conversation', this.conversations.find((item) => item.id === id));
		}
	}

	updateConversationTitle(conversationId: string, title: string) {
		const item = this.conversations.find((c) => c.id === conversationId);
		if (item) item.title = title;
	}
}

export const chatHttpStore = new ChatHttpStore();

