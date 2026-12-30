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

const issue = {
  name: 'issue', label: '工单',
  parse: line => /^:::issue\{([A-Z]+-\d+)\}$/.exec(line.trim())?.[1] ?? null,
  serialize: id => `:::issue{${id}}`,
  create: () => assert.fail('loading must not create a new ID'),
  render: () => null,
}
const poll = {
  ...issue, name: 'poll', label: '投票', unique: true,
  parse: line => /^:::poll\{(\d+)\}$/.exec(line)?.[1] ?? /^@poll\((\d+)\)$/.exec(line)?.[1] ?? null,
  serialize: id => `:::poll{${id}}`,
}

function createEditor(t, content, definitions = [issue, poll]) {
  const extensions = [
    StarterKit.configure({ codeBlock: false, paragraph: false }),
    MarkdownParagraph, MarkdownCodeBlock, Tabs, Tab, Callout, EditorMarkdown,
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

test('editable containers keep their Markdown body alongside built-in notes, tabs and references', t => {
  const body = ':::memo\n周五前确认 **发布计划**。\n\n- 更新文档\n- 检查示例\n:::'
  const source = [':::note\n内置备注\n:::', body, '::: tabs\n@tab A\n正文\n:::', '@poll(17)'].join('\n')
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
  }
  assert.throws(() => createCustomBlockRegistry([issue, { ...memo, name: 'issue' }]), /duplicate/)
  const other = createEditor(t, body, [poll])
  assert.equal(other.schema.nodes.customContainer, undefined)
  assert.ok(other.state.doc.textContent.includes(':::memo'))
})

test('containers preserve empty paragraphs, wider fences, code examples and literal references', t => {
  for (const source of [
    ':::memo\n:::',
    ':::memo{#1233}\n:::',
    ':::memo\n\n\n正文\n\n\n\n下一段\n\n\n:::',
    ':::memo\n```md\n:::\n```\n:::',
    '::::memo\n:::note\n第一段\n:::\n\n另一段\n::::',
    ':::memo\n@poll(17)\n:::',
  ]) {
    const editor = createEditor(t, source, [memo, poll])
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

test('root references interrupt paragraphs, keep neighboring marks and canonicalize old syntax', t => {
  const lines = ['@poll(17)', '**前文**', ':::issue{BUG-42}', ':::issue{BUG-42}', '后文', '@poll(18)']
  for (const newline of ['\n', '\r\n']) {
    const editor = createEditor(t, lines.join(newline))
    const children = editor.getJSON().content
    assert.deepEqual(children.map(node => node.type), [
      'customBlock', 'paragraph', 'customBlock', 'customBlock', 'paragraph', 'customBlock',
    ])
    assert.deepEqual({ ...children[0].attrs }, { kind: 'poll', id: '17' })
    assert.deepEqual({ ...children[2].attrs }, { kind: 'issue', id: 'BUG-42' })
    assert.equal(editor.getMarkdown(), [':::poll{17}', ...lines.slice(1, -1), ':::poll{18}'].join('\n\n'))
    roundTrip(editor)
  }
})

test('explicit blank paragraphs around references survive reload', t => {
  const editor = createEditor(t, '\n\n@poll(17)\n\n\n\n:::issue{BUG-42}\n\n')
  assert.equal(editor.state.doc.toString(), 'doc(paragraph, customBlock, paragraph, customBlock, paragraph)')
  roundTrip(editor)
})

test('registration and first match are local to each editor', t => {
  const other = { ...poll, name: 'other', serialize: id => `@poll(${id})` }
  const a = createEditor(t, '@poll(17)', [poll, other])
  const b = createEditor(t, '@poll(17)', [])
  const c = createEditor(t, '@poll(17)', [other, poll])
  assert.equal(a.state.doc.firstChild.attrs.kind, 'poll')
  assert.equal(b.schema.nodes.customBlock, undefined)
  assert.equal(b.state.doc.firstChild.textContent, '@poll(17)')
  assert.equal(c.state.doc.firstChild.attrs.kind, 'other')
  for (const editor of [a, b, c]) roundTrip(editor)
})

test('code, partial lines and nested examples keep their normal Markdown meaning', t => {
  const marker = ':::issue{BUG-42}'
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
  const input = 'start\n\\:::issue{BUG-42}\n\\@poll(17)\nend'
  const editor = createEditor(t, input, [issue, poll, word])
  assert.equal(editor.state.doc.textContent, input.replaceAll('\\', ''))
  assert.equal(editor.getMarkdown(), input)
  roundTrip(editor)
  editor.view.dispatch(editor.state.tr.insertText('word(7)', 1, editor.state.doc.content.size - 1))
  roundTrip(editor)
  assert.equal(editor.state.doc.firstChild.textContent, 'word(7)')
})

test('broken or repeated unique references remain repairable, including after deleting the original', t => {
  const editor = createEditor(t, '@poll(17)\n@poll(17)\n:::poll{broken}\n:::issue{}\n@poll(18)')
  assert.equal(editor.state.doc.childCount, 3)
  assert.equal(editor.state.doc.child(1).textContent, '@poll(17)\n:::poll{broken}\n:::issue{}')
  roundTrip(editor)
  editor.view.dispatch(editor.state.tr.delete(0, 1))
  roundTrip(editor)
  editor.view.dispatch(editor.state.tr.insertText('fix ', 1))
  assert.equal(editor.getMarkdown(), 'fix @poll(17)\n:::poll{broken}\n:::issue{}\n\n:::poll{18}')
  roundTrip(editor)
})

test('clipboard scanning reports original root line numbers and all conflicts before import recovery', t => {
  const editor = createEditor(t, 'Document')
  const text = ['@poll(17)', '~~~', '@poll(17)', '~~~', '', '> @poll(17)', '', '\\@poll(17)', ':::poll{17}'].join('\r\n')
  const ref = { kind: 'poll', id: '17' }
  assert.deepEqual(scanCustomBlockLines(editor, text), [{ line: 0, ref }, { line: 8, ref }])
  const duplicateDefinitions = '[link]: x\n[link]: x\n\n@poll(17)\nend'
  assert.deepEqual(scanCustomBlockLines(editor, duplicateDefinitions), [{ line: 3, ref }])
})

test('nonmatching paragraphs are checked once per line without scanning nested bodies', t => {
  const inputs = []
  const definition = { ...issue, parse: line => { inputs.push(line); return null } }
  const lines = Array.from({ length: 2000 }, (_, index) => `line ${index}`)
  createEditor(t, [...lines, '', '::: tip', 'nested', ':::', '', '~~~', 'code', '~~~', '', '`code`'].join('\n'), [definition])
  assert.deepEqual(inputs, lines)
})
