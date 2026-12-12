import assert from 'node:assert/strict'
import { test } from 'node:test'
import { history } from '@tiptap/pm/history'
import { TableMap } from '@tiptap/pm/tables'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { createVizelTableExtensions, vizelDefaultNodeTypes } from '@vizel/core'
import { createBlockMenuPlugin, setBlockMenuHighlight } from '../src/components/block-menu/plugin.ts'
import { turnIntoBlock } from '../src/components/block-menu/target.ts'
import { Attachment } from '../src/extensions/attachment.ts'
import { insertUploadedBatch } from '../src/extensions/file-insert.ts'

const heading = vizelDefaultNodeTypes.find(type => type.name === 'heading1')
const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] })

function openSecondBlock(t, ...texts) {
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, Attachment],
        content: { type: 'doc', content: texts.map(paragraph) },
    })
    // Tiptap reports an unmounted editor as destroyed even while it accepts transactions.
    t.mock.getter(editor, 'isDestroyed', () => false)
    t.after(() => editor.destroy())
    const { doc } = editor.state
    return { editor, pos: doc.firstChild.nodeSize, node: doc.child(1) }
}

function assertSkipped(target) {
    const { editor } = target
    const { doc, selection } = editor.state
    turnIntoBlock(target, heading)
    assert.ok(editor.state.doc === doc)
    assert.ok(editor.state.selection === selection)
}

test('an attachment upload shifts the menu target and undo restores it', t => {
    const target = openSecondBlock(t, 'a', 'b')
    const { editor, pos, node } = target
    editor.registerPlugin(history())
    const tr = editor.state.tr
    const file = new File(['contents'], 'a.pdf', { type: 'application/pdf' })
    assert.ok(insertUploadedBatch(tr, 2, [{ file, kind: 'attachment', src: '/files/a.pdf' }]))
    editor.view.dispatch(tr)
    assert.equal(editor.state.doc.nodeAt(pos), null)
    assert.equal(editor.state.doc.nodeAt(pos + 1), node)
    assertSkipped(target)

    assert.ok(editor.commands.undo())
    turnIntoBlock(target, heading)
    assert.equal(editor.state.doc.toString(), 'doc(paragraph("a"), heading("b"))')
})

test('conversion skips an identical sibling at the old position and a shorter replacement document', t => {
    const target = openSecondBlock(t, 'a', 'b', 'b')
    const { editor, pos, node } = target
    editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize))
    assert.ok(editor.state.doc.nodeAt(pos).eq(node))
    assertSkipped(target)

    editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph' }] })
    assert.ok(pos > editor.state.doc.content.size)
    assertSkipped(target)
})

test('conversion skips a read-only or destroyed editor even if the block still matches', t => {
    const target = openSecondBlock(t, 'a', 'b')
    target.editor.setEditable(false)
    assertSkipped(target)

    target.editor.setEditable(true)
    t.mock.restoreAll()
    target.editor.destroy()
    assertSkipped(target)
})

test('opening and closing a block menu updates the highlight and handle together without reconfiguring plugins', t => {
    const { editor, pos, node } = openSecondBlock(t, 'a', 'b')
    const plugin = createBlockMenuPlugin()
    editor.registerPlugin(plugin)
    const { plugins, doc, selection } = editor.state
    const ranges = () => plugin.props.decorations(editor.state).find().map(d => [d.from, d.to])
    const locks = []
    editor.on('transaction', ({ transaction }) => locks.push(transaction.getMeta('lockDragHandle')))

    assert.deepEqual(ranges(), [])
    setBlockMenuHighlight(editor, { pos, node, tableTarget: null })
    assert.deepEqual(ranges(), [[pos, pos + node.nodeSize]])
    assert.equal(editor.state.doc, doc)
    assert.equal(editor.state.selection, selection)
    assert.equal(editor.state.plugins, plugins)
    editor.view.dispatch(editor.state.tr.insertText('x', 1))
    assert.deepEqual(ranges(), [[pos + 1, pos + 1 + node.nodeSize]])

    setBlockMenuHighlight(editor, null)
    assert.deepEqual(ranges(), [])
    assert.deepEqual(locks, [true, undefined, false])
    assert.equal(editor.state.plugins, plugins)
})

test('cell menu highlights row and column and switching to the whole table removes both', t => {
    const row = (...texts) => ({ type: 'tableRow', content: texts.map(text => ({ type: 'tableCell', content: [paragraph(text)] })) })
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, ...createVizelTableExtensions({ controls: false })],
        content: { type: 'doc', content: [{ type: 'table', content: [row('a', 'b'), row('c', 'd')] }] },
    })
    t.after(() => editor.destroy())
    const plugin = createBlockMenuPlugin()
    editor.registerPlugin(plugin)
    const { doc } = editor.state
    const table = doc.firstChild
    const map = TableMap.get(table)
    const tableTarget = { table, tableStart: 1, map, ...map.findCell(map.map[1]) }
    const [a, b, , d] = Array.from(map.map, offset => tableTarget.tableStart + offset)
    const positions = name => plugin.props.decorations(editor.state).find()
        .filter(decoration => decoration.type.attrs.class === name)
        .map(decoration => decoration.from)

    setBlockMenuHighlight(editor, { pos: b + 1, node: doc.nodeAt(b + 1), tableTarget })
    assert.deepEqual(positions('md-editor-block-highlight'), [b + 1])
    assert.deepEqual(positions('md-editor-table-delete-row'), [a, b])
    assert.deepEqual(positions('md-editor-table-delete-column'), [b, d])

    setBlockMenuHighlight(editor, { pos: 0, node: table, tableTarget: null })
    assert.deepEqual(positions('md-editor-block-highlight'), [0])
    assert.equal(plugin.props.decorations(editor.state).find().length, 1)
})
