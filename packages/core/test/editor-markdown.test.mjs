import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import MarkdownCodeBlock from '../src/extensions/code-block/markdown.ts'
import MarkdownDiagram from '../src/extensions/diagram.ts'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownParagraph from '../src/extensions/paragraph.ts'
import { taskListExtensions } from '../src/extensions/task-list.ts'
import { textColorExtensions } from '../src/extensions/text-colors.ts'

function createEditor(t, content) {
  const editor = new Editor({
    element: null,
    extensions: [
      StarterKit.configure({ paragraph: false, codeBlock: false }),
      MarkdownParagraph, MarkdownCodeBlock, MarkdownDiagram, ...textColorExtensions, ...taskListExtensions, EditorMarkdown,
    ],
    content,
    contentType: 'markdown',
  })
  t.after(() => editor.destroy())
  return editor
}

function editAndReopenBlock(t, source) {
  const editor = createEditor(t, ['A', source, 'B'].join('\n\n'))
  assert.equal(editor.state.doc.childCount, 3, source)
  editor.view.dispatch(editor.state.tr.insertText('X', 1))
  const saved = editor.getMarkdown()
  const reopened = createEditor(t, saved)
  assert.deepEqual(reopened.getJSON(), editor.getJSON())
  const [first, block, last] = reopened.state.doc.content.content
  assert.equal(first.textContent, 'XA')
  assert.equal(last.textContent, 'B')
  return block
}

test('inline code can be applied and removed between Chinese characters without spaces', (t) => {
  const editor = createEditor(t, '关键词var是重要的知识')
  const selection = { from: 4, to: 7 }
  editor.chain().setTextSelection(selection).toggleCode().run()
  assert.equal(editor.getMarkdown(), '关键词`var`是重要的知识')

  const reopened = createEditor(t, editor.getMarkdown())
  assert.deepEqual(reopened.getJSON(), editor.getJSON())
  reopened.commands.setTextSelection(selection)
  assert.ok(reopened.isActive('code'))
  assert.ok(reopened.can().toggleCode())
  reopened.commands.toggleCode()
  assert.equal(reopened.getMarkdown(), '关键词var是重要的知识')
})

test('typing a closing backtick leaves subsequent Chinese text outside inline code', (t) => {
  const editor = createEditor(t, '关键词`var')
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
  editor.commands.selectTextblockEnd()
  const { from, to } = editor.state.selection
  assert.ok(editor.state.plugins.some(plugin => plugin.props.handleTextInput?.(editor.view, from, to, '`')))
  editor.view.dispatch(editor.state.tr.insertText('是重要的知识'))
  assert.equal(editor.getMarkdown(), '关键词`var`是重要的知识')
})

test('fenced code survives an unrelated edit with zero to three spaces before either fence', (t) => {
  for (const fence of ['```', '~~~']) {
    for (const indent of ['', ' ', '  ', '   ']) {
      const source = [fence + 'js', 'console.log(42)', '  // nested', fence].map(line => indent + line).join('\n')
      const block = editAndReopenBlock(t, source)
      assert.equal(block.type.name, 'codeBlock')
      assert.equal(block.attrs.language, 'js')
      assert.equal(block.textContent, 'console.log(42)\n  // nested')
    }
  }
})

test('saving preserves missing, explicit plain text and unknown fence labels', t => {
  for (const label of ['', 'plaintext', 'txt', 'Custom']) {
    const block = editAndReopenBlock(t, '```' + label + '\nconst n = 1\n```')
    assert.equal(block.attrs.language, label || null)
  }
})

test('fences remove only the available indentation on each line', (t) => {
  for (const fence of ['```', '~~~']) {
    const source = ['  ' + fence + 'python', ' if x:', '      print(42)', 'done()', '  ' + fence].join('\n')
    const block = editAndReopenBlock(t, source)
    assert.equal(block.textContent, 'if x:\n    print(42)\ndone()')
  }
})

