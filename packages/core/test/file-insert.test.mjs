import assert from 'node:assert/strict'
import { test } from 'node:test'
import { history, undoDepth } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { createVizelTableExtensions } from '@vizel/core'
import { Attachment } from '../src/extensions/attachment.ts'
import { fileInsertionPosition, insertUploadedBatch } from '../src/extensions/file-insert.ts'
import MarkdownImage from '../src/extensions/image.ts'
import { getMediaFileError, getUploadFileKind } from '../src/extensions/media-file.ts'
import { mediaExtensions } from '../src/extensions/media.ts'
import { uploadKey, uploadPlaceholderPlugin } from '../src/extensions/upload-placeholder.ts'
import { uploadFile } from '../src/hooks/use-file-upload.ts'

function createEditor(t, blocks) {
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, MarkdownImage, Attachment, ...mediaExtensions, ...createVizelTableExtensions()],
        content: { type: 'doc', content: blocks },
    })
    editor.registerPlugin(uploadPlaceholderPlugin)
    t.after(() => editor.destroy())
    return editor
}

function uploaded(name, type) {
    const file = new File(['contents'], name, { type })
    return { file, kind: getUploadFileKind(file), src: `/files/${name}` }
}

const paragraph = text => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })

test('upload results supply the image alt and attachment metadata without changing the chosen kind', async t => {
    const file = new File(['original'], 'photo.png', { type: 'image/png' })
    const metadata = { name: 'photo.webp', size: 42, type: 'image/webp' }
    const { signal } = new AbortController()
    const onUpload = async (source, requestSignal) => {
        assert.equal(source, file)
        assert.equal(requestSignal, signal)
        return { url: ' /public/photo.webp ', file: metadata }
    }
    const batch = await Promise.all(['files', 'attachment'].map(kind =>
        uploadFile(file, kind, onUpload, signal, 'https://example.org/')))
    const { tr } = createEditor(t, [paragraph('')]).state
    assert.ok(insertUploadedBatch(tr, 1, batch))
    assert.equal(tr.doc.toString(), 'doc(paragraph(image, attachment))')
    assert.equal(tr.doc.nodeAt(1).attrs.alt, metadata.name)
    assert.deepEqual({ ...tr.doc.nodeAt(2).attrs }, {
        url: '/public/photo.webp', name: metadata.name, size: metadata.size, mimeType: metadata.type,
    })
})

test('uploads default to original metadata, validate returned URLs and preserve handler errors', async () => {
    const file = new File(['original'], 'report.pdf', { type: 'application/pdf' })
    const { signal } = new AbortController()
    const upload = handler => uploadFile(file, 'files', handler, signal, 'https://example.org/')
    for (const result of ['/report.pdf', { url: '/report.pdf' }]) {
        const uploaded = await upload(async () => result)
        assert.equal(uploaded.file, file)
        assert.equal(uploaded.src, '/report.pdf')
    }
    await assert.rejects(upload(async () => ({ url: 'javascript:alert(1)' })), /地址/)
    await assert.rejects(upload(async () => ({ url: '/report.pdf', file: { name: 1 } })), /文件信息/)
    const error = new Error('Upload rejected')
    await assert.rejects(upload(async () => { throw error }), cause => cause === error)
})

test('empty attachments never reach the upload handler, including pasted or dropped files', async () => {
    const file = new File([], 'empty.pdf', { type: 'application/pdf' })
    const { signal } = new AbortController()
    for (const kind of ['files', 'attachment']) {
        await assert.rejects(uploadFile(file, kind, assert.fail, signal, 'https://example.org/'), /非空文件/)
    }
})

test('single images, multiple images and mixed batches each undo separately from typing', t => {
    const first = uploaded('p.png', 'image/png')
    for (const [batch, expected] of [
        [[first], 'doc(paragraph("a", image, "b"))'],
        [[first, uploaded('q.png', 'image/png')], 'doc(paragraph("a", image, image, "b"))'],
        [[first, uploaded('a.pdf', 'application/pdf')], 'doc(paragraph("a", image, attachment, "b"))'],
    ]) {
        const editor = createEditor(t, [paragraph('a')])
        editor.registerPlugin(history({ newGroupDelay: 60_000 }))
        editor.commands.setTextSelection(2)
        editor.view.dispatch(editor.state.tr.insertText('b'))
        const tr = editor.state.tr
        assert.ok(insertUploadedBatch(tr, 2, batch))
        editor.view.dispatch(tr)
        assert.equal(editor.state.doc.toString(), expected)
        assert.equal(editor.state.selection.from, 3 + batch.length)
        assert.equal(undoDepth(editor.state), 2)
        assert.ok(editor.commands.undo())
        assert.equal(editor.state.doc.toString(), 'doc(paragraph("ab"))')
        assert.ok(editor.commands.redo())
        assert.equal(editor.state.doc.toString(), expected)
    }
})

