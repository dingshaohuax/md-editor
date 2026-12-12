import { uploadFile, type ImportedDocument } from '../api'

const MiB = 1024 * 1024
const maxArchiveBytes = 256 * MiB
const maxAssetBytes = 50 * MiB
const maxChapterBytes = 1_900_000
const maxImportBytes = 20 * MiB
const maxChapters = 1_000
const maxArchiveEntries = 4_096
const markdownExtension = /\.(?:md|markdown)$/i
const numberedChapter = /-[1-9]\d*$/
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const encoder = new TextEncoder()

type ArchiveFile = { name: string; size: number }
type Chapter = { path: string; markdown: string }
type ChapterNode = { name: string; chapters: Chapter[]; children: Map<string, ChapterNode> }

const assetTypes: Readonly<Record<string, string>> = {
  avif: 'image/avif', gif: 'image/gif', ico: 'image/vnd.microsoft.icon',
  jpeg: 'image/jpeg', jpg: 'image/jpeg', png: 'image/png', svg: 'image/svg+xml', webp: 'image/webp',
  mp3: 'audio/mpeg', mp4: 'video/mp4', ogg: 'audio/ogg', wav: 'audio/wav',
  webm: 'video/webm', vtt: 'text/vtt', pdf: 'application/pdf', zip: 'application/zip',
}

function decodeMarkdown(bytes: Uint8Array, name: string): string {
  try {
    return utf8.decode(bytes)
  } catch {
    throw new Error(`「${name}」不是 UTF-8 编码的 Markdown 文件。`)
  }
}

function validateDocuments(documents: ImportedDocument[]): void {
  if (documents.length > maxChapters) throw new Error('一次最多导入 1,000 个章节。')
  let totalBytes = 0
  for (const { title, content } of documents) {
    const size = encoder.encode(title).length + encoder.encode(content).length
    if (size > maxChapterBytes) throw new Error(`章节「${title}」的标题和正文合计不能超过 1.9 MB。`)
    totalBytes += size
  }
  if (totalBytes > maxImportBytes) throw new Error('一次导入的标题和正文合计不能超过 20 MiB。')
}

function archivePath(name: string): string | null {
  const path = name.replaceAll('\\', '/')
  const parts = path.split('/').filter((part) => part && part !== '.')
  if (path.startsWith('/') || /^[a-z]:/i.test(path) || parts.includes('..') || /[\u0000-\u001f\u007f]/.test(path)
    || path.length > 4_096 || parts.length > 64 || name === '__proto__') {
    throw new Error('ZIP 包含无效的文件路径。')
  }
  if (!parts.length || path.endsWith('/') || parts.some((part) => part === '__MACOSX' || part === '.DS_Store'
    || part === 'Thumbs.db' || part === 'desktop.ini' || part.startsWith('._'))) return null
  return parts.join('/').normalize('NFC')
}

async function readArchiveFiles(
  bytes: Uint8Array,
  entries: Map<string, ArchiveFile>,
  paths: string[],
  signal: AbortSignal,
): Promise<Map<string, Uint8Array<ArrayBuffer>>> {
  if (!paths.length) return new Map()
  const names = new Set(paths.map((path) => entries.get(path)!.name))
  const { unzip } = await import('fflate')
  signal.throwIfAborted()
  let files: import('fflate').Unzipped
  try {
    files = await new Promise<import('fflate').Unzipped>((resolve, reject) => {
      const stop = unzip(bytes, { filter: ({ name }) => names.has(name) }, (error, data) => {
        signal.removeEventListener('abort', abort)
        if (error) reject(error)
        else resolve(data)
      })
      function abort() {
        stop()
        reject(signal.reason)
      }
      signal.addEventListener('abort', abort, { once: true })
    })
  } catch {
    signal.throwIfAborted()
    throw new Error('无法解压 ZIP，请检查文件是否完整。')
  }
  return new Map(paths.map((path) => {
    const { name, size } = entries.get(path)!
    if (!Object.hasOwn(files, name) || files[name].length !== size) throw new Error('ZIP 文件数据不完整。')
    return [path, files[name]]
  }))
}

