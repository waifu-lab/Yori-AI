<script module>
	import { defineMeta } from '@storybook/addon-svelte-csf';
	import * as Character from '$lib/molecules/character/index.js';

	const { Story } = defineMeta({
		title: 'Molecules/Character',
		component: Character.Card,
		tags: ['autodocs']
	});
</script>

<script lang="ts">
	import type { WorldInfoEntry } from '$lib/molecules/character/index.js';

	let entry = $state<WorldInfoEntry>({
		comment: '星辰學院',
		keys: ['星辰學院', '學院'],
		secondary_keys: ['魔法'],
		content: '星辰學院是位於浮空島上的古老魔法研究機構。',
		enabled: true,
		constant: false,
		selective: true,
		insertion_order: 100,
		case_sensitive: false,
		position: 'before_char'
	});
</script>

<Story name="Character Card — Grid" asChild>
	<div class="grid max-w-3xl grid-cols-2 gap-4 p-6">
		<Character.Card
			name="Yori"
			avatarUrl={null}
			tags={['助手', '日常', '溫柔']}
			creator="Waifu Lab"
			version="1.0"
			descriptionPreview="溫柔細心的桌面夥伴，會在你寫程式的時候陪你聊天並幫忙處理大小事。"
			active={true}
			onToggleActive={() => {}}
			onEdit={() => {}}
			onExportPng={() => {}}
			onExportJson={() => {}}
			onDelete={() => {}}
		/>
		<Character.Card
			name="Kaguya"
			avatarUrl={null}
			tags={['古風', '奇幻']}
			creator="Waifu Lab"
			version="2.1"
			descriptionPreview="來自月宮的旅人，對現代科技充滿好奇心。"
			active={false}
			onToggleActive={() => {}}
			onEdit={() => {}}
			onExportPng={() => {}}
			onExportJson={() => {}}
			onDelete={() => {}}
		/>
	</div>
</Story>

<Story name="World Info Entry Row" asChild>
	<div class="max-w-2xl p-6">
		<Character.WorldInfoEntryRow
			{entry}
			onChange={(next) => (entry = next)}
			onDelete={() => {}}
		/>
	</div>
</Story>
