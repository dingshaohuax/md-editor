import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { createMiddleware } from 'hono/factory'
import { parsePlaygroundDocumentKey } from '../../../shared/playground-path'
import { getUploadFileKind } from '../../../shared/upload-file'
import {
  createDocument,
  deleteDocument,
  importDocuments,
  listDocuments,
  moveDocument,
  readDocument,
  updateDocument,
  updateDocumentSlug,
  type DocumentInput,
  type ImportedDocument,
} from './store'

export type WorkerEnvironment = {
  Bindings: {
    DB: D1Database
    FILES: R2Bucket
    ASSET_BASE_URL: string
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
  exposeHeaders: ['Location'],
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

const playgroundAuthorization = 'Bearer md-editor-playground-save'

function authorizeWrite(allowPlayground: boolean) {
  return createMiddleware<WorkerEnvironment>(async (c, next) => {
    const authorization = c.req.header('Authorization')
    if (authorization === playgroundAuthorization) {
      if (!allowPlayground) return c.json({ error: 'Playground token is not allowed for this operation' }, 403)
    } else {
      const { WRITE_TOKEN } = c.env
      if (!WRITE_TOKEN) return c.json({ error: 'Write access is not configured' }, 503)
      if (authorization !== `Bearer ${WRITE_TOKEN}`) {
        return c.json({ error: 'Invalid or missing write token' }, 401, { 'WWW-Authenticate': 'Bearer' })
      }
    }
    await next()
  })
}

const requireWriteToken = authorizeWrite(false)
const requirePlaygroundOrWriteToken = authorizeWrite(true)
const maxAssetBytes = 50 * 1024 * 1024
const documentAssetFolder = /^documents\/([1-9]\d*)$/
const importAssetFolder = /^imports\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const assetExtension = /^\.[a-z0-9]{1,10}$/
const utf8 = new TextEncoder()
const maxImportDocuments = 1_000
const maxImportDocumentBytes = 1_900_000 // Leave room for D1's row metadata under its 2 MB limit.
const maxImportContentBytes = 20 * 1024 * 1024

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function assetObjectName(directory: string, name: string | undefined, extension: string): string {
  const uuid = crypto.randomUUID()
  if (!name) return uuid + extension

  const prefix = uuid.slice(-12) + '_'
  // R2 limits the entire UTF-8 key to 1024 bytes. Keep the suffix on oversized ZIP entry names.
  const availableBytes = 1024 - `${directory}/${prefix}`.length
  if (utf8.encode(name).length <= availableBytes) return prefix + name

  const suffix = name.match(/\.[a-z0-9]{1,10}$/i)?.[0] ?? ''
  const buffer = new Uint8Array(availableBytes - suffix.length)
  const { written } = utf8.encodeInto(name, buffer)
  return prefix + new TextDecoder().decode(buffer.subarray(0, written)) + suffix
}

function encodeFilename(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase())
}

const readInput = createMiddleware<WorkerEnvironment>(async (c, next) => {
  const body = await c.req.json<unknown>().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return c.json({ error: 'Expected a JSON object' }, 400)
  }

  const { parent_id, title, content, sort_order, version } = body as Record<string, unknown>
  if (parent_id != null && (!isInteger(parent_id) || parent_id < 1)) {
    return c.json({ error: 'parent_id must be a positive integer or null' }, 400)
  }
  if (title !== undefined && (typeof title !== 'string' || !title.trim())) {
    return c.json({ error: 'title must be a non-empty string' }, 400)
  }
  if (content !== undefined && typeof content !== 'string') {
    return c.json({ error: 'content must be a string' }, 400)
  }
  if (sort_order !== undefined && !isInteger(sort_order)) {
    return c.json({ error: 'sort_order must be an integer' }, 400)
  }

  const input: DocumentInput = { parent_id, title, content, sort_order }
  if (c.req.method === 'PATCH' && (title !== undefined || content !== undefined)) {
    if (!isInteger(version) || version < 0) {
      return c.json({ error: 'version must be a non-negative safe integer' }, 400)
    }
    input.version = version
  }
  c.set('documentInput', input)
  await next()
})

export const router = new Hono<WorkerEnvironment>()

