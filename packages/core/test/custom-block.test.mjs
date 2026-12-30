import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GapCursor } from '@tiptap/pm/gapcursor'
import { redoDepth, undoDepth } from '@tiptap/pm/history'
import { NodeSelection } from '@tiptap/pm/state'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { createVizelTableExtensions } from '@vizel/core'
import Callout from '../src/extensions/callout.ts'
import { insertCustomBlock, insertCustomBlockAt, removeCustomBlock, updateCustomBlockAttributes } from '../src/extensions/custom-block/commands.ts'
import { createCustomBlock } from '../src/extensions/custom-block/node.ts'
import { createCustomBlockRegistry } from '../src/extensions/custom-block/registry.ts'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import { Tab, Tabs } from '../src/extensions/tabs.ts'

function definition(name) {
    const pattern = new RegExp('^@' + name + '[(]([0-9]+)[)]$')
    return {
        name, label: name, render: () => null,
        parse: line => pattern.exec(line)?.[1] ?? null,
        serialize: id => `@${name}(${id})`,
        create: () => '17',
    }
}

const poll = definition('poll')
const issue = definition('issue')

function setup(t, content, definitions = [issue, poll]) {
    const registry = createCustomBlockRegistry(definitions)
    const onUpdate = t.mock.fn()
    const editor = new Editor({
        element: null, content, contentType: 'markdown', onUpdate,
        extensions: [StarterKit, Callout, Tabs, Tab, ...createVizelTableExtensions(), createCustomBlock(registry), EditorMarkdown],
    })
    editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
    // An unmounted Tiptap editor can dispatch but reports itself as destroyed.
    t.mock.getter(editor, 'isDestroyed', () => false)
    t.after(() => editor.destroy())
    return { editor, registry, onUpdate }
}

test('inserting a Markdown container puts the caret inside and keeps undo and read-only behavior', t => {
    const memo = { name: 'memo', label: '便签', content: 'markdown' }
    const { editor } = setup(t, '\n\n尾段', [memo, issue])
    assert.ok(insertCustomBlock(editor, 'memo'))
    assert.equal(editor.state.doc.toString(), 'doc(customContainer(paragraph), paragraph("尾段"))')
    assert.equal(editor.state.selection.from, 2)
    assert.equal(editor.getMarkdown(), ':::memo\n\n:::\n\n尾段')
    editor.view.dispatch(editor.state.tr.insertText('正文'))
    assert.equal(editor.getMarkdown(), ':::memo\n正文\n:::\n\n尾段')
    assert.ok(insertCustomBlock(editor, 'issue'))
    assert.equal(editor.getMarkdown(), ':::memo\n正文\n:::\n\n@issue(17)\n\n尾段')
    assert.ok(editor.commands.undo())
    assert.equal(editor.getMarkdown(), ':::memo\n正文\n:::\n\n尾段')
    editor.setEditable(false, false)
    assert.equal(insertCustomBlock(editor, 'memo'), false)
})

test('container factories run once for menu and API creation, never on load, explicit attributes or history', t => {
    const initial = { id: 'from-menu', color: 'blue' }
    const create = t.mock.fn(() => initial)
    const memo = { name: 'memo', label: '便签', content: 'markdown', create }
    const { editor, registry } = setup(t, ':::memo{#old}\n正文\n:::\n\n尾段', [memo])
    const { doc } = editor.state
    assert.equal(create.mock.callCount(), 0)
    assert.ok(insertCustomBlockAt(editor, 'memo', { editor, pos: 0, node: doc.firstChild }))
    initial.color = 'red'
    const saved = editor.getMarkdown()
    assert.equal(saved, ':::memo{id="old"}\n正文\n:::\n\n:::memo{id="from-menu" color="blue"}\n\n:::\n\n尾段')
    assert.ok(editor.commands.undo())
    assert.ok(editor.state.doc.eq(doc))
    assert.ok(editor.commands.redo())
    assert.equal(editor.getMarkdown(), saved)
    assert.ok(insertCustomBlock(editor, 'memo', {}))
    assert.deepEqual(editor.state.selection.$from.node(1).attrs.attributes, {})
    assert.ok(insertCustomBlock(editor, 'memo', { title: '指定' }))
    assert.deepEqual(editor.state.selection.$from.node(1).attrs.attributes, { title: '指定' })
    assert.equal(create.mock.callCount(), 1)

    const latest = t.mock.fn(() => 'from-api')
    registry.updateCallbacks([{ ...memo, create: latest }])
    assert.ok(insertCustomBlock(editor, 'memo'))
    assert.deepEqual(editor.state.selection.$from.node(1).attrs.attributes, { id: 'from-api' })
    assert.equal(latest.mock.callCount(), 1)
})

