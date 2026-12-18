import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node } from '@tiptap/pm/model'
import { TextSelection, type Selection, type Transaction } from '@tiptap/pm/state'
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
    const target = doc.resolve(position)
    const { parent } = target
    const { paragraph, [kind]: mediaType } = doc.type.schema.nodes
    const media = mediaType.create(kind === 'attachment' && src ? { url: src, name: attachmentName(src) } : { src })
    if (parent.inlineContent) {
        const before = parent.content.cut(0, target.parentOffset)
        const after = parent.content.cut(target.parentOffset)
        const content = Fragment.from(media)
        return parent.type.validContent(before.append(content).append(after)) ? { content, caret: position + media.nodeSize } : null
    }

    // Markdown table cells must keep their content in a single paragraph.
    const role = parent.type.spec.tableRole
    if (role === 'cell' || role === 'header_cell') return null
    const index = target.index()
    // Inline media at a block boundary needs a paragraph, and sometimes a list item.
    const wrapping = parent.contentMatchAt(index).findWrapping(paragraph)
    if (!wrapping) return null
    const wrapped = wrapping.reduceRight((child, type) => type.create(null, child), paragraph.create(null, media))
    const content = Fragment.from(wrapped)
    return parent.canReplace(index, index, content) ? { content, caret: position + wrapping.length + 1 + media.nodeSize } : null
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

export function applyMediaInsertion(transaction: Transaction, position: number, kind: MediaInsertionKind, src: string, moveSelection = true): boolean {
    const replacement = mediaInsertionContent(transaction.doc, position, kind, src)
    if (!replacement) return false

    closeHistory(transaction).insert(position, replacement.content)
    if (moveSelection) transaction.setSelection(TextSelection.create(transaction.doc, replacement.caret))
    return true
}
