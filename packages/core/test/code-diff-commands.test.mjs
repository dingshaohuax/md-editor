import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getSchema } from '@tiptap/core'
import { history, redo, undo, undoDepth } from '@tiptap/pm/history'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import { canMarkLine, diffTracking, selectedLines, setLineDiff } from '../src/extensions/code-block/diff-commands.ts'
import MarkdownCodeBlock from '../src/extensions/code-block/markdown.ts'

const schema = getSchema([StarterKit.configure({ codeBlock: false }), MarkdownCodeBlock])
const code = (text, language = 'js', diffs = null) => schema.node('codeBlock', { language, diffs }, text ? schema.text(text) : null)
const paragraph = schema.node('paragraph', null, schema.text('before'))
const lines = node => node.attrs.diffs?.map(({ line, kind }) => [line, kind]) ?? []

function mount(...blocks) {
  return {
    state: EditorState.create({ doc: schema.node('doc', null, blocks), plugins: [diffTracking('codeBlock'), history()] }),
    apply(tr) { this.state = this.state.apply(tr) },
    select(from, to = from) { this.apply(this.state.tr.setSelection(TextSelection.create(this.state.doc, from, to))) },
    mark(first, last, action) { this.apply(setLineDiff(this.state, 0, first, last, action)) },
    undo() { assert.ok(undo(this.state, tr => this.apply(tr))) },
    redo() { assert.ok(redo(this.state, tr => this.apply(tr))) },
    get block() { return this.state.doc.firstChild },
  }
}

test('line selections handle reversed ranges, a trailing newline, empty rows and block boundaries', () => {
  const view = mount(code('one\n\ntwo\n'), paragraph)
  const range = () => selectedLines(view.state, 0)
  view.select(6, 1)
  assert.deepEqual(range(), { first: 0, last: 1 })
  view.select(5)
  assert.deepEqual(range(), { first: 1, last: 1 })
  view.select(6, 10)
  assert.deepEqual(range(), { first: 2, last: 2 })
  view.select(10)
  assert.deepEqual(range(), { first: 3, last: 3 })
  view.select(1, 12)
  assert.equal(range(), null)
  view.select(12)
  assert.equal(range(), null)
})

test('a multi-line action keeps the selection and can be toggled, cleared and undone in one step', () => {
  const view = mount(code('a\nb\nc'))
  view.select(4, 1)
  const original = view.state.selection
  view.mark(1, 1, 'remove')
  view.mark(0, 2, 'add')
  assert.deepEqual(lines(view.block), [[0, 'add'], [1, 'add'], [2, 'add']])
  assert.equal(view.block.textContent, 'a\nb\nc')
  assert.ok(view.state.selection.eq(original))
  view.mark(0, 2, 'add')
  assert.equal(view.block.attrs.diffs, null)
  assert.equal(undoDepth(view.state), 3)
  view.undo()
  view.mark(1, 2, 'clear')
  assert.deepEqual(lines(view.block), [[0, 'add']])
  assert.equal(setLineDiff(view.state, 0, 1, 2, 'clear'), null)
  assert.equal(setLineDiff(view.state, 0, 1, 3, 'add'), null)
  assert.equal(setLineDiff(mount(code('a', null)).state, 0, 0, 0, 'add'), null)
})

test('multiple focus rows can be replaced, restored and toggled independently of other marks', () => {
  const view = mount(code('a\nb\nc\nd'))
  view.mark(0, 1, 'focus')
  view.mark(2, 2, 'warning')
  view.mark(3, 3, 'error')
  view.mark(1, 2, 'highlight')
  assert.deepEqual(lines(view.block), [[0, 'focus'], [1, 'highlight'], [2, 'highlight'], [3, 'error']])
  assert.equal(view.block.attrs.diffs[1].suffix, ' // [!code highlight]')
  view.undo()
  assert.deepEqual(lines(view.block), [[0, 'focus'], [1, 'focus'], [2, 'warning'], [3, 'error']])
  view.mark(0, 1, 'focus')
  assert.deepEqual(lines(view.block), [[2, 'warning'], [3, 'error']])
  view.mark(2, 3, 'clear')
  assert.equal(view.block.attrs.diffs, null)
})

test('multi-line toggles skip the same open strings and comments as the gutter', () => {
  const view = mount(code('x\nconst s = `first\nsecond\n`\n/*\n*/'))
  assert.equal(canMarkLine(view.block, 2), false)
  assert.equal(setLineDiff(view.state, 0, 1, 2, 'add'), null)
  view.mark(0, 5, 'add')
  assert.deepEqual(lines(view.block), [[0, 'add'], [3, 'add'], [5, 'add']])
  view.mark(0, 5, 'add')
  assert.equal(view.block.attrs.diffs, null)
})

test('Enter at the start, middle or end follows the first character, including a multi-step edit', () => {
  const view = mount(code('abc\ndef'))
  view.mark(0, 1, 'add')
  view.apply(view.state.tr.insertText('\n', 1).insertText('\n', 3).insertText('\n', 10))
  assert.equal(view.block.textContent, '\na\nbc\ndef\n')
  assert.deepEqual(lines(view.block), [[1, 'add'], [3, 'add']])
  assert.equal(undoDepth(view.state), 2)
  view.undo()
  assert.equal(view.block.textContent, 'abc\ndef')
  assert.deepEqual(lines(view.block), [[0, 'add'], [1, 'add']])
  view.redo()
  assert.deepEqual(lines(view.block), [[1, 'add'], [3, 'add']])
})