test('container creation can cancel or become invalid without inserting a stale block', t => {
    const memo = { name: 'memo', label: '便签', content: 'markdown' }
    const { editor, registry, onUpdate } = setup(t, 'text', [memo])
    const { doc } = editor.state
    for (const value of [null, { id: 1 }, { 'bad key': 'x' }, { title: 'a\nb' }, new Date(), new Map(), Promise.resolve({})]) {
        registry.updateCallbacks([{ ...memo, create: () => value }])
        assert.equal(insertCustomBlock(editor, 'memo'), false)
    }
    assert.equal(editor.state.doc, doc)
    assert.equal(undoDepth(editor.state), 0)
    assert.equal(onUpdate.mock.callCount(), 0)
    registry.updateCallbacks([{ ...memo, create: () => {
        editor.view.dispatch(editor.state.tr.insertText('new '))
        return { id: 'stale' }
    } }])
    assert.equal(insertCustomBlock(editor, 'memo'), false)
    assert.equal(editor.getMarkdown(), 'new text')
})

test('programmatic container insertion copies string attributes and rejects invalid metadata before editing', t => {
    const { editor } = setup(t, '前文\n\n后文', [{ name: 'memo', label: '便签', content: 'markdown' }, issue])
    const { doc } = editor.state
    for (const bad of [null, ['bad'], { id: 12 }, { title: 'bad\nline' }, { 'not valid': 'a' }]) {
        assert.equal(insertCustomBlock(editor, 'memo', bad), false)
    }
    assert.equal(insertCustomBlock(editor, 'issue', { id: '123', view: 'lost' }), false)
    assert.equal(editor.state.doc, doc)
    assert.equal(undoDepth(editor.state), 0)
    const attrs = { id: '00123', title: '标题 "A"' }
    assert.ok(insertCustomBlock(editor, 'memo', attrs))
    attrs.id = 'changed'
    const saved = '前文\n\n:::memo{id="00123" title="标题 \\"A\\""}\n\n:::\n\n后文'
    assert.equal(editor.getMarkdown(), saved)
    assert.ok(editor.commands.undo())
    assert.ok(editor.state.doc.eq(doc))
    assert.ok(editor.commands.redo())
    assert.equal(editor.getMarkdown(), saved)
})

test('single-line blocks need no factory or ID and identical siblings can be edited independently', t => {
    const divider = { name: 'divider', label: '分隔线', render: () => null }
    const { editor } = setup(t, 'first\n\nlast', [divider])
    assert.ok(insertCustomBlock(editor, 'divider'))
    assert.ok(insertCustomBlock(editor, 'divider'))
    const saved = 'first\n\n:::divider\n\n:::divider\n\nlast'
    assert.equal(editor.getMarkdown(), saved)
    const { doc, selection } = editor.state
    assert.ok(selection instanceof NodeSelection)
    assert.equal(selection.node, doc.child(2))
    assert.deepEqual(selection.node.attrs.attributes, {})
    assert.ok(updateCustomBlockAttributes(editor, selection.node, () => selection.from, { color: 'red' }))
    assert.equal(editor.getMarkdown(), 'first\n\n:::divider\n\n:::divider{color="red"}\n\nlast')
    assert.ok(editor.commands.undo())
    assert.equal(editor.getMarkdown(), saved)
    assert.ok(editor.commands.undo())
    assert.equal(editor.getMarkdown(), 'first\n\n:::divider\n\nlast')
    assert.ok(editor.commands.redo())
    assert.equal(editor.getMarkdown(), saved)
})

