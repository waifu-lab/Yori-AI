<script lang="ts">
	interface Props {
		value: string[];
		placeholder?: string;
		disabled?: boolean;
		onChange?: (value: string[]) => void;
		class?: string;
	}

	let {
		value = $bindable(),
		placeholder = '輸入後按 Enter 新增…',
		disabled = false,
		onChange = undefined,
		class: className = ''
	}: Props = $props();

	let draft = $state('');

	function update(next: string[]) {
		value = next;
		onChange?.(next);
	}

	function addTag(raw: string) {
		const trimmed = raw.trim();
		if (!trimmed || value.includes(trimmed)) return;
		update([...value, trimmed]);
	}

	function removeTag(tag: string) {
		update(value.filter((t) => t !== tag));
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' || e.key === ',') {
			e.preventDefault();
			addTag(draft);
			draft = '';
		} else if (e.key === 'Backspace' && draft === '' && value.length > 0) {
			update(value.slice(0, -1));
		}
	}

	function handleBlur() {
		if (draft.trim()) {
			addTag(draft);
			draft = '';
		}
	}
</script>

<div
	class="border-border bg-surface shadow-mini-inset focus-within:border-primary focus-within:ring-primary/20 flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border px-2.5 py-1.5 transition-all focus-within:ring-2 {disabled ? 'pointer-events-none opacity-40' : ''} {className}"
>
	{#each value as tag (tag)}
		<span class="bg-elevated text-foreground inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs">
			<span>{tag}</span>
			<button
				type="button"
				class="text-muted-foreground hover:text-danger flex items-center"
				aria-label={`移除 ${tag}`}
				{disabled}
				onclick={() => removeTag(tag)}
			>
				<span class="icon-[material-symbols--close-rounded] h-3 w-3"></span>
			</button>
		</span>
	{/each}

	<input
		type="text"
		bind:value={draft}
		{placeholder}
		{disabled}
		onkeydown={handleKeydown}
		onblur={handleBlur}
		class="text-foreground placeholder:text-faint min-w-[100px] flex-1 bg-transparent text-xs outline-none"
	/>
</div>
