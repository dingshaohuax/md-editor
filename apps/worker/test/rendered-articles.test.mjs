import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import { createTestHarness } from 'wrangler'

const server = createTestHarness({
  root: import.meta.dirname,
  workers: [{ config: {
    name: 'rendered-article-test',
    main: '../src/index.ts',
    compatibility_date: '2026-11-23',
    d1_databases: [{
      binding: 'DB', database_name: 'test', database_id: '00000000-0000-4000-8000-000000000001',
      migrations_dir: '../migrations',
    }],
    vars: { WRITE_TOKEN: 'local-test' },
  } }],
})
const worker = server.getWorker()
const missingSite = createServer((_request, response) => response.writeHead(404).end())
let db
let missingOrigin

before(async () => {
  await server.listen()
  await once(missingSite.listen(0, '127.0.0.1'), 'listening')
  missingOrigin = `http://127.0.0.1:${missingSite.address().port}`
  db = (await worker.getEnv()).DB
  await db.prepare(`CREATE TABLE md_editor_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER REFERENCES md_editor_documents(id) ON DELETE RESTRICT,
    title TEXT NOT NULL, content TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`).run()
  await db.prepare("INSERT INTO md_editor_documents(title, content) VALUES ('Legacy', '## Old <em>article</em>')").run()
  await worker.applyD1Migrations('DB')
})
after(() => server.close())
after(() => missingSite[Symbol.asyncDispose]())

