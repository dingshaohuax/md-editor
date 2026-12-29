import assert from 'node:assert/strict'
import { test } from 'node:test'
import { history, undoDepth } from '@tiptap/pm/history'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Attachment, getCurrentAttachment } from '../src/extensions/attachment.ts'
import { createEditorAsset } from '../src/extensions/editor-asset.ts'
import MarkdownImage from '../src/extensions/image.ts'
import { mediaExtensions } from '../src/extensions/media.ts'

function openAsset(t, kind) {
    const attr = kind === 'attachment' ? 'url' : 'src'
    const attrs = kind === 'attachment' ? { url: '/old', name: 'report.pdf', size: 42 } : { src: '/old', width: 320 }
    const item = { type: kind, attrs }
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, MarkdownImage, Attachment, ...mediaExtensions],
        content: { type: 'doc', content: [{ type: 'paragraph', content: [item, item] }] },
    })
    editor.registerPlugin(history())
    t.after(() => editor.destroy())

    // Keep real transactions and history, supplying only the mounted view's URL and editability.
    const mounted = {
        isEditable: true,
        isDestroyed: false,
        get state() { return editor.state },
        view: {
            dom: { ownerDocument: { baseURI: 'https://example.com/' } },
            dispatch: tr => editor.view.dispatch(tr),
        },
    }
    const getPos = () => editor.state.doc.firstChild.content.size
    const node = editor.state.doc.nodeAt(getPos())
    const asset = createEditorAsset(mounted, kind, node, getPos)
    return { editor, mounted, asset, attr, getPos }
}

test('custom actions follow the original occurrence and change only its address in one undo step', t => {
    for (const kind of ['image', 'audio', 'video', 'attachment']) {
        const { editor, asset, attr, getPos } = openAsset(t, kind)
        assert.equal(asset.kind, kind)
        assert.equal(asset.url, '/old')
        editor.view.dispatch(editor.state.tr.insertText('x', 1))
        const before = editor.state.doc
        assert.equal(asset.replace(' /new '), true)
        assert.equal(editor.state.doc.nodeAt(2).attrs[attr], '/old')
        assert.deepEqual({ ...editor.state.doc.nodeAt(getPos()).attrs }, { ...asset.node.attrs, [attr]: '/new' })
        assert.equal(asset.replace('/stale'), false)
        assert.equal(undoDepth(editor.state), 2)
        assert.ok(editor.commands.undo())
        assert.ok(editor.state.doc.eq(before))
    }
})

test('a reused attachment card gets a fresh action after setContent while the old action expires', t => {
    const { editor, mounted, asset, getPos } = openAsset(t, 'attachment')
    editor.commands.setContent(editor.getJSON(), { emitUpdate: false })
    const current = getCurrentAttachment(editor.state.doc, getPos(), asset.node)
    assert.equal(current, editor.state.doc.nodeAt(getPos()))
    assert.notEqual(current, asset.node)
    assert.equal(asset.replace('/stale'), false)

    const fresh = createEditorAsset(mounted, 'attachment', current, getPos)
    editor.view.dispatch(editor.state.tr.insertText('x', 1))
    assert.equal(fresh.replace('/new'), true)
    assert.equal(editor.state.doc.nodeAt(2).attrs.url, '/old')
    assert.equal(editor.state.doc.nodeAt(getPos()).attrs.url, '/new')
    assert.equal(getCurrentAttachment(editor.state.doc, getPos(), asset.node), null)
})

test('custom actions reject invalid URLs, unavailable editors and stale nodes', t => {
    const { editor, mounted, asset, getPos } = openAsset(t, 'attachment')
    const before = editor.state.doc
    assert.equal(asset.replace('javascript:alert(1)'), false)
    assert.equal(asset.replace('  '), false)
    assert.equal(asset.replace('/old'), true)
    mounted.isEditable = false
    assert.equal(asset.replace('/new'), false)
    mounted.isEditable = true
    mounted.view.composing = true
    assert.equal(asset.replace('/new'), false)
    mounted.view.composing = false
    mounted.isDestroyed = true
    assert.equal(asset.replace('/new'), false)
    mounted.isDestroyed = false
    assert.equal(editor.state.doc, before)
    assert.equal(undoDepth(editor.state), 0)
    editor.view.dispatch(editor.state.tr.setNodeAttribute(getPos(), 'name', 'renamed.pdf'))
    assert.equal(asset.replace('/new'), false)
    const pos = getPos()
    editor.view.dispatch(editor.state.tr.delete(pos, pos + 1))
    assert.equal(asset.replace('/new'), false)
    assert.equal(editor.state.doc.nodeAt(1).attrs.url, '/old')
})