test('ordered list fences preserve code indentation across repeated saves', (t) => {
  for (const [marker, fence] of [['1. ', '```'], ['10. ', '~~~']]) {
    const indent = ' '.repeat(marker.length)
    const source = [fence + 'python', 'if x:', '    print(42)', fence].map(line => indent + line).join('\n')
    const editor = createEditor(t, marker + '安装\n\n' + source + '\n' + indent + '1. 子项')
    for (let i = 0; i < 3; i++) {
      const item = editor.state.doc.firstChild.firstChild
      assert.equal(item.child(1).type.name, 'codeBlock')
      assert.equal(item.child(1).textContent, 'if x:\n    print(42)')
      assert.equal(item.child(2).textContent, '子项')
      editor.commands.setContent(editor.getMarkdown(), { contentType: 'markdown' })
    }
  }
})

test('four-space indented code keeps literal fences and has no language', (t) => {
  const block = editAndReopenBlock(t, '    ```js\n    console.log(42)\n    ```')
  assert.equal(block.type.name, 'codeBlock')
  assert.equal(block.attrs.language, null)
  assert.equal(block.textContent, '```js\nconsole.log(42)\n```')
})

test('a Markdown example can contain its own closing fence and more code', (t) => {
  const example = '```js\nconsole.log(42)\n   ```\nmore'
  const block = editAndReopenBlock(t, '````markdown\n' + example + '\n````')
  assert.equal(block.attrs.language, 'markdown')
  assert.equal(block.textContent, example)
})

test('tilde fences allow backticks in the info string', (t) => {
  const block = editAndReopenBlock(t, '~~~~js `example`\n~~~\n~~~~')
  assert.equal(block.attrs.language, 'js `example`')
  assert.equal(block.textContent, '~~~')
})

test('empty fences and Mermaid diagrams remain distinct from ordinary code', (t) => {
  const empty = editAndReopenBlock(t, '  ~~~js\n  ~~~')
  assert.equal(empty.type.name, 'codeBlock')
  assert.equal(empty.attrs.language, 'js')
  assert.equal(empty.textContent, '')

  const diagram = editAndReopenBlock(t, '  ```Mermaid\n  graph LR\n  ```')
  assert.equal(diagram.type.name, 'diagram')
  assert.equal(diagram.attrs.code, 'graph LR')
})

test('task checks persist when Markdown is regenerated and reopened', (t) => {
  const editor = createEditor(t, '- [ ] 待完成\n- [x] 已完成')
  const initialList = editor.state.doc.firstChild
  assert.equal(initialList.type.name, 'taskList')
  assert.deepEqual(initialList.content.content.map(item => item.attrs.checked), [false, true])

  editor.commands.setTextSelection(3)
  assert.equal(editor.commands.updateAttributes('taskItem', { checked: true }), true)
  const saved = editor.getMarkdown()
  assert.equal(saved, '- [x] 待完成\n- [x] 已完成')
  assert.deepEqual(createEditor(t, saved).getJSON(), editor.getJSON())
})

test('empty task markers survive reopening while examples in code remain literal', (t) => {
  const editor = createEditor(t, '    - [x] 缩进代码\n\n- [x]\n- [ ]\n\n```less\n- [ ] 围栏代码\n```')
  const [indented, tasks, fenced] = editor.state.doc.content.content
  assert.equal(indented.type.name, 'codeBlock')
  assert.equal(indented.textContent, '- [x] 缩进代码')
  assert.equal(tasks.type.name, 'taskList')
  assert.deepEqual(tasks.content.content.map(item => item.attrs.checked), [true, false])
  assert.equal(fenced.type.name, 'codeBlock')
  assert.equal(fenced.textContent, '- [ ] 围栏代码')
  assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
})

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

