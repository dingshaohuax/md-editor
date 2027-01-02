import { Slice, type Node, type NodeType, type ResolvedPos } from '@tiptap/pm/model'
import { Selection, TextSelection, type SelectionBookmark, type Transaction } from '@tiptap/pm/state'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import type { Mappable } from '@tiptap/pm/transform'
import type { ScopedSelectAllOptions } from './index.ts'
import { isWholeTableSelection } from './table-selection.ts'

// 保持抽离扩展前的 ProseMirror 选区序列化格式。
const contentSelectionID = 'mdEditorBlockContent'

// 空段和空代码块的选区仍然是光标。用选区本身区分第一次全选和再次扩大范围。
export class ContentTextSelection extends TextSelection {
    readonly scopeDepth: number

    constructor($from: ResolvedPos, $to: ResolvedPos, scopeDepth: number) {
        super($from, $to)
        this.scopeDepth = scopeDepth
    }

    replace(tr: Transaction, content = Slice.empty) {
        super.replace(tr, content)
        // 只有一个容器时，Tiptap 可能把清空内容当作删除全文并移除容器。
        if (!content.size) tr.setMeta('preventClearDocument', true)
    }

    getBookmark() {
        return textContentBookmark(this.from, this.to, this.$from.node(this.scopeDepth).type)
    }

    map(doc: Node, mapping: Mappable): Selection {
        return this.getBookmark().map(mapping).resolve(doc)
    }
}

// 撤销或格式变更后，仅当选区仍覆盖同类容器的全部正文时才恢复分层全选。
function textContentBookmark(anchor: number, head: number, scope: NodeType): ReturnType<TextSelection['getBookmark']> {
    return {
        anchor, head,
        map: mapping => textContentBookmark(mapping.map(anchor), mapping.map(head), scope),
        resolve(doc) {
            const $from = doc.resolve(anchor), $to = doc.resolve(head)
            if ($from.depth && $from.parent.inlineContent && anchor === $from.start() && head === $from.end()) {
                if ($from.parent.type === scope) return new ContentTextSelection($from, $to, $from.depth)
                const parent = $from.node(-1)
                if (parent.type === scope && parent.childCount === 1) return new ContentTextSelection($from, $to, $from.depth - 1)
            }
            return TextSelection.between($from, $to)
        },
    }
}

function contentBookmark(from: number, to: number): SelectionBookmark {
    return {
        map: mapping => contentBookmark(mapping.map(from), mapping.map(to, -1)),
        resolve: doc => BlockContentSelection.fromJSON(doc, { from, to }),
    }
}

// 首尾可能是公式、表格或嵌套容器。向内寻找文字会漏选，甚至进入隐藏的 Tab。
export class BlockContentSelection extends Selection {
    content() {
        return this.$from.doc.slice(this.from, this.to)
    }

    replace(tr: Transaction, content = Slice.empty) {
        if (content.size) return super.replace(tr, content)
        // deleteRange 会扩大到整个引用或提示块。精确删除会按 schema 补回空段落。
        tr.delete(this.from, this.to).setMeta('preventClearDocument', true)
        tr.setSelection(Selection.near(tr.doc.resolve(this.from)))
    }

    eq(other: Selection) {
        return other instanceof BlockContentSelection && this.from === other.from && this.to === other.to
    }

    getBookmark() {
        return contentBookmark(this.from, this.to)
    }

    map(doc: Node, mapping: Mappable): Selection {
        return this.getBookmark().map(mapping).resolve(doc)
    }

    toJSON() {
        return { type: contentSelectionID, from: this.from, to: this.to }
    }

    static fromJSON(doc: Node, { from, to }: { from: number; to: number }): Selection {
        const $from = doc.resolve(from)
        if (!$from.depth || $from.parent.inlineContent || from !== $from.start() || to !== $from.end()) {
            return Selection.near($from)
        }
        return new BlockContentSelection($from, doc.resolve(to))
    }
}

Selection.jsonID(contentSelectionID, BlockContentSelection)

function selectContent($pos: ResolvedPos, depth: number, containers: readonly string[]) {
    const node = $pos.node(depth)
    const from = $pos.start(depth)
    const to = $pos.end(depth)
    const { doc } = $pos
    if (node.inlineContent) return new ContentTextSelection(doc.resolve(from), doc.resolve(to), depth)
    // 单段保留原生文本编辑、格式工具栏和行内节点。子块本身也能独立全选时，保留外层这一级。
    const child = node.firstChild
    if (node.childCount === 1 && child?.isTextblock && !child.type.spec.code && !containers.includes(child.type.name)) {
        return new ContentTextSelection(doc.resolve(from + 1), doc.resolve(to - 1), depth)
    }
    return new BlockContentSelection(doc.resolve(from), doc.resolve(to))
}

export function enclosingSelection(selection: Selection, { containers, tables }: ScopedSelectAllOptions) {
    // CellSelection 的主范围只有头部单元格，不能再从该格内部开始全选。
    const cells = selection instanceof CellSelection ? selection : null
    const $pos = cells ? cells.$anchorCell : selection.$from
    const shared = cells ? $pos.depth - 1 : $pos.sharedDepth(selection.to)
    for (let depth = shared; depth > 0; depth--) {
        const node = $pos.node(depth)
        const role = tables && node.type.spec.tableRole
        if (role === 'table') {
            if (cells && depth === shared && isWholeTableSelection(cells)) continue
            const start = $pos.start(depth)
            const { map } = TableMap.get(node)
            // CellSelection 在 head 单元格接收输入，让选区从右下角延伸到左上角。
            return CellSelection.create($pos.doc, start + map[map.length - 1], start + map[0])
        }
        if (role !== 'cell' && role !== 'header_cell' && !containers.includes(node.type.name)) continue
        const next = selectContent($pos, depth, containers)
        // 手动反向选满也算本级全选，普通空光标则要先停一次。
        if (next instanceof ContentTextSelection && selection instanceof TextSelection) {
            const full = next.from === selection.from && next.to === selection.to
            if (full && (!selection.empty || selection instanceof ContentTextSelection)) continue
        } else if (next.eq(selection)) continue
        return next
    }
}
