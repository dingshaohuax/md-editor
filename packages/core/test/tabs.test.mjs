import assert from 'node:assert/strict'
import { test } from 'node:test'
import { history, undoDepth } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Callout from '../src/extensions/callout.ts'
import MarkdownCodeBlock from '../src/extensions/code-block/markdown.ts'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownParagraph from '../src/extensions/paragraph.ts'
import { changeTab, defaultTab, selectPanel, tabSelection } from '../src/extensions/editable-tabs/actions.ts'
import { Tab, Tabs } from '../src/extensions/tabs.ts'

function createEditor(t, content) {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit.configure({ codeBlock: false, paragraph: false }), MarkdownParagraph, MarkdownCodeBlock, Callout, Tabs, Tab, EditorMarkdown],
    contentType: 'markdown',
    content,
  })
  t.after(() => editor.destroy())
  return editor
}

function assertRoundTrip(editor) {
  editor.state.doc.check()
  const document = editor.getJSON()
  const markdown = editor.getMarkdown()
  editor.commands.setContent(markdown, { contentType: 'markdown' })
  assert.deepEqual(editor.getJSON(), document)
  assert.equal(editor.getMarkdown(), markdown)
}

test('tabs support formatted panels, a default tab and editing surrounding blocks', t => {
  const source = [
    'Before', '::: tabs', '@tab npm', '**Install** using npm', '- Run `npm install`',
    '@tab:active pnpm', 'pnpm install react', ':::', 'After',
  ].join('\n\n')
  const editor = createEditor(t, source)
  const [before, tabs, after] = editor.getJSON().content
  assert.equal(before.type, 'paragraph')
  assert.equal(after.type, 'paragraph')
  assert.equal(tabs.type, 'tabs')
  assert.deepEqual(tabs.content.map(({ type, attrs }) => [type, attrs.title, attrs.active]), [
    ['tab', 'npm', false], ['tab', 'pnpm', true],
  ])
  assert.deepEqual(tabs.content[0].content.map(({ type }) => type), ['paragraph', 'bulletList'])
  assert.equal(tabs.content[0].content[0].content[0].marks[0].type, 'bold')
  editor.view.dispatch(editor.state.tr.insertText('Updated', 1, 7))
  assert.equal(editor.getMarkdown(), [
    'Updated\n', '::: tabs', '@tab npm', '**Install** using npm\n', '- Run `npm install`',
    '@tab:active pnpm', 'pnpm install react', ':::', '\nAfter',
  ].join('\n'))
  assertRoundTrip(editor)
})

test('tabs use compact markers while keeping intentional blank paragraphs and code spacing', t => {
  const compact = '::: tabs\n@tab 选项卡 1\n你好\n@tab 选项卡 2\n哈哈\n:::'
  const editor = createEditor(t, compact)
  assert.equal(editor.getMarkdown(), compact)
  assertRoundTrip(editor)

  const spaced = '::: tabs\n@tab A\n\n\nFirst\n\nSecond\n\n\n@tab B\n```js\none\n\ntwo\n```\n:::'
  editor.commands.setContent(spaced, { contentType: 'markdown' })
  const tabs = editor.state.doc.firstChild
  assert.deepEqual(tabs.firstChild.children.map(child => child.textContent), ['', 'First', 'Second', ''])
  assert.equal(tabs.lastChild.firstChild.textContent, 'one\n\ntwo')
  assert.equal(editor.getMarkdown(), spaced)
  assertRoundTrip(editor)
})

test('HTML clipboard metadata keeps titles and default state on individual panels', t => {
  const editor = createEditor(t, '::: tabs\n@tab:active 试用 1\n@tab 2\n:::')
  const tabs = editor.state.doc.firstChild
  const [, , body] = tabs.type.spec.toDOM(tabs)
  assert.equal(tabs.type.spec.parseDOM[0].contentElement, '.' + body[1].class)
  tabs.forEach(tab => {
    const [, attrs] = tab.type.spec.toDOM(tab)
    const element = { dataset: { title: attrs['data-title'] }, hasAttribute: name => attrs[name] != null }
    const [rule] = tab.type.spec.parseDOM
    assert.deepEqual(rule.getAttrs(element), { ...tab.attrs })
  })
})

test('tabs in bullet and numbered lists keep formatted paragraphs on save', t => {
  for (const prefix of ['- ', '1. ', '9. ', '10. ']) {
    const body = '::: tabs\n@tab A\n**Bold** text\n@tab B\nBody\n:::'.replace(/^/gm, ' '.repeat(prefix.length))
    const editor = createEditor(t, prefix + 'Install\n\n' + body)
    const tabs = editor.state.doc.firstChild.firstChild.lastChild
    assert.equal(tabs.firstChild.firstChild.type.name, 'paragraph')
    assert.equal(tabs.firstChild.firstChild.firstChild.marks[0].type.name, 'bold')
    assertRoundTrip(editor)
  }
})

