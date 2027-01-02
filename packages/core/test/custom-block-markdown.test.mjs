import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Callout from '../src/extensions/callout.ts'
import MarkdownCodeBlock from '../src/extensions/code-block/markdown.ts'
import { scanCustomBlockLines } from '../src/extensions/custom-block/markdown.ts'
import { createCustomBlock } from '../src/extensions/custom-block/node.ts'
import { createCustomBlockRegistry } from '../src/extensions/custom-block/registry.ts'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownParagraph from '../src/extensions/paragraph.ts'
import { Tab, Tabs } from '../src/extensions/tabs.ts'
import { taskListExtensions } from '../src/extensions/task-list.ts'
import { parseMarkdownBlocks } from '../src/markdown.ts'

const issue = {
  name: 'issue', label: '工单',
  create: () => assert.fail('loading must not call the insertion factory'),
  render: () => null,
}
const poll = { ...issue, name: 'poll', label: '投票' }
const divider = { name: 'divider', label: '分隔线', render: () => null }

function createEditor(t, content, definitions = [issue, poll]) {
  const extensions = [
    StarterKit.configure({ codeBlock: false, paragraph: false }),
    MarkdownParagraph, MarkdownCodeBlock, Tabs, Tab, Callout, ...taskListExtensions, EditorMarkdown,
  ]
  if (definitions.length) extensions.push(createCustomBlock(createCustomBlockRegistry(definitions)))
  const editor = new Editor({ element: null, contentType: 'markdown', extensions, content })
  t.after(() => editor.destroy())
  return editor
}

function roundTrip(editor) {
  editor.state.doc.check()
  const original = editor.getJSON()
  const markdown = editor.getMarkdown()
  editor.commands.setContent(markdown, { contentType: 'markdown' })
  assert.deepEqual(editor.getJSON(), original)
  assert.equal(editor.getMarkdown(), markdown)
}

const memo = { name: 'memo', label: '便签', content: 'markdown' }

test('source scanning matches the editor across Markdown contexts and discarded link definitions', t => {
  const definitions = [memo, issue]
  const source = [
    '正文\n    :::issue\n---',
    ':::tip\n:::issue\n:::',
    ':::tabs\n@tab A\n:::issue\n:::',
    '> :::issue',
    '> first\n2) list\n> last\ncontinuation',
    '- :::issue',
    '`sample\n:::issue\nend`',
    '~~~markdown\n:::memo\n内容\n:::\n~~~',
    '::::memo{#1}\n:::tip\n提示\n:::\n::::',
    '[link]: x\n[link]: :::issue\n:::issue',
    ':::issue{#1}\n:::issue{#1}',
  ].join('\n\n').replaceAll('\n', '\r\n')
  const editor = createEditor(t, source, definitions)
  const nodes = editor.getJSON().content.filter(node => ['customBlock', 'customContainer'].includes(node.type))
  const matches = parseMarkdownBlocks(source, definitions)
  assert.deepEqual(matches.map(({ name, attrs }) => [name, attrs]),
    nodes.map(({ attrs }) => [attrs.kind, attrs.attributes]))
  assert.deepEqual(matches.map(block => block.name), ['memo', 'issue', 'issue', 'issue'])
  assert.equal(matches[1].from, source.indexOf('\r\n:::issue\r\n\r\n:::issue{#1}') + 2)
})

test('a discarded link definition cannot lend its target to the next identical marker', t => {
  const editor = createEditor(t, 'Document')
  for (const newline of ['\n', '\r\n']) {
    const prefix = ['[a]: url', '[a]:', ':::issue', '', ''].join(newline)
    const source = prefix + ':::issue'
    const [block] = parseMarkdownBlocks(source, [issue])
    assert.equal(block.from, prefix.length)
    assert.equal(block.to, source.length)
    assert.deepEqual(scanCustomBlockLines(editor, source), [{ line: 4, ref: { kind: 'issue', attributes: {} } }])
    const custom = { name: 'ref', parse: line => line === '[a]:' ? {} : null, serialize: () => '[a]:' }
    assert.equal(parseMarkdownBlocks(prefix + '[a]:', [custom])[0].from, prefix.length)
  }
})

