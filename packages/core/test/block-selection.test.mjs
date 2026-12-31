import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getSchema, Node } from '@tiptap/core'
import { createParagraphNear } from '@tiptap/pm/commands'
import { GapCursor } from '@tiptap/pm/gapcursor'
import { history, undo } from '@tiptap/pm/history'
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import { createVizelTableExtensions } from '@vizel/core'
import { createBlockMenuPlugin } from '../src/components/block-menu/plugin.ts'
import { handleBlockKeyDown, isBeforeBlock, selectBlockOnPadding } from '../src/components/editor/block-selection.ts'
import Callout from '../src/extensions/callout.ts'
import MarkdownCodeBlock from '../src/extensions/code-block/markdown.ts'
import { createCustomBlock } from '../src/extensions/custom-block/node.ts'
import { createCustomBlockRegistry } from '../src/extensions/custom-block/registry.ts'
import { Tab, Tabs } from '../src/extensions/tabs.ts'

const CustomContainer = Node.create({ name: 'customContainer', group: 'block', content: 'block+' })
const schema = getSchema([StarterKit.configure({ codeBlock: false }), MarkdownCodeBlock, Callout, CustomContainer, Tabs, Tab, ...createVizelTableExtensions()])
const paragraph = text => schema.node('paragraph', null, schema.text(text))
const quote = schema.node('blockquote', null, [paragraph('first'), paragraph('last')])
const callout = schema.node('callout', null, paragraph('next'))
const code = schema.node('codeBlock', null, schema.text('first\nlast'))
const tabs = schema.node('tabs', null, [schema.node('tab', null, paragraph('A')), schema.node('tab', null, paragraph('B'))])
const table = schema.node('table', null, schema.node('tableRow', null, schema.node('tableCell', null, paragraph('25'))))

function element(selector, parent) {
    return {
        nodeType: 1,
        matches: selectors => selectors.split(', ').includes(selector),
        closest(selectors) { return this.matches(selectors) ? this : parent?.closest(selectors) },
        querySelector: () => null,
    }
}

function mount(doc, block, pos = 0) {
    return {
        editable: true,
        state: EditorState.create({ doc }),
        posAtDOM: (target, offset) => target === block && offset === 0 ? pos + 1 : -1,
        nodeDOM: at => at === pos ? block : null,
        dispatch(tr) { this.state = this.state.apply(tr) },
        hasFocus() { return !!this.focused },
        focus() { this.focused = true },
    }
}

function press(view, target, options) {
    const event = { target, button: 0, preventDefault() { this.defaultPrevented = true }, ...options }
    const handled = selectBlockOnPadding(view, event)
    assert.equal(!!event.defaultPrevented, handled)
    return handled
}

function bordered(selector, parent) {
    return {
        ...element(selector, parent), clientLeft: 4,
        getBoundingClientRect: () => ({ left: 10, right: 500, top: 0, bottom: 225 }),
    }
}

test('clicking the quote border selects the quote and leaves the next callout intact', () => {
    const block = bordered('blockquote')
    const doc = schema.node('doc', null, [quote, callout])
    const view = mount(doc, block)
    assert.ok(press(view, block, { clientX: 12, clientY: 80 }))
    assert.ok(view.hasFocus())
    assert.ok(view.state.selection instanceof NodeSelection)
    assert.equal(view.state.selection.node, quote)
    assert.equal(view.state.selection.content().content.firstChild, quote)
    assert.deepEqual(view.state.tr.deleteSelection().doc.children, [callout])
})

test('pressing the last line of a selected quote restores the caret there and permits text dragging', () => {
    const block = bordered('blockquote')
    const doc = schema.node('doc', null, [quote, callout])
    const view = mount(doc, block)
    press(view, block, { clientX: 12, clientY: 80 })
    const line = element('p', block)
    const pos = quote.nodeSize - 2
    line.closest = selector => selector === '.ProseMirror-selectednode' ? block : null
    view.posAtCoords = () => ({ pos })
    assert.equal(press(view, line, { clientX: 100, clientY: 120 }), false)
    assert.ok(view.state.selection.empty)
    assert.equal(view.state.selection.from, pos)
    assert.equal(view.state.selection.$from.parent, quote.lastChild)
})

