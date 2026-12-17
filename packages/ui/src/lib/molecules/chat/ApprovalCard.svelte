<script lang="ts">
	import Badge from '../../atoms/Badge.svelte';
	import Button from '../../atoms/Button.svelte';

	type Status = 'pending' | 'approved' | 'rejected' | 'expired' | 'cancelled';

	interface Props {
		tool: string;
		args?: string | Record<string, unknown> | null;
		status: Status;
		expiresAt: number;
		agent?: string;
		running?: boolean;
		result?: unknown;
		error?: string;
		onDecide: (approve: boolean) => Promise<unknown>;
		class?: string;
	}

	let {
		tool,
		args = null,
		status,
		expiresAt,
		agent = undefined,
		running = false,
		result = undefined,
		error = undefined,
		onDecide,
		class: className = ''
	}: Props = $props();

	let nowSec = $state(Math.floor(Date.now() / 1000));
	let submitting = $state(false);
	let decideError = $state<string | null>(null);
	let argsExpanded = $state(false);
	let resultExpanded = $state(false);

	function format(value: unknown): string {
		if (value == null) return '';
		if (typeof value === 'string') {
			try {
				return JSON.stringify(JSON.parse(value), null, 2);
			} catch {
				return value;
			}
		}
		return JSON.stringify(value, null, 2);
	}

	const argsText = $derived(format(args));
	const argsLines = $derived(argsText.split('\n'));
	const isArgsLong = $derived(argsLines.length > 6 || argsText.length > 240);
	const displayedArgs = $derived(
		isArgsLong && !argsExpanded ? `${argsLines.slice(0, 6).join('\n')}\n…` : argsText
	);

	const resultText = $derived(error !== undefined ? error : format(result));
	const resultLines = $derived(resultText.split('\n'));
	const isResultLong = $derived(resultLines.length > 12 || resultText.length > 600);
	const displayedResult = $derived(
		isResultLong && !resultExpanded ? `${resultLines.slice(0, 12).join('\n')}\n…` : resultText
	);

	const remaining = $derived(Math.max(0, Math.ceil(expiresAt - nowSec)));
	const buttonsDisabled = $derived(status !== 'pending' || submitting || remaining === 0);

	const statusMeta: Record<
		Exclude<Status, 'pending'>,
		{ label: string; variant: 'primary' | 'danger' | 'muted' }
	> = {
		approved: { label: '已允許', variant: 'primary' },
		rejected: { label: '已拒絕', variant: 'danger' },
		expired: { label: '已過期', variant: 'muted' },
		cancelled: { label: '已取消', variant: 'muted' }
	};

	$effect(() => {
		if (status !== 'pending') return;
		nowSec = Math.floor(Date.now() / 1000);
		const timer = setInterval(() => {
			nowSec = Math.floor(Date.now() / 1000);
		}, 1000);
		return () => clearInterval(timer);
	});

	async function handleDecide(approve: boolean) {
		submitting = true;
		decideError = null;
		try {
			await onDecide(approve);
		} catch (e) {
			decideError = String(e);
		} finally {
			submitting = false;
		}
	}
</script>

<div
	class="bg-surface border-border my-1.5 flex flex-col gap-2.5 rounded-md border px-3.5 py-3 text-sm {className}"
>
	<div class="flex items-center justify-between gap-2">
		<div class="flex min-w-0 items-center gap-2">
			<span class="icon-[material-symbols--shield-outline-rounded] text-primary h-4 w-4 shrink-0"></span>
			{#if agent}
				<Badge variant="muted" class="shrink-0">{agent}</Badge>
			{/if}
			<span class="text-foreground truncate font-mono text-xs font-semibold">{tool}</span>
		</div>

		<div class="flex shrink-0 items-center gap-1.5">
			{#if status === 'pending'}
				<Badge variant={remaining <= 10 ? 'danger' : 'muted'}>
					{remaining > 0 ? `剩餘 ${remaining} 秒` : '已逾時'}
				</Badge>
			{:else}
				<Badge variant={statusMeta[status].variant}>
					{statusMeta[status].label}
				</Badge>
				{#if status === 'approved' && !running && error}
					<Badge variant="danger">失敗</Badge>
				{/if}
			{/if}
		</div>
	</div>

	{#if argsText.length > 0}
		<div class="bg-canvas/70 border-border rounded-sm border px-2.5 py-2">
			<div class="mb-1 flex items-center justify-between">
				<span class="text-faint text-[10px] tracking-wide uppercase">參數</span>
				{#if isArgsLong}
					<button
						type="button"
						class="text-primary hover:underline text-xs"
						onclick={() => (argsExpanded = !argsExpanded)}
					>
						{argsExpanded ? '收合參數' : '展開參數'}
					</button>
				{/if}
			</div>
			<pre class="text-muted-foreground max-h-60 overflow-auto font-mono text-xs leading-relaxed"><code>{displayedArgs}</code></pre>
		</div>
	{/if}

	{#if decideError}
		<p class="text-danger text-xs">{decideError}</p>
	{/if}

	{#if status === 'pending'}
		<div class="flex items-center justify-end gap-2">
			<Button variant="danger" size="sm" disabled={buttonsDisabled} onclick={() => handleDecide(false)}>
				拒絕
			</Button>
			<Button variant="primary" size="sm" disabled={buttonsDisabled} onclick={() => handleDecide(true)}>
				允許
			</Button>
		</div>
	{:else if status === 'approved' && running}
		<div class="text-muted-foreground flex items-center gap-2 text-xs">
			<svg class="h-3.5 w-3.5 animate-spin" viewBox="0 0 16 16" fill="none">
				<circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5" opacity="0.3" />
				<path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
			</svg>
			<span>執行中…</span>
		</div>
	{:else if status === 'approved' && !running && resultText.length > 0}
		<div class="bg-canvas/70 border-border rounded-sm border px-2.5 py-2">
			<div class="mb-1 flex items-center justify-between">
				<span class="text-faint text-[10px] tracking-wide uppercase">
					{error !== undefined ? '錯誤' : '執行結果'}
				</span>
				{#if isResultLong}
					<button
						type="button"
						class="text-primary hover:underline text-xs"
						onclick={() => (resultExpanded = !resultExpanded)}
					>
						{resultExpanded ? '收合結果' : '展開結果'}
					</button>
				{/if}
			</div>
			<pre
				class="max-h-60 overflow-auto font-mono text-xs leading-relaxed {error !== undefined ? 'text-danger' : 'text-foreground'}"
			><code>{displayedResult}</code></pre>
		</div>
	{/if}
</div>
