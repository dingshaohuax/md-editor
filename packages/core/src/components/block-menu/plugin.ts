import type { DragHandlePlugin } from '@tiptap/extension-drag-handle'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { TableRect } from '@tiptap/pm/tables'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Editor } from '@tiptap/react'
import { standaloneMediaRange } from '../../extensions/media-caret.ts'
import { customBlockPosition, selectBlockOnPadding } from '../editor/block-selection.ts'
import { installTouchHandle, isCalloutHeaderGap } from './touch-handle.ts'

type HighlightTarget = { pos: number; node: Node; tableTarget: TableRect | null }

const blockHighlightKey = new PluginKey<DecorationSet>('mdEditorBlockHighlight')

export function setBlockMenuHighlight(editor: Editor, target: HighlightTarget | null) {
    // Tiptap's lockDragHandle command dispatches separately, even in a chain.
    editor.view.dispatch(editor.state.tr.setMeta(blockHighlightKey, target).setMeta('lockDragHandle', !!target))
}

// 只调整高亮范围，菜单的复制、删除和插入仍以原来的块为目标。
function highlightRange(doc: Node, { pos, node, tableTarget }: HighlightTarget) {
    const media = standaloneMediaRange(node, pos)
    if (media) return media

    // 单元格只有一个普通段落时，让手柄和格内光标覆盖同一块区域。
    if (tableTarget && node.type.name === 'paragraph') {
        const $pos = doc.resolve(pos)
        if ($pos.parent.type.spec.tableRole && $pos.parent.childCount === 1) {
            return { from: $pos.before(), to: $pos.after() }
        }
    }
    return { from: pos, to: pos + node.nodeSize }
}

function blockHighlights(doc: Node, target: HighlightTarget): DecorationSet {
    const { pos, node, tableTarget } = target
    if (pos >= doc.content.size || doc.nodeAt(pos) !== node) return DecorationSet.empty

    const { from, to } = highlightRange(doc, target)
    const highlights = [Decoration.node(from, to, { class: 'md-editor-block-highlight' })]
    if (tableTarget && doc.nodeAt(tableTarget.tableStart - 1) === tableTarget.table) {
        const { map, table, tableStart, top, bottom, left, right } = tableTarget
        for (const [axis, rect] of [
            ['row', { top, bottom, left: 0, right: map.width }],
            ['column', { top: 0, bottom: map.height, left, right }],
        ] as const) {
            for (const offset of map.cellsInRect(rect)) {
                const cell = table.nodeAt(offset)
                if (cell) highlights.push(Decoration.node(tableStart + offset, tableStart + offset + cell.nodeSize, {
                    class: `md-editor-table-delete-${axis}`,
                }))
            }
        }
    }
    return DecorationSet.create(doc, highlights)
}

export function createBlockMenuPlugin(
    element: HTMLButtonElement,
    controller: ReturnType<typeof DragHandlePlugin>,
    setPointerX: (x: number) => void,
): Plugin<DecorationSet> {
    return new Plugin<DecorationSet>({
        key: blockHighlightKey,
        state: {
            init: () => DecorationSet.empty,
            apply(transaction, decorations) {
                const target: HighlightTarget | null | undefined = transaction.getMeta(blockHighlightKey)
                if (target === undefined) return decorations.map(transaction.mapping, transaction.doc)
                return target ? blockHighlights(transaction.doc, target) : DecorationSet.empty
            },
        },
        props: {
            decorations: state => blockHighlightKey.getState(state),
            handleDOMEvents: {
                mousedown: (view, event) => {
                    if (!selectBlockOnPadding(view, event)) return false
                    const { selection } = view.state
                    // 取消尚未执行的悬停定位，触屏已在 pointerdown 时清除。
                    if (selection.empty || !element.hasAttribute('data-md-editor-touch')) controller.clearTarget()
                    if (!selection.empty) controller.updateTarget(view, selection.from)
                    else if (selection.$from.parent.inlineContent) controller.updateTarget(view, selection.$from.before())
                    return true
                },
                mousemove: (view, event) => {
                    if (element.hasAttribute('data-md-editor-touch') || isCalloutHeaderGap(event)) return true
                    if (view.state.schema.nodes.customBlock || view.state.schema.nodes.customContainer) {
                        const target = event.target as Element
                        if (target.closest('.md-editor-content') !== view.dom) {
                            controller.clearTarget()
                            return true
                        }
                        const position = customBlockPosition(view, target)
                        if (position !== undefined) {
                            controller.updateTarget(view, position)
                            return true
                        }
                    }
                    setPointerX(event.clientX)
                    return false
                },
                mouseleave: () => element.hasAttribute('data-md-editor-touch'),
            },
        },
        view: view => ({ destroy: installTouchHandle(view, element, controller, setPointerX) }),
    })
}