test('the tabs frame selects the entire group', () => {
    const frame = element('.md-editor-tabs')
    const view = mount(schema.node('doc', null, tabs), frame)
    view.posAtCoords = () => null
    assert.ok(press(view, frame, { clientX: 10, clientY: 80 }))
    assert.equal(view.state.selection.node, tabs)
})

test('custom block frames select an atom, keep controls interactive and allow text at either edge', () => {
    const schema = getSchema([StarterKit, createCustomBlock(createCustomBlockRegistry([]))])
    const block = schema.node('customBlock', { kind: 'issue', id: '42' })
    const frame = element('.node-customBlock')
    const body = element('[data-md-editor-custom-block]', frame)
    const inner = element('input', body)
    for (const nodes of [[block], [block, block]]) {
        const doc = schema.node('doc', null, nodes)
        const view = mount(doc, frame)
        frame.parentElement = view.dom = element('.md-editor-content')
        view.posAtDOM = target => target === frame ? 0 : -1
        const initial = view.state
        assert.equal(press(view, inner), false)
        assert.equal(view.state, initial)
        for (const [target, key, index] of [[frame, 'ArrowUp', 0], [body, 'ArrowDown', 1]]) {
            assert.ok(press(view, target))
            assert.equal(view.state.selection.node, block)
            assert.ok(handleBlockKeyDown(view, { key }))
            assert.ok(view.state.selection instanceof GapCursor)
            assert.equal(view.state.selection.from, index)
            const typed = view.state.tr.insertText('正文').doc
            assert.equal(typed.child(index).textContent, '正文')
            assert.equal(typed.childCount, nodes.length + 1)
            assert.deepEqual(typed.children.filter(node => node.type.name === 'customBlock'), nodes)
        }
    }
})

function mountContainer(kind, children) {
    const container = schema.node(kind, null, children)
    let root = container
    let target = bordered('blockquote')
    let body = target
    let start = 1
    if (kind === 'tab') {
        root = schema.node('tabs', null, [tabs.firstChild, container])
        target = body = element('.md-editor-tab', element('.md-editor-tabs'))
        start = 2 + tabs.firstChild.nodeSize
    } else if (kind === 'callout' || kind === 'customContainer') {
        const frame = kind === 'callout' ? '.md-editor-callout' : '.md-editor-custom-container'
        if (kind === 'callout') {
            root = schema.node('blockquote', null, container)
            start = 2
        }
        target = bordered(frame, kind === 'callout' ? target : undefined)
        body = element(frame + '-body', target)
        body.getBoundingClientRect = () => ({ left: 30, right: 480, top: 50, bottom: 210 })
        const header = element(frame + '-header', target)
        header.getBoundingClientRect = () => ({ left: 30, right: 480, top: 10, bottom: 38 })
        target.querySelector = selector => [header, body].find(el => el.matches(selector.replace(':scope > ', '')))
    }
    const doc = schema.node('doc', null, [root, paragraph('outside')])
    const blocks = new Map([[start - 1, target]])
    container.forEach((node, offset, index) => {
        const top = 50 + index * 60
        blocks.set(start + offset, {
            ...element(node === code ? '.md-editor-code-block' : 'p', body),
            getBoundingClientRect: () => ({ left: 40, right: 480, top, bottom: top + 40 }),
        })
    })
    const view = mount(doc)
    view.state = EditorState.create({ doc, plugins: [history()] })
    view.nodeDOM = pos => blocks.get(pos)
    view.posAtDOM = el => el === body || el === target ? start : -1
    // The browser can report a hidden panel or a paragraph outside the container.
    view.posAtCoords = () => ({ pos: kind === 'tab' ? 3 : root.nodeSize + 1 })
    return { doc, view, target, body, container, start, end: start + container.content.size }
}

