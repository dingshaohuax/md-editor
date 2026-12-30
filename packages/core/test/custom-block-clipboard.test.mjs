import assert from 'node:assert/strict'
import { test } from 'node:test'
import { history, undoDepth } from '@tiptap/pm/history'
import { Fragment, Slice } from '@tiptap/pm/model'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Callout from '../src/extensions/callout.ts'
import { cutTransaction, serializeBlockClipboard } from '../src/extensions/custom-block/clipboard.ts'
import { createCustomBlock } from '../src/extensions/custom-block/node.ts'
import { createCustomBlockRegistry } from '../src/extensions/custom-block/registry.ts'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import { Tab, Tabs } from '../src/extensions/tabs.ts'

const poll = {
  name: 'poll', label: 'Poll',
  create: () => assert.fail('clipboard operations must keep the original attributes'),
  render: () => 'VIEW_ONLY_42',
}
const memo = { name: 'memo', label: '便签', content: 'markdown' }

function setup(t, content = 'before\n\n:::poll{#17}\n\nafter', definitions = [poll]) {
  const registry = createCustomBlockRegistry(definitions)
  const editor = new Editor({
    element: null, content, contentType: 'markdown',
    extensions: [StarterKit, Tabs, Tab, Callout, createCustomBlock(registry), EditorMarkdown],
  })
  t.after(() => editor.destroy())
  // No DOM view is mounted in these tests. Install the same transaction guards.
  const plugins = editor.extensionManager.plugins
  for (const plugin of plugins) if (plugin.spec.filterTransaction) editor.registerPlugin(plugin)
  editor.registerPlugin(history())
  const clipboard = plugins.find(plugin => plugin.props.clipboardTextParser)
  editor.registerPlugin(clipboard)
  const view = editor.view
  view.root = { getSelection: () => null }
  const { props } = clipboard
  const parse = text => props.clipboardTextParser(text, editor.state.selection.$from, false, view)
  return { editor, view, props, parse, clipboard, registry }
}

function parseHTML(props, attrs, textContent, childElementCount = 0) {
  const element = {
    nodeName: 'DIV', nodeType: 1, style: { length: 0 }, textContent, childElementCount,
    getAttribute: name => attrs[name] ?? null,
    matches: selector => selector === 'div[data-md-editor-custom-block]',
  }
  return props.clipboardParser.parseSlice({ firstChild: element, childNodes: [element] }).content.firstChild
}

test('menu serialization uses the requested slice, independent of the current selection and mounted view', t => {
  const { editor, props } = setup(t)
  const { doc } = editor.state
  const selection = NodeSelection.create(doc, doc.firstChild.nodeSize)
  const node = selection.node
  assert.equal(editor.state.selection.empty, true)
  assert.equal(props.clipboardTextSerializer(selection.content()), ':::poll{id="17"}')
  assert.equal(props.clipboardTextSerializer(doc.slice(0, doc.content.size)), 'before\n\n:::poll{id="17"}\n\nafter')
  assert.equal(props.clipboardTextSerializer(doc.slice(1, 4)), '')
  assert.deepEqual(node.type.spec.toDOM(node), [
    'div', { 'data-md-editor-custom-block': 'poll', 'data-id': '17' }, ':::poll{id="17"}',
  ])
  assert.doesNotMatch(JSON.stringify(editor.getJSON()) + editor.getMarkdown(), /VIEW_ONLY_42/)
})

test('HTML validates the identifier, type and visible line against the receiving registry', t => {
  const { editor, props } = setup(t, ':::poll{#17}')
  const node = editor.state.doc.firstChild
  const [, attrs, line] = node.type.spec.toDOM(node)
  const parsed = parseHTML(props, { ...attrs, kind: 'foreign', id: '999' }, line)
  assert.ok(parsed.eq(node))
  const other = setup(t, 'doc', [{ ...poll, name: 'alias' }])
  for (const fallback of [
    parseHTML(other.props, attrs, line),
    parseHTML(props, { ...attrs, 'data-id': null }, line),
    parseHTML(props, { ...attrs, 'data-id': '19' }, line),
    parseHTML(props, { ...attrs, 'data-id': '' }, line),
    parseHTML(props, attrs, line, 1),
    parseHTML(props, attrs, ':::poll{invalid}'),
  ]) {
    assert.equal(fallback.type.name, 'paragraph')
    assert.match(fallback.textContent, /^:::poll\{(id="17"|invalid)\}$/)
  }
})

