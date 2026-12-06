import assert from 'node:assert/strict'
import { test } from 'node:test'
import highlightJs from 'highlight.js/lib/core'
import { common, createLowlight } from 'lowlight'
import { codeLanguages, loadHighlighter, resolveHighlightLanguage } from '../src/extensions/code-block/grammars.ts'

test('lazy highlighting retains the common languages and their fence aliases', () => {
  assert.deepEqual(codeLanguages, Object.keys(common))

  const native = highlightJs.newInstance()
  for (const [id, grammar] of Object.entries(common)) {
    native.registerLanguage(id, grammar)
    assert.equal(resolveHighlightLanguage(id), id)
    for (const alias of native.getLanguage(id).aliases ?? []) {
      assert.equal(resolveHighlightLanguage(alias.toUpperCase()), id)
    }
  }

  assert.equal(resolveHighlightLanguage(null), 'auto')
  assert.equal(resolveHighlightLanguage('unknown-language'), 'auto')
})

test('lazy highlighting preserves tokens for embedded code and auto detection', async () => {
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

  const highlightAuto = await loadHighlighter('auto')
  for (const [, code] of fixtures) {
    assert.deepEqual(highlightAuto(code).children, original.highlightAuto(code).children)
  }
})
