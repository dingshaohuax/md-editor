import axios from 'axios'

type DocumentSummary = {
  id: number
  parent_id: number | null
  title: string
}

export type PlaygroundDocumentNode = {
  id: number
  title: string
  children: PlaygroundDocumentNode[]
}

const api = axios.create({ timeout: 10_000 })

function collectionUrl(): string {
  if (import.meta.env.DEV) {
    const base = import.meta.env.BASE_URL.replace(/\/+$/, '')
    return `${base}/api/documents`
  }

  const origin = import.meta.env.PUBLIC_DOCUMENTS_API_ORIGIN?.trim()
  if (!origin) throw new Error('文档 API 尚未配置（PUBLIC_DOCUMENTS_API_ORIGIN）。')
  return `${origin.replace(/\/+$/, '')}/api/documents`
}

export async function listPlaygroundDocuments(signal?: AbortSignal): Promise<PlaygroundDocumentNode[]> {
  const { data } = await api.get<{ documents: DocumentSummary[] }>(collectionUrl(), { signal })
  const nodes = new Map<number, PlaygroundDocumentNode>(
    data.documents.map(({ id, title }) => [id, { id, title, children: [] }]),
  )
  const roots: PlaygroundDocumentNode[] = []

  for (const { id, parent_id } of data.documents) {
    const node = nodes.get(id)!
    const parent = parent_id === null ? undefined : nodes.get(parent_id)
    const siblings = parent?.children ?? roots
    siblings.push(node)
  }

  return roots
}

export async function readPlaygroundDocument(id: number, signal?: AbortSignal): Promise<string> {
  const { data } = await api.get<{ document: { content: string | null } }>(
    `${collectionUrl()}/${id}`,
    { signal },
  )
  return data.document.content ?? ''
}

export async function savePlaygroundDocument(id: number, content: string): Promise<void> {
  await api.patch(`${collectionUrl()}/${id}`, { content }, {
    headers: { Authorization: 'Bearer md-editor-playground-save' },
  })
}
