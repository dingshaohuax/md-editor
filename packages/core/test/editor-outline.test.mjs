import assert from 'node:assert/strict'
import { setTimeout as nextTask } from 'node:timers/promises'
import { test } from 'node:test'
import { undoDepth } from '@tiptap/pm/history'
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import EditorMarkdown from '../src/extensions/editor-markdown.ts'
import MarkdownHeading, { getOutline } from '../src/extensions/editor-outline.ts'
import { scrollToAnchor } from '../src/hooks/use-active-anchor.ts'
import { anchorNavigationEvent, revealTabEvent } from '../src/scroll-target.ts'

function createEditor(t, content, editable = true) {
    const events = []
    const transactions = []
    const editor = new Editor({
        element: null,
        extensions: [StarterKit.configure({ heading: false }), MarkdownHeading, EditorMarkdown],
        contentType: 'markdown',
        content,
        editable,
        onCreate: () => events.push('create'),
        onUpdate: () => events.push('update'),
        onTransaction: event => transactions.push(event),
    })
    t.after(() => editor.destroy())
    // The headless editor skips view setup, including StarterKit's history and trailing node.
    editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
    editor.emit('create', { editor })
    return { editor, events, transactions, outline: () => getOutline(editor.state) }
}

test('heading IDs are ready on create without an update or undo step, including read-only editors', t => {
    for (const editable of [true, false]) {
        const { editor, events, outline } = createEditor(t, '# H', editable)
        assert.deepEqual(events, ['create'])
        assert.equal(undoDepth(editor.state), 0)
        const { id, 'data-toc-id': tocId } = editor.state.doc.firstChild.attrs
        assert.ok(id)
        assert.equal(id, tocId)
        assert.deepEqual(outline(), [{ id, level: 1, title: 'H' }])
        assert.equal(editor.getMarkdown().trimEnd(), '# H')
        if (!editable) continue

        editor.view.dispatch(editor.state.tr.insertText('i', 2))
        assert.deepEqual(events, ['create', 'update'])
        assert.equal(undoDepth(editor.state), 1)
        assert.deepEqual(outline(), [{ id, level: 1, title: 'Hi' }])
        assert.ok(editor.commands.undo())
        assert.deepEqual(outline(), [{ id, level: 1, title: 'H' }])
        assert.ok(editor.commands.redo())
        assert.deepEqual(outline(), [{ id, level: 1, title: 'Hi' }])
    }
})

test('a menu refresh cannot add the trailing paragraph to history after an empty heading or rule', t => {
    for (const markdown of ['#', '---']) {
        const { editor, outline, events } = createEditor(t, markdown)
        editor.view.dispatch(editor.state.tr.setMeta('bubbleMenu$', 'updateOptions'))
        assert.deepEqual(events, ['create'])
        assert.equal(undoDepth(editor.state), 0)
        assert.deepEqual(outline(), [])
    }
})

test('body edits around 1,000 headings reuse the outline without reading heading text or dispatching extra transactions', t => {
    const headings = Array.from({ length: 1000 }, (_, i) => '## Title ' + i)
    const { editor, outline, transactions } = createEditor(t, ['before', ...headings, 'after'].join('\n\n'))
    const initial = outline()
    assert.equal(initial.length, 1000)
    const heading = editor.state.doc.child(1)
    const readTitle = t.mock.getter(heading, 'textContent')
    assert.equal(transactions.length, 0)
    for (const pos of [editor.state.doc.content.size - 1, 1]) {
        editor.view.dispatch(editor.state.tr.insertText('x', pos))
        assert.equal(outline(), initial)
        assert.equal(transactions.at(-1).appendedTransactions.length, 0)
    }
    assert.equal(readTitle.mock.callCount(), 0)
    assert.equal(transactions.length, 2)
})

test('navigation uses current heading bounds after body edits, without an outline subscriber', t => {
    const { editor, outline } = createEditor(t, 'before\n\n## Target\n\nafter')
    const [{ id }] = outline()
    editor.view.dispatch(editor.state.tr.insertText('more text', 1))
    const navigation = []
    let hidden = false
    const heading = Object.assign(new EventTarget(), {
        dataset: { tocId: id },
        closest: selector => hidden && selector === '.md-editor-tab[hidden]' ? {} : null,
        getBoundingClientRect: () => ({ top: hidden ? 0 : 500 }),
    })
    heading.addEventListener(revealTabEvent, event => {
        assert.ok(event.bubbles)
        hidden = false
    })
    const dom = Object.assign(new EventTarget(), {
        ownerDocument: { defaultView: { CustomEvent } },
        dataset: {}, scrollTop: 100, clientTop: 2, clientHeight: 400, scrollHeight: 1200,
        getBoundingClientRect: () => ({ top: 20 }),
        querySelector: selector => selector === '#' + id ? heading : null,
        scrollTo({ top }) { this.scrollTop = top },
    })
    dom.addEventListener(anchorNavigationEvent, event => navigation.push(event.detail))
    const mounted = { state: editor.state, view: { dom }, isDestroyed: false }
    globalThis.CSS = { escape: value => value }
    t.after(() => { delete globalThis.CSS })
    assert.ok(scrollToAnchor(mounted, id))
    assert.equal(dom.scrollTop, 100 + 500 - 20 - 2 - 16)
    assert.equal(scrollToAnchor(mounted, 'missing'), false)
    assert.ok(scrollToAnchor(mounted, null))
    assert.equal(dom.scrollTop, 0)
    assert.deepEqual(navigation, [id, null])

    hidden = true
    assert.ok(scrollToAnchor(mounted, id))
    assert.equal(hidden, false)
    assert.equal(dom.scrollTop, 500 - 20 - 2 - 16)
})