test('deleting a complete line and joining two marked lines never leaks a mark to the next row', () => {
  const view = mount(code('a\nb\nc\nd'))
  view.mark(0, 1, 'add')
  view.mark(2, 3, 'remove')
  view.apply(view.state.tr.delete(3, 5))
  assert.equal(view.block.textContent, 'a\nc\nd')
  assert.deepEqual(lines(view.block), [[0, 'add'], [1, 'remove'], [2, 'remove']])
  view.apply(view.state.tr.delete(4, 6))
  assert.deepEqual(lines(view.block), [[0, 'add'], [1, 'remove']])
  view.apply(view.state.tr.delete(2, 3))
  assert.equal(view.block.textContent, 'ac')
  assert.deepEqual(lines(view.block), [[0, 'add']])
})

test('blank line marks survive moving to the first row but not deleting the blank row itself', () => {
  const view = mount(code('a\n\nc'))
  view.mark(1, 1, 'remove')
  view.apply(view.state.tr.delete(1, 3))
  assert.deepEqual(lines(view.block), [[0, 'remove']])
  view.apply(view.state.tr.delete(1, 2))
  assert.equal(view.block.attrs.diffs, null)
})

test('a block split keeps each line mark on only its own side', () => {
  const view = mount(code('a\nb\nc'))
  view.mark(0, 0, 'add')
  view.mark(2, 2, 'remove')
  view.apply(view.state.tr.split(3))
  assert.deepEqual(lines(view.block), [[0, 'add']])
  assert.deepEqual(lines(view.state.doc.lastChild), [[1, 'remove']])
})

test('pasted suffixes override earlier marks, preserve literal strings and undo with the paste', () => {
  const view = mount(code('a\nb'))
  view.mark(0, 1, 'add')
  const paste = ' // [!code --]\nconst s = `// [!code ++]\n`\nnext() // [!code ++]'
  view.select(2)
  view.apply(view.state.tr.insertText(paste))
  assert.equal(view.block.textContent, 'a\nconst s = `// [!code ++]\n`\nnext()\nb')
  assert.deepEqual(lines(view.block), [[0, 'remove'], [3, 'add'], [4, 'add']])
  assert.equal(view.state.selection.from, view.block.textContent.indexOf('\nb') + 1)
  view.undo()
  assert.equal(view.block.textContent, 'a\nb')
  assert.deepEqual(lines(view.block), [[0, 'add'], [1, 'add']])
  view.redo()
  assert.deepEqual(lines(view.block), [[0, 'remove'], [3, 'add'], [4, 'add']])
})

test('pasted annotations stay hidden across languages and preserve their kind in plain text', () => {
  const view = mount(code('a'))
  view.mark(0, 0, 'add')
  view.select(2)
  view.apply(view.state.tr.insertText(' // [!code highlight]\nb // [!code focus]\nc // [!code warning]\nd // [!code error]'))
  assert.equal(view.block.textContent, 'a\nb\nc\nd')
  assert.deepEqual(lines(view.block), [[0, 'highlight'], [1, 'focus'], [2, 'warning'], [3, 'error']])
  view.apply(view.state.tr.setNodeAttribute(0, 'language', 'python'))
  assert.equal(view.block.textContent, 'a\nb\nc\nd')
  view.apply(view.state.tr.setNodeAttribute(0, 'language', null))
  assert.equal(view.block.textContent, 'a # [!code highlight]\nb # [!code focus]\nc # [!code warning]\nd # [!code error]')
  assert.equal(view.block.attrs.diffs, null)
})

test('language changes use the new delimiter or restore the original text in plain mode', () => {
  const view = mount(code('x \t// [!code ++]', null))
  view.apply(view.state.tr.setNodeAttribute(0, 'language', 'js'))
  assert.equal(view.block.textContent, 'x')
  assert.deepEqual(lines(view.block), [[0, 'add']])
  view.apply(view.state.tr.setNodeMarkup(0, undefined, { ...view.block.attrs, language: null }))
  assert.equal(view.block.textContent, 'x \t// [!code ++]')
  assert.equal(view.block.attrs.diffs, null)
  view.undo()
  assert.equal(view.block.textContent, 'x')
  view.apply(view.state.tr.setNodeMarkup(0, undefined, { ...view.block.attrs, language: 'python' }))
  assert.equal(view.block.attrs.diffs[0].suffix, ' # [!code ++]')
})

test('typing a suffix by hand hides it without moving the caret into the next row', () => {
  const kinds = { '++': 'add', '--': 'remove', highlight: 'highlight', focus: 'focus', warning: 'warning', error: 'error' }
  for (const [token, kind] of Object.entries(kinds)) {
    const view = mount(code('a\nb'))
    view.select(2)
    for (const char of ` // [!code ${token}]`) view.apply(view.state.tr.insertText(char))
    assert.equal(view.block.textContent, 'a\nb')
    assert.deepEqual(lines(view.block), [[0, kind]])
    assert.equal(view.state.selection.from, 2)
    view.undo()
    assert.equal(view.block.textContent, 'a\nb')
    assert.equal(view.block.attrs.diffs, null)
  }
})

test('document replacements use their own marks and unrelated paragraph edits avoid a full scan', t => {
  const view = mount(code('first'))
  view.mark(0, 0, 'add')
  const second = code('one\ntwo', 'python', [{ line: 1, kind: 'remove', suffix: ' # [!code --]' }])
  view.apply(view.state.tr.replaceWith(0, view.state.doc.content.size, [paragraph, second]))
  assert.ok(view.state.doc.lastChild.eq(second))
  const tr = view.state.tr.insertText('z', 2)
  const scan = t.mock.method(tr.doc, 'nodesBetween')
  view.apply(tr)
  assert.ok(scan.mock.calls.every(({ arguments: [from, to] }) => from > 0 || to < tr.doc.content.size))
  assert.ok(view.state.doc.lastChild.eq(second))
})