test('a list starting with fenced code keeps literal markers and the following tab', t => {
  for (const [prefix, fence] of [['- ', '```'], ['1. ', '~~~'], ['10. ', '```']]) {
    const indent = ' '.repeat(prefix.length)
    const code = [prefix + fence + 'md', indent + '@tab C', indent + ':::', indent + fence]
    const editor = createEditor(t, ['::: tabs', '@tab A', ...code, '@tab B', 'Body', ':::'].join('\n'))
    const tabs = editor.state.doc.firstChild
    assert.deepEqual(tabs.children.map(child => child.attrs.title), ['A', 'B'])
    const block = tabs.firstChild.firstChild.firstChild.lastChild
    assert.equal(block.type.name, 'codeBlock')
    assert.equal(block.textContent, '@tab C\n:::')
    assert.ok(editor.getMarkdown().includes(prefix + '```md'))
    assertRoundTrip(editor)
  }
})

test('empty tabs always have an editable paragraph and survive renaming and text entry', t => {
  const editor = createEditor(t, ':::tabs\n@tab A\n@tab B\n:::')
  const tabs = editor.state.doc.firstChild
  assert.equal(tabs.toString(), 'tabs(tab(paragraph), tab(paragraph))')
  assert.equal(editor.getMarkdown(), '::: tabs\n@tab A\n@tab B\n:::')
  const tr = editor.state.tr.setNodeMarkup(1, undefined, { title: 'C# 示例', active: true })
  editor.view.dispatch(tr.insertText('@tab:active literal', 3))
  assert.equal(editor.getMarkdown(), '::: tabs\n@tab:active C\\# 示例\n\\@tab:active literal\n@tab B\n:::')
  assertRoundTrip(editor)
})

test('fenced code ignores tab and container markers, including longer fences', t => {
  const example = '::: tabs\n@tab Example\n:::'
  const code = '````md\n```\n@tab:active not a tab\n:::\n````'
  const editor = createEditor(t, [
    `~~~md\n${example}\n~~~`,
    '::: tabs', '@tab A', code, '@tab B', '~~~text\n@tab other\n:::\n~~~', ':::',
  ].join('\n\n'))
  const [outer, tabs] = editor.getJSON().content
  assert.equal(outer.type, 'codeBlock')
  assert.equal(outer.content[0].text, example)
  assert.deepEqual(tabs.content.map(child => child.attrs.title), ['A', 'B'])
  assert.equal(tabs.content[1].content[0].content[0].text, '@tab other\n:::')
  assert.ok(editor.getMarkdown().includes(code))
  assertRoundTrip(editor)
})

test('nested containers, extra empty paragraphs and literal closing lines survive editing', t => {
  const editor = createEditor(t, [
    ':::: tabs', '@tab A', '::: tip', 'Read me', ':::',
    '@tab B', '  ::: tabs', '  @tab Nested', '  Hello', '  :::',
    '@tab C', 'Text', '', 'More text', '::::',
  ].join('\n\n'))
  const tabs = editor.state.doc.firstChild
  assert.equal(tabs.firstChild.firstChild.type.name, 'callout')
  assert.equal(tabs.child(1).firstChild.type.name, 'tabs')
  assert.equal(tabs.lastChild.childCount, 3)
  const pos = 3 + tabs.firstChild.nodeSize + tabs.child(1).nodeSize
  editor.view.dispatch(editor.state.tr.insertText('::::', pos, pos + 4))
  assert.ok(editor.getMarkdown().startsWith('::::: tabs\n'))
  assertRoundTrip(editor)
})

test('literal tabs openers in a panel do not split the outer group', t => {
  const editor = createEditor(t, '::: tabs\n@tab A\n\\::: tabs\n@tab B\nHi\n:::')
  assert.equal(editor.state.doc.firstChild.firstChild.textContent, '::: tabs')
  assertRoundTrip(editor)
})

test('incomplete syntax, unknown options and ordinary mentions stay outside tabs', t => {
  const editor = createEditor(t, 'Draft')
  for (const source of [
    '@tab npm',
    'x::: tabs\n@tab A\nHi\n:::',
    '\\::: tabs\n@tab A\nHi\n:::',
    '\\::: tabs\n@tab A\nHi\n\n:::',
    ':::: tabs\n@tab A\nHi\n:::',
    '::: tabs\n@tab A\nunfinished',
    '::: tabs\nno panel\n:::',
    '::: tabs\ntext before a panel\n@tab A\n:::',
    '::: tabs#shared\n@tab A\n:::',
    '::: tabs\n@tab npm#shared\n:::',
    '::: tabs\n@table invalid\n:::',
    '::: tabs\n@tab\n:::',
    '::: code-tabs\n@tab A\n:::',
  ]) {
    editor.commands.setContent(source, { contentType: 'markdown' })
    assert.equal(editor.state.doc.firstChild.type.name, 'paragraph', source)
    assert.equal(editor.getMarkdown(), source)
  }
})