test('undoing a copy before its original restores the original anchor', t => {
    const { editor, outline } = createEditor(t, '# Heading\n\nbody')
    const initial = outline()
    editor.view.dispatch(editor.state.tr.insert(0, editor.state.doc.firstChild))
    const copied = outline()
    assert.notEqual(copied[0].id, copied[1].id)
    assert.equal(undoDepth(editor.state), 1)
    assert.ok(editor.commands.undo())
    assert.deepEqual(outline(), initial)
    assert.ok(editor.commands.redo())
    assert.deepEqual(outline(), copied)
})

test('empty, nested, repeated and pasted headings keep distinct anchors and original levels', t => {
    const { editor, outline } = createEditor(t, '# Same\n\n#\n\n> ### Same\n\nend')
    const [first, second] = outline()
    assert.notEqual(first.id, second.id)
    assert.deepEqual(outline(), [
        { id: first.id, title: 'Same', level: 1 },
        { id: second.id, title: 'Same', level: 3 },
    ])
    editor.view.dispatch(editor.state.tr.insert(editor.state.doc.content.size, editor.state.doc.firstChild))
    const copy = outline()[2]
    assert.equal(outline()[0].id, first.id)
    assert.equal(new Set(outline().map(item => item.id)).size, 3)
    assert.equal(editor.state.doc.child(4).attrs.id, copy.id)
    assert.equal(editor.state.doc.child(4).attrs['data-toc-id'], copy.id)
    assert.equal(undoDepth(editor.state), 1)
    assert.ok(editor.commands.undo())
    assert.deepEqual(outline(), [first, second])
    assert.ok(editor.commands.redo())
    assert.deepEqual(outline(), [first, second, copy])
})

test('formatting keeps the current outline, level changes and silent document replacement refresh it', t => {
    const { editor, outline } = createEditor(t, '# H\n\nend')
    const initial = outline()
    editor.chain().setTextSelection({ from: 1, to: 2 }).toggleBold().run()
    assert.equal(outline(), initial)
    editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'level', 4))
    assert.deepEqual(outline(), [{ ...initial[0], level: 4 }])
    editor.commands.setContent('body', { contentType: 'markdown', emitUpdate: false })
    assert.deepEqual(outline(), [])
})

test('converting a paragraph to a heading is a single undoable edit', t => {
    const { editor, outline } = createEditor(t, 'body')
    editor.commands.setHeading({ level: 2 })
    assert.deepEqual(outline(), [{ id: editor.state.doc.firstChild.attrs.id, title: 'body', level: 2 }])
    assert.equal(undoDepth(editor.state), 1)
    assert.ok(editor.commands.undo())
    assert.deepEqual(outline(), [])
    assert.ok(editor.commands.redo())
    assert.equal(outline()[0].title, 'body')
})

test('composition end repairs the final Chinese heading without another edit or a second update', async t => {
    const { editor, outline, events } = createEditor(t, '##\n\nbody')
    assert.deepEqual(outline(), [])
    const view = editor.view
    // ProseMirror may flush the last mutation in a microtask after the DOM event.
    const event = new Event('compositionend')
    for (const plugin of editor.state.plugins) {
        if (plugin.props.handleDOMEvents?.compositionend?.(view, event)) break
    }
    await Promise.resolve()
    view.dispatch(editor.state.tr.insertText('标题', 1).setMeta('composition', 1))
    assert.equal(editor.state.doc.firstChild.attrs.id, null)
    assert.deepEqual(outline(), [])
    await nextTask()
    const { id, 'data-toc-id': tocId } = editor.state.doc.firstChild.attrs
    assert.ok(id)
    assert.equal(id, tocId)
    assert.deepEqual(outline(), [{ id, title: '标题', level: 2 }])
    assert.deepEqual(events, ['create', 'update'])
    assert.equal(undoDepth(editor.state), 1)
    assert.ok(editor.commands.undo())
    assert.deepEqual(outline(), [])
    assert.ok(editor.commands.redo())
    assert.deepEqual(outline(), [{ id, title: '标题', level: 2 }])
})
