import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Markdown } from '@tiptap/markdown'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Marked } from 'marked'
import Callout, { convertCalloutToGithub } from '../src/extensions/callout.ts'

function createEditor(t, content) {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit, Callout, Markdown.configure({ marked: new Marked() })],
    content,
    contentType: 'markdown',
  })
  t.after(() => editor.destroy())
  return editor
}

test('editing surrounding text preserves both callout syntaxes and their titles', (t) => {
  const github = '> [!TIP]\n> First **paragraph**.\n>\n> - List item'
  const vitepress = '::: warning 点我查看代码\n你好\n:::'
  const docusaurus = ':::note[Extra information]\n\nSee the guide.\n\n:::'
  const rspress = ':::danger{title="Breaking change"}\n\nRead the migration guide.\n\n:::'
  const original = ['Introduction', github, vitepress, docusaurus, rspress].join('\n\n')
  const editor = createEditor(t, original)

  const [, first, second, third, fourth] = editor.getJSON().content
  assert.deepEqual([first, second, third, fourth].map(({ type }) => type), Array(4).fill('callout'))
  assert.equal(first.attrs.kind, 'tip')
  assert.equal(first.attrs.syntax, 'github')
  assert.deepEqual(first.content.map(({ type }) => type), ['paragraph', 'bulletList'])
  assert.equal(second.attrs.kind, 'warning')
  assert.equal(second.attrs.title, '点我查看代码')
  assert.equal(second.content[0].content[0].text, '你好')
  assert.equal(third.attrs.title, 'Extra information')
  assert.equal(fourth.attrs.title, 'Breaking change')

  editor.view.dispatch(editor.state.tr.insertText('Updated introduction', 1, 'Introduction'.length + 1))
  const saved = editor.getMarkdown()
  assert.ok(saved.startsWith('Updated introduction\n\n'))
  const savedVitepress = '::: warning 点我查看代码\n\n你好\n\n:::'
  for (const callout of [github, savedVitepress, docusaurus, rspress]) {
    assert.ok(saved.includes(callout), `Expected Markdown to retain ${callout}`)
  }

  editor.commands.setContent(saved, { contentType: 'markdown', emitUpdate: false })
  assert.equal(editor.getMarkdown(), saved)
})

test('source mode recognizes each alert kind and insertion defaults to GitHub syntax', (t) => {
  const editor = createEditor(t, 'Draft')
  const kinds = ['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION']
  const alerts = kinds.map((kind) => `> [!${kind}]\n> Content.`)
  const source = [...alerts, ':::tip\n\nContent.\n\n:::'].join('\n\n')

  editor.commands.setContent(source, { contentType: 'markdown', emitUpdate: false })
  const blocks = editor.getJSON().content
  assert.deepEqual(blocks.map(({ type, attrs }) => [type, attrs.kind, attrs.syntax]), [
    ...kinds.map((kind) => ['callout', kind.toLowerCase(), 'github']),
    ['callout', 'tip', 'container'],
  ])
  assert.equal(editor.getMarkdown(), source)

  editor.commands.insertContentAt(editor.state.doc.content.size, {
    type: 'callout',
    attrs: { kind: 'tip' },
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A new tip.' }] }],
  })
  assert.ok(editor.getMarkdown().endsWith('\n\n> [!TIP]\n> A new tip.'))
})

test('changing callout kinds rewrites only the markers in the original syntax', (t) => {
  const original = [
    '>[!TIP]\n> GitHub body.',
    '::: warning 点我查看代码\n\nVitePress body.\n\n:::',
    ':::note[Extra information]\n\nDocusaurus body.\n\n:::',
  ].join('\n\n')
  const editor = createEditor(t, original)
  const kinds = ['caution', 'tip', 'danger']
  const transaction = editor.state.tr
  editor.state.doc.forEach((node, pos, index) => {
    transaction.setNodeMarkup(pos, undefined, { ...node.attrs, kind: kinds[index] })
  })
  editor.view.dispatch(transaction)

  const saved = editor.getMarkdown()
  assert.equal(saved, original.replace('[!TIP]', '[!CAUTION]').replace('::: warning', '::: tip').replace(':::note', ':::danger'))
  editor.commands.setContent(saved, { contentType: 'markdown' })
  assert.deepEqual(editor.getJSON().content.map(({ attrs }) => attrs.kind), kinds)
  assert.equal(editor.getMarkdown(), saved)
})