test('the next group starts on its own line even after incomplete groups', t => {
  const text = '::: tabs\n@tab A\nunfinished\n'.repeat(100)
  const editor = createEditor(t, text + '::: tabs\n@tab B\nBody\n:::')
  assert.equal(editor.state.doc.firstChild.textContent, text.trimEnd())
  assert.equal(editor.state.doc.lastChild.firstChild.attrs.title, 'B')
  assertRoundTrip(editor)
})

test('switching panels only moves the caret, editing a label and default is a single undo step', t => {
  const editor = createEditor(t, '::: tabs\n@tab A\nFirst\n@tab:active B\nSecond\n:::')
  editor.registerPlugin(history())
  const { doc } = editor.state
  const tabs = doc.firstChild
  assert.equal(defaultTab(tabs), 1)
  const switchPanel = editor.state.tr
  selectPanel(switchPanel, 0, 1)
  editor.view.dispatch(switchPanel)
  assert.equal(editor.state.doc, doc)
  assert.equal(editor.state.selection.$head.parent.textContent, 'Second')
  assert.equal(undoDepth(editor.state), 0)

  const rename = editor.state.tr
  assert.equal(changeTab(rename, 0, 0, { type: 'edit', title: '  新标题  ', active: true }), 0)
  editor.view.dispatch(rename)
  assert.equal(editor.state.selection.$head.parent.textContent, 'First')
  assert.equal(defaultTab(editor.state.doc.firstChild), 0)
  assert.equal(editor.getMarkdown(), '::: tabs\n@tab:active 新标题\nFirst\n@tab B\nSecond\n:::')
  assert.ok(editor.commands.undo())
  assert.ok(editor.state.doc.eq(doc))
  assert.ok(editor.commands.redo())
  assertRoundTrip(editor)
})

test('adding and deleting panels retains their siblings, lands in the visible panel and protects the last one', t => {
  const editor = createEditor(t, 'Before\n\n::: tabs\n@tab 选项卡 2\nBody\n:::\n\nAfter')
  const pos = editor.state.doc.firstChild.nodeSize
  const apply = (i, action) => {
    const tr = editor.state.tr
    const next = changeTab(tr, pos, i, action)
    if (next === null) assert.equal(tr.docChanged, false)
    else editor.view.dispatch(tr)
    return next
  }
  assert.equal(apply(0, { type: 'remove' }), null)
  assert.equal(apply(0, { type: 'edit', title: '  ', active: true }), null)
  assert.equal(apply(0, { type: 'add' }), 1)
  assert.equal(editor.state.doc.child(1).lastChild.attrs.title, '选项卡 3')
  editor.view.dispatch(editor.state.tr.insertText('New body'))
  assert.equal(editor.state.doc.child(1).lastChild.textContent, 'New body')
  assert.equal(apply(1, { type: 'remove' }), 0)
  assert.equal(editor.state.selection.$head.parent.textContent, 'Body')
  assert.equal(apply(0, { type: 'add' }), 1)
  assert.equal(apply(0, { type: 'remove' }), 0)
  assert.equal(editor.state.selection.$head.parent.textContent, '')
  assert.equal(editor.state.doc.lastChild.textContent, 'After')
  assertRoundTrip(editor)
})

test('partial text selections cannot copy or delete hidden siblings in either direction', t => {
  const group = '::: tabs\n@tab A\nAlpha\n@tab B\nBeta\n:::'
  const editor = createEditor(t, ['Before', group, group.replace('Alpha', 'Next'), 'After'].join('\n\n'))
  editor.registerPlugin(tabSelection)
  const { doc } = editor.state
  const start = {}
  doc.descendants((node, pos) => {
    if (node.isText) start[node.text] ??= pos
  })
  const select = (anchor, head) => {
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc, anchor, head)))
    const { from, to } = editor.state.selection
    return doc.textBetween(from, to)
  }

  assert.equal(select(start.Alpha + 5, start.After), '')
  assert.equal(select(start.Beta + 3, start.Before), 'Bet')
  assert.equal(select(start.Before + 2, start.Next + 1), 'fore')
  assert.equal(select(start.After + 2, start.Beta), 'Af')
  assert.equal(select(start.Before, start.After), 'BeforeAlphaBetaNextBeta')
  assert.equal(select(start.Alpha + 1, start.After), 'lpha')
  editor.commands.deleteSelection()
  assert.equal(editor.state.doc.child(1).textContent, 'ABeta')
  assert.equal(editor.state.doc.lastChild.textContent, 'After')
})