for (const kind of ['tab', 'blockquote', 'callout', 'customContainer']) {
    test(`${kind} padding places the caret inside the content, including an empty first line`, () => {
        const children = [schema.node('paragraph'), code, paragraph('after')]
        const { doc, view, target, body, start, end } = mountContainer(kind, children)
        for (const [clientX, clientY, pos] of [
            [200, 40, start + 1], [490, 65, start + 1],
            [20, 190, end - children[2].nodeSize + 1], [490, 190, end - 1], [200, 220, end - 1],
        ]) {
            assert.ok(press(view, target, { clientX, clientY }))
            assert.equal(view.state.selection.$cursor?.pos, pos)
        }
        for (const [clientX, clientY] of [[35, 130], [200, 160]]) {
            assert.ok(press(view, body, { clientX, clientY }))
            const { empty, from } = view.state.selection
            assert.ok(empty && from >= start && from <= end)
        }
        // A valid hit on the first visual line of a wrapped paragraph takes precedence.
        view.posAtCoords = () => ({ pos: end - 3 })
        assert.ok(press(view, target, { clientX: 490, clientY: 175 }))
        assert.equal(view.state.selection.$cursor.pos, end - 3)
        assert.equal(view.state.doc, doc)
    })

    test(`clicking around code allows Enter and undo inside the ${kind}`, () => {
        const { doc, view, target, start, end } = mountContainer(kind, [code, paragraph('reinstall'), code])
        let handlePos
        const plugin = createBlockMenuPlugin({ hasAttribute: () => false }, {
            clearTarget() { handlePos = undefined },
            updateTarget(_, pos) { handlePos = pos },
        })
        for (const [clientX, clientY, pos] of [[35, 80, start], [200, 40, start], [490, 80, start + code.nodeSize], [200, 220, end]]) {
            const event = { target, button: 0, clientX, clientY, preventDefault() {} }
            assert.ok(plugin.props.handleDOMEvents.mousedown(view, event))
            assert.ok(view.hasFocus())
            assert.ok(view.state.doc.eq(doc))
            assert.ok(view.state.selection instanceof GapCursor)
            assert.equal(view.state.selection.from, pos)
            assert.equal(isBeforeBlock(view.state.selection), pos === start)
            assert.equal(handlePos, pos === start ? start : pos - code.nodeSize)
            const expected = view.state.tr.insert(pos, schema.node('paragraph')).doc
            assert.equal(handleBlockKeyDown(view, { key: 'Enter' }), false)
            assert.ok(createParagraphNear(view.state, tr => view.dispatch(tr)))
            assert.equal(view.state.selection.$cursor.pos, pos + 1)
            assert.ok(view.state.doc.eq(expected))
            assert.ok(undo(view.state, tr => view.dispatch(tr)))
            assert.ok(view.state.doc.eq(doc))
            assert.ok(view.state.selection instanceof GapCursor)
            assert.equal(view.state.selection.from, pos)
            assert.equal(isBeforeBlock(view.state.selection), pos === start)
        }
    })

    test(`ArrowDown exits the top-level ${kind} only at its visible end, including a final code block`, () => {
        const down = { key: 'ArrowDown' }
        const start = kind === 'tab' ? 2 : 1
        for (const last of [paragraph('text'), code]) {
            const body = schema.node(kind, null, [paragraph('before'), last])
            const block = kind === 'tab' ? schema.node('tabs', null, [body, tabs.lastChild]) : body
            const end = start + body.content.size - 1
            for (const next of [paragraph('after'), code]) {
                const doc = schema.node('doc', null, [block, next])
                const view = mount(doc)
                for (const pos of [start + body.firstChild.nodeSize - 1, end - 1]) {
                    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, pos)))
                    assert.equal(handleBlockKeyDown(view, down), false)
                }
                view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, end)))
                assert.equal(handleBlockKeyDown(view, { ...down, shiftKey: true }), false)
                assert.equal(handleBlockKeyDown(view, { ...down, isComposing: true }), false)
                assert.ok(handleBlockKeyDown(view, down))
                assert.equal(view.state.selection.from, block.nodeSize + (next === code ? 0 : 1))
                assert.equal(view.state.selection instanceof GapCursor, next === code)
                assert.equal(view.state.doc, doc)
            }
        }
    })
}