test('inline delimiters in adjacent block attributes stay local to their own line', t => {
  for (const title of ['a*b', '*', '_', '`', '~']) {
    const marker = `:::issue{title="${title}"}`
    const source = [marker, marker, marker, '`example', ':::issue', 'end`'].join('\n')
    const editor = createEditor(t, source)
    assert.deepEqual(editor.getJSON().content.map(node => node.type), ['customBlock', 'customBlock', 'customBlock', 'paragraph'])
    assert.deepEqual(parseMarkdownBlocks(source, [issue]).map(block => block.attrs), [{ title }, { title }, { title }])
    assert.deepEqual(scanCustomBlockLines(editor, source).map(block => block.line), [0, 1, 2])
    roundTrip(editor)
  }
})

test('standalone scanning respects editor list continuations and task boundaries', t => {
  const definitions = [memo, issue]
  const source = [
    'a. first\n:::issue{#inside}\n:::memo\nnested\n:::',
    'iii) second\n\n  :::issue{#child}',
    '> quote\niv. item\n> quote\n:::issue{#quoted}',
    '1. item\n:::issue{#continuation}\n# heading\n:::issue{#after}',
    '- [ ] todo\n  :::issue{#indented}\n- [x] done\n:::memo{#outside}\nbody\n:::',
  ].join('\n\n')
  const editor = createEditor(t, source, definitions)
  const nodes = editor.getJSON().content.filter(node => ['customBlock', 'customContainer'].includes(node.type))
  const ids = parseMarkdownBlocks(source, definitions).map(block => block.attrs.id)
  assert.deepEqual(ids, ['after', 'outside'])
  assert.deepEqual(ids, nodes.map(node => node.attrs.attributes.id))
})

test('named attributes round-trip as strings in either opening style and survive body edits', t => {
  const meta = 'id="001233" type="warning" color="red" future-key="新 值" empty=""'
  for (const space of ['', ' ', '\t']) {
    const editor = createEditor(t, '前文\r\n:::memo' + space + '{' + meta + '}  \r\n**正文**\r\n:::\r\n后文', [memo])
    const { doc } = editor.state
    assert.deepEqual(doc.child(1).attrs.attributes, {
      id: '001233', type: 'warning', color: 'red', 'future-key': '新 值', empty: '',
    })
    editor.view.dispatch(editor.state.tr.insertText('改写', doc.firstChild.nodeSize + 3))
    assert.equal(editor.getMarkdown(), '前文\n\n:::memo{' + meta + '}\n**正改写文**\n:::\n\n后文')
    roundTrip(editor)
  }
})

test('named containers read #id shorthand and always serialize a quoted id', t => {
  const source = ':::memo{#001233 color="red"}\n**正文**\n:::\n\n:::card {title="#123" #item_2-a}\n内容\n:::'
  const editor = createEditor(t, source, [memo, { ...memo, name: 'card' }])
  const { doc } = editor.state
  assert.deepEqual(doc.firstChild.attrs.attributes, { id: '001233', color: 'red' })
  assert.deepEqual(doc.lastChild.attrs.attributes, { title: '#123', id: 'item_2-a' })
  assert.equal(editor.getMarkdown(), ':::memo{id="001233" color="red"}\n**正文**\n:::\n\n:::card{title="#123" id="item_2-a"}\n内容\n:::')
  roundTrip(editor)
})

