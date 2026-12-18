import { emit, listen, TauriEvent, type UnlistenFn } from '@tauri-apps/api/event';
import { Window } from '@tauri-apps/api/window';
import { dropTail, getStatus } from '$lib/backend/http';
import { watchConversation, type ConversationSelection } from '$lib/backend/conversation';
import { loadHistory } from '$lib/backend/history';
import { onChunk, onConnected, onDone, onError, onEvent, onStopped, onStopRequested, onTranscript } from '$lib/backend/ws';
import type { ApprovalRequestedEventMessage, ApprovalStatus, ChatEntry, DelegateEntry, MessageEntry, SpeechSegmentEvent, ToolEntry } from '$lib/backend/types';

export type { ChatEntry, DelegateEntry, MessageEntry, ToolEntry };

class ChatStore {
	messages = $state<MessageEntry[]>([]);
	conversation = $state<ConversationSelection | null>(null);
	error = $state<string | null>(null);
	greetingIndex = $state(0);
	loading = $state(true);

	get greetings() {
		const current = this.conversation;
		return current && current.greetings !== null && !this.messages.length ? current.greetings : [];
	}

	async open(selection: ConversationSelection) {
		this.clearConversation();
		this.conversation = selection;
		if (selection.greetings === null) await this.reload(selection.id);
		else this.loading = false;
	}

	private async reload(id: string) {
		this.loading = true;
		const messages = await loadHistory(id);
		if (this.conversation?.id !== id) return;
		this.messages = messages;
		this.loading = false;
	}

	private inflight = $state<string[]>([]);

	private unlisteners: UnlistenFn[] = [];

	private ttsEnabled = false;
	private live2dExists = false;
	private deferredFull = new Map<string, string>();
	private deferredDoneReqs = new Set<string>();
	private activeSpeechId: string | null = null;
	private speechIdlePending = false;
	private typewriterTimer: ReturnType<typeof setInterval> | null = null;
	private typewriterTargetId: string | null = null;
	private typewriterChars: string[] = [];
	private typewriterIndex = 0;

	private get deferDisplay() {
		return this.ttsEnabled && this.live2dExists;
	}

	get busy() {
		return this.inflight.length > 0;
	}

	async init() {
		this.live2dExists = (await Window.getByLabel('live2d-preview')) !== null;
		void getStatus().then((s) => {
			this.ttsEnabled = s.voice.tts_enabled;
		});

		const [
			unTranscript,
			unChunk,
			unDone,
			unErr,
			unEvt,
			unStopReq,
			unStopped,
			unConnected,
			unSegment,
			unIdle,
			unLive2dCreated,
			unLive2dDestroyed
		] = await Promise.all([
			onTranscript((msg) => {
				this.addUserMessage(msg.request_id, msg.content);
			}),

			onChunk((msg) => {
				if (!this.inflight.includes(msg.request_id)) return;
				const aid = this.currentAsstId(msg.request_id);
				if (this.deferDisplay) {
					this.deferredFull.set(aid, (this.deferredFull.get(aid) ?? '') + msg.content);
					this.activeSpeechId = aid;
					this.speechIdlePending = false;
					return;
				}
				this.appendToAssistant(aid, msg.content);
			}),

			onDone((msg) => {
				if (!this.inflight.includes(msg.request_id)) return;
				void emit('conversation-saved', { id: this.conversation!.id, source: 'ws' });
				const aid = this.currentAsstId(msg.request_id);
				if (this.deferDisplay) {
					this.deferredFull.set(aid, msg.content);
					this.activeSpeechId = aid;
					this.deferredDoneReqs.add(msg.request_id);
					if (this.speechIdlePending) this.handleSpeechIdle();
					return;
				}
				const idx = this.messages.findIndex((m) => m.id === aid);
				if (idx !== -1) {
					const entry = this.messages[idx] as ChatEntry;
					this.messages[idx] = { ...entry, content: msg.content, pending: false };
				} else {
					this.messages.push({ id: aid, role: 'assistant', content: msg.content, pending: false });
				}
				this.asstSegment.delete(msg.request_id);
				this.inflight = this.inflight.filter((id) => id !== msg.request_id);
			}),

			onError((msg) => {
				console.error('[backend]', msg.code, msg.message);
			}),

			onEvent((msg) => {
				if (msg.event === 'tool_call') {
					this.upsertToolCall(msg.data);
				} else if (msg.event === 'tool_result') {
					this.resolveToolResult(msg.data);
				} else if (msg.event === 'tool_error') {
					this.markToolError(msg.data);
				} else if (msg.event === 'approval_requested') {
					this.attachApproval(msg.data);
				} else if (msg.event === 'approval_resolved') {
					this.resolveApproval(msg.data.id, msg.data.status);
				} else if (msg.event === 'delegate_started') {
					this.startDelegate(msg.data);
				} else if (msg.event === 'delegate_finished') {
					this.finishDelegate(msg.data);
				} else if (msg.event === 'stream_reset') {
					this.dropStreamTail(msg.data.discard);
				}
			}),

			onStopRequested(() => {
				this.clearTypewriter();
				this.deferredFull.clear();
				this.deferredDoneReqs.clear();
				this.activeSpeechId = null;
				this.speechIdlePending = false;
			}),

			onStopped((msg) => {
				this.finishInterrupted(msg.request_id !== null);
			}),

			onConnected((msg) => {
				this.ttsEnabled = msg.tts === true;
			}),

			listen<SpeechSegmentEvent>('speech-segment', (e) => {
				this.handleSpeechSegment(e.payload.text, e.payload.durationMs);
			}),

			listen('speech-idle', () => {
				this.handleSpeechIdle();
			}),

			listen<{ label: string }>(TauriEvent.WINDOW_CREATED, (e) => {
				if (e.payload.label === 'live2d-preview') {
					this.live2dExists = true;
				}
			}),

			listen(
				TauriEvent.WINDOW_DESTROYED,
				() => {
					this.live2dExists = false;
					if (this.deferredFull.size > 0) {
						this.flushDeferred();
					}
				},
				{ target: 'live2d-preview' }
			)
		]);

		this.unlisteners = [
			await watchConversation({
				changing: () => this.clearConversation(),
				selected: (selection) => this.open(selection).catch((e) => (this.error = String(e))),
				profile: (selection) => {
					this.conversation = selection;
					this.greetingIndex = 0;
				},
				saved: ({ id, source }) => {
					if (this.conversation?.id !== id) return;
					this.conversation.greetings = null;
					if (source === 'http' && !this.busy) void this.reload(id);
				},
				error: (message) => (this.error = message)
			}),
			unTranscript,
			unChunk,
			unDone,
			unErr,
			unEvt,
			unStopReq,
			unStopped,
			unConnected,
			unSegment,
			unIdle,
			unLive2dCreated,
			unLive2dDestroyed
		];
	}

