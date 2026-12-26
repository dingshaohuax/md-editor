import { GapCursor } from '@tiptap/pm/gapcursor'
import type { Node as ProseMirrorNode, ResolvedPos } from '@tiptap/pm/model'
import { NodeSelection, Selection, type SelectionBookmark, TextSelection } from '@tiptap/pm/state'
import type { Mappable } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'
import { lineStarts } from '../../extensions/code-block/diff.ts'

const blocks = 'blockquote, .md-editor-callout, .md-editor-code-block, .md-editor-tabs'
const blockEnds = new Set(['codeBlock', 'tabs', 'table', 'blockquote', 'callout', 'blockMath', 'diagram'])
const caretContainers = new Set(['blockquote', 'callout', 'tab'])
const codePadding = '.md-editor-code-toolbar, .md-editor-code-body, .md-editor-code-body > pre'
const blockPadding = [
    blocks,
    codePadding,
    '.md-editor-callout-header',
    '.md-editor-callout-body',
    '.md-editor-tab',
].join(', ')

export function isBlockPadding(target: Element) {
    return target.matches(blockPadding) || !!target.closest('.md-editor-callout-title')
}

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

// 原生 GapCursor 在还原选区时会跳进后面的标题或段落。只要前面的块仍在，
// 撤销换行和映射其他编辑时都应保留这个明确点选的块尾位置。
function blockEndBookmark(pos: number): SelectionBookmark {
    return {
        map: mapping => blockEndBookmark(mapping.map(pos, -1)),
        resolve(doc) {
            const $pos = doc.resolve(pos)
            const block = $pos.nodeBefore
            if ((!$pos.depth || caretContainers.has($pos.parent.type.name)) && block && blockEnds.has(block.type.name)) {
                return new BlockEndCursor($pos)
            }
            return Selection.near($pos)
        },
    }
}

class BlockEndCursor extends GapCursor {
    getBookmark() {
        return blockEndBookmark(this.head)
    }

    map(doc: ProseMirrorNode, mapping: Mappable) {
        return this.getBookmark().map(mapping).resolve(doc)
    }
}

function caretBelowBlock($after: ResolvedPos) {
    if ($after.nodeAfter?.type.name === 'paragraph') return TextSelection.create($after.doc, $after.pos + 1)
    return new BlockEndCursor($after)
}

function plainInteraction(view: EditorView, event: MouseEvent | KeyboardEvent) {
    return view.editable && !view.composing && !event.defaultPrevented &&
        !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
}

export function handleBlockKeyDown(view: EditorView, event: KeyboardEvent): boolean {
    if ((event.key !== 'ArrowDown' && event.key !== 'Enter') || event.isComposing || !plainInteraction(view, event)) return false
    const { selection, schema, doc } = view.state
    if (event.key === 'Enter') {
        // 文末已有 StarterKit 补的空段时直接进入，否则沿用原生的 createParagraphNear。
        if (!(selection instanceof BlockEndCursor)) return false
        const next = selection.$from.nodeAfter
        if (next?.type !== schema.nodes.paragraph || next.content.size || selection.to + next.nodeSize !== doc.content.size) return false
        view.dispatch(view.state.tr.setSelection(caretBelowBlock(selection.$from)).scrollIntoView())
        return true
    }
    const $cursor = selection instanceof TextSelection && selection.$cursor
    if (!$cursor || $cursor.pos !== $cursor.end()) return false

    // 顶层容器只看正文的最后一行，选项卡组只看当前面板。
    const codeEnd = $cursor.depth === 1 && $cursor.parent.type === schema.nodes.codeBlock
    const bodyDepth = $cursor.node(1).type === schema.nodes.tabs ? 2 : 1
    const containerEnd = $cursor.depth === bodyDepth + 1 && caretContainers.has($cursor.node(bodyDepth).type.name) &&
        $cursor.after() === $cursor.end(bodyDepth)
    const tableEnd = $cursor.depth === 4 && $cursor.node(1).type === schema.nodes.table &&
        $cursor.after(3) === $cursor.end(2) && $cursor.after(2) === $cursor.end(1) && $cursor.after() === $cursor.end(3)
    if (!codeEnd && !containerEnd && !tableEnd) return false

    const caret = caretBelowBlock(doc.resolve($cursor.after(1)))
    view.dispatch(view.state.tr.setSelection(caret).scrollIntoView())
    return true
}

// 点击块右侧的编辑区留白时，浏览器可能返回代码首行或隐藏面板里的位置。
// 块下方的间距则通常直接命中两个块之间的位置。
function caretOnOuterPadding(view: EditorView, event: MouseEvent) {
    const { dom, state: { doc } } = view
    const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
    if (!hit) return
    const $hit = doc.resolve(hit.pos)
    const $after = $hit.depth ? doc.resolve($hit.after(1)) : $hit
    const block = $after.nodeBefore
    if (!block || !blockEnds.has(block.type.name)) return

    const bounds = dom.getBoundingClientRect()
    if (event.clientX >= bounds.left + dom.clientLeft + dom.clientWidth ||
        event.clientY >= bounds.top + dom.clientTop + dom.clientHeight) return
    const element = view.nodeDOM($after.pos - block.nodeSize)
    if (element?.nodeType !== 1) return
    const rect = (element as Element).getBoundingClientRect()
    // 表格外层含上下边距，右边界则由滚动容器决定。
    const content = block.type.name === 'table' ? (element as Element).querySelector('table')?.getBoundingClientRect() : rect
    if (!content || event.clientY < content.top) return
    // 右侧要停在块本身之后。默认的间隙检测会在后面有标题或文字时跳进相邻节点。
    if (event.clientX >= rect.right - 1) return new BlockEndCursor($after)
    if (event.clientY >= content.bottom) return caretBelowBlock($after)
}