test('escaped values, wider fences and custom titles keep attributes separate from markup', t => {
  const definition = { ...memo, name: 'my-card', getTitle: ({ name, attrs }) => name + ' · ' + attrs.title }
  const meta = 'kind="other" title="a } \\"quote\\" \\\\ { b" onclick="ignore" class="custom"'
  const source = '::::my-card{' + meta + '}\n:::note\n\n嵌套内容\n\n:::\n::::'
  const editor = createEditor(t, source, [definition])
  const node = editor.state.doc.firstChild
  assert.equal(node.attrs.kind, 'my-card')
  assert.equal(node.attrs.attributes.kind, 'other')
  const [, attrs, header] = node.type.spec.toDOM(node)
  assert.equal(header[2], 'my-card · a } "quote" \\ { b')
  assert.equal(attrs.class, 'md-editor-custom-container')
  assert.equal(attrs.onclick, undefined)
  assert.equal(editor.getMarkdown(), source)
  roundTrip(editor)
})

test('escaped, malformed and incomplete attributes stay literal without swallowing the next block', t => {
  for (const line of [
    '\\:::memo{id="001233"}', ':::memo{1233}', ':::memo{id=1233}', ':::memo{id="x";type="y"}',
    ':::memo{id="x" id="y"}', ':::memo{id="x" broken}', ':::memo{id="unterminated}', ':::memo{id="x"} extra',
    '\\:::memo{#1233}', '::: {#1233}', ':::memo{#}', ':::memo{#a #b}', ':::memo{#a id="b"}',
    ':::memo{id="a" #b}', ':::memo{#a.color}', ':::memo{#a;type="b"}', ':::memo{#a#b}',
  ]) {
    const editor = createEditor(t, line + '\n正文\n:::\n\n:::memo\n下一段\n:::', [memo])
    assert.equal(editor.state.doc.firstChild.type.name, 'paragraph', line)
    assert.equal(editor.state.doc.firstChild.textContent, line.replace(/^\\/, '') + '\n正文\n:::')
    assert.equal(editor.state.doc.lastChild.type.name, 'customContainer')
    roundTrip(editor)
  }
})

test('literal callout openers cannot borrow the closing fence of a following container', t => {
  for (const [opener, block, type] of [
    ['\\:::note', ':::memo{#1}\n正文\n:::', 'customContainer'],
    ['\\::: warning 提示', '::: tabs\n@tab A\n正文\n:::', 'tabs'],
    ['\\:::tip', ':::note\n正文\n:::', 'callout'],
  ]) {
    const editor = createEditor(t, opener + '\n\n' + block, type === 'customContainer' ? [memo] : [])
    assert.deepEqual(editor.state.doc.children.map(node => node.type.name), ['paragraph', type])
    roundTrip(editor)
  }
  roundTrip(createEditor(t, '\\:::note\n正文\n:::', []))
})

test('editable containers keep their Markdown body alongside built-in notes, tabs and single-line blocks', t => {
  const body = ':::memo\n周五前确认 **发布计划**。\n\n- 更新文档\n- 检查示例\n:::'
  const source = [':::note\n内置备注\n:::', body, '::: tabs\n@tab A\n正文\n:::', ':::poll{#17}'].join('\n')
  const editor = createEditor(t, source.replaceAll('\n', '\r\n'), [memo, poll])
  const nodes = editor.getJSON().content
  assert.deepEqual(nodes.map(node => node.type), ['callout', 'customContainer', 'tabs', 'customBlock'])
  assert.equal(nodes[0].attrs.kind, 'note')
  assert.equal(nodes[1].attrs.kind, 'memo')
  assert.equal(nodes[1].content[0].content[1].marks[0].type, 'bold')
  assert.equal(nodes[1].content[1].type, 'bulletList')
  assert.ok(editor.getMarkdown().includes(body))
  roundTrip(editor)
  for (const name of ['note', 'warning', 'caution', 'tip', 'danger', 'info', 'important', 'tabs', 'a.*']) {
    assert.throws(() => createCustomBlockRegistry([{ ...memo, name }]), /name/)
    assert.throws(() => createCustomBlockRegistry([{ ...issue, name }]), /name/)
  }
  assert.throws(() => createCustomBlockRegistry([issue, { ...memo, name: 'issue' }]), /duplicate/)
  const other = createEditor(t, body, [poll])
  assert.equal(other.schema.nodes.customContainer, undefined)
  assert.ok(other.state.doc.textContent.includes(':::memo'))
})

