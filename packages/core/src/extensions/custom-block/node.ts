import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import { NodeSelection, Plugin, type Transaction } from '@tiptap/pm/state'
import { Node, type NodeViewRenderer } from '@tiptap/react'
import { validBlockAttributes } from './attributes.ts'
import { customBlockClipboard } from './clipboard.ts'
import { createCustomContainer } from './container.ts'
import type { CustomBlockRegistry } from './registry.ts'

// Validate only the changed range in the final document.
function validChange({ before, doc }: Transaction, registry: CustomBlockRegistry) {
    const from = before.content.findDiffStart(doc.content)
    if (from === null) return true
    // The common prefix and suffix overlap when an identical sibling is added.
    const end = before.content.findDiffEnd(doc.content)!
    const to = end.b + Math.max(0, from - end.a)
    let valid = true
    doc.nodesBetween(from, to, (node, _pos, parent) => {
        if (node.type.name === 'customContainer') {
            const { kind, attributes } = node.attrs
            if (parent !== doc || !registry.containers.has(kind) || !validBlockAttributes(attributes)) valid = false
        } else if (node.type.name === 'customBlock') {
            const { kind, attributes } = node.attrs
            if (parent !== doc || !registry.serialize({ kind, attributes })) valid = false
        }
        return valid && !node.isTextblock
    })
    return valid
}

export function createCustomBlock(registry: CustomBlockRegistry, containerView?: NodeViewRenderer) {
    const marker = (attrs: Record<string, any>) => registry.serialize({ kind: attrs.kind, attributes: attrs.attributes }) ?? ''

    return Node.create({
        name: 'customBlock',
        group: 'block',
        atom: true,
        isolating: true,
        addExtensions() {
            if (!registry.containers.size) return []
            const container = createCustomContainer(registry.containers)
            return [containerView ? container.extend({ addNodeView: () => containerView }) : container]
        },
        addStorage: () => ({ registry }),
        addAttributes: () => ({
            kind: { default: null, rendered: false },
            attributes: { default: Object.freeze({}), rendered: false },
        }),
        renderHTML: ({ node }) => ['div', {
            'data-md-editor-custom-block': node.attrs.kind,
            'data-id': node.attrs.attributes.id,
        }, marker(node.attrs)],
        renderText: ({ node }) => marker(node.attrs),
        parseMarkdown: (token, helpers) => helpers.createNode('customBlock', token.attrs),
        renderMarkdown: node => marker(node.attrs ?? {}),

        addProseMirrorPlugins() {
            return [
                customBlockClipboard(this.editor, registry),
                new Plugin({
                    filterTransaction: tr => !tr.docChanged || validChange(tr, registry),
                }),
            ]
        },
        dispatchTransaction({ transaction, next }) {
            const { selection } = this.editor.state
            if (selection instanceof NodeSelection && selection.node.type === this.type &&
                transaction.docChanged && !isHistoryTransaction(transaction) &&
                transaction.mapping.mapResult(selection.from).deleted) closeHistory(transaction)
            next(transaction)
        },
    })
}