test('explicit attributes skip the optional factory, including when no ID is supplied', t => {
    const create = t.mock.fn(() => ({ view: 'full', title: '标题' }))
    const card = { name: 'card', label: '卡片', create, render: () => null }
    const { editor } = setup(t, 'first\n\nlast', [card])
    const { doc } = editor.state
    for (const bad of [null, { id: 17 }, { view: 'bad\nline' }]) {
        assert.equal(insertCustomBlock(editor, 'card', bad), false)
    }
    assert.equal(editor.state.doc, doc)
    const attrs = { view: 'compact' }
    assert.ok(insertCustomBlock(editor, 'card', attrs))
    attrs.view = 'changed'
    assert.ok(insertCustomBlock(editor, 'card', { id: '' }))
    assert.ok(insertCustomBlock(editor, 'card', {}))
    assert.equal(create.mock.callCount(), 0)
    const saved = 'first\n\n:::card{view="compact"}\n\n:::card{id=""}\n\n:::card'
    assert.equal(editor.getMarkdown(), saved + '\n\nlast')
    assert.ok(insertCustomBlock(editor, 'card'))
    assert.equal(editor.getMarkdown(), saved + '\n\n:::card{view="full" title="标题"}\n\nlast')
    assert.ok(editor.commands.undo())
    assert.equal(editor.getMarkdown(), saved + '\n\nlast')
    assert.ok(editor.commands.redo())
    assert.equal(create.mock.callCount(), 1)
})

test('single-line edits permit repeated or empty IDs and still reject stale callbacks', t => {
    const definition = { name: 'card', label: '卡片', render: () => null }
    const { editor, onUpdate } = setup(t, ':::card{#1 view="full" extra="保留"}\n\n:::card{#2}\n\nlast', [definition])
    const { doc } = editor.state
    const patch = attrs => updateCustomBlockAttributes(editor, doc.firstChild, () => 0, attrs)
    for (const attrs of [{ id: 'bad\nline' }, { view: 'full' }, { view: 2 }]) {
        assert.equal(patch(attrs), false)
    }
    assert.equal(undoDepth(editor.state), 0)
    assert.equal(onUpdate.mock.callCount(), 0)
    assert.ok(patch({ id: '2', view: 'compact' }))
    assert.equal(editor.getMarkdown(), ':::card{id="2" view="compact" extra="保留"}\n\n:::card{id="2"}\n\nlast')
    assert.equal(patch({ id: '3' }), false)
    assert.ok(editor.commands.undo())
    assert.ok(editor.state.doc.eq(doc))
    assert.ok(editor.commands.redo())
    assert.equal(editor.state.doc.firstChild.attrs.attributes.view, 'compact')
    const edited = editor.state.doc.firstChild
    assert.ok(updateCustomBlockAttributes(editor, edited, () => 0, { id: '' }))
    assert.equal(editor.state.doc.firstChild.attrs.attributes.id, '')
    editor.setEditable(false, false)
    assert.equal(updateCustomBlockAttributes(editor, editor.state.doc.firstChild, () => 0, { id: '4' }), false)
})

test('container actions patch one occurrence without replacing its body, selection or unrelated attributes', t => {
    const memo = { name: 'memo', label: '便签', content: 'markdown', render: () => assert.fail('headless render') }
    const text = ':::memo{id="001" color="red" future-key="保留"}\n**内容**\n:::'
    const { editor, onUpdate } = setup(t, [text, text, '尾段'].join('\n\n'), [memo])
    const { doc } = editor.state
    const pos = doc.firstChild.nodeSize
    editor.commands.setTextSelection(pos + 3)
    const target = doc.child(1)
    const patch = attrs => updateCustomBlockAttributes(editor, target, () => pos, attrs)
    for (const attrs of [{}, { color: 'red' }, { id: 1 }, { 'bad key': 'x' }, { title: 'two\nlines' }, null]) {
        assert.equal(patch(attrs), false)
    }
    assert.equal(undoDepth(editor.state), 0)
    assert.equal(onUpdate.mock.callCount(), 0)
    assert.ok(patch({ color: 'blue', title: '新标题' }))
    const changed = ':::memo{id="001" color="blue" future-key="保留" title="新标题"}\n**内容**\n:::'
    assert.equal(editor.getMarkdown(), [text, changed, '尾段'].join('\n\n'))
    assert.equal(editor.state.doc.child(1).firstChild, target.firstChild)
    assert.equal(editor.state.selection.from, pos + 3)
    assert.equal(onUpdate.mock.callCount(), 1)
    assert.equal(patch({ color: 'green' }), false)
    assert.equal(removeCustomBlock(editor, target, () => pos), false)
    assert.ok(editor.commands.undo())
    assert.ok(editor.state.doc.eq(doc))
    assert.ok(editor.commands.redo())
    const updated = editor.state.doc.child(1)
    assert.equal(updateCustomBlockAttributes(editor, updated, () => 0, { id: 'wrong' }), false)
    editor.setEditable(false, false)
    assert.equal(updateCustomBlockAttributes(editor, updated, () => pos, { id: 'wrong' }), false)
    assert.equal(removeCustomBlock(editor, updated, () => pos), false)
})

