import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// Exercise the standalone entry without accidentally pulling in the editor.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    assert.doesNotMatch(specifier, /^(?:@tiptap\/|@vizel\/|react(?:-dom)?(?:\/|$))/)
    return next(specifier, context)
  },
})
const { parseMarkdownBlocks, serializeMarkdownBlock } = await import('../src/markdown.ts')
hooks.deregister()

const memo = { name: 'memo', content: 'markdown' }
const issue = { name: 'issue' }
const definitions = [memo, issue]

test('source ranges retain indentation, spaces, mixed newlines, UTF-16 positions and repeated blocks', () => {
  const prefix = '😃 普通正文\r\n\n[link]: url\r\n[link]: url\r\n\r\n'
  const content = '\r\n**正文**\n\r\n- 清单\r\n'
  const container = '  :::memo {#00123 color="blue"}  \r\n' + content + '\r\n :::  '
  const ref = ' :::issue{#00123}  '
  const markdown = prefix + container + '\r\n' + ref + '\n' + ref + '\r\n正文'
  const blocks = parseMarkdownBlocks(markdown, definitions)
  const from = prefix.length
  const to = from + container.length
  const first = to + 2
  const second = first + ref.length + 1
  assert.deepEqual(blocks, [
    { name: 'memo', attrs: { id: '00123', color: 'blue' }, content, raw: container, from, to },
    { name: 'issue', attrs: { id: '00123' }, raw: ref, from: first, to: first + ref.length },
    { name: 'issue', attrs: { id: '00123' }, raw: ref, from: second, to: second + ref.length },
  ])
  for (const block of blocks) assert.equal(markdown.slice(block.from, block.to), block.raw)
  assert.equal(markdown.slice(0, from) + markdown.slice(to), prefix + '\r\n' + ref + '\n' + ref + '\r\n正文')
})

test('empty containers stay distinct from attribute-free references even when fences are adjacent', () => {
  const source = ':::memo\n:::\n:::issue\n:::memo{}\n\n:::\n:::issue'
  const blocks = parseMarkdownBlocks(source, definitions)
  assert.deepEqual(blocks.map(({ name, attrs, content }) => [name, attrs, content]), [
    ['memo', {}, ''], ['issue', {}, undefined], ['memo', {}, ''], ['issue', {}, undefined],
  ])
  assert.equal(Object.hasOwn(blocks[1], 'content'), false)
  assert.equal(serializeMarkdownBlock(blocks[0]), ':::memo\n\n:::')
  assert.equal(serializeMarkdownBlock(blocks[1]), ':::issue')
  assert.deepEqual(parseMarkdownBlocks(source, []), [])
  assert.deepEqual(parseMarkdownBlocks(source, [issue]).map(block => block.name), ['issue', 'issue'])
})

test('serialization canonicalizes attributes and widens the fence only for real delimiters', () => {
  const content = [
    ':::tip', '提示', ':::', '', ':::: tabs', '@tab A', '选项卡', '::::',
    '', ':::::', '', '~~~md', ':::::::', ':::issue', '~~~', '', '\\:::issue',
  ].join('\r\n')
  const [block] = parseMarkdownBlocks(':::issue{#001 color="red"}', definitions)
  assert.equal(serializeMarkdownBlock(block), ':::issue{id="001" color="red"}')
  const attrs = { id: '001', title: '含 "引号" 与 \\ 反斜杠', empty: '' }
  const raw = serializeMarkdownBlock({ name: 'memo', attrs, content })
  assert.ok(raw.startsWith('::::::memo{id="001" title="含 \\"引号\\" 与 \\\\ 反斜杠" empty=""}\n'))
  assert.ok(raw.endsWith('\n::::::'))
  assert.deepEqual(parseMarkdownBlocks(raw, definitions), [
    { name: 'memo', attrs, content, raw, from: 0, to: raw.length },
  ])
})

test('CR-only line breaks in the body survive serialization even next to the closing fence', () => {
  for (const content of ['前文\r:::\r后文', '前文\r后文\r']) {
    const raw = serializeMarkdownBlock({ name: 'memo', content })
    assert.deepEqual(parseMarkdownBlocks(raw, definitions), [
      { name: 'memo', attrs: {}, content, raw, from: 0, to: raw.length },
    ])
  }
})

