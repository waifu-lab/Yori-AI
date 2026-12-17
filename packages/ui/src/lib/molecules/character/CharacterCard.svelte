<script lang="ts">
	import Badge from '../../atoms/Badge.svelte';
	import Button from '../../atoms/Button.svelte';

	interface Props {
		name: string;
		avatarUrl: string | null;
		tags: string[];
		creator: string;
		version: string;
		descriptionPreview: string;
		active: boolean;
		onToggleActive: () => void;
		onEdit: () => void;
		onExportPng: () => void;
		onExportJson: () => void;
		onDelete: () => void;
		class?: string;
	}

	let {
		name,
		avatarUrl,
		tags,
		creator,
		version,
		descriptionPreview,
		active,
		onToggleActive,
		onEdit,
		onExportPng,
		onExportJson,
		onDelete,
		class: className = ''
	}: Props = $props();
</script>

<article
	class="bg-surface flex flex-col overflow-hidden rounded-md border transition-colors {active
		? 'border-primary ring-primary/25 ring-1'
		: 'border-border'} {className}"
>
	<div class="flex gap-3 p-3.5">
		<div class="bg-elevated flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md">
			{#if avatarUrl}
				<img src={avatarUrl} alt={name} class="h-full w-full object-cover" />
			{:else}
				<span class="icon-[material-symbols--person-outline-rounded] text-muted-foreground h-8 w-8"></span>
			{/if}
		</div>

		<div class="min-w-0 flex-1">
			<div class="flex items-start justify-between gap-2">
				<h3 class="text-foreground truncate text-sm font-semibold" title={name}>{name}</h3>
				{#if active}
					<Badge variant="primary" class="shrink-0">啟用中</Badge>
				{/if}
			</div>

			{#if creator || version}
				<p class="text-muted-foreground mt-0.5 truncate text-xs">
					{[creator, version ? `v${version}` : ''].filter(Boolean).join(' · ')}
				</p>
			{/if}

			{#if descriptionPreview}
				<p class="text-muted-foreground mt-1.5 line-clamp-2 text-xs leading-relaxed">
					{descriptionPreview}
				</p>
			{/if}
		</div>
	</div>

	{#if tags.length > 0}
		<div class="flex flex-wrap gap-1 px-3.5 pb-2.5">
			{#each tags as tag (tag)}
				<Badge variant="muted">{tag}</Badge>
			{/each}
		</div>
	{/if}

	<div class="border-border mt-auto flex flex-wrap items-center justify-between gap-1.5 border-t px-3 py-2">
		<div class="flex items-center gap-1">
			<Button variant={active ? 'secondary' : 'primary'} size="sm" onclick={onToggleActive}>
				{active ? '停用' : '啟用'}
			</Button>
			<Button variant="ghost" size="sm" onclick={onEdit}>編輯</Button>
		</div>

		<div class="flex items-center gap-1">
			<Button variant="ghost" size="sm" onclick={onExportPng} title="匯出 PNG">PNG</Button>
			<Button variant="ghost" size="sm" onclick={onExportJson} title="匯出 JSON">JSON</Button>
			<Button variant="danger" size="sm" onclick={onDelete}>刪除</Button>
		</div>
	</div>
</article>
