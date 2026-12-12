import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createAutosave } from '../src/documents/autosave.ts'

const server = { title: 'Server', content: 'Current', version: 7 }

beforeEach(t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100_000 })
})

function tab(onTitleChange) {
  const requests = []
  const statuses = new Map()
  const editor = createAutosave((id, changes) => {
    const { promise, resolve, reject } = Promise.withResolvers()
    requests.push({ id, changes, resolve, reject })
    return promise
  }, (id, status) => statuses.set(id, status), onTitleChange)
  editor.initialize(1, server)
  return { ...editor, requests, statuses }
}

test('reading the current Markdown consumes the latest snapshot once and keeps edits in this tab', t => {
  const editor = tab()
  const read = t.mock.fn(() => '')
  editor.updateContent(1, read)
  assert.equal(read.mock.callCount(), 0)
  assert.equal(editor.getContent(1), '')
  assert.equal(editor.getContent(1), '')
  assert.equal(read.mock.callCount(), 1)
  editor.updateContent(1, () => undefined)
  assert.equal(editor.getContent(1), '')
  assert.equal(editor.getPending(1).content, '')
  assert.equal(editor.requests.length, 0)

  const other = tab()
  assert.equal(other.getContent(1), server.content)
  assert.equal(other.getPending(1), undefined)
  editor.saveNow(1)
  assert.deepEqual(editor.requests[0].changes, { content: '', version: 7 })
  assert.equal(read.mock.callCount(), 1)
})

test('one second after the last edit, title and body share one write', t => {
  const editor = tab()
  const read = t.mock.fn(text => text)
  editor.updateTitle(1, 'New')
  editor.updateContent(1, () => read('First'))
  t.mock.timers.tick(900)
  editor.updateContent(1, () => read('Last'))
  t.mock.timers.tick(999)
  assert.equal(editor.requests.length, 0)
  assert.equal(read.mock.callCount(), 0)
  t.mock.timers.tick(1)
  assert.equal(read.mock.callCount(), 1)
  assert.deepEqual(editor.requests[0].changes, { title: 'New', content: 'Last', version: 7 })
})

test('continuous typing starts a new 15-second window with each batch of unsaved edits', async t => {
  const editor = tab()
  const read = t.mock.fn(i => 'Edit ' + i)
  for (let batch = 0; batch < 2; batch++) {
    for (let i = 0; i < 30; i++) {
      if (i) t.mock.timers.tick(500)
      editor.updateContent(1, () => read(batch * 30 + i))
    }
    t.mock.timers.tick(499)
    assert.equal(editor.requests.length, batch)
    assert.equal(read.mock.callCount(), batch)
    t.mock.timers.tick(1)
    assert.equal(read.mock.callCount(), batch + 1)
    const content = 'Edit ' + (batch * 30 + 29)
    assert.deepEqual(editor.requests[batch].changes, { content, version: server.version + batch })
    editor.requests[batch].resolve({ ...server, content, version: server.version + batch + 1 })
    await Promise.resolve()
  }
})

test('manual save and switching documents flush immediately and independently', async t => {
  const editor = tab()
  editor.updateContent(1, () => 'First')
  editor.flush(1)
  editor.initialize(2, server)
  editor.updateTitle(2, 'Second')
  editor.saveNow(2)
  assert.deepEqual(editor.requests.map(({ id, changes }) => [id, changes]), [
    [1, { content: 'First', version: 7 }],
    [2, { title: 'Second', content: server.content, version: 7 }],
  ])
  editor.setActive(1)
  assert.equal(editor.getPending(1).content, 'First')
  editor.requests[0].resolve({ ...server, content: 'First', version: 8 })
  await Promise.resolve()
  assert.equal(editor.getPending(1), undefined)
  assert.equal(editor.getContent(1), 'First')
  t.mock.timers.tick(15_000)
  assert.equal(editor.requests.length, 2)
})

