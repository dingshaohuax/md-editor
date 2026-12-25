import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import InlineMath, { canUseInlineMath } from '../src/extensions/inline-math.ts'
import BlockMath from '../src/extensions/math-block/index.ts'
import { typeText } from './helpers/typing.mjs'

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

function createTypingEditor(t, source = '正文') {
  const editor = createEditor(t, source)
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
  editor.commands.selectTextblockEnd()
  return editor
}

test('a closing dollar or a fallback space converts only the inline formula and leaves the caret after it', t => {
  const latex = String.raw`\frac{x_1}{2} + \text{\$10}`
  for (const fallback of [false, true]) {
    const editor = createTypingEditor(t, '前后')
    editor.commands.setTextSelection(2)
    const source = '$' + latex + '$'
    if (fallback) {
      editor.view.dispatch(editor.state.tr.insertText(source))
      assert.ok(typeText(editor, ' '))
    } else {
      for (const char of source) typeText(editor, char)
    }
    const formula = editor.state.doc.firstChild.child(1)
    assert.equal(formula.type.name, 'inlineMath')
    assert.equal(formula.attrs.latex, latex)
    assert.equal(editor.state.selection.from, 3)
    assert.equal(editor.getMarkdown(), '前' + source + '后')
    typeText(editor, ' ')
    typeText(editor, '继续')
    assert.equal(editor.getMarkdown(), '前' + source + ' 继续后')
    assertRoundTrip(t, editor)
  }
})

test('typing math preserves prices, escaped dollars, code and literal double dollars in prose', t => {
  for (const text of ['价格 $10 至 $20，$30-$40', '正文$$x$$', String.raw`转义 \$xx$`, '$ x$', '$x $']) {
    const editor = createTypingEditor(t)
    for (const char of text + ' ') typeText(editor, char)
    assert.equal(editor.state.doc.firstChild.textContent, '正文' + text + ' ')
  }
  const editor = createTypingEditor(t)
  for (const char of '价格$20，$x$$y$2') typeText(editor, char)
  const [prose, x, y, count] = editor.state.doc.firstChild.content.content
  assert.equal(prose.text, '正文价格$20，')
  assert.equal(x.attrs.latex, 'x')
  assert.equal(y.attrs.latex, 'y')
  assert.equal(count.text, '2')
  assertRoundTrip(t, editor)

  const code = createTypingEditor(t)
  for (const char of '`示例 $xx$ 和 **语法**`') typeText(code, char)
  assert.equal(code.getMarkdown(), '正文`示例 $xx$ 和 **语法**`')
  const block = createTypingEditor(t, '```latex\n$xx$\n```')
  assert.equal(typeText(block, ' '), false)
})

test('inline math keeps Markdown punctuation in the LaTeX source', t => {
  for (const latex of ['a*b*c', '2*3*4', '2.5*3*4', '2 * 3 * 4', '2+A', '1/X', '2(x+1)', '2(x *y*)', 'x_1+y_2', 'x + *y* + z', 'x + [y](z)']) {
    const editor = createTypingEditor(t)
    for (const char of '$' + latex + '$') typeText(editor, char)
    assert.equal(editor.state.doc.firstChild.lastChild.attrs.latex, latex)
  }
})

test('a price in prose does not suppress later formatting shortcuts', t => {
  for (const price of ['$10元', '$2.50，', '$10 ', '$10-20 ', '$5/month, ', '$10（折后） ', '$10(折后) ', '$10 / 月 ', '$HOME ', '$HOME 后面 ', '$name 后面 ']) {
    const editor = createTypingEditor(t)
    for (const char of price + '**重点**') typeText(editor, char)
    assert.equal(editor.state.doc.firstChild.lastChild.marks[0].type.name, 'bold')
  }
})

test('prices, shell variables and dollar signs in URLs stay literal while typing', t => {
  for (const source of ['总计$10（原价$20）', '成本$20/件，现价$15/件', '$10/$20', '$10+$20', 'US$5 / US$8',
    '$80(原价$100)', '总计$10.00 (原价$20)', '$10 / 月，$20 / 年',
    '$HOME/bin:$PATH', '${HOME}/bin:${PATH}', '$HOME/$PATH', 'https://example.org/$app$/', '价格$10USD/$20USD']) {
    const editor = createTypingEditor(t)
    for (const char of source + ' ') typeText(editor, char)
    assert.equal(editor.state.doc.firstChild.textContent, '正文' + source + ' ', source)
  }
})

test('a standalone double dollar formula converts to a block with an editable paragraph after it', t => {
  for (const fallback of [false, true]) {
    const editor = createTypingEditor(t)
    editor.commands.selectAll()
    editor.commands.deleteSelection()
    const source = '$$a*b*c$$'
    if (fallback) {
      editor.view.dispatch(editor.state.tr.insertText(source))
      assert.ok(typeText(editor, ' '))
    } else {
      for (const char of source) typeText(editor, char)
    }
    assert.equal(editor.state.doc.firstChild.type.name, 'blockMath')
    assert.equal(editor.state.doc.firstChild.attrs.latex, 'a*b*c')
    typeText(editor, '下一段')
    assert.equal(editor.getMarkdown(), '$$\na*b*c\n$$\n\n下一段')
    assertRoundTrip(t, editor)
  }
})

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
