import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	// Consult https://svelte.dev/docs/kit/integrations
	// for more information about preprocessors
	preprocess: vitePreprocess(),
	kit: {
		// Tauri 沒有伺服器，所有路由都由 index.html 在前端處理
		adapter: adapter({ fallback: 'index.html' }),
		alias: {
			'@waifu/ui': './packages/ui/src/lib/index.ts',
			'@waifu/ui/*': './packages/ui/src/*'
		}
	}
};

export default config;
