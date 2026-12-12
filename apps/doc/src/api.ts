import axios from 'axios'

type DocumentSummary = {
  id: number
  parent_id: number | null
  title: string
  version?: number
  slug?: string | null
}

export type PlaygroundDocumentNode = {
  id: number
  title: string
  version?: number
  slug: string | null
  children: PlaygroundDocumentNode[]
}

export type PlaygroundSnapshot = { title: string; content: string; version: number }
export type CreatedPlaygroundDocument = DocumentSummary & PlaygroundSnapshot
export type ImportedDocument = { parent_index: number | null; title: string; content: string }
export type DocumentPlacement = 'before' | 'after' | 'inside'

type DocumentResponse = { document: CreatedPlaygroundDocument }
type DocumentListResponse = { documents: DocumentSummary[] }
type DocumentImportResponse = DocumentListResponse & { imported_ids: number[] }
type UploadFolder = `documents/${number}` | `imports/${string}`
type UploadResponse = { url?: string; error?: string }

const api = axios.create({ timeout: 10_000 })
export const playgroundWriteAuthorization = 'Bearer md-editor-playground-save'
const writeHeaders = { Authorization: playgroundWriteAuthorization }
const maxUploadBytes = 50 * 1024 * 1024

export function getPlaygroundApiBaseUrl(): string {
  if (import.meta.env.DEV) {
    const base = import.meta.env.BASE_URL.replace(/\/+$/, '')
    return `${base}/api`
  }

  const origin = import.meta.env.PUBLIC_DOCUMENTS_API_ORIGIN?.trim()
  if (!origin) throw new Error('文档 API 尚未配置（PUBLIC_DOCUMENTS_API_ORIGIN）。')
  return `${origin.replace(/\/+$/, '')}/api`
}

function collectionUrl(): string {
  return `${getPlaygroundApiBaseUrl()}/documents`
}

function getPlaygroundDocumentApiUrl(id: number): string {
  return `${collectionUrl()}/${id}`
}

function buildDocumentTree(documents: DocumentSummary[]): PlaygroundDocumentNode[] {
  const nodes = new Map<number, PlaygroundDocumentNode>(
    documents.map(({ id, title, version, slug }) => [id, { id, title, version, slug: slug ?? null, children: [] }]),
  )
  const roots: PlaygroundDocumentNode[] = []

  for (const { id, parent_id } of documents) {
    const node = nodes.get(id)!
    const parent = parent_id === null ? undefined : nodes.get(parent_id)
    const siblings = parent?.children ?? roots
    siblings.push(node)
  }

  return roots
}

export async function listPlaygroundDocuments(signal?: AbortSignal): Promise<PlaygroundDocumentNode[]> {
  const { data } = await api.get<DocumentListResponse>(collectionUrl(), { signal })
  return buildDocumentTree(data.documents)
}

function requireDocumentVersion(version: number): void {
  if (!Number.isSafeInteger(version) || version < 0) throw new Error('服务器未返回有效的文档版本。')
}

function documentSnapshot({ title, content, version }: CreatedPlaygroundDocument): PlaygroundSnapshot {
  requireDocumentVersion(version)
  return { title, content, version }
}

export async function readPlaygroundDocument(id: number, signal?: AbortSignal): Promise<PlaygroundSnapshot> {
  const { data } = await api.get<DocumentResponse>(getPlaygroundDocumentApiUrl(id), { signal })
  return documentSnapshot(data.document)
}

export async function createPlaygroundChild(parentId: number): Promise<CreatedPlaygroundDocument> {
  const { data } = await api.post<DocumentResponse>(
    `${collectionUrl()}/${parentId}/children`,
    undefined,
    { headers: writeHeaders },
  )
  requireDocumentVersion(data.document.version)
  return data.document
}

export async function importPlaygroundDocuments(parentId: number | null, documents: ImportedDocument[]) {
  const { data } = await api.post<DocumentImportResponse>(
    `${collectionUrl()}/import`,
    { parent_id: parentId, documents },
    { headers: writeHeaders, timeout: 30_000 },
  )
  return { nodes: buildDocumentTree(data.documents), importedIds: data.imported_ids }
}

export async function uploadFile(file: File, signal: AbortSignal, folder: UploadFolder): Promise<string> {
  if (file.size > maxUploadBytes) {
    throw new Error('文件大小不能超过 50 MiB。')
  }

  const extension = file.name.match(/\.[a-z0-9]{1,10}$/i)?.[0].toLowerCase() ?? ''
  const params = new URLSearchParams({ folder, extension, filename: file.name })
  const url = `${collectionUrl()}/assets?${params}`
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'omit',
      headers: { ...writeHeaders, 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
      signal,
    })
  } catch (error) {
    if (signal.aborted) throw error
    throw new Error('无法连接文档上传服务，请检查网络。')
  }

  const data: UploadResponse | null = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(data?.error || `文件上传失败（HTTP ${response.status}）。`)
  }
  if (!data?.url) throw new Error('上传服务未返回有效的文件地址。')
  return data.url
}

export async function savePlaygroundDocument(
  id: number,
  changes: { content?: string; title?: string; version: number },
): Promise<PlaygroundSnapshot> {
  const { data } = await api.patch<DocumentResponse>(getPlaygroundDocumentApiUrl(id), changes, { headers: writeHeaders })
  return documentSnapshot(data.document)
}

export async function movePlaygroundDocument(id: number, targetId: number, placement: DocumentPlacement): Promise<PlaygroundDocumentNode[]> {
  const { data } = await api.patch<DocumentListResponse>(
    `${collectionUrl()}/${id}/position`,
    { target_id: targetId, placement },
    { headers: writeHeaders },
  )
  return buildDocumentTree(data.documents)
}

export async function setPlaygroundDocumentSlug(id: number, slug: string | null): Promise<string | null> {
  const { data } = await api.patch<{ document: DocumentSummary }>(
    `${collectionUrl()}/${id}/slug`,
    { slug },
    { headers: writeHeaders },
  )
  return data.document.slug ?? null
}

export async function deletePlaygroundDocument(id: number, includeChildren: boolean): Promise<void> {
  await api.delete(`${collectionUrl()}/${id}`, {
    headers: writeHeaders,
    params: includeChildren ? { recursive: true } : undefined,
  })
}
