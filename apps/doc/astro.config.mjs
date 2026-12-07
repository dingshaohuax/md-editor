// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightThemeRapide from 'starlight-theme-rapide';
import react from '@astrojs/react';

// Astro removes its base path before Vite handles the request.
const documentsProxyPath = '^/api/documents(?:[/?]|$)';
const documentsProxy = { target: 'http://127.0.0.1:8787', changeOrigin: true };

// https://astro.build/config
export default defineConfig({
	site: 'https://editor.dingshaohua.com',
	devToolbar: {
		enabled: false,
	},
	server: {
		host: true,
	},
	vite: {
		css: {
			// Features.Nesting in Lightning CSS.
			lightningcss: { include: 1 },
		},
		server: {
			proxy: {
					[documentsProxyPath]: documentsProxy,
			},
		},
		optimizeDeps: {
			// Serve React's CommonJS client entry as ESM during development.
			include: ['react-dom/client'],
		},
	},
	integrations: [
		{
			name: 'playground-document-routes',
			hooks: {
				'astro:config:setup': ({ command, injectRoute }) => {
					if (command !== 'dev') return;
					injectRoute({
						pattern: '/playground/[document]',
						entrypoint: new URL('./src/pages/playground.astro', import.meta.url),
						prerender: false,
					});
				},
			},
		},
		react(),
		starlight({
			title: 'Md Editor',
			description: '从 pnpm 工作区、组件库构建到文档和发布的 React 组件库工程模板。',
			defaultLocale: 'zh-CN',
			locales: {
				// 根路径直接映射为中文
				root: {
					label: '简体中文',
					lang: 'zh-CN',
				},
			},
			components: { Head: './src/components/starlight-head.astro' },
			sidebar: [
				{
					label: '项目基建',
					items: ['foundation', 'foundation/workspace', 'foundation/site', 'foundation/delivery'],
				},
				{
					label: '组件使用',
					items: ['getting-started', 'playground-guide'],
				},
				{
					label: '后端',
				items: ['backend/documents', 'backend/worker'],
				},
			],
			plugins: [starlightThemeRapide()],
			customCss: ['./src/styles/custom.css'],
		})
	],
});
