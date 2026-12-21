import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

const blocks = 'blockquote, .md-editor-callout, .md-editor-code-block, .md-editor-tabs'
const padding = [
    blocks,
    '.md-editor-callout-body',
    '.md-editor-code-body',
    '.md-editor-code-body > pre',
    '.md-editor-tabs-body',
    '.md-editor-tab',
].join(', ')

// 整块选中时浏览器会把块当作拖动目标，触屏再点文字可能回到块首。
// 先在命中的文字处收起选区，再让编辑器继续处理点击和拖选。
function prepareTextClick(view: EditorView, target: Element, event: MouseEvent) {
    const { doc, selection } = view.state
    if (!(selection instanceof NodeSelection) || !target.closest('.ProseMirror-selectednode')?.matches(blocks) ||
        target.closest('[contenteditable="false"]')) return

    const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
    if (!hit || hit.pos <= selection.from || hit.pos >= selection.to || !doc.resolve(hit.pos).parent.inlineContent) return
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, hit.pos)).setMeta('pointer', true))
}

export function selectBlockOnPadding(view: EditorView, event: MouseEvent): boolean {
    if (!view.editable || view.composing || event.defaultPrevented || event.button !== 0 ||
        event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false

    // 只处理直接命中容器的留白，行尾仍由段落或 code 定位光标。
    const target = event.target as Element | null
    if (target?.nodeType !== 1) return false
    if (!target.matches(padding)) {
        prepareTextClick(view, target, event)
        return false
    }

    // pre 的横向滚动条也会收到 mousedown。
    if (target.tagName === 'PRE' && event.clientY >= target.getBoundingClientRect().top + target.clientTop + target.clientHeight) return false

    const block = target.closest(blocks)
    if (!block) return false
    const pos = view.posAtDOM(block, 0) - 1
    if (pos < 0 || view.nodeDOM(pos) !== block) return false
    const node = view.state.doc.nodeAt(pos)
    if (!node || !NodeSelection.isSelectable(node)) return false

    event.preventDefault()
    const selection = NodeSelection.create(view.state.doc, pos)
    if (!selection.eq(view.state.selection)) {
        view.dispatch(view.state.tr.setSelection(selection).setMeta('pointer', true))
    }
    if (!view.hasFocus()) view.focus()
    return true
}
