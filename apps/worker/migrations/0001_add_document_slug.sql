ALTER TABLE md_editor_documents ADD COLUMN slug TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS md_editor_documents_slug_unique
ON md_editor_documents (slug)
WHERE slug IS NOT NULL;
