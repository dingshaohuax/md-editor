import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import MarkdownCodeBlock from '../src/extensions/code-block/markdown.ts'
import MarkdownDiagram from '../src/extensions/diagram.ts'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownLink from '../src/extensions/link.ts'
import MarkdownParagraph from '../src/extensions/paragraph.ts'
import { taskListExtensions } from '../src/extensions/task-list.ts'
import { textColorExtensions } from '../src/extensions/text-colors.ts'
import { typeText } from './helpers/typing.mjs'

function createEditor(t, content) {
  const editor = new Editor({
    element: null,
    extensions: [
      StarterKit.configure({ paragraph: false, codeBlock: false, link: false }),
      MarkdownParagraph, MarkdownCodeBlock, MarkdownDiagram, MarkdownLink, ...textColorExtensions, ...taskListExtensions, EditorMarkdown,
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

function createTypingEditor(t, content) {
  const editor = createEditor(t, content)
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
  editor.commands.selectTextblockEnd()
  return editor
}

test('typing a closing backtick leaves subsequent Chinese text outside inline code', (t) => {
  const editor = createTypingEditor(t, '关键词`var')
  assert.ok(typeText(editor, '`'))
  assert.equal(editor.getText(), '关键词var')
  editor.view.dispatch(editor.state.tr.insertText('是重要的知识'))
  assert.equal(editor.getMarkdown(), '关键词`var`是重要的知识')
})

test('a space used to convert missed backticks is consumed', t => {
  const editor = createTypingEditor(t, '前后')
  editor.commands.setTextSelection(2)
  editor.view.dispatch(editor.state.tr.insertText('`xx`'))
  assert.ok(typeText(editor, ' '))
  assert.equal(editor.getText(), '前xx后')
  typeText(editor, '文')
  assert.equal(editor.getMarkdown(), '前`xx`文后')
})

for (const [source, marks] of [
  ['**字**', ['bold']], ['__字__', ['bold']],
  ['*字*', ['italic']], ['_字_', ['italic']],
  ['***字***', ['bold', 'italic']], ['___字___', ['bold', 'italic']],
  ['~~字~~', ['strike']], ['==字==', ['highlight']], ['<u>字</u>', ['underline']],
  ['`字`', ['code']], ['[字](./guide "标题")', ['link']],
]) {
  test(`${source} converts on closing or on a fallback space and keeps later spaces`, t => {
    for (const fallback of [false, true]) {
      const editor = createTypingEditor(t, '前后')
      editor.commands.setTextSelection(2)
      if (fallback) {
        editor.view.dispatch(editor.state.tr.insertText(source))
        assert.ok(typeText(editor, ' '))
      } else {
        for (const char of source) typeText(editor, char)
      }
      assert.equal(editor.getText(), '前字后')
      const span = editor.state.doc.firstChild.child(1)
      assert.deepEqual(span.marks.map(mark => mark.type.name).sort(), marks)
      if (marks.includes('link')) {
        assert.equal(span.marks[0].attrs.href, './guide')
        assert.equal(span.marks[0].attrs.title, '标题')
      }
      typeText(editor, ' ')
      typeText(editor, '继续')
      assert.equal(editor.getText(), '前字 继续后')
      assert.equal(editor.state.doc.firstChild.child(2).text, ' 继续后')
    }
  })
}

test('angle-bracket web and email links convert on closing or a fallback space', t => {
  for (const [label, href] of [['https://example.org', 'https://example.org'], ['info@example.org', 'mailto:info@example.org']]) {
    for (const fallback of [false, true]) {
      const editor = createTypingEditor(t, '联系')
      const source = '<' + label + '>'
      if (fallback) {
        editor.view.dispatch(editor.state.tr.insertText(source))
        assert.ok(typeText(editor, ' '))
      } else {
        for (const char of source) typeText(editor, char)
      }
      assert.equal(editor.state.doc.firstChild.lastChild.marks[0].attrs.href, href)
      typeText(editor, ' ')
      assert.equal(editor.getText(), '联系' + label + ' ')
      assert.equal(editor.state.doc.firstChild.lastChild.marks.length, 0)
    }
  }
})

test('space conversion preserves existing formatting inside the delimiters', t => {
  const editor = createTypingEditor(t, '正文')
  editor.view.dispatch(editor.state.tr.insertText('**前中后**'))
  editor.view.dispatch(editor.state.tr.addMark(6, 7, editor.schema.marks.italic.create()))
  assert.ok(typeText(editor, ' '))
  assert.equal(editor.getMarkdown(), '正文**前*中*后**')
})

for (const [stars, marks] of [['*', ['italic']], ['**', ['bold']], ['***', ['bold', 'italic']]]) {
  test(`${stars} labels next to text survive typing, space conversion and Markdown import`, t => {
    const body = '自定义终端提示符。'
    for (const delimiter of [stars, '_'.repeat(stars.length)]) {
      const label = delimiter + '主题美化：' + delimiter
      const imported = createEditor(t, label + body)
      assert.equal(imported.getText(), '主题美化：' + body)
      assert.deepEqual(imported.state.doc.firstChild.firstChild.marks.map(mark => mark.type.name).sort(), marks)
      for (const fallback of [false, true]) {
        const editor = createTypingEditor(t, body)
        editor.commands.setTextSelection(1)
        if (fallback) {
          editor.view.dispatch(editor.state.tr.insertText(label))
          assert.ok(typeText(editor, ' '))
        } else {
          for (const char of label) typeText(editor, char)
        }
        assert.deepEqual(editor.getJSON(), imported.getJSON())
        assert.equal(editor.getMarkdown(), stars + '主题美化：' + stars + body)
        editor.commands.setContent(editor.getMarkdown(), { contentType: 'markdown' })
        assert.deepEqual(editor.getJSON(), imported.getJSON())
      }
    }
  })

  test(`${stars} applied to a selection ending in a symbol survives reloading`, t => {
    for (const [title, body] of [['价格￥', '100'], ['进度✅', '完成'], ['发布🚀', 'Ready']]) {
      const editor = createEditor(t, title + body)
      editor.commands.setTextSelection({ from: 1, to: title.length + 1 })
      for (const mark of marks) editor.commands.setMark(mark)
      assert.equal(editor.getMarkdown(), stars + title + stars + body)
      assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
    }
  })
}

test('a bold label closes before the next word without consuming later emphasis', t => {
  const editor = createEditor(t, '**主题:**终端**样式**，**颜色（默认）**蓝色')
  const children = editor.state.doc.firstChild.children
  assert.deepEqual(children.map(node => [node.text, node.marks.map(mark => mark.type.name)]), [
    ['主题:', ['bold']], ['终端', []], ['样式', ['bold']], ['，', []], ['颜色（默认）', ['bold']], ['蓝色', []],
  ])
  assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
})

test('punctuation around nested emphasis does not close the wrong mark', t => {
  for (const source of ['*前：**中**，后*', '**前：*中*，后**', '**前*中*后：**正文']) {
    const editor = createEditor(t, source)
    assert.equal(editor.getText(), source.replaceAll('*', ''))
    assert.equal(editor.getMarkdown(), source)
    assert.equal(editor.state.doc.firstChild.child(1).marks.length, 2)
  }
})

test('escaped emphasis, internal spaces, identifiers, operators and code remain literal', t => {
  for (const source of ['\\*\\*主题：\\*\\*正文', '*主题： *正文', '**主题： **正文', '***主题： ***正文',
    '**主题：*正文', '***主题：**正文', '__主题：_正文', '___主题：__正文', '**主题：__正文',
    'some_field_name', 'var_name:_value', 'x**2+**y', '2*3+*4', '`**主题：**正文`']) {
    const editor = createEditor(t, source)
    assert.equal(editor.getText(), source.replaceAll('\\', '').replaceAll('`', ''))
    assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
  }
})

test('operators and identifiers in ordinary text do not start formatting', t => {
  for (const source of ['2*3*4=24', 'x**2+y**2', 'a==b==c', 'some_field_name', 'obj.a*b*c']) {
    const editor = createTypingEditor(t, '计算')
    for (const char of source + ' ') typeText(editor, char)
    assert.equal(editor.getText(), '计算' + source + ' ')
  }
})

test('emphasis with ambiguous punctuation next to Chinese words stays literal after reopening', t => {
  for (const source of ['**（重点）**', '*小结：*', '__“标题”__']) {
    const editor = createTypingEditor(t, '之前')
    for (const char of source + '之后') typeText(editor, char)
    assert.equal(editor.getText(), '之前' + source + '之后')
    assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
  }
})

test('URLs keep characters that also delimit Markdown, including inside explicit links', t => {
  for (const url of ['https://example.org/x/~~name~~/y', 'https://example.org/x?query=a==b==c', 'https://example.org/__id__/*/a/*/b']) {
    for (const source of [url, '[说明](' + url + ')', '<' + url + '>']) {
      const editor = createTypingEditor(t, '地址 ')
      for (const char of source + ' ') typeText(editor, char)
      const link = editor.state.doc.firstChild.child(1)
      assert.equal(link.marks[0]?.attrs.href, url, source)
      assert.equal(link.text, source[0] === '[' ? '说明' : url)
    }
  }
})

test('undoing the space conversion restores the literal inline code', t => {
  const editor = createTypingEditor(t, '正文')
  editor.view.dispatch(editor.state.tr.insertText('`xx`'))
  assert.ok(typeText(editor, ' '))
  assert.ok(editor.commands.undo())
  assert.equal(editor.getText(), '正文`xx` ')
})

test('Tab and Enter keep their default behavior after literal backticks', t => {
  const editor = createTypingEditor(t, '正文')
  editor.view.dispatch(editor.state.tr.insertText('`xx`'))
  const press = key => editor.state.plugins.some(plugin => plugin.props.handleKeyDown?.(editor.view, { key }))
  assert.equal(press('Tab'), false)
  assert.ok(press('Enter'))
  assert.equal(editor.state.doc.firstChild.textContent, '正文`xx`')
  assert.equal(editor.state.doc.childCount, 2)
})

test('spaces leave incomplete, escaped or unrelated syntax and code blocks alone', t => {
  for (const text of ['`xx', '\\`xx`', '``xx`', '**未完*', '__未完_', '~~未完~', '\\**字**', '\\*字*',
    '\\~~字~~', 'a_b_c', '==未完=', '\\==原样==', '===字===', '![字](./image.png)', '[字](javascript:invalid)']) {
    const editor = createTypingEditor(t, '正文')
    editor.view.dispatch(editor.state.tr.insertText(text))
    assert.equal(typeText(editor, ' '), false, text)
    assert.equal(editor.getText(), '正文' + text + ' ')
  }
  for (const text of ['`xx`', '**字**', '_字_', '~~字~~', '==字==']) {
    assert.equal(typeText(createTypingEditor(t, '```js\n' + text + '\n```'), ' '), false)
  }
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

test('typed highlights round-trip using the existing mark tag', t => {
  const editor = createTypingEditor(t, '之前')
  for (const char of '==xx==之后') typeText(editor, char)
  assert.equal(editor.getMarkdown(), '之前<mark>xx</mark>之后')
  assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
})

test('literal double equals in loaded Markdown remain ordinary text', (t) => {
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
