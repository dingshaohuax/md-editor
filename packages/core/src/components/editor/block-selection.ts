import { GapCursor } from '@tiptap/pm/gapcursor'
import type { Node as ProseMirrorNode, ResolvedPos } from '@tiptap/pm/model'
import { NodeSelection, Selection, type SelectionBookmark, TextSelection } from '@tiptap/pm/state'
import type { Mappable } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'
import { lineStarts } from '../../extensions/code-block/diff.ts'

const blocks = 'blockquote, .md-editor-callout, .md-editor-custom-container, .md-editor-code-block, .md-editor-tabs'
const caretBlocks = new Set(['codeBlock', 'tabs', 'table', 'blockquote', 'callout', 'blockMath', 'diagram', 'customBlock', 'customContainer'])
const customBlockFrame = '.node-customBlock, [data-md-editor-custom-block]'
const caretContainers = new Set(['blockquote', 'callout', 'customContainer', 'tab'])
const codePadding = '.md-editor-code-toolbar, .md-editor-code-body, .md-editor-code-body > pre'
const blockPadding = [
    blocks,
    customBlockFrame,
    codePadding,
    '.md-editor-callout-header',
    '.md-editor-callout-body',
    '.md-editor-custom-container-body',
    '.md-editor-tab',
].join(', ')

// React 容器可以有多层包装，正文内的子块仍由各自的规则处理。
function containerFrame(target: Element) {
    const part = target.closest('.md-editor-custom-container-header, .node-customContainer, .md-editor-custom-container-body')
    return part?.matches('.md-editor-custom-container-body') ? null : part
}

export function isBlockPadding(target: Element) {
    return target.matches(blockPadding) || !!target.closest('.md-editor-callout-title') || !!containerFrame(target)
}