test('containers preserve empty paragraphs, wider fences, code examples and literal single-line markers', t => {
  for (const source of [
    ':::memo\n:::',
    ':::memo{#1233}\n:::',
    ':::memo\n\n\n正文\n\n\n\n下一段\n\n\n:::',
    ':::memo\n```md\n:::\n```\n:::',
    '::::memo\n:::note\n第一段\n:::\n\n另一段\n::::',
    ':::memo\n:::poll{#17}\n:::',
    ':::memo\n:::divider\n:::',
  ]) {
    const editor = createEditor(t, source, [memo, poll, divider])
    assert.equal(editor.state.doc.childCount, 1)
    assert.equal(editor.state.doc.firstChild.type.name, 'customContainer')
    assert.ok(editor.state.doc.firstChild.childCount)
    assert.ok(!editor.state.doc.toString().includes('customBlock'))
    roundTrip(editor)
  }
})

test('unknown, escaped, incomplete and code-fenced containers remain text', t => {
  for (const source of [
    ':::other\n正文\n:::', '\\:::memo\n正文\n:::', ':::memo\n还没有写完',
    '~~~md\n:::memo\n正文\n:::\n~~~', '> :::memo\n> 正文\n> :::',
    '`code\n:::memo\n正文\n:::\nend`',
  ]) {
    const editor = createEditor(t, source, [memo])
    assert.doesNotMatch(editor.state.doc.toString(), /customContainer/, source)
    roundTrip(editor)
  }
})

test('top-level single-line blocks interrupt paragraphs, keep neighboring marks and canonicalize shorthand', t => {
  const lines = [':::poll{#17}', '**前文**', ':::issue{#BUG-42 view="compact"}', ':::issue{id="BUG-42"}', '后文', ':::poll{#18}']
  for (const newline of ['\n', '\r\n']) {
    const editor = createEditor(t, lines.join(newline))
    const children = editor.getJSON().content
    assert.deepEqual(children.map(node => node.type), [
      'customBlock', 'paragraph', 'customBlock', 'customBlock', 'paragraph', 'customBlock',
    ])
    assert.deepEqual({ ...children[0].attrs }, { kind: 'poll', attributes: { id: '17' } })
    assert.deepEqual({ ...children[2].attrs }, { kind: 'issue', attributes: { id: 'BUG-42', view: 'compact' } })
    assert.equal(editor.getMarkdown(), [
      ':::poll{id="17"}', '**前文**', ':::issue{id="BUG-42" view="compact"}', ':::issue{id="BUG-42"}', '后文', ':::poll{id="18"}',
    ].join('\n\n'))
    roundTrip(editor)
  }
})

test('single-line blocks and containers share quoted strings, escapes and shorthand in any attribute position', t => {
  const meta = 'title="a } \\"quote\\" \\\\ { b" #001233 future-key="新 值" empty=""'
  const canonical = meta.replace('#001233', 'id="001233"')
  for (const space of ['', ' ', '\t']) {
    const editor = createEditor(t, [
      ':::issue' + space + '{' + meta + '}  ',
      ':::memo' + space + '{' + meta + '}\n正文\n:::',
      '::: issue {id="工单 42" view="full"}',
    ].join('\n\n'), [issue, memo])
    const { doc } = editor.state
    assert.deepEqual(doc.firstChild.attrs.attributes, doc.child(1).attrs.attributes)
    assert.deepEqual(doc.lastChild.attrs.attributes, { id: '工单 42', view: 'full' })
    assert.equal(editor.getMarkdown(), [
      ':::issue{' + canonical + '}', ':::memo{' + canonical + '}\n正文\n:::', ':::issue{id="工单 42" view="full"}',
    ].join('\n\n'))
    roundTrip(editor)
  }
})

