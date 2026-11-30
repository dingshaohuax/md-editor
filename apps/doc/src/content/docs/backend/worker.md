---
title: 文档 API
description: 用 Cloudflare Worker 读写 D1 中的 Markdown 文档树。
---

Worker 位于 `apps/worker/`。Hono 负责路由和请求校验，数据访问通过 `DB` 绑定读写 [D1 文档表](../documents/)。

## 接口

| 方法与路径 | 行为 |
| --- | --- |
| `GET /api/documents` | 返回 `{ documents }`。列表包含文档和上级 ID，省略正文，按上级、`sort_order`、`id` 排序。 |
| `GET /api/documents/:id` | 返回 `{ document }`，包含正文 `content`。 |
| `POST /api/documents` | 新建文档。JSON 必填 `title`，可传 `parent_id`、`content` 和 `sort_order`。返回 `201` 和 `{ document }`。 |
| `PATCH /api/documents/:id` | 更新 JSON 中提供的字段。传 `parent_id: null` 可移到顶层，传 `content: null` 可清空正文。 |
| `DELETE /api/documents/:id` | 删除文档，成功返回 `204`。有子文档时返回 `409`。 |

写入请求带上 `Authorization: Bearer <WRITE_TOKEN>`。新建时父文档必须存在。移动时，目标上级也必须存在，且不能是文档自身或其后代。

## 本地运行

本地 Worker 通过 `DB` 直接连接 Cloudflare 上的 `md-editor` D1。Wrangler 的远程开发代理需要账号级的 `workers.dev` 子域名。首次使用时，在 Cloudflare 的 **Workers & Pages** 注册一个可用的子域名。 [Cloudflare 子域名设置](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/#configure-workersdev)

从仓库根目录登录有该数据库访问权限的 Cloudflare 账号，然后启动项目。

```bash
pnpm wrangler:login
npm run dev
```

根目录的开发命令会同时启动组件监听、文档站和 Worker。Playground 的文档列表、正文和保存请求由 Astro 开发服务器转发给本地 Worker。只启动 Worker 时可以运行 `pnpm -F md-editor-worker dev`。服务启动后，可以这样读取远程文档列表。

```bash
curl -i http://localhost:8787/api/documents
```

如果要在 Playground 保存文档，在 `apps/worker/.dev.vars` 中设置开发用的 `WRITE_TOKEN`，然后重启 Worker。点击保存时在界面输入同一个令牌。页面只在内存中保留这次输入，刷新后需要重新输入。

```dotenv
WRITE_TOKEN=local-dev-token
```

开发时的写入会更新远程 D1 中的数据。

## 部署 Worker

`apps/worker/wrangler.jsonc` 已把 `DB` 绑定配置为 `md-editor`。在该文件的 `vars.ALLOWED_ORIGIN` 中填 GitHub Pages 的来源，例如 `https://你的账号.github.io`，只填协议和主机名。

用 Wrangler 设置生产环境的 `WRITE_TOKEN` Secret，再部署 Worker。维护者在 Playground 保存时输入这个令牌。

```bash
pnpm -F md-editor-worker exec wrangler secret put WRITE_TOKEN
pnpm -F md-editor-worker deploy
```

在 GitHub 仓库的 **Settings → Secrets and variables → Actions → Variables** 新建 `PUBLIC_DOCUMENTS_API_ORIGIN`，填写部署后的 Worker 来源，例如 `https://md-editor-worker.你的子域.workers.dev`。重新运行 GitHub Pages 工作流，静态文档站的 Playground 就会在浏览器中访问这个 API。
