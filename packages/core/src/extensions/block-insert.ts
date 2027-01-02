import type { Node } from '@tiptap/pm/model'
import { findParentNodeClosestToPos, type Editor, type Range } from '@tiptap/react'
import { isCustomBlockType } from './custom-block/registry.ts'

export type BlockTarget = { editor: Editor; pos: number; node: Node }

// A pending upload or another edit can move the block or put a different one at its position.
export function getEditableNodeAt(editor: Editor, pos: number): Node | null {
    if (editor.isDestroyed || !editor.isEditable) return null
    const { doc } = editor.state
    return pos >= 0 && pos < doc.content.size ? doc.nodeAt(pos) : null
}

export function blockInsertionRange({ editor, pos, node }: BlockTarget, type?: string): Range | null {
    if (getEditableNodeAt(editor, pos) !== node) return null

    const block = editor.state.doc.resolve(pos)
    // Tabs and custom blocks are always siblings of the outer container.
    const depth = type === 'tabs' || isCustomBlockType(type) ? 0 : findParentNodeClosestToPos(
        block, parent => parent.type.name === 'tab' || parent.type.name === 'customContainer',
    )?.depth ?? 0
    const end = depth === block.depth ? pos + node.nodeSize : block.after(depth + 1)
    const replaceEmptyParagraph = depth === block.depth && node.type.name === 'paragraph' && node.childCount === 0
    return { from: replaceEmptyParagraph ? pos : end, to: end }
}