router.use('/assets', allowMethods(['POST', 'OPTIONS']))
router.options('/assets', documentCors)
router.post('/assets', requirePlaygroundOrWriteToken, bodyLimit({
  maxSize: maxAssetBytes,
  onError: (c) => c.json({ error: '文件大小不能超过 50 MiB。' }, 413),
}), async (c) => {
  const folder = c.req.query('folder') ?? ''
  const documentId = documentAssetFolder.exec(folder)?.[1]
  const isDocumentFolder = documentId !== undefined && isInteger(Number(documentId))
  if (!isDocumentFolder && !importAssetFolder.test(folder)) {
    return c.json({ error: '无效的资源目录。' }, 400)
  }

  const extension = c.req.query('extension') ?? ''
  if (extension && !assetExtension.test(extension)) {
    return c.json({ error: '无效的文件扩展名。' }, 400)
  }

  const directory = `md-editor/${folder}`
  const filename = c.req.query('filename')?.split(/[/\\]/).pop()?.replace(/[\u0000-\u001f\u007f]/g, '-')
  const name = assetObjectName(directory, filename, extension)
  const contentType = c.req.header('Content-Type') || 'application/octet-stream'
  const httpMetadata: R2HTTPMetadata = { contentType }
  // The asset host is cross-origin, so the browser can ignore the link's download attribute.
  if (filename && getUploadFileKind({ name: filename, type: contentType }) === 'attachment') {
    httpMetadata.contentDisposition = `attachment; filename*=UTF-8''${encodeFilename(filename)}`
  }
  const baseUrl = c.env.ASSET_BASE_URL?.trim().replace(/\/+$/, '')
  if (!baseUrl) return c.json({ error: '未配置资源公共地址。' }, 503)
  try {
    const object = await c.env.FILES.put(`${directory}/${name}`, c.req.raw.body, {
      httpMetadata,
      onlyIf: new Headers({ 'If-None-Match': '*' }),
    })
    if (!object) return c.json({ error: '文件名冲突，请重试。' }, 409)
  } catch (error) {
    console.error('Asset upload failed', error)
    return c.json({ error: '无法保存文件，请重试。' }, 500)
  }

  // Keep visible Unicode readable while escaping delimiters in bare Markdown links.
  const encoded = name.replace(/[\x00-\x7f\s\p{C}]+/gu, encodeFilename)
  return c.json({ url: `${baseUrl}/${directory}/${encoded}` }, 201)
})

router.use('/import', allowMethods(['POST', 'OPTIONS']))
router.options('/import', documentCors)
router.post('/import', requirePlaygroundOrWriteToken, bodyLimit({
  maxSize: 32 * 1024 * 1024,
  onError: (c) => c.json({ error: 'Import request is too large' }, 413),
}), async (c) => {
  const body = await c.req.json<unknown>().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return c.json({ error: 'Expected a JSON object' }, 400)
  }

  const { parent_id, documents } = body as Record<string, unknown>
  if (parent_id !== null && (!isInteger(parent_id) || parent_id < 1)) {
    return c.json({ error: 'parent_id must be a positive integer or null' }, 400)
  }
  if (!Array.isArray(documents) || !documents.length) {
    return c.json({ error: 'documents must be a non-empty array' }, 400)
  }
  if (documents.length > maxImportDocuments) {
    return c.json({ error: 'Too many documents in the import' }, 413)
  }

  const encoder = new TextEncoder()
  const imported: ImportedDocument[] = []
  let contentBytes = 0
  for (const [index, entry] of documents.entries()) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return c.json({ error: 'Each imported document must be an object' }, 400)
    }
    const { parent_index, title, content } = entry as Record<string, unknown>
    if (parent_index !== null && (!isInteger(parent_index) || parent_index < 0 || parent_index >= index)) {
      return c.json({ error: 'parent_index must be null or refer to an earlier document' }, 400)
    }
    if (typeof title !== 'string' || !title.trim() || typeof content !== 'string') {
      return c.json({ error: 'Each document requires a non-empty title and string content' }, 400)
    }
    if (title.length + content.length > maxImportDocumentBytes) {
      return c.json({ error: 'Import content is too large' }, 413)
    }
    const documentBytes = encoder.encode(title).byteLength + encoder.encode(content).byteLength
    contentBytes += documentBytes
    if (documentBytes > maxImportDocumentBytes || contentBytes > maxImportContentBytes) {
      return c.json({ error: 'Import content is too large' }, 413)
    }
    imported.push({ parent_index, title, content })
  }

  const result = await importDocuments(c.env.DB, parent_id, imported)
  if (!result) return c.json({ error: 'Parent document not found' }, 404)
  return c.json(result, 201)
})

