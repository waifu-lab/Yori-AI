<script lang="ts">
	import type { Snippet } from 'svelte';
	import { AutoScroll } from '../../utils/autoScroll.svelte.js';

	interface Props {
		messages?: Snippet;
		input?: Snippet;
		header?: Snippet;
		empty?: Snippet;
		hasMessages?: boolean;
		class?: string;
	}

	let { messages, input, header, empty, hasMessages = true, class: className = '' }: Props = $props();

	const autoScroll = new AutoScroll();

	export function scrollToBottom(smooth = true) {
		autoScroll.scrollToBottom(smooth);
	}
</script>

<div class="bg-canvas flex h-full flex-col {className}">
	{#if header}
		<div class="bg-canvas flex-shrink-0 px-4">
			{@render header()}
		</div>
	{/if}

	<div bind:this={autoScroll.scrollEl} onscroll={autoScroll.onscroll} class="flex-1 overflow-y-auto px-4 py-4">
		{#if !hasMessages && empty}
			<div class="flex h-full items-center justify-center">
				{@render empty()}
			</div>
		{:else if messages}
			<div bind:this={autoScroll.contentEl} class="space-y-6">
				{@render messages()}
			</div>
		{/if}
	</div>

	<div class="flex-shrink-0">
		{@render input?.()}
	</div>
</div>
