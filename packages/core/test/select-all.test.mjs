import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Editor, Node } from '@tiptap/core'
import { undo, undoDepth } from '@tiptap/pm/history'
import { AllSelection, Selection, TextSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import StarterKit from '@tiptap/starter-kit'
import { createVizelTableExtensions } from '@vizel/core'
import Callout from '../src/extensions/callout.ts'
import { createCustomBlock } from '../src/extensions/custom-block/node.ts'
import { createCustomBlockRegistry } from '../src/extensions/custom-block/registry.ts'
import { tabSelection, selectPanel } from '../src/extensions/editable-tabs/actions.ts'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import { ScopedSelectAll } from '../src/extensions/scoped-select-all/index.ts'
import { Tab, Tabs } from '../src/extensions/tabs.ts'

const mac = /Mac|iP(hone|[oa]d)/.test(navigator.platform)
const select = { key: 'a', ctrlKey: !mac, metaKey: mac }
const node = (type, ...content) => ({ type, content })
const text = text => ({ type: 'text', text })
const p = value => value ? node('paragraph', text(value)) : node('paragraph')
const code = value => ({ ...node('codeBlock', ...p(value).content), attrs: { language: 'js' } })
const panel = (...blocks) => node('tab', ...blocks)
const cell = (...blocks) => node('tableCell', ...blocks)
const row = (...cells) => node('tableRow', ...cells)

function createEditor(t, extensions, ...blocks) {
    const editor = new Editor({
        element: null,
        extensions: [StarterKit.configure({ trailingNode: false }), ...extensions],
        content: node('doc', ...blocks),
    })
    t.after(() => editor.destroy())
    // Headless editors do not install the keymaps, history or clearDocument plugin until mounted.
    editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
    return editor
}

function mount(t, ...blocks) {
    return createEditor(t, [
        ScopedSelectAll.configure({ containers: ['blockquote', 'codeBlock', 'callout', 'tab'] }),
        Callout, Tabs.extend({ addProseMirrorPlugins: () => [tabSelection] }), Tab,
        ...createVizelTableExtensions({ controls: false }),
    ], ...blocks)
}

function scopedProps({ state }) {
    return state.plugins.find(plugin => plugin.key.startsWith('scopedSelectAll$')).props
}

function press({ view }, event = select) {
    assert.ok(view.state.plugins.some(plugin => plugin.props.handleKeyDown?.(view, event)))
    return view.state.selection
}

test('standalone scopes work without tables and each editor gets its own container names', t => {
    const extensions = [
        Node.create({ name: 'box', group: 'block', content: 'block+' }),
        Node.create({ name: 'caption', group: 'block', content: 'inline*' }),
    ]
    const body = node('blockquote', node('box', node('caption', text('sample'))))
    const custom = ScopedSelectAll.configure({ containers: ['box', 'caption'] })
    const first = createEditor(t, [...extensions, custom], body, p('after'))
    const second = createEditor(t, [ScopedSelectAll, ...extensions], body, p('after'))
    assert.equal(press(first).$from.parent.type.name, 'caption')
    assert.equal(press(second).$from.parent.type.name, 'blockquote')
    assert.equal(press(first).$from.parent.type.name, 'box')
    assert.ok(press(first) instanceof AllSelection)
    assert.ok(press(second) instanceof AllSelection)
})

test('selecting a memo targets only its Markdown body and preserves its attributes on delete', t => {
    const registry = createCustomBlockRegistry([{ name: 'memo', label: '便签', content: 'markdown' }])
    const editor = createEditor(t, [
        ScopedSelectAll.configure({ containers: ['customContainer'] }),
        createCustomBlock(registry), EditorMarkdown,
    ], p())
    editor.commands.setContent(':::memo{color="red"}\n你好\n\n第二段\n:::\n\n尾段', { contentType: 'markdown' })
    editor.commands.setTextSelection(3)
    const body = press(editor)
    assert.equal(body.$from.parent.type.name, 'customContainer')
    assert.equal(editor.state.doc.textBetween(body.from, body.to, '|'), '你好|第二段')
    assert.ok(press(editor) instanceof AllSelection)

    editor.commands.setTextSelection(3)
    press(editor)
    press(editor, { key: 'Delete' })
    assert.equal(editor.getMarkdown(), ':::memo{color="red"}\n\n:::\n\n尾段')
})

test('selectAllInScope supports can() and chaining without changing selectAll', t => {
    const editor = createEditor(t, [ScopedSelectAll], node('blockquote', code('abc')), p('after'))
    editor.commands.setTextSelection(3)
    const initial = editor.state.selection
    assert.ok(editor.can().selectAllInScope())
    assert.equal(editor.state.selection, initial)
    assert.ok(editor.commands.selectAll())
    assert.ok(editor.state.selection instanceof AllSelection)
    assert.ok(editor.chain().setTextSelection(3).selectAllInScope().run())
    assert.equal(editor.state.selection.$from.parent.type.name, 'codeBlock')
    assert.deepEqual([editor.state.selection.from, editor.state.selection.to], [2, 5])
    assert.ok(editor.commands.selectAllInScope())
    assert.equal(editor.state.selection.$from.parent.type.name, 'blockquote')
    assert.ok(editor.commands.selectAllInScope())
    assert.ok(editor.state.selection instanceof AllSelection)
})

test('restoring a saved block selection and collapsing it works without a DOM', t => {
    const editor = createEditor(t, [ScopedSelectAll], node('blockquote', code('abc')), p('after'))
    const saved = { type: 'mdEditorBlockContent', from: 1, to: 6 }
    const restored = Selection.fromJSON(editor.state.doc, saved)
    editor.view.dispatch(editor.state.tr.setSelection(restored))
    assert.deepEqual(editor.state.selection.toJSON(), saved)
    assert.equal(press(editor, { key: 'ArrowRight' }).from, 5)
})

test('an empty custom textblock highlights itself and supports opting out of the decoration', t => {
    const caption = Node.create({ name: 'caption', group: 'block', content: 'inline*' })
    for (const selectionClass of ['custom-scope', null]) {
        const ext = ScopedSelectAll.configure({ containers: ['caption'], selectionClass })
        const editor = createEditor(t, [caption, ext], node('caption'), p('after'))
        assert.ok(press(editor).empty)
        const decorations = scopedProps(editor).decorations(editor.state)?.find() ?? []
        assert.deepEqual(decorations.map(d => [d.from, d.to, d.type.attrs.class]), selectionClass ? [[0, 2, selectionClass]] : [])
        assert.ok(press(editor) instanceof AllSelection)
    }
})

test('plain text separates body paragraphs once, keeping empty paragraphs and code line breaks', t => {
    const list = node('bulletList', node('listItem', p('one')), node('listItem', p('two')))
    const table = node('table', row(cell(p('a')), cell(list)))
    const editor = mount(t, node('blockquote', table, p(), code('x\n\ny')), p('after'))
    const serializers = editor.state.plugins.map(plugin => plugin.props.clipboardTextSerializer).filter(Boolean)
    const copy = slice => serializers.reduce((text, serialize) => text || serialize(slice, editor.view), '')
    press(editor)
    const cells = press(editor).content()
    assert.equal(copy(cells), 'a\n\none\n\ntwo')
    const body = press(editor).content()
    assert.equal(copy(body), 'a\n\none\n\ntwo\n\n\n\nx\n\ny')
    // The block menu can copy a different slice while this selection stays active.
    assert.equal(scopedProps(editor).clipboardTextSerializer(cells, editor.view), '')
})

test('table handling precedes native deletion and can be disabled without replacing the native keymap', t => {
    for (const tables of [true, false]) {
        const ext = tables ? ScopedSelectAll : ScopedSelectAll.configure({ tables: false })
        const editor = createEditor(t, [ext, ...createVizelTableExtensions({ controls: false })],
            node('table', row(cell(p('value')))), p('after'))
        if (tables) {
            assert.ok(press(editor) instanceof TextSelection)
            assert.ok(press(editor) instanceof CellSelection)
        } else {
            assert.ok(press(editor) instanceof AllSelection)
            editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, 2)))
        }
        press(editor, { key: 'Delete' })
        assert.equal(editor.state.doc.firstChild.type.name, tables ? 'table' : 'paragraph')
        assert.equal(editor.state.doc.textContent, 'after')
    }
})