test('HTML and text distinguish missing IDs from empty strings, even for blocks with no attributes', t => {
  const divider = { name: 'divider', label: 'Divider', render: () => null }
  const markers = [':::divider', ':::poll{view="compact"}', ':::poll{id=""}']
  const { editor, props, parse } = setup(t, markers.join('\n\n'), [divider, poll])
  for (const [i, marker] of markers.entries()) {
    const block = NodeSelection.create(editor.state.doc, i)
    const [, attrs, text] = block.node.type.spec.toDOM(block.node)
    assert.equal(attrs['data-id'] ?? null, i === 2 ? '' : null)
    assert.equal(text, marker)
    assert.equal(props.clipboardTextSerializer(block.content()), marker)
    assert.ok(parse(marker).content.firstChild.eq(block.node))
    assert.ok(parseHTML(props, attrs, text).eq(block.node))
    assert.equal(parseHTML(props, { ...attrs, 'data-id': 'extra' }, text).type.name, 'paragraph')
  }
})

test('both clipboard formats preserve single-line attributes without turning them into HTML attributes', t => {
  const source = ':::poll{#0017 view="compact" title="新 \\"值\\"" onclick="ignore"}'
  const marker = source.replace('#0017', 'id="0017"')
  const { editor } = setup(t, source)
  const { node } = NodeSelection.create(editor.state.doc, 0)
  const [, attrs, text] = node.type.spec.toDOM(node)
  assert.deepEqual(attrs, { 'data-md-editor-custom-block': 'poll', 'data-id': '0017' })
  assert.equal(text, marker)
  const target = setup(t, 'target')
  for (const pasted of [
    target.parse(source).content.firstChild,
    target.parse(text).content.firstChild,
    parseHTML(target.props, attrs, text),
  ]) {
    assert.deepEqual(pasted.attrs.attributes, { id: '0017', view: 'compact', title: '新 "值"', onclick: 'ignore' })
    assert.equal(target.props.clipboardTextSerializer(new Slice(Fragment.from(pasted), 0, 0)), marker)
  }
})

test('a complete container copies as Markdown while a text selection keeps native copy', t => {
  const markdown = ':::memo\n**hello**\n:::'
  const { editor, props, view } = setup(t, markdown + '\n\n:::poll{#17}', [memo, poll])
  const { doc } = editor.state
  const { clipboardTextSerializer: serialize } = props
  assert.equal(serialize(NodeSelection.create(doc, 0).content()), markdown)
  assert.equal(serialize(doc.slice(0, doc.content.size)), markdown + '\n\n:::poll{id="17"}')
  assert.equal(serialize(doc.slice(3, doc.content.size, true)), 'ello\n\n:::poll{id="17"}')
  view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc, 2, 5)))
  assert.equal(serialize(editor.state.selection.content()), '')
  assert.equal(props.handleDOMEvents.copy(view, new Event('copy')), false)
})

test('pasting part of a container keeps the selected body without copying its ID', t => {
  const { editor, props, view } = setup(t, 'before\n\n:::memo{#17}\n**abc**\n:::\n\nafter', [
    { ...memo, onDuplicate: () => assert.fail('partial container') },
  ])
  for (const [from, to, expected] of [
    [11, 17, 'before**bc**\n\na'],
    [6, 12, 'beforee\n\n**ab**'],
    [11, 13, 'before**bc**'],
  ]) {
    const { doc } = editor.state
    const selected = TextSelection.create(doc, from, to).content()
    const pasted = props.transformPasted(selected, view, false)
    view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc, 7)))
    assert.equal(props.handlePaste(view, {}, pasted), false)
    view.dispatch(editor.state.tr.replaceSelection(pasted))
    assert.equal(editor.getMarkdown(), expected + '\n\n:::memo{id="17"}\n**abc**\n:::\n\nafter')
    assert.ok(editor.commands.undo())
  }
})

