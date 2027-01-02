import { findParentNodeClosestToPos, type JSONContent } from '@tiptap/react'
import type { VizelNodeTypeOption } from '@vizel/core'
import { blockInsertionRange, getEditableNodeAt, type BlockTarget } from '../../extensions/block-insert.ts'
import { isCustomBlockType } from '../../extensions/custom-block/registry.ts'
import { fileInsertionPosition } from '../../extensions/file-insert.ts'

export function getTurnIntoOptions({ editor, pos, node }: BlockTarget, types: readonly VizelNodeTypeOption[]) {
    if (getEditableNodeAt(editor, pos) !== node) return []
    // Opening the handle leaves the text selection in its original block.
    const target = editor.state.doc.resolve(pos)
    return types.filter(({ name }) => name === 'paragraph' ||
        (name !== node.type.name && !findParentNodeClosestToPos(target, parent => parent.type.name === name)))
}

export function imageInsertionPosition({ editor, pos, node }: BlockTarget): number | null {
    if (getEditableNodeAt(editor, pos) !== node) return null

    // Markdown table cells need the image in the existing paragraph.
    const end = editor.state.doc.resolve(pos + node.nodeSize)
    if (node.type.name === 'paragraph' && end.parent.type.spec.tableRole) return fileInsertionPosition(end)

    // A blank list item or quote can contain a single empty text block.
    let emptyBlock = node
    let contentStart = pos + 1
    while (!emptyBlock.isTextblock && emptyBlock.childCount === 1 && emptyBlock.firstChild) {
        emptyBlock = emptyBlock.firstChild
        contentStart += 1
    }
    return emptyBlock.isTextblock && emptyBlock.childCount === 0 ? contentStart : end.pos
}

export function turnIntoBlock({ editor, pos, node }: BlockTarget, nodeType: VizelNodeTypeOption) {
    if (isCustomBlockType(node.type.name) || getEditableNodeAt(editor, pos) !== node) return
    editor.chain().focus().setNodeSelection(pos).run()
    nodeType.command(editor)
}

export function insertBlock(target: BlockTarget, content: JSONContent, cursorOffset?: number) {
    const range = blockInsertionRange(target, content.type)
    if (!range) return

    const chain = target.editor.chain()
        .focus()
        .insertContentAt(range, content, { updateSelection: false })
    const selection = cursorOffset === undefined ? chain.setNodeSelection(range.from) : chain.setTextSelection(range.from + cursorOffset)
    selection.scrollIntoView().run()
}

export function insertTabs(target: BlockTarget) {
    insertBlock(target, {
        type: 'tabs',
        content: [1, 2].map(index => ({
            type: 'tab',
            attrs: { title: `选项卡 ${index}` },
            content: [{ type: 'paragraph' }],
        })),
    }, 3) // tabs → tab → paragraph content
}
