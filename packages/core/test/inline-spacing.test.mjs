import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { inlineSpacing } from '../src/components/editor/inline-spacing.ts'
import { Attachment } from '../src/extensions/attachment.ts'
import MarkdownImage from '../src/extensions/image.ts'
import InlineMath from '../src/extensions/inline-math.ts'
import { mediaExtensions } from '../src/extensions/media.ts'

const code = { type: 'text', text: 'x', marks: [{ type: 'code' }] }
const formula = { type: 'inlineMath', attrs: { latex: 'x' } }
const media = type => ({ type, attrs: { src: './sample' } })
const text = { type: 'text', text: '文' }
const hardBreak = { type: 'hardBreak' }

function createEditor(t, content) {
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, InlineMath, MarkdownImage, ...mediaExtensions, Attachment],
        content: { type: 'doc', content: [{ type: 'paragraph', content }] },
    })
    t.after(() => editor.destroy())
    return editor
}

function spacing(editor) {
    return inlineSpacing(editor.state).find().map(d => [d.from, d.type.attrs.class])
}

test('a standalone inline container has no outer gaps', t => {
    for (const node of [code, formula, media('image'), media('audio'), media('video')]) {
        const editor = createEditor(t, [node])
        assert.deepEqual(spacing(editor), [[1, 'md-editor-line-start md-editor-line-end']])
    }
})

test('paragraph boundaries and hard breaks trim only the outside edge', t => {
    const editor = createEditor(t, [
        code, text, media('audio'), hardBreak, formula, hardBreak, media('image'), text, code,
    ])
    assert.deepEqual(spacing(editor), [
        [1, 'md-editor-line-start'],
        [3, 'md-editor-line-end'],
        [5, 'md-editor-line-start md-editor-line-end'],
        [7, 'md-editor-line-start'],
        [9, 'md-editor-line-end'],
    ])
})

test('each shared edge of code, formulas and media drops exactly one margin', t => {
    const editor = createEditor(t, [code, formula, code, media('image'), media('audio'), media('video'), code])
    const original = editor.getJSON()
    assert.deepEqual(spacing(editor), [
        [1, 'md-editor-line-start'],
        [2, 'md-editor-join-start md-editor-join-end'],
        [4, 'md-editor-join-start'],
        [5, 'md-editor-join-start'],
        [6, 'md-editor-join-start md-editor-join-end'],
        [7, 'md-editor-line-end'],
    ])
    assert.deepEqual(editor.getJSON(), original)
})

test('words, spaces and attachment cards interrupt adjacent containers', t => {
    const editor = createEditor(t, [
        text, formula, text, formula, { type: 'text', text: ' ' }, code,
        text, media('image'), { type: 'attachment' }, media('video'), text,
    ])
    assert.deepEqual(spacing(editor), [])
})

test('editing text and toggling code recompute the margins without changing the text', t => {
    const editor = createEditor(t, [formula, formula])
    assert.deepEqual(spacing(editor), [[1, 'md-editor-line-start'], [2, 'md-editor-join-start md-editor-line-end']])
    editor.view.dispatch(editor.state.tr.insertText('x', 2))
    const separated = [[1, 'md-editor-line-start'], [3, 'md-editor-line-end']]
    assert.deepEqual(spacing(editor), separated)
    editor.view.dispatch(editor.state.tr.addMark(2, 3, editor.schema.marks.code.create()))
    assert.deepEqual(spacing(editor), [
        [1, 'md-editor-line-start md-editor-join-end'],
        [3, 'md-editor-join-start md-editor-line-end'],
    ])
    editor.view.dispatch(editor.state.tr.removeMark(2, 3, editor.schema.marks.code))
    assert.deepEqual(spacing(editor), separated)
    assert.equal(editor.state.doc.textContent, 'x')
})
