import type { PlaygroundDocumentNode } from './api'
import { findDocument } from './document-position'
import { playgroundDocumentPath } from './playground-path'

export type DocumentExportSelection = {
  scope: 'all' | 'current'
  includeChildren: boolean
  includeAssets: boolean
}

type ExportOptions = DocumentExportSelection & {
  documents: PlaygroundDocumentNode[]
  currentId: number | null
  readMarkdown: (id: number) => Promise<string>
}

type ExportChapter = { node: PlaygroundDocumentNode; path: string }

function fileStem(title: string, fallback: string): string {
  const safe = Array.from(title.normalize('NFC')
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '-')
    .replace(/^[.\s]+|[.\s]+$/g, ''))
    .slice(0, 50).join('').replace(/[.\s]+$/g, '')
  return !safe || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(safe) ? fallback : safe
}

function listChapters(nodes: PlaygroundDocumentNode[], folder = ''): ExportChapter[] {
  return nodes.flatMap((node) => {
    const path = `${folder}${fileStem(node.title, '章节')}-${node.id}`
    return [{ node, path: `${path}.md` }, ...listChapters(node.children, `${path}/`)]
  })
}

async function mapInBatches<T, R>(items: T[], transform: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  const batchSize = 6
  for (let start = 0; start < items.length; start += batchSize) {
    const batch = items.slice(start, start + batchSize)
    results.push(...await Promise.all(batch.map((item, index) => transform(item, start + index))))
  }
  return results
}

function assetUrl(url: string): string {
  // An SVG fragment selects a view of the same file.
  return url.split('#', 1)[0]
}

function encodeMarkdownUrl(value: string): string {
  return value.replace(/[&'()]/g, (character) => `%${character.charCodeAt(0).toString(16)}`)
}

function assetName(url: URL, contentType: string | null): string {
  const segment = url.protocol === 'data:' ? '' : url.pathname.split('/').pop() ?? ''
  let name = segment
  try {
    name = decodeURIComponent(segment)
  } catch {
    // Retain the URL segment if it is not valid percent-encoded UTF-8.
  }
  const extension = name.match(/\.[a-z0-9]{1,10}$/i)?.[0] ?? ''
  const imageFormat = contentType?.match(/^image\/([a-z0-9]+)(?:[+;]|$)/i)?.[1]
  const suffix = extension || (imageFormat ? `.${imageFormat}` : '')
  return `${fileStem(name.slice(0, name.length - extension.length), '资源')}${suffix}`
}

async function readAsset(href: string, index: number) {
  const url = new URL(href)
  try {
    const response = await fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return {
      path: `assets/${index + 1}-${assetName(url, response.headers.get('Content-Type'))}`,
      bytes: new Uint8Array(await response.arrayBuffer()),
    }
  } catch {
    const label = url.protocol === 'data:' ? '内嵌图片' : `${url.host}${url.pathname}`
    throw new Error(`无法导出静态资源：${label}`)
  }
}

function downloadFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

export async function exportDocuments({ documents, currentId, scope, includeChildren, includeAssets, readMarkdown }: ExportOptions): Promise<void> {
  if (!documents.length) throw new Error('暂无可导出的章节。')

  let filename: string
  let chapters: ExportChapter[]
  if (scope === 'all') {
    filename = '全部章节'
    chapters = listChapters(documents)
  } else {
    const current = findDocument(documents, ({ id }) => id === currentId)
    if (!current) throw new Error('请选择要导出的章节。')

    filename = fileStem(current.title, `章节-${current.id}`)
    chapters = includeChildren && current.children.length
      ? listChapters([current])
      : [{ node: current, path: `${filename}.md` }]
  }

  const sources = await mapInBatches(chapters, async ({ node, path }) => {
    try {
      return { node, path, markdown: await readMarkdown(node.id) }
    } catch {
      throw new Error(`无法读取章节「${node.title}」，请重试。`)
    }
  })
  const assetParser = includeAssets ? await import('./document-export-assets') : null
  const entries = sources.map(({ node, path, markdown }) => {
    // Relative links in other chapters resolve under their own document URLs.
    const base = node.id === currentId ? window.location.href : new URL(
      playgroundDocumentPath(node.slug ?? String(node.id)), window.location.origin,
    ).href
    return { path, markdown, references: assetParser?.findAssetReferences(markdown, base) ?? [] }
  })
  if (scope === 'current' && entries.length === 1 && !entries[0].references.length) {
    downloadFile(new Blob([entries[0].markdown], { type: 'text/markdown;charset=utf-8' }), entries[0].path)
    return
  }

  const { strToU8, zip } = await import('fflate')
  const files: import('fflate').AsyncZippable = {}
  const assetPaths = new Map<string, string>()
  const urls = [...new Set(entries.flatMap(({ references }) => references.map(({ url }) => assetUrl(url))))]
  const assets = await mapInBatches(urls, readAsset)
  for (const [index, { path, bytes }] of assets.entries()) {
    files[path] = [bytes, { level: 0 }]
    assetPaths.set(urls[index], encodeMarkdownUrl(path.split('/').map(encodeURIComponent).join('/')))
  }

  for (const { path, markdown, references } of entries) {
    const prefix = '../'.repeat(path.split('/').length - 1)
    let result = ''
    let cursor = 0
    for (const { url, start, end } of references) {
      const href = assetUrl(url)
      const archivedPath = assetPaths.get(href)!
      const fragment = url.slice(href.length)
      result += markdown.slice(cursor, start) + prefix + archivedPath + encodeMarkdownUrl(fragment)
      cursor = end
    }
    files[path] = strToU8(result + markdown.slice(cursor))
  }

  const bytes = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    zip(files, (error, data) => error ? reject(error) : resolve(data))
  })
  downloadFile(new Blob([bytes], { type: 'application/zip' }), `${filename}.zip`)
}