function containerHTML(attrs = { 'data-md-editor-container': 'memo' }) {
  const text = nodeValue => ({ nodeType: 3, nodeName: '#text', nodeValue })
  function element(selector, ...children) {
    const node = {
      nodeType: 1, nodeName: selector === 'p' ? 'P' : 'DIV', style: { length: 0 }, matches: name => name === selector,
      getAttribute: () => null,
      firstChild: children[0], childNodes: children,
    }
    children.forEach((child, i) => Object.assign(child, { parentNode: node, nextSibling: children[i + 1] }))
    return node
  }
  const header = element('div[data-md-editor-container] > .md-editor-custom-container-header', text('便签'))
  const body = element('div', element('p', text('hello')))
  const container = element('div[data-md-editor-container]', header, body)
  container.getAttribute = name => attrs[name] ?? null
  container.querySelector = selector => selector === ':scope > .md-editor-custom-container-body' ? body : null
  return element('div', container)
}

test('container HTML reads only the editable body and drops an unknown wrapper without its header', t => {
  const { props } = setup(t, 'doc', [memo])
  const { props: other } = setup(t)
  const dom = containerHTML()
  const known = props.clipboardParser.parseSlice(dom).content.firstChild
  assert.equal(known.attrs.kind, 'memo')
  assert.equal(known.toString(), 'customContainer(paragraph("hello"))')
  assert.equal(other.clipboardParser.parseSlice(dom).content.toString(), '<paragraph("hello")>')
})

test('Markdown and HTML clipboard formats preserve container attributes as strings', t => {
  const attributes = { id: '001233', type: 'warning', 'future-key': '新 值' }
  const metadata = 'id="001233" type="warning" future-key="新 值"'
  const markdown = `:::memo{${metadata}}\nhello\n:::`
  const source = setup(t, markdown, [memo])
  const block = NodeSelection.create(source.editor.state.doc, 0)
  const text = source.props.clipboardTextSerializer(block.content())
  const [, attrs] = block.node.type.spec.toDOM(block.node)
  assert.equal(text, markdown)
  assert.deepEqual(Object.keys(attrs).filter(key => key !== 'class').sort(), [
    'data-md-editor-container', 'data-md-editor-container-attrs',
  ])
  assert.equal(attrs['data-md-editor-container-attrs'], metadata)

  const { props, parse } = setup(t, 'target', [memo])
  const html = props.clipboardParser.parseSlice(containerHTML(attrs))
  for (const slice of [parse(text), parse(text.replace('id="001233"', '#001233')), html]) {
    const node = slice.content.firstChild
    assert.deepEqual({ ...node.attrs.attributes }, attributes)
    assert.equal(node.textContent, 'hello')
    assert.equal(props.clipboardTextSerializer(new Slice(slice.content, 0, 0)), markdown)
  }
})

test('malformed HTML metadata keeps the body as ordinary content', t => {
  const { props } = setup(t, 'target', [memo])
  for (const metadata of ['not attributes', 'id="001\n233"', 'id="1"\r\ntype="warning"']) {
    const dom = containerHTML({ 'data-md-editor-container': 'memo', 'data-md-editor-container-attrs': metadata })
    assert.equal(props.clipboardParser.parseSlice(dom).content.toString(), '<paragraph("hello")>')
  }
})

test('plain-text paste parses only complete top-level containers, alongside references and literal text', t => {
  const { editor, props, view, parse } = setup(t, 'doc', [memo, poll])
  for (const literal of [
    ':::memo\nunfinished', ':::unknown\nhello\n:::', '\\:::memo\nhello\n:::',
    '~~~\n:::memo\nhello\n:::\n~~~', '    :::memo\n    hello\n    :::', '> :::memo\n> hello\n> :::',
  ]) assert.equal(parse(literal), null, literal)
  const mixed = parse(['# literal', ':::memo', '**bold**', '', ':::poll{#17}', ':::', ':::memo', ':::', ':::poll{#17}'].join('\r\n'))
  assert.equal(mixed.content.toString(), '<paragraph("# literal"), customContainer(paragraph(bold("bold")), paragraph(":::poll{#17}")), customContainer(paragraph), customBlock>')
  const whole = parse(':::memo\n**body**\n:::')
  assert.equal(whole.openStart, 0)
  assert.equal(whole.openEnd, 0)
  assert.equal(props.handlePaste(view, {}, whole), false)
  view.dispatch(editor.state.tr.replaceSelection(whole))
  const { doc } = editor.state
  view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc, 2)))
  assert.equal(props.handlePaste(view, {}, whole), true)
  assert.equal(props.handlePaste(view, {}, parse(':::poll{#17}')), true)
})

