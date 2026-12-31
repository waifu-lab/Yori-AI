<script lang="ts">
import { listen } from '@tauri-apps/api/event'
import { AppShell, SettingsLayout, Sidebar } from '@waifu/ui'
import { onMount } from 'svelte'
import { goto } from '$app/navigation'
import { page } from '$app/state'
import type { LayoutProps } from './$types'

const advancedNav = [
	{
		href: '/settings/context',
		label: 'Context',
		icon: 'icon-[material-symbols--article-outline-rounded]'
	},
	{
		href: '/settings/platforms',
		label: '通訊平台',
		icon: 'icon-[material-symbols--forum-outline-rounded]'
	},
	{
		href: '/settings/node',
		label: 'Node',
		icon: 'icon-[material-symbols--account-tree-outline-rounded]'
	},
	{
		href: '/settings/mcp',
		label: 'MCP',
		icon: 'icon-[material-symbols--hub-outline]'
	},
	{
		href: '/settings/plugins',
		label: '外掛',
		icon: 'icon-[material-symbols--extension-outline-rounded]'
	},
	{
		href: '/settings/skills',
		label: '技能',
		icon: 'icon-[material-symbols--auto-awesome-outline-rounded]'
	},
	{
		href: '/settings/agents',
		label: '子 Agent',
		icon: 'icon-[material-symbols--groups-outline-rounded]'
	},
	{
		href: '/settings/workers',
		label: 'Worker',
		icon: 'icon-[material-symbols--engineering-outline-rounded]'
	},
	{
		href: '/settings/security',
		label: '安全',
		icon: 'icon-[material-symbols--shield-outline-rounded]'
	},
	{
		href: '/settings/debug',
		label: 'Debug',
		icon: 'icon-[material-symbols--bug-report-outline-rounded]'
	}
]

const settingsNav = [
	{
		href: '/settings',
		label: '一般',
		icon: 'icon-[material-symbols--settings-outline-rounded]'
	},
	{
		href: '/settings/waifu',
		label: 'Waifu',
		icon: 'icon-[material-symbols--dns-outline]'
	},
	{
		href: '/settings/characters',
		label: '角色',
		icon: 'icon-[material-symbols--id-card-outline-rounded]'
	},
	{
		href: '/settings/ai',
		label: 'AI 模型',
		icon: 'icon-[material-symbols--smart-toy-outline-rounded]'
	},
	{
		href: '/settings/proactive',
		label: '主動互動',
		icon: 'icon-[material-symbols--favorite-outline-rounded]'
	},
	{
		href: '/settings/reminders',
		label: '提醒',
		icon: 'icon-[material-symbols--alarm-outline-rounded]'
	},
	{
		href: '/settings/voice',
		label: '語音',
		icon: 'icon-[material-symbols--mic-outline-rounded]'
	},
	{
		href: '/settings/live2d',
		label: 'Live2D',
		icon: 'icon-[material-symbols--person-outline-rounded]'
	},
	{
		href: '/settings/memory',
		label: '記憶',
		icon: 'icon-[material-symbols--psychology-outline-rounded]'
	},
	{
		href: '/settings/appearance',
		label: '外觀',
		icon: 'icon-[material-symbols--palette-outline]'
	},
	{
		href: '/settings/advanced',
		label: '進階',
		icon: 'icon-[material-symbols--tune-rounded]',
		children: advancedNav
	},
	{
		href: '/settings/about',
		label: '關於',
		icon: 'icon-[material-symbols--info-outline-rounded]'
	}
]

let { children }: LayoutProps = $props()

onMount(() => {
	const unlisten = listen<string>('settings-navigate', (e) => void goto(e.payload))
	return () => void unlisten.then((off) => off())
})

const currentNav = $derived(
	[...settingsNav, ...advancedNav]
		.toSorted((a, b) => b.href.length - a.href.length)
		.find(
			(n) =>
				page.url.pathname === n.href ||
				page.url.pathname.startsWith(`${n.href}/`)
		) ?? settingsNav[0]
)
</script>

<AppShell.Root>
	<AppShell.Sidebar class="w-[200px]">
		<Sidebar items={settingsNav} currentPath={page.url.pathname} />
	</AppShell.Sidebar>

	<AppShell.Content class="overflow-y-auto">
		<SettingsLayout.Root title={currentNav.label} icon={currentNav.icon}>
			{@render children()}
		</SettingsLayout.Root>
	</AppShell.Content>
</AppShell.Root>