test('typing continues immediately after inline attachments in the same paragraph', t => {
    const batch = [uploaded('a.pdf', 'application/pdf'), uploaded('b.zip', 'application/zip')]
    for (const [blocks, caret, expected] of [
        [[paragraph('')], 1, 'doc(paragraph(attachment, attachment, "!"))'],
        [[paragraph('before')], 7, 'doc(paragraph("before", attachment, attachment, "!"))'],
        [[paragraph('before'), paragraph('next')], 7, 'doc(paragraph("before", attachment, attachment, "!"), paragraph("next"))'],
        [[paragraph('beforeafter')], 7, 'doc(paragraph("before", attachment, attachment, "!after"))'],
        [[{ type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('abc')] }] }], 6,
            'doc(bulletList(listItem(paragraph("abc", attachment, attachment, "!"))))'],
    ]) {
        const editor = createEditor(t, blocks)
        const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, caret))
        assert.ok(insertUploadedBatch(tr, caret, batch))
        assert.ok(tr.selection instanceof TextSelection)
        tr.insertText('!')
        tr.doc.check()
        assert.equal(tr.doc.toString(), expected)
    }
})

test('completing a pending upload maps the current caret or text selection across insertion', t => {
    const file = uploaded('a.zip', 'application/zip')
    const editor = createEditor(t, [paragraph('first'), paragraph('second')])
    const target = 6
    const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 10))
    assert.ok(insertUploadedBatch(tr, target, [file]))
    tr.insertText('!')
    assert.equal(tr.doc.toString(), 'doc(paragraph("first", attachment), paragraph("se!cond"))')

    const selected = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 9, 13))
    assert.ok(insertUploadedBatch(selected, target, [file]))
    assert.equal(selected.doc.textBetween(selected.selection.from, selected.selection.to), 'econ')
})

test('mixed uploads preserve file order at the mapped drop position while typing', t => {
    const editor = createEditor(t, [{ type: 'paragraph', content: [{ type: 'text', text: 'beforeafter' }] }])
    const batch = [
        uploaded('photo.png', 'image/png'),
        uploaded('terms.pdf', 'application/pdf'),
        uploaded('notes', ''),
        uploaded('song.m4a', 'application/octet-stream'),
        uploaded('clip.mp4', 'video/mp4'),
    ]
    const placeholder = { id: 1, kind: 'files', position: 7, files: batch.map(upload => upload.file), originalRemoved: false, cancel() {} }
    editor.view.dispatch(editor.state.tr.setMeta(uploadKey, { add: placeholder }))
    editor.view.dispatch(editor.state.tr.insertText('x', 1))
    const { position } = uploadKey.getState(editor.state).get(1)
    const tr = editor.state.tr
    assert.ok(insertUploadedBatch(tr, position, batch))
    tr.doc.check()
    assert.equal(tr.doc.toString(), 'doc(paragraph("xbefore", image, attachment, attachment, audio, video, "after"))')
    const line = tr.doc.firstChild
    assert.equal(line.child(1).attrs.alt, 'photo.png')
    assert.deepEqual({ ...line.child(2).attrs }, { url: '/files/terms.pdf', name: 'terms.pdf', size: 8, mimeType: 'application/pdf' })
    assert.equal(line.child(3).attrs.name, 'notes')
})

test('attachments and media stay at the table cell caret or its padding edge', t => {
    const table = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [paragraph('cell')] }] }] }
    const editor = createEditor(t, [table])
    const batch = [uploaded('archive.zip', 'application/zip'), uploaded('audio.mp3', 'audio/mpeg')]
    const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 5))
    assert.equal(fileInsertionPosition(tr.doc.resolve(5)), 5)
    assert.ok(insertUploadedBatch(tr, 5, batch))
    tr.insertText('!')
    tr.doc.check()
    assert.equal(tr.doc.toString(), 'doc(table(tableRow(tableCell(paragraph("c", attachment, audio, "!ell")))))')
    assert.equal(fileInsertionPosition(editor.state.doc.resolve(3)), 4)

    const drop = editor.state.tr
    assert.ok(insertUploadedBatch(drop, 3, [uploaded('p.png', 'image/png')]))
    assert.equal(drop.doc.toString(), 'doc(table(tableRow(tableCell(paragraph(image, "cell")))))')
})

