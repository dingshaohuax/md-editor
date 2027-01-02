import assert from 'node:assert/strict'
import { test } from 'node:test'
import { history } from '@tiptap/pm/history'
import { TableMap } from '@tiptap/pm/tables'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { createVizelTableExtensions, vizelDefaultNodeTypes } from '@vizel/core'
import { firstRowHandleOffset, isInContainerGutter } from '../src/components/block-menu/handle-position.ts'
import { createBlockMenuPlugin, setBlockMenuHighlight } from '../src/components/block-menu/plugin.ts'
import { getTurnIntoOptions, imageInsertionPosition, insertBlock, insertTabs, turnIntoBlock } from '../src/components/block-menu/target.ts'
import { Attachment } from '../src/extensions/attachment.ts'
import { blockInsertionRange } from '../src/extensions/block-insert.ts'
import { createCustomBlock } from '../src/extensions/custom-block/node.ts'
import { createCustomBlockRegistry } from '../src/extensions/custom-block/registry.ts'
import { customBlockTouch } from '../src/extensions/custom-block/touch.ts'
import { insertUploadedBatch } from '../src/extensions/file-insert.ts'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownImage, { insertImages } from '../src/extensions/image.ts'
import MarkdownInlineMath from '../src/extensions/inline-math.ts'
import { mediaExtensions } from '../src/extensions/media.ts'
import { Tab, Tabs } from '../src/extensions/tabs.ts'

const heading = vizelDefaultNodeTypes.find(type => type.name === 'heading1')
const paragraph = text => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })

function rowElement(tag, height, lineHeight, top = 0) {
    return {
        ownerDocument: { defaultView: {
            matchMedia: () => ({ matches: true }),
            getComputedStyle: row => row.style,
        } },
        style: { lineHeight, paddingTop: '0px', borderTopWidth: '0px' },
        matches: selector => selector.split(/,\s*/).includes(tag),
        getBoundingClientRect: () => ({ top, height }),
    }
}

test('desktop handles follow the first line even when paragraphs or headings wrap', () => {
    assert.equal(firstRowHandleOffset(rowElement('p', 72, '24px'), 28), -2)
    assert.equal(firstRowHandleOffset(rowElement('h2', 108, '36px'), 28), 4)
    const heading = rowElement('h3', 64, 'normal')
    heading.ownerDocument.createRange = () => ({
        selectNodeContents() {},
        getClientRects: () => [{ top: 4, height: 24 }, { top: 36, height: 24 }],
    })
    assert.equal(firstRowHandleOffset(heading, 28), 2)
})

test('container handles stay at the top regardless of their header or first child', () => {
    for (const tag of ['blockquote', '.md-editor-callout', '.md-editor-tabs', '.node-customContainer',
        '.md-editor-custom-container', '.md-editor-code-block', '.vizel-diagram']) {
        const block = rowElement(tag, 116, '24px', 100)
        block.firstElementChild = rowElement('p', 48, '24px', 114)
        block.querySelector = () => rowElement('[contenteditable="false"]', 42, '24px', 101)
        assert.equal(firstRowHandleOffset(block, 18), 0, tag)
        block.ownerDocument.defaultView.matchMedia = () => ({ matches: false })
        assert.equal(firstRowHandleOffset(block, 18), 0, tag)
    }
})

test('narrow screens center text handles and keep list handles at the top', () => {
    const paragraph = rowElement('p', 44, '22px')
    paragraph.ownerDocument.defaultView.matchMedia = () => ({ matches: false })
    assert.equal(firstRowHandleOffset(paragraph, 18), 2)
    paragraph.style.lineHeight = '18px'
    assert.equal(firstRowHandleOffset(paragraph, 18), 0)

    const list = rowElement('ul', 116, '24px', 100)
    list.firstElementChild = rowElement('li', 48, '24px', 110)
    list.firstElementChild.firstElementChild = rowElement('p', 48, '24px', 110)
    assert.equal(firstRowHandleOffset(list, 28), 8)
    list.ownerDocument.defaultView.matchMedia = () => ({ matches: false })
    assert.equal(firstRowHandleOffset(list, 28), 0)
})

