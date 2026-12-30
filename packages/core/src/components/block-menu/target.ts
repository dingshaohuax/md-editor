import type { Node } from '@tiptap/pm/model'
import type { Editor, JSONContent, Range } from '@tiptap/react'
import type { VizelBlockMenuOpenDetail, VizelNodeTypeOption } from '@vizel/core'
import { isCustomBlockType } from '../../extensions/custom-block/registry.ts'

// A pending upload or another edit can move the block or put a different one at its position.
export function getBlockMenuNode(editor: Editor, pos: number): Node | null {
    if (editor.isDestroyed || !editor.isEditable) return null
    const { doc } = editor.state
    return pos >= 0 && pos < doc.content.size ? doc.nodeAt(pos) : null
}

export function turnIntoBlock({ editor, pos, node }: VizelBlockMenuOpenDetail, nodeType: VizelNodeTypeOption) {
    if (isCustomBlockType(node.type.name) || getBlockMenuNode(editor, pos) !== node) return
    editor.chain().focus().setNodeSelection(pos).run()
    nodeType.command(editor)
}

export function blockInsertionRange({ editor, pos, node }: Pick<VizelBlockMenuOpenDetail, 'editor' | 'pos' | 'node'>, type?: string): Range | null {
    if (getBlockMenuNode(editor, pos) !== node) return null

    const block = editor.state.doc.resolve(pos)
    // Tabs and custom blocks are always siblings of the outer container.
    let depth = type === 'tabs' || isCustomBlockType(type) ? 0 : block.depth
    while (depth && block.node(depth).type.name !== 'tab' && block.node(depth).type.name !== 'customContainer') depth--
    const end = depth === block.depth ? pos + node.nodeSize : block.after(depth + 1)
    const replaceEmptyParagraph = depth === block.depth && node.type.name === 'paragraph' && node.childCount === 0
    return { from: replaceEmptyParagraph ? pos : end, to: end }
}

export function insertBlock(target: VizelBlockMenuOpenDetail, content: JSONContent, cursorOffset?: number) {
    const range = blockInsertionRange(target, content.type)
    if (!range) return

    const chain = target.editor.chain()
        .focus()
        .insertContentAt(range, content, { updateSelection: false })
    const selection = cursorOffset === undefined ? chain.setNodeSelection(range.from) : chain.setTextSelection(range.from + cursorOffset)
    selection.scrollIntoView().run()
}

export function insertTabs(target: VizelBlockMenuOpenDetail) {
    insertBlock(target, {
        type: 'tabs',
        content: [1, 2].map(index => ({
            type: 'tab',
            attrs: { title: `选项卡 ${index}` },
            content: [{ type: 'paragraph' }],
        })),
    }, 3) // tabs → tab → paragraph content
}