async function writeDocument(path, method, payload) {
  const response = await worker.fetch('/api/documents' + path, {
    method,
    headers: { Authorization: 'Bearer local-test', 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  assert.ok(response.ok, `${method} ${path}: ${response.status}`)
  return response.json()
}

function savedBody(id) {
  return db.prepare('SELECT content, html FROM md_editor_documents WHERE id = ?').bind(id).first()
}

async function articlePage(key) {
  const response = await worker.fetch(new URL('/playground/' + key + '/', missingOrigin).href)
  assert.equal(response.status, 200)
  return response.text()
}

test('the fallback article advertises site icons when the Playground template is unavailable', async () => {
  const page = await articlePage(1)
  const head = page.slice(0, page.indexOf('</head>'))
  for (const extension of ['ico', 'png', 'svg']) {
    assert.ok(head.includes(`href="/favicon.${extension}"`))
  }
})

test('an existing article is readable before the first save and gains HTML on save', async () => {
  const source = '## Old <em>article</em>'
  assert.deepEqual(await savedBody(1), { content: source, html: null })
  assert.ok((await articlePage(1)).includes('<pre>## Old &lt;em&gt;article&lt;/em&gt;</pre>'))
  assert.equal((await savedBody(1)).html, null)
  await writeDocument('/1', 'PATCH', { content: source })
  const rendered = '<h2>Old &lt;em&gt;article&lt;/em&gt;</h2>'
  assert.equal((await savedBody(1)).html.trimEnd(), rendered)
  assert.ok((await articlePage(1)).includes(rendered))
})

test('the static Playground entry and rendered articles use the same request origin', async (t) => {
  const paths = []
  const template = '<html><head><title>Playground</title></head><body><div id="playground-initial-article"></div></body></html>'
  const site = createServer((request, response) => {
    paths.push([request.url, request.headers.authorization, request.headers.cookie])
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.end(template)
  })
  await once(site.listen(0, '127.0.0.1'), 'listening')
  t.after(() => site[Symbol.asyncDispose]())
  const origin = `http://127.0.0.1:${site.address().port}`

  const { document } = await writeDocument('', 'POST', { title: 'Same origin', content: '## Body' })
  const path = `/playground/${document.id}/`
  const response = await worker.fetch(origin + path + '?preview=1')
  assert.equal(response.status, 200)
  const page = await response.text()
  assert.deepEqual(paths.pop(), ['/playground/', undefined, undefined])
  assert.ok(page.includes('id="playground-initial-data"'))
  assert.ok(page.includes('<title>Same origin</title>'))
  assert.ok(page.includes(`<link rel="canonical" href="${origin}${path}">`))

  for (const path of ['/playground/', '/playground/?document=1', '/playground/index.html']) {
    const response = await worker.fetch(origin + path, {
      headers: { Authorization: 'Bearer local-test', Cookie: 'session=local-test' },
    })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8')
    assert.equal(await response.text(), template)
    assert.deepEqual(paths.pop(), ['/playground/index.html', undefined, undefined])
  }
  assert.deepEqual(paths, [])
})

test('creating, editing and importing documents store matching HTML when the write returns', async () => {
  const { document } = await writeDocument('', 'POST', { title: 'Created', content: '## Created' })
  assert.equal((await savedBody(document.id)).html.trimEnd(), '<h2>Created</h2>')
  const { document: blank } = await writeDocument('/' + document.id + '/children', 'POST')
  assert.deepEqual(await savedBody(blank.id), { content: '', html: '' })
  const { imported_ids: [parent, child] } = await writeDocument('/import', 'POST', {
    parent_id: null,
    documents: [
      { title: 'Parent', parent_index: null, content: '## Parent' },
      { title: 'Child', parent_index: 0, content: '## Child' },
    ],
  })
  await writeDocument('/' + document.id, 'PATCH', { content: '## Revised' })
  for (const [id, title] of [[document.id, 'Revised'], [parent, 'Parent'], [child, 'Child']]) {
    const content = '## ' + title
    const html = `<h2>${title}</h2>`
    const saved = await savedBody(id)
    assert.equal(saved.content, content)
    assert.equal(saved.html.trimEnd(), html)
    assert.ok((await articlePage(id)).includes(html))
    const { document: api } = await (await worker.fetch('/api/documents/' + id)).json()
    assert.equal(api.content, content)
    assert.equal('html' in api, false)
  }
  await writeDocument('/' + document.id, 'PATCH', { content: null })
  assert.deepEqual(await savedBody(document.id), { content: null, html: '' })
})

test('metadata edits and reads by slug or ID reuse the stored HTML', async () => {
  const { document } = await writeDocument('', 'POST', { title: 'Guide', content: '## Guide' })
  // Custom markup makes accidental parsing on either path observable.
  const html = '<h2 lang="en">Guide</h2>'
  await db.prepare('UPDATE md_editor_documents SET html = ? WHERE id = ?').bind(html, document.id).run()
  await writeDocument('/' + document.id + '/slug', 'PATCH', { slug: 'guide' })
  await writeDocument('/' + document.id, 'PATCH', { title: 'Renamed', sort_order: 8 })
  assert.equal((await savedBody(document.id)).html, html)
  for (const key of ['guide', document.id]) {
    const page = await articlePage(key)
    assert.ok(page.includes(html))
    assert.ok(page.includes('<title>Renamed</title>'))
  }
})

test('when source and HTML exceed one D1 row, the full latest source stays readable', async () => {
  const { document } = await writeDocument('', 'POST', { title: 'Long', content: '## Short' })
  const source = '文'.repeat(350_000) + '<em>ending</em>'
  assert.ok(Buffer.byteLength(source) < 1_900_000 && Buffer.byteLength(source) * 2 > 2_000_000)
  await writeDocument('/' + document.id, 'PATCH', { content: source })
  const saved = await savedBody(document.id)
  assert.ok(saved.content === source)
  assert.equal(saved.html, null)
  const page = await articlePage(document.id)
  assert.ok(page.includes('<pre>文'))
  assert.ok(page.includes('&lt;em&gt;ending&lt;/em&gt;</pre>'))
  assert.ok(!page.includes('<h2>Short</h2>'))
})

test('a title edit that makes the cached HTML too large still saves the new title', async () => {
  const content = '文'.repeat(260_000)
  const { document } = await writeDocument('', 'POST', { title: 'Short title', content })
  assert.ok((await savedBody(document.id)).html?.includes(content))
  const title = '题'.repeat(180_000)
  await writeDocument('/' + document.id, 'PATCH', { title })
  const row = await db.prepare('SELECT title, content, html FROM md_editor_documents WHERE id = ?')
    .bind(document.id).first()
  assert.ok(row.title === title)
  assert.ok(row.content === content)
  assert.equal(row.html, null)
})

test('a list with ten thousand items keeps its semantic HTML', async () => {
  const items = Array.from({ length: 10_000 }, (_, index) => `- **row ${index}**`)
  const { document } = await writeDocument('', 'POST', { title: 'List', content: items.join('\n') })
  const { html } = await savedBody(document.id)
  assert.ok(html.startsWith('<ul>'))
  assert.equal(html.match(/<li>/g).length, items.length)
  assert.ok(html.includes('<li><strong>row 9999</strong></li>'))
})
