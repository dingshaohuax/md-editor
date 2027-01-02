import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getSchema } from '@tiptap/core'
import { history, undo } from '@tiptap/pm/history'
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CellSelection, TableMap, tableEditing } from '@tiptap/pm/tables'
import StarterKit from '@tiptap/starter-kit'
import { createVizelTableExtensions } from '@vizel/core'
import { createScopedSelectAllPlugin } from '../src/extensions/scoped-select-all/plugin.ts'
import { handleTableContentDelete, isWholeTableSelection } from '../src/extensions/scoped-select-all/table-selection.ts'

const schema = getSchema([StarterKit, ...createVizelTableExtensions({ controls: false })])
const paragraph = text => schema.node('paragraph', null, text ? schema.text(text) : null)
const row = (...cells) => schema.node('tableRow', null, cells)
const single = text => schema.node('table', null, row(schema.node('tableCell', null, paragraph(text))))

function merged(empty = false) {
    const cell = (type, text, colwidth, rowspan = 1) => schema.node(type, {
        colspan: colwidth.length, colwidth, rowspan, textAlign: 'right',
    }, empty ? paragraph() : [paragraph(text), paragraph('second line')])
    return schema.node('table', null, [
        row(cell('tableHeader', 'title', [100, 90]), cell('tableHeader', 'price', [80])),
        row(cell('tableCell', 'A', [100]), cell('tableCell', '12', [90, 80], 2)),
        row(cell('tableCell', 'B', [100])),
    ])
}

const before = paragraph('before')
const docWith = table => schema.node('doc', null, [before, table, paragraph('after')])

function mount(table, select = (doc, cells) => CellSelection.create(doc, cells[0], cells.at(-1))) {
    const doc = docWith(table)
    const cells = TableMap.get(table).map.map(offset => before.nodeSize + 1 + offset)
    const view = {
        editable: true,
        state: EditorState.create({
            doc, selection: select(doc, cells),
            plugins: [history(), tableEditing({ allowTableNodeSelection: true })],
        }),
        dispatch: tr => { view.state = view.state.apply(tr) },
    }
    return view
}

const mod = /Mac|iP(hone|[oa]d)/.test(globalThis.navigator?.platform) ? { metaKey: true } : { ctrlKey: true }

test('typing or composing after selecting the whole table writes to the top-left cell', () => {
    const { props } = createScopedSelectAllPlugin({ containers: [], tables: true, selectionClass: null })
    for (const composing of [false, true]) {
        const table = merged()
        const view = mount(table, (doc, cells) => CellSelection.create(doc, cells[2]))
        assert.ok(props.handleKeyDown(view, { key: 'a', ...mod }))
        assert.ok(view.state.selection.content().content.firstChild.eq(table))
        if (composing) {
            view.dom = {}
            props.handleDOMEvents.compositionstart(view, { type: 'compositionstart', target: view.dom })
            assert.ok(view.state.selection.empty)
        }
        view.dispatch(view.state.tr.insertText('新'))
        const result = view.state.doc.child(1)
        assert.equal(result.firstChild.firstChild.textContent, '新')
        assert.equal(result.textContent, '新')
    }
})

test('Delete and Backspace clear all cells in one undoable edit, keeping header, spans, widths and alignment', () => {
    for (const key of ['Delete', 'Backspace']) {
        for (const modifiers of [{}, mod]) {
            const view = mount(merged(), (doc, cells) => CellSelection.create(doc, cells.at(-1), cells[0]))
            const original = view.state.doc
            assert.ok(isWholeTableSelection(view.state.selection))
            assert.ok(handleTableContentDelete(view, { key, ...modifiers }))
            assert.ok(view.state.doc.eq(docWith(merged(true))))
            assert.ok(undo(view.state, view.dispatch))
            assert.ok(view.state.doc.eq(original))
        }
    }
})

test('a one-cell table survives deletion even when the cell is already empty', () => {
    const view = mount(single('text'))
    assert.ok(handleTableContentDelete(view, { key: 'Delete' }))
    const cleared = view.state
    assert.ok(cleared.doc.eq(docWith(single())))
    assert.ok(handleTableContentDelete(view, { key: 'Backspace' }))
    assert.equal(view.state, cleared)
})

test('selecting all text in the only cell still permits normal text replacement and deletion', () => {
    const view = mount(single('text'), (doc, cells) => TextSelection.create(doc, cells[0] + 2, cells[0] + 6))
    assert.equal(handleTableContentDelete(view, { key: 'Backspace' }), false)
    assert.ok(view.state.tr.insertText('new').doc.eq(docWith(single('new'))))
    assert.ok(view.state.tr.deleteSelection().doc.eq(docWith(single())))
})

test('native cut clears cell contents without removing the table', () => {
    for (const [table, empty] of [[merged(), merged(true)], [single('text'), single()]]) {
        const view = mount(table)
        assert.ok(view.state.selection.content().content.firstChild.eq(table))
        view.dispatch(view.state.tr.deleteSelection().setMeta('uiEvent', 'cut'))
        assert.ok(view.state.doc.eq(docWith(empty)))
    }
})

test('partial rows, columns, text and explicit table node selection keep their existing deletion behavior', () => {
    for (const select of [
        (doc, cells) => CellSelection.create(doc, cells[0], cells[2]),
        (doc, cells) => CellSelection.create(doc, cells[0], cells[6]),
        (doc, cells) => TextSelection.create(doc, cells[0] + 2, cells[0] + 3),
        doc => NodeSelection.create(doc, before.nodeSize),
    ]) {
        const view = mount(merged(), select)
        const initial = view.state
        assert.equal(handleTableContentDelete(view, { key: 'Delete' }), false)
        assert.equal(view.state, initial)
    }
})

test('unrelated keys, handled events, composition and read-only views leave selected cells untouched', () => {
    const view = mount(merged())
    const initial = view.state
    for (const options of [{ key: 'x', ctrlKey: true }, { shiftKey: true }, { altKey: true }, { isComposing: true }, { defaultPrevented: true }]) {
        assert.equal(handleTableContentDelete(view, { key: 'Delete', ...options }), false)
    }
    assert.equal(handleTableContentDelete({ ...view, composing: true }, { key: 'Delete' }), false)
    assert.equal(handleTableContentDelete({ ...view, editable: false }, { key: 'Delete' }), false)
    assert.equal(view.state, initial)
})