test('a custom container header targets the whole block while its body remains editable', () => {
    const { view, target, container, start } = mountContainer('customContainer', [paragraph('inside')])
    const header = target.querySelector(':scope > .md-editor-custom-container-header')
    let handlePos
    const plugin = createBlockMenuPlugin({ hasAttribute: () => false }, {
        clearTarget() {},
        updateTarget(_, pos) { handlePos = pos },
    })
    assert.ok(plugin.props.handleDOMEvents.mousemove(view, { target: header }))
    assert.equal(handlePos, start - 1)
    for (const frame of [target, header, element('span', header)]) {
        assert.ok(press(view, frame, { clientX: 12, clientY: 20 }))
        assert.equal(view.state.selection.node, container)
    }
    assert.ok(press(view, target, { clientX: 25, clientY: 45 }))
    assert.equal(view.state.selection.$cursor.pos, start + 1)
    assert.ok(handleBlockKeyDown(view, { key: 'ArrowUp' }))
    assert.ok(isBeforeBlock(view.state.selection))
})

test('React container wrappers place the caret in the body and keep the border and title selectable', () => {
    const { view, target, container, start, end } = mountContainer('customContainer', [paragraph('first'), paragraph('last')])
    const shell = bordered('section', element('.node-customContainer', target))
    const inset = bordered('div', shell)
    shell.querySelector = inset.querySelector = target.querySelector
    for (const frame of [shell, inset]) {
        for (const [clientX, clientY, pos] of [[20, 65, start + 1], [490, 65, start + 6], [200, 45, start + 1], [200, 180, end - 1]]) {
            assert.ok(press(view, frame, { clientX, clientY }))
            assert.equal(view.state.selection.$cursor?.pos, pos)
        }
    }
    assert.ok(press(view, shell, { clientX: 12, clientY: 65 }))
    assert.equal(view.state.selection.node, container)
    assert.ok(press(view, element('span', shell), { clientX: 60, clientY: 20 }))
    assert.equal(view.state.selection.node, container)
})

test('crossing React container padding towards a child handle keeps coordinate targeting', () => {
    const { view, target, start } = mountContainer('customContainer', [paragraph('inside')])
    const shell = element('section', element('.node-customContainer', target))
    shell.querySelector = target.querySelector
    let handlePos, pointerX
    const plugin = createBlockMenuPlugin({ hasAttribute: () => false }, {
        updateTarget(_, pos) { handlePos = pos },
    }, x => { pointerX = x })
    const move = target => plugin.props.handleDOMEvents.mousemove(view, { target, clientX: 35, clientY: 70 })
    assert.equal(move(shell), false)
    assert.equal(pointerX, 35)
    assert.equal(handlePos, undefined)
    assert.equal(move(element('span', shell)), true)
    assert.equal(handlePos, start - 1)
})

test('the nested callout border and title select the callout, leaving header buttons alone', () => {
    const { view, target, container } = mountContainer('callout', [paragraph('inside')])
    const header = target.querySelector(':scope > .md-editor-callout-header')
    const title = element('.md-editor-callout-title', header)
    const button = element('button', element('.md-editor-callout-kind', header))
    assert.ok(press(view, target, { clientX: 12, clientY: 70 }))
    assert.equal(view.state.selection.node, container)
    for (const control of [button, element('span', button)]) {
        assert.equal(press(view, control, { clientX: 450, clientY: 25 }), false)
    }
    const plugin = createBlockMenuPlugin(
        { hasAttribute: name => name === 'data-md-editor-touch' },
        { updateTarget: () => assert.fail('Touch mousedown bypassed the handle delay') },
    )
    for (const label of [title, element('span', title)]) {
        assert.ok(press(view, target, { clientX: 490, clientY: 70 }))
        const event = { target: label, button: 0, clientX: 75, clientY: 25, preventDefault() {} }
        assert.ok(plugin.props.handleDOMEvents.mousedown(view, event))
        assert.equal(view.state.selection.node, container)
    }
})

