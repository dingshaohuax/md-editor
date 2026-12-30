import { Node } from '@tiptap/react'
import type { TokenizerExtension } from 'marked'
import { containerLines, containerStart, containerWidth } from '../markdown-container.ts'
import { blockOpening, readBlockOpening, serializeBlockOpening, serializeBlockAttributes } from './attributes.ts'
import type { CustomBlockRegistry } from './registry.ts'

type Containers = CustomBlockRegistry['containers']

export function containerTokenizer(containers: Containers): TokenizerExtension {
    function read(source: string) {
        const header = readBlockOpening(source, containers)
        if (!header) return
        const rest = source.slice(header.length)
        for (const line of containerLines(rest)) {
            if (line.marker[0] !== ':' || line.title || line.marker.length < header.width) continue
            // The last newline belongs to the fence, not an empty paragraph.
            return { attrs: header.attrs, body: rest.slice(0, line.index).replace(/\n$/, ''), length: header.length + line.end }
        }
    }

    return {
        name: 'customContainer',
        level: 'block',
        start: containerStart(blockOpening, source => !!read(source)),
        tokenizer(source, tokens) {
            // Nested blockTokens calls (e.g. quotes, tabs, lists) have their own token array.
            if (tokens !== this.lexer.tokens) return
            const container = read(source)
            if (!container) return
            // Marked clips the previous paragraph before parsing inline code.
            // Don't interrupt a code span that extends across the opening line.
            const previous = tokens.at(-1)
            if (previous?.type === 'paragraph' && previous.raw.includes('`')) {
                const end = source.search(/\n[ \t]*\n/)
                const paragraph = previous.raw + (end < 0 ? source : source.slice(0, end))
                let offset = 0
                for (const token of this.lexer.inlineTokens(paragraph)) {
                    offset += token.raw.length
                    if (offset > previous.raw.length && token.type === 'codespan') return
                    if (offset >= previous.raw.length) break
                }
            }
            return {
                type: 'customContainer',
                raw: source.slice(0, container.length),
                attrs: container.attrs,
                tokens: this.lexer.blockTokens(container.body),
            }
        },
    }
}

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
            const fence = ':'.repeat(containerWidth(body))
            const opening = serializeBlockOpening(node.attrs?.kind, node.attrs?.attributes ?? {}, fence)
            return `${opening}\n${body}\n${fence}`
        },
    })
}
