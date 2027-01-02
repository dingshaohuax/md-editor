import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getSchema } from '@tiptap/core'
import { GapCursor } from '@tiptap/pm/gapcursor'
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import { createScopedSelectAllPlugin } from '../src/extensions/scoped-select-all/plugin.ts'
import Callout from '../src/extensions/callout.ts'
import MarkdownDiagram from '../src/extensions/diagram.ts'
import { tabSelection } from '../src/extensions/editable-tabs/actions.ts'
import MarkdownImage from '../src/extensions/image.ts'
import MarkdownMathBlock from '../src/extensions/math-block/index.ts'
import { Tab, Tabs } from '../src/extensions/tabs.ts'

const schema = getSchema([StarterKit, Callout, Tabs, Tab, MarkdownImage, MarkdownMathBlock, MarkdownDiagram])
const { handleKeyDown } = createScopedSelectAllPlugin({
    containers: ['blockquote', 'codeBlock', 'callout', 'tab'], tables: true, selectionClass: null,
}).props
const paragraph = text => schema.node('paragraph', null, text ? schema.text(text) : null)
const callout = body => schema.node('callout', { kind: 'warning', title: 'Check' }, body)
const quote = body => schema.node('blockquote', null, body)
const code = text => schema.node('codeBlock', { language: 'js' }, text ? schema.text(text) : null)
const documentWith = block => schema.node('doc', null, [paragraph('before'), block, paragraph('after')])
const formula = schema.node('blockMath', { latex: 'x^2' })
const diagram = schema.node('diagram', { type: 'mermaid', code: 'flowchart LR\nA --> B' })
const rule = schema.node('horizontalRule')

function position(doc, target) {
    let start
    doc.descendants((node, pos) => { if (node === target) start = pos })
    assert.notEqual(start, undefined)
    return start
}

function mount(doc, selection) {
    return {
        editable: true,
        state: EditorState.create({ doc, selection, plugins: [tabSelection] }),
        dispatch(tr) { this.state = this.state.apply(tr) },
    }
}

function select(view) {
    const mod = /Mac|iP(hone|[oa]d)/.test(globalThis.navigator?.platform) ? { metaKey: true } : { ctrlKey: true }
    return handleKeyDown(view, { key: 'a', ...mod })
}

function copiedLeaves(view) {
    const leaves = []
    view.state.selection.content().content.descendants(node => { if (node.isLeaf) leaves.push(node) })
    return leaves
}

function checkEdits(view, withBody) {
    assert.deepEqual(view.state.tr.deleteSelection().doc.toJSON(), withBody(paragraph()).toJSON())
    assert.deepEqual(view.state.tr.insertText('new').doc.toJSON(), withBody(paragraph('new')).toJSON())
}

test('a nested callout includes block formulas, diagrams and images at the edges of its selection', () => {
    const image = schema.node('image', { src: 'photo.png' })
    const line = schema.node('paragraph', null, [image, schema.text('caption'), image])
    const withBody = body => documentWith(quote([paragraph('outside'), callout(body)]))
    for (const body of [[formula, line, diagram], [line, rule], [rule, line], [line]]) {
        const doc = withBody(body)
        const view = mount(doc, TextSelection.create(doc, position(doc, line) + 3))
        assert.ok(select(view))
        const expected = body.flatMap(node => node === line ? line.children : [node])
        assert.deepEqual(copiedLeaves(view), expected)
        checkEdits(view, withBody)
    }
})

test('a panel containing only non-text blocks can be copied and cleared without touching either hidden neighbor', () => {
    const hidden = schema.node('tab', { title: 'Default', active: true }, paragraph('hidden before'))
    const last = schema.node('tab', { title: 'Last' }, paragraph('hidden after'))
    const withBody = body => documentWith(schema.node('tabs', null, [
        hidden, schema.node('tab', { title: 'Selected' }, body), last,
    ]))
    const doc = withBody([rule, diagram, formula])
    const view = mount(doc, NodeSelection.create(doc, position(doc, diagram)))
    assert.ok(select(view))
    assert.deepEqual(copiedLeaves(view), [rule, diagram, formula])
    checkEdits(view, withBody)
})

test('when a panel contains just one callout with one code block, each press changes what a replacement preserves', () => {
    const hidden = schema.node('tab', null, paragraph('hidden'))
    const withPanel = body => documentWith(schema.node('tabs', null, [schema.node('tab', null, body), hidden]))
    const block = code('x = 1')
    const doc = withPanel(callout(block))
    const view = mount(doc, TextSelection.create(doc, position(doc, block) + 2))
    assert.ok(select(view))
    assert.ok(view.state.tr.deleteSelection().doc.eq(withPanel(callout(code()))))
    assert.ok(view.state.tr.insertText('new').doc.eq(withPanel(callout(code('new')))))
    assert.ok(select(view))
    checkEdits(view, body => withPanel(callout(body)))
    assert.ok(select(view))
    checkEdits(view, withPanel)
})

test('a manual selection crossing two child scopes expands to their common quote in either direction', () => {
    const block = code('let x')
    const line = paragraph('tip')
    const withBody = body => documentWith(quote(body))
    const doc = withBody([paragraph('start'), block, callout(line), paragraph('end')])
    const a = position(doc, block) + 2
    const b = position(doc, line) + 2
    for (const selection of [TextSelection.create(doc, a, b), TextSelection.create(doc, b, a)]) {
        const view = mount(doc, selection)
        assert.ok(select(view))
        checkEdits(view, withBody)
    }
})

test('an already selected block and a gap after it belong to the parent, never the child', () => {
    const block = callout(paragraph('inner'))
    const withBody = body => documentWith(quote(body))
    for (const nested of [true, false]) {
        const doc = nested ? withBody([block, rule]) : documentWith(block)
        const start = position(doc, block)
        for (const selection of [NodeSelection.create(doc, start), new GapCursor(doc.resolve(start + block.nodeSize))]) {
            const view = mount(doc, selection)
            assert.equal(select(view), nested)
            if (nested) checkEdits(view, withBody)
            else assert.equal(view.state.selection, selection)
        }
    }
})

test('arrow keys collapse inside the visible panel, including from the surrounding quote', () => {
    const first = paragraph('abc')
    const last = paragraph('def')
    const current = schema.node('tab', null, [first, last])
    const hidden = schema.node('tab', null, paragraph('other'))
    const doc = documentWith(quote(schema.node('tabs', null, [hidden, current, hidden])))
    const start = position(doc, first) + 1
    const end = position(doc, last) + last.nodeSize - 1
    for (const expand of [false, true]) {
        for (const [key, expected] of [['ArrowLeft', start], ['ArrowUp', start], ['ArrowRight', end], ['ArrowDown', end]]) {
            const view = mount(doc, TextSelection.create(doc, start + 1))
            view.nodeDOM = pos => ({ hidden: doc.nodeAt(pos) === hidden })
            assert.ok(select(view))
            if (expand) assert.ok(select(view))
            assert.ok(handleKeyDown(view, { key }))
            assert.ok(view.state.selection.eq(TextSelection.create(doc, expected)))
        }
    }
})
