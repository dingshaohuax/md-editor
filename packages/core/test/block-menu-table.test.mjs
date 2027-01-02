import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { createVizelTableExtensions } from '@vizel/core'
import { applyTableAction, getTableTarget, insertTable } from '../src/components/block-menu/table-actions.ts'

test('table actions preserve the Markdown header and reject stale menu targets', t => {
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, ...createVizelTableExtensions({ controls: false })],
        content: { type: 'doc', content: [{ type: 'paragraph' }] },
    })
    t.mock.getter(editor, 'isDestroyed', () => false)
    t.after(() => editor.destroy())
    const target = pos => ({ editor, pos, node: editor.state.doc.nodeAt(pos) })
    insertTable(target(0))
    assert.equal(editor.state.selection.from, 4)
    assert.equal(getTableTarget(target(0)), null)

    editor.view.dispatch(editor.state.tr.setNodeAttribute(2, 'colwidth', [142]).insertText('A', 4))
    const original = editor.state.doc
    const firstCell = () => getTableTarget(target(2))
    const stale = firstCell()
    applyTableAction(editor, stale, 'addRowBefore')
    const table = editor.state.doc.firstChild
    assert.deepEqual(table.firstChild.firstChild.attrs.colwidth, [142])
    assert.ok(table.firstChild.children.every(cell => cell.type.name === 'tableHeader'))
    assert.equal(table.child(1).firstChild.type.name, 'tableCell')
    assert.equal(table.child(1).textContent, 'A')
    applyTableAction(editor, stale, 'deleteRow')
    assert.equal(editor.state.doc.firstChild, table)
    applyTableAction(editor, firstCell(), 'deleteRow')
    assert.ok(editor.state.doc.eq(original))

    applyTableAction(editor, firstCell(), 'addColumnBefore')
    assert.equal(editor.state.doc.firstChild.firstChild.childCount, 4)
    assert.equal(editor.state.doc.firstChild.firstChild.firstChild.type.name, 'tableHeader')
})
