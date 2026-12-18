<script lang="ts">
	type Mode = 'companion' | 'story';

	let { value = $bindable() }: { value: Mode } = $props();

	const modes = [
		{ id: 'companion', label: '陪伴', description: '會記住關於你的事，所有陪伴角色共用這些記憶。' },
		{ id: 'story', label: '故事', description: '適合旁白等虛構情境。只記住這則對話的劇情，不讀取或寫入你的個人記憶。' }
	] as const;
</script>

<fieldset>
	<legend class="text-foreground mb-1.5 text-xs font-medium">記憶模式</legend>
	<div class="grid gap-2 sm:grid-cols-2">
		{#each modes as mode (mode.id)}
			<label
				class="flex cursor-pointer items-start gap-2 rounded-md border p-3 transition-colors
					{value === mode.id ? 'border-primary bg-primary-bloom' : 'border-border hover:bg-elevated'}"
			>
				<input type="radio" class="accent-primary mt-0.5" bind:group={value} value={mode.id} />
				<span class="flex flex-col gap-1">
					<span class="text-foreground text-sm font-medium">{mode.label}</span>
					<span class="text-muted-foreground text-xs leading-relaxed">{mode.description}</span>
				</span>
			</label>
		{/each}
	</div>
</fieldset>
