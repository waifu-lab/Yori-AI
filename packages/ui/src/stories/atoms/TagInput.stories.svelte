<script module>
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import TagInput from '$lib/atoms/TagInput.svelte';

	const { Story } = defineMeta({
		title: 'Atoms/TagInput',
		component: TagInput,
		tags: ['autodocs']
	});
</script>

<script lang="ts">
	let tags = $state(['原創', 'AI', '日常']);
	let emptyTags = $state<string[]>([]);
</script>

<Story name="Default" asChild>
	<div class="max-w-md p-6">
		<TagInput bind:value={tags} />
	</div>
</Story>

<Story name="Empty" asChild>
	<div class="max-w-md p-6">
		<TagInput bind:value={emptyTags} placeholder="輸入關鍵字按 Enter…" />
	</div>
</Story>
