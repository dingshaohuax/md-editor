// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightThemeRapide from 'starlight-theme-rapide';
import react from '@astrojs/react';

// Astro removes its base path before Vite handles the request.
const documentsProxyPath = '^/api/documents(?:[/?]|$)';
const playgroundArticleProxyPath = '^/playground/[^/?]+/?(?:\\?|$)';
const documentsProxy = { target: 'http://127.0.0.1:8787', changeOrigin: true };

// https://astro.build/config
export default defineConfig({
	site: 'https://editor.dingshaohua.com',
	redirects: { '/technical': '/foundation/' },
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
			strictPort: true,
			proxy: {
					[documentsProxyPath]: documentsProxy,
				[playgroundArticleProxyPath]: { target: documentsProxy.target },
			},
		},
		optimizeDeps: {
			// Serve React's CommonJS client entry as ESM during development.
			include: ['react-dom/client'],
		},
	},
	integrations: [
		react(),
		starlight({
			title: 'Md Editor',
			description: 'Md Editor 的功能介绍、使用指南和开发文档。',
			defaultLocale: 'zh-CN',
			locales: {
				// 根路径直接映射为中文
				root: {
					label: '简体中文',
					lang: 'zh-CN',
				},
			},
			components: {
				Head: './src/components/starlight-head.astro',
				Hero: './src/components/home-hero.astro',
			},
			sidebar: [
				{
					label: '产品介绍',
					items: ['product', 'playground-guide'],
				},
				{
					label: '使用说明',
					items: ['getting-started', 'editing', 'diagrams', 'media', 'editor-props', 'custom-blocks', 'utilities'],
				},
				{
					label: '项目基建',
					items: [
						'foundation',
						'foundation/workspace',
						'foundation/site',
						'backend/documents',
						'backend/worker',
						'foundation/delivery',
					],
				},
			],
			plugins: [starlightThemeRapide()],
			customCss: ['./src/styles/custom.css'],
		})
	],
});
