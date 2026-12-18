import { Node } from '@tiptap/react'
import { containerLines, containerStart, containerWidth, type ContainerLine } from './markdown-container.ts'

const opening = /^ {0,3}(:{3,})[ \t]*tabs[ \t]*\n/

function tabTitle(title?: string) {
    return title?.replace(/[\r\n]+/g, ' ').trim() || '选项卡'
}

function readTabs(source: string) {
    const container = opening.exec(source)
    if (!container) return

    const body = source.slice(container[0].length)
    const headers: ContainerLine[] = []
    for (const line of containerLines(body)) {
        if (line.marker[0] === '@') {
            if (!headers.length && body.slice(0, line.index).trim()) return
            if (headers.length && line.indent !== headers[0].indent) continue
            // Leave value suffixes for renderers that support synchronized tab groups.
            if (/[^\\](?:\\\\)*#\S/.test(line.title)) return
            headers.push(line)
            continue
        }
        if (line.marker.length < container[1].length) continue
        if (line.title || !headers.length) return
        return { body: body.slice(0, line.index), headers, length: container[0].length + line.end }
    }
}

// A later block can supply the closing fence of an escaped example.
export function escapeLiteralTabs(markdown: string, hasNext: boolean) {
    return markdown.replace(/^( {0,3})(:{3,}[ \t]*tabs[ \t]*)$/gm, (line, indent, marker, index) =>
        hasNext || readTabs(markdown.slice(index)) ? indent + '\\' + marker : line)
}

// A literal paragraph starting with "@tab " must not split the panel on reload.
function escapeTabMarkers(body: string) {
    let result = ''
    let offset = 0
    for (const line of containerLines(body)) {
        if (line.indent || line.marker[0] !== '@') continue
        result += body.slice(offset, line.index) + '\\'
        offset = line.index
    }
    return result + body.slice(offset)
}

export const Tab = Node.create({
    name: 'tab',
    content: 'block+',
    isolating: true,
    defining: true,

    addAttributes() {
        return {
            title: { default: '选项卡', rendered: false, parseHTML: element => tabTitle(element.dataset.title) },
            active: { default: false, rendered: false, parseHTML: element => element.hasAttribute('data-active') },
        }
    },

    parseHTML() {
        return [{ tag: 'div[data-md-editor-tab]' }]
    },

    renderHTML({ node }) {
        return ['div', {
            class: 'md-editor-tab',
            'data-md-editor-tab': '',
            'data-title': node.attrs.title,
            'data-active': node.attrs.active ? '' : null,
        }, 0]
    },

    parseMarkdown(token, helpers) {
        // Marked returns block-level text instead of paragraphs while inside a list.
        const tokens = (token.tokens ?? []).map(child => child.type === 'text' ? { ...child, type: 'paragraph' } : child)
        const body = (helpers.parseBlockChildren ?? helpers.parseChildren)(tokens)
        return helpers.createNode('tab', token.attrs, body.length ? body : [helpers.createNode('paragraph')])
    },

    renderMarkdown(node, helpers) {
        const title = tabTitle(node.attrs?.title)
        const header = `@tab${node.attrs?.active ? ':active' : ''} ${title.replace(/([\\#])/g, '\\$1')}`
        const body = helpers.renderChildren(node.content ?? [], '\n\n')
        return body ? `${header}\n${escapeTabMarkers(body)}` : header
    },
})

export const Tabs = Node.create({
    name: 'tabs',
    group: 'block',
    content: 'tab+',
    defining: true,
    isolating: true,

    parseHTML() {
        return [{ tag: 'div[data-md-editor-tabs]', contentElement: '.md-editor-tabs-body' }]
    },

    renderHTML() {
        return ['div', { class: 'md-editor-tabs', 'data-md-editor-tabs': '' },
            ['div', { class: 'md-editor-tabs-body' }, 0]]
    },

    markdownTokenizer: {
        name: 'tabs',
        level: 'block',
        start: containerStart(opening, source => !!readTabs(source)),
        tokenize(source, _tokens, lexer) {
            const match = readTabs(source)
            if (!match) return
            const { body, headers, length } = match
            return {
                type: 'tabs',
                raw: source.slice(0, length),
                tokens: headers.map(({ end, title, marker, indent }, index) => {
                    // Only the newline before the next marker belongs to the container.
                    const raw = body.slice(end + 1, headers[index + 1]?.index).replace(/\n$/, '')
                    const content = indent ? raw.replace(new RegExp(`^${indent}`, 'gm'), '') : raw
                    return {
                        type: 'tab',
                        attrs: { title: title.replace(/\\([\\#])/g, '$1'), active: marker === '@tab:active' },
                        tokens: lexer.blockTokens(content),
                    }
                }),
            }
        },
    },

    parseMarkdown(token, helpers) {
        return helpers.createNode('tabs', undefined, helpers.parseChildren(token.tokens ?? []))
    },

    renderMarkdown(node, helpers, context) {
        const body = helpers.renderChildren(node.content ?? [], '\n')
        const fence = ':'.repeat(containerWidth(body))
        const markdown = `${fence} tabs\n${body}\n${fence}`
        // Without a blank line Tiptap treats an ordered item's first block as continued text.
        if (context.parentType === 'listItem') return '\n' + markdown
        return context.parentType === 'tab' ? markdown.replace(/^(?=.)/gm, '  ') : markdown
    },
})