test('a code block drop preserves the code and creates a paragraph for inline files only when needed', t => {
    const code = { type: 'codeBlock', content: [{ type: 'text', text: 'code' }] }
    const heading = { type: 'heading', content: [{ type: 'text', text: 'Section' }] }
    const file = uploaded('archive.zip', 'application/zip')
    for (const [blocks, expected] of [
        [[code], 'doc(codeBlock("code"), paragraph(attachment))'],
        [[code, paragraph('after')], 'doc(codeBlock("code"), paragraph(attachment, "after"))'],
        [[code, heading], 'doc(codeBlock("code"), paragraph(attachment), heading("Section"))'],
    ]) {
        const editor = createEditor(t, blocks)
        const tr = editor.state.tr
        assert.ok(insertUploadedBatch(tr, 3, [file]))
        tr.doc.check()
        assert.equal(tr.doc.toString(), expected)
    }
})

test('converting a paragraph to code while uploading moves the placeholder and batch together', t => {
    const editor = createEditor(t, [paragraph('a'), paragraph('b')])
    const image = uploaded('p.png', 'image/png')
    const upload = { id: 1, kind: 'image', position: 2, files: [image.file], originalRemoved: false, cancel() {} }
    editor.view.dispatch(editor.state.tr.setMeta(uploadKey, { add: upload }))
    editor.commands.setCodeBlock()

    const [widget] = uploadPlaceholderPlugin.props.decorations(editor.state).find()
    const target = uploadKey.getState(editor.state).get(1)
    const tr = editor.state.tr
    assert.ok(insertUploadedBatch(tr, target.position, [image], target))
    assert.equal(widget.from, tr.doc.firstChild.nodeSize + 1)
    assert.equal(tr.doc.nodeAt(widget.from).type.name, 'image')
    assert.equal(tr.doc.toString(), 'doc(codeBlock("a"), paragraph(image, "b"))')
})

test('menu uploads follow a paragraph converted to code without moving the caret back', t => {
    for (const media of [uploaded('a.mp3', 'audio/mpeg'), uploaded('v.mp4', 'video/mp4')]) {
        const editor = createEditor(t, [paragraph('a'), paragraph('b')])
        const upload = { id: 1, kind: media.kind, position: 2, files: [media.file], fromBlockMenu: true, originalRemoved: false, cancel() {} }
        editor.view.dispatch(editor.state.tr.setMeta(uploadKey, { add: upload }))
        editor.commands.setCodeBlock()
        editor.commands.setTextSelection(5)

        const [widget] = uploadPlaceholderPlugin.props.decorations(editor.state).find()
        const target = uploadKey.getState(editor.state).get(1)
        assert.equal(widget.from, editor.state.doc.firstChild.nodeSize)
        const tr = editor.state.tr
        assert.ok(insertUploadedBatch(tr, target.position, [media], target))
        assert.equal(tr.doc.toString(), `doc(codeBlock("a"), paragraph(${media.kind}), paragraph("b"))`)
        assert.equal(tr.selection.$from.parent.textContent, 'b')
    }
})

test('a pending media upload cannot add a second block to a Markdown cell converted to code', t => {
    const code = { type: 'codeBlock', content: [{ type: 'text', text: 'cell' }] }
    for (const type of ['tableHeader', 'tableCell']) {
        const table = { type: 'table', content: [{ type: 'tableRow', content: [{ type, content: [code] }] }] }
        const { tr } = createEditor(t, [table]).state
        assert.equal(insertUploadedBatch(tr, 5, [uploaded('v.mp4', 'video/mp4')], { fromBlockMenu: true }), false)
        assert.equal(tr.docChanged, false)
    }
})

test('choosing attachment accepts media as files without changing automatic paste detection', t => {
    const image = uploaded('photo.png', 'image/png')
    assert.equal(image.kind, 'image')
    assert.equal(getMediaFileError('attachment', image.file), null)
    assert.ok(getMediaFileError('attachment', new File([], 'empty.pdf')))
    const { tr } = createEditor(t, [paragraph('')]).state
    assert.ok(insertUploadedBatch(tr, 1, [{ ...image, kind: 'attachment' }], { fromBlockMenu: true }))
    assert.equal(tr.doc.toString(), 'doc(paragraph(attachment))')
    assert.equal(tr.doc.nodeAt(1).attrs.name, 'photo.png')
})

test('generic MIME types fall back to media suffixes and other files keep their attachment type', () => {
    assert.equal(uploaded('photo.PNG', '').kind, 'image')
    assert.equal(uploaded('sound.ogg', 'application/ogg').kind, 'audio')
    assert.equal(uploaded('clip.MOV', '').kind, 'video')
    assert.equal(uploaded('song.mp3.txt', 'text/plain').kind, 'attachment')
    assert.equal(uploaded('spreadsheet.xlsx', '').kind, 'attachment')
})
