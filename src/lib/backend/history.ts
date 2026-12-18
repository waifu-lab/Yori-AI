import { getConversationMessages, resolveAttachmentUrl } from './http';
import type { Attachment, MessageEntry } from './types';

function normalizeAttachments(raw: unknown): Attachment[] | undefined {
	if (!Array.isArray(raw) || raw.length === 0) return undefined;
	return raw.map((a) => {
		const att = a as Attachment;
		return { ...att, url: resolveAttachmentUrl(att.url) };
	});
}

type HistoryPart =
	| { type: 'text'; text?: string }
	| { type: 'tool-call'; toolCallId?: string; toolName?: string; name?: string; args?: unknown; arguments?: unknown }
	| { type: 'tool-result'; toolCallId?: string; toolName?: string; name?: string; result?: unknown; error?: string }
	| { type: string; [key: string]: unknown };

function parseHistoryMessage(
	m: {
		id: string;
		role: 'user' | 'assistant' | 'tool';
		content?: string;
		parts?: unknown[];
		attachments?: unknown;
	}
): MessageEntry {
	const parts = (m.parts as HistoryPart[] | undefined) ?? [];

	if (m.role === 'tool') {
		const toolCall = parts.find((part) => part.type === 'tool-call') as Extract<HistoryPart, { type: 'tool-call' }> | undefined;
		const toolResult = parts.find((part) => part.type === 'tool-result') as Extract<HistoryPart, { type: 'tool-result' }> | undefined;
		const toolArgs = toolCall?.arguments ?? toolCall?.args;
		const result = toolResult?.result;
		const error = toolResult?.error;

		return {
			id: toolCall?.toolCallId ?? toolResult?.toolCallId ?? m.id,
			role: 'tool',
			name: toolCall?.toolName ?? toolCall?.name ?? toolResult?.toolName ?? toolResult?.name ?? toolResult?.toolCallId ?? 'tool',
			status: toolResult ? (error ? 'error' : 'success') : 'running',
			args: typeof toolArgs === 'string' ? toolArgs : toolArgs != null ? JSON.stringify(toolArgs) : undefined,
			result,
			error,
			pending: !toolResult
		};
	}

	const content =
		parts
			.filter((part): part is Extract<HistoryPart, { type: 'text' }> => part.type === 'text')
			.map((part) => part.text ?? '')
			.join('') ||
		m.content ||
		'';

	return {
		id: m.id,
		role: m.role,
		content,
		pending: false,
		attachments: normalizeAttachments(m.attachments)
	};
}

export async function loadHistory(id: string): Promise<MessageEntry[]> {
	return (await getConversationMessages(id)).map(parseHistoryMessage);
}
