import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { codeForCopy, diffSuffix, markableLines, parseCodeDiffs } from '../src/extensions/code-block/diff.ts'
import MarkdownCodeBlock from '../src/extensions/code-block/markdown.ts'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'

function createEditor(t, content) {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit.configure({ codeBlock: false }), MarkdownCodeBlock, EditorMarkdown],
    content, contentType: 'markdown',
  })
  t.after(() => editor.destroy())
  return editor
}

test('diff suffixes stay outside editable text and round-trip with their exact spacing', t => {
  const source = '```js\n  旧值\t// [!code --]  \n\n  📦 // note  //[!code ++]\n```'
  const editor = createEditor(t, source)
  const block = editor.state.doc.firstChild
  assert.equal(block.textContent, '  旧值\n\n  📦 // note')
  assert.deepEqual(block.attrs.diffs, [
    { line: 0, kind: 'remove', suffix: '\t// [!code --]  ' },
    { line: 2, kind: 'add', suffix: '  //[!code ++]' },
  ])
  assert.equal(editor.getMarkdown(), source)
  editor.view.dispatch(editor.state.tr.insertText('X', block.nodeSize - 1))
  const saved = editor.getMarkdown()
  assert.equal(saved, source.replace('note', 'noteX'))
  assert.deepEqual(createEditor(t, saved).getJSON(), editor.getJSON())
})

test('all six line markers round-trip together and only removed lines are omitted from copies', t => {
  const source = [
    '```ts',
    'old() // [!code --]',
    'next() // [!code ++]',
    '  important()\t//[!code highlight]  ',
    '  step() // [!code focus]',
    '  retry() // check limit // [!code warning]',
    '  step2() // [!code focus]',
    '  fail() /* [!code error] */',
    'done()',
    '```',
  ].join('\n')
  const editor = createEditor(t, source)
  const { attrs, textContent } = editor.state.doc.firstChild
  assert.deepEqual(attrs.diffs.map(({ line, kind }) => [line, kind]), [
    [0, 'remove'], [1, 'add'], [2, 'highlight'], [3, 'focus'], [4, 'warning'], [5, 'focus'], [6, 'error'],
  ])
  const copied = 'next()\n  important()\n  step()\n  retry() // check limit\n  step2()\n  fail()\ndone()'
  assert.equal(textContent, 'old()\n' + copied)
  assert.equal(codeForCopy(textContent, attrs.diffs), copied)
  assert.equal(editor.getMarkdown(), source)
  assert.deepEqual(createEditor(t, editor.getMarkdown()).getJSON(), editor.getJSON())
})

test('empty and indented lines retain their marker and indentation across saves', t => {
  const source = ['```ts', '// [!code ++]', '   // [!code --]', '\t // [!code ++]', '```'].join('\n')
  const editor = createEditor(t, source)
  assert.equal(editor.state.doc.firstChild.textContent, '\n  \n\t')
  assert.equal(editor.getMarkdown(), source)
  const empty = createEditor(t, '```ts\n// [!code --]\n```')
  assert.equal(empty.state.doc.firstChild.textContent, '')
  assert.equal(empty.getMarkdown(), '```ts\n// [!code --]\n```')
  const indent = createEditor(t, '  ~~~js\n    x // [!code ++]\n  ~~~')
  assert.equal(indent.state.doc.firstChild.textContent, '  x')
  assert.equal(indent.getMarkdown(), '```js\n  x // [!code ++]\n```')
})

test('UI-generated markers use the comment syntax for the selected language and aliases', () => {
  for (const [language, suffix] of [
    ['JSX', ' // [!code ++]'], ['ts', ' // [!code ++]'], ['py', ' # [!code ++]'],
    ['sh', ' # [!code ++]'], ['sql', ' -- [!code ++]'], ['css', ' /* [!code ++] */'],
    ['html', ' <!-- [!code ++] -->'], ['vue', ' <!-- [!code ++] -->'],
  ]) {
    for (const kind of ['add', 'remove', 'highlight', 'focus', 'warning', 'error']) {
      const token = kind === 'add' ? '++' : kind === 'remove' ? '--' : kind
      const expected = suffix.replace('++', token)
      assert.equal(diffSuffix(language, kind), expected)
      assert.deepEqual(parseCodeDiffs('x' + expected, language), { code: 'x', diffs: [{ line: 0, kind, suffix: expected }] })
    }
  }
  for (const language of [null, '', 'plaintext', 'txt', 'Custom', 'diff', 'wasm', 'vbnet']) {
    const code = 'x // [!code --]'
    assert.equal(diffSuffix(language, 'remove'), null)
    assert.deepEqual(parseCodeDiffs(code, language), { code, diffs: null })
    assert.deepEqual(markableLines(code, language), [])
  }
})

test('only offer markers on lines that can be read back as annotations', () => {
  for (const [language, code, expected] of [
    ['js', 'const s = `start\r\ninside\r\nend`\r\n// note\r\n', [false, false, true, true, true]],
    ['css', 'a { /*\nexample\n*/ color: red; }', [false, false, true]],
    ['py', '"""\nexample\n"""\nprint(x)', [false, false, true, true]],
    ['js', '', [true]],
  ]) {
    const allowed = markableLines(code, language)
    assert.deepEqual(allowed, expected)
    const source = code.split('\n').map((line, i) => allowed[i] ? line.replace(/(?=\r?$)/, diffSuffix(language, 'add')) : line).join('\n')
    assert.equal(parseCodeDiffs(source, language).code, code)
  }
})

test('marker examples in strings, multiline comments and incomplete annotations stay literal', () => {
  const code = [
    'const s = "// [!code --]"', 'const multi = `// [!code ++]', 'end`',
    '/*', '  // [!code --]', '*/', 'x /* [!code ++] */ + y', 'x // [!code --] note',
    'x // [!code +]', 'x // [!code unknown]', 'x # [!code --]', 'x // [!code ++] */',
    'const s2 = "// [!code highlight]"', 'const t = `abc', '// [!code focus]', 'end`',
    '/*', '  // [!code error]', '*/', 'x // [!code warning] note', 'x // [!code Error]',
    'x // [!code add]', 'x // [!code remove]', 'x // [!code focus:2]',
  ].join('\n')
  assert.deepEqual(parseCodeDiffs(code, 'js'), { code, diffs: null })
  const python = 's = """\n# [!code ++]\n"""'
  assert.deepEqual(parseCodeDiffs(python, 'py'), { code: python, diffs: null })
  const shell = 'echo "a\n# [!code --]\nb"'
  assert.deepEqual(parseCodeDiffs(shell, 'sh'), { code: shell, diffs: null })
})

test('copy filters only removed lines, retaining empty lines, mixed newlines and real comments', () => {
  for (const [source, expected] of [
    ['x // [!code --]', ''],
    ['x // [!code --]\ny // [!code --]\nz', 'z'],
    ['x // [!code ++]\ny // [!code --]\nz // [!code --]', 'x'],
    ['x\r\ny // [!code --]', 'x'],
    ['x\r\ny // [!code --]\n\nz // keep // [!code ++]', 'x\r\n\nz // keep'],
    ['x\ny // [!code --]\n', 'x\n'],
    ['x\n// [!code ++]\ny', 'x\n\ny'],
    ['x // note', 'x // note'],
  ]) {
    const { code, diffs } = parseCodeDiffs(source, 'js')
    assert.equal(codeForCopy(code, diffs), expected)
  }
})
