import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { createMiddleware } from 'hono/factory'
import {
  createDocument,
  deleteDocument,
  listDocuments,
  readDocument,
  updateDocument,
  type DocumentInput,
} from './store'

export type WorkerEnvironment = {
  Bindings: {
    DB: D1Database
    WRITE_TOKEN?: string
  }
  Variables: {
    documentId: number
    documentInput: DocumentInput
  }
}

export const documentsPath = '/api/documents'
export const documentCors = cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization'],
})

const allowMethods = (methods: string[]) => createMiddleware<WorkerEnvironment>(async (c, next) => {
  if (!methods.includes(c.req.method)) {
    return c.json({ error: 'Method not allowed' }, 405, { Allow: methods.join(', ') })
  }
  await next()
})

const readId = createMiddleware<WorkerEnvironment>(async (c, next) => {
  const segment = c.req.param('id')
  const id = Number(segment)
  if (!segment || !/^\d+$/.test(segment) || !Number.isSafeInteger(id) || id < 1) {
    return c.json({ error: 'Invalid document ID' }, 400)
  }
  c.set('documentId', id)
  await next()
})

const playgroundSaveAuthorization = 'Bearer md-editor-playground-save'

const requireWriteToken = createMiddleware<WorkerEnvironment>(async (c, next) => {
  const authorization = c.req.header('Authorization')
  if (authorization === playgroundSaveAuthorization) {
    if (c.req.method !== 'PATCH') return c.json({ error: 'Playground can only update document content' }, 403)
  } else {
    const { WRITE_TOKEN } = c.env
    if (!WRITE_TOKEN) return c.json({ error: 'Write access is not configured' }, 503)
    if (authorization !== `Bearer ${WRITE_TOKEN}`) {
      return c.json({ error: 'Invalid or missing write token' }, 401, { 'WWW-Authenticate': 'Bearer' })
    }
  }
  await next()
})

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

const readInput = createMiddleware<WorkerEnvironment>(async (c, next) => {
  const body = await c.req.json<unknown>().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return c.json({ error: 'Expected a JSON object' }, 400)
  }

  const { parent_id, title, content, sort_order } = body as Record<string, unknown>
  if (parent_id != null && (!isInteger(parent_id) || parent_id < 1)) {
    return c.json({ error: 'parent_id must be a positive integer or null' }, 400)
  }
  if (title !== undefined && (typeof title !== 'string' || !title.trim())) {
    return c.json({ error: 'title must be a non-empty string' }, 400)
  }
  if (content != null && typeof content !== 'string') {
    return c.json({ error: 'content must be a string or null' }, 400)
  }
  if (sort_order !== undefined && !isInteger(sort_order)) {
    return c.json({ error: 'sort_order must be an integer' }, 400)
  }

  c.set('documentInput', { parent_id, title, content, sort_order })
  await next()
})

export const router = new Hono<WorkerEnvironment>()

router.use('/', allowMethods(['GET', 'POST', 'OPTIONS']))
router.use('/:id', readId, allowMethods(['GET', 'PATCH', 'DELETE', 'OPTIONS']))
router.options('/', documentCors)
router.options('/:id', documentCors)

router.get('/', async (c) => {
  return c.json({ documents: await listDocuments(c.env.DB) })
})

router.get('/:id', async (c) => {
  const document = await readDocument(c.env.DB, c.var.documentId)
  return document ? c.json({ document }) : c.json({ error: 'Document not found' }, 404)
})

router.post('/', requireWriteToken, readInput, async (c) => {
  const input = c.var.documentInput
  if (input.title === undefined) return c.json({ error: 'title is required' }, 400)

  const document = await createDocument(c.env.DB, { ...input, title: input.title })
  if (!document) return c.json({ error: 'Parent document does not exist' }, 409)
  return c.json({ document }, 201, { Location: `${documentsPath}/${document.id}` })
})

router.patch('/:id', requireWriteToken, readInput, async (c) => {
  const { documentId, documentInput } = c.var
  const { content, ...metadata } = documentInput
  const updatesMetadata = Object.values(metadata).some((value) => value !== undefined)
  if (updatesMetadata && c.req.header('Authorization') === playgroundSaveAuthorization) {
    return c.json({ error: 'Playground can only update document content' }, 403)
  }
  if (content === undefined && !updatesMetadata) {
    return c.json({ error: 'Provide at least one document field to update' }, 400)
  }

  const document = await updateDocument(c.env.DB, documentId, documentInput)
  if (document === 'not-found') return c.json({ error: 'Document not found' }, 404)
  if (document === 'parent-not-found') return c.json({ error: 'Parent document does not exist' }, 409)
  if (document === 'cycle') return c.json({ error: 'Moving the document would create a cycle' }, 409)
  return c.json({ document })
})

router.delete('/:id', requireWriteToken, async (c) => {
  const result = await deleteDocument(c.env.DB, c.var.documentId)
  if (result === 'deleted') return c.body(null, 204)
  if (result === 'has-children') return c.json({ error: 'Document still has children' }, 409)
  return c.json({ error: 'Document not found' }, 404)
})
