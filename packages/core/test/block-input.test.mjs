import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { createVizelTableExtensions } from '@vizel/core'
import MarkdownCodeBlock from '../src/extensions/code-block/markdown.ts'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownImage from '../src/extensions/image.ts'
import InlineMath from '../src/extensions/inline-math.ts'
import MarkdownLink from '../src/extensions/link.ts'
import BlockMath from '../src/extensions/math-block/index.ts'
import MarkdownParagraph from '../src/extensions/paragraph.ts'
import { taskListExtensions } from '../src/extensions/task-list.ts'
import { typeText } from './helpers/typing.mjs'

function createEditor(t, content = { type: 'doc', content: [{ type: 'paragraph' }] }) {
  const editor = new Editor({
    element: null,
    extensions: [
      StarterKit.configure({ paragraph: false, codeBlock: false, link: false }),
      MarkdownParagraph, MarkdownCodeBlock, MarkdownLink, MarkdownImage, InlineMath, BlockMath,
      ...createVizelTableExtensions({ controls: false }), ...taskListExtensions, EditorMarkdown,
    ],
    content,
    contentType: 'markdown',
  })
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
  t.after(() => editor.destroy())
  return editor
}

function enterMarker(editor, marker, fallback, trigger = ' ') {
  if (fallback) {
    editor.view.dispatch(editor.state.tr.insertText(marker))
  } else {
    for (const char of marker) typeText(editor, char)
  }
  if (trigger === 'Enter') {
    assert.ok(editor.state.plugins.some(plugin => plugin.props.handleKeyDown?.(editor.view, { key: 'Enter' })))
  } else {
    assert.ok(typeText(editor, trigger))
  }
}

for (const fallback of [false, true]) {
  const mode = fallback ? 'existing marker' : 'typed marker'

  test(`ordered list starts at the specified number and joins only consecutive items (${mode})`, t => {
    for (const start of [4, 7]) {
      const editor = createEditor(t, '3. 三\n\n正文')
      editor.commands.setTextSelection(editor.state.doc.firstChild.nodeSize + 1)
      enterMarker(editor, start + ')', fallback)
      const first = editor.state.doc.firstChild
      assert.equal(first.attrs.start, 3)
      assert.equal(first.childCount, start === 4 ? 2 : 1)
      const list = start === 4 ? first : editor.state.doc.child(1)
      assert.equal(list.type.name, 'orderedList')
      assert.equal(list.attrs.start, start === 4 ? 3 : start)
      assert.equal(list.lastChild.textContent, '正文')
    }
  })

  test(`code fences accept mixed-case language names, digits and punctuation (${mode})`, t => {
    for (const [fence, language] of [['```', 'c++'], ['~~~', 'C#'], ['```', 'json5'], ['~~~', 'objective-c']]) {
      for (const trigger of [' ', 'Enter']) {
        const editor = createEditor(t)
        enterMarker(editor, fence + language, fallback, trigger)
        const block = editor.state.doc.firstChild
        assert.equal(block.type.name, 'codeBlock', language)
        assert.equal(block.attrs.language, language)
        assert.equal(block.textContent, '')
      }
    }
  })

  test(`task markers consume the space and keep the check state (${mode})`, t => {
    for (const marker of ['- [ ]', '- [x]', '- [X]', '[X]', '[x]', '[ ]']) {
      const editor = createEditor(t)
      enterMarker(editor, marker, fallback)
      typeText(editor, '任务')
      const list = editor.state.doc.firstChild
      assert.equal(list.type.name, 'taskList', marker)
      assert.equal(list.firstChild.attrs.checked, /x/i.test(marker))
      assert.equal(list.firstChild.textContent, '任务')
    }
  })
}

