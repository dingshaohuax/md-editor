import type { Node } from '@tiptap/pm/model'
import type { Editor } from '@tiptap/react'
import type { VizelBlockMenuOpenDetail, VizelNodeTypeOption } from '@vizel/core'

// A pending upload or another edit can move the block or put a different one at its position.
export function getBlockMenuNode(editor: Editor, pos: number): Node | null {
    if (editor.isDestroyed || !editor.isEditable) return null
    const { doc } = editor.state
    return pos >= 0 && pos < doc.content.size ? doc.nodeAt(pos) : null
}

export function turnIntoBlock({ editor, pos, node }: VizelBlockMenuOpenDetail, nodeType: VizelNodeTypeOption) {
    if (getBlockMenuNode(editor, pos) !== node) return
    editor.chain().focus().setNodeSelection(pos).run()
    nodeType.command(editor)
}