test('text, controls, modified clicks, composition and read-only mode keep their normal behavior', () => {
    const block = element('blockquote')
    const view = mount(schema.node('doc', null, quote), block)
    const initial = view.state
    for (const selector of ['p', 'strong', 'code', 'button']) {
        assert.equal(press(view, element(selector, block)), false)
    }
    for (const options of [{ button: 2 }, { shiftKey: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
        assert.equal(press(view, block, options), false)
    }
    assert.equal(press({ ...view, composing: true }, block), false)
    assert.equal(press({ ...view, editable: false }, block), false)
    assert.equal(view.state, initial)
    assert.equal(view.hasFocus(), false)
})

function mountCode(text) {
    const node = schema.node('codeBlock', null, text ? schema.text(text) : null)
    const before = paragraph('intro')
    const doc = schema.node('doc', null, schema.node('blockquote', null, [before, node]))
    const block = element('.md-editor-code-block', element('blockquote'))
    const toolbar = element('.md-editor-code-toolbar', block)
    const body = element('.md-editor-code-body', block)
    const height = text.split('\n').length * 20
    const pre = {
        ...element('.md-editor-code-body > pre', body),
        tagName: 'PRE', clientTop: 0, clientHeight: height + 20, getBoundingClientRect: () => ({ top: 100 }),
    }
    const content = element('code', pre)
    content.getBoundingClientRect = () => ({ left: 40, right: 480, top: 110, bottom: 110 + height, height })
    block.querySelector = selector => selector === 'pre > code' ? content : null
    const view = mount(doc, block, before.nodeSize + 1)
    view.posAtCoords = () => null
    return { view, doc, node, block, toolbar, body, pre, content }
}

test('only the nested code frame selects the block, and padding restores a caret on the clicked line', () => {
    const { view, doc, node, block, toolbar, body, pre } = mountCode('one\n\nthree\r\nfour\n')
    assert.ok(press(view, block, { clientX: 495, clientY: 160 }))
    assert.ok(view.state.selection.node === node)
    for (const [target, clientX, clientY, offset] of [
        [pre, 490, 160, 10], [body, 30, 160, 5],
        [pre, 490, 140, 4], [body, 30, 200, 17],
        [toolbar, 200, 80, 0], [pre, 490, 105, 0], [pre, 50, 219, 17],
    ]) {
        assert.ok(press(view, target, { clientX, clientY }))
        assert.equal(view.state.selection.$cursor?.parentOffset, offset)
        assert.ok(view.state.selection.$cursor.parent === node)
        assert.equal(view.state.doc, doc)
    }
})

test('empty code accepts a caret without inserting text', () => {
    const { view, doc, node, pre } = mountCode('')
    assert.ok(press(view, pre, { clientX: 490, clientY: 120 }))
    assert.ok(view.hasFocus())
    assert.ok(view.state.selection.$cursor?.parent === node)
    assert.equal(view.state.doc, doc)
})

test('the code scrollbar, text and toolbar controls keep their native interactions', () => {
    const { view, node, toolbar, pre, content } = mountCode('first\nlast')
    const initial = view.state
    assert.equal(press(view, pre, { clientX: 250, clientY: 160 }), false)
    assert.equal(press(view, content, { clientX: 60, clientY: 120 }), false)
    assert.equal(press(view, element('button', toolbar), { clientX: 450, clientY: 80 }), false)
    assert.equal(view.state, initial)
    assert.ok(press(view, pre, { clientX: 250, clientY: 159 }))
    assert.equal(view.state.selection.$cursor?.parentOffset, node.content.size)
})

function mountBlock(node, next, previous = paragraph('before')) {
    const doc = schema.node('doc', null, [previous, node, next].filter(Boolean))
    const before = previous?.nodeSize ?? 0
    const rect = { top: 50, bottom: 150, left: 10, right: 480 }
    const block = {
        ...element(node === code ? '.md-editor-code-block' : 'div'), getBoundingClientRect: () => rect,
        querySelector: () => ({ getBoundingClientRect: () => ({ ...rect, bottom: 134 }) }),
    }
    const view = mount(doc, block, before)
    view.dom = {
        nodeType: 1, clientLeft: 0, clientTop: 0, clientWidth: 500, clientHeight: 300,
        getBoundingClientRect: () => ({ left: 0, top: 0 }),
    }
    const after = before + node.nodeSize
    // The browser can report the first code line, a hidden panel or the last table cell.
    const inside = node === code ? before + 1 : after - (node === table ? 4 : 3)
    view.posAtCoords = ({ top }) => ({ pos: top < 50 ? before : top >= 150 ? after : inside })
    return { doc, view, before, after }
}

test('left and upper padding allow typing, Enter and undo before a block, including at document start', () => {
    for (const node of [tabs, code, table, quote, callout]) {
        for (const previous of [null, paragraph('intro'), schema.node('heading', { level: 2 }, schema.text('标题'))]) {
            const next = paragraph('after')
            const { doc, view, before } = mountBlock(node, next, previous)
            view.state = EditorState.create({ doc, plugins: [history()] })
            for (const [clientX, clientY] of [[9, 80], [200, 47]]) {
                const original = view.state.doc
                assert.ok(press(view, view.dom, { clientX, clientY }))
                assert.ok(view.hasFocus())
                assert.equal(view.state.doc, original)
                assert.ok(isBeforeBlock(view.state.selection))
                assert.equal(view.state.selection.from, before)
                const expected = [previous, paragraph('正文'), node, next].filter(Boolean)
                assert.deepEqual(view.state.tr.insertText('正文').doc.children, expected)
                assert.ok(createParagraphNear(view.state, tr => view.dispatch(tr)))
                assert.deepEqual(view.state.tr.insertText('正文').doc.children, expected)
                assert.ok(undo(view.state, tr => view.dispatch(tr)))
                assert.ok(view.state.doc.eq(doc))
                assert.ok(isBeforeBlock(view.state.selection))
                assert.equal(view.state.selection.from, before)
            }
        }
    }
})

test('ArrowUp exits only the first text position of a block or the current tab panel', () => {
    for (const [node, offset] of [[code, 1], [table, 4], [quote, 2], [callout, 2], [tabs, 3 + tabs.firstChild.nodeSize]]) {
        for (const previous of [null, code, paragraph('intro')]) {
            const { doc, view, before } = mountBlock(node, paragraph('after'), previous)
            const up = { key: 'ArrowUp' }
            view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, before + offset + 1)))
            assert.equal(handleBlockKeyDown(view, up), false)
            view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, before + offset)))
            assert.equal(handleBlockKeyDown(view, { ...up, isComposing: true }), false)
            assert.equal(handleBlockKeyDown(view, { ...up, shiftKey: true }), false)
            assert.ok(handleBlockKeyDown(view, up))
            const hasParagraph = previous?.type.name === 'paragraph'
            assert.equal(view.state.selection.from, hasParagraph ? before - 1 : before)
            assert.equal(isBeforeBlock(view.state.selection), !hasParagraph)
            assert.equal(view.state.doc, doc)
        }
    }
})