test('the left edge targets the nearest container without taking over its child handle', () => {
    // A quote inside a callout has three targets on the same line.
    const container = (selector, left) => ({
        closest: selectors => selectors.split(', ').includes(selector) ? { getBoundingClientRect: () => ({ left }) } : null,
    })
    const parents = [null, container('.md-editor-callout', 32), container('blockquote', 74)]
    const view = { nodeDOM: pos => ({ parentElement: parents[pos] }) }
    const candidates = [2, 1, 0].map(pos => ({ pos, depth: pos + 1, view }))
    const target = x => candidates.find(context => !isInContainerGutter(context, x)).depth

    assert.equal(target(30), 1) // Outside the callout.
    assert.equal(target(36), 1) // Callout border.
    assert.equal(target(60), 2) // Quote handle inside the callout.
    assert.equal(target(77), 2) // Quote border.
    assert.equal(target(100), 3) // Paragraph handle inside the quote.

    // The tab panel's handle sits outside the frame.
    parents[2] = container('.md-editor-tabs', 32)
    assert.equal(target(30), 3)
})

function openSecondBlock(t, ...texts) {
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, Attachment, Tabs, Tab],
        content: { type: 'doc', content: texts.map(paragraph) },
    })
    // Tiptap reports an unmounted editor as destroyed even while it accepts transactions.
    t.mock.getter(editor, 'isDestroyed', () => false)
    t.after(() => editor.destroy())
    const { doc } = editor.state
    return { editor, pos: doc.firstChild.nodeSize, node: doc.child(1) }
}

function assertSkipped(target) {
    const { editor } = target
    const { doc, selection } = editor.state
    turnIntoBlock(target, heading)
    assert.ok(editor.state.doc === doc)
    assert.ok(editor.state.selection === selection)
}

test('conversion options follow the menu block and its ancestors without moving the caret', t => {
    const { editor } = openSecondBlock(t, 'code', 'text')
    editor.commands.setCodeBlock()
    const { doc, selection } = editor.state
    const options = vizelDefaultNodeTypes.filter(({ name }) => !name.startsWith('heading'))
    const choices = pos => getTurnIntoOptions({ editor, pos, node: editor.state.doc.nodeAt(pos) }, options).map(type => type.name)
    const second = doc.firstChild.nodeSize
    assert.ok(choices(second).includes('codeBlock'))
    assert.ok(!choices(0).includes('codeBlock'))
    assert.equal(editor.state.selection, selection)
    editor.commands.setTextSelection(second + 1)
    assert.ok(!choices(0).includes('codeBlock'))

    editor.commands.setContent({ type: 'doc', content: [
        paragraph('outside'),
        { type: 'blockquote', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('inside')] }] }] },
    ] })
    editor.commands.setTextSelection(1)
    const nested = choices(editor.state.doc.firstChild.nodeSize + 2)
    assert.deepEqual(nested, ['paragraph', 'orderedList', 'taskList', 'codeBlock'])
})

test('menu images stay inside a table paragraph on Markdown reload and after ordinary nonempty blocks', t => {
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, MarkdownImage, ...createVizelTableExtensions({ controls: false }), EditorMarkdown],
        contentType: 'markdown',
        content: '| Heading |\n| --- |\n| Body |\n\nOther',
    })
    t.mock.getter(editor, 'isDestroyed', () => false)
    t.after(() => editor.destroy())
    const targets = []
    editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'paragraph') targets.push({ editor, node, pos })
    })
    const [header, body, other] = targets
    assert.equal(imageInsertionPosition(other), other.pos + other.node.nodeSize)
    for (const target of [body, header]) {
        const position = imageInsertionPosition(target)
        assert.equal(position, target.pos + target.node.nodeSize - 1)
        assert.ok(insertImages(editor, position, [{ src: './photo.png', alt: '' }], { fromBlockMenu: true }))
        assert.equal(imageInsertionPosition(target), null)
    }
    const before = editor.state.doc
    const saved = editor.getMarkdown()
    assert.doesNotMatch(saved, /<br>/)
    editor.commands.setContent(saved, { contentType: 'markdown' })
    assert.ok(editor.state.doc.eq(before))
})

