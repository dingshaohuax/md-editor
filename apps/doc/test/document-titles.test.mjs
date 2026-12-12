import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyDraftTitles, confirmDocumentTitle, replaceDocumentList } from '../src/documents/tree.ts'

function node(id, title, version, children = []) {
  return { id, title, version, slug: null, children }
}

test('overlays multiple drafts in one pass and preserves untouched branches', () => {
  const nodes = [node(1, 'One', 4, [node(2, 'Two', 2), node(3, 'Three', 0)]), node(4, 'Four', 1)]
  assert.equal(applyDraftTitles(nodes, new Map()), nodes)
  assert.equal(applyDraftTitles(nodes, new Map([[2, 'Two']])), nodes)
  const drafts = new Map([[1, 'Parent'], [3, 'Child']])
  const visits = []
  const result = applyDraftTitles(nodes, { size: drafts.size, get(id) { visits.push(id); return drafts.get(id) } })
  assert.deepEqual(visits.sort(), [1, 2, 3, 4])
  assert.equal(result[0].title, 'Parent')
  assert.equal(result[0].children[1].title, 'Child')
  assert.equal(result[0].children[0], nodes[0].children[0])
  assert.equal(result[1], nodes[1])
  assert.equal(nodes[0].children[1].title, 'Three')
})

test('a late move or legacy list keeps a saved title while applying structure, slug and new documents', () => {
  const list = confirmDocumentTitle({ nodes: [node(1, 'Old', 5)] }, 1, { title: 'Saved', version: 6 })
  for (const version of [5, undefined]) {
    const moved = replaceDocumentList(list, [node(2, 'Parent', 0, [{ ...node(1, 'Old', version), slug: 'new' }])])
    assert.deepEqual(moved.nodes[0].children, [{ ...node(1, 'Saved', 6), slug: 'new' }])
    const imported = [node(1, 'Changed elsewhere', 7), node(3, 'Imported', 0)]
    const newer = replaceDocumentList(moved, imported)
    assert.equal(newer.nodes, imported)
    assert.equal(confirmDocumentTitle(newer, 1, { title: 'Saved', version: 6 }), newer)
    assert.deepEqual(replaceDocumentList(newer, []).nodes, [])
  }
})

test('a direct link can save before the list arrives without masking a later revision', () => {
  const direct = confirmDocumentTitle({ nodes: null }, 1, { title: 'Saved', version: 3 })
  const first = replaceDocumentList(direct, [node(1, 'Before', 2)])
  assert.deepEqual(first, { nodes: [node(1, 'Saved', 3)] })
  const next = replaceDocumentList(direct, [node(1, 'After', 4)])
  assert.deepEqual(next, { nodes: [node(1, 'After', 4)] })
})