test('the same gap can follow the first block or precede the second when another block is inserted', () => {
    const { doc, view, before } = mountBlock(tabs, paragraph('after'), code)
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, code.nodeSize - 1)))
    assert.ok(handleBlockKeyDown(view, { key: 'ArrowDown' }))
    const left = view.state.selection
    assert.ok(press(view, view.dom, { clientX: 9, clientY: 80 }))
    const right = view.state.selection
    assert.equal(left.from, right.from)
    assert.equal(left.eq(right), false)
    const inserted = paragraph('新增')
    const tr = view.state.tr.insert(before, inserted)
    assert.equal(left.map(tr.doc, tr.mapping).from, before)
    assert.equal(right.map(tr.doc, tr.mapping).from, before + inserted.nodeSize)
})

test('clicks in the space between adjacent blocks follow the nearest edge', () => {
    const { view, before } = mountBlock(tabs, paragraph('after'), code)
    const tabsFrame = view.nodeDOM(before)
    const codeFrame = {
        ...element('.md-editor-code-block'),
        getBoundingClientRect: () => ({ top: 5, bottom: 34, left: 10, right: 480 }),
    }
    view.nodeDOM = pos => pos === 0 ? codeFrame : tabsFrame
    let handlePos
    const plugin = createBlockMenuPlugin({ hasAttribute: () => false }, {
        clearTarget() { handlePos = undefined },
        updateTarget(_, pos) { handlePos = pos },
    })
    for (const [clientY, atStart] of [[35, false], [49, true]]) {
        const event = { target: view.dom, button: 0, clientX: 50, clientY, preventDefault() {} }
        assert.ok(plugin.props.handleDOMEvents.mousedown(view, event))
        assert.equal(view.state.selection.from, before)
        assert.equal(isBeforeBlock(view.state.selection), atStart)
        assert.equal(handlePos, atStart ? before : 0)
    }
})