test('code → multi-paragraph cell → table → callout → panel → document, one step per key press', t => {
    const table = node('table', row(node('tableHeader', p('header')), node('tableHeader', p('label'))),
        row(cell(p('intro'), code('a\nb\n')), cell(p('other'))))
    const editor = mount(t, node('tabs',
        panel(p('hidden')), panel(p('top'), node('callout', p('note'), table)), panel(p('hidden too'))), p('end'))
    const { doc } = editor.state
    let pos
    doc.descendants((n, start) => { if (n.type.name === 'codeBlock') pos = start + 1 })
    editor.commands.setTextSelection({ from: pos + 1, to: pos + 3 })
    const codeRange = press(editor)
    assert.ok(codeRange instanceof TextSelection)
    assert.equal(doc.textBetween(codeRange.from, codeRange.to), 'a\nb\n')
    assert.equal(press(editor, { ...select, repeat: true }), codeRange)
    const one = press(editor)
    assert.equal(doc.textBetween(one.from, one.to), 'introa\nb\n')
    const allCells = press(editor)
    assert.ok(allCells instanceof CellSelection && allCells.isRowSelection() && allCells.isColSelection())
    assert.equal(allCells.ranges.length, 4)
    assert.equal(press(editor).$from.parent.type.name, 'callout')
    const current = press(editor)
    assert.equal(current.$from.parent.type.name, 'tab')
    assert.equal(current.content().content.textBetween(0, current.to - current.from), 'topnoteheaderlabelintroa\nb\nother')
    assert.ok(press(editor) instanceof AllSelection)
    assert.ok(press(editor) instanceof AllSelection)
    assert.equal(editor.state.doc, doc)
    assert.equal(undoDepth(editor.state), 0)
})