test('reject invalid names, ambiguous output and attributes a custom format cannot round-trip', () => {
    assert.throws(() => createCustomBlockRegistry([issue, issue]), /issue/)
    assert.throws(() => createCustomBlockRegistry([{ ...issue, name: '  ' }]), /name/)
    assert.throws(() => createCustomBlockRegistry([{ ...issue, serialize: undefined }]), /parse and serialize/)
    assert.throws(() => createCustomBlockRegistry([{ ...issue, parse: undefined }]), /parse and serialize/)
    for (const serialize of [() => '', () => 'bad', () => '@issue(17)', () => '@poll(18)', () => '@poll(17)\n']) {
        const registry = createCustomBlockRegistry([issue, { ...poll, serialize }])
        assert.equal(registry.serialize({ kind: 'poll', attributes: { id: '17' } }), null)
        assert.equal(registry.parse('@poll(17)'), null)
    }
    const registry = createCustomBlockRegistry([issue])
    for (const id of ['', ' ', 0, null, '1\n2']) assert.equal(registry.serialize({ kind: 'issue', attributes: { id } }), null)
})

test('toolbar never replaces selected text and keeps ID, selection and history across repeated references', t => {
    const create = t.mock.fn(issue.create)
    const { editor, onUpdate } = setup(t, 'first\n\nlast', [{ ...issue, create }, poll])
    editor.commands.setTextSelection({ from: 2, to: 4 })
    assert.equal(insertCustomBlock(editor, 'issue'), true)
    assert.ok(editor.state.selection instanceof NodeSelection)
    assert.equal(editor.getMarkdown(), 'first\n\n@issue(17)\n\nlast')
    assert.equal(insertCustomBlock(editor, 'issue'), true)
    assert.equal(insertCustomBlock(editor, 'poll'), true)
    assert.equal(undoDepth(editor.state), 3)
    assert.ok(insertCustomBlock(editor, 'poll'))
    const { doc } = editor.state
    assert.equal(onUpdate.mock.callCount(), 4)
    assert.equal(undoDepth(editor.state), 4)
    assert.equal(editor.getMarkdown(), 'first\n\n@issue(17)\n\n@issue(17)\n\n@poll(17)\n\n@poll(17)\n\nlast')
    assert.ok(editor.commands.undo())
    assert.equal(editor.getMarkdown(), 'first\n\n@issue(17)\n\n@issue(17)\n\n@poll(17)\n\nlast')
    assert.ok(editor.commands.redo())
    assert.ok(editor.state.doc.eq(doc))
    assert.equal(create.mock.callCount(), 2)
})

test('inserting at a gap between references keeps the exact cursor boundary', t => {
    const { editor } = setup(t, '@issue(1)\n\n@issue(2)\n\nlast')
    editor.view.dispatch(editor.state.tr.setSelection(new GapCursor(editor.state.doc.resolve(1))))
    assert.equal(insertCustomBlock(editor, 'poll'), true)
    assert.equal(editor.getMarkdown(), '@issue(1)\n\n@poll(17)\n\n@issue(2)\n\nlast')
})

test('empty paragraph is replaced and nested selections insert after the top-level container', t => {
    const { editor } = setup(t, { type: 'doc', content: [{ type: 'paragraph' }, { type: 'paragraph' }] })
    assert.ok(insertCustomBlock(editor, 'issue'))
    assert.equal(editor.state.doc.toString(), 'doc(customBlock, paragraph)')
    for (const md of ['> quoted', '- item', '::: tip\ninside\n:::', '::: tabs\n@tab first\ninside\n:::', '| a |\n| --- |\n| b |']) {
        const { editor } = setup(t, md + '\n\nafter')
        const original = editor.state.doc.firstChild
        assert.ok(editor.state.selection.$from.depth > 1)
        assert.ok(insertCustomBlock(editor, 'issue'))
        assert.equal(editor.state.doc.firstChild, original)
        assert.equal(editor.state.doc.child(1).type.name, 'customBlock')
        assert.equal(editor.state.doc.child(2).textContent, 'after')
    }
})