test('plain text recognizes only top-level references and keeps unrelated lines literal', t => {
  const { editor, props, view, parse } = setup(t, 'X')
  view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 1, 2)))
  for (const literal of [
    ':::poll{17}', '@poll(17)', ':::poll{#17 id="18"}',
    ':::other{#17}', 'partial :::poll{#17}', '\\:::poll{#17}', '`:::poll{#17}`', '    :::poll{#17}',
    '~~~\n:::poll{#17}\n~~~', '::: tip\n:::poll{#17}\n:::', '::: tabs\n@tab A\n:::poll{#17}\n:::',
    '> :::poll{#17}', '- :::poll{#17}',
  ]) assert.equal(parse(literal), null, literal)
  const mixed = parse('# literal\r\n\r\n:::poll{#17 view="compact"}\r\n:::unknown{#42}\r\n:::poll{id="18"}')
  assert.equal(props.handlePaste(view, {}, mixed), false)
  view.dispatch(editor.state.tr.replaceSelection(mixed))
  assert.equal(editor.state.doc.toString(), 'doc(paragraph("# literal"), customBlock, paragraph(":::unknown{#42}"), customBlock)')
  assert.deepEqual(editor.state.doc.child(1).attrs.attributes, { id: '17', view: 'compact' })
  assert.deepEqual(editor.state.doc.child(3).attrs.attributes, { id: '18' })
  const code = setup(t, '~~~\ncode\n~~~')
  assert.equal(code.parse(':::poll{#17}'), null)
})

test('pasting repeated IDs preserves every occurrence and is undone as one edit', t => {
  const { editor, parse, view } = setup(t)
  view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 1, 7)))
  const { doc } = editor.state
  const slice = parse('first\n:::poll{#17}\n:::poll{id="17" view="full"}\nlast')
  view.dispatch(editor.state.tr.replaceSelection(slice).setMeta('uiEvent', 'paste'))
  assert.equal(editor.getMarkdown(), 'first\n\n:::poll{id="17"}\n\n:::poll{id="17" view="full"}\n\nlast\n\n:::poll{id="17"}\n\nafter')
  assert.equal(undoDepth(editor.state), 1)
  assert.ok(editor.commands.undo())
  assert.ok(editor.state.doc.eq(doc))
})

test('paste replaces attributes per occurrence in one undoable edit, preserving body and clipboard', t => {
  const calls = []
  const { editor, props, view, parse } = setup(t, 'replace me', [
    { ...memo, onDuplicate(attrs) {
      assert.ok(Object.isFrozen(attrs))
      calls.push(attrs)
      return { ...attrs, id: String(calls.length) }
    } },
    { ...poll, onDuplicate(attrs) {
      calls.push(attrs)
      return attrs.view ? { view: attrs.view } : undefined
    } },
  ])
  const { doc } = editor.state
  view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc, 1, 11)))
  const text = [
    ':::memo{id="old" color="red"}\n**body**\n:::', ':::poll{id="5" view="full"}',
    ':::memo{id="old"}\n\n:::', ':::poll{id="5"}',
  ].join('\n\n')
  const slice = parse(text)
  const original = props.clipboardTextSerializer(slice)
  assert.equal(calls.length, 0)
  assert.ok(props.handlePaste(view, {}, slice))
  assert.deepEqual(calls, [{ id: 'old', color: 'red' }, { id: '5', view: 'full' }, { id: 'old' }, { id: '5' }])
  const after = editor.state.doc
  assert.deepEqual(after.content.content.map(n => n.attrs.attributes), [
    { id: '1', color: 'red' }, { view: 'full' }, { id: '3' }, { id: '5' },
  ])
  assert.ok(after.firstChild.content.eq(slice.content.firstChild.content))
  assert.equal(after.firstChild.firstChild.firstChild.marks[0].type.name, 'bold')
  assert.equal(props.clipboardTextSerializer(slice), original)
  assert.equal(undoDepth(editor.state), 1)
  assert.ok(editor.commands.undo() && editor.state.doc.eq(doc))
  assert.ok(editor.commands.redo() && editor.state.doc.eq(after))
  assert.equal(calls.length, 4)
})