test('inserting tabs preserves surrounding text and places the caret in the first panel', t => {
    const target = openSecondBlock(t, 'before', 'target', 'after')
    const { editor } = target
    editor.registerPlugin(history())
    const original = editor.state.doc
    insertTabs(target)

    const { doc, selection } = editor.state
    assert.equal(doc.toString(), 'doc(paragraph("before"), paragraph("target"), tabs(tab(paragraph), tab(paragraph)), paragraph("after"))')
    const tabs = doc.child(2)
    assert.deepEqual(tabs.children.map(tab => tab.attrs.title), ['选项卡 1', '选项卡 2'])
    assert.ok(selection.empty)
    assert.equal(selection.$from.parent, tabs.firstChild.firstChild)
    assert.ok(editor.commands.undo())
    assert.ok(editor.state.doc.eq(original))
})

test('tabs replace a blank paragraph and a stale menu cannot insert a second group', t => {
    const target = openSecondBlock(t, 'before', '', 'after')
    const { editor } = target
    insertTabs(target)
    const { doc, selection } = editor.state
    assert.equal(doc.toString(), 'doc(paragraph("before"), tabs(tab(paragraph), tab(paragraph)), paragraph("after"))')
    assert.equal(selection.$from.parent, doc.child(1).firstChild.firstChild)

    insertTabs(target)
    assert.equal(editor.state.doc, doc)
    assert.equal(editor.state.selection, selection)
})

test('the panel menu inserts a code block in place and a new tabs group after the existing one', t => {
    const target = openSecondBlock(t, 'before', '', 'after')
    const { editor } = target
    insertTabs(target)
    const selectedBlock = () => {
        const { $from } = editor.state.selection
        return { editor, pos: $from.before(), node: $from.parent }
    }

    const end = target.pos + editor.state.doc.child(1).nodeSize
    assert.deepEqual(blockInsertionRange(selectedBlock(), 'customBlock'), { from: end, to: end })
    insertBlock(selectedBlock(), { type: 'codeBlock' }, 1)
    const group = editor.state.doc.child(1)
    assert.equal(group.toString(), 'tabs(tab(codeBlock), tab(paragraph))')
    assert.equal(editor.state.selection.$from.parent, group.firstChild.firstChild)

    insertTabs(selectedBlock())
    assert.equal(editor.state.doc.child(1), group)
    assert.equal(editor.state.doc.child(2).type.name, 'tabs')
    assert.equal(editor.state.doc.child(3).textContent, 'after')
})

function checkTouchSorting(t, block) {
    const registry = createCustomBlockRegistry([{
        name: 'poll', unique: true,
        parse: line => /^@poll\((\d+)\)$/.exec(line)?.[1] ?? null,
        serialize: id => `@poll(${id})`,
    }, { name: 'memo', label: '便签', content: 'markdown' }])
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, createCustomBlock(registry)],
        content: { type: 'doc', content: [
            block,
            { type: 'blockquote', content: [paragraph('quoted')] },
            paragraph('last'),
        ] },
    })
    t.after(() => editor.destroy())
    editor.registerPlugin(history())
    const { doc } = editor.state
    const target = { editor, pos: 0, node: doc.firstChild }
    t.mock.getter(editor, 'isDestroyed', () => false)
    assertSkipped(target)

    const handle = new EventTarget()
    handle.setPointerCapture = () => {}
    const view = {
        editable: true,
        root: { elementFromPoint: () => null },
        get state() { return editor.state },
        dispatch: tr => editor.view.dispatch(tr),
        dom: {
            ownerDocument: { createElement: () => ({ style: {}, remove() {} }) },
            parentElement: { append() {}, getBoundingClientRect: () => ({ top: 0 }) },
        },
        posAtCoords: ({ top }) => ({ pos: top < 60 ? target.node.nodeSize + 2 : doc.content.size - 1 }),
        nodeDOM: () => ({ getBoundingClientRect: () => ({ top: 60, bottom: 100 }) }),
        coordsAtPos: () => ({ top: 100 }),
    }
    const plugin = customBlockTouch(handle, () => target).spec.view(view)
    t.after(() => plugin.destroy())
    function drag(y, onMove) {
        const fire = (type, clientY) => handle.dispatchEvent(Object.assign(new Event(type), {
            pointerType: 'touch', pointerId: 1, isPrimary: true, clientY,
        }))
        fire('pointerdown', 0)
        fire('pointermove', y)
        onMove?.()
        fire('pointerup', y)
    }
    drag(40)
    drag(95, () => { view.editable = false })
    assert.equal(editor.state.doc, doc)
    view.editable = true
    drag(95)
    assert.equal(editor.state.doc.lastChild, target.node)
    assert.equal(editor.state.selection.node, target.node)
    assert.ok(editor.commands.undo())
    assert.ok(editor.state.doc.eq(doc))
    assert.ok(editor.commands.redo())
    assert.ok(editor.state.doc.lastChild.eq(target.node))
}

