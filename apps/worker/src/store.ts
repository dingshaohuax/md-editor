import { documentTextBudget, renderDocumentHtml } from './document-html'

export type DocumentInput = {
  parent_id?: number | null
  title?: string
  content?: string
  sort_order?: number
  version?: number
}

export type DocumentPlacement = 'before' | 'after' | 'inside'

export type ImportedDocument = {
  parent_index: number | null
  title: string
  content: string
}

type DocumentSummary = {
  id: number
  parent_id: number | null
  title: string
  version: number
  slug: string | null
  sort_order: number
  created_at: string
  updated_at: string
}

type Document = DocumentSummary & {
  content: string
}

export type PlaygroundArticle = Pick<Document, 'id' | 'slug' | 'title' | 'content' | 'version'> & { html: string | null }

type UpdateCheck = {
  version: number
  parent_exists: number
}

type PositionCheck = {
  document_exists: number
  target_exists: number
  cycle: number
}

const documentsTable = 'md_editor_documents'
const summaryColumns = 'id, parent_id, title, version, slug, sort_order, created_at, updated_at'
const documentColumns = `${summaryColumns}, content`

const listDocumentsQuery = `
  SELECT ${summaryColumns}
  FROM ${documentsTable}
  ORDER BY parent_id, sort_order, id
`

export async function listDocuments(db: D1Database) {
  const { results } = await db.prepare(listDocumentsQuery).all<DocumentSummary>()
  return results
}

export function readDocument(db: D1Database, id: number) {
  return db.prepare(`SELECT ${documentColumns} FROM ${documentsTable} WHERE id = ?`)
    .bind(id).first<Document>()
}

export function readPlaygroundArticle(db: D1Database, key: number | string) {
  const column = typeof key === 'number' ? 'id' : 'slug'
  return db.prepare(`SELECT id, slug, title, content, html, version FROM ${documentsTable} WHERE ${column} = ?`)
    .bind(key).first<PlaygroundArticle>()
}

export function createDocument(
  db: D1Database,
  input: DocumentInput & { title: string },
  { appendToSiblings = false }: { appendToSiblings?: boolean } = {},
) {
  const content = input.content ?? ''
  // At the highest sibling sort order, the new auto-incremented ID sorts last.
  return db.prepare(`
    INSERT INTO ${documentsTable} (parent_id, title, content, html, sort_order)
    SELECT ?1, ?2, ?3, ?4, COALESCE(?5, (
      SELECT MAX(sort_order) FROM ${documentsTable} WHERE parent_id IS ?1
    ), 0)
    WHERE ?1 IS NULL OR EXISTS (SELECT 1 FROM ${documentsTable} WHERE id = ?1)
    RETURNING ${documentColumns}
  `).bind(
    input.parent_id ?? null, input.title, content,
    renderDocumentHtml(content, input.title), input.sort_order ?? (appendToSiblings ? null : 0),
  ).first<Document>()
}

export async function importDocuments(db: D1Database, parentId: number | null, documents: ImportedDocument[]) {
  // Successful inserts in the batch advance the document ID by one. A child can
  // locate its imported parent by counting back from the current ID high-water mark.
  const insert = db.prepare(`
    WITH target(parent_id) AS MATERIALIZED (
      SELECT CASE WHEN ?2 IS NULL THEN ?1 ELSE MAX(
        COALESCE((SELECT seq FROM sqlite_sequence WHERE name = '${documentsTable}'), 0),
        COALESCE((SELECT MAX(id) FROM ${documentsTable}), 0)
      ) - ?2 END
      WHERE ?1 IS NULL OR EXISTS (SELECT 1 FROM ${documentsTable} WHERE id = ?1)
    )
    INSERT INTO ${documentsTable} (parent_id, title, content, html, sort_order)
    SELECT target.parent_id, ?3, ?4, ?5, CASE WHEN ?2 IS NULL THEN COALESCE((
      SELECT MAX(sort_order) FROM ${documentsTable} WHERE parent_id IS ?1
    ), 0) ELSE 0 END
    FROM target
    RETURNING id
  `)
  const inserts = documents.map(({ parent_index, title, content }, index) => {
    const parentOffset = parent_index === null ? null : index - parent_index - 1
    return insert.bind(parentId, parentOffset, title, content, renderDocumentHtml(content, title))
  })
  const results = await db.batch<{ id: number }>([...inserts, db.prepare(listDocumentsQuery)])
  const listed = results.pop() as D1Result<DocumentSummary>
  const importedIds = results.flatMap(({ results }) => results.map(({ id }) => id))
  return importedIds.length ? { documents: listed.results, imported_ids: importedIds } : null
}