test('single-line blocks allow no attributes, arbitrary attributes and empty or whitespace IDs', t => {
  const progress = { name: 'progress', label: '进度', render: () => null }
  const lines = [':::divider', ':::divider{}', ':::progress{value="80"}', ':::issue{id=""}', ':::issue{id="  "}']
  const editor = createEditor(t, lines.join('\n'), [divider, progress, issue])
  const nodes = editor.getJSON().content
  assert.ok(nodes.every(node => node.type === 'customBlock'))
  assert.deepEqual(nodes.map(node => node.attrs.attributes), [{}, {}, { value: '80' }, { id: '' }, { id: '  ' }])
  assert.equal(editor.getMarkdown(), [':::divider', ':::divider', ...lines.slice(2)].join('\n\n'))
  roundTrip(editor)
})

test('single-line blocks reject malformed or bare attributes as a whole', t => {
  const literals = [
    ':::issue{BUG-42}', '@poll(17)', ':::issue{id=42}', ':::issue{#}', ':::issue{#a #b}', ':::issue{#a id="b"}',
    ':::issue{view="x" view="y"}', ':::issue{view="x" broken}', ':::issue{view="x";color="red"}',
    ':::issue{#a view="x" view="y"}', ':::issue{#a;view="x"}', ':::issue{#a broken}', ':::issue{#a view="unfinished}',
  ].join('\n')
  const editor = createEditor(t, literals + '\n:::issue{#42}')
  assert.equal(editor.state.doc.childCount, 2)
  assert.equal(editor.state.doc.firstChild.textContent, literals)
  assert.equal(editor.state.doc.lastChild.type.name, 'customBlock')
  roundTrip(editor)
})

test('explicit blank paragraphs around single-line blocks survive reload', t => {
  const editor = createEditor(t, '\n\n:::poll{#17}\n\n\n\n:::issue{#BUG-42}\n\n')
  assert.equal(editor.state.doc.toString(), 'doc(paragraph, customBlock, paragraph, customBlock, paragraph)')
  roundTrip(editor)
})

test('registration and first match are local to each editor', t => {
  const line = ':::poll{id="17"}'
  const other = {
    ...poll, name: 'other',
    parse: text => /^:::poll\{id="(\d+)"\}$/.exec(text)?.[1] ?? null,
    serialize: id => ':::poll{id="' + id + '"}',
  }
  const a = createEditor(t, line, [poll, other])
  const b = createEditor(t, line, [])
  const c = createEditor(t, line, [other, poll])
  assert.equal(a.state.doc.firstChild.attrs.kind, 'poll')
  assert.equal(b.schema.nodes.customBlock, undefined)
  assert.equal(b.state.doc.firstChild.textContent, line)
  assert.equal(c.state.doc.firstChild.attrs.kind, 'other')
  for (const editor of [a, b, c]) roundTrip(editor)
})

test('custom single-line formats can return attributes with or without an ID', t => {
  const ticket = {
    ...issue, name: 'ticket',
    parse(line) {
      const match = /^@ticket\((\d+),(\w+)\)$/.exec(line)
      return match ? { id: match[1], view: match[2] } : null
    },
    serialize: (id, attrs) => `@ticket(${id},${attrs.view})`,
  }
  const progress = {
    name: 'progress', label: '进度', render: () => null,
    parse(line) {
      const match = /^@progress\((\d+)\)$/.exec(line)
      return match ? { value: match[1] } : null
    },
    serialize: (_id, attrs) => `@progress(${attrs.value})`,
  }
  const editor = createEditor(t, '@ticket(007,compact)\n@progress(80)\n:::divider', [ticket, progress, divider])
  assert.deepEqual(editor.state.doc.firstChild.attrs.attributes, { id: '007', view: 'compact' })
  assert.deepEqual(editor.state.doc.child(1).attrs.attributes, { value: '80' })
  assert.deepEqual(editor.state.doc.lastChild.attrs.attributes, {})
  assert.equal(editor.getMarkdown(), '@ticket(007,compact)\n\n@progress(80)\n\n:::divider')
  roundTrip(editor)
})

