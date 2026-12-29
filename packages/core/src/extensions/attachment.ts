import { closeHistory } from '@tiptap/pm/history'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { NodeSelection, type Transaction } from '@tiptap/pm/state'
import { Node } from '@tiptap/react'
import { readAttachmentSize, renderAttachmentLink } from './attachment-markdown.ts'
import { readMediaUrl } from './media-markdown.ts'

// setContent can reuse the card view while recreating an equivalent attachment node.
export function getCurrentAttachment(doc: ProseMirrorNode, position: number, viewNode: ProseMirrorNode) {
    const current = doc.nodeAt(position)
    return current?.eq(viewNode) ? current : null
}

export function applyAttachmentRename(tr: Transaction, position: number | undefined, node: ProseMirrorNode, name: string): boolean {
    if (position === undefined || !getCurrentAttachment(tr.doc, position, node)) return false
    closeHistory(tr).setNodeAttribute(position, 'name', name)
    return true
}

export const Attachment = Node.create({
    name: 'attachment',
    group: 'inline',
    inline: true,
    atom: true,
    draggable: true,

    dispatchTransaction({ transaction, next }) {
        const { selection } = this.editor.state
        if (transaction.docChanged && selection instanceof NodeSelection && selection.node.type === this.type &&
            transaction.mapping.mapResult(selection.from, 1).deleted) {
            // A cut, deletion or replacement of a selected card is a separate undo step.
            closeHistory(transaction)
        }
        next(transaction)
    },

    addAttributes() {
        return {
            url: { default: null, parseHTML: element => readMediaUrl(element.getAttribute('data-url')) },
            name: { default: '', parseHTML: element => element.getAttribute('data-name') },
            size: { default: 0, parseHTML: element => readAttachmentSize(element.getAttribute('data-size')) },
            mimeType: { default: '', parseHTML: element => element.getAttribute('data-mime') ?? '' },
        }
    },

    parseHTML() {
        return [{
            tag: 'span[data-upload-file-card], div[data-upload-file-card]',
            getAttrs: element => readMediaUrl(element.getAttribute('data-url')) && element.getAttribute('data-name') ? {} : false,
        }]
    },

    renderHTML({ node }) {
        const { url, name, mimeType, size } = node.attrs
        const href = readMediaUrl(url)
        if (!href) return ['span', {}, name]
        // Preserve the card on paste and give other editors a usable link.
        return ['span', {
            'data-upload-file-card': 'true',
            'data-url': href,
            'data-name': name,
            'data-mime': mimeType,
            'data-size': String(size ?? 0),
        }, ['a', { href }, name]]
    },

    renderText({ node }) {
        const name = node.attrs.name || '附件'
        const href = readMediaUrl(node.attrs.url)
        return href ? `${name} (${href})` : name
    },

    renderMarkdown: node => renderAttachmentLink(node.attrs ?? {}),
})