test('touch sorting moves one reference, rejects nested drops and preserves undo', t => {
    checkTouchSorting(t, { type: 'customBlock', attrs: { kind: 'poll', id: '17' } })
})

test('touch sorting moves the entire editable container and its body', t => {
    checkTouchSorting(t, { type: 'customContainer', attrs: { kind: 'memo' }, content: [paragraph('text')] })
})

test('an attachment upload shifts the menu target and undo restores it', t => {
    const target = openSecondBlock(t, 'a', 'b')
    const { editor, pos, node } = target
    editor.registerPlugin(history())
    const tr = editor.state.tr
    const file = new File(['contents'], 'a.pdf', { type: 'application/pdf' })
    assert.ok(insertUploadedBatch(tr, 2, [{ file, kind: 'attachment', src: '/files/a.pdf' }]))
    editor.view.dispatch(tr)
    assert.equal(editor.state.doc.nodeAt(pos), null)
    assert.equal(editor.state.doc.nodeAt(pos + 1), node)
    assertSkipped(target)

    assert.ok(editor.commands.undo())
    turnIntoBlock(target, heading)
    assert.equal(editor.state.doc.toString(), 'doc(paragraph("a"), heading("b"))')
})

test('conversion skips an identical sibling at the old position and a shorter replacement document', t => {
    const target = openSecondBlock(t, 'a', 'b', 'b')
    const { editor, pos, node } = target
    editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize))
    assert.ok(editor.state.doc.nodeAt(pos).eq(node))
    assertSkipped(target)

    editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph' }] })
    assert.ok(pos > editor.state.doc.content.size)
    assertSkipped(target)
})

test('conversion skips a read-only or destroyed editor even if the block still matches', t => {
    const target = openSecondBlock(t, 'a', 'b')
    target.editor.setEditable(false)
    assertSkipped(target)

    target.editor.setEditable(true)
    t.mock.restoreAll()
    target.editor.destroy()
    assertSkipped(target)
})

test('opening and closing a block menu updates the highlight and handle together without reconfiguring plugins', t => {
    const { editor, pos, node } = openSecondBlock(t, 'a', 'b')
    const plugin = createBlockMenuPlugin()
    editor.registerPlugin(plugin)
    const { plugins, doc, selection } = editor.state
    const ranges = () => plugin.props.decorations(editor.state).find().map(d => [d.from, d.to])
    const locks = []
    editor.on('transaction', ({ transaction }) => locks.push(transaction.getMeta('lockDragHandle')))

    assert.deepEqual(ranges(), [])
    setBlockMenuHighlight(editor, { pos, node, tableTarget: null })
    assert.deepEqual(ranges(), [[pos, pos + node.nodeSize]])
    assert.equal(editor.state.doc, doc)
    assert.equal(editor.state.selection, selection)
    assert.equal(editor.state.plugins, plugins)
    editor.view.dispatch(editor.state.tr.insertText('x', 1))
    assert.deepEqual(ranges(), [[pos + 1, pos + 1 + node.nodeSize]])

    setBlockMenuHighlight(editor, null)
    assert.deepEqual(ranges(), [])
    assert.deepEqual(locks, [true, undefined, false])
    assert.equal(editor.state.plugins, plugins)
})

