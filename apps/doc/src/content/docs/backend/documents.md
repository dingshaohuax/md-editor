---
title: D1 文档表
description: 记录 md_editor_documents 表的建表 SQL 和 Markdown 文档树的存储规则。
---

`one-db` 数据库中的 `md_editor_documents` 表用于存储 Playground 的 Markdown 文档树。每一行都是一篇文档，既可以有自己的正文，也可以作为其他文档的上级。

## 建表 SQL

```sql
CREATE TABLE md_editor_documents (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id  INTEGER REFERENCES md_editor_documents(id) ON DELETE RESTRICT,
  title      TEXT NOT NULL,
  content    TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (parent_id IS NULL OR parent_id <> id)
);
```

## 字段说明

| 字段 | 用途 |
| --- | --- |
| `id` | 文档 ID。新增时可以省略，由数据库自增分配。 |
| `parent_id` | 上级文档的 ID。`NULL` 表示顶层文档。 |
| `title` | 文档标题，用于侧栏和文档页面。 |
| `content` | Markdown 正文，可以为空。 |
| `sort_order` | 同一上级下的显示顺序，默认是 `0`。 |
| `created_at`、`updated_at` | 创建和更新时间。插入时默认取当前时间，修改文档时在 `UPDATE` 中写入 `updated_at`。 |

如果某篇文档还有子文档，需要先移动或删除子文档，才能删除这篇文档。`parent_id <> id` 防止文档把自己设成上级。
