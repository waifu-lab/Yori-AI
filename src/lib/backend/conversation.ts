import { invoke } from '@tauri-apps/api/core';
import { emit, emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { setCharacterModel } from '$lib/commands';
import { getActiveCharacter, getCharacter, getCharacterGreetings, listCharacters, listConversations } from './http';
import type { ConversationItem } from './types';
import { onConnected } from './ws';

type Target = 'latest' | 'new' | ConversationItem;
type SavedTurn = { id: string; source: 'http' | 'ws' };

export interface ConversationSelection {
	id: string;
	characterId: string | null;
	name: string | null;
	avatarUrl: string | null;
	// null means an existing conversation, including one with an empty history.
	greetings: string[] | null;
}

async function resolveTarget(target: Target) {
	if (typeof target === 'object') {
		const character = target.character === null
			? null
			: (await listCharacters()).find((card) => card.name === target.character);
		return { id: target.id, name: target.character, character, greetings: null };
	}
	const character = await getActiveCharacter();
	const name = character === null ? null : character.name;
	if (target === 'latest' && character) {
		const [latest] = await listConversations(1, undefined, character.name);
		if (latest) return { id: latest.id, name: latest.character, character, greetings: null };
	}
	return { id: crypto.randomUUID(), name, character, greetings: getCharacterGreetings(character) };
}

// The main webview stays alive when either chat window is closed.
export async function coordinateConversations() {
	let current: ConversationSelection | null = null;
	let revision = 0;

	async function select(target: Target) {
		const request = ++revision;
		current = null;
		await emit('conversation-changing');
		const next = await resolveTarget(target);
		if (request !== revision) return;
		await invoke('backend_set_conversation_id', { id: next.id });
		const profile = next.character;
		current = {
			id: next.id,
			characterId: profile ? profile.id : null,
			name: next.name,
			avatarUrl: profile ? profile.avatar_url : null,
			greetings: next.greetings
		};
		await Promise.all([
			emit('conversation-selected', current),
			setCharacterModel(profile ? profile.live2d_dir : null)
		]);
	}

	function open(target: Target) {
		return select(target).catch((error) => emit('conversation-error', String(error)));
	}

	await Promise.all([
		listen<Target>('open-conversation', ({ payload }) => open(payload)),
		listen('active-character-changed', () => open('latest')),
		onConnected(() => {
			if (!current) void open('latest');
		}),
		listen<string>('conversation-request', ({ payload }) => {
			if (current) return emitTo(payload, 'conversation-selected', current);
		}),
		listen<string>('character-updated', async ({ payload }) => {
			const selected = current;
			if (selected?.characterId !== payload) return;
			const card = await getCharacter(payload);
			if (selected !== current) return;
			selected.name = card.name;
			selected.avatarUrl = card.avatar_url;
			if (selected.greetings !== null) selected.greetings = getCharacterGreetings(card);
			await Promise.all([emit('conversation-profile', selected), setCharacterModel(card.live2d_dir)]);
		}),
		listen<SavedTurn>('conversation-saved', ({ payload }) => {
			if (current?.id === payload.id) current.greetings = null;
		})
	]);
	await open('latest');
}

export async function onConversationSelected(handler: (selection: ConversationSelection) => void) {
	const target = getCurrentWindow().label;
	const unlisten = await listen<ConversationSelection>('conversation-selected', ({ payload }) => handler(payload), { target });
	await emit('conversation-request', target);
	return unlisten;
}

export async function watchConversation(handlers: {
	changing: () => void;
	selected: (selection: ConversationSelection) => void;
	profile: (selection: ConversationSelection) => void;
	saved: (turn: SavedTurn) => void;
	error: (message: string) => void;
}) {
	const unlisten = await Promise.all([
		listen('conversation-changing', handlers.changing),
		onConversationSelected(handlers.selected),
		listen<ConversationSelection>('conversation-profile', ({ payload }) => handlers.profile(payload)),
		listen<SavedTurn>('conversation-saved', ({ payload }) => handlers.saved(payload)),
		listen<string>('conversation-error', ({ payload }) => handlers.error(payload))
	]);
	return () => unlisten.forEach((fn) => fn());
}