test('invalid, cancelled, composing and stale attempts have no effect and use the latest factory', t => {
    const create = t.mock.fn(() => null)
    const { editor, registry, onUpdate } = setup(t, 'text', [{ ...issue, create }])
    const { doc } = editor.state
    const target = { editor, pos: 0, node: doc.firstChild }
    assert.equal(insertCustomBlockAt(editor, 'issue', { ...target, node: doc.firstChild.copy() }), false)
    assert.equal(insertCustomBlockAt(editor, 'issue', { editor, pos: 1, node: doc.nodeAt(1) }), false)
    assert.equal(insertCustomBlock(editor, 'other'), false)
    editor.setEditable(false, false)
    assert.equal(insertCustomBlock(editor, 'issue'), false)
    editor.setEditable(true, false)
    const originalView = editor.view
    const mock = t.mock.getter(editor, 'view', () => ({ ...originalView, composing: true }))
    assert.equal(insertCustomBlock(editor, 'issue'), false)
    mock.mock.restore()
    assert.equal(create.mock.callCount(), 0)
    assert.equal(insertCustomBlock(editor, 'issue'), false)
    assert.equal(create.mock.callCount(), 1)
    registry.updateCallbacks([{ ...issue, create: () => 'abc' }])
    assert.equal(insertCustomBlock(editor, 'issue'), false)
    assert.equal(editor.state.doc, doc)
    assert.equal(undoDepth(editor.state), 0)
    assert.equal(onUpdate.mock.callCount(), 0)
    registry.updateCallbacks([{ ...issue, create: () => '25' }])
    assert.equal(insertCustomBlockAt(editor, 'issue', target), true)
    assert.equal(editor.state.selection.node.attrs.attributes.id, '25')
    t.mock.getter(editor, 'isDestroyed', () => true)
    assert.equal(insertCustomBlock(editor, 'issue'), false)
})

test('reject a whole invalid transaction, allow moves, preserve undo and redo', t => {
    const { editor, onUpdate } = setup(t, '@poll(17)\n\n> quoted\n\nlast')
    const { doc, schema } = editor.state
    const node = doc.firstChild
    for (const tr of [
        editor.state.tr.insert(0, schema.nodes.customBlock.create({ kind: 'unknown', attributes: {} })),
        editor.state.tr.insert(1, schema.nodes.customBlock.create({ kind: 'poll', attributes: { id: 17 } })),
        editor.state.tr.delete(0, 1).insert(1, node),
        editor.state.tr.setNodeAttribute(0, 'attributes', { id: 'not-a-number' }),
        editor.state.tr.replaceWith(0, 1, schema.nodes.blockquote.create(null, node)),
    ]) {
        assert.ok(tr.docChanged)
        editor.view.dispatch(tr)
        assert.equal(editor.state.doc, doc)
    }
    assert.equal(onUpdate.mock.callCount(), 0)
    const move = editor.state.tr.insert(doc.content.size, node).delete(0, 1)
    editor.view.dispatch(move)
    assert.equal(editor.state.doc.child(2), node)
    assert.ok(editor.commands.undo())
    assert.equal(redoDepth(editor.state), 1)
    assert.equal(insertCustomBlock(editor, 'poll', { id: 'bad' }), false)
    assert.ok(editor.commands.redo())
    assert.equal(editor.state.doc.child(2).attrs.attributes.id, '17')
})

test('delayed removal tracks the occurrence, ignores stale replacements and respects read-only mode', t => {
    const { editor } = setup(t, 'first\n\n@issue(17)\n\n@issue(17)\n\nlast')
    const { doc } = editor.state
    const target = doc.child(1)
    const pos = () => editor.state.doc.firstChild.nodeSize
    editor.view.dispatch(editor.state.tr.insertText('more ', 1))
    editor.setEditable(false, false)
    assert.equal(removeCustomBlock(editor, target, pos), false)
    editor.setEditable(true, false)
    assert.equal(removeCustomBlock(editor, target, pos), true)
    assert.equal(removeCustomBlock(editor, target, pos), false)
    assert.equal(editor.state.doc.child(1), doc.child(2))
    assert.ok(editor.commands.undo())
    assert.equal(editor.getMarkdown(), 'more first\n\n@issue(17)\n\n@issue(17)\n\nlast')
})
