import assert from 'node:assert/strict'
import { test } from 'node:test'
import { history, redo, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import * as richHistory from '@tiptap/pm/history'
import { Schema } from '@tiptap/pm/model'
import { EditorState as RichState, Plugin } from '@tiptap/pm/state'
import { replaceRichDocument, richDraft, sourceDraft } from '../src/components/demo/editor-markdown.ts'

test('source undo restores the original Markdown including mixed line endings, and keeps redo', () => {
  const text = '📝中文\r\n\r\n第二段\n\n末段'
  let state = EditorState.create({ doc: text, extensions: [history()] })
  const view = { get state() { return state }, dispatch(tr) { state = tr.state } }
  const original = { text, doc: state.doc }
  view.dispatch(state.update({ changes: { from: 0, insert: '新' } }))
  assert.equal(sourceDraft(state.doc, original), '新📝中文\r\n\r\n第二段\r\n\r\n末段')
  assert.ok(undo(view))
  assert.equal(sourceDraft(state.doc, original), text)
  assert.ok(redo(view))
  assert.ok(sourceDraft(state.doc, original).startsWith('新'))
})

test('visual undo restores source formatting even if Tiptap normalizes the Markdown', () => {
  const original = { text: '* 第一行\r\n* 第二行', richMarkdown: '- 第一行\n- 第二行\n\n' }
  assert.equal(richDraft('- 修改\n- 第二行', original), '- 修改\r\n- 第二行')
  assert.equal(richDraft(original.richMarkdown, original), original.text)
})

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'text*' },
    text: {},
  },
})
const doc = text => schema.node('doc', null, [schema.node('paragraph', null, text ? schema.text(text) : [])])

test('loading changed source clears both visual stacks, leaves other plugins active and starts fresh history', () => {
  const counter = new Plugin({ state: { init: () => 0, apply: (tr, count) => count + 1 } })
  const view = {
    state: RichState.create({ doc: doc('原文'), plugins: [richHistory.history(), counter] }),
    updateState(state) { this.state = state },
    dispatch(tr) { this.state = this.state.apply(tr) },
  }
  const dispatch = tr => view.dispatch(tr)
  dispatch(view.state.tr.insertText('一', 1))
  dispatch(richHistory.closeHistory(view.state.tr).insertText('二', 1))
  assert.ok(richHistory.undo(view.state, dispatch))
  assert.equal(richHistory.undoDepth(view.state), 1)
  assert.equal(richHistory.redoDepth(view.state), 1)

  const before = counter.getState(view.state)
  replaceRichDocument(view, doc('源码改写'))
  assert.equal(counter.getState(view.state), before + 1)
  assert.equal(richHistory.undo(view.state, dispatch), false)
  assert.equal(richHistory.redo(view.state, dispatch), false)
  dispatch(view.state.tr.insertText('新', 1))
  assert.ok(richHistory.undo(view.state, dispatch))
  assert.equal(view.state.doc.textContent, '源码改写')
  assert.ok(richHistory.redo(view.state, dispatch))
  assert.equal(view.state.doc.textContent, '新源码改写')

  replaceRichDocument(view, schema.topNodeType.create())
  assert.ok(view.state.doc.eq(doc('')))
  assert.equal(richHistory.undo(view.state, dispatch), false)
})