test('a block menu highlights standalone media without changing the paragraph targeted by its actions', t => {
    const space = { type: 'text', text: '  ' }
    const image = { type: 'image' }
    const cases = [
        ...['image', 'audio', 'video', 'attachment', 'inlineMath'].map(type => ({ content: [{ type }], offset: 1 })),
        { content: [space, image, space], offset: 3 },
        { content: [image, { type: 'text', text: 'caption' }] },
        { content: [image, image] },
        { content: [image, { type: 'hardBreak' }] },
    ]
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, MarkdownImage, Attachment, MarkdownInlineMath, ...mediaExtensions],
        content: { type: 'doc', content: cases.map(({ content }) => ({ type: 'paragraph', content })) },
    })
    t.mock.getter(editor, 'isDestroyed', () => false)
    t.after(() => editor.destroy())
    const plugin = createBlockMenuPlugin()
    editor.registerPlugin(plugin)
    editor.commands.setNodeSelection(1)
    const { doc, selection } = editor.state
    doc.forEach((node, pos, index) => {
        const target = Object.freeze({ editor, pos, node, tableTarget: null })
        setBlockMenuHighlight(editor, target)
        const { offset } = cases[index]
        const end = pos + node.nodeSize
        const range = offset ? [pos + offset, pos + offset + 1] : [pos, end]
        const highlights = plugin.props.decorations(editor.state).find().map(d => [d.type.attrs.class, d.from, d.to])
        assert.deepEqual(highlights, [['md-editor-block-highlight', ...range]], node.toString())
        assert.deepEqual(blockInsertionRange(target), { from: end, to: end })
        assert.equal(editor.state.selection, selection)
    })
})

test('cell menu highlights its content and limits row and column previews to the cell menu', t => {
    const cell = (...content) => ({ type: 'tableCell', content })
    const row = (...content) => ({ type: 'tableRow', content })
    const image = { type: 'paragraph', content: [{ type: 'image' }] }
    const rows = [
        row(cell(paragraph('a'), paragraph('more')), cell(paragraph('b'))),
        row(cell(image), cell(paragraph('d'))),
    ]
    const editor = new Editor({
        element: null,
        extensions: [StarterKit, MarkdownImage, ...createVizelTableExtensions({ controls: false })],
        content: { type: 'doc', content: [{ type: 'table', content: rows }] },
    })
    t.after(() => editor.destroy())
    const plugin = createBlockMenuPlugin()
    editor.registerPlugin(plugin)
    const { doc } = editor.state
    const table = doc.firstChild
    const map = TableMap.get(table)
    const [a, b, c, d] = Array.from(map.map, offset => 1 + offset)
    const positions = name => plugin.props.decorations(editor.state).find()
        .filter(decoration => decoration.type.attrs.class === name)
        .map(decoration => decoration.from)

    // Multiple paragraphs keep their own scope, standalone media fills only the media, plain text fills the cell.
    for (const [cellPos, highlight] of [[a, a + 1], [c, c + 2], [b, b]]) {
        const tableTarget = { table, tableStart: 1, map, ...map.findCell(cellPos - 1) }
        setBlockMenuHighlight(editor, { pos: cellPos + 1, node: doc.nodeAt(cellPos + 1), tableTarget })
        assert.deepEqual(positions('md-editor-block-highlight'), [highlight])
    }
    assert.deepEqual(positions('md-editor-table-delete-row'), [a, b])
    assert.deepEqual(positions('md-editor-table-delete-column'), [b, d])

    setBlockMenuHighlight(editor, { pos: 0, node: table, tableTarget: null })
    assert.deepEqual(positions('md-editor-block-highlight'), [0])
    assert.equal(plugin.props.decorations(editor.state).find().length, 1)
})
