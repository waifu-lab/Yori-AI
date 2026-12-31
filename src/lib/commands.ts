import { invoke } from '@tauri-apps/api/core';

export function openLive2dWindow(): Promise<void> {
	return invoke('open_live2d_window');
}

export function openSettingsWindow(path?: string): Promise<void> {
	return invoke('open_settings_window', { path });
}

export function closeLive2dWindow(): Promise<void> {
	return invoke('close_live2d_window');
}

export function openFloatChatWindow(): Promise<void> {
	return invoke('open_float_chat_window');
}

export function setModelPath(path: string): Promise<void> {
	return invoke('set_model_path', { path });
}

export function setCharacterModel(live2dDir: string | null): Promise<void> {
	return invoke('set_character_model', { live2dDir });
}

export function getCurrentModelUrl(): Promise<string | null> {
	return invoke('get_current_model_url');
}

export function getModelPath(): Promise<string | null> {
	return invoke('get_model_path');
}

export interface Live2dTransform {
	scale: number;
	offset_x: number;
	offset_y: number;
}

export function getLive2dTransform(): Promise<Live2dTransform> {
	return invoke('get_live2d_transform');
}

export function setLive2dTransform(scale: number, offsetX: number, offsetY: number): Promise<void> {
	return invoke('set_live2d_transform', { scale, offsetX, offsetY });
}

type CommandResult<T> = {
	data: T;
	err: string;
};

export async function readFile(filePath: string): Promise<Uint8Array> {
	const result = await invoke<CommandResult<number[]>>('read_file', { filePath });
	if (result.err) {
		throw new Error(result.err);
	}

	return Uint8Array.from(result.data);
}

export type WaifuState = 'stopped' | 'starting' | 'running' | 'failed';

export interface WaifuStatus {
	installed: boolean;
	version: string | null;
	configured: boolean;
	state: WaifuState;
	external: boolean;
	autostart: boolean;
}

export interface WaifuSetupOptions {
	provider: string;
	api_key: string;
	base_url: string | null;
	model: string;
}

export function getWaifuStatus(): Promise<WaifuStatus> {
	return invoke('waifu_status');
}

export function getWaifuLogs(): Promise<string[]> {
	return invoke('waifu_logs');
}

export function installWaifu(): Promise<void> {
	return invoke('waifu_install');
}

export function setupWaifu(options: WaifuSetupOptions): Promise<void> {
	return invoke('waifu_setup', { options });
}

export function startWaifu(): Promise<void> {
	return invoke('waifu_start');
}

export function stopWaifu(): Promise<void> {
	return invoke('waifu_stop');
}

export function getWaifuNewerVersion(): Promise<string | null> {
	return invoke('waifu_newer_version');
}

export function updateWaifu(): Promise<void> {
	return invoke('waifu_update');
}

export function uninstallWaifu(): Promise<void> {
	return invoke('waifu_uninstall');
}

export function setWaifuAutostart(enabled: boolean): Promise<void> {
	return invoke('waifu_set_autostart', { enabled });
}

export type NodeStatus = 'running' | 'stopped';

export function agentInstall(): Promise<void> {
	return invoke('waifu_node_install');
}

export function agentStart(): Promise<void> {
	return invoke('waifu_node_start');
}

export function agentStop(): Promise<void> {
	return invoke('waifu_node_stop');
}

export function agentStatus(): Promise<NodeStatus> {
	return invoke('waifu_node_status');
}

export function agentIsInstalled(): Promise<boolean> {
	return invoke('waifu_node_is_installed');
}

/**
 * Tell the Rust backend whether the currently loaded Live2D model requires
 * server-side lipsync viseme computation (`true` = no native LipSync group).
 */
export function setLipsyncMode(needBackendLipsync: boolean): Promise<void> {
	return invoke('live2d_set_lipsync_mode', { needBackendLipsync });
}

export function vadStart(): Promise<void> {
	return invoke('vad_start');
}

export function vadStop(): Promise<void> {
	return invoke('vad_stop');
}

export function vadStatus(): Promise<boolean> {
	return invoke('vad_status');
}

export function listInputDevices(): Promise<string[]> {
	return invoke('list_input_devices');
}

export function vadSetDevice(device: string | null): Promise<void> {
	return invoke('vad_set_device', { device });
}

export function vadGetDevice(): Promise<string | null> {
	return invoke('vad_get_device');
}

export function setWanderEnabled(enabled: boolean): Promise<void> {
	return invoke('set_wander_enabled', { enabled });
}

export function getWanderEnabled(): Promise<boolean> {
	return invoke('get_wander_enabled');
}

/** Skip the current idle wait and trigger a wander move right now. */
export function wanderNow(): Promise<void> {
	return invoke('wander_now');
}