test('autosave skips unchanged content and undone edits', t => {
  const editor = tab()
  editor.flush(1)
  editor.updateTitle(1, 'Temporary')
  editor.updateTitle(1, server.title)
  editor.updateContent(1, () => 'Temporary')
  assert.equal(editor.getContent(1), 'Temporary')
  editor.updateContent(1, () => server.content)
  assert.equal(editor.getPending(1), undefined)
  t.mock.timers.tick(1000)
  editor.flush(1)
  assert.equal(editor.getPending(1), undefined)
  assert.equal(editor.statuses.get(1), undefined)
  assert.equal(editor.requests.length, 0)
})

test('manual save resends unchanged Markdown and coalesces repeated shortcuts during the write', async () => {
  const editor = tab()
  editor.saveNow(1)
  editor.saveNow(1)
  assert.deepEqual(editor.statuses.get(1), { state: 'saving', mode: 'manual' })
  assert.deepEqual(editor.requests[0].changes, { content: server.content, version: 7 })
  editor.requests[0].resolve(server)
  await Promise.resolve()
  assert.equal(editor.requests.length, 1)
  assert.equal(editor.statuses.get(1).state, 'saved')
  editor.saveNow(1)
  assert.deepEqual(editor.requests[1].changes, { content: server.content, version: 7 })
})

test('manual save during a title-only autosave sends the body with the acknowledged version', async t => {
  const editor = tab()
  editor.updateTitle(1, 'New')
  t.mock.timers.tick(1000)
  assert.deepEqual(editor.requests[0].changes, { title: 'New', version: 7 })
  editor.saveNow(1)
  assert.equal(editor.requests.length, 1)
  editor.requests[0].resolve({ ...server, title: 'New', version: 8 })
  await Promise.resolve()
  assert.deepEqual(editor.requests[1].changes, { content: server.content, version: 8 })
})

test('an unchanged body can be retried after a failed manual save', async () => {
  for (const error of [new Error('response lost'), { isAxiosError: true, response: { status: 503 } }]) {
    const editor = tab()
    editor.saveNow(1)
    editor.requests[0].reject(error)
    await Promise.resolve()
    assert.equal(editor.statuses.get(1).state, 'error')
    assert.equal(editor.statuses.get(1).needsRefresh, false)
    editor.saveNow(1)
    assert.deepEqual(editor.requests[1].changes, { content: server.content, version: 7 })
  }
})

test('a queued save sends the latest content with the acknowledged version', async t => {
  const editor = tab()
  editor.updateContent(1, () => 'First')
  editor.saveNow(1)
  editor.updateContent(1, () => 'Second')
  t.mock.timers.tick(1000)
  editor.updateContent(1, () => 'Latest')
  assert.equal(editor.requests.length, 1)
  editor.requests[0].resolve({ ...server, content: 'First', version: 8 })
  await Promise.resolve()
  assert.deepEqual(editor.requests[1].changes, { content: 'Latest', version: 8 })
  editor.requests[1].resolve({ ...server, content: 'Latest', version: 9 })
  await Promise.resolve()
  t.mock.timers.tick(15_000)
  assert.equal(editor.requests.length, 2)
  assert.equal(editor.getPending(1), undefined)
  assert.equal(editor.statuses.get(1).state, 'saved')
})

test('an earlier acknowledgement keeps the latest title visible until saved', async () => {
  const titles = []
  const editor = tab((id, draft, confirmed) => titles.push([id, draft, confirmed?.version]))
  editor.updateTitle(1, 'First')
  editor.saveNow(1)
  editor.updateTitle(1, 'Second')
  editor.flush(1)
  editor.initialize(2, server)
  editor.requests[0].resolve({ ...server, title: 'First', version: 8 })
  await Promise.resolve()
  assert.deepEqual(titles.at(-1), [1, 'Second', 8])
  assert.deepEqual(editor.requests[1].changes, { title: 'Second', version: 8 })
  editor.requests[1].resolve({ ...server, title: 'Second', version: 9 })
  await Promise.resolve()
  assert.deepEqual(titles.at(-1), [1, undefined, 9])
  assert.equal(editor.getContent(1), undefined)
})

test('undo during a write restores the original content after the write succeeds', async () => {
  const editor = tab()
  editor.updateContent(1, () => 'Temporary')
  editor.saveNow(1)
  editor.updateContent(1, () => server.content)
  editor.flush(1)
  editor.requests[0].resolve({ ...server, content: 'Temporary', version: 8 })
  await Promise.resolve()
  assert.deepEqual(editor.requests[1].changes, { content: server.content, version: 8 })
})

