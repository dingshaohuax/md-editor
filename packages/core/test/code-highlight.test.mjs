import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { getSchema } from '@tiptap/core'
import { history, undo, undoDepth } from '@tiptap/pm/history'
import { EditorState } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import highlightJs from 'highlight.js/lib/core'
import { common, createLowlight } from 'lowlight'
import { codeLanguages, loadHighlighter, resolveHighlightLanguage } from '../src/extensions/code-block/grammars.ts'
import { codeHighlighting } from '../src/extensions/code-block/highlighting.ts'

test('lazy highlighting retains the common languages and their fence aliases', () => {
  const commonLanguages = Object.keys(common).filter(id => id !== 'plaintext')
  assert.deepEqual(codeLanguages, [...commonLanguages, 'vue'].sort())

  const native = highlightJs.newInstance()
  for (const id of commonLanguages) {
    native.registerLanguage(id, common[id])
    assert.equal(resolveHighlightLanguage(id), id)
    for (const alias of native.getLanguage(id).aliases ?? []) {
      assert.equal(resolveHighlightLanguage(alias.toUpperCase()), id)
    }
  }
  for (const label of [null, '', 'plaintext', 'text', 'txt', 'Custom', 'auto']) {
    assert.equal(resolveHighlightLanguage(label), undefined)
  }
})

test('lazy highlighting preserves tokens for embedded code', async () => {
  const original = createLowlight(common)
  const fixtures = [
    ['xml', '<script>const add = (n) => n + 1;</script><style>p { color: red }</style>'],
    ['javascript', 'const example = <p style={{ color: "red" }}>Hello</p>;'],
    ['python-repl', '>>> print("hello")\nhello'],
    ['php-template', '<p><?php echo "hello"; ?></p>'],
  ]

  for (const [id, code] of fixtures) {
    const highlight = await loadHighlighter(id)
    assert.deepEqual(highlight(code).children, original.highlight(id, code).children)
  }
})

const schema = getSchema([StarterKit])
const code = (language, text = 'function greet() { return "hello" }') => schema.node('codeBlock', { language }, schema.text(text))
const paragraph = schema.node('paragraph', null, schema.text('before'))

async function mountHighlighting(t, ...blocks) {
  await loadHighlighter('javascript')
  const plugin = codeHighlighting('codeBlock')
  const view = {
    state: EditorState.create({ doc: schema.node('doc', null, blocks), plugins: [plugin, history()] }),
    dispatch(tr) {
      const previous = view.state
      view.state = previous.apply(tr)
      pluginView.update(view, previous)
    },
    decorations: () => plugin.props.decorations(view.state),
    pending: () => plugin.getState(view.state).pending,
  }
  const pluginView = plugin.spec.view(view)
  t.after(() => pluginView.destroy())
  await setImmediate()
  return view
}

test('Vue components and standalone templates highlight embedded code and interpolations', async t => {
  assert.equal(resolveHighlightLanguage('Vue'), 'vue')
  await loadHighlighter('vue')
  const component = `<script setup>const n = ref(0)</script>
<template><p v-if="n">{{ n }}</p></template>
<style scoped>p { color: red }</style>`
  const fragment = '<button @click="toggle()">{{ saved ? "已收藏" : "收藏" }}</button>'
  const view = await mountHighlighting(t, code('vue', component), code('Vue', fragment))
  const tokens = new Map(view.decorations().find().map(({ from, to, type }) =>
    [view.state.doc.textBetween(from, to), type.attrs.class]
  ))
  assert.match(tokens.get('const'), /hljs-keyword/)
  assert.match(tokens.get('v-if'), /hljs-attr/)
  assert.match(tokens.get('color'), /hljs-attribute/)
  assert.match(tokens.get('"已收藏"'), /hljs-string/)
})

test('unmarked, plain and unknown code never requests a grammar, including after typing', async t => {
  const view = await mountHighlighting(t, code(null), code('txt'), code('Custom'))
  assert.equal(view.pending().size, 0)
  view.dispatch(view.state.tr.insertText('// 中文', 1))
  assert.equal(view.pending().size, 0)
  assert.equal(view.decorations().find().length, 0)
  assert.equal(view.state.doc.lastChild.attrs.language, 'Custom')
})

test('paragraph edits shift highlights without searching the entire document', async t => {
  const view = await mountHighlighting(t, paragraph, code('js'))
  function check(tr) {
    const scan = t.mock.method(tr.doc, 'nodesBetween')
    const mapped = view.decorations().map(tr.mapping, tr.doc)
    view.dispatch(tr)
    assert.ok(view.decorations().eq(mapped))
    assert.ok(scan.mock.calls.every(({ arguments: [from, to] }) => from > 0 || to < tr.doc.content.size))
  }
  check(view.state.tr.insertText('x', 1).insertText('y', 2))
  check(view.state.tr.addMark(1, 3, schema.marks.bold.create()))
})

test('choosing and clearing a language toggles highlighting without extra undo steps', async t => {
  const view = await mountHighlighting(t, code(null))
  view.dispatch(view.state.tr.setNodeMarkup(0, undefined, { language: 'js' }))
  await setImmediate()
  assert.ok(view.decorations().find().length)
  assert.equal(undoDepth(view.state), 1)
  assert.ok(undo(view.state, view.dispatch))
  assert.equal(view.decorations().find().length, 0)
  view.dispatch(view.state.tr.setNodeAttribute(0, 'language', 'js'))
  assert.ok(view.decorations().find().length)
  view.dispatch(view.state.tr.setNodeAttribute(0, 'language', null))
  assert.equal(view.decorations().find().length, 0)
})

test('a language cleared during loading stays plain after its grammar arrives', async t => {
  const view = await mountHighlighting(t, code(null))
  view.dispatch(view.state.tr.setNodeAttribute(0, 'language', 'js'))
  assert.ok(view.pending().has('javascript'))
  view.dispatch(view.state.tr.setNodeAttribute(0, 'language', null))
  const cleared = view.state
  await setImmediate()
  assert.equal(view.state, cleared)
  assert.equal(view.decorations().find().length, 0)
})

test('splitting a highlighted block never carries its colors into a paragraph', async t => {
  const view = await mountHighlighting(t, code('js'))
  view.dispatch(view.state.tr.split(5, 1, [{ type: schema.nodes.paragraph }]))
  assert.ok(view.decorations().find().every(({ to }) => to < view.state.doc.firstChild.nodeSize))
})