test('paste uses the latest hooks, rejects invalid output atomically and skips partial or blocked copies', t => {
  const { editor, props, view, parse, registry } = setup(t, 'doc', [memo, poll])
  const { doc } = editor.state
  let calls = 0
  const copy = { ...memo, onDuplicate: () => ({ id: String(++calls) }) }
  registry.updateCallbacks([copy, { ...poll, onDuplicate: () => ({ bad: 1 }) }])
  const slice = parse(':::memo\nBody\n:::\n:::poll')
  view.editable = false
  assert.ok(props.handlePaste(view, {}, slice))
  view.editable = true
  const partial = new Slice(Fragment.from(slice.content.firstChild), 2, 2)
  assert.equal(props.handlePaste(view, {}, partial), false)
  assert.equal(calls, 0)
  assert.ok(props.handlePaste(view, {}, slice))
  assert.equal(editor.state.doc, doc)
  assert.equal(calls, 1)
  registry.updateCallbacks([memo, { ...poll, onDuplicate: async () => ({ id: 'new' }) }])
  assert.ok(props.handlePaste(view, {}, slice))
  assert.equal(editor.state.doc, doc)
  registry.updateCallbacks([memo, poll])
  assert.equal(props.handlePaste(view, {}, slice), false)
  const target = setup(t, 'doc', [{
    ...poll, parse: line => /^@(\d+)$/.exec(line)?.[1] ?? null, serialize: id => '@' + id,
    onDuplicate: () => ({ id: '17', extra: 'cannot round-trip' }),
  }])
  assert.ok(target.props.handlePaste(target.view, {}, target.parse('@17')))
  assert.equal(target.editor.getMarkdown(), 'doc')
})

test('drag moves bypass hooks, drag copies insert at the drop target and select the copy', t => {
  let calls = 0
  const { props, view, editor } = setup(t, ':::memo{#old}\nBody\n:::\n\nEnd', [
    { ...memo, onDuplicate: () => ({ id: String(++calls) }) },
  ])
  const { doc } = editor.state
  const slice = NodeSelection.create(doc, 0).content()
  view.posAtCoords = () => ({ pos: 2 })
  assert.ok(props.handleDrop(view, {}, slice, false))
  view.posAtCoords = () => ({ pos: doc.content.size })
  assert.equal(props.handleDrop(view, {}, slice, true), false)
  assert.equal(calls, 0)
  view.focus = () => {}
  assert.ok(props.handleDrop(view, {}, slice, false))
  assert.equal(calls, 1)
  assert.equal(editor.state.doc.firstChild.attrs.attributes.id, 'old')
  assert.equal(editor.state.doc.lastChild.attrs.attributes.id, '1')
  assert.equal(editor.state.selection.node, editor.state.doc.lastChild)
  assert.ok(editor.commands.undo() && editor.state.doc.eq(doc))
})

test('nested paste and drop are rejected before ProseMirror can lift or remove the source', t => {
  const { editor, view, props, parse } = setup(t, '> target\n\n:::poll{#17}')
  const { doc } = editor.state
  const slice = parse(':::poll{#18}')
  assert.equal(props.handlePaste(view, {}, slice), true)
  view.posAtCoords = () => ({ pos: 2 })
  assert.equal(props.handleDrop(view, {}, slice, true), true)
  view.posAtCoords = () => ({ pos: doc.content.size })
  assert.equal(props.handleDrop(view, {}, slice, true), false)
  view.dispatch(editor.state.tr.setSelection(NodeSelection.create(doc, doc.firstChild.nodeSize)))
  const nested = editor.schema.nodes.blockquote.create(null, slice.content)
  assert.equal(props.handlePaste(view, {}, Slice.maxOpen(Fragment.from(nested))), true)
  assert.equal(editor.state.doc, doc)
})

