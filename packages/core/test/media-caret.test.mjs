import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownImage from '../src/extensions/image.ts'
import { mediaExtensions } from '../src/extensions/media.ts'
import MarkdownParagraph from '../src/extensions/paragraph.ts'
import { typeText } from './helpers/typing.mjs'

function createEditor(t, content) {
    const editor = new Editor({
        element: null,
        extensions: [StarterKit.configure({ paragraph: false }), MarkdownParagraph, MarkdownImage, ...mediaExtensions, EditorMarkdown],
        content,
        contentType: 'markdown',
    })
    t.after(() => editor.destroy())
    editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
    return editor
}

function hasCornerCaret(editor) {
    return editor.state.plugins.some(plugin =>
        plugin.props.decorations?.(editor.state)?.find().some(d => d.type.attrs?.class === 'md-editor-media-end'))
}

for (const [kind, source] of Object.entries({
    image: '![湖](/lake.png)',
    audio: '<audio src="/clip.mp3" controls width="320"></audio>',
    video: '<video src="/movie.mp4" controls playsinline></video>',
})) {
    test(`only the caret after a standalone ${kind} uses bottom alignment`, t => {
        const editor = createEditor(t, source)
        editor.commands.setTextSelection(2)
        assert.ok(hasCornerCaret(editor))
        editor.commands.setNodeSelection(1)
        assert.ok(!hasCornerCaret(editor))
        editor.commands.setTextSelection(1)
        assert.ok(!hasCornerCaret(editor))
        typeText(editor, '图')
        editor.commands.selectTextblockEnd()
        assert.ok(!hasCornerCaret(editor))
    })

    test(`trailing Markdown spaces preserve the ${kind} corner caret and text`, t => {
        const editor = createEditor(t, source + '  \n\n### 下一节')
        for (const pos of [2, 3, 4]) {
            editor.commands.setTextSelection(pos)
            assert.ok(hasCornerCaret(editor))
        }
        assert.equal(editor.state.doc.firstChild.textContent, '  ')
        typeText(editor, '说明')
        editor.commands.setTextSelection(2)
        assert.ok(!hasCornerCaret(editor))
        editor.commands.selectTextblockEnd()
        assert.ok(!hasCornerCaret(editor))
    })
}