test('text and background colors round-trip and can be cleared independently', (t) => {
  const editor = createEditor(t, '之前（重点）之后')
  editor.chain()
    .setTextSelection({ from: 3, to: 7 })
    .setColor('#b91c1c')
    .setTextSelection({ from: 4, to: 8 })
    .setHighlight({ color: '#fef3c7' })
    .run()

  const markdown = editor.getMarkdown()
  assert.match(markdown, /<span style="color: #b91c1c">/)
  assert.match(markdown, /<mark style="background-color: #fef3c7; color: inherit">/)

  const reopened = createEditor(t, markdown)
  assert.deepEqual(reopened.getJSON(), editor.getJSON())
  assert.equal(reopened.getMarkdown(), markdown)

  reopened.chain().setTextSelection({ from: 3, to: 7 }).unsetColor().run()
  assert.equal(reopened.getMarkdown(), '之前（<mark style="background-color: #fef3c7; color: inherit">重点）之</mark>后')

  editor.commands.unsetHighlight()
  assert.equal(editor.getMarkdown(), '之前<span style="color: #b91c1c">（重点）</span>之后')
})

test('manually authored colors retain nested Markdown when reopened', (t) => {
  const source = '之前<span style="color: #f00; background-color: #aaf">**（粗体）**，和'
    + '<mark style="background-color: #def; color: inherit">[链接](https://example.com)</mark></span>之后'
  const editor = createEditor(t, source)
  assert.equal(editor.getText(), '之前（粗体），和链接之后')

  const [{ content }] = editor.getJSON().content
  const bold = content.find(({ text }) => text === '（粗体）')
  const link = content.find(({ text }) => text === '链接')
  assert.deepEqual(bold.marks.map(({ type }) => type).sort(), ['bold', 'highlight', 'textStyle'])
  assert.deepEqual(link.marks.map(({ type }) => type).sort(), ['highlight', 'link', 'textStyle'])
  assert.equal(bold.marks.find(({ type }) => type === 'textStyle').attrs.color, '#f00')
  assert.equal(bold.marks.find(({ type }) => type === 'highlight').attrs.color, '#aaf')
  assert.equal(link.marks.find(({ type }) => type === 'textStyle').attrs.color, '#f00')
  assert.equal(link.marks.find(({ type }) => type === 'highlight').attrs.color, '#def')

  const saved = editor.getMarkdown()
  const reopened = createEditor(t, saved)
  assert.deepEqual(reopened.getJSON(), editor.getJSON())
  assert.equal(reopened.getMarkdown(), saved)
})

test('background color survives on leading and trailing spaces', (t) => {
  const editor = createEditor(t, 'A <mark style="background-color: #abc">  重点  </mark> B')
  const [{ content }] = editor.getJSON().content
  assert.equal(content[1].text, '  重点  ')
  assert.equal(content[1].marks[0].type, 'highlight')
  assert.equal(content[1].marks[0].attrs.color, '#abc')

  const saved = editor.getMarkdown()
  const reopened = createEditor(t, saved)
  assert.deepEqual(reopened.getJSON(), editor.getJSON())
  assert.equal(reopened.getMarkdown(), saved)
})

test('literal double equals remain ordinary text', (t) => {
  const source = '保留 ==原样== 和已有文本'
  const editor = createEditor(t, source)
  assert.deepEqual(editor.getJSON().content[0].content, [{ type: 'text', text: source }])
  assert.equal(editor.getMarkdown(), source)
})

test('cleared formatting leaves literal Markdown block markers as paragraph text', (t) => {
  const editor = createEditor(t, '正文')

  for (const text of ['# heading', '- bullet', '+ bullet', '1. numbered', '1) numbered', '---']) {
    editor.commands.setContent(`**${text}**`, { contentType: 'markdown' })
    editor.chain().selectAll().unsetAllMarks().run()
    editor.commands.setContent(editor.getMarkdown(), { contentType: 'markdown' })
    assert.deepEqual(editor.getJSON().content, [{ type: 'paragraph', content: [{ type: 'text', text }] }])
  }
})

test('invalid styles cannot add HTML attributes to Markdown output', (t) => {
  const editor = createEditor(t, '重点')
  const invalidColor = 'red" data-extra="unexpected'
  editor.chain().setTextSelection({ from: 1, to: 3 }).setColor(invalidColor).setHighlight({ color: invalidColor }).run()

  assert.equal(editor.getMarkdown(), '重点')
})