router.use('/', allowMethods(['GET', 'POST', 'OPTIONS']))
router.use('/:id', readId, allowMethods(['GET', 'PATCH', 'DELETE', 'OPTIONS']))
router.use('/:id/children', readId, allowMethods(['POST', 'OPTIONS']))
router.use('/:id/slug', readId, allowMethods(['PATCH', 'OPTIONS']))
router.use('/:id/position', readId, allowMethods(['PATCH', 'OPTIONS']))
router.options('/', documentCors)
router.options('/:id', documentCors)
router.options('/:id/children', documentCors)
router.options('/:id/slug', documentCors)
router.options('/:id/position', documentCors)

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

router.post('/:id/children', requirePlaygroundOrWriteToken, async (c) => {
  const body = c.req.raw.body?.getReader()
  if (body) {
    const chunk = await body.read()
    if (!chunk.done) {
      await body.cancel()
      return c.json({ error: 'Child creation does not accept a request body' }, 400)
    }
  }

  const document = await createDocument(c.env.DB, {
    parent_id: c.var.documentId,
    title: '未命名文档',
  }, { appendToSiblings: true })
  if (!document) return c.json({ error: 'Parent document not found' }, 404)
  return c.json({ document }, 201, { Location: `${documentsPath}/${document.id}` })
})

router.patch('/:id', requirePlaygroundOrWriteToken, readInput, async (c) => {
  const { documentId, documentInput } = c.var
  const { content, title, parent_id, sort_order } = documentInput
  const updatesPosition = parent_id !== undefined || sort_order !== undefined
  if (updatesPosition && c.req.header('Authorization') === playgroundAuthorization) {
    return c.json({ error: 'Playground can only update document title and content' }, 403)
  }
  if (content === undefined && title === undefined && !updatesPosition) {
    return c.json({ error: 'Provide at least one document field to update' }, 400)
  }

  const document = await updateDocument(c.env.DB, documentId, documentInput)
  if (document === 'not-found') return c.json({ error: 'Document not found' }, 404)
  if (document === 'version-conflict') return c.json({ code: 'version_conflict', error: 'Document version conflict' }, 409)
  if (document === 'parent-not-found') return c.json({ error: 'Parent document does not exist' }, 409)
  if (document === 'cycle') return c.json({ error: 'Moving the document would create a cycle' }, 409)
  return c.json({ document })
})

router.patch('/:id/slug', requirePlaygroundOrWriteToken, async (c) => {
  const body = await c.req.json<unknown>().catch(() => null)
  if (!body || typeof body !== 'object' || Object.keys(body).length !== 1 || !Object.hasOwn(body, 'slug')) {
    return c.json({ error: 'Expected an object containing only slug' }, 400)
  }

  const value = (body as Record<string, unknown>).slug
  const slug = typeof value === 'string' ? parsePlaygroundDocumentKey(value) : null
  if (typeof slug === 'number' || (slug === null && value !== null)) return c.json({ error: 'Invalid document slug' }, 400)

  const document = await updateDocumentSlug(c.env.DB, c.var.documentId, slug)
  if (document === 'not-found') return c.json({ error: 'Document not found' }, 404)
  if (document === 'slug-taken') return c.json({ error: 'Document slug already in use' }, 409)
  return c.json({ document })
})

router.patch('/:id/position', requirePlaygroundOrWriteToken, async (c) => {
  const body = await c.req.json<unknown>().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 2) {
    return c.json({ error: 'Expected an object containing target_id and placement' }, 400)
  }

  const { target_id, placement } = body as Record<string, unknown>
  if (!isInteger(target_id) || target_id < 1) {
    return c.json({ error: 'target_id must be a positive integer' }, 400)
  }
  if (placement !== 'before' && placement !== 'after' && placement !== 'inside') {
    return c.json({ error: 'placement must be before, after, or inside' }, 400)
  }

  const documents = await moveDocument(c.env.DB, c.var.documentId, target_id, placement)
  if (documents === 'not-found') return c.json({ error: 'Document not found' }, 404)
  if (documents === 'target-not-found') return c.json({ error: 'Target document not found' }, 404)
  if (documents === 'cycle') return c.json({ error: 'Moving the document would create a cycle' }, 409)
  return c.json({ documents })
})

router.delete('/:id', requirePlaygroundOrWriteToken, async (c) => {
  const [recursive, duplicate] = c.req.queries('recursive') ?? []
  if (duplicate !== undefined || (recursive !== undefined && recursive !== 'true' && recursive !== 'false')) {
    return c.json({ error: 'recursive must be true or false and appear at most once' }, 400)
  }

  const result = await deleteDocument(c.env.DB, c.var.documentId, recursive === 'true')
  if (result === 'deleted') return c.body(null, 204)
  if (result === 'has-children') return c.json({ error: 'Document still has children' }, 409)
  return c.json({ error: 'Document not found' }, 404)
})
