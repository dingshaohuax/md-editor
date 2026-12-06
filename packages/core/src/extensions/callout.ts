import { Node } from '@tiptap/react'
import { closeHistory } from '@tiptap/pm/history'
import type { Attrs, DOMOutputSpec } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { Lexer, Tokenizer, getDefaults } from 'marked'

const labels = {
    note: 'Note',
    tip: 'Tip',
    important: 'Important',
    warning: 'Warning',
    caution: 'Caution',
    info: 'Info',
    danger: 'Danger',
}

export type CalloutKind = keyof typeof labels

const githubKinds: CalloutKind[] = ['note', 'tip', 'important', 'warning', 'caution']
const commonContainerKinds: CalloutKind[] = ['tip', 'info', 'warning', 'danger']
const githubKindAliases: Partial<Record<CalloutKind, CalloutKind>> = { info: 'note', danger: 'caution' }

const githubOpening = /^ {0,3}> ?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/
const containerOpening = /^ {0,3}(:{3,})[ \t]*(note|tip|important|warning|caution|info|danger)(?=[ \t\[{\\\n])([^\n]*)\n/
const containerStart = new RegExp(containerOpening.source, 'm')

export function getKindOptions({ kind, syntax, opening }: Attrs): CalloutKind[] {
    if (syntax === 'github') return githubKinds

    const suffix = containerOpening.exec(`${opening ?? ''}\n`)?.[3] ?? ''
    let options = commonContainerKinds
    if (suffix.startsWith('[')) options = ['note', ...commonContainerKinds]
    if (/^\\?\{\s*title\s*=/.test(suffix)) options = [...githubKinds, 'info', 'danger']

    return options.includes(kind) || !Object.hasOwn(labels, kind) ? options : [...options, kind]
}

export function convertCalloutToGithub(transaction: Transaction, pos: number): boolean {
    const node = transaction.doc.nodeAt(pos)
    if (node?.type.name !== 'callout' || node.attrs.syntax !== 'container' || transaction.doc.resolve(pos).depth !== 0) {
        return false
    }

    const kind = node.attrs.kind as CalloutKind
    const githubKind = githubKindAliases[kind] ?? kind
    if (!githubKinds.includes(githubKind)) return false

    closeHistory(transaction).setNodeMarkup(pos, undefined, {
        ...node.attrs,
        kind: githubKind,
        syntax: 'github',
        title: null,
        opening: null,
        closing: null,
    })

    if (node.attrs.title) {
        const { schema } = node.type
        const bold = schema.marks.bold
        const title = schema.text(node.attrs.title, bold ? [bold.create()] : undefined)
        transaction.insert(pos + 1, schema.nodes.paragraph.create(null, title))
    }

    return true
}

function getOpening({ kind = 'tip', syntax, opening }: Attrs): string | null {
    if (!opening) return null
    if (syntax === 'github') return opening.replace(/^( {0,3}> ?\[!)[A-Z]+/, `$1${kind.toUpperCase()}`)

    return opening.replace(/^( {0,3}:{3,}[ \t]*)[a-z]+/, `$1${kind}`)
}

export function calloutDOMAttributes(attrs: Attrs) {
    return {
        class: 'md-editor-callout',
        'data-md-editor-callout': attrs.kind,
        'data-syntax': attrs.syntax,
        'data-opening': getOpening(attrs),
        'data-closing': attrs.closing,
    }
}

export function getTitle(attrs: Attrs): string {
    return attrs.title || labels[attrs.kind as CalloutKind] || labels.tip
}

export function renderCallout(attrs: Attrs): DOMOutputSpec {
    return ['div', calloutDOMAttributes(attrs),
        ['div', { class: 'md-editor-callout-header', contenteditable: 'false' },
            ['div', { class: 'md-editor-callout-title' }, getTitle(attrs)]],
        ['div', { class: 'md-editor-callout-body' }, 0]]
}

function* containerClosingLines(source: string) {
    let codeFence: string | undefined

    for (const line of source.matchAll(/^ {0,3}(`{3,}|~{3,}|:{3,})([^\n]*)/gm)) {
        const [, fence, rest] = line

        if (codeFence) {
            if (fence[0] === codeFence[0] && fence.length >= codeFence.length && !rest.trim()) {
                codeFence = undefined
            }
        } else if (fence[0] !== ':') {
            if (fence[0] !== '`' || !rest.includes('`')) codeFence = fence
        } else if (!rest.trim()) {
            yield line
        }
    }
}

function getContainerTitle(suffix: string): string | null {
    const value = suffix.trim()
    const bracketTitle = value.match(/^\[(.*)\](?:[ \t]*\{.*\})?$/)?.[1]
    if (bracketTitle !== undefined) return bracketTitle || null

    if (/^\\?\{/.test(value)) {
        return value.match(/\btitle\s*=\s*"([^"]*)"/)?.[1] || null
    }

    return value || null
}

const Callout = Node.create({
    name: 'callout',
    group: 'block',
    content: 'block+',
    defining: true,

    addAttributes() {
        return {
            kind: { default: 'tip', rendered: false },
            syntax: { default: 'github', rendered: false },
            title: { default: null, rendered: false },
            opening: { default: null, rendered: false },
            closing: { default: null, rendered: false },
        }
    },

    parseHTML() {
        return [{
            tag: 'div[data-md-editor-callout][data-syntax]',
            contentElement: '.md-editor-callout-body',
            getAttrs: ({ dataset }) => {
                const { mdEditorCallout: kind, syntax, opening, closing } = dataset
                if (!kind || !Object.hasOwn(labels, kind)) return false
                if (syntax === 'github') {
                    const marker = githubOpening.exec(opening ?? '')
                    if (marker && marker[0] === opening && marker[1].toLowerCase() === kind) {
                        return { kind, syntax, opening }
                    }
                    return { kind, syntax }
                }
                if (syntax !== 'container') return false

                const header = `${opening ?? ''}\n`
                const container = containerOpening.exec(header)
                if (!container || container[0] !== header || container[2] !== kind) return { kind, syntax }
                const footer = closing?.match(/^ {0,3}(:{3,})[ \t]*$/)
                return {
                    kind, syntax, opening,
                    title: getContainerTitle(container[3]),
                    closing: footer && footer[1].length >= container[1].length ? closing : container[1],
                }
            },
        }]
    },

    renderHTML({ node }) {
        return renderCallout(node.attrs)
    },

    markdownTokenizer: {
        name: 'callout',
        level: 'block',
        start: (source) => source.search(containerStart),
        tokenize(source, _tokens, lexer) {
            const alert = source.match(githubOpening)
            if (alert) {
                // Reuse Markdown's blockquote boundaries, including paragraph continuation lines.
                const tokenizer = new Tokenizer()
                new Lexer({ ...getDefaults(), tokenizer })
                const quote = tokenizer.blockquote(source)
                if (!quote) return

                const bodyStart = quote.text.indexOf('\n')
                return {
                    type: 'callout',
                    raw: quote.raw,
                    attrs: { kind: alert[1].toLowerCase(), syntax: 'github', opening: alert[0].trimEnd() },
                    tokens: bodyStart === -1 ? [] : lexer.blockTokens(quote.text.slice(bodyStart + 1)),
                }
            }

            const container = source.match(containerOpening)
            if (!container) return

            const [openingLine, fence, kind, suffix] = container
            const remainder = source.slice(openingLine.length)
            for (const end of containerClosingLines(remainder)) {
                if (end[1].length < fence.length) continue

                return {
                    type: 'callout',
                    raw: source.slice(0, openingLine.length + end.index + end[0].length),
                    attrs: {
                        kind,
                        syntax: 'container',
                        title: getContainerTitle(suffix),
                        opening: openingLine.trimEnd(),
                        closing: end[0].trimEnd(),
                    },
                    tokens: lexer.blockTokens(remainder.slice(0, end.index)),
                }
            }
        },
    },

    parseMarkdown(token, helpers) {
        const body = helpers.parseChildren(token.tokens ?? [])
        return helpers.createNode('callout', token.attrs, body.length ? body : [helpers.createNode('paragraph')])
    },

    renderMarkdown(node, helpers) {
        const attrs = node.attrs ?? {}
        const { kind, syntax, closing } = attrs
        const opening = getOpening(attrs)
        const body = helpers.renderChildren(node.content ?? [], '\n\n').replace(/\n+$/, '')

        if (syntax === 'container') {
            let header = opening ?? `:::${kind ?? 'tip'}`
            const width = header.match(/:{3,}/)?.[0].length ?? 3
            let minimumWidth = width
            for (const line of containerClosingLines(body)) {
                minimumWidth = Math.max(minimumWidth, line[1].length + 1)
            }

            let footer = closing ?? ':'.repeat(width)
            if (minimumWidth > width) {
                const fence = ':'.repeat(minimumWidth)
                header = header.replace(/:{3,}/, fence)
                if ((footer.match(/:{3,}/)?.[0].length ?? 0) < minimumWidth) footer = footer.replace(/:{3,}/, fence)
            }

            return `${header}\n\n${body ? `${body}\n\n` : ''}${footer}`
        }

        const quoted = body.split('\n').map((line) => line ? `> ${line}` : '>').join('\n')
        return `${opening ?? `> [!${String(kind ?? 'tip').toUpperCase()}]`}\n${quoted}`
    },
})

export default Callout
