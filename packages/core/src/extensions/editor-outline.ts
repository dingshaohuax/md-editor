import Heading from '@tiptap/extension-heading'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { AttrStep } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'

export type EditorOutlineItem = {
    id: string
    title: string
    level: number
}

type Outline = {
    items: EditorOutlineItem[]
    pending?: { items: EditorOutlineItem[]; changes: { pos: number; id: string }[] }
}

const outlineKey = new PluginKey<Outline>('editorOutline')

function createHeadingId(): string {
    return crypto.randomUUID?.() ?? 'heading-' + crypto.getRandomValues(new Uint32Array(4)).join('-')
}

export function getOutline(state: EditorState): EditorOutlineItem[] {
    return outlineKey.getState(state)?.items ?? []
}

function hasHeading(doc: Node, from: number, to: number): boolean {
    let found = false
    doc.nodesBetween(from, to, node => {
        if (node.type.name === 'heading') found = true
        return !found && !node.isTextblock
    })
    return found
}

function touchesHeading(tr: Transaction): boolean {
    return tr.steps.some((step, index) => {
        const before = tr.docs[index]
        // Attribute steps have an empty position map, even when the heading level changes.
        if (step instanceof AttrStep) return before.nodeAt(step.pos)?.type.name === 'heading'

        const after = tr.docs[index + 1] ?? tr.doc
        let changed = false
        tr.mapping.maps[index].forEach((from, to, newFrom, newTo) => {
            changed ||= hasHeading(before, from, to) || hasHeading(after, newFrom, newTo)
        })
        return changed
    })
}

function readOutline(doc: Node, previous: EditorOutlineItem[] = []): Outline {
    const ids = new Set<string>()
    const items: EditorOutlineItem[] = []
    const changes: { pos: number; id: string }[] = []
    doc.descendants((node, pos) => {
        if (node.type.name !== 'heading') return !node.isTextblock
        const title = node.textContent.trim()
        let id = node.attrs['data-toc-id']
        if (!id && !title) return false
        if (!id || ids.has(id)) id = createHeadingId()
        ids.add(id)
        if (node.attrs.id !== id || node.attrs['data-toc-id'] !== id) changes.push({ pos, id })
        if (title) {
            const level = node.attrs.level
            const old = previous[items.length]
            items.push(old?.id === id && old.title === title && old.level === level ? old : { id, title, level })
        }
        return false
    })

    const unchanged = items.length === previous.length && items.every((item, i) => item === previous[i])
    const next = unchanged ? previous : items
    // Keep the last navigable outline until the IDs are in the document.
    return changes.length ? { items: previous, pending: { items: next, changes } } : { items: next }
}

function assignHeadingIds(state: EditorState): Transaction | null {
    const pending = outlineKey.getState(state)?.pending
    if (!pending) return null

    const tr = state.tr
    for (const { pos, id } of pending.changes) {
        tr.setNodeAttribute(pos, 'id', id).setNodeAttribute(pos, 'data-toc-id', id)
    }
    // Appended repairs undo together with the edit, including a paste before the original heading.
    return tr.setMeta(outlineKey, pending.items)
}

function flushHeadingIds(view: EditorView, initializing = false) {
    if (view.isDestroyed || view.composing) return
    const { state } = view
    const tr = assignHeadingIds(state)
    // Let StarterKit append its trailing paragraph before the first menu/selection transaction.
    const needsParagraph = initializing && state.doc.lastChild?.type !== state.schema.nodes.paragraph
    if (tr || needsParagraph) view.dispatch((tr ?? state.tr).setMeta('addToHistory', false).setMeta('preventUpdate', true))
}

const MarkdownHeading: typeof Heading = Heading.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            id: { default: null, parseHTML: element => element.id || null },
            'data-toc-id': { default: null, parseHTML: element => element.dataset.tocId || null },
        }
    },
    parseMarkdown(token, helpers) {
        // Assign IDs during parsing instead of copying the document once per heading at startup.
        const node = this.parent!(token, helpers)
        if ('type' in node && node.type === 'heading' && node.content?.length) {
            const id = createHeadingId()
            node.attrs = { ...node.attrs, id, 'data-toc-id': id }
        }
        return node
    },
    onCreate({ editor }) {
        flushHeadingIds(editor.view, true)
    },
    addProseMirrorPlugins() {
        return [new Plugin<Outline>({
            key: outlineKey,
            state: {
                init: (_, state) => readOutline(state.doc),
                apply(tr, outline) {
                    const items = tr.getMeta(outlineKey)
                    if (items) return { items }
                    if (!tr.docChanged || (!outline.pending && !touchesHeading(tr))) return outline
                    return readOutline(tr.doc, outline.items)
                },
            },
            appendTransaction: (transactions, _, state) => {
                if (!outlineKey.getState(state)?.pending || this.editor.view.composing) return null
                if (!transactions.some(tr => tr.docChanged)) return null
                if (transactions.some(tr => (tr.getMeta('appendedTransaction') ?? tr).getMeta('composition') != null)) return null
                return assignHeadingIds(state)
            },
            props: {
                handleDOMEvents: {
                    compositionend(view) {
                        // ProseMirror flushes the last composition mutation after this handler.
                        setTimeout(() => flushHeadingIds(view), 0)
                        return false
                    },
                },
            },
        })]
    },
})

export default MarkdownHeading
