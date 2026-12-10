---
title: D1 文档表
description: 记录 md_editor_documents 表的建表 SQL 和 Markdown 文档树的存储规则。
---

`one-db` 数据库中的 `md_editor_documents` 表用于存储 Playground 的 Markdown 文档树。每一行都是一篇文档，既可以有自己的正文，也可以作为其他文档的上级。

## 建表 SQL

以下是包含文档别名和正文 HTML 的表结构。已有文档表通过 `0001_add_document_slug.sql` 添加 `slug` 和唯一索引，通过 `0002_add_document_html.sql` 添加 `html`。已有行的这两个字段默认为 `NULL`。

```sql
CREATE TABLE md_editor_documents (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id  INTEGER REFERENCES md_editor_documents(id) ON DELETE RESTRICT,
  title      TEXT NOT NULL,
  slug       TEXT,
  content    TEXT,
  html       TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE UNIQUE INDEX IF NOT EXISTS md_editor_documents_slug_unique
ON md_editor_documents (slug)
WHERE slug IS NOT NULL;
```

## 字段说明

| 字段 | 用途 |
| --- | --- |
| `id` | 文档 ID。新增时可以省略，由数据库自增分配。 |
| `parent_id` | 上级文档的 ID。`NULL` 表示顶层文档。 |
| `title` | 文档标题，用于侧栏和文档页面。 |
| `slug` | 文档链接别名，可为空。设置后在整棵文档树中唯一。 |
| `content` | Markdown 正文，可以为空。 |
| `html` | 保存正文时生成的 HTML，供文章页面首屏使用。 |
| `sort_order` | 同一上级下的显示顺序，默认是 `0`。 |
| `created_at`、`updated_at` | 创建和更新时间。插入时默认取当前时间，修改文档时在 `UPDATE` 中写入 `updated_at`。 |

删除有子文档的文档时，可以先移动或删除子文档，或者显式传入 `recursive=true`，在同一事务中删除目标及全部后代。`parent_id <> id` 防止文档把自己设成上级。

## 保存时生成正文 HTML

新建、导入或保存正文时，Worker 按 CommonMark 生成 HTML，通过同一条 SQL 写入 `content` 和 `html`。原文中的 HTML 标签会转义为文字，Mermaid 代码块由浏览器中的编辑器渲染为图表。打开文章时，Worker 直接读取 `html`，编辑器使用 `content`。

只更新标题、别名或排序时会复用已有 HTML。如果新标题或正文使整行加上 HTML 后超出存储预算，Worker 会保留标题和 Markdown，将 `html` 设为 `NULL`。此时文章页以 `<pre>` 展示转义后的 Markdown 原文。迁移后尚未生成 HTML 的旧文章也能这样阅读。再次保存正文或运行批量回填时，Worker 会为容量允许的文章生成 HTML。[D1 容量限制](https://developers.cloudflare.com/d1/platform/limits/)