test('code, partial lines and nested examples keep their normal Markdown meaning', t => {
  const marker = ':::issue{#BUG-42 view="compact"}'
  const examples = [
    `before ${marker}`, `${marker} after`, '`' + marker + '`', '`code\n' + marker + '\nhere`',
    '    ' + marker, '\t' + marker, '~~~md\n' + marker + '\n~~~', '````md\n```\n' + marker + '\n````',
    '> ' + marker, '- ' + marker, '1. title\n\n   ' + marker,
    '::: tip\n' + marker + '\n:::', '::: tabs\n@tab A\n' + marker + '\n:::',
  ]
  for (const example of examples) {
    const editor = createEditor(t, example)
    editor.state.doc.descendants(node => assert.notEqual(node.type.name, 'customBlock', example))
    assert.equal(editor.state.doc.textContent.includes(marker), true, example)
    roundTrip(editor)
  }
})

test('escaped and manually typed literal lines stay editable after a reload', t => {
  const word = {
    ...issue, name: 'word', parse: line => /^word\((\d+)\)$/.exec(line)?.[1] ?? null,
    serialize: id => `word(${id})`,
  }
  const input = 'start\n\\:::issue{#BUG-42}\n\\:::poll{id="17"}\n\\:::divider\nend'
  const editor = createEditor(t, input, [issue, poll, word, divider])
  assert.equal(editor.state.doc.textContent, input.replaceAll('\\', ''))
  assert.equal(editor.getMarkdown(), input)
  roundTrip(editor)
  editor.view.dispatch(editor.state.tr.insertText('word(7)', 1, editor.state.doc.content.size - 1))
  roundTrip(editor)
  assert.equal(editor.state.doc.firstChild.textContent, 'word(7)')
})

test('identical markers and repeated IDs remain independent blocks beside malformed text', t => {
  const editor = createEditor(t, ':::poll{#17}\n:::poll{#17}\n:::poll{broken}\n:::poll{id="17" view="other"}')
  assert.equal(editor.state.doc.toString(), 'doc(customBlock, customBlock, paragraph(":::poll{broken}"), customBlock)')
  const saved = ':::poll{id="17"}\n\n:::poll{broken}\n\n:::poll{id="17" view="other"}'
  assert.equal(editor.getMarkdown(), ':::poll{id="17"}\n\n' + saved)
  roundTrip(editor)
  editor.view.dispatch(editor.state.tr.delete(0, 1))
  assert.equal(editor.getMarkdown(), saved)
  roundTrip(editor)
})

test('clipboard scanning reports original root line numbers including repeated IDs', t => {
  const editor = createEditor(t, 'Document')
  const text = [':::poll{#17}', '~~~', ':::poll{#17}', '~~~', '', '> :::poll{#17}', '', '\\:::poll{#17}', ':::poll{id="17" view="compact"}'].join('\r\n')
  const ref = { kind: 'poll', attributes: { id: '17' } }
  assert.deepEqual(scanCustomBlockLines(editor, text), [
    { line: 0, ref }, { line: 8, ref: { kind: 'poll', attributes: { id: '17', view: 'compact' } } },
  ])
  const duplicateDefinitions = '[link]: x\n[link]: x\n\n:::poll{#17}\nend'
  assert.deepEqual(scanCustomBlockLines(editor, duplicateDefinitions), [{ line: 3, ref }])
})

test('nonmatching paragraphs are checked once per line without scanning nested bodies', t => {
  const inputs = []
  const definition = { ...issue, parse: line => { inputs.push(line); return null }, serialize: id => 'word(' + id + ')' }
  const lines = Array.from({ length: 2000 }, (_, index) => `line ${index}`)
  createEditor(t, [...lines, '', '::: tip', 'nested', ':::', '', '~~~', 'code', '~~~', '', '`code`'].join('\n'), [definition])
  assert.deepEqual(inputs, lines)
})
