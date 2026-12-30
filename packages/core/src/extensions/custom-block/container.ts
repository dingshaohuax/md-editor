import { Node } from '@tiptap/react'
import type { TokenizerExtension } from 'marked'
import { containerLines, containerStart, containerWidth } from '../markdown-container.ts'
import { parseContainerAttributes, serializeContainerAttributes } from './attributes.ts'
import type { CustomBlockRegistry } from './registry.ts'

type Containers = CustomBlockRegistry['containers']

const opening = /^ {0,3}(:{3,})[ \t]*([\w-]+)[ \t]*(?:\{([^\r\n]*)\}[ \t]*)?(?:\n|$)/

export function readContainerOpening(source: string, containers: Containers) {
    const match = opening.exec(source)
    if (!match || !containers.has(match[2])) return
    const attributes = parseContainerAttributes(match[3] ?? '')
    if (!attributes) return
    return { length: match[0].length, width: match[1].length, attrs: { kind: match[2], attributes } }
}

export function containerTokenizer(containers: Containers): TokenizerExtension {
    function read(source: string) {
        const header = readContainerOpening(source, containers)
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
        start: containerStart(opening, source => !!read(source)),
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
                'data-md-editor-container-attrs': serializeContainerAttributes(attributes) || null,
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
            const attributes = serializeContainerAttributes(node.attrs?.attributes ?? {})
            const suffix = attributes ? `{${attributes}}` : ''
            return `${fence}${node.attrs?.kind}${suffix}\n${body}\n${fence}`
        },
    })
}
