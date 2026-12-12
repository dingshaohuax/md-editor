---
title: 文档 API
description: 用 Cloudflare Worker 读写 D1 中的 Markdown 文档树，并将附件上传到 R2。
---

Worker 位于 `apps/worker/`。Hono 负责路由和请求校验。Worker 通过 `DB` 绑定读写 [D1 文档表](../documents/)，通过 `FILES` 绑定向 `file-hub` R2 存储桶上传附件。

## 接口

<div class="parameter-table">

| 方法与路径 | 行为 |
| --- | --- |
| `GET /api/documents` | 返回 `{ documents }`。列表包含文档 ID、上级 ID、标题 `title`、版本号 `version` 和 `slug`，省略正文，按上级、`sort_order`、`id` 排序。移动和导入返回的列表使用相同字段。 |
| `GET /api/documents/:id` | 按数字 ID 返回 `{ document }`，包含标题 `title`、正文 `content`、版本号 `version` 和可为空的 `slug`。目标不存在时返回 `404`。 |
| `POST /api/documents` | 新建文档。JSON 必填 `title`，可传 `parent_id`、`content` 和 `sort_order`。省略 `content` 时正文默认为 `""`。返回 `201`、`{ document }` 和指向新文档的 `Location`。指定的父文档不存在时返回 `409`。 |
| `POST /api/documents/:id/children` | 在指定文档的子文档列表末尾插入「未命名文档」，正文为空。请求不带正文。返回 `201`、`{ document }` 和指向新文档的 `Location`。父文档不存在时返回 `404`。 |
| `POST /api/documents/import` | 批量导入 Markdown 文档树。返回 `201` 和 `{ documents, imported_ids }`。 |
| `POST /api/documents/assets` | 请求正文为文件，最大 50 MiB。`folder` 为 `documents/<文档ID>` 或 `imports/<批次UUIDv4>`，`filename` 传包含扩展名的原文件名。旧客户端可继续只传 `folder` 和 `extension`。返回 `201` 和 `{ url }`。 |
| `PATCH /api/documents/:id` | 更新 JSON 中提供的字段。修改标题或正文时须提交读取时的 `version`。传 `parent_id: null` 可移到顶层。省略 `content` 保留原正文，传 `content: ""` 清空正文。返回 `200` 和 `{ document }`。文档不存在时返回 `404`，版本冲突、上级不存在或移动会造成循环时返回 `409`。 |
| `PATCH /api/documents/:id/slug` | 使用 `{ "slug": "别名" }` 设置链接别名，或 `{ "slug": null }` 清除。返回 `200` 和 `{ document }`。无效别名返回 `400`，目标不存在返回 `404`，别名已占用返回 `409`。 |
| `PATCH /api/documents/:id/position` | 使用 `target_id` 和 `placement` 移动文档。`before` 和 `after` 分别放在目标前后，`inside` 放在目标的子文档末尾。成功返回 `200` 和重新排序的 `{ documents }`。参数无效返回 `400`，文档或目标不存在返回 `404`，移向自身或后代返回 `409`。 |
| `DELETE /api/documents/:id` | 删除文档，成功返回 `204`。省略 `recursive` 或传 `recursive=false` 时，有子文档返回 `409`。传 `recursive=true` 会一并删除所有后代。目标不存在时返回 `404`，重复或无效的 `recursive` 参数返回 `400`。 |

</div>

新建文档的 `slug` 默认为 `null`。别名去除首尾空白，转为小写并使用 Unicode NFC 规范化。别名最多 80 个 Unicode 码点，可用连字符分隔字母、数字和其后的组合标记。纯 ASCII 数字保留给文档 ID 链接。Playground 使用 `/playground/<slug>/` 分享有别名的文档，其余文档使用 `/playground/<id>/`。目录链接可跳到文档内的标题，例如 `/playground/guide/#quick-start`。编辑模式下，可以从文档的三点菜单设置或清除别名。

## 保存标题和正文

先用 `GET /api/documents/:id` 读取文档。标题和正文共用一个版本号。提交时携带这次读取的 `document.version`。Playground 自动保存时只提交有改动的字段，手动保存时始终带上完整的 `content`，让 Worker 重新生成正文 HTML。假设读到的版本是 `7`，只修改正文时，向同一地址发送以下 `PATCH` 请求体。

```json
{ "version": 7, "content": "# 修改后的完整正文" }
```

同时修改标题和正文时，在同一请求中加入 `title`。版本校验通过后，只要标题或正文与数据库中的值不同，版本号就从 `7` 变为 `8`，两者同时变化也只加 1。

如果提交的标题和正文都没有变化，接口仍返回 `200`，版本号保持为 `7`。单独更新上级、排序或别名也不会改变版本号。下次编辑以响应中的 `document` 和 `document.version` 为准，无需自行推算版本号。

- `400` 表示请求无效。新建或更新文档时，`content` 只接受字符串，传 `null` 会被拒绝。更新标题或正文时，`version` 必须是非负安全整数，清空正文时也要提供。
- `409` 且 `code` 为 `version_conflict` 表示版本号不匹配，即使提交的值与当前值相同，服务器也会拒绝写入。先备份未保存的修改，再重新读取文档，核对并合并差异后再保存。不要只替换版本号重发旧内容。

