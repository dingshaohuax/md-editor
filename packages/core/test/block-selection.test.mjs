import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getSchema } from '@tiptap/core'
import { EditorState, NodeSelection } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import { createBlockMenuPlugin } from '../src/components/block-menu/plugin.ts'
import { selectBlockOnPadding } from '../src/components/editor/block-selection.ts'
import Callout from '../src/extensions/callout.ts'
import { Tab, Tabs } from '../src/extensions/tabs.ts'

const schema = getSchema([StarterKit, Callout, Tabs, Tab])
const paragraph = text => schema.node('paragraph', null, schema.text(text))
const quote = schema.node('blockquote', null, [paragraph('first'), paragraph('last')])
const callout = schema.node('callout', null, paragraph('next'))

function element(selector, parent) {
    return {
        nodeType: 1,
        matches: selectors => selectors.split(', ').includes(selector),
        closest(selectors) { return this.matches(selectors) ? this : parent?.closest(selectors) },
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

test('clicking below the final quote line selects the quote and leaves the next callout intact', () => {
    const block = element('blockquote')
    const doc = schema.node('doc', null, [quote, callout])
    const view = mount(doc, block)
    assert.ok(press(view, block))
    assert.ok(view.hasFocus())
    assert.ok(view.state.selection instanceof NodeSelection)
    assert.equal(view.state.selection.node, quote)
    assert.equal(view.state.selection.content().content.firstChild, quote)
    assert.deepEqual(view.state.tr.deleteSelection().doc.children, [callout])
})

test('pressing the last line of a selected quote restores the caret there and permits text dragging', () => {
    const block = element('blockquote')
    const doc = schema.node('doc', null, [quote, callout])
    const view = mount(doc, block)
    press(view, block)
    const line = element('p', block)
    const pos = quote.nodeSize - 2
    line.closest = selector => selector === '.ProseMirror-selectednode' ? block : null
    view.posAtCoords = () => ({ pos })
    assert.equal(press(view, line), false)
    assert.ok(view.state.selection.empty)
    assert.equal(view.state.selection.from, pos)
    assert.equal(view.state.selection.$from.parent, quote.lastChild)
})

test('padding belongs to the closest block, including nested containers and the entire tabs group', () => {
    const tabs = schema.node('tabs', null, [schema.node('tab', null, paragraph('A')), schema.node('tab', null, paragraph('B'))])
    const inner = schema.node('blockquote', null, callout)
    const doc = schema.node('doc', null, [inner, tabs])
    const card = element('.md-editor-callout', element('blockquote'))
    const view = mount(doc, card, 1)
    assert.ok(press(view, element('.md-editor-callout-body', card)))
    assert.equal(view.state.selection.node, callout)
    const group = element('.md-editor-tabs')
    const tabsView = mount(doc, group, inner.nodeSize)
    assert.ok(press(tabsView, element('.md-editor-tab', group)))
    assert.equal(tabsView.state.selection.node, tabs)
})

test('touching nested padding targets the selected block without looking up a nearby paragraph', () => {
    const card = element('.md-editor-callout', element('blockquote'))
    const view = mount(schema.node('doc', null, schema.node('blockquote', null, callout)), card, 1)
    let handlePos
    const plugin = createBlockMenuPlugin(
        { hasAttribute: name => name === 'data-md-editor-touch' },
        { updateTarget: (_, target) => { handlePos = target } },
    )
    const event = { target: element('.md-editor-callout-body', card), button: 0, preventDefault() {} }
    assert.ok(plugin.props.handleDOMEvents.mousedown(view, event))
    assert.equal(view.state.selection.node, callout)
    assert.equal(handlePos, view.state.selection.from)
})

test('text, controls, modified clicks, composition and read-only mode keep their normal behavior', () => {
    const block = element('blockquote')
    const view = mount(schema.node('doc', null, quote), block)
    const initial = view.state
    for (const selector of ['p', 'strong', 'code', 'button', '.md-editor-code-toolbar']) {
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

test('the horizontal scrollbar remains draggable below the code padding', () => {
    const block = element('.md-editor-code-block')
    const pre = {
        ...element('.md-editor-code-body > pre', block),
        tagName: 'PRE', clientTop: 0, clientHeight: 60, getBoundingClientRect: () => ({ top: 100 }),
    }
    const code = schema.node('codeBlock', null, schema.text('const n = 1'))
    const view = mount(schema.node('doc', null, code), block)
    assert.equal(press(view, pre, { clientY: 160 }), false)
    assert.ok(press(view, pre, { clientY: 159 }))
    assert.equal(view.state.selection.node, code)
})
