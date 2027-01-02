import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Attachment } from '../src/extensions/attachment.ts'
import { insertUploadedBatch } from '../src/extensions/file-insert.ts'
import { applyMediaInsertion, findMediaInsertionPosition } from '../src/extensions/media-insert.ts'
import { mediaExtensions } from '../src/extensions/media.ts'
import { Tab, Tabs } from '../src/extensions/tabs.ts'
import { trackEditorPosition } from '../src/extensions/track-editor-position.ts'

const paragraph = (text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })

function createEditor(t, ...content) {
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, ...mediaExtensions, Attachment, Tab, Tabs],
        content: { type: 'doc', content },
    })
    t.after(() => editor.destroy())
    return editor
}

function insert(editor, position, kind) {
    const transaction = editor.state.tr
    assert.equal(applyMediaInsertion(transaction, position, kind, '/fixture.mp4'), true)
    editor.view.dispatch(transaction)
}

test('media insertion uses the clicked paragraph caret and leaves the cursor after the player', (t) => {
    const editor = createEditor(t, paragraph('beforeafter'))
    const { doc } = editor.state
    const caret = TextSelection.create(doc, 'before'.length + 1)
    const position = findMediaInsertionPosition(doc, doc.firstChild, 0, 'audio', caret)
    assert.equal(position, caret.to)

    insert(editor, position, 'audio')

    const block = editor.state.doc.firstChild
    assert.equal(block.child(0).text, 'before')
    assert.equal(block.child(1).type.name, 'audio')
    assert.equal(block.child(2).text, 'after')
    assert.equal(editor.state.selection.from, caret.from + 1)
    assert.equal(editor.state.selection.to, caret.from + 1)
})

test('a selection in the clicked list item inserts at its end without replacing the text', (t) => {
    const listItem = { type: 'listItem', content: [paragraph('left selected right'), paragraph('next paragraph')] }
    const editor = createEditor(t, { type: 'orderedList', content: [listItem] })
    const { doc } = editor.state
    const item = doc.firstChild.firstChild
    const from = 3 + 'left '.length
    const text = TextSelection.create(doc, from, from + 'selected'.length)
    const position = findMediaInsertionPosition(doc, item, 1, 'video', text)
    assert.equal(position, text.to)

    insert(editor, position, 'video')

    const updated = editor.state.doc.firstChild.firstChild
    assert.equal(updated.childCount, 2)
    assert.deepEqual(updated.firstChild.content.content.map(node => node.text ?? node.type.name), ['left selected', 'video', ' right'])
    assert.equal(updated.lastChild.textContent, 'next paragraph')
    assert.equal(editor.state.selection.from, text.to + 1)
})

test('the tabs menu uses the panel caret or inserts after the group without entering a hidden tab', (t) => {
    const editor = createEditor(t, paragraph('Before'), {
        type: 'tabs', content: [
            { type: 'tab', content: [paragraph('Hidden')] },
            { type: 'tab', attrs: { active: true }, content: [paragraph('Visible')] },
        ],
    })
    const { doc } = editor.state
    const position = selection => findMediaInsertionPosition(doc, doc.lastChild, doc.firstChild.nodeSize, 'attachment', selection)
    const caret = TextSelection.atEnd(doc)
    assert.equal(position(caret), caret.to)
    assert.equal(position(null), doc.content.size)
    insert(editor, position(TextSelection.atStart(doc)), 'attachment')
    assert.equal(editor.state.doc.child(1), doc.lastChild)
    assert.equal(editor.state.doc.lastChild.firstChild.type.name, 'attachment')
})

test('a selection spanning two paragraphs does not remove text or merge blocks', (t) => {
    const editor = createEditor(t, paragraph('first'), paragraph('second'))
    const { doc } = editor.state
    const selection = TextSelection.create(doc, 2, doc.firstChild.nodeSize + 3)
    const position = findMediaInsertionPosition(doc, doc.firstChild, 0, 'video', selection)
    assert.equal(position, doc.firstChild.nodeSize - 1)

    insert(editor, position, 'video')

    assert.equal(editor.state.doc.childCount, 2)
    assert.equal(editor.state.doc.firstChild.textContent, 'first')
    assert.equal(editor.state.doc.firstChild.lastChild.type.name, 'video')
    assert.equal(editor.state.doc.lastChild.textContent, 'second')
})

