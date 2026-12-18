import { closeHistory } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import { Plugin, Selection, TextSelection, type Transaction } from '@tiptap/pm/state'

export type TabAction =
    | { type: 'add' }
    | { type: 'remove' }
    | { type: 'edit'; title: string; active: boolean }

// The browser skips hidden panels, but the document range would still copy or delete them.
function tabBoundary({ $anchor, $head }: TextSelection) {
    const shared = $anchor.sharedDepth($head.pos)
    const forward = $anchor.pos < $head.pos
    for (let d = $anchor.depth; d > shared; d--) {
        if ($anchor.node(d).type.name === 'tab') return forward ? $anchor.end(d) : $anchor.start(d)
    }
    for (let d = shared + 1; d <= $head.depth; d++) {
        if ($head.node(d).type.name === 'tabs') return forward ? $head.before(d) : $head.after(d)
    }
}

export const tabSelection = new Plugin({
    appendTransaction(_transactions, _oldState, state) {
        let range = state.selection
        while (range instanceof TextSelection && !range.empty) {
            const edge = tabBoundary(range)
            if (edge === undefined) break
            // The nearest text at this edge can itself be inside an adjacent tab group.
            range = TextSelection.between(range.$anchor, state.doc.resolve(edge))
        }
        return range === state.selection ? null : state.tr.setSelection(range)
    },
})

export function defaultTab(tabs: Node): number {
    const index = tabs.children.findIndex(tab => tab.attrs.active)
    return index < 0 ? 0 : index
}

export function selectPanel(tr: Transaction, pos: number, index: number) {
    const start = tr.doc.resolve(pos + 1).posAtIndex(index)
    tr.setSelection(Selection.near(tr.doc.resolve(start + 1)))
}

/** Edit the tab metadata or structure in a single undo step. Switching tabs is view-only. */
export function changeTab(tr: Transaction, pos: number, index: number, action: TabAction): number | null {
    const tabs = tr.doc.nodeAt(pos)
    if (tabs?.type.name !== 'tabs' || !tabs.maybeChild(index)) return null
    const start = tr.doc.resolve(pos + 1).posAtIndex(index)
    const end = start + tabs.child(index).nodeSize

    closeHistory(tr)
    if (action.type === 'edit') {
        const title = action.title.trim()
        if (!title || /[\r\n]/.test(title)) return null
        const { attrs } = tabs.child(index)
        if (attrs.title !== title) tr.setNodeAttribute(start, 'title', title)
        if (attrs.active !== action.active) tr.setNodeAttribute(start, 'active', action.active)
        if (action.active) {
            tabs.forEach((tab, offset, i) => {
                if (i !== index && tab.attrs.active) tr.setNodeAttribute(pos + 1 + offset, 'active', false)
            })
        }
        if (tr.selection.from <= start || tr.selection.to >= end) selectPanel(tr, pos, index)
        return index
    }

    if (action.type === 'add') {
        const titles = new Set(tabs.children.map(tab => tab.attrs.title))
        let number = tabs.childCount + 1
        while (titles.has(`选项卡 ${number}`)) number++
        const tab = tabs.type.schema.nodes.tab.createAndFill({ title: `选项卡 ${number}` })
        if (!tab) return null
        tr.insert(pos + tabs.nodeSize - 1, tab)
        index = tabs.childCount
    } else {
        if (tabs.childCount === 1) return null
        tr.delete(start, end)
        index = Math.min(index, tabs.childCount - 2)
    }

    selectPanel(tr, pos, index)
    return index
}
