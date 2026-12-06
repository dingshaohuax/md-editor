import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownMathBlock from '../src/extensions/math-block/index.ts'

function createEditor(t, content) {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit, MarkdownMathBlock, EditorMarkdown],
    content,
    contentType: 'markdown',
  })
  t.after(() => editor.destroy())
  return editor
}

test('a multiline formula retains its LaTeX when saved and reopened', (t) => {
  const latex = String.raw`\begin{aligned}
  a &= \frac{1}{2} \\
  b &= \sqrt{a} \\
  c &= \text{\$100}
\end{aligned}`
  const markdown = ['公式说明', `$$\n${latex}\n$$`, '下一段'].join('\n\n')
  const editor = createEditor(t, markdown)

  const original = editor.getJSON()
  assert.deepEqual(original.content.map(({ type }) => type), ['paragraph', 'blockMath', 'paragraph'])
  assert.equal(original.content[1].attrs.latex, latex)
  assert.equal(editor.getMarkdown(), markdown)

  editor.commands.setContent(editor.getMarkdown(), { contentType: 'markdown' })
  assert.deepEqual(editor.getJSON(), original)
})

test('a compact formula on its own line is saved as a multiline block', (t) => {
  const editor = createEditor(t, '说明\n\n$$x^2$$\n\n下一段')

  const blocks = editor.getJSON().content
  assert.deepEqual(blocks.map(({ type }) => type), ['paragraph', 'blockMath', 'paragraph'])
  assert.equal(blocks[1].attrs.latex, 'x^2')
  assert.equal(editor.getMarkdown(), '说明\n\n$$\nx^2\n$$\n\n下一段')
})

test('formula commands insert and update the LaTeX persisted in Markdown', (t) => {
  const editor = createEditor(t, '说明')
  const pos = editor.state.doc.firstChild.nodeSize
  const initial = String.raw`x = \frac{1}{2}`
  const updated = String.raw`x = \sqrt{2}`

  assert.equal(editor.commands.insertBlockMath({ pos, latex: initial }), true)
  assert.equal(editor.state.doc.nodeAt(pos).attrs.latex, initial)
  assert.equal(editor.commands.updateBlockMath({ pos, latex: updated }), true)

  const saved = editor.getMarkdown()
  assert.equal(saved, `说明\n\n$$\n${updated}\n$$`)
  const reopened = createEditor(t, saved)
  assert.equal(reopened.state.doc.nodeAt(pos).type.name, 'blockMath')
  assert.equal(reopened.state.doc.nodeAt(pos).attrs.latex, updated)
})

test('inline dollar signs and LaTeX inside code fences stay literal', (t) => {
  const prose = '价格从 $10 变成 $20，文中有字面量 $$x$$。'
  const code = String.raw`$$
\frac{a}{b}
$$`
  const markdown = `${prose}\n\n\`\`\`latex\n${code}\n\`\`\``
  const editor = createEditor(t, markdown)

  const blocks = editor.getJSON().content
  assert.deepEqual(blocks.map(({ type }) => type), ['paragraph', 'codeBlock'])
  assert.equal(blocks[0].content[0].text, prose)
  assert.equal(blocks[1].attrs.language, 'latex')
  assert.equal(blocks[1].content[0].text, code)
  assert.equal(editor.getMarkdown(), markdown)
})