async function listArchiveFiles(bytes: Uint8Array): Promise<Map<string, ArchiveFile>> {
  const { unzipSync } = await import('fflate')
  const files = new Map<string, ArchiveFile>()
  let error: Error | undefined
  let count = 0
  try {
    // The filter reads the central directory without inflating any file.
    unzipSync(bytes, { filter: ({ name, size, originalSize, compression }) => {
      try {
        if (++count > maxArchiveEntries) throw new Error('ZIP 内文件数不能超过 4,096 个。')
        const path = archivePath(name)
        if (path) {
          if (files.has(path)) throw new Error(`ZIP 包含重复路径「${path}」。`)
          if (!Number.isSafeInteger(size) || !Number.isSafeInteger(originalSize) || size < 0 || size > bytes.length
            || originalSize < 0 || (compression === 0 && size !== originalSize)) {
            throw new Error('ZIP 文件数据不完整。')
          }
          files.set(path, { name, size: originalSize })
        }
      } catch (failure) {
        error = failure instanceof Error ? failure : new Error('无法读取 ZIP 目录。')
        throw error
      }
      return false
    } })
  } catch {
    throw error ?? new Error('无法读取 ZIP，请检查文件是否完整。')
  }
  return files
}

function chapterTree(chapters: Chapter[], archiveName: string): { node: ChapterNode; exported: boolean } {
  const node: ChapterNode = { name: '', chapters: [], children: new Map() }
  const partsByChapter = chapters.map(({ path }) => path.replace(markdownExtension, '').split('/'))
  const exported = partsByChapter.every((parts) => parts.every((part) => numberedChapter.test(part)))
    && (/^全部章节(?: \(\d+\))?\.zip$/i.test(archiveName)
      || partsByChapter.some((parts) => parts.length > 1 && nodeStemMatchesArchive(parts[0], archiveName)))
  for (const [index, parts] of partsByChapter.entries()) {
    let current = node
    for (const name of parts) {
      let child = current.children.get(name)
      if (!child) {
        child = { name, chapters: [], children: new Map() }
        current.children.set(name, child)
      }
      current = child
    }
    current.chapters.push(chapters[index])
  }
  return { node, exported }
}

function nodeStemMatchesArchive(stem: string, archiveName: string): boolean {
  const filename = archiveName.replace(/(?: \(\d+\))?\.zip$/i, '').normalize('NFC')
  return stem.replace(numberedChapter, '') === filename
}

function flattenChapters(
  { node, exported }: ReturnType<typeof chapterTree>,
  contentByPath?: Map<string, string>,
): ImportedDocument[] {
  const documents: ImportedDocument[] = []
  function append({ name, chapters, children }: ChapterNode, parentIndex: number | null) {
    const title = (exported ? name.replace(numberedChapter, '') : name).trim() || '未命名文档'
    // A folder's own Markdown wins. Otherwise, use its index or README as its body.
    const entries = [...children.values()]
    const heading = !chapters.length ? entries.find((item) => /^index$/i.test(item.name) && item.chapters.length === 1 && !item.children.size)
      ?? entries.find((item) => /^readme$/i.test(item.name) && item.chapters.length === 1 && !item.children.size) : undefined
    const parent = documents.length
    for (const chapter of chapters.length ? chapters : [heading?.chapters[0]]) {
      documents.push({
        parent_index: parentIndex,
        title,
        content: chapter ? contentByPath?.get(chapter.path) ?? chapter.markdown : '',
      })
    }
    for (const child of entries) {
      if (child !== heading) append(child, parent)
    }
  }
  for (const child of node.children.values()) append(child, null)
  return documents
}

