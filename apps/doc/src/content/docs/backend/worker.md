---
title: 文档 API
description: 用 Cloudflare Worker 读写 D1 中的 Markdown 文档树，并将附件上传到 R2。
---

Worker 位于 `apps/worker/`。Hono 负责路由和请求校验。Worker 通过 `DB` 绑定读写 [D1 文档表](../documents/)，通过 `FILES` 绑定向 `file-hub` R2 存储桶上传附件。

## 接口

| 方法与路径 | 行为 |
| --- | --- |
| `GET /api/documents` | 返回 `{ documents }`。列表包含文档 ID、上级 ID 和 `slug`，省略正文，按上级、`sort_order`、`id` 排序。 |
| `GET /api/documents/:id` | 返回 `{ document }`，包含正文 `content` 和可为空的 `slug`。 |
| `POST /api/documents` | 新建文档。JSON 必填 `title`，可传 `parent_id`、`content` 和 `sort_order`。返回 `201` 和 `{ document }`。 |
| `POST /api/documents/:id/children` | 在指定文档的子文档列表末尾插入「未命名文档」，正文为空。请求不带正文。返回 `201`、`{ document }` 和指向新文档的 `Location`。父文档不存在时返回 `404`。 |
| `POST /api/documents/assets` | 请求正文为文件，最大 50 MiB。查询参数 `folder` 为 `documents/<文档ID>` 或 `imports/<批次UUID>`，`extension` 可带 `.png` 之类的扩展名。返回 `201` 和 `{ url }`。 |
| `PATCH /api/documents/:id` | 更新 JSON 中提供的字段。传 `parent_id: null` 可移到顶层，传 `content: null` 可清空正文。 |
| `PATCH /api/documents/:id/slug` | 使用 `{ "slug": "别名" }` 设置链接别名，或 `{ "slug": null }` 清除。返回 `200` 和 `{ document }`。无效别名返回 `400`，目标不存在返回 `404`，别名已占用返回 `409`。 |
| `PATCH /api/documents/:id/position` | 使用 `target_id` 和 `placement` 移动文档。`before` 和 `after` 分别放在目标前后，`inside` 放在目标的子文档末尾。成功返回 `200` 和重新排序的 `{ documents }`。参数无效返回 `400`，文档或目标不存在返回 `404`，移向自身或后代返回 `409`。 |
| `DELETE /api/documents/:id` | 删除文档，成功返回 `204`。省略 `recursive` 或传 `recursive=false` 时，有子文档返回 `409`。传 `recursive=true` 会一并删除所有后代。目标不存在时返回 `404`，重复或无效的 `recursive` 参数返回 `400`。 |

新建文档的 `slug` 默认为 `null`。别名去除首尾空白，转为小写并使用 Unicode NFC 规范化。别名最多 80 个 Unicode 码点，可用连字符分隔字母、数字和其后的组合标记。纯 ASCII 数字保留给文档 ID 链接。Playground 使用 `/playground/<slug>/` 分享有别名的文档，其余文档使用 `/playground/<id>/`。目录链接可跳到文档内的标题，例如 `/playground/guide/#quick-start`。编辑模式下，可以从文档的三点菜单设置或清除别名。

Playground 保存正文、插入子文档、设置别名、移动和删除文档以及上传附件时自动发送固定公开令牌。调用通用新建接口或通过 `PATCH /api/documents/:id` 更新标题、上级和排序时，写入请求需带上 `Authorization: Bearer <WRITE_TOKEN>`。新建时指定的父文档必须存在。移动时，原有子文档随文档一起移动。

本地和已部署的 Playground 都可以在编辑模式下从文档的三点菜单选择「删除文档」，再在弹窗中确认。删除有子文档的文档会一并删除所有后代。

## 本地运行

本地 Worker 连接 Cloudflare 上的 `one-db` D1 和 `file-hub` R2。Wrangler 的远程开发代理需要账号级的 `workers.dev` 子域名。首次使用时，在 Cloudflare 的 **Workers & Pages** 注册一个可用的子域名。 [Cloudflare 子域名设置](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/#configure-workersdev)

从仓库根目录登录有该数据库和存储桶访问权限的 Cloudflare 账号，然后启动项目。

```bash
pnpm wrangler:login
npm run dev
```

根目录的开发命令会同时启动组件监听、文档站和 Worker。Playground 的文档请求由 Astro 开发服务器转发给本地 Worker。只启动 Worker 时可以运行 `pnpm -F md-editor-worker dev`。服务启动后，可以这样读取远程文档列表。

```bash
curl -i http://localhost:8787/api/documents
```

开发时保存文档和上传附件会分别写入远程 D1 和 R2。

## 部署 Worker

`apps/worker/wrangler.jsonc` 将 `DB` 绑定到 `one-db`，将 `FILES` 绑定到 `file-hub`。Worker 使用 Hono 的 CORS 中间件允许任意来源访问 API。数据库还没有 `slug` 列时，先应用文档别名迁移，再部署 Worker。已经手动添加该列的数据库可以直接创建唯一索引。 [Cloudflare D1 迁移](https://developers.cloudflare.com/d1/reference/migrations/)

```bash
pnpm -F md-editor-worker exec wrangler d1 migrations apply DB --remote
```

需要调用通用新建接口或更新标题、上级和排序时，用 Wrangler 设置生产环境的 `WRITE_TOKEN` Secret。

```bash
pnpm -F md-editor-worker exec wrangler secret put WRITE_TOKEN
pnpm -F md-editor-worker run deploy
```

先部署 Worker，再发布 Playground。GitHub Pages 的 `.github/workflows/deploy-pages.yml` 将 `PUBLIC_DOCUMENTS_API_ORIGIN` 设置为 `https://editor.dingshaohua.com`，Playground 通过同域的 `/api/documents` 请求文档 API。Cloudflare 将 `editor.dingshaohua.com/api/*` 路由到 `md-editor` Worker，页面和静态资源继续由 GitHub Pages 提供。
