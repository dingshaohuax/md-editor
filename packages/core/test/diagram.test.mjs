import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Markdown } from '@tiptap/markdown'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import MarkdownDiagram, { defaultDiagramCode } from '../src/extensions/diagram.ts'

test('Mermaid blocks retain their source on save and reload beside ordinary code', (t) => {
  const source = ['介绍', '```mermaid\n' + defaultDiagramCode + '\n```', '```js\nconst x = 1\n```'].join('\n\n')
  const editor = new Editor({
    element: null,
    extensions: [StarterKit, MarkdownDiagram, Markdown],
    content: source,
    contentType: 'markdown',
  })
  t.after(() => editor.destroy())

  const blocks = editor.getJSON().content
  assert.deepEqual(blocks.map(({ type }) => type), ['paragraph', 'diagram', 'codeBlock'])
  assert.equal(editor.getMarkdown(), source)

  const code = defaultDiagramCode + '\n```\n这行仍属于源码'
  const position = editor.state.doc.firstChild.nodeSize
  editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { type: 'mermaid', code }))
  const saved = editor.getMarkdown()
  assert.ok(saved.includes('````mermaid\n' + code + '\n````'))

  editor.commands.setContent(saved, { contentType: 'markdown' })
  assert.equal(editor.getJSON().content[1].attrs.code, code)
  assert.equal(editor.getMarkdown(), saved)
})