test('conversion uses GitHub alert types and preserves a custom title and formatted body', (t) => {
  const existing = '> [!IMPORTANT]\n> Already an alert.'
  const editor = createEditor(t, [
    existing,
    ':::danger[发布风险]\n\nRead the [guide](/guide).\n\n- Run \`pnpm build\`\n\n:::',
    '::: info\n\nCheck the build.\n\n:::',
  ].join('\n\n'))

  assert.equal(convertCalloutToGithub(editor.state.tr, 0), false)
  for (const kind of ['danger', 'info']) {
    const transaction = editor.state.tr
    editor.state.doc.forEach((node, pos) => {
      if (node.attrs.kind === kind) assert.equal(convertCalloutToGithub(transaction, pos), true)
    })
    editor.view.dispatch(transaction)
  }

  const saved = [
    existing,
    '> [!CAUTION]\n> **发布风险**\n>\n> Read the [guide](/guide).\n>\n> - Run \`pnpm build\`',
    '> [!NOTE]\n> Check the build.',
  ].join('\n\n')
  assert.equal(editor.getMarkdown(), saved)
  editor.commands.setContent(saved, { contentType: 'markdown' })
  assert.equal(editor.getMarkdown(), saved)
})

test('nested containers cannot be converted in place', (t) => {
  const editor = createEditor(t, '::::tip\n\n:::warning\n\nNested body.\n\n:::\n\n::::')
  const transaction = editor.state.tr
  assert.equal(transaction.doc.nodeAt(1).type.name, 'callout')
  assert.equal(convertCalloutToGithub(transaction, 1), false)
  assert.equal(transaction.docChanged, false)
})

test('ordinary blockquotes and Markdown examples inside fences do not become callouts', (t) => {
  const source = [
    '> An ordinary quotation.',
    '> [!UNKNOWN]\n> Still a quotation.',
    '```md\n:::tip\nSample\n:::\n> [!TIP]\n> Sample\n```',
  ].join('\n\n')
  const editor = createEditor(t, source)

  assert.deepEqual(editor.getJSON().content.map(({ type }) => type), ['blockquote', 'blockquote', 'codeBlock'])
  assert.ok(editor.getMarkdown().includes('```md\n:::tip\nSample\n:::\n> [!TIP]\n> Sample\n```'))
})

test('a fence inside a colon container may contain a literal closing marker', (t) => {
  const code = '```text\n:::\n```'
  const source = `:::tip\n\n${code}\n\nAfter the example.\n\n:::`
  const editor = createEditor(t, source)

  const [callout] = editor.getJSON().content
  assert.equal(callout.type, 'callout')
  assert.deepEqual(callout.content.map(({ type }) => type), ['codeBlock', 'paragraph'])
  assert.equal(editor.getMarkdown(), source)
})

test('a callout can follow text and contain a closing marker inside list code', t => {
  const editor = createEditor(t, 'x::: tip\n::: tip\n- ~~~md\n  :::\n  ~~~\n\nAfter.\n:::')
  const [text, callout] = editor.state.doc.children
  assert.equal(text.textContent, 'x::: tip')
  assert.equal(callout.type.name, 'callout')
  assert.equal(callout.firstChild.textContent, ':::')
  assert.equal(callout.lastChild.textContent, 'After.')
})

test('a visually edited colon container expands its fence to preserve literal body text', (t) => {
  const editor = createEditor(t, ':::tip\n\nText\n\n:::')
  editor.view.dispatch(editor.state.tr.insertText(':::', 2, 6))
  const saved = editor.getMarkdown()
  assert.equal(saved, '::::tip\n\n:::\n\n::::')
  editor.commands.setContent(saved, { contentType: 'markdown' })
  assert.equal(editor.state.doc.firstChild.textContent, ':::')
})

test('an unquoted continuation line stays inside a GitHub alert', (t) => {
  const editor = createEditor(t, '> [!NOTE]\n> First line\ncontinued\n\nOutside')
  assert.equal(editor.getMarkdown(), '> [!NOTE]\n> First line\n> continued\n\nOutside')
})
