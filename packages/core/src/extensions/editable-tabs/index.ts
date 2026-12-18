import { DOMSerializer } from '@tiptap/pm/model'
import { ReactRenderer } from '@tiptap/react'
import { revealTabEvent, tabChangeEvent } from '../../scroll-target'
import { Tab, Tabs } from '../tabs'
import { changeTab, defaultTab, selectPanel, tabSelection, type TabAction } from './actions'
import { TabHeader, type HeaderProps } from './header'

// Panel visibility and ARIA links belong to this view, never the saved document.
export const EditableTab = Tab.extend({
    addNodeView() {
        return ({ node, view }) => {
            const { dom, contentDOM } = DOMSerializer.renderSpec(view.dom.ownerDocument, node.type.spec.toDOM!(node))
            return {
                dom,
                contentDOM,
                ignoreMutation: mutation => mutation.type === 'attributes' && mutation.target === dom,
            }
        }
    },
})

let nextId = 0

export const EditableTabs = Tabs.extend({
    addProseMirrorPlugins: () => [tabSelection],
    addNodeView() {
        return ({ editor, view, node, getPos }) => {
            const rendered = DOMSerializer.renderSpec(view.dom.ownerDocument, node.type.spec.toDOM!(node))
            const dom = rendered.dom as HTMLElement
            const contentDOM = rendered.contentDOM!
            const id = `md-editor-tabs-${++nextId}`
            let current = node
            let selected = defaultTab(node)

            function syncPanels() {
                Array.from(contentDOM.children).forEach((panel, index) => {
                    panel.id = `${id}-panel-${index}`
                    panel.setAttribute('role', 'tabpanel')
                    panel.setAttribute('aria-labelledby', `${id}-tab-${index}`)
                    panel.toggleAttribute('hidden', index !== selected)
                })
                dom.dispatchEvent(new Event(tabChangeEvent, { bubbles: true }))
            }

            function show(index: number) {
                if (selected === index || !current.maybeChild(index)) return
                selected = index
                syncPanels()
                header.updateProps({ selected })
            }

            function select(index: number) {
                show(index)
                const pos = getPos()
                const { selection, tr } = view.state
                // A caret left in a hidden panel would accept text on the next editor focus.
                if (!editor.isEditable || pos === undefined || selection.head <= pos || selection.head >= pos + current.nodeSize) return
                selectPanel(tr, pos, selected)
                view.dispatch(tr)
            }

            const header = new ReactRenderer<unknown, HeaderProps>(TabHeader, {
                editor,
                props: {
                    id, tabs: node, selected, onSelect: select,
                    onChange(action: TabAction) {
                        const pos = getPos()
                        if (!editor.isEditable || pos === undefined || view.state.doc.nodeAt(pos) !== current) return
                        const tr = view.state.tr
                        const index = changeTab(tr, pos, selected, action)
                        if (index === null) return
                        view.dispatch(tr)
                        show(index)
                        // Restore the new panel's caret before the browser reuses the old DOM selection.
                        if (action.type === 'add') view.focus()
                        else editor.commands.focus(undefined, { scrollIntoView: false })
                    },
                },
            })
            header.element.contentEditable = 'false'
            dom.prepend(header.element)
            // ProseMirror mounts the children after constructing or updating their parent.
            queueMicrotask(syncPanels)

            function reveal(event: Event) {
                const index = Array.from(contentDOM.children).findIndex(panel => panel.contains(event.target as Node))
                if (index !== -1 && index !== selected) select(index)
            }

            function panelAtCaret(tabs: typeof node) {
                if (!view.hasFocus()) return
                const { $head } = view.state.selection
                for (let depth = $head.depth; depth > 0; depth--) {
                    if ($head.node(depth) === tabs && $head.before(depth) === getPos()) return $head.index(depth)
                }
            }

            function followSelection() {
                const index = panelAtCaret(current)
                if (index !== undefined) show(index)
            }

            // Focusing the start of a document can put the caret in its hidden first tab.
            function alignCaret() {
                const index = panelAtCaret(current)
                if (index !== undefined && index !== selected && view.state.selection.empty) select(selected)
            }

            dom.addEventListener(revealTabEvent, reveal)
            editor.on('selectionUpdate', followSelection)
            editor.on('focus', alignCaret)
            return {
                dom,
                contentDOM,
                update(next) {
                    if (next.type !== node.type) return false
                    if (next.childCount !== current.childCount || next.children.some((tab, i) => !tab.sameMarkup(current.child(i)))) {
                        const initial = defaultTab(next)
                        const changedDefault = initial !== defaultTab(current) ||
                            next.child(initial).attrs.active !== current.child(initial).attrs.active
                        // Undo can change the default without moving the caret or firing selectionUpdate.
                        selected = panelAtCaret(next) ?? (changedDefault ? initial : Math.min(selected, next.childCount - 1))
                        header.updateProps({ tabs: next, selected })
                        queueMicrotask(syncPanels)
                    }
                    current = next
                    return true
                },
                stopEvent: event => event.type !== 'mousemove' && header.element.contains(event.target as Node),
                ignoreMutation: mutation => header.element.contains(mutation.target) || (mutation.type === 'attributes' && mutation.target === dom),
                destroy() {
                    editor.off('focus', alignCaret)
                    editor.off('selectionUpdate', followSelection)
                    dom.removeEventListener(revealTabEvent, reveal)
                    header.destroy()
                },
            }
        }
    },
})
