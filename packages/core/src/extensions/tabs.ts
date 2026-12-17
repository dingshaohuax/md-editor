import { Node } from '@tiptap/react'

const opening = /^ {0,3}(:{3,})[ \t]*tabs[ \t]*\n/
const start = new RegExp(opening.source, 'm')
type Boundary = { index: number, end: number, indent: string, marker: string, title: string }

function tabTitle(title?: string) {
    return title?.replace(/[\r\n]+/g, ' ').trim() || '选项卡'
}

// The same markers can occur as literal examples inside fenced code.
function* boundaries(source: string): Generator<Boundary> {
    let code: string | undefined
    for (const line of source.matchAll(/^( {0,3})(`{3,}|~{3,}|:{3,}|@tab(?::active)?)([^\n]*)/gm)) {
        const [, indent, marker, rest] = line
        if (code) {
            if (marker[0] === code[0] && marker.length >= code.length && !rest.trim()) code = undefined
        } else if (marker[0] === '`' || marker[0] === '~') {
            if (marker[0] !== '`' || !rest.includes('`')) code = marker
        } else if (marker[0] === ':' ? !rest.trim() : /^[ \t]+\S/.test(rest)) {
            yield { index: line.index, end: line.index + line[0].length, indent, marker, title: rest.trim() }
        }
    }
}

// A literal paragraph starting with "@tab " must not split the panel on reload.
function escapeTabMarkers(body: string) {
    let result = ''
    let offset = 0
    for (const line of boundaries(body)) {
        if (line.indent || !line.title) continue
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
        return body ? `${header}\n\n${escapeTabMarkers(body)}` : header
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
        start: (source) => source.search(start),
        tokenize(source, _tokens, lexer) {
            const container = opening.exec(source)
            if (!container) return

            const body = source.slice(container[0].length)
            const headers: Boundary[] = []
            for (const line of boundaries(body)) {
                if (line.title) {
                    if (!headers.length && body.slice(0, line.index).trim()) return
                    if (headers.length && line.indent !== headers[0].indent) continue
                    // Leave value suffixes for renderers that support synchronized tab groups.
                    if (/[^\\](?:\\\\)*#\S/.test(line.title)) return
                    headers.push(line)
                    continue
                }
                if (line.marker.length < container[1].length) continue
                if (!headers.length) return

                return {
                    type: 'tabs',
                    raw: source.slice(0, container[0].length + line.end),
                    tokens: headers.map(({ end, title, marker, indent }, index) => {
                        // Remove just the separator blanks so extra empty paragraphs survive edits.
                        const raw = body.slice(end + 1, headers[index + 1]?.index ?? line.index)
                            .replace(/^\n/, '').replace(/\n\n$/, '')
                        const content = indent ? raw.replace(new RegExp(`^${indent}`, 'gm'), '') : raw
                        return {
                            type: 'tab',
                            attrs: { title: title.replace(/\\([\\#])/g, '$1'), active: marker === '@tab:active' },
                            tokens: lexer.blockTokens(content),
                        }
                    }),
                }
            }
        },
    },

    parseMarkdown(token, helpers) {
        return helpers.createNode('tabs', undefined, helpers.parseChildren(token.tokens ?? []))
    },

    renderMarkdown(node, helpers, context) {
        const body = helpers.renderChildren(node.content ?? [], '\n\n')
        let width = 3
        for (const line of boundaries(body)) {
            if (!line.title) width = Math.max(width, line.marker.length + 1)
        }
        const fence = ':'.repeat(width)
        const markdown = `${fence} tabs\n\n${body}\n\n${fence}`
        return context.parentType === 'tab' ? markdown.replace(/^(?=.)/gm, '  ') : markdown
    },
})