// posAtCoords can return an adjacent node for an atom, or the first paragraph for a container header.
export function customBlockPosition(view: EditorView, target: Element) {
    const header = containerFrame(target)
    // 穿过正文与手柄之间的留白时，沿用 Tabs 的坐标定位，避免切换到外层容器。
    if (header && target.querySelector('.md-editor-custom-container-body')) return
    const frame = header ? header.closest('.md-editor-custom-container') : target.closest('.node-customBlock')
    if (!frame || (!header && frame.parentElement !== view.dom)) return
    const pos = view.posAtDOM(frame, 0) - (header ? 1 : 0)
    if (pos >= 0 && view.nodeDOM(pos) === frame) return pos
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

type BlockSide = 'before' | 'after'

// 相邻块之间的位置相同，撤销和映射时仍要跟随点选的那一块。
function blockBookmark(pos: number, side: BlockSide): SelectionBookmark {
    return {
        map: mapping => blockBookmark(mapping.map(pos, side === 'before' ? 1 : -1), side),
        resolve(doc) {
            const $pos = doc.resolve(pos)
            const block = side === 'before' ? $pos.nodeAfter : $pos.nodeBefore
            if ((!$pos.depth || caretContainers.has($pos.parent.type.name)) && block && caretBlocks.has(block.type.name)) {
                return new BlockCursor($pos, side)
            }
            return Selection.near($pos)
        },
    }
}

class BlockCursor extends GapCursor {
    readonly side: BlockSide

    constructor($pos: ResolvedPos, side: BlockSide) {
        super($pos)
        this.side = side
    }

    eq(other: Selection) {
        return other instanceof BlockCursor && this.side === other.side && super.eq(other)
    }

    getBookmark() {
        return blockBookmark(this.head, this.side)
    }

    map(doc: ProseMirrorNode, mapping: Mappable) {
        return this.getBookmark().map(mapping).resolve(doc)
    }
}

export function isBeforeBlock(selection: Selection) {
    return selection instanceof BlockCursor && selection.side === 'before'
}

// 两个块共用同一处间隙，手柄要跟随光标所在的那一侧。
export function blockHandlePosition(selection: Selection) {
    const { $from, from } = selection
    if (selection instanceof BlockCursor) {
        if (selection.side === 'before') return from
        const block = $from.nodeBefore
        return block ? from - block.nodeSize : undefined
    }
    if (!selection.empty) return from
    if ($from.parent.inlineContent) return $from.before()
}

function caretOutsideBlock($pos: ResolvedPos, side: BlockSide) {
    const adjacent = side === 'before' ? $pos.nodeBefore : $pos.nodeAfter
    if (adjacent?.type.name === 'paragraph') return TextSelection.create($pos.doc, $pos.pos + (side === 'before' ? -1 : 1))
    return new BlockCursor($pos, side)
}

function plainInteraction(view: EditorView, event: MouseEvent | KeyboardEvent) {
    return view.editable && !view.composing && !event.defaultPrevented &&
        !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
}

export function handleBlockKeyDown(view: EditorView, event: KeyboardEvent): boolean {
    if (event.isComposing || !plainInteraction(view, event)) return false
    const { selection, schema, doc } = view.state
    if (event.key === 'Enter') {
        // 文末已有 StarterKit 补的空段时直接进入，否则沿用原生的 createParagraphNear。
        if (!(selection instanceof BlockCursor) || selection.side !== 'after') return false
        const next = selection.$from.nodeAfter
        if (next?.type !== schema.nodes.paragraph || next.content.size || selection.to + next.nodeSize !== doc.content.size) return false
        view.dispatch(view.state.tr.setSelection(caretOutsideBlock(selection.$from, 'after')).scrollIntoView())
        return true
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return false
    const side = event.key === 'ArrowUp' ? 'before' : 'after'
    if (selection instanceof NodeSelection && selection.node.type.name === 'customBlock') {
        const caret = caretOutsideBlock(side === 'before' ? selection.$from : selection.$to, side)
        view.dispatch(view.state.tr.setSelection(caret).scrollIntoView())
        return true
    }
    const edge = side === 'before' ? 'start' : 'end'
    const $cursor = selection instanceof TextSelection && selection.$cursor
    if (!$cursor || $cursor.pos !== $cursor[edge]()) return false

    // 顶层容器只看正文首尾，选项卡组只看当前面板。
    const atEdge = (depth: number) => $cursor[side](depth) === $cursor[edge](depth - 1)
    const code = $cursor.depth === 1 && $cursor.parent.type === schema.nodes.codeBlock
    const bodyDepth = $cursor.node(1).type === schema.nodes.tabs ? 2 : 1
    const container = $cursor.depth === bodyDepth + 1 && caretContainers.has($cursor.node(bodyDepth).type.name) && atEdge($cursor.depth)
    const table = $cursor.depth === 4 && $cursor.node(1).type === schema.nodes.table && atEdge(4) && atEdge(3) && atEdge(2)
    if (!code && !container && !table) return false

    const caret = caretOutsideBlock(doc.resolve($cursor[side](1)), side)
    view.dispatch(view.state.tr.setSelection(caret).scrollIntoView())
    return true
}

function outerBlockAt(view: EditorView, from: number) {
    const node = view.state.doc.nodeAt(from)
    if (!node || !caretBlocks.has(node.type.name)) return
    const element = view.nodeDOM(from)
    if (element?.nodeType !== 1) return
    const rect = (element as Element).getBoundingClientRect()
    // 表格外层含上下边距，左右边界则由滚动容器决定。
    const content = node.type.name === 'table' ? (element as Element).querySelector('table')?.getBoundingClientRect() : rect
    if (content) return { from, to: from + node.nodeSize, rect, content }
}

// 两侧留白可能命中代码首行或隐藏面板，上下间距可能命中两个块之间的位置。
function caretOnOuterPadding(view: EditorView, event: MouseEvent) {
    const { dom, state: { doc } } = view
    const { clientX: x, clientY: y } = event
    const bounds = dom.getBoundingClientRect()
    if (x < bounds.left + dom.clientLeft || x >= bounds.left + dom.clientLeft + dom.clientWidth ||
        y < bounds.top + dom.clientTop || y >= bounds.top + dom.clientTop + dom.clientHeight) return

    const hit = view.posAtCoords({ left: x, top: y })
    if (!hit) return
    const $hit = doc.resolve(hit.pos)
    let block = outerBlockAt(view, $hit.depth ? $hit.before(1) : hit.pos)
    if (!$hit.depth && $hit.nodeBefore && (!block || y < block.content.top)) {
        const previous = outerBlockAt(view, hit.pos - $hit.nodeBefore.nodeSize)
        if (previous && (!block || y - previous.content.bottom <= block.content.top - y)) block = previous
    }
    if (!block) return
    const { from, to, rect, content } = block
    if (y < content.top || (y < content.bottom && x < rect.left)) return new BlockCursor(doc.resolve(from), 'before')
    if (x >= rect.right - 1) return new BlockCursor(doc.resolve(to), 'after')
    if (y >= content.bottom) return caretOutsideBlock(doc.resolve(to), 'after')
}

// 容器左边线保留整块选择，外层内边距属于正文。
function containerBodyAt(target: Element, event: MouseEvent) {
    if (target.matches('.md-editor-tab, .md-editor-callout-body, .md-editor-custom-container-body')) return target
    if (target.matches(codePadding)) return target.closest('.md-editor-code-block')
    // 只在点击的包装层内查找正文，避免把旁边的标题也当成正文留白。
    const customBody = target.closest('.md-editor-custom-container') && target.querySelector('.md-editor-custom-container-body')
    if (!customBody && !target.matches('blockquote, .md-editor-callout')) return
    if (event.clientX < target.getBoundingClientRect().left + target.clientLeft) return
    if (customBody) return customBody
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
    if (caretBlocks.has(node.type.name)) return new BlockCursor(doc.resolve(after ? to : from), after ? 'after' : 'before')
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
    if (view.state.schema.nodes.customBlock && target !== view.dom && target.matches(customBlockFrame)) {
        const pos = customBlockPosition(view, target)
        return pos !== undefined && selectWithPointer(view, event, NodeSelection.create(view.state.doc, pos))
    }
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
