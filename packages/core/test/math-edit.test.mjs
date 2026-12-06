import assert from 'node:assert/strict'
import { test } from 'node:test'
import { history } from '@tiptap/pm/history'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownInlineMath from '../src/extensions/inline-math.ts'
import MarkdownMathBlock from '../src/extensions/math-block/index.ts'
import { applyMathEdit, canPlaceMath } from '../src/extensions/math-edit.ts'

function createEditor(t, content) {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit, MarkdownInlineMath, MarkdownMathBlock, EditorMarkdown],
    content,
    contentType: 'markdown',
  })
  editor.registerPlugin(history())
  t.after(() => editor.destroy())
  return editor
}

function apply(editor, from, to, kind, latex) {
  const transaction = editor.state.tr
  assert.equal(applyMathEdit(transaction, { from, to }, kind, latex), true)
  editor.view.dispatch(transaction)
}

test('converting inline math splits the paragraph without discarding text or marks and can be undone', (t) => {
  const source = '**已知** $x^2$，求 *面积*。'
  const editor = createEditor(t, source)
  const original = editor.getJSON()
  let position
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'inlineMath') position = pos
  })
  assert.ok(position)

  apply(editor, position, position + 1, 'block', 'x^2')

  assert.deepEqual(editor.getJSON().content.map((node) => node.type), ['paragraph', 'blockMath', 'paragraph'])
  assert.equal(editor.state.doc.firstChild.textContent, '已知 ')
  assert.equal(editor.getMarkdown(), '**已知** \n\n$$\nx^2\n$$\n\n，求 *面积*。')
  assert.equal(editor.commands.undo(), true)
  assert.deepEqual(editor.getJSON(), original)
})

test('converting a block formula inserts an inline node in a paragraph at the same location', (t) => {
  const editor = createEditor(t, '前一段\n\n$$\nx^2\n$$\n\n后一段')
  const original = editor.getJSON()
  const position = editor.state.doc.firstChild.nodeSize

  apply(editor, position, position + 1, 'inline', 'x^2')

  const markdown = '前一段\n\n$x^2$\n\n后一段'
  assert.equal(editor.getMarkdown(), markdown)
  assert.equal(editor.state.doc.nodeAt(position + 1).type.name, 'inlineMath')
  assert.equal(editor.commands.undo(), true)
  assert.deepEqual(editor.getJSON(), original)
  editor.commands.setContent(markdown, { contentType: 'markdown' })
  assert.equal(editor.state.doc.nodeAt(position + 1).type.name, 'inlineMath')
})

test('insert at the exact text cursor and only allow formula placements supported by the document', (t) => {
  const editor = createEditor(t, '前文后文\n\n```\ncode\n```')
  const position = 3
  const code = editor.state.doc.firstChild.nodeSize + 1
  assert.equal(canPlaceMath(editor.state.doc, { from: code, to: code }, 'inline'), false)

  apply(editor, position, position, 'inline', String.raw`\frac{1}{2}`)
  assert.equal(editor.state.doc.nodeAt(position).type.name, 'inlineMath')
  assert.equal(editor.state.doc.firstChild.textContent, '前文后文')
  assert.equal(editor.getMarkdown(), '前文$\\frac{1}{2}$后文\n\n```\ncode\n```')
})
