# md-editor

React 组件库模板，包含组件构建、文档、在线演示和发布配置。

具体请看[文档手册](https://editor.dingshaohua.com/)。

## 本地开发

用 Node.js 24 和根 `package.json` 指定的 pnpm，在仓库根目录运行。首次启动使用有 `one-db` D1 和 `file-hub` R2 访问权限的 Cloudflare 账号，先在 Workers & Pages 注册账号的 `workers.dev` 子域名。 [Cloudflare 子域名设置](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/#configure-workersdev)

```bash
pnpm install
pnpm wrangler:login
npm run dev
```

`npm run dev` 和 `pnpm dev` 都会先构建组件库，再启动组件监听、文档站和 Worker。用终端显示的地址打开文档站，Worker API 默认在 `http://localhost:8787`，从远程 D1 读写文档并上传附件到远程 R2。
