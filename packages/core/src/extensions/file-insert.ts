import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type ResolvedPos } from '@tiptap/pm/model'
import { Selection, type Transaction } from '@tiptap/pm/state'
import type { UploadKind } from './upload-placeholder.ts'

export type UploadedFile = { kind: UploadKind | 'attachment'; file: File; src: string }

export function fileInsertionPosition(position: ResolvedPos): number {
    // Code blocks only accept text; a drop there belongs immediately after the code.
    const target = position.parent.type.spec.code ? position.doc.resolve(position.after()) : position
    if (target.parent.inlineContent) return target.pos

    // A drop on a paragraph edge or cell padding can resolve outside its text.
    if (target.nodeBefore?.type.name === 'paragraph') return target.pos - 1
    if (target.nodeAfter?.type.name === 'paragraph') return target.pos + 1
    const role = target.parent.type.spec.tableRole
    if (role === 'row' || role === 'table' || target.parent.type.isInGroup('list')) {
        const caret = Selection.findFrom(target, target.nodeAfter ? 1 : -1, true)
        if (caret) return caret.from
    }
    return target.pos
}

export function insertUploadedBatch(transaction: Transaction, position: number, uploads: UploadedFile[]): boolean {
    if (!uploads.length) return false
    const { nodes } = transaction.doc.type.schema
    const inline = Fragment.fromArray(uploads.map(({ kind, file, src }) => {
        if (kind === 'attachment') {
            return nodes.attachment.create({ url: src, name: file.name, size: file.size, mimeType: file.type })
        }
        return nodes[kind].create(kind === 'image' ? { src, alt: file.name } : { src })
    }))

    const anchor = fileInsertionPosition(transaction.doc.resolve(position))
    const target = transaction.doc.resolve(anchor)
    let content = inline
    if (!target.parent.inlineContent) {
        // Between leaf blocks the inline files need a paragraph of their own.
        const index = target.index()
        const wrapping = target.parent.contentMatchAt(index).findWrapping(nodes.paragraph)
        if (!wrapping) return false
        const paragraph = nodes.paragraph.create(null, inline)
        content = Fragment.from(wrapping.reduceRight((child, type) => type.create(null, child), paragraph))
        if (!target.parent.canReplace(index, index, content)) return false
    }
    // ProseMirror maps a caret at this insertion past the files and keeps other selections in place.
    closeHistory(transaction).insert(anchor, content)
    return transaction.docChanged
}
