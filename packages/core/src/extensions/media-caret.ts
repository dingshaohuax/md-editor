import type { NodeType, ResolvedPos } from '@tiptap/pm/model'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export function isPlainClick(event: MouseEvent) {
    return event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
}

function isAfterStandaloneMedia(cursor: ResolvedPos, type: NodeType) {
    if (cursor.parent.childCount === 1) return cursor.index() === 1 && cursor.parent.firstChild?.type === type

    // Markdown can leave spaces after the media, with the caret anywhere in that text.
    let found = false
    for (let i = 0; i < cursor.parent.childCount; i++) {
        const child = cursor.parent.child(i)
        if (child.isText && !child.textContent.trim()) continue
        if (found || child.type !== type || i >= cursor.index()) return false
        found = true
    }
    return found
}

export function createMediaCaretPlugin(type: NodeType) {
    return new Plugin({
        props: {
            decorations({ doc, selection }) {
                const cursor = selection instanceof TextSelection && selection.$cursor
                if (!cursor || !isAfterStandaloneMedia(cursor, type)) return null

                return DecorationSet.create(doc, [
                    Decoration.node(cursor.before(), cursor.after(), { class: 'md-editor-media-end' }),
                ])
            },
            handleClickOn(view, pos, node, nodePos, event, direct) {
                // Rounded mouse coordinates can hit the media even when the click landed just outside it.
                if (!direct || node.type !== type || !view.editable || !isPlainClick(event)) return false
                if (pos !== nodePos + node.nodeSize || event.target !== view.nodeDOM(nodePos)?.parentNode) return false

                view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)))
                view.focus()
                return true
            },
        },
    })
}