test('a failed background write keeps its content for manual retry', async () => {
  const editor = tab()
  editor.updateContent(1, () => 'Local')
  editor.flush(1)
  editor.initialize(2, server)
  editor.requests[0].reject(new Error('connection lost'))
  await Promise.resolve()
  assert.equal(editor.statuses.get(1).needsRefresh, false)
  assert.equal(editor.statuses.get(2), undefined)
  assert.equal(editor.getPending(1).content, 'Local')
  editor.setActive(1)
  editor.saveNow(1)
  assert.equal(editor.requests[1].id, 1)
  assert.deepEqual(editor.requests[1].changes, { content: 'Local', version: 7 })
  editor.requests[1].resolve({ ...server, content: 'Local', version: 8 })
  await Promise.resolve()
  assert.equal(editor.getPending(1), undefined)
  assert.equal(editor.statuses.get(1).state, 'saved')
})

test('a conflict pauses queued, manual and automatic writes while edits remain available', async t => {
  const editor = tab()
  editor.updateContent(1, () => 'First')
  editor.saveNow(1)
  editor.updateContent(1, () => 'Second')
  editor.saveNow(1)
  editor.requests[0].reject({ isAxiosError: true, response: { status: 409 } })
  await Promise.resolve()
  editor.updateTitle(1, 'Local title')
  editor.updateContent(1, () => 'Latest')
  t.mock.timers.tick(15_000)
  editor.saveNow(1)
  editor.flush(1)
  assert.equal(editor.requests.length, 1)
  assert.equal(editor.statuses.get(1).needsRefresh, true)
  assert.equal(editor.getContent(1), 'Latest')
  assert.equal(editor.getPending(1).title, 'Local title')

  editor.initialize(1, { ...server, content: 'Remote', version: 9 })
  assert.equal(editor.getPending(1), undefined)
  assert.equal(editor.getContent(1), 'Remote')
  editor.updateContent(1, () => 'New')
  editor.saveNow(1)
  assert.deepEqual(editor.requests[1].changes, { content: 'New', version: 9 })
})

test('undo during a rejected write clears the unsaved title without retrying', async t => {
  const editor = tab()
  editor.updateTitle(1, 'Temporary')
  editor.saveNow(1)
  editor.updateTitle(1, server.title)
  editor.requests[0].reject({ isAxiosError: true, response: { status: 503 } })
  await Promise.resolve()
  t.mock.timers.tick(15_000)
  assert.equal(editor.requests.length, 1)
  assert.equal(editor.statuses.get(1), undefined)
  assert.equal(editor.getPending(1), undefined)
})

test('undo before or after a lost response requires checking the server version', async t => {
  for (const beforeFailure of [true, false]) {
    const editor = tab()
    editor.updateContent(1, () => 'Temporary')
    editor.saveNow(1)
    if (beforeFailure) editor.updateContent(1, () => server.content)
    editor.requests[0].reject(new Error('response lost'))
    await Promise.resolve()
    if (!beforeFailure) editor.updateContent(1, () => server.content)
    editor.saveNow(1)
    t.mock.timers.tick(15_000)
    assert.equal(editor.requests.length, 1)
    assert.equal(editor.statuses.get(1).needsRefresh, true)
    assert.equal(editor.getPending(1).content, server.content)
  }
})

test('deletion and disposal cancel pending reads and ignore late acknowledgements', async t => {
  for (const cleanup of ['forget', 'dispose']) {
    const editor = tab()
    const read = t.mock.fn(() => 'Later')
    editor.updateTitle(1, 'First')
    editor.saveNow(1)
    editor.updateContent(1, read)
    if (cleanup === 'forget') editor.forget([1])
    else editor.dispose()
    const status = editor.statuses.get(1)
    editor.requests[0].resolve({ ...server, title: 'First', version: 8 })
    await Promise.resolve()
    t.mock.timers.tick(15_000)
    assert.equal(read.mock.callCount(), 0)
    assert.equal(editor.requests.length, 1)
    assert.equal(editor.getContent(1), undefined)
    assert.equal(editor.statuses.get(1), status)
  }
})
