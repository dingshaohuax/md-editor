CREATE TABLE md_editor_documents (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id  INTEGER REFERENCES md_editor_documents(id) ON DELETE RESTRICT,
  title      TEXT NOT NULL,
  slug       TEXT,
  content    TEXT NOT NULL DEFAULT '',
  html       TEXT,
  version    INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (parent_id IS NULL OR parent_id <> id)
);

CREATE UNIQUE INDEX md_editor_documents_slug_unique
ON md_editor_documents (slug)
WHERE slug IS NOT NULL;
