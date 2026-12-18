<script lang="ts">
	let { name, avatarUrl }: { name: string | null; avatarUrl: string | null } = $props();
</script>

<div class="flex min-w-0 items-center gap-2">
	<div class="bg-elevated flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full">
		{#if avatarUrl}
			<img src={avatarUrl} alt="" class="h-full w-full object-cover" />
		{:else}
			<span class="icon-[material-symbols--person-outline-rounded] text-muted-foreground h-5 w-5"></span>
		{/if}
	</div>
	<span class="text-foreground truncate text-sm font-semibold">{name === null ? '未綁定角色' : name}</span>
</div>