	destroy() {
		for (const fn of this.unlisteners) fn();
		this.unlisteners = [];
		this.clearConversation();
	}

	private clearConversation() {
		this.conversation = null;
		this.error = null;
		this.loading = true;
		this.greetingIndex = 0;
		this.messages = [];
		this.clearTypewriter();
		this.deferredFull.clear();
		this.deferredDoneReqs.clear();
		this.activeSpeechId = null;
		this.speechIdlePending = false;
		this.asstSegment.clear();
		this.inflight = [];
	}

	addGreetingMessage(content: string) {
		this.messages.push({ id: crypto.randomUUID(), role: 'assistant', content, pending: false });
	}

	addUserMessage(requestId: string, content: string, attachments?: ChatEntry['attachments']) {
		this.messages.push({ id: requestId, role: 'user', content, pending: false, attachments });
		if (!this.inflight.includes(requestId)) this.inflight = [...this.inflight, requestId];
	}

	private appendToAssistant(aid: string, chunk: string) {
		const idx = this.messages.findIndex((m) => m.id === aid);
		if (idx !== -1) {
			const entry = this.messages[idx] as ChatEntry;
			this.messages[idx] = { ...entry, content: entry.content + chunk };
		} else {
			this.messages.push({ id: aid, role: 'assistant', content: chunk, pending: true });
		}
	}

	private clearTypewriter() {
		if (this.typewriterTimer !== null) {
			clearInterval(this.typewriterTimer);
			this.typewriterTimer = null;
		}
		this.typewriterTargetId = null;
		this.typewriterChars = [];
		this.typewriterIndex = 0;
	}

	private flushTypewriter() {
		const targetId = this.typewriterTargetId;
		const rest = this.typewriterChars.slice(this.typewriterIndex).join('');
		this.clearTypewriter();
		if (targetId && rest) {
			this.appendToAssistant(targetId, rest);
		}
	}

	private handleSpeechSegment(text: string, durationMs: number) {
		if (!this.deferDisplay || !this.activeSpeechId) return;
		this.speechIdlePending = false;
		this.flushTypewriter();
		const aid = this.activeSpeechId;
		if (durationMs <= 0) {
			this.appendToAssistant(aid, text);
			return;
		}
		const chars = Array.from(text);
		if (chars.length === 0) return;
		const interval = Math.min(200, Math.max(30, durationMs / chars.length));
		this.appendToAssistant(aid, chars[0]);
		if (chars.length === 1) return;
		this.typewriterTargetId = aid;
		this.typewriterChars = chars;
		this.typewriterIndex = 1;
		this.typewriterTimer = setInterval(() => {
			this.appendToAssistant(aid, this.typewriterChars[this.typewriterIndex]);
			this.typewriterIndex++;
			if (this.typewriterIndex >= this.typewriterChars.length) {
				this.clearTypewriter();
			}
		}, interval);
	}

