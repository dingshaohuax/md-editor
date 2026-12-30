import { Node } from '@tiptap/react'
import { serializeBlockAttributes } from './attributes.ts'
import { serializeContainer } from './markdown.ts'
import type { CustomBlockRegistry } from './registry.ts'

type Containers = CustomBlockRegistry['containers']

export function createCustomContainer(containers: Containers) {
    return Node.create({
        name: 'customContainer',
        group: 'block',
        content: 'block+',
        defining: true,
        isolating: true,
        addAttributes: () => ({
            kind: { default: null, rendered: false },
            attributes: { default: Object.freeze({}), rendered: false },
        }),
        renderHTML({ node }) {
            const { kind, attributes } = node.attrs
            const definition = containers.get(kind)
            const title = definition?.getTitle?.({ name: kind, attrs: attributes }) ?? definition?.label ?? kind
            // Keep business attributes in one inert field, never as arbitrary HTML attributes.
            return ['div', {
                class: 'md-editor-custom-container',
                'data-md-editor-container': kind,
                'data-md-editor-container-attrs': serializeBlockAttributes(attributes) || null,
            },
                ['div', { class: 'md-editor-custom-container-header', contenteditable: 'false' }, title],
                ['div', { class: 'md-editor-custom-container-body' }, 0]]
        },
        parseMarkdown(token, helpers) {
            const body = (helpers.parseBlockChildren ?? helpers.parseChildren)(token.tokens ?? [])
            return helpers.createNode('customContainer', token.attrs, body.length ? body : [helpers.createNode('paragraph')])
        },
        renderMarkdown(node, helpers) {
            const body = helpers.renderChildren(node.content ?? [], '\n\n')
            return serializeContainer(node.attrs?.kind, node.attrs?.attributes ?? {}, body)
        },
    })
}