test('table headers, selected rows, columns and reverse selections expand without shrinking to the head cell', t => {
    const editor = mount(t, node('table', row(node('tableHeader', p('title')), node('tableHeader', p('b'))),
        row(cell(p('c')), cell(p('d')))))
    const { doc } = editor.state
    const cells = []
    doc.descendants((n, pos) => { if (['tableHeader', 'tableCell'].includes(n.type.name)) cells.push(pos) })
    const title = press(editor)
    assert.equal(doc.textBetween(title.from, title.to), 'title')
    for (const [a, b] of [[0, 1], [3, 1], [2, 2], [3, 0]]) {
        editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(doc, cells[a], cells[b])))
        if (a !== 3 || b !== 0) assert.equal(press(editor).ranges.length, 4)
        assert.ok(press(editor) instanceof AllSelection)
    }
})

test('empty code, panels and 1×1 cells stay local, including after moving the caret or switching panels', t => {
    const editor = mount(t, node('tabs', panel(code()), panel(p()), panel(node('table', row(cell(p()))))), p('end'))
    const { doc } = editor.state
    for (let i = 0; i < 3; i++) {
        const tr = editor.state.tr
        selectPanel(tr, 0, i)
        editor.view.dispatch(tr)
        assert.ok(press(editor).empty)
        assert.ok(press(editor, { key: 'Backspace' }).empty)
        assert.ok(editor.state.doc.eq(doc))
        assert.ok(press(editor).empty)
        if (i === 2) assert.ok(press(editor) instanceof CellSelection)
        if (i !== 1) assert.equal(press(editor).$from.parent.type.name, 'tab')
        if (i !== 0) assert.ok(press(editor) instanceof AllSelection)
    }
})

test('Backspace, Delete and cut keep a lone container, including a selection bounded by non-text blocks', t => {
    for (const block of [code('abc'), node('blockquote', p('abc')), node('callout', node('horizontalRule'), p('abc'), node('horizontalRule'))]) {
        const editor = mount(t, block)
        const { doc } = editor.state
        editor.commands.setTextSelection(block.type === 'codeBlock' ? 2 : 3)
        const selection = press(editor)
        assert.ok(Selection.fromJSON(doc, selection.toJSON()).eq(selection))
        // Each subsequent deletion uses the selection restored by undo.
        for (const key of ['Delete', 'Backspace', 'cut']) {
            if (key === 'cut') editor.view.dispatch(editor.state.tr.deleteSelection().setMeta('uiEvent', 'cut'))
            else press(editor, { key })
            assert.ok(editor.state.doc.firstChild.sameMarkup(doc.firstChild))
            assert.equal(editor.state.doc.textContent, '')
            assert.ok(editor.state.selection.empty)
            assert.ok(undo(editor.state, editor.view.dispatch))
            assert.ok(editor.state.doc.eq(doc))
            assert.ok(editor.state.selection.eq(selection))
        }
    }
})

