import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createTestHarness } from 'wrangler'

const assetOrigin = 'https://assets.example.test'
const server = createTestHarness({
  root: import.meta.dirname,
  workers: [{ config: {
    name: 'asset-upload-test',
    main: '../src/index.ts',
    compatibility_date: '2026-11-23',
    r2_buckets: [{ binding: 'FILES', bucket_name: 'test-assets' }],
    vars: { ASSET_BASE_URL: assetOrigin, WRITE_TOKEN: 'local-test' },
  } }],
})
const worker = server.getWorker()
let bucket

before(async () => {
  await server.listen()
  bucket = (await worker.getEnv()).FILES
})
after(() => server.close())

async function upload(params, body, contentType = 'application/octet-stream') {
  const response = await worker.fetch('/api/documents/assets?' + new URLSearchParams(params), {
    method: 'POST',
    headers: { Authorization: 'Bearer local-test', 'Content-Type': contentType },
    body,
  })
  assert.equal(response.status, 201)
  const { url } = await response.json()
  const publicUrl = new URL(url)
  assert.equal(publicUrl.origin, assetOrigin)
  assert.equal(publicUrl.search, '')
  assert.equal(publicUrl.hash, '')
  const key = decodeURIComponent(publicUrl.pathname.slice(1))
  const stored = await bucket.get(key)
  assert.ok(stored, 'the returned URL must identify the uploaded R2 object')
  assert.equal(await stored.text(), body)
  return { url, key, metadata: stored.httpMetadata }
}

test('cross-origin attachments download with their original filename while media remain inline', async () => {
  const folder = 'documents/6'
  const { metadata } = await upload({ folder, filename: "预算 (2)'.pdf" }, 'pdf', 'application/pdf')
  assert.equal(metadata.contentDisposition, "attachment; filename*=UTF-8''%E9%A2%84%E7%AE%97%20%282%29%27.pdf")
  for (const [filename, type] of [['photo.png', 'image/png'], ['track.mp3', 'audio/mpeg'], ['movie.mp4', 'video/mp4'], ['photo.jpg', 'application/octet-stream']]) {
    const { metadata } = await upload({ folder, filename }, 'media', type)
    assert.equal(metadata.contentDisposition, undefined)
  }
})

test('document asset URLs preserve readable filenames and escape Markdown and URL delimiters', async () => {
  const folder = 'documents/6'
  const filename = "前端的全栈之路，怎么走？ (2) #100%? [稿]'.md"
  const { url, key } = await upload({ folder, filename }, '附件')
  assert.match(url, /前端的全栈之路，怎么走？/)
  assert.doesNotMatch(url.slice(url.lastIndexOf('/') + 1), /[\s()#?\[\]']/)
  assert.equal(key.replace(/^md-editor\/documents\/6\/[0-9a-f]{12}_/, ''), filename)
})

test('import uploads with the same filename keep distinct objects', async () => {
  const params = { folder: 'imports/00000000-0000-4000-8000-000000000001', filename: 'diagram-v2.final.SVG' }
  const [first, second] = await Promise.all([upload(params, 'first'), upload(params, 'second')])
  for (const { key } of [first, second]) {
    assert.ok(key.startsWith(`md-editor/${params.folder}/`))
    assert.match(key.split('/').pop(), /^[0-9a-f]{12}_diagram-v2\.final\.SVG$/)
  }
  assert.notEqual(first.key, second.key)
})

test('clients that only send an extension still get a working asset URL', async () => {
  const { key } = await upload({ folder: 'documents/6', extension: '.png' }, 'legacy upload')
  assert.match(key, /^md-editor\/documents\/6\/[^/]+\.png$/)
})

test('oversized import names fit the R2 key limit and retain complete Unicode characters and the extension', async () => {
  const folder = 'imports/00000000-0000-4000-8000-000000000001'
  const filename = '报告📄'.repeat(160) + '.PDF'
  const { key } = await upload({ folder, filename }, 'long filename')
  assert.ok(Buffer.byteLength(key) <= 1024)
  assert.match(key, /_报告📄.+\.PDF$/u)
  assert.doesNotMatch(key, /\uFFFD/u)
})
