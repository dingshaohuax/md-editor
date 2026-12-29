import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Attachment } from '../src/extensions/attachment.ts'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownImage from '../src/extensions/image.ts'
import { inlineCaret, placeTextCaret } from '../src/extensions/inline-caret.ts'
import MarkdownLink from '../src/extensions/link.ts'
import { typeText } from './helpers/typing.mjs'

function createEditor(t, content) {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit.configure({ link: false }), MarkdownLink, MarkdownImage, Attachment, EditorMarkdown],
    content, contentType: 'markdown',
  })
  t.after(() => editor.destroy())
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
  return editor
}

function pointerView(editor, pos) {
  return {
    editable: true,
    get state() { return editor.state },
    dispatch: tr => editor.view.dispatch(tr),
    posAtCoords: () => ({ pos }),
    posAtDOM: () => 1,
    focus() { this.focused = true },
  }
}

for (const [name, source] of [['code', '`重点`'], ['link', '[重点](./guide)']]) {
  test(`pressing inside or outside either edge of ${name} sets the input marks on mouse down`, t => {
    const editor = createEditor(t, source + '你好')
    for (const [pos, inside, side] of [[1, false, 1], [1, true, -1], [3, true, 1], [3, false, -1]]) {
      const target = { closest: selector => inside && selector.includes(name === 'code' ? 'code' : 'a[href]') ? target : null }
      const event = { button: 0, detail: 1, target }
      assert.equal(inlineCaret.props.handleDOMEvents.mousedown(pointerView(editor, pos), event), false)
      assert.equal(editor.state.selection.from, pos)
      assert.equal(editor.isActive(name), inside)
      const [separator] = inlineCaret.props.decorations(editor.state).find()
      assert.equal(separator.from, pos)
      assert.equal(separator.spec.side, side)
      assert.equal(editor.getMarkdown(), source + '你好')
      const doc = editor.state.tr.insertText('新').doc
      const label = pos === 1 ? '新重点' : '重点新'
      const expected = inside ? source.replace('重点', label) : pos === 1 ? '新' + source : source + '新'
      assert.equal(editor.markdown.serialize(doc.toJSON()), expected + '你好')
    }
  })

  test(`arrow keys can leave and re-enter leading ${name} without changing the text`, t => {
    const editor = createEditor(t, source + '你好')
    const press = key => editor.state.plugins.some(plugin => plugin.props.handleKeyDown?.(editor.view, { key }))
    assert.ok(press('ArrowLeft'))
    assert.equal(editor.isActive(name), false)
    assert.equal(inlineCaret.props.handleKeyDown(editor.view, { key: 'ArrowLeft' }), false)
    assert.ok(press('ArrowRight'))
    assert.equal(editor.state.selection.from, 1)
    assert.equal(editor.getText(), '重点你好')
    typeText(editor, '新')
    assert.equal(editor.getMarkdown(), source.replace('重点', '新重点') + '你好')
  })

  test(`leaving a trailing ${name} never inserts a space`, t => {
    const editor = createEditor(t, source + '\n\n后')
    editor.commands.setTextSelection(3)
    const right = () => editor.state.plugins.some(plugin => plugin.props.handleKeyDown?.(editor.view, { key: 'ArrowRight' }))
    assert.ok(right())
    assert.equal(editor.state.selection.from, 3)
    assert.equal(editor.isActive(name), false)
    assert.ok(right())
    assert.equal(editor.state.selection.from, 5)
    assert.equal(editor.getMarkdown(), source + '\n\n后')
  })

  test(`a media or attachment margin next to ${name} accepts unmarked text`, t => {
    for (const file of ['![图](/lake.png)', '[资料](./file.md "attachment")']) {
      const editor = createEditor(t, source + file)
      const view = pointerView(editor, 3)
      placeTextCaret(view, 3)
      assert.ok(view.focused)
      typeText(editor, '新')
      assert.equal(editor.getMarkdown(), source + '新' + file)
    }
  })
}

test('the gap between code and a link belongs to neither mark', t => {
  for (const [first, last] of [['`甲`', '[乙](./b)'], ['[甲](./a)', '`乙`']]) {
    const editor = createEditor(t, first + last)
    editor.commands.setTextSelection(2)
    const move = key => inlineCaret.props.handleKeyDown(editor.view, { key })
    assert.ok(move('ArrowRight'))
    assert.deepEqual(editor.state.storedMarks, [])
    assert.deepEqual(inlineCaret.props.decorations(editor.state).find().map(d => d.spec.side), [-1, 1])
    assert.ok(move('ArrowRight'))
    assert.ok(editor.isActive(last.startsWith('[') ? 'link' : 'code'))
    assert.ok(move('ArrowLeft'))
    typeText(editor, '新')
    assert.equal(editor.getMarkdown(), first + '新' + last)
  }
})

test('ordinary formatting does not split a link or get cleared outside it', t => {
  const editor = createEditor(t, '[甲**乙**](./a)丙')
  editor.commands.setTextSelection(2)
  assert.equal(inlineCaret.props.decorations(editor.state), null)
  assert.equal(inlineCaret.props.handleKeyDown(editor.view, { key: 'ArrowRight' }), false)
  placeTextCaret(pointerView(editor, 3), 3)
  assert.ok(editor.isActive('bold'))
  assert.equal(editor.isActive('link'), false)
})

test('the caret respects hard breaks, ordinary inline boundaries and range selections', t => {
  const editor = createEditor(t, '文`中`  \n`下一行`')
  const left = options => inlineCaret.props.handleKeyDown(editor.view, { key: 'ArrowLeft', ...options })
  editor.commands.setTextSelection(2)
  assert.equal(left(), false)
  editor.commands.setTextSelection({ from: 4, to: 5 })
  assert.equal(left(), false)
  editor.commands.setTextSelection(4)
  assert.ok(inlineCaret.props.handleKeyDown(editor.view, { key: 'ArrowRight' }))
  assert.equal(left({ shiftKey: true }), false)
  assert.equal(left({ isComposing: true }), false)
  assert.ok(left())
  typeText(editor, '前')
  assert.equal(editor.getMarkdown(), '文`中`  \n前`下一行`')
})
