<script lang="ts">
	interface Props {
		agent: string;
		status: 'running' | 'done';
		title?: string;
		class?: string;
	}

	let { agent, status, title = undefined, class: className = '' }: Props = $props();
</script>

<div class="text-muted-foreground my-1 flex items-center gap-1.5 text-xs {className}" {title}>
	<span class="flex h-3.5 w-3.5 shrink-0 items-center justify-center" aria-hidden="true">
		{#if status === 'running'}
			<svg class="h-3 w-3 animate-spin" viewBox="0 0 16 16" fill="none">
				<circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5" opacity="0.3" />
				<path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
			</svg>
		{:else}
			<svg class="h-3 w-3" viewBox="0 0 16 16" fill="none">
				<path
					d="M3.5 8.5l3 3 6-6.5"
					stroke="currentColor"
					stroke-width="1.75"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</svg>
		{/if}
	</span>
	<span class="truncate">
		{status === 'running' ? `委派給 ${agent}…` : `${agent} 完成`}
	</span>
</div>
