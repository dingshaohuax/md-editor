import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import InlineMath, { canUseInlineMath } from '../src/extensions/inline-math.ts'
import BlockMath from '../src/extensions/math-block/index.ts'

function createEditor(t, content, contentType = 'markdown') {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit, InlineMath, BlockMath, EditorMarkdown],
    content,
    contentType,
  })
  t.after(() => editor.destroy())
  return editor
}

function assertRoundTrip(t, editor) {
  const markdown = editor.getMarkdown()
  assert.equal(editor.markdown.serialize(editor.getJSON()), markdown)
  const reopened = createEditor(t, markdown)
  assert.deepEqual(reopened.getJSON(), editor.getJSON())
  assert.equal(reopened.getMarkdown(), markdown)
}

test('inline and block formulas retain LaTeX, including escaped dollars', (t) => {
  const latex = String.raw`\frac{x_1}{2} + \text{\$10}`
  const markdown = `由公式 $${latex}$ 可得：\n\n$$\nx = 1\n$$`
  const editor = createEditor(t, markdown)
  const [paragraph, formulaBlock] = editor.getJSON().content

  assert.deepEqual(paragraph.content.map(({ type }) => type), ['text', 'inlineMath', 'text'])
  assert.equal(paragraph.content[1].attrs.latex, latex)
  assert.equal(formulaBlock.type, 'blockMath')
  assert.equal(editor.getMarkdown(), markdown)
  assertRoundTrip(t, editor)
})

test('currency, double dollars, escaped delimiters, and code stay literal', (t) => {
  const currency = '价格从 $10 变成 $20，正文里的 $$示例$$ 仍是文字。'
  const escaped = String.raw`字面量 \$x\$ 和未闭合的 $y。`
  const code = '`$x$`'
  const editor = createEditor(t, [currency, escaped, code].join('\n\n'))
  const [prose, literal, codeParagraph] = editor.getJSON().content

  assert.deepEqual(prose.content, [{ type: 'text', text: currency }])
  assert.deepEqual(literal.content, [{ type: 'text', text: '字面量 $x$ 和未闭合的 $y。' }])
  assert.deepEqual(codeParagraph.content, [{ type: 'text', marks: [{ type: 'code' }], text: '$x$' }])
  assertRoundTrip(t, editor)
})

test('a formula next to a price is recognized at its own delimiters', (t) => {
  const editor = createEditor(t, '价格是 $10 或 $20，$x$ 是变量。')
  const [{ content }] = editor.getJSON().content

  assert.deepEqual(content.map(({ type }) => type), ['text', 'inlineMath', 'text'])
  assert.equal(content[0].text, '价格是 $10 或 $20，')
  assert.equal(content[1].attrs.latex, 'x')
  assertRoundTrip(t, editor)
})

test('escaped double dollars on their own line stay a paragraph', (t) => {
  const markdown = '\\$\\$x\\$\\$'
  const editor = createEditor(t, markdown)

  assert.deepEqual(editor.getJSON().content, [{ type: 'paragraph', content: [{ type: 'text', text: '$$x$$' }] }])
  assert.equal(editor.getMarkdown(), markdown)
  assertRoundTrip(t, editor)
})

test('adjacent formulas and text starting with a digit survive reopening', (t) => {
  const editor = createEditor(t, {
    type: 'doc',
    content: [{
      type: 'paragraph',
      content: [
        { type: 'text', text: '$' },
        { type: 'inlineMath', attrs: { latex: 'x' } },
        { type: 'inlineMath', attrs: { latex: 'y' } },
        { type: 'text', text: '2 倍' },
      ],
    }],
  }, 'json')

  assertRoundTrip(t, editor)
})

test('inline math commands reject LaTeX that cannot be fenced safely', (t) => {
  const editor = createEditor(t, '变量')
  const pos = 2
  const latex = String.raw`\text{\$5}`

  assert.ok(canUseInlineMath(latex))
  assert.ok(!canUseInlineMath('x\ny'))
  assert.ok(!canUseInlineMath(String.raw`\verb|$|`))
  assert.ok(!canUseInlineMath('x\\'))
  assert.equal(editor.commands.insertInlineMath({ pos, latex: 'x$y' }), false)
  assert.equal(editor.commands.insertInlineMath({ pos, latex }), true)
  assert.equal(editor.commands.updateInlineMath({ pos, latex: 'x\ny' }), false)
  assert.equal(editor.commands.updateInlineMath({ pos, latex: 'y' }), true)
  assert.equal(editor.state.doc.nodeAt(pos).attrs.latex, 'y')
  assertRoundTrip(t, editor)
})
