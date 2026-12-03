import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import EditorMarkdown from '../src/components/editor-markdown.ts'

function createEditor(t, content) {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit, EditorMarkdown],
    content,
    contentType: 'markdown',
  })
  t.after(() => editor.destroy())
  return editor
}

test('strike and overlapping underline survive Markdown round trips inside Chinese text', (t) => {
  const editor = createEditor(t, '之前（删除文字）之后')
  const selection = { from: 3, to: 9 }
  editor.chain().setTextSelection(selection).toggleStrike().run()

  function checkRoundTrip(source) {
    const original = editor.getJSON()
    assert.equal(editor.getMarkdown(), source)
    editor.commands.setContent(source, { contentType: 'markdown' })
    assert.deepEqual(editor.getJSON(), original)
  }

  checkRoundTrip('之前~~（删除文字）~~之后')

  editor.chain().setTextSelection(selection).toggleUnderline().run()
  checkRoundTrip('之前~~<u>（删除文字）</u>~~之后')
})

test('escaped tildes and code spans retain their literal text', (t) => {
  const source = '保留\\~\\~（字面）\\~\\~符号和 `~~代码~~`。'
  const editor = createEditor(t, source)

  assert.equal(editor.getText(), '保留~~（字面）~~符号和 ~~代码~~。')
  assert.equal(editor.getMarkdown(), source)
})
