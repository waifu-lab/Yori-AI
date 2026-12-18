<script lang="ts">
	import { getCurrentWindow } from '@tauri-apps/api/window';
	import { onMount } from 'svelte';
	import { openLive2dWindow } from '$lib/commands';
	import { coordinateConversations } from '$lib/backend/conversation';

	onMount(async () => {
		void coordinateConversations();
		await openLive2dWindow().catch(console.error);
		await getCurrentWindow().hide().catch(console.error);
	});
</script>
