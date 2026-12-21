import { closeHistory } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import type { Editor } from '@tiptap/react'
import { readImageUrl } from './image.ts'
import { readMediaUrl } from './media-markdown.ts'
import type { UploadKind } from './upload-placeholder.ts'

export type EditorAsset = {
    kind: UploadKind
    node: Node
    url: string
    /** Update only this occurrence. Returns false if the target or URL is no longer valid. */
    replace: (url: string) => boolean
}

export function createEditorAsset(editor: Editor, kind: UploadKind, node: Node, getPos: () => number | undefined): EditorAsset {
    const attr = kind === 'attachment' ? 'url' : 'src'
    const url = node.attrs[attr]
    return {
        kind,
        node,
        url,
        replace(value) {
            if (editor.isDestroyed || !editor.isEditable || editor.view.composing) return false
            // An asynchronous action can outlive the menu or move with edits before the node.
            const position = getPos()
            if (position === undefined || editor.state.doc.nodeAt(position) !== node) return false

            const readUrl = kind === 'image' ? readImageUrl : readMediaUrl
            const next = readUrl(value, editor.view.dom.ownerDocument.baseURI)
            if (!next) return false
            if (next !== url) editor.view.dispatch(closeHistory(editor.state.tr).setNodeAttribute(position, attr, next))
            return true
        },
    }
}
