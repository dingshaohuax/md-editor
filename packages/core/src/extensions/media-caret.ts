import type { Node, NodeType, ResolvedPos } from '@tiptap/pm/model'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { isPlainClick, placeTextCaret } from './inline-caret.ts'

const media = new Set(['image', 'audio', 'video', 'attachment', 'inlineMath'])

function isSpace(node: Node | null) {
    return node?.text !== undefined && !/\S/.test(node.text)
}

// 单独成段的媒体只高亮可见内容，保留 Markdown 中可能存在的首尾空格。
export function standaloneMediaRange(node: Node, pos: number) {
    if (node.type.name !== 'paragraph') return
    let range: { from: number; to: number } | undefined
    let from = pos + 1
    for (const child of node.children) {
        if (!isSpace(child)) {
            if (range || !media.has(child.type.name)) return
            range = { from, to: from + child.nodeSize }
        }
        from += child.nodeSize
    }
    return range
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

                placeTextCaret(view, pos)
                return true
            },
        },
    })
}