test('a fallback space preserves existing links inside shortcut-like text', t => {
  for (const markdown of [
    '[$a](./first) [标题](./next)$',
    '\\$[链接](./contract)\\$',
    '\\$\\$用户[链接](./contract)价格\\$\\$',
    '\\`[链接](./contract)\\`',
    '\\!\\[图\\]([地址](./contract))',
    '\\[说明\\]([地址](./contract))',
    '&lt;https://[x](./contract).org&gt;',
  ]) {
    const editor = createEditor(t, markdown)
    editor.commands.selectTextblockEnd()
    assert.ok(editor.state.doc.rangeHasMark(0, editor.state.doc.content.size, editor.schema.marks.link), markdown)
    const expected = editor.state.tr.insertText(' ').doc
    typeText(editor, ' ')
    assert.ok(editor.state.doc.eq(expected), markdown)
  }
})

test('a space can recover a missed horizontal rule', t => {
  const editor = createEditor(t)
  enterMarker(editor, '---', true)
  assert.equal(editor.state.doc.firstChild.type.name, 'horizontalRule')
  typeText(editor, '继续')
  assert.equal(editor.state.doc.lastChild.textContent, '继续')
})

test('bracketed labels remain available for links and list markers only trigger at line start', t => {
  const editor = createEditor(t)
  for (const char of '[x](./guide)') typeText(editor, char)
  assert.equal(editor.state.doc.firstChild.firstChild.marks[0].attrs.href, './guide')
  for (const char of ' 1) - [X] ```c++ ') typeText(editor, char)
  assert.equal(editor.state.doc.firstChild.textContent, 'x 1) - [X] ```c++ ')
})

test('additional block shortcuts leave headings, tables and nested list structure intact', t => {
  for (const source of ['# A', '| H |\n| - |\n| A |', '- outer\n  - A', '- [ ] outer\n\n  A']) {
    for (const marker of ['---', '1)', '- [X]', '~~~c++', '$$x$$']) {
      const editor = createEditor(t, source)
      let start
      editor.state.doc.descendants((node, pos) => {
        if (node.text === 'A') start = pos
      })
      assert.ok(start, source)
      editor.view.dispatch(editor.state.tr.insertText(marker, start, start + 1))
      editor.commands.setTextSelection(start + marker.length)
      const expected = editor.state.tr.insertText(' ').doc
      typeText(editor, ' ')
      assert.ok(editor.state.doc.eq(expected), source + ' ' + marker)
    }
  }
})

test('a fence or divider before rich content cannot remove marks, images or math', t => {
  const source = 'A **B** ![图](./a.png) $n$'
  for (const marker of ['~~~c++', '---', '$$x$$']) {
    const editor = createEditor(t, source)
    editor.view.dispatch(editor.state.tr.insertText(marker))
    const expected = editor.state.tr.insertText(' ').doc
    typeText(editor, ' ')
    assert.ok(editor.state.doc.eq(expected), marker)
  }
  const editor = createEditor(t, source)
  const original = editor.state.doc.firstChild
  enterMarker(editor, '~~~c++', false, 'Enter')
  assert.ok(editor.state.doc.lastChild.eq(original))
})

test('a block formula reuses only a blank paragraph and leaves the next paragraph untouched', t => {
  for (const empty of [false, true]) {
    const editor = createEditor(t, 'A\n\n**后段**')
    if (empty) editor.view.dispatch(editor.state.tr.insert(3, editor.schema.nodes.paragraph.create()))
    const original = editor.state.doc.lastChild
    editor.commands.setTextSelection({ from: 1, to: 2 })
    for (const char of '$$x$$继续') typeText(editor, char)
    assert.equal(editor.state.doc.firstChild.type.name, 'blockMath')
    assert.equal(editor.state.doc.childCount, 3)
    assert.equal(editor.state.doc.child(1).textContent, '继续')
    assert.ok(editor.state.doc.lastChild.eq(original))
  }
})

test('undo restores the full input for each additional block shortcut', t => {
  for (const marker of ['~~~c++', '1)', '- [X]', '---', '$$x$$']) {
    const editor = createEditor(t)
    editor.view.dispatch(editor.state.tr.insertText(marker))
    const expected = editor.state.tr.insertText(' ').doc
    assert.ok(typeText(editor, ' '), marker)
    assert.ok(editor.commands.undo(), marker)
    assert.ok(editor.state.doc.eq(expected), marker)
  }
})