function transfer() {
  const values = new Map()
  return {
    get types() { return [...values.keys()] },
    clearData: () => values.clear(),
    setData: (type, value) => values.set(type, value),
    getData: type => values.get(type),
  }
}

function clipboardDOM(text) {
  const dom = { innerHTML: '<div>ref</div>' }
  dom.firstElementChild = { setAttribute: (key, value) => { dom.innerHTML = `<div ${key}="${value}">ref</div>` } }
  return { dom, text }
}

test('native cut is a move only in the source editor and only for the first successful paste', t => {
  let calls = 0
  const types = [{ ...poll, onDuplicate: () => ({ id: 'copy-' + ++calls }) }]
  const { editor, view, props, parse } = setup(t, ':::poll{#17}', types)
  const clipboardData = transfer()
  view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
  view.serializeForClipboard = slice => clipboardDOM(props.clipboardTextSerializer(slice))
  function run(type) {
    const event = Object.assign(new Event(type, { cancelable: true }), { clipboardData })
    assert.ok(props.handleDOMEvents[type](view, event))
  }
  run('copy')
  assert.equal(clipboardData.getData('text/html'), '<div>ref</div>')
  run('cut')
  assert.match(clipboardData.getData('text/html'), /data-md-editor-cut=/)
  const text = clipboardData.getData('text/plain')
  assert.equal(text, ':::poll{id="17"}')
  assert.equal(calls, 0)
  const other = setup(t, 'other', types)
  assert.ok(other.props.handlePaste(other.view, { clipboardData }, other.parse(text)))
  assert.equal(other.editor.state.doc.firstChild.attrs.attributes.id, 'copy-1')
  const cutDoc = editor.state.doc
  const paste = () => props.handlePaste(view, { clipboardData }, parse(text))
  view.editable = false
  assert.ok(paste())
  view.editable = true
  assert.ok(paste())
  assert.equal(editor.state.doc.firstChild.attrs.attributes.id, '17')
  assert.ok(paste())
  assert.equal(editor.state.doc.lastChild.attrs.attributes.id, 'copy-2')
  assert.ok(editor.commands.undo() && editor.getMarkdown() === text)
  assert.ok(editor.commands.undo() && editor.state.doc.eq(cutDoc))
  assert.equal(calls, 2)
})

test('menu cut tokens are inactive before deletion and expire on undo', t => {
  let calls = 0
  const { editor, view, props, parse, registry } = setup(t, ':::memo\nBody\n:::\n\nEnd', [
    { ...memo, onDuplicate: () => ({ id: String(++calls) }) },
  ])
  const selection = NodeSelection.create(editor.state.doc, 0)
  view.serializeForClipboard = slice => clipboardDOM(props.clipboardTextSerializer(slice))
  const { html, token, text } = serializeBlockClipboard(view, selection.content(), registry)
  const clipboardData = transfer()
  clipboardData.setData('text/html', html)
  const pasteAtEnd = () => {
    view.dispatch(editor.state.tr.setSelection(TextSelection.atEnd(editor.state.doc)))
    assert.ok(props.handlePaste(view, { clipboardData }, parse(text)))
  }
  pasteAtEnd()
  assert.equal(calls, 1)
  assert.ok(editor.commands.undo())
  const cut = () => view.dispatch(cutTransaction(editor.state.tr.delete(0, selection.to), token))
  cut()
  assert.ok(editor.commands.undo())
  pasteAtEnd()
  assert.equal(calls, 2)
  assert.ok(editor.commands.undo())
  cut()
  pasteAtEnd()
  assert.equal(calls, 2)
  assert.equal(editor.getMarkdown(), 'End\n\n' + text)
  // Matching content alone cannot distinguish a move from an external copy.
  assert.ok(editor.commands.undo() && editor.commands.undo())
  cut()
  clipboardData.clearData()
  clipboardData.setData('text/plain', text)
  pasteAtEnd()
  assert.equal(calls, 3)
  assert.equal(editor.state.doc.lastChild.attrs.attributes.id, '3')
})