test('the code right border selects the node and the next pixel outside places a gap cursor', () => {
    const { view, after } = mountBlock(code, paragraph('after'))
    const frame = view.nodeDOM(after - code.nodeSize)
    assert.ok(press(view, frame, { clientX: 479, clientY: 120 }))
    assert.equal(view.state.selection.node, code)
    assert.ok(press(view, view.dom, { clientX: 480, clientY: 120 }))
    assert.ok(view.state.selection instanceof GapCursor)
    assert.equal(view.state.selection.from, after)
})

test('clicking outside the right edge then pressing Enter adds one line after the block, even before a heading', () => {
    for (const node of [table, code, tabs, quote, callout]) {
        for (const next of [schema.node('heading', { level: 2 }, schema.text('记录审核流程')), paragraph('after')]) {
            const { doc, view, after } = mountBlock(node, next)
            view.state = EditorState.create({ doc, plugins: [history()] })
            assert.ok(press(view, view.dom, { clientX: 480, clientY: 120 }))
            assert.ok(view.hasFocus())
            assert.equal(view.state.doc, doc)
            assert.ok(view.state.selection instanceof GapCursor)
            assert.equal(view.state.selection.from, after)
            assert.equal(handleBlockKeyDown(view, { key: 'Enter' }), false)
            assert.ok(createParagraphNear(view.state, tr => view.dispatch(tr)))
            assert.deepEqual(view.state.tr.insertText('新行').doc.children, [doc.firstChild, node, paragraph('新行'), next])
            assert.ok(undo(view.state, tr => view.dispatch(tr)))
            assert.ok(view.state.doc.eq(doc))
            assert.ok(view.state.selection instanceof GapCursor)
            assert.equal(view.state.selection.from, after)
        }
    }
})

test('Enter at the end of the document reuses the empty trailing paragraph', () => {
    for (const node of [table, code, tabs]) {
        const { doc, view } = mountBlock(node, schema.node('paragraph'))
        assert.equal(press(view, view.dom, { clientX: 10, clientY: 80 }), false)
        assert.equal(press(view, view.dom, { clientX: 502, clientY: 80 }), false)
        assert.ok(press(view, view.dom, { clientX: 490, clientY: 80 }))
        assert.ok(view.state.selection instanceof GapCursor)
        assert.ok(handleBlockKeyDown(view, { key: 'Enter' }))
        assert.equal(view.state.doc, doc)
        assert.equal(view.state.selection.$cursor.parent, doc.lastChild)
        assert.ok(press(view, view.dom, { clientX: 100, clientY: 154 }))
        assert.equal(view.state.selection.$cursor.parent, doc.lastChild)
    }
})

test('table bottom margin accepts a cursor but its scrollbar and cells keep their own interactions', () => {
    const { view, after } = mountBlock(table, schema.node('heading'))
    const wrapper = {
        ...element('.tableWrapper'), clientTop: 0, clientHeight: 98, getBoundingClientRect: () => ({ top: 50 }),
    }
    assert.equal(press(view, wrapper, { clientX: 200, clientY: 149 }), false)
    assert.equal(press(view, element('.vizel-table-cell'), { clientX: 470, clientY: 122 }), false)
    assert.ok(press(view, wrapper, { clientX: 200, clientY: 142 }))
    assert.equal(view.state.selection.from, after)
})

test('adjacent code and tabs accept body text between them only when typing starts', () => {
    for (const [first, second] of [[code, tabs], [tabs, code], [code, code]]) {
        const doc = schema.node('doc', null, [first, second])
        const view = mount(doc)
        const end = first === code ? code.nodeSize - 1 : tabs.firstChild.nodeSize - 1
        view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, end)))
        assert.ok(handleBlockKeyDown(view, { key: 'ArrowDown' }))
        assert.ok(view.state.selection instanceof GapCursor)
        assert.equal(view.state.doc, doc)
        assert.deepEqual(view.state.tr.insertText('正文').doc.children, [first, paragraph('正文'), second])
    }
})