function resolveArchiveReference(value: string, chapterPath: string, files: Map<string, ArchiveFile>, attachment: boolean): string | undefined {
  const resource = value.split(/[?#]/, 1)[0]
  if (!resource || /^(?:\/\/|[a-z][a-z\d+.-]*:)/i.test(resource) || resource.includes('\\')) return
  const parts = resource.startsWith('/') ? [] : chapterPath.split('/').slice(0, -1)
  try {
    for (const part of resource.split('/')) {
      const segment = decodeURIComponent(part)
      if (!segment || segment === '.') continue
      if (segment.includes('/') || segment.includes('\\')) return
      if (segment === '..') {
        if (!parts.length) return
        parts.pop()
      } else parts.push(segment)
    }
  } catch {
    return
  }
  const path = parts.join('/').normalize('NFC')
  if (!files.has(path) || path === chapterPath || (!attachment && markdownExtension.test(path))) return

  const hash = value.indexOf('#')
  const fragment = hash < 0 ? '' : new URL(value.slice(hash), 'https://archive.invalid/').hash
    .replace(/[&'()]/g, (character) => `%${character.charCodeAt(0).toString(16)}`)
  return encodeURIComponent(path) + fragment
}

function referencedPath(url: string): string {
  return decodeURIComponent(url.split('#', 1)[0])
}

async function importZip(file: File, signal: AbortSignal): Promise<ImportedDocument[]> {
  if (file.size < 22) throw new Error('无法读取 ZIP，请检查文件是否完整。')
  if (file.size > maxArchiveBytes) throw new Error('ZIP 文件大小不能超过 256 MiB。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  signal.throwIfAborted()
  const entries = await listArchiveFiles(bytes)
  const paths = [...entries.keys()].filter((path) => markdownExtension.test(path))
  if (!paths.length) throw new Error('ZIP 中没有 Markdown 文件。')
  if (paths.length > maxChapters) throw new Error('一次最多导入 1,000 个章节。')
  let documentBytes = 0
  for (const path of paths) {
    const { size } = entries.get(path)!
    if (size > maxChapterBytes) throw new Error(`「${path}」的正文不能超过 1.9 MB。`)
    documentBytes += size
  }
  if (documentBytes > maxImportBytes) throw new Error('一次导入的正文合计不能超过 20 MiB。')

  const files = await readArchiveFiles(bytes, entries, paths, signal)
  const { findMarkdownReferences } = await import('./asset-references')
  const attachmentPaths = new Set<string>()
  const sources = paths.map((path) => {
    const markdown = decodeMarkdown(files.get(path)!, path)
    const references = findMarkdownReferences(markdown, (value, kind) => {
      const url = resolveArchiveReference(value, path, entries, kind === 'attachment')
      if (url && kind === 'attachment') attachmentPaths.add(referencedPath(url))
      return url
    })
    return { path, markdown, references }
  })
  // Only explicit attachment links turn a Markdown file into an asset. Ordinary chapter links stay intact.
  const chapters = sources.filter(({ path }) => !attachmentPaths.has(path))
  const resourcePaths = new Set(chapters.flatMap(({ references }) => references.map(({ url }) => referencedPath(url))))
  // A nested or circular attachment must never silently disappear from both the tree and the uploads.
  if (paths.some(path => attachmentPaths.has(path) && !resourcePaths.has(path))) {
    throw new Error('ZIP 中有 Markdown 附件仅被其他附件引用，请从正文直接引用。')
  }
  const tree = chapterTree(chapters, file.name)
  const original = flattenChapters(tree)
  validateDocuments(original)

  if (!resourcePaths.size) return original

  let assetBytes = 0
  const unread = [...resourcePaths].filter(path => !files.has(path))
  for (const path of unread) {
    const { size } = entries.get(path)!
    if (size > maxAssetBytes) throw new Error(`静态资源「${path}」大小不能超过 50 MiB。`)
    assetBytes += size
  }
  if (documentBytes + assetBytes > maxArchiveBytes) throw new Error('ZIP 中待导入的章节和资源解压后不能超过 256 MiB。')
  const resources = await readArchiveFiles(bytes, entries, unread, signal)
  const batchId = crypto.randomUUID()
  const uploaded = new Map<string, string>()
  for (const path of resourcePaths) {
    const contents = files.get(path) ?? resources.get(path)!
    const name = path.split('/').at(-1)!
    const extension = name.split('.').at(-1)!.toLowerCase()
    const type = Object.hasOwn(assetTypes, extension) ? assetTypes[extension] : 'application/octet-stream'
    signal.throwIfAborted()
    uploaded.set(path, await uploadFile(new File([contents], name, { type }), signal, `imports/${batchId}`))
  }

  const rewritten = new Map(chapters.map(({ path, markdown, references }) => {
    let cursor = 0
    let content = ''
    for (const { url, start, end } of references) {
      const hash = url.indexOf('#')
      const fragment = hash < 0 ? '' : url.slice(hash)
      content += markdown.slice(cursor, start) + uploaded.get(referencedPath(url))! + fragment
      cursor = end
    }
    return [path, content + markdown.slice(cursor)]
  }))
  const documents = flattenChapters(tree, rewritten)
  validateDocuments(documents)
  return documents
}

export async function prepareDocumentImport(file: File, signal: AbortSignal): Promise<ImportedDocument[]> {
  signal.throwIfAborted()
  if (/\.zip$/i.test(file.name)) return importZip(file, signal)
  if (!markdownExtension.test(file.name)) throw new Error('请选择 Markdown 或 ZIP 文件。')
  if (file.size > maxChapterBytes) throw new Error('Markdown 文件大小不能超过 1.9 MB。')
  const title = file.name.replace(markdownExtension, '').trim() || '未命名文档'
  const content = decodeMarkdown(new Uint8Array(await file.arrayBuffer()), file.name)
  signal.throwIfAborted()
  const documents = [{ parent_index: null, title, content }]
  validateDocuments(documents)
  return documents
}