test('blank list items receive inline media and code blocks are kept before fallback media', (t) => {
    const editor = createEditor(t,
        { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('')] }] },
        { type: 'codeBlock', content: [{ type: 'text', text: 'code' }] },
    )
    const empty = editor.state.doc.firstChild.firstChild
    const itemPosition = findMediaInsertionPosition(editor.state.doc, empty, 1, 'audio', null)
    insert(editor, itemPosition, 'audio')
    assert.equal(editor.state.doc.firstChild.firstChild.firstChild.firstChild.type.name, 'audio')

    const { doc } = editor.state
    const code = doc.child(1)
    const codePos = doc.firstChild.nodeSize
    const selection = TextSelection.create(doc, codePos + 2)
    const fallbackPosition = findMediaInsertionPosition(doc, code, codePos, 'video', selection)
    insert(editor, fallbackPosition, 'video')
    assert.equal(editor.state.doc.child(1).textContent, 'code')
    assert.equal(editor.state.doc.child(2).firstChild.type.name, 'video')
})

test('a pending media insertion follows both the original and appended transactions', (t) => {
    const editor = createEditor(t, paragraph('first'), paragraph('beforeafter'))
    editor.registerPlugin(new Plugin({
        appendTransaction(transactions, _oldState, state) {
            return transactions.some(transaction => transaction.getMeta('appendText')) ? state.tr.insertText('y', 1) : null
        },
    }))
    const position = editor.state.doc.firstChild.nodeSize + 'before'.length + 1
    const target = trackEditorPosition(editor, position, -1)
    t.after(target.stop)

    editor.view.dispatch(editor.state.tr.insertText('x', 1).setMeta('appendText', true))

    assert.equal(target.location.doc, editor.state.doc)
    assert.equal(target.location.position, position + 2)
    assert.equal(target.location.deletedAcross, false)
    insert(editor, target.location.position, 'audio')
    assert.deepEqual(editor.state.doc.lastChild.content.content.map(node => node.text ?? node.type.name), ['before', 'audio', 'after'])

    target.stop()
    const lastTrackedDoc = target.location.doc
    editor.view.dispatch(editor.state.tr.insertText('z', 1))
    assert.equal(target.location.doc, lastTrackedDoc)
})

test('an insertion caret survives adjacent edits but expires when its paragraph is removed', (t) => {
    const editor = createEditor(t, paragraph('beforeafter'), paragraph('other'))
    const position = 'before'.length + 1
    const target = trackEditorPosition(editor, position, -1)
    t.after(target.stop)

    editor.view.dispatch(editor.state.tr.delete(position - 1, position))
    assert.equal(target.location.position, position - 1)
    assert.equal(target.location.deletedAcross, false)

    editor.view.dispatch(editor.state.tr.delete(0, editor.state.doc.firstChild.nodeSize))
    assert.equal(target.location.deletedAcross, true)
})

test('pending positions track edits when transaction events arrive out of order', (t) => {
    const editor = createEditor(t, paragraph('first'), paragraph('target'))
    editor.on('transaction', ({ transaction }) => {
        if (!transaction.getMeta('nestedEdits')) return
        editor.view.dispatch(editor.state.tr.setMeta('selectionTick', true))
        editor.view.dispatch(editor.state.tr.insertText('y', 1))
    })
    const position = editor.state.doc.firstChild.nodeSize + 2
    const target = trackEditorPosition(editor, position, -1)
    t.after(target.stop)

    editor.view.dispatch(editor.state.tr.insertText('x', 1).setMeta('nestedEdits', true))

    assert.equal(target.location.position, position + 2)
    assert.equal(target.location.doc, editor.state.doc)
    assert.equal(target.location.deletedAcross, false)
})

test('a replacement target follows text edits and expires even after a same-size replacement', (t) => {
    const media = { type: 'video', attrs: { src: '/original.mp4' } }
    const editor = createEditor(t, { type: 'paragraph', content: [{ type: 'text', text: 'left' }, media] })
    const position = 'left'.length + 1
    const target = trackEditorPosition(editor, position, 1)
    t.after(target.stop)

    editor.view.dispatch(editor.state.tr.insertText('x', position))
    editor.view.dispatch(editor.state.tr.setNodeAttribute(target.location.position, 'width', 320))
    assert.equal(target.location.position, position + 1)
    assert.equal(target.location.deleted, false)
    assert.equal(editor.state.doc.nodeAt(target.location.position).attrs.width, 320)

    const current = editor.state.doc.nodeAt(target.location.position)
    editor.view.dispatch(editor.state.tr.replaceWith(target.location.position, target.location.position + current.nodeSize, current.type.create(current.attrs)))
    assert.equal(target.location.deleted, true)
})

test('completing an asynchronous media upload preserves a cursor moved to another block', (t) => {
    const editor = createEditor(t, paragraph('before'), paragraph('other'))
    editor.commands.setTextSelection(12)
    const transaction = editor.state.tr
    const audio = { kind: 'audio', file: new File(['song'], 'track.mp3'), src: '/track.mp3' }
    assert.ok(insertUploadedBatch(transaction, 4, [audio], { fromBlockMenu: true }))
    editor.view.dispatch(transaction)
    assert.equal(editor.state.selection.from, 13)
    assert.equal(editor.state.selection.$from.parent.textContent, 'other')
})