	private flushDeferred() {
		this.clearTypewriter();
		this.speechIdlePending = false;
		const pending = this.deferredDoneReqs.size === 0;
		for (const [aid, full] of this.deferredFull) {
			const idx = this.messages.findIndex((m) => m.id === aid);
			if (idx !== -1) {
				const entry = this.messages[idx] as ChatEntry;
				this.messages[idx] = { ...entry, content: full, pending };
			} else if (full) {
				this.messages.push({ id: aid, role: 'assistant', content: full, pending });
			}
		}
		this.deferredFull.clear();
		this.activeSpeechId = null;
		for (const reqId of this.deferredDoneReqs) {
			this.asstSegment.delete(reqId);
		}
		this.inflight = this.inflight.filter((id) => !this.deferredDoneReqs.has(id));
		this.deferredDoneReqs.clear();
	}

	private handleSpeechIdle() {
		this.clearTypewriter();
		if (this.deferredDoneReqs.size === 0) {
			if (this.deferredFull.size > 0) this.speechIdlePending = true;
			return;
		}
		this.flushDeferred();
	}

	private finishInterrupted(interrupted: boolean) {
		this.clearTypewriter();
		this.deferredFull.clear();
		this.deferredDoneReqs.clear();
		this.activeSpeechId = null;
		this.speechIdlePending = false;
		this.messages = this.messages.map((m) => {
			if (!m.pending) return m;
			if (m.role === 'assistant' && interrupted) {
				return { ...m, content: m.content ? `${m.content}\n\n〔已中斷〕` : '〔已中斷〕', pending: false };
			}
			return { ...m, pending: false };
		});
		this.asstSegment.clear();
		this.inflight = [];
	}

	private asstSegment = new Map<string, number>();

	private currentAsstId(requestId: string) {
		const seg = this.asstSegment.get(requestId) ?? 0;
		return `${requestId}-a${seg}`;
	}

	private bumpAsstSegment(requestId: string) {
		const seg = (this.asstSegment.get(requestId) ?? 0) + 1;
		this.asstSegment.set(requestId, seg);
	}

	// stream_reset 不帶 request_id；lane 串行處理，故套用到最後一個仍在串流的回覆
	private dropStreamTail(discard: number) {
		if (this.deferDisplay && this.activeSpeechId) {
			const full = this.deferredFull.get(this.activeSpeechId);
			if (full !== undefined) {
				this.deferredFull.set(this.activeSpeechId, dropTail(full, discard));
			}
			return;
		}
		for (let i = this.messages.length - 1; i >= 0; i--) {
			const m = this.messages[i];
			if (m.role === 'assistant' && m.pending) {
				this.messages[i] = { ...m, content: dropTail(m.content, discard) };
				return;
			}
		}
	}

	private finalizePendingAsstSegments() {
		this.flushTypewriter();
		// Mark any pending assistant segment as complete (so next chunks open a new one).
		for (const [reqId, seg] of this.asstSegment) {
			const aid = `${reqId}-a${seg}`;
			const deferred = this.deferredFull.get(aid);
			const idx = this.messages.findIndex((m) => m.id === aid);
			if (deferred !== undefined) {
				if (idx !== -1) {
					const entry = this.messages[idx] as ChatEntry;
					this.messages[idx] = { ...entry, content: deferred, pending: false };
				} else if (deferred.length > 0) {
					this.messages.push({ id: aid, role: 'assistant', content: deferred, pending: false });
				}
				this.deferredFull.delete(aid);
				if (this.activeSpeechId === aid) this.activeSpeechId = null;
			} else if (idx !== -1) {
				const entry = this.messages[idx] as ChatEntry;
				if (entry.content.length === 0) {
					this.messages.splice(idx, 1);
				} else {
					this.messages[idx] = { ...entry, pending: false };
				}
			}
			this.bumpAsstSegment(reqId);
		}
	}

	private upsertToolCall(data: { name: string; arguments: string; id?: string; agent?: string }) {
		this.finalizePendingAsstSegments();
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
			this.messages.push({
				id: data.id ?? `tool-${crypto.randomUUID()}`,
				role: 'tool',
				name: data.name ?? 'tool',
				agent: data.agent,
				status: data.error ? 'error' : 'success',
				result: data.result,
				error: data.error,
				pending: false
			});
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
		this.finalizePendingAsstSegments();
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
}

export const chatStore = new ChatStore();
