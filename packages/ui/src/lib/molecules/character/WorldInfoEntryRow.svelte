<script module lang="ts">
	export interface WorldInfoEntry {
		id?: number;
		name?: string;
		comment?: string;
		keys: string[];
		secondary_keys: string[];
		content: string;
		enabled: boolean;
		constant: boolean;
		selective: boolean;
		insertion_order: number;
		case_sensitive: boolean;
		position: 'before_char' | 'after_char';
	}
</script>

<script lang="ts">
	import Button from '../../atoms/Button.svelte';
	import Checkbox from '../../atoms/Checkbox.svelte';
	import Field from '../../atoms/Field.svelte';
	import Input from '../../atoms/Input.svelte';
	import Select from '../../atoms/Select.svelte';
	import Switch from '../../atoms/Switch.svelte';
	import TagInput from '../../atoms/TagInput.svelte';
	import Textarea from '../../atoms/Textarea.svelte';

	interface Props {
		entry: WorldInfoEntry;
		onChange: (entry: WorldInfoEntry) => void;
		onDelete: () => void;
		class?: string;
	}

	let { entry, onChange, onDelete, class: className = '' }: Props = $props();

	let expanded = $state(true);

	const positionOptions = [
		{ value: 'before_char', label: '角色定義前 (before_char)' },
		{ value: 'after_char', label: '角色定義後 (after_char)' }
	];

	function patch(partial: Partial<WorldInfoEntry>) {
		onChange({ ...entry, ...partial });
	}
</script>

<div class="border-border bg-canvas/60 flex flex-col gap-2.5 rounded-md border p-3 {className}">
	<div class="flex items-center justify-between gap-2">
		<div class="flex min-w-0 flex-1 items-center gap-2.5">
			<Switch
				checked={entry.enabled}
				onCheckedChange={(checked) => patch({ enabled: checked })}
			/>
			<button
				type="button"
				class="text-foreground hover:text-primary min-w-0 flex-1 truncate text-left text-xs font-medium"
				onclick={() => (expanded = !expanded)}
			>
				{entry.comment || entry.name || entry.keys.join(', ') || '未命名條目'}
			</button>
		</div>

		<div class="flex shrink-0 items-center gap-1">
			<Button variant="ghost" size="sm" onclick={() => (expanded = !expanded)}>
				{expanded ? '收合' : '展開'}
			</Button>
			<Button variant="danger" size="sm" onclick={onDelete}>刪除</Button>
		</div>
	</div>

	{#if expanded}
		<div class="flex flex-col gap-2.5 pt-1">
			<Field label="備註 / 名稱">
				<Input
					size="sm"
					value={entry.comment ?? entry.name ?? ''}
					placeholder="條目備註（選填）"
					oninput={(e) => patch({ comment: e.currentTarget.value })}
				/>
			</Field>

			<Field label="主關鍵字 (keys)">
				<TagInput
					value={entry.keys}
					placeholder="輸入關鍵字按 Enter"
					onChange={(keys) => patch({ keys })}
				/>
			</Field>

			<Field label="次關鍵字 (secondary_keys)">
				<TagInput
					value={entry.secondary_keys}
					placeholder="輸入次關鍵字按 Enter"
					onChange={(secondary_keys) => patch({ secondary_keys })}
				/>
			</Field>

			<Field label="內容">
				<Textarea
					rows={4}
					value={entry.content}
					placeholder="觸發時插入的世界觀 / 背景內容…"
					oninput={(e) => patch({ content: e.currentTarget.value })}
				/>
			</Field>

			<div class="grid grid-cols-2 gap-3">
				<Field label="插入位置">
					<Select
						size="sm"
						options={positionOptions}
						value={entry.position}
						onValueChange={(v) => patch({ position: v as 'before_char' | 'after_char' })}
					/>
				</Field>

				<Field label="插入順序 (insertion_order)">
					<Input
						size="sm"
						type="number"
						value={entry.insertion_order}
						oninput={(e) => patch({ insertion_order: Number(e.currentTarget.value) })}
					/>
				</Field>
			</div>

			<div class="flex flex-wrap items-center gap-4 pt-1">
				<Checkbox
					checked={entry.constant}
					label="常駐 (constant)"
					onCheckedChange={(checked) => patch({ constant: checked })}
				/>
				<Checkbox
					checked={entry.selective}
					label="選擇性 (selective)"
					onCheckedChange={(checked) => patch({ selective: checked })}
				/>
				<Checkbox
					checked={entry.case_sensitive}
					label="區分大小寫 (case_sensitive)"
					onCheckedChange={(checked) => patch({ case_sensitive: checked })}
				/>
			</div>
		</div>
	{/if}
</div>
