<script lang="ts">
	import AiResult from './AiResult.svelte';

	interface Props {
		greetings: string[];
		index: number;
		class?: string;
	}

	let { greetings, index = $bindable(), class: className = '' }: Props = $props();

	function prev() {
		index = (index - 1 + greetings.length) % greetings.length;
	}

	function next() {
		index = (index + 1) % greetings.length;
	}
</script>

<div class="flex flex-col gap-1.5 {className}">
	<AiResult content={greetings[index]} />

	{#if greetings.length > 1}
		<div class="text-muted-foreground flex items-center gap-1.5 text-xs">
			<button
				type="button"
				onclick={prev}
				aria-label="上一則開場白"
				class="hover:bg-elevated hover:text-foreground flex h-6 w-6 items-center justify-center rounded-sm transition-colors"
			>
				<span class="icon-[material-symbols--chevron-left-rounded] h-4 w-4"></span>
			</button>
			<span class="font-mono tabular-nums">{index + 1}/{greetings.length}</span>
			<button
				type="button"
				onclick={next}
				aria-label="下一則開場白"
				class="hover:bg-elevated hover:text-foreground flex h-6 w-6 items-center justify-center rounded-sm transition-colors"
			>
				<span class="icon-[material-symbols--chevron-right-rounded] h-4 w-4"></span>
			</button>
		</div>
	{/if}
</div>
