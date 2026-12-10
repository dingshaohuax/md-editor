import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { getPlatformProxy } from 'wrangler'
import { renderDocumentHtml } from '../src/document-html.ts'

async function main() {
  const { values } = parseArgs({ options: { remote: { type: 'boolean', default: false } } })
  const platform = await getPlatformProxy({
    configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)),
    persist: { path: fileURLToPath(new URL('../.wrangler/state/v3', import.meta.url)) },
    remoteBindings: values.remote,
  })
  try {
    const db = platform.env.DB
    const next = db.prepare(`
      SELECT id, title, content FROM md_editor_documents
      WHERE id > ? AND html IS NULL ORDER BY id LIMIT 1
    `)
    const save = db.prepare(`
      UPDATE md_editor_documents SET html = ?
      WHERE id = ? AND title = ? AND content IS ? AND html IS NULL
    `)
    let cursor = 0
    let generated = 0
    let skipped = 0
    while (true) {
      const document = await next.bind(cursor).first()
      if (!document) break
      cursor = document.id
      const html = renderDocumentHtml(document.content, document.title)
      if (html === null) {
        console.warn(`Document ${cursor}: using Markdown fallback.`)
        skipped++
        continue
      }
      const result = await save.bind(html, cursor, document.title, document.content).run()
      if (result.meta.changes) generated++
      else skipped++
    }
    console.log(`Generated ${generated}, skipped ${skipped}.`)
  } finally {
    await platform.dispose()
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
