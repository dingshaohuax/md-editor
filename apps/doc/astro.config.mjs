// @ts-check
import { readFileSync } from 'node:fs';
import { TLSSocket } from 'node:tls';
import { parseEnv } from 'node:util';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightThemeRapide from 'starlight-theme-rapide';
import react from '@astrojs/react';

// Astro removes its base path before Vite handles the request.
const documentsProxyPath = '^/api/documents(?:[/?]|$)';
const documentsProxy = { target: 'http://127.0.0.1:8787', changeOrigin: true };
const workerDevVars = new URL('../worker/.dev.vars', import.meta.url);

/**
 * @param {import('node:http').ClientRequest} upstream
 * @param {import('node:http').IncomingMessage} request
 */
function forwardLocalDeleteToken(upstream, request) {
	if (request.method !== 'DELETE' || !/^\/api\/documents\/\d+\/?(?:\?|$)/.test(request.url ?? '')) return;

	const { authorization, host, origin } = request.headers;
	if (authorization !== undefined || !host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)) return;
	const { socket } = request;
	if (!/^(?:::1|(?:::ffff:)?127\.0\.0\.1)$/.test(socket.remoteAddress ?? '')) return;

	const protocol = socket instanceof TLSSocket && socket.encrypted ? 'https' : 'http';
	const expectedOrigin = URL.parse(`${protocol}://${host}`)?.origin;
	if (!expectedOrigin || (origin !== undefined && origin !== expectedOrigin)) return;

	try {
		const { WRITE_TOKEN } = parseEnv(readFileSync(workerDevVars, 'utf8'));
		if (WRITE_TOKEN) upstream.setHeader('Authorization', `Bearer ${WRITE_TOKEN}`);
	} catch {
		// The Worker will reject requests without a usable token.
	}
}

// https://astro.build/config
export default defineConfig({
	site: process.env.PAGES_ORIGIN || undefined,
	base: process.env.PAGES_BASE_PATH || '/',
	vite: {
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
		{
			name: 'playground-local-delete-authorization',
			hooks: {
				'astro:config:setup': ({ command, updateConfig }) => {
					if (command !== 'dev') return;
					updateConfig({
						vite: {
							server: {
								proxy: {
									[documentsProxyPath]: {
										...documentsProxy,
										configure(proxy) {
											proxy.on('proxyReq', forwardLocalDeleteToken);
										},
									},
								},
							},
						},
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
					items: ['getting-started'],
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
