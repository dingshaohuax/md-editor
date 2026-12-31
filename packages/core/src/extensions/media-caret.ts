import type { Node, ResolvedPos } from '@tiptap/pm/model'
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

// 只检查光标两侧。相邻媒体共用一个位置，优先把光标画在后一个节点前面。
function mediaEdge(cursor: ResolvedPos) {
    const { parent, pos, textOffset } = cursor
    let right = cursor.index()
    let left = right - 1
    let before = parent.maybeChild(left)
    let after = parent.maybeChild(right)

    if (!textOffset && !before?.isText && after && media.has(after.type.name)) {
        return Decoration.node(pos, pos + after.nodeSize, { class: 'md-editor-media-start' })
    }

    // Markdown 可能在行尾保留空格，光标也可能在空格中间。
    let end = pos - textOffset
    while (before && isSpace(before)) {
        end -= before.nodeSize
        before = parent.maybeChild(--left)
    }
    if (!before || !media.has(before.type.name)) return null

    // Shift+Enter 和段尾都算行尾，其余位置保留原生文字光标。
    while (isSpace(after)) after = parent.maybeChild(++right)
    if (after && after.type.name !== 'hardBreak') return null
    return Decoration.node(end - before.nodeSize, end, { class: 'md-editor-media-end' })
}

export const mediaCaret = new Plugin({
    props: {
        decorations({ doc, selection }) {
            const cursor = selection instanceof TextSelection && selection.$cursor
            if (!cursor) return null
            const edge = mediaEdge(cursor)
            return edge ? DecorationSet.create(doc, [edge]) : null
        },
        handleClickOn(view, pos, node, nodePos, event, direct) {
            // Rounded mouse coordinates can hit the media even when the click landed just outside it.
            if (!direct || !media.has(node.type.name) || !view.editable || !isPlainClick(event)) return false
            if (pos !== nodePos && pos !== nodePos + node.nodeSize) return false
            if (event.target !== view.nodeDOM(nodePos)?.parentNode) return false

            placeTextCaret(view, pos)
            return true
        },
    },
})
