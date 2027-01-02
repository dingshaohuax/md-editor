import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type ResolvedPos } from '@tiptap/pm/model'
import { Selection, type Transaction } from '@tiptap/pm/state'
import type { UploadKind } from './upload-placeholder.ts'

export type UploadedFileInfo = Pick<File, 'name' | 'size' | 'type'>
export type UploadedFile = { kind: UploadKind; file: UploadedFileInfo; src: string }
export type FileInsertionOptions = { fromBlockMenu?: boolean; originalRemoved?: boolean }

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

export function fileInsertionRange(
    position: ResolvedPos,
    { fromBlockMenu, originalRemoved }: FileInsertionOptions = {},
): { from: number; to: number } {
    // A menu action targets the chosen block, even when the next paragraph could accept a drop.
    if (fromBlockMenu && position.parent.type.spec.code) {
        const after = position.after()
        const replaceBlock = !originalRemoved && position.parent.childCount === 0
        return { from: replaceBlock ? position.before() : after, to: after }
    }
    const anchor = fromBlockMenu ? position.pos : fileInsertionPosition(position)
    return { from: anchor, to: anchor }
}

export function insertUploadedBatch(
    transaction: Transaction,
    position: number,
    uploads: UploadedFile[],
    options?: FileInsertionOptions,
): boolean {
    if (!uploads.length) return false
    const { nodes } = transaction.doc.type.schema
    const inline = Fragment.fromArray(uploads.map(({ kind, file, src }) => {
        if (kind === 'attachment') {
            return nodes.attachment.create({ url: src, name: file.name, size: file.size, mimeType: file.type })
        }
        return nodes[kind].create(kind === 'image' ? { src, alt: file.name } : { src })
    }))

    return insertInlineFiles(transaction, position, inline, options)
}

export function fileInsertionContent(
    target: ResolvedPos, inline: Fragment, to: number = target.pos,
): { content: Fragment; caret: number } | null {
    const { parent, pos } = target
    if (parent.inlineContent) {
        const before = parent.content.cut(0, target.parentOffset)
        const after = parent.content.cut(target.parentOffset)
        return parent.type.validContent(before.append(inline).append(after)) ? { content: inline, caret: pos + inline.size } : null
    }

    // Markdown table cells must keep their content in a single paragraph.
    const role = parent.type.spec.tableRole
    if (pos === to && (role === 'cell' || role === 'header_cell')) return null

    // At a block boundary the files need a paragraph, sometimes inside a sibling list item.
    const { paragraph } = parent.type.schema.nodes
    const index = target.index()
    const wrapping = parent.contentMatchAt(index).findWrapping(paragraph)
    if (!wrapping) return null
    const wrapped = wrapping.reduceRight((child, type) => type.create(null, child), paragraph.create(null, inline))
    const content = Fragment.from(wrapped)
    if (!parent.canReplace(index, target.doc.resolve(to).index(), content)) return null
    return { content, caret: pos + wrapping.length + 1 + inline.size }
}

export function insertInlineFiles(
    transaction: Transaction,
    position: number,
    inline: Fragment,
    options?: FileInsertionOptions,
): boolean {
    const { from, to } = fileInsertionRange(transaction.doc.resolve(position), options)
    const replacement = fileInsertionContent(transaction.doc.resolve(from), inline, to)
    if (!replacement) return false
    // ProseMirror maps a caret at this insertion past the files and keeps other selections in place.
    closeHistory(transaction).replaceWith(from, to, replacement.content)
    return transaction.docChanged
}