test('undo restores the empty scope highlight and the next select-all expands outward', t => {
    for (const block of [code(), node('blockquote', p()), node('tabs', panel(p()))]) {
        const editor = mount(t, block, p('end'))
        const highlight = () => scopedProps(editor).decorations(editor.state)?.find().map(d => [d.from, d.to])
        assert.ok(press(editor).empty)
        const before = highlight()
        assert.ok(before?.length)
        editor.view.dispatch(editor.state.tr.insertText('x'))
        assert.ok(undo(editor.state, editor.view.dispatch))
        assert.deepEqual(highlight(), before)
        assert.ok(press(editor) instanceof AllSelection)
    }
})

test('formatting a selected paragraph preserves its container when deleting', t => {
    const editor = mount(t, node('blockquote', p('abc')))
    press(editor)
    editor.commands.toggleBold()
    press(editor, { key: 'Delete' })
    assert.equal(editor.state.doc.toString(), 'doc(blockquote(paragraph))')
})

test('plain text, headings and lists still select the document', t => {
    for (const block of [p('abc'), node('heading', text('title')), node('bulletList', node('listItem', p('item')))]) {
        const editor = mount(t, block, p('end'))
        assert.ok(press(editor) instanceof AllSelection)
    }
})

test('a reverse full text selection expands, partial selections remain local and unrelated keys are ignored', t => {
    const { view } = mount(t, node('blockquote', code('abc')), p('outside'))
    const { handleKeyDown } = scopedProps(view)
    for (const event of [{ ctrlKey: false, metaKey: false }, { key: 'x' }, { key: 'A', shiftKey: true }, { altKey: true },
        { ctrlKey: mac, metaKey: !mac }, { isComposing: true }, { defaultPrevented: true }]) {
        assert.equal(handleKeyDown(view, { ...select, ...event }), false)
    }
    for (const options of [{ editable: false }, { editable: true, composing: true }]) {
        assert.equal(handleKeyDown({ ...options, state: view.state }, select), false)
    }
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 5, 2)))
    assert.equal(press({ view }).$from.parent.type.name, 'blockquote')
})

test('IME and virtual keyboard replace only the selected body, even when it starts with a code toolbar', t => {
    for (const type of ['compositionstart', 'beforeinput']) {
        const editor = mount(t, node('tabs', panel(p('hidden')), panel(node('callout', code('sample'), p('tail')), p('next'))))
        const tr = editor.state.tr
        selectPanel(tr, 0, 1)
        editor.view.dispatch(tr)
        press(editor)
        const selection = press(editor)
        const props = scopedProps(editor)
        const decorations = props.decorations(editor.state).find()
        assert.ok(decorations.some(d => d.from === selection.from && d.to === d.from))
        assert.equal(selection.content().content.textBetween(0, selection.to - selection.from), 'sampletail')
        const view = { dom: {}, editable: true, state: editor.state, dispatch: editor.view.dispatch }
        const event = { type, inputType: 'insertText', data: '你好', cancelable: true, preventDefault() { this.defaultPrevented = true } }
        const input = props.handleDOMEvents[type]
        assert.equal(input(view, { ...event, target: {} }), false)
        assert.equal(editor.state.selection, selection)
        event.target = view.dom
        assert.equal(input(view, event), type === 'beforeinput')
        if (type === 'compositionstart') {
            assert.ok(editor.state.selection.empty)
            assert.equal(editor.state.selection.$from.parent.type.name, 'paragraph')
            editor.view.dispatch(editor.state.tr.insertText('你好'))
        } else assert.ok(event.defaultPrevented)
        const tabs = editor.state.doc.firstChild
        assert.equal(tabs.firstChild.textContent, 'hidden')
        assert.equal(tabs.lastChild.firstChild.type.name, 'callout')
        assert.equal(tabs.lastChild.firstChild.textContent, '你好')
        assert.equal(tabs.lastChild.lastChild.textContent, 'next')
    }
})