test('literal and nested markers do not match, malformed input does not consume later valid blocks', () => {
  const samples = [
    ':::unknown', '\\:::issue', '\\:::memo\n正文\n:::', ':::issue{#1 id="2"}',
    ':::memo{id=1}\n正文\n:::', '::::memo\n未闭合\n:::', '    :::issue', '> :::issue',
    '- :::issue', ':::tip\n:::issue\n:::', ':::tabs\n@tab A\n:::issue\n:::',
    '$$\n:::issue\n$$', '~~~md\n:::memo\n:::issue\n:::\n~~~',
    '`example\n:::issue\n:::memo\n正文\n:::\nend`',
  ]
  for (const sample of samples) {
    const source = sample + '\n\n:::issue{#42}'
    const blocks = parseMarkdownBlocks(source, definitions)
    assert.deepEqual(blocks.map(block => block.raw), [':::issue{#42}'], sample)
    assert.equal(blocks[0].from, sample.length + 2)
  }
})

test('inline media does not hide adjacent blocks or expose markers inside the player', () => {
  const samples = [
    '<video src="/v">\n</video>',
    '<audio>\n<source src="/a">\n:::issue\n</audio>',
    '<img src="/i" width="120">  ',
  ]
  for (const media of samples) {
    for (const raw of [':::issue', ':::memo\n正文\n:::']) {
      const blocks = parseMarkdownBlocks(media + '\n' + raw, definitions)
      assert.deepEqual(blocks.map(block => [block.from, block.raw]), [[media.length + 1, raw]], media)
    }
  }
  for (const src of ['mailto:test', 'mailto&#58;test', 'mailto&colon;test', '&#x23;fragment']) {
    assert.deepEqual(parseMarkdownBlocks(`<video src="${src}">\n</video>\n:::issue`, definitions), [])
  }
})

test('custom syntax shares registration order and verifies round trips without calling editor hooks', () => {
  const custom = {
    name: 'ticket',
    parse: line => /^@ticket\((\d+)\)$/.exec(line)?.[1] ?? null,
    serialize: id => '@ticket(' + id + ')',
    create: () => assert.fail('not creating'),
    onDuplicate: () => assert.fail('not duplicating'),
    render: () => assert.fail('not rendering'),
  }
  const other = { ...custom, name: 'other' }
  const source = '@ticket(001)\n:::ticket{#2}'
  const [block] = parseMarkdownBlocks(source, [custom, other])
  assert.equal(block.name, 'ticket')
  assert.equal(serializeMarkdownBlock(block, [custom, other]), '@ticket(001)')
  assert.equal(serializeMarkdownBlock(block), ':::ticket{id="001"}')
  assert.equal(parseMarkdownBlocks(source, [other, custom])[0].name, 'other')
  assert.throws(() => serializeMarkdownBlock(block, [other, custom]))
  assert.throws(() => serializeMarkdownBlock({ name: 'ticket', attrs: { id: '1', view: 'lost' } }, [custom]))
})

test('invalid names, definitions, attributes and mismatched block shapes fail before emitting Markdown', () => {
  for (const name of ['warning', 'tabs', 'no space', 'a\n:::issue']) {
    assert.throws(() => parseMarkdownBlocks('', [{ name }]))
    assert.throws(() => serializeMarkdownBlock({ name }))
  }
  assert.throws(() => parseMarkdownBlocks('', [memo, memo]))
  assert.throws(() => parseMarkdownBlocks('', [{ name: 'issue', parse: () => null }]))
  for (const attrs of [{ title: 'bad\nline' }, { value: 2 }, { 'bad key': 'value' }]) {
    assert.throws(() => serializeMarkdownBlock({ name: 'memo', attrs, content: '' }))
  }
  assert.throws(() => serializeMarkdownBlock({ name: 'issue', content: '' }, definitions))
  assert.throws(() => serializeMarkdownBlock({ name: 'memo' }, definitions))
  assert.throws(() => serializeMarkdownBlock({ name: 'unknown' }, definitions))
})

test('fenced code in list items and their continuations round-trips inside a container', () => {
  for (const content of [
    'a. ~~~\n   foo\n   ~~~',
    'III. ```md\n     :::\n     ```',
    '1. foo\n\n   ~~~\n   hi\n    ~~~',
    '   ~~~\n    ~~~\n:::\n   ~~~',
  ]) {
    const raw = serializeMarkdownBlock({ name: 'memo', content })
    assert.equal(raw, ':::memo\n' + content + '\n:::')
    assert.deepEqual(parseMarkdownBlocks(raw, definitions).map(block => block.content), [content])
  }
})
