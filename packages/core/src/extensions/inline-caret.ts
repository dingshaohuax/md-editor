import type { Mark, ResolvedPos } from '@tiptap/pm/model'
import { type EditorState, Plugin, Selection, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

export function isPlainClick(event: MouseEvent) {
    return event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
}

function isBoundaryMark(mark: Mark) {
    return mark.type.name === 'code' || mark.type.name === 'link'
}

function boundary(cursor: ResolvedPos) {
    if (cursor.textOffset) return
    const { nodeBefore, nodeAfter } = cursor
    const before = nodeBefore?.isText ? nodeBefore.marks.find(isBoundaryMark) : undefined
    const after = nodeAfter?.isText ? nodeAfter.marks.find(isBoundaryMark) : undefined
    // 链接里的粗体等普通格式可能把同一链接分成多个文本节点。
    if ((!before && !after) || (before && after && before.eq(after))) return
    return { cursor, before, after }
}

// 同一个文档位置可以在左侧标记内、正文中或右侧标记内。
function currentBoundary({ selection, storedMarks }: EditorState) {
    const cursor = selection instanceof TextSelection && selection.$cursor
    if (!cursor) return
    const edge = boundary(cursor)
    if (!edge) return
    const marks = storedMarks ?? cursor.marks()
    const active = [edge.before, edge.after].find(mark => mark?.isInSet(marks))
    return { ...edge, active }
}

function selectSide(state: EditorState, cursor: ResolvedPos, inside?: Mark) {
    const marks = cursor.marks().filter(mark => !isBoundaryMark(mark))
    const tr = state.tr.setSelection(new TextSelection(cursor))
    return tr.ensureMarks(inside ? inside.addToSet(marks) : marks)
}

// 图片、播放器和附件边缘也可能紧挨链接或代码。
export function placeTextCaret(view: EditorView, pos: number) {
    const cursor = view.state.doc.resolve(pos)
    view.dispatch(selectSide(view.state, cursor).setMeta('pointer', true))
    view.focus()
}

function placeInlineCaret(view: EditorView, event: MouseEvent) {
    if (!view.editable || view.composing || event.detail !== 1 || !isPlainClick(event)) return false
    const target = event.target as Element | null
    if (target?.closest('[contenteditable="false"]')) return false
    const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
    if (!hit) return false
    const { doc, selection } = view.state
    if (hit.pos > selection.from && hit.pos < selection.to) return false
    const edge = boundary(doc.resolve(hit.pos))
    if (!edge) return false

    // 外间距属于正文。两个标记相邻时，按实际点到的元素判断是哪一侧。
    const element = target?.closest('code, a[href]')
    let inside: Mark | undefined
    if (element) inside = view.posAtDOM(element, 0) === hit.pos ? edge.after : edge.before
    view.dispatch(selectSide(view.state, edge.cursor, inside).setMeta('pointer', true))
    // 触屏合成的 mousedown 可能被浏览器重置选区。鼠标仍由 ProseMirror 处理拖选。
    if (event.view?.matchMedia('(pointer: coarse)').matches) {
        event.preventDefault()
        view.focus()
        return true
    }
    return false
}

// 零宽图片会让浏览器在长代码或链接前换行，WebKit 又会忽略空 span 前的光标。
// 用不可选中的 WORD JOINER 保留光标位置，避免复制时带上这个字符。
function separator(view: EditorView) {
    const span = view.dom.ownerDocument.createElement('span')
    span.setAttribute('aria-hidden', 'true')
    span.style.cssText = '-webkit-user-select:none;user-select:none'
    span.textContent = '\u2060'
    return span
}

function caretStop(pos: number, side: -1 | 1) {
    return Decoration.widget(pos, separator, { key: `inline-caret-${side}`, marks: [], side })
}

export const inlineCaret = new Plugin({
    props: {
        handleDOMEvents: { mousedown: placeInlineCaret },
        handleKeyDown(view, event) {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return false
            if (!view.editable || view.composing || event.isComposing || event.defaultPrevented ||
                event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false

            const edge = currentBoundary(view.state)
            if (!edge) return false
            const { cursor, before, after, active } = edge
            const toward = event.key === 'ArrowRight' ? after : before
            if (active !== toward) {
                // 两个标记相邻时，先退出当前标记，再进入另一侧。
                view.dispatch(selectSide(view.state, cursor, active ? undefined : toward).scrollIntoView())
                return true
            }

            // 已在段尾外侧，跳过 Tiptap 退出标记时自动插入的空格。
            if (event.key !== 'ArrowRight' || cursor.pos !== cursor.end()) return false
            const next = Selection.findFrom(cursor.doc.resolve(cursor.after()), 1)
            if (next) view.dispatch(view.state.tr.setSelection(next).scrollIntoView())
            return true
        },
        decorations(state) {
            const edge = currentBoundary(state)
            if (!edge) return null
            const { cursor, before, after, active } = edge
            // 两侧都有标记时，正文光标需要与左右文字分别隔开。
            const stops = before && after && !active
                ? [caretStop(cursor.pos, -1), caretStop(cursor.pos, 1)]
                : [caretStop(cursor.pos, active === before ? 1 : -1)]
            return DecorationSet.create(state.doc, stops)
        },
    },
})
