<script lang="ts">
	import type { Snippet } from 'svelte';
	import { AutoScroll } from '../../utils/autoScroll.svelte.js';

	interface Props {
		header?: Snippet;
		messages?: Snippet;
		input?: Snippet;
		class?: string;
	}

	let { header, messages, input, class: className = '' }: Props = $props();

	const autoScroll = new AutoScroll();

	export function scrollToBottom(smooth = true) {
		autoScroll.scrollToBottom(smooth);
	}
</script>

<div class="bg-canvas flex h-screen w-full flex-col {className}">
	{#if header}
		<div class="border-border flex-shrink-0 border-b">
			{@render header()}
		</div>
	{/if}

	<div bind:this={autoScroll.scrollEl} onscroll={autoScroll.onscroll} class="flex-1 overflow-y-auto">
		{#if messages}
			<div bind:this={autoScroll.contentEl}>
				{@render messages()}
			</div>
		{/if}
	</div>

	<div class="flex-shrink-0">
		{#if input}
			{@render input()}
		{/if}
	</div>
</div>
