import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Markdown } from '@tiptap/markdown'
import { history } from '@tiptap/pm/history'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import MarkdownDiagram from '../src/extensions/diagram.ts'
import { createDiagramTarget, createMermaidNodeView } from '../src/extensions/mermaid-node-view.ts'

function openDiagram(t) {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit, MarkdownDiagram, Markdown],
    content: '介绍\n\n```mermaid\ngraph LR\nA --> B\n```',
    contentType: 'markdown',
  })
  editor.registerPlugin(history())
  t.mock.getter(editor, 'isDestroyed', () => false)
  t.after(() => editor.destroy())

  // Exercise the source controls without mounting React or starting the asynchronous renderer.
  const ownerDocument = {
    createElement: () => Object.assign(new EventTarget(), {
      dataset: {}, style: {}, classList: { add() {}, remove() {} },
      focus() {}, append() {}, setAttribute() {}, replaceChildren() {},
    }),
  }
  const getPos = () => editor.state.doc.firstChild.nodeSize
  const view = {
    dom: { ownerDocument },
    get state() { return editor.state },
    dispatch: tr => editor.view.dispatch(tr),
    focus() {},
  }
  const props = { editor, view, node: editor.state.doc.lastChild, getPos }
  const target = createDiagramTarget(props)
  const source = createMermaidNodeView(props, target)
  editor.on('update', () => {
    if (!target.update(editor.state.doc.lastChild, source.readDraft())) source.destroy()
  })
  t.after(source.destroy)
  source.openSource()

  const key = (key, modifiers) => source.textarea.dispatchEvent(Object.assign(
    new Event('keydown', { cancelable: true }), { key, ...modifiers },
  ))
  return { editor, source, key, target }
}

test('Ctrl/Cmd+S updates Markdown before the host reads it and Escape discards only later edits', t => {
  const { editor, source, key } = openDiagram(t)
  const original = editor.getMarkdown()
  const beforeSave = []
  source.textarea.addEventListener('keydown', () => beforeSave.push(editor.getMarkdown()))
  source.textarea.value = 'graph LR\n甲 --> 乙'
  key('s', { ctrlKey: true })
  assert.equal(beforeSave.at(-1), original.replace('A --> B', '甲 --> 乙'))
  assert.equal(source.readDraft(), source.textarea.value)

  source.textarea.value = 'graph LR\n乙 --> 丙'
  key('s', { metaKey: true })
  assert.equal(beforeSave.at(-1), original.replace('A --> B', '乙 --> 丙'))
  source.textarea.value = 'discard this'
  key('Escape')
  source.textarea.dispatchEvent(new Event('blur'))
  assert.equal(source.readDraft(), undefined)
  assert.equal(editor.getMarkdown(), original.replace('A --> B', '乙 --> 丙'))
  assert.ok(editor.commands.undo())
  assert.equal(editor.getMarkdown(), original.replace('A --> B', '甲 --> 乙'))
})

test('composition does not submit, cancel, or save unfinished text even when blur arrives first', t => {
  const { editor, source, key } = openDiagram(t)
  const original = editor.getMarkdown()
  const { textarea } = source
  textarea.dispatchEvent(new Event('compositionstart'))
  textarea.value = 'graph LR\nzhong'
  assert.equal(key('s', { ctrlKey: true, isComposing: true }), false)
  key('Enter', { metaKey: true })
  key('Escape')
  textarea.dispatchEvent(new Event('blur'))
  assert.equal(editor.getMarkdown(), original)
  assert.equal(source.readDraft(), textarea.value)
  textarea.value = 'graph LR\n中 --> 文'
  textarea.dispatchEvent(new Event('compositionend'))
  assert.equal(editor.getMarkdown(), original.replace('A --> B', '中 --> 文'))
  assert.equal(source.readDraft(), undefined)
})

test('Ctrl+Enter follows the diagram after an earlier edit and stale or read-only targets reject writes', t => {
  const { editor, source, key, target } = openDiagram(t)
  editor.view.dispatch(editor.state.tr.insertText('新', 1))
  source.textarea.value = 'graph LR\nC --> D'
  key('Enter', { ctrlKey: true })
  assert.equal(source.readDraft(), undefined)
  assert.equal(editor.getMarkdown(), '新介绍\n\n```mermaid\ngraph LR\nC --> D\n```')
  assert.equal(target.applyCode('graph LR\nA --> B', 'old dialog'), false)
  editor.setEditable(false)
  assert.equal(target.applyCode(target.readCode(), 'read only'), false)
  editor.setEditable(true)
  editor.view.dispatch(editor.state.tr.setNodeAttribute(target.editablePosition(), 'code', 'graph LR\nX --> Y'))
  assert.equal(target.applyCode(target.readCode(), 'stale target'), false)
  assert.equal(editor.state.doc.lastChild.attrs.code, 'graph LR\nX --> Y')
})