test('ordinary edits keep a cut token but replacing the document expires it', t => {
  const source = ':::memo{#17}\nBody\n:::\n\nEnd'
  const clipboardData = transfer()
  clipboardData.setData('text/html', '<div data-md-editor-cut="token"></div>')
  for (const reload of [false, true]) {
    const { editor, view, props } = setup(t, source, [
      { ...memo, onDuplicate: () => ({ id: 'copy' }) },
    ])
    const selection = NodeSelection.create(editor.state.doc, 0)
    view.dispatch(cutTransaction(editor.state.tr.delete(0, selection.to), 'token'))
    if (reload) editor.commands.setContent(source, { contentType: 'markdown' })
    else view.dispatch(editor.state.tr.insertText('!', 4))
    view.dispatch(editor.state.tr.setSelection(TextSelection.atEnd(editor.state.doc)))
    assert.ok(props.handlePaste(view, { clipboardData }, selection.content()))
    assert.equal(editor.state.doc.lastChild.attrs.attributes.id, reload ? 'copy' : '17')
  }
})

test('native copy and cut write both formats, failed or read-only cuts keep the original block', t => {
  const { editor, view, props } = setup(t, ':::poll{#17}')
  const { doc } = editor.state
  view.dispatch(editor.state.tr.setSelection(NodeSelection.create(doc, 0)))
  view.serializeForClipboard = slice => ({ text: props.clipboardTextSerializer(slice), dom: { innerHTML: '<div>ref</div>' } })
  function run(type, clipboardData) {
    const event = Object.assign(new Event(type, { cancelable: true }), { clipboardData })
    assert.equal(props.handleDOMEvents[type](view, event), true)
    assert.equal(event.defaultPrevented, true)
  }
  const data = transfer()
  run('copy', data)
  assert.equal(data.getData('text/plain'), ':::poll{id="17"}')
  assert.equal(data.getData('text/html'), '<div>ref</div>')
  run('cut', null)
  run('cut', { ...transfer(), setData() {} })
  run('cut', { ...transfer(), setData() { throw new Error('denied') } })
  view.editable = false
  run('cut', data)
  assert.equal(editor.state.doc, doc)
  assert.equal(undoDepth(editor.state), 0)
  view.editable = true
  run('cut', data)
  assert.equal(editor.state.doc.firstChild.type.name, 'paragraph')
  assert.equal(undoDepth(editor.state), 1)
  assert.ok(editor.commands.undo())
  assert.ok(editor.state.doc.eq(doc))
})

test('only the outer drag handle publishes the reference and unregisters its handlers', t => {
  const { editor, view, props, clipboard } = setup(t, ':::poll{#17}')
  const parent = new EventTarget()
  parent.closest = () => parent
  let inner = true
  view.dom = { parentElement: parent, contains: () => inner }
  view.serializeForClipboard = slice => ({ text: props.clipboardTextSerializer(slice), dom: { innerHTML: '<div>ref</div>' } })
  view.dragging = { slice: NodeSelection.create(editor.state.doc, 0).content(), move: true }
  const observer = clipboard.spec.view(view)
  const dataTransfer = transfer()
  const drag = () => parent.dispatchEvent(Object.assign(new Event('dragstart'), { dataTransfer }))
  drag()
  assert.equal(dataTransfer.types.length, 0)
  inner = false
  drag()
  assert.equal(dataTransfer.getData('text/plain'), ':::poll{id="17"}')
  assert.equal(dataTransfer.getData('text/html'), '<div>ref</div>')
  observer.destroy()
  dataTransfer.clearData()
  drag()
  assert.equal(dataTransfer.types.length, 0)
})

test('a native text selection inside one view keeps its own copy behavior', t => {
  const { editor, view, props } = setup(t, ':::poll{#17}')
  view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
  const text = { nodeType: 3, parentElement: { closest: () => card } }
  const card = { contains: node => node === text }
  view.root.getSelection = () => ({ anchorNode: text, focusNode: text, isCollapsed: false })
  view.dom = { contains: node => node === card }
  const copy = Object.assign(new Event('copy', { cancelable: true }), { clipboardData: transfer() })
  assert.equal(props.handleDOMEvents.copy(view, copy), true)
  assert.equal(copy.defaultPrevented, false)
  assert.equal(copy.clipboardData.types.length, 0)
})
