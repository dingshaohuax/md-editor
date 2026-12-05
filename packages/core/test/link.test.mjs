import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import EditorMarkdown from '../src/components/editor-markdown.ts'
import MarkdownLink from '../src/components/link.ts'

function createEditor(t, content) {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit.configure({ link: false }), MarkdownLink, EditorMarkdown],
    content,
    contentType: 'markdown',
  })
  t.after(() => editor.destroy())
  return editor
}

test('editing a link retains its title and saves destinations containing Markdown delimiters', (t) => {
  const editor = createEditor(t, String.raw`[说明](./guide.html "打开 \"说明\"")`)
  const href = './notes/part) two.html#details'
  editor.commands.setTextSelection({ from: 1, to: 3 })
  assert.equal(editor.commands.setLink({ href }), true)

  const saved = editor.getMarkdown()
  assert.equal(saved, String.raw`[说明](<./notes/part) two.html#details> "打开 \"说明\"")`)
  assert.deepEqual(createEditor(t, saved).getJSON(), editor.getJSON())
})
