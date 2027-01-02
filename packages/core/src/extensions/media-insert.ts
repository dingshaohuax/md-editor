import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node } from '@tiptap/pm/model'
import { TextSelection, type Selection, type Transaction } from '@tiptap/pm/state'
import { fileInsertionContent } from './file-insert.ts'
import type { MediaKind } from './media.ts'

export type MediaInsertionKind = MediaKind | 'attachment'

function attachmentName(src: string): string {
    let filename = '附件'
    try {
        filename = new URL(src, 'https://example.invalid/').pathname.split('/').pop() || '附件'
        return decodeURIComponent(filename).trim() || '附件'
    } catch {
        return filename
    }
}

function mediaInsertionContent(doc: Node, position: number, kind: MediaInsertionKind, src?: string) {
    if (position < 0 || position > doc.content.size) return null
    const mediaType = doc.type.schema.nodes[kind]
    const media = mediaType.create(kind === 'attachment' && src ? { url: src, name: attachmentName(src) } : { src })
    return fileInsertionContent(doc.resolve(position), Fragment.from(media))
}

export function findMediaInsertionPosition(doc: Node, node: Node, position: number, kind: MediaInsertionKind, selection: Selection | null): number | null {
    if (position < 0 || position >= doc.content.size || doc.nodeAt(position) !== node) return null

    const end = position + node.nodeSize
    if (selection instanceof TextSelection && selection.$from.doc === doc && selection.$from.sameParent(selection.$to)
        && selection.from > position && selection.to < end && mediaInsertionContent(doc, selection.to, kind)) {
        return selection.to
    }

    // Follow list handles to their first paragraph, but the first tab may be hidden.
    let block = node
    let start = position
    while (!block.isTextblock && block.type.name !== 'tabs' && block.firstChild) {
        block = block.firstChild
        start += 1
    }

    const blockEnd = start + block.nodeSize
    if (block.isTextblock && mediaInsertionContent(doc, blockEnd - 1, kind)) return blockEnd - 1
    // Code blocks and leaf blocks need a separate paragraph.
    if (mediaInsertionContent(doc, blockEnd, kind)) return blockEnd
    return blockEnd !== end && mediaInsertionContent(doc, end, kind) ? end : null
}

export function applyMediaInsertion(transaction: Transaction, position: number, kind: MediaInsertionKind, src: string): boolean {
    const replacement = mediaInsertionContent(transaction.doc, position, kind, src)
    if (!replacement) return false

    closeHistory(transaction).insert(position, replacement.content)
    transaction.setSelection(TextSelection.create(transaction.doc, replacement.caret))
    return true
}