// 引用和提示块的左边线保留整块选择。提示块的外层内边距也属于正文。
function containerBodyAt(target: Element, event: MouseEvent) {
    if (target.matches('.md-editor-tab, .md-editor-callout-body')) return target
    if (target.matches(codePadding)) return target.closest('.md-editor-code-block')
    if (!target.matches('blockquote, .md-editor-callout')) return
    if (event.clientX < target.getBoundingClientRect().left + target.clientLeft) return
    return target.matches('blockquote') ? target : target.querySelector(':scope > .md-editor-callout-body')
}

// 代码不折行。底部留白落在全文末尾，左右留白分别落在对应行的行首和行尾。
function codePaddingOffset(node: ProseMirrorNode, rect: DOMRect, y: number, atStart: boolean) {
    if (y < rect.top) return 0
    if (y >= rect.bottom) return node.content.size

    const text = node.textContent
    const starts = lineStarts(text)
    const line = Math.floor((y - rect.top) * starts.length / (rect.bottom - rect.top))
    if (atStart) return starts[line]
    const next = starts[line + 1]
    if (next === undefined) return text.length
    return text[next - 2] === '\r' ? next - 2 : next - 1
}

// 只在命中的正文内找最近的直接子块，避免选中外层容器或跳进隐藏面板。
function caretOnContainerPadding(view: EditorView, target: Element, body: Element, event: MouseEvent) {
    const { doc } = view.state
    let pos = view.posAtDOM(body, 0)
    if (pos < 0) return
    const container = doc.resolve(pos).parent
    if (container.type.name === 'codeBlock') {
        const rect = body.querySelector('pre > code')?.getBoundingClientRect()
        if (!rect) return
        // 横向滚动后 code 的左边界会移出视口，固定的行标记栏仍对应行首。
        const offset = codePaddingOffset(container, rect, event.clientY, target.matches('.md-editor-code-body'))
        return TextSelection.create(doc, pos + offset)
    }
    if (!caretContainers.has(container.type.name)) return

    const { clientX: x, clientY: y } = event
    let nearest: { node: ProseMirrorNode; from: number; rect: DOMRect } | undefined
    for (const node of container.children) {
        const element = view.nodeDOM(pos)
        if (element?.nodeType !== 1) return
        const rect = (element as Element).getBoundingClientRect()
        if (nearest && y - nearest.rect.bottom < rect.top - y) break
        nearest = { node, from: pos, rect }
        if (y < rect.bottom) break
        pos += node.nodeSize
    }
    if (!nearest) return

    const { node, from, rect } = nearest
    const to = from + node.nodeSize
    const beside = y >= rect.top && y < rect.bottom
    const after = y >= rect.bottom || (beside && x >= rect.right - 1)
    if (after && blockEnds.has(node.type.name)) return new BlockEndCursor(doc.resolve(to))
    if (!node.isTextblock) return new GapCursor(doc.resolve(after ? to : from))

    // 多行文字两侧按点击的行定位，忽略浏览器返回的相邻块或隐藏面板位置。
    if (beside) {
        const hit = view.posAtCoords({ left: Math.max(rect.left, Math.min(x, rect.right - 1)), top: y })
        if (hit && hit.pos > from && hit.pos < to) return TextSelection.create(doc, hit.pos)
    }
    return TextSelection.create(doc, after ? to - 1 : from + 1)
}

function selectWithPointer(view: EditorView, event: MouseEvent, selection: Selection) {
    event.preventDefault()
    // ProseMirror 只会滚动已聚焦的编辑器，长代码块后的光标可能在视口外。
    if (!view.hasFocus()) view.focus()
    if (selection.empty || !selection.eq(view.state.selection)) {
        const tr = view.state.tr.setSelection(selection).setMeta('pointer', true)
        view.dispatch(selection.empty ? tr.scrollIntoView() : tr)
    }
    return true
}

export function isHorizontalScrollbar(element: Element, y: number) {
    return y >= element.getBoundingClientRect().top + element.clientTop + element.clientHeight
}

export function selectBlockOnPadding(view: EditorView, event: MouseEvent, target = event.target as Element | null): boolean {
    if (event.button !== 0 || !plainInteraction(view, event)) return false

    if (target?.nodeType !== 1) return false
    // 滚动条仍由浏览器处理。
    if (target !== view.dom && (target.tagName === 'PRE' || target.matches('.tableWrapper')) &&
        isHorizontalScrollbar(target, event.clientY)) return false
    if (target === view.dom || target.matches('.tableWrapper, .vizel-table, .vizel-table-cell, .vizel-table-header')) {
        const caret = caretOnOuterPadding(view, event)
        if (caret) return selectWithPointer(view, event, caret)
        if (target === view.dom) return false
    }

    // 只处理直接命中容器的留白，行尾仍由段落或 code 定位光标。
    if (!isBlockPadding(target)) {
        prepareTextClick(view, target, event)
        return false
    }

    const body = containerBodyAt(target, event)
    if (body) {
        const caret = caretOnContainerPadding(view, target, body, event)
        return caret ? selectWithPointer(view, event, caret) : false
    }

    const block = target.closest(blocks)
    if (!block) return false
    const pos = view.posAtDOM(block, 0) - 1
    if (pos < 0 || view.nodeDOM(pos) !== block) return false
    const node = view.state.doc.nodeAt(pos)
    if (!node || !NodeSelection.isSelectable(node)) return false

    return selectWithPointer(view, event, NodeSelection.create(view.state.doc, pos))
}
