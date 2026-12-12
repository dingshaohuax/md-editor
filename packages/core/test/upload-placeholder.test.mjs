import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownImage, { insertImages } from '../src/extensions/image.ts'
import { uploadKey, uploadPlaceholderPlugin } from '../src/extensions/upload-placeholder.ts'

function createEditor(t, markdown) {
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, MarkdownImage, EditorMarkdown],
        contentType: 'markdown',
        content: markdown,
    })
    editor.registerPlugin(uploadPlaceholderPlugin)
    t.after(() => editor.destroy())
    return editor
}

function beginUpload(editor, position, options = {}) {
    const upload = {
        id: 1,
        kind: 'image',
        position,
        files: [new File(['image'], 'photo.png', { type: 'image/png' })],
        originalRemoved: false,
        cancel() {
            editor.view.dispatch(editor.state.tr.setMeta(uploadKey, { remove: upload.id }))
        },
        ...options,
    }
    editor.view.dispatch(editor.state.tr.setMeta(uploadKey, { add: upload }))
}

function widgetPositions(editor) {
    const decorations = uploadPlaceholderPlugin.props.decorations(editor.state)
    const widgets = decorations?.find().filter(decoration => decoration.from === decoration.to) ?? []
    return widgets.map(widget => widget.from).sort((a, b) => a - b)
}

test('starting and clearing an upload only decorates the document', (t) => {
    const editor = createEditor(t, 'beforeafter')
    const { doc, selection } = editor.state
    beginUpload(editor, 7)

    assert.deepEqual(widgetPositions(editor), [7])
    assert.equal(editor.state.doc, doc)
    assert.equal(editor.state.selection, selection)
    assert.equal(editor.getMarkdown(), 'beforeafter')

    editor.view.dispatch(editor.state.tr.setMeta(uploadKey, { remove: 1 }))
    assert.deepEqual(widgetPositions(editor), [])
    assert.equal(uploadKey.getState(editor.state).size, 0)
    assert.equal(editor.state.doc, doc)
})

test('typing before and at the upload anchor keeps the image at the visible placeholder', (t) => {
    const editor = createEditor(t, 'beforeafter')
    beginUpload(editor, 7)
    editor.view.dispatch(editor.state.tr.insertText('x', 1))
    editor.view.dispatch(editor.state.tr.insertText('y', 8))

    const { position } = uploadKey.getState(editor.state).get(1)
    assert.equal(position, 8)
    assert.deepEqual(widgetPositions(editor), [position])
    assert.equal(insertImages(editor, position, [{ src: '/photo.png', alt: 'uploaded' }]), true)
    assert.equal(editor.getMarkdown(), 'xbefore![uploaded](/photo.png)yafter')
})

test('a code block upload shows the placeholder where the image paragraph will appear', (t) => {
    const editor = createEditor(t, '```js\ncode\n```\n\nafter')
    const code = editor.state.doc.firstChild
    beginUpload(editor, 3, { fromBlockMenu: true })
    assert.deepEqual(widgetPositions(editor), [code.nodeSize])

    const target = uploadKey.getState(editor.state).get(1)
    assert.equal(insertImages(editor, target.position, [{ src: '/photo.png', alt: 'uploaded' }], target), true)
    const { doc } = editor.state
    assert.equal(doc.firstChild, code)
    assert.equal(doc.child(1).firstChild.attrs.src, '/photo.png')
    assert.equal(doc.child(2).textContent, 'after')
})

test('a replacement follows its original image and disappears when that image is deleted', (t) => {
    const editor = createEditor(t, 'before![original](/original.png)after')
    beginUpload(editor, 7, { replace: editor.state.doc.nodeAt(7) })
    editor.view.dispatch(editor.state.tr.insertText('x', 7))
    assert.equal(uploadKey.getState(editor.state).get(1).position, 8)

    editor.view.dispatch(editor.state.tr.delete(8, 9))
    assert.equal(uploadKey.getState(editor.state).size, 0)
    assert.deepEqual(widgetPositions(editor), [])
    assert.equal(editor.getMarkdown(), 'beforexafter')
})

test('each concurrent upload has its own widget and can be canceled independently', (t) => {
    const editor = createEditor(t, 'abcdef')
    beginUpload(editor, 3, { id: 1, kind: 'audio' })
    beginUpload(editor, 3, { id: 2, kind: 'video' })
    beginUpload(editor, 5, { id: 3, kind: 'image' })
    const { doc } = editor.state
    const widgets = uploadPlaceholderPlugin.props.decorations(editor.state).find()
    assert.equal(new Set(widgets.map(widget => widget.spec.key)).size, 3)
    assert.deepEqual(widgetPositions(editor), [3, 3, 5])

    uploadKey.getState(editor.state).get(2).cancel()
    assert.deepEqual([...uploadKey.getState(editor.state).keys()], [1, 3])
    assert.deepEqual(widgetPositions(editor), [3, 5])
    assert.equal(editor.state.doc, doc)
})

test('media uploads survive adjacent text edits and expire with their target block', (t) => {
    const editor = createEditor(t, 'first\n\nother')
    beginUpload(editor, 3, { id: 1, kind: 'audio' })
    beginUpload(editor, editor.state.doc.firstChild.nodeSize, { id: 2, kind: 'audio' })
    beginUpload(editor, editor.state.doc.firstChild.nodeSize + 1, { id: 3, kind: 'video' })

    editor.view.dispatch(editor.state.tr.delete(2, 3))
    assert.deepEqual(widgetPositions(editor), [2, 6, 7])
    editor.view.dispatch(editor.state.tr.delete(0, editor.state.doc.firstChild.nodeSize))
    assert.deepEqual([...uploadKey.getState(editor.state).keys()], [3])
    assert.deepEqual(widgetPositions(editor), [1])
})