export async function updateDocument(
  db: D1Database,
  id: number,
  input: DocumentInput,
): Promise<Document | 'not-found' | 'parent-not-found' | 'cycle' | 'version-conflict'> {
  const parentId = input.parent_id ?? null
  const hasTextFields = input.title !== undefined || input.content !== undefined
  const nextTitle = 'COALESCE(?4, title)'
  const nextContent = 'COALESCE(?5, content)'
  const nextHtml = 'CASE WHEN ?5 IS NULL THEN html ELSE ?7 END'
  // Even identical writes must match the version.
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
        title = ${nextTitle},
        content = ${nextContent},
        html = CASE WHEN octet_length(${nextTitle}) + octet_length(${nextContent})
                         + octet_length(${nextHtml}) <= ${documentTextBudget} THEN ${nextHtml} END,
        sort_order = COALESCE(?6, sort_order),
        version = version + (title <> ${nextTitle} OR content <> ${nextContent}),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?1
      AND (NOT ?8 OR version = ?9)
      AND (?2 IS NULL OR (
        EXISTS (SELECT 1 FROM ancestors)
        AND NOT EXISTS (SELECT 1 FROM ancestors WHERE id = ?1)
      ))
    RETURNING ${documentColumns}
  `).bind(
    id, parentId, input.parent_id !== undefined, input.title ?? null,
    input.content ?? null, input.sort_order ?? null,
    input.content === undefined ? null : renderDocumentHtml(input.content, input.title),
    hasTextFields, input.version ?? null,
  )
  const check = db.prepare(`
    SELECT version,
           EXISTS (SELECT 1 FROM ${documentsTable} WHERE id = ?2) AS parent_exists
    FROM ${documentsTable} WHERE id = ?1
  `).bind(id, parentId)

  const [updated, checked] = await db.batch([update, check]) as [
    D1Result<Document>,
    D1Result<UpdateCheck>,
  ]
  const document = updated.results[0]
  if (document) return document

  const current = checked.results[0]
  if (!current) return 'not-found'
  if (hasTextFields && current.version !== input.version) return 'version-conflict'
  if (parentId !== null && !current.parent_exists) return 'parent-not-found'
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

export async function moveDocument(
  db: D1Database,
  id: number,
  targetId: number,
  placement: DocumentPlacement,
): Promise<DocumentSummary[] | 'not-found' | 'target-not-found' | 'cycle'> {
  const targetAncestors = `
    ancestors(id, parent_id) AS (
      SELECT id, parent_id FROM ${documentsTable} WHERE id = ?2
      UNION
      SELECT document.id, document.parent_id
      FROM ${documentsTable} AS document
      JOIN ancestors ON document.id = ancestors.parent_id
    )
  `
  const check = db.prepare(`
    WITH RECURSIVE ${targetAncestors}
    SELECT EXISTS (SELECT 1 FROM ${documentsTable} WHERE id = ?1) AS document_exists,
           EXISTS (SELECT 1 FROM ancestors) AS target_exists,
           EXISTS (SELECT 1 FROM ancestors WHERE id = ?1) AS cycle
  `).bind(id, targetId)

  // Use the target's existing sort keys for a relative move and an append key for a child move.
  // Compute both affected sibling lists from the same snapshot before updating any rows.
  const move = db.prepare(`
    WITH RECURSIVE ${targetAncestors},
    destination AS (
      SELECT source.parent_id AS old_parent_id,
             CASE WHEN ?3 = 'inside' THEN target.id ELSE target.parent_id END AS new_parent_id,
             target.sort_order AS target_order
      FROM ${documentsTable} AS source
      JOIN ${documentsTable} AS target ON target.id = ?2
      WHERE source.id = ?1 AND NOT EXISTS (SELECT 1 FROM ancestors WHERE id = ?1)
    ),
    sort_keys AS (
      SELECT document.id, document.parent_id, document.sort_order,
             CASE WHEN document.id = ?1 THEN destination.new_parent_id ELSE document.parent_id END AS next_parent_id,
             CASE WHEN document.id = ?1 AND ?3 = 'inside' THEN 1 ELSE 0 END AS append_key,
             CASE WHEN document.id = ?1 AND ?3 <> 'inside' THEN destination.target_order ELSE document.sort_order END AS order_key,
             CASE WHEN document.id = ?1 AND ?3 <> 'inside' THEN ?2 ELSE document.id END AS id_key,
             CASE WHEN document.id = ?1 THEN CASE ?3 WHEN 'before' THEN -1 WHEN 'after' THEN 1 ELSE 0 END ELSE 0 END AS relative_key
      FROM destination
      JOIN ${documentsTable} AS document
        ON document.parent_id IS destination.old_parent_id OR document.parent_id IS destination.new_parent_id
    ),
    positions AS MATERIALIZED (
      SELECT id, parent_id, next_parent_id,
             ROW_NUMBER() OVER (PARTITION BY parent_id ORDER BY sort_order, id) - 1 AS old_rank,
             ROW_NUMBER() OVER (PARTITION BY next_parent_id ORDER BY append_key, order_key, id_key, relative_key) - 1 AS next_rank
      FROM sort_keys
    )
    UPDATE ${documentsTable} AS document
    SET parent_id = positions.next_parent_id,
        sort_order = positions.next_rank,
        updated_at = CURRENT_TIMESTAMP
    FROM positions
    WHERE document.id = positions.id
      AND EXISTS (
        SELECT 1 FROM positions
        WHERE id = ?1 AND (parent_id IS NOT next_parent_id OR old_rank <> next_rank)
      )
      AND (document.parent_id IS NOT positions.next_parent_id OR document.sort_order <> positions.next_rank)
  `).bind(id, targetId, placement)

  const [checked, , listed] = await db.batch([check, move, db.prepare(listDocumentsQuery)]) as [
    D1Result<PositionCheck>,
    D1Result,
    D1Result<DocumentSummary>,
  ]
  const { document_exists, target_exists, cycle } = checked.results[0]
  if (!document_exists) return 'not-found'
  if (!target_exists) return 'target-not-found'
  if (cycle) return 'cycle'
  return listed.results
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