## 文章页面

`GET /playground/<id>/` 和 `GET /playground/<slug>/` 返回 HTML。页面的 `<title>` 和正文上方的一级标题均使用文档标题，`rel="canonical"` 指向带别名的地址，未设置别名时指向数字 ID 地址。文档标识无效或找不到对应文档时返回 `404`。需要读取 Markdown 源文时，使用 `GET /api/documents/:id` 获取 JSON 中的 `document.content`。

Worker 使用保存时生成的 HTML 展示正文。如果演示入口的模板暂时不可用，Worker 会返回独立阅读页，并提供「打开编辑器」链接。[正文 HTML 的生成与回退规则](../documents/#保存时生成正文-html)

## 批量导入与附件

导入接口接收 JSON。`parent_id` 传 `null` 时导入到顶层，传数字 ID 时导入到该文档下。`documents` 按父文档在前的顺序提交，每项包含 `title`、`content` 和 `parent_index`。`parent_index` 为 `null` 时使用 `parent_id`，其余情况使用同一批次中较早条目的下标，从 `0` 开始。

```json
{
  "parent_id": null,
  "documents": [
    { "parent_index": null, "title": "指南", "content": "# 指南" },
    { "parent_index": 0, "title": "安装", "content": "# 安装" }
  ]
}
```

响应中的 `documents` 是更新后的文档列表，`imported_ids` 按输入顺序列出新文档的 ID。格式无效返回 `400`，指定的上级文档不存在返回 `404`。每批最多 1,000 篇，请求体最多 32 MiB。标题和正文以 UTF-8 计，每篇合计最多 1,900,000 字节，每批合计最多 20 MiB。超限返回 `413`。

上传时提供原文件名，R2 对象键用下划线连接 12 位随机十六进制前缀和原文件名，例如 `md-editor/documents/6/2df902433dc8_前端的全栈之路.md`。响应 URL 保留中文，并对空格、括号和 `#` 等字符转义。编辑时上传的附件使用 `documents/<文档ID>`。Playground 导入 ZIP 时，先把引用的包内资源上传到 `imports/<批次UUIDv4>`，再用改写了资源链接的正文提交文档树。

要更换媒体和 ZIP 导入资源的公共地址，在 `apps/worker/wrangler.jsonc` 中更新 `vars.ASSET_BASE_URL` 并重新部署。新上传的资源会使用这个地址。

## 写入授权

读取接口可直接调用。写入接口要求 `Authorization` 请求头。Playground 保存标题和正文、插入子文档、设置别名、移动和删除文档、批量导入及上传附件时会自动发送演示令牌。通过 `POST /api/documents` 通用新建文档，或通过 `PATCH /api/documents/:id` 直接更新上级或排序时，必须使用 `Authorization: Bearer <WRITE_TOKEN>`。

「复制给 AI」生成的说明包含 API 基础地址、请求示例，以及 Playground 写入操作可直接使用的公开演示授权头。它不会读取或复制私密的 `WRITE_TOKEN`。需要私密令牌的操作，请在客户端环境中设置 `WRITE_TOKEN`，值须与 Worker 的配置一致。带 JSON 请求体的请求使用 `Content-Type: application/json`。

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

`apps/worker/wrangler.jsonc` 将 `DB` 绑定到 `one-db`，将 `FILES` 绑定到 `file-hub`。Worker 使用 Hono 的 CORS 中间件允许任意来源访问 API。

仅在新数据库中执行一次 [`apps/worker/schema.sql`](../documents/#建表-sql)，创建文档表和别名唯一索引。已有文档表的数据库跳过这一步。

```bash
pnpm -F md-editor-worker exec wrangler d1 execute DB --remote --file=schema.sql
```

需要调用通用新建接口或直接更新上级和排序时，先用 Wrangler 配置生产环境的 `WRITE_TOKEN`。已配置时跳过第一条命令。先部署 Worker，再发布 Playground。

```bash
pnpm -F md-editor-worker exec wrangler secret put WRITE_TOKEN
pnpm -F md-editor-worker run deploy
```

Worker 会在保存正文时一并写入 HTML。如需批量补全缺失的 HTML 缓存，可在本机使用 Node.js 24 运行以下命令。`--remote` 将生成结果写入远程 D1。

```bash
pnpm -F md-editor-worker run render:missing --remote
```

上面的 `deploy` 命令会把生产站点的 `/api/*` 和 `/playground/*` 绑定到 `md-editor`。带文档 ID 或别名的地址由 Worker 返回文章 HTML，`/playground/`、`/playground/?document=1` 等入口由 Worker 从同域的 GitHub Pages 读取静态模板。本地开发时，Astro 直接提供模板。GitHub Pages 的 `.github/workflows/deploy-pages.yml` 将 `PUBLIC_DOCUMENTS_API_ORIGIN` 设置为 `https://editor.dingshaohua.com`，Playground 通过同域的 `/api/documents` 请求文档 API。
