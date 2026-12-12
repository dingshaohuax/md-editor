import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import { createTestHarness, unstable_splitSqlQuery } from 'wrangler'

const server = createTestHarness({
  root: import.meta.dirname,
  workers: [{ config: {
    name: 'rendered-article-test',
    main: '../src/index.ts',
    compatibility_date: '2026-11-23',
    d1_databases: [{
      binding: 'DB', database_name: 'test', database_id: '00000000-0000-4000-8000-000000000001',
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
  const schema = await readFile(new URL('../schema.sql', import.meta.url), 'utf8')
  await db.batch(unstable_splitSqlQuery(schema).map(sql => db.prepare(sql)))
  await db.prepare("INSERT INTO md_editor_documents(title, content) VALUES ('Uncached', '## Old <em>article</em>')").run()
})
after(() => server.close())
after(() => missingSite[Symbol.asyncDispose]())

function requestDocument(path, method, payload) {
  return worker.fetch('/api/documents' + path, {
    method,
    headers: { Authorization: 'Bearer local-test', 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

async function writeDocument(path, method, payload) {
  const response = await requestDocument(path, method, payload)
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
  const { document } = await writeDocument('/1', 'PATCH', { content: source, version: 0 })
  assert.equal(document.version, 0)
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
  await writeDocument('/' + document.id, 'PATCH', { content: '## Updated', version: document.version })
  const path = `/playground/${document.id}/`
  const response = await worker.fetch(origin + path + '?preview=1')
  assert.equal(response.status, 200)
  const page = await response.text()
  assert.deepEqual(paths.pop(), ['/playground/', undefined, undefined])
  const initialData = page.match(/<script id="playground-initial-data" type="application\/json">(.+?)<\/script>/)
  assert.deepEqual(JSON.parse(initialData[1]), { id: document.id, title: 'Same origin', markdown: '## Updated', version: 1 })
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

test('omitting content creates a document with an empty string', async () => {
  const { document } = await writeDocument('', 'POST', { title: 'Blank' })
  assert.equal(document.content, '')
  assert.deepEqual(await savedBody(document.id), { content: '', html: '' })
})

test('POST and PATCH reject null content', async () => {
  const { document } = await writeDocument('', 'POST', { title: 'Guide', content: 'Body' })
  const create = await requestDocument('', 'POST', { title: 'Invalid', content: null })
  const update = await requestDocument('/' + document.id, 'PATCH', { content: null, version: document.version })
  assert.deepEqual([create.status, update.status], [400, 400])
})

test('creating, editing and importing documents store matching HTML when the write returns', async () => {
  const { document } = await writeDocument('', 'POST', { title: 'Created', content: '## Created' })
  assert.equal((await savedBody(document.id)).html.trimEnd(), '<h2>Created</h2>')
  const { document: blank } = await writeDocument('/' + document.id + '/children', 'POST')
  assert.deepEqual(await savedBody(blank.id), { content: '', html: '' })
  const { documents, imported_ids: [parent, child] } = await writeDocument('/import', 'POST', {
    parent_id: null,
    documents: [
      { title: 'Parent', parent_index: null, content: '## Parent' },
      { title: 'Child', parent_index: 0, content: '## Child' },
    ],
  })
  assert.equal(documents.find(({ id }) => id === child).version, 0)
  const { document: revised } = await writeDocument('/' + document.id, 'PATCH', { content: '## Revised', version: document.version })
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
  await writeDocument('/' + document.id, 'PATCH', { content: '', version: revised.version })
  assert.deepEqual(await savedBody(document.id), { content: '', html: '' })
})

test('metadata edits and reads by slug or ID reuse the stored HTML', async () => {
  const { document } = await writeDocument('', 'POST', { title: 'Guide', content: '## Guide' })
  // Custom markup makes accidental parsing on either path observable.
  const html = '<h2 lang="en">Guide</h2>'
  await db.prepare('UPDATE md_editor_documents SET html = ? WHERE id = ?').bind(html, document.id).run()
  await writeDocument('/' + document.id + '/slug', 'PATCH', { slug: 'guide' })
  await writeDocument('/' + document.id, 'PATCH', { title: 'Renamed', sort_order: 8, version: document.version })
  assert.deepEqual(await savedBody(document.id), { content: document.content, html })
  for (const key of ['guide', document.id]) {
    const page = await articlePage(key)
    assert.ok(page.includes(html))
    assert.ok(page.includes('<title>Renamed</title>'))
  }
})

test('text edits require a valid version while metadata changes leave it unchanged', async () => {
  const { document } = await writeDocument('', 'POST', { title: 'Original', content: '## Hello' })
  const path = '/' + document.id
  assert.equal(document.version, 0)
  for (const version of [undefined, null, false, '0', -1, 0.1, Number.MAX_SAFE_INTEGER + 1]) {
    const response = await requestDocument(path, 'PATCH', { title: 'Invalid', version })
    assert.equal(response.status, 400)
  }
  assert.equal((await requestDocument(path, 'PATCH', { content: '' })).status, 400)
  const renamed = await writeDocument(path + '/slug', 'PATCH', { slug: 'unchanged-version' })
  assert.equal(renamed.document.version, 0)
  const reordered = await writeDocument(path, 'PATCH', { sort_order: 5 })
  assert.equal(reordered.document.version, 0)
  assert.equal(reordered.document.title, 'Original')
  assert.equal(reordered.document.content, '## Hello')

  const updated = await writeDocument(path, 'PATCH', { title: 'Changed', content: '', version: 0 })
  assert.equal(updated.document.version, 1)
  assert.equal(updated.document.title, 'Changed')
  assert.equal(updated.document.content, '')
  const { document: parent } = await writeDocument('', 'POST', { title: 'Parent' })
  const move = await writeDocument(path + '/position', 'PATCH', { target_id: parent.id, placement: 'inside' })
  const listed = await (await worker.fetch('/api/documents')).json()
  for (const response of [move, listed]) {
    const summary = response.documents.find(({ id }) => id === document.id)
    assert.equal(summary.title, 'Changed')
    assert.equal(summary.version, 1)
    assert.equal('content' in summary, false)
  }
  const moved = await (await worker.fetch('/api/documents' + path)).json()
  assert.equal(moved.document.version, 1)
  assert.equal(moved.document.parent_id, parent.id)
})

test('only changes to stored text advance the version, but even identical writes require the current version', async () => {
  const { document } = await writeDocument('', 'POST', { title: 'Guide', content: 'Body' })
  const path = '/' + document.id
  const versionAfter = async payload => (await writeDocument(path, 'PATCH', payload)).document.version
  assert.equal(await versionAfter({ title: 'Guide', version: 0 }), 0)
  assert.equal(await versionAfter({ title: 'Guide', content: 'Body', version: 0 }), 0)
  assert.equal(await versionAfter({ title: 'New', content: 'Body', version: 0 }), 1)
  assert.equal(await versionAfter({ title: 'New', content: '', version: 1 }), 2)
  assert.equal(await versionAfter({ content: '', version: 2 }), 2)

  const stale = await requestDocument(path, 'PATCH', { content: '', version: 1 })
  assert.equal(stale.status, 409)
  assert.equal((await stale.json()).code, 'version_conflict')
})

test('two competing text edits share one version and only one can update the article', async () => {
  const { document } = await writeDocument('', 'POST', { title: 'Before', content: '## Before' })
  const path = '/' + document.id
  const responses = await Promise.all([
    requestDocument(path, 'PATCH', { title: 'After', version: 0 }),
    requestDocument(path, 'PATCH', { content: '## After', version: 0 }),
  ])
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409])
  const conflict = await responses.find((response) => response.status === 409).json()
  assert.equal(conflict.code, 'version_conflict')
  const { document: saved } = await responses.find((response) => response.ok).json()
  assert.equal(saved.version, 1)
  assert.equal(saved.title, responses[0].ok ? 'After' : 'Before')
  assert.equal(saved.content, responses[1].ok ? '## After' : '## Before')

  const stale = await requestDocument(path, 'PATCH', { content: '', sort_order: 42, version: 0 })
  assert.equal(stale.status, 409)
  assert.equal((await stale.json()).code, 'version_conflict')
  const current = await (await worker.fetch('/api/documents' + path)).json()
  assert.deepEqual(current.document, saved)
  assert.equal((await savedBody(document.id)).html.trimEnd(), responses[1].ok ? '<h2>After</h2>' : '<h2>Before</h2>')
})

test('version checks preserve missing-document and parent validation errors', async () => {
  const { document } = await writeDocument('', 'POST', { title: 'Stable' })
  const path = '/' + document.id
  const changes = { title: 'Edited', version: 0 }
  const missing = Number.MAX_SAFE_INTEGER
  assert.equal((await requestDocument('/' + missing, 'PATCH', changes)).status, 404)
  for (const [parent_id, error] of [[missing, /does not exist/], [document.id, /cycle/]]) {
    const response = await requestDocument(path, 'PATCH', { ...changes, parent_id })
    assert.equal(response.status, 409)
    assert.match((await response.json()).error, error)
  }
  const { document: updated } = await writeDocument(path, 'PATCH', changes)
  assert.equal(updated.version, 1)
})

test('when source and HTML exceed one D1 row, the full latest source stays readable', async () => {
  const { document } = await writeDocument('', 'POST', { title: 'Long', content: '## Short' })
  const source = '文'.repeat(350_000) + '<em>ending</em>'
  assert.ok(Buffer.byteLength(source) < 1_900_000 && Buffer.byteLength(source) * 2 > 2_000_000)
  await writeDocument('/' + document.id, 'PATCH', { content: source, version: document.version })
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
  await writeDocument('/' + document.id, 'PATCH', { title, version: document.version })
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
