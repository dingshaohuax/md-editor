---
title: D1 文档表
description: 记录 md_editor_documents 表的建表 SQL 和 Markdown 文档树的存储规则。
---

`one-db` 数据库中的 `md_editor_documents` 表用于存储 Playground 的 Markdown 文档树。每一行都是一篇文档，既可以有自己的正文，也可以作为其他文档的上级。

## 建表 SQL

以下是添加文档别名后的表结构。还没有 `slug` 列的数据库通过 `apps/worker/migrations/0001_add_document_slug.sql` 添加该列和唯一索引，原有行的 `slug` 默认为 `NULL`。已经手动添加了 `slug` 列的数据库只需执行下面创建唯一索引的语句。

```sql
CREATE TABLE md_editor_documents (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id  INTEGER REFERENCES md_editor_documents(id) ON DELETE RESTRICT,
  title      TEXT NOT NULL,
  slug       TEXT,
  content    TEXT,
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
| `sort_order` | 同一上级下的显示顺序，默认是 `0`。 |
| `created_at`、`updated_at` | 创建和更新时间。插入时默认取当前时间，修改文档时在 `UPDATE` 中写入 `updated_at`。 |

删除有子文档的文档时，可以先移动或删除子文档，或者显式传入 `recursive=true`，在同一事务中删除目标及全部后代。`parent_id <> id` 防止文档把自己设成上级。
