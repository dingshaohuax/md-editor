import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Attachment } from '../src/extensions/attachment.ts'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownImage from '../src/extensions/image.ts'
import MarkdownInlineMath from '../src/extensions/inline-math.ts'
import MarkdownLink from '../src/extensions/link.ts'
import { mediaExtensions } from '../src/extensions/media.ts'
import { mediaCaret } from '../src/extensions/media-caret.ts'
import MarkdownParagraph from '../src/extensions/paragraph.ts'
import { typeText } from './helpers/typing.mjs'

function createEditor(t, content) {
    const editor = new Editor({
        element: null,
        extensions: [
            StarterKit.configure({ paragraph: false, link: false }), MarkdownParagraph, MarkdownLink,
            MarkdownImage, Attachment, MarkdownInlineMath, ...mediaExtensions, EditorMarkdown,
        ],
        content,
        contentType: 'markdown',
    })
    t.after(() => editor.destroy())
    editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
    return editor
}

function carets(editor) {
    return mediaCaret.props.decorations(editor.state)?.find().map(d => [d.type.attrs.class, d.from, d.to]) ?? []
}

const start = pos => [['md-editor-media-start', pos, pos + 1]]
const end = pos => [['md-editor-media-end', pos, pos + 1]]

test('one plugin handles mixed inline nodes and leaves adjacent marked text to the native caret', t => {
    const editor = createEditor(t, '[前](./guide)![湖](/lake.png)$x$[资料](./file.md "attachment")`后`')
    assert.equal(editor.state.plugins.filter(plugin => plugin === mediaCaret).length, 1)
    for (const [pos, expected] of [[2, []], [3, start(3)], [4, start(4)], [5, []]]) {
        editor.commands.setTextSelection(pos)
        assert.deepEqual(carets(editor), expected)
    }
})

for (const [kind, source] of Object.entries({
    image: '![湖](/lake.png)',
    audio: '<audio src="/clip.mp3" controls width="320"></audio>',
    video: '<video src="/movie.mp4" controls playsinline></video>',
    attachment: '[资料](./file.md "attachment")',
    inlineMath: '$\\displaystyle\\sum_{i=1}^n x_i$',
})) {
    test(`a caret between adjacent ${kind} nodes targets only the next node`, t => {
        const join = kind === 'inlineMath' ? '<!--md-editor:join-math-->' : ''
        const editor = createEditor(t, source + join + source + '说明')
        editor.commands.setTextSelection(1)
        assert.deepEqual(carets(editor), start(1))
        editor.commands.setTextSelection(2)
        assert.deepEqual(carets(editor), start(2))
        editor.commands.setNodeSelection(2)
        assert.deepEqual(carets(editor), [])
        editor.commands.setTextSelection({ from: 1, to: 3 })
        assert.deepEqual(carets(editor), [])
        editor.commands.setTextSelection(2)
        typeText(editor, '前')
        assert.deepEqual(carets(editor), [])
        assert.deepEqual(editor.state.doc.firstChild.children.map(node => node.text ?? node.type.name), [kind, '前', kind, '说明'])
    })

    test(`standalone and mixed ${kind} nodes use a short caret at the end of a line`, t => {
        const editor = createEditor(t, source)
        editor.commands.setTextSelection(2)
        assert.deepEqual(carets(editor), end(1))
        editor.commands.setTextSelection(1)
        assert.deepEqual(carets(editor), start(1))
        typeText(editor, '前')
        assert.deepEqual(carets(editor), [])
        editor.commands.selectTextblockEnd()
        assert.deepEqual(carets(editor), end(2))
        typeText(editor, '后')
        editor.commands.setTextSelection(3)
        assert.deepEqual(carets(editor), [])
    })

    test(`hard breaks isolate each ${kind} caret within the same paragraph`, t => {
        const editor = createEditor(t, '前  \n' + source + '  \n' + source + '  \n后')
        for (const pos of [3, 5]) {
            editor.commands.setTextSelection(pos)
            assert.deepEqual(carets(editor), start(pos))
            editor.commands.setTextSelection(pos + 1)
            assert.deepEqual(carets(editor), end(pos))
        }
        editor.commands.setTextSelection(4)
        typeText(editor, '中')
        assert.equal(editor.state.doc.firstChild.child(3).text, '中')
        assert.deepEqual(carets(editor), [])
    })

    test(`trailing Markdown spaces preserve the ${kind} corner caret and text`, t => {
        const editor = createEditor(t, source + '  \n\n### 下一节')
        for (const pos of [2, 3, 4]) {
            editor.commands.setTextSelection(pos)
            assert.deepEqual(carets(editor), end(1))
        }
        assert.equal(editor.state.doc.firstChild.textContent, '  ')
        typeText(editor, '说明')
        editor.commands.setTextSelection(2)
        assert.deepEqual(carets(editor), [])
        editor.commands.selectTextblockEnd()
        assert.deepEqual(carets(editor), [])
    })
}
