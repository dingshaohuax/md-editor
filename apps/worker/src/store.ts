export type DocumentInput = {
  parent_id?: number | null
  title?: string
  content?: string | null
  sort_order?: number
}

type DocumentSummary = {
  id: number
  parent_id: number | null
  title: string
  slug: string | null
  sort_order: number
  created_at: string
  updated_at: string
}

type Document = DocumentSummary & {
  content: string | null
}

type UpdateCheck = {
  document_exists: number
  parent_exists: number
}

const documentsTable = 'md_editor_documents'
const summaryColumns = 'id, parent_id, title, slug, sort_order, created_at, updated_at'
const documentColumns = `${summaryColumns}, content`

export async function listDocuments(db: D1Database) {
  const { results } = await db.prepare(`
    SELECT ${summaryColumns}
    FROM ${documentsTable}
    ORDER BY parent_id, sort_order, id
  `).all<DocumentSummary>()
  return results
}

export function readDocument(db: D1Database, id: number) {
  return db.prepare(`SELECT ${documentColumns} FROM ${documentsTable} WHERE id = ?`)
    .bind(id).first<Document>()
}

export function createDocument(
  db: D1Database,
  input: DocumentInput & { title: string },
  { appendToSiblings = false }: { appendToSiblings?: boolean } = {},
) {
  // At the highest sibling sort order, the new auto-incremented ID sorts last.
  return db.prepare(`
    INSERT INTO ${documentsTable} (parent_id, title, content, sort_order)
    SELECT ?1, ?2, ?3, COALESCE(?4, (
      SELECT MAX(sort_order) FROM ${documentsTable} WHERE parent_id IS ?1
    ), 0)
    WHERE ?1 IS NULL OR EXISTS (SELECT 1 FROM ${documentsTable} WHERE id = ?1)
    RETURNING ${documentColumns}
  `).bind(input.parent_id ?? null, input.title, input.content ?? null, input.sort_order ?? (appendToSiblings ? null : 0))
    .first<Document>()
}

export async function updateDocument(
  db: D1Database,
  id: number,
  input: DocumentInput,
): Promise<Document | 'not-found' | 'parent-not-found' | 'cycle'> {
  const parentId = input.parent_id ?? null
  // Check the proposed parent chain in the same statement that writes the new parent.
  const update = db.prepare(`
    WITH RECURSIVE ancestors(id, parent_id) AS (
      SELECT id, parent_id FROM ${documentsTable} WHERE id = ?2
      UNION
      SELECT document.id, document.parent_id
      FROM ${documentsTable} AS document
      JOIN ancestors ON document.id = ancestors.parent_id
    )
    UPDATE ${documentsTable}
    SET parent_id = CASE WHEN ?3 THEN ?2 ELSE parent_id END,
        title = COALESCE(?4, title),
        content = CASE WHEN ?5 THEN ?6 ELSE content END,
        sort_order = COALESCE(?7, sort_order),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?1
      AND (?2 IS NULL OR (
        EXISTS (SELECT 1 FROM ancestors)
        AND NOT EXISTS (SELECT 1 FROM ancestors WHERE id = ?1)
      ))
    RETURNING ${documentColumns}
  `).bind(
    id, parentId, input.parent_id !== undefined, input.title ?? null,
    input.content !== undefined, input.content ?? null, input.sort_order ?? null,
  )
  const check = db.prepare(`
    SELECT EXISTS (SELECT 1 FROM ${documentsTable} WHERE id = ?1) AS document_exists,
           EXISTS (SELECT 1 FROM ${documentsTable} WHERE id = ?2) AS parent_exists
  `).bind(id, parentId)

  const [updated, checked] = await db.batch([update, check]) as [
    D1Result<Document>,
    D1Result<UpdateCheck>,
  ]
  const document = updated.results[0]
  if (document) return document

  const { document_exists, parent_exists } = checked.results[0]
  if (!document_exists) return 'not-found'
  if (!parent_exists) return 'parent-not-found'
  return 'cycle'
}

export async function updateDocumentSlug(
  db: D1Database,
  id: number,
  slug: string | null,
): Promise<Document | 'not-found' | 'slug-taken'> {
  // The unique index prevents competing requests from taking the same slug.
  const update = db.prepare(`
    UPDATE OR IGNORE ${documentsTable}
    SET slug = ?2, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?1
    RETURNING ${documentColumns}
  `).bind(id, slug)
  const check = db.prepare(`SELECT id FROM ${documentsTable} WHERE id = ?`).bind(id)
  const [updated, checked] = await db.batch([update, check]) as [D1Result<Document>, D1Result<{ id: number }>]

  return updated.results[0] ?? (checked.results.length ? 'slug-taken' : 'not-found')
}

export async function deleteDocument(
  db: D1Database,
  id: number,
  recursive = false,
): Promise<'deleted' | 'has-children' | 'not-found'> {
  if (recursive) {
    const removeSubtree = db.prepare(`
      WITH RECURSIVE subtree(id) AS (
        SELECT id FROM ${documentsTable} WHERE id = ?1
        UNION
        SELECT document.id FROM ${documentsTable} AS document
        JOIN subtree ON document.parent_id = subtree.id
      )
      DELETE FROM ${documentsTable} WHERE id IN (SELECT id FROM subtree)
    `).bind(id)
    // Validate the self-referencing foreign key at the end of the same batch.
    const [, deleted] = await db.batch([db.prepare('PRAGMA defer_foreign_keys = ON'), removeSubtree])
    return deleted.meta.changes > 0 ? 'deleted' : 'not-found'
  }

  const remove = db.prepare(`
    DELETE FROM ${documentsTable}
    WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM ${documentsTable} WHERE parent_id = ?1)
    RETURNING id
  `).bind(id)
  const check = db.prepare(`SELECT id FROM ${documentsTable} WHERE id = ?`).bind(id)
  const [deleted, checked] = await db.batch<{ id: number }>([remove, check])

  if (deleted.results.length) return 'deleted'
  if (checked.results.length) return 'has-children'
  return 'not-found'
}
