import type { JSONContent } from '@tiptap/react'
import { Lexer, type Token, type Tokens } from 'marked'
import { attachmentTitle, readAttachmentLink } from './attachment-markdown.ts'

function isMedia(type: string | undefined): boolean {
    return type === 'audio' || type === 'video'
}

function isTextBlock(token: Token): token is Tokens.Paragraph | Tokens.Text {
    return token.type === 'paragraph' || token.type === 'text'
}

function containsMedia(tokens: Token[] | undefined): boolean {
    return tokens?.some(token => isMedia(token.type)
        || (token.type === 'link' && !!readAttachmentLink(token))
        || ('tokens' in token && containsMedia(token.tokens))) ?? false
}

function hasMediaOrFence(blocks: Token[]): boolean {
    return blocks.some(block => (isTextBlock(block) && containsMedia(block.tokens))
        || (block.type === 'code' && block.codeBlockStyle !== 'indented'))
}

function orderedItemBody(raw: string): string | null {
    const marker = /^[ \t]*(?:\d+|[a-z]+)[.)](?:[ \t]+|(?=\n|$))/i.exec(raw)?.[0]
    if (!marker) return null

    const indent = Math.max(marker.length, marker.trimEnd().length + 1)
    const [firstLine, ...continuation] = raw.slice(marker.length).split('\n')
    const padding = new RegExp(`^[ \\t]{0,${indent}}`)
    return [firstLine, ...continuation.map(line => line.replace(padding, ''))].join('\n').trimEnd()
}

export class MediaListLexer<ParserOutput = string, RendererOutput = string> extends Lexer<ParserOutput, RendererOutput> {
    override lex(source: string) {
        const tokens = super.lex(source)
        this.normalizeLists(tokens)
        return tokens
    }

    private normalizeLists(tokens: Token[] | undefined) {
        for (const token of tokens ?? []) {
            if (token.type === 'list') {
                const list = token as Tokens.List
                for (const item of list.items) {
                    // Tiptap leaves one space of the list marker's padding in each fenced code line.
                    if (list.ordered && typeof item.text !== 'string'
                        && (/<(?:audio|video)\b|`{3,}|~{3,}/i.test(item.raw) || item.raw.includes(attachmentTitle))) {
                        this.relexOrderedItem(item)
                    }

                    this.normalizeLists(item.tokens)
                }
            } else if ('tokens' in token) {
                this.normalizeLists(token.tokens)
            }
        }
    }

    private relexOrderedItem(item: Tokens.ListItem) {
        const body = orderedItemBody(item.raw)
        if (!body) return

        const top = this.state.top
        try {
            const blocks = this.lexItemBlocks(body)
            if (!hasMediaOrFence(blocks)) return

            // Tiptap collects nested ordered items separately from the item's own source.
            const nested = item.tokens.filter(child => child.type === 'list' && child.ordered)
            item.tokens = [...this.withLeadingParagraph(item, body, blocks), ...nested]
        } finally {
            this.state.top = top
        }
    }

    private lexItemBlocks(source: string): Token[] {
        this.state.top = true
        const blocks = this.blockTokens(source)
        for (const { src, tokens } of this.inlineQueue.splice(0)) this.inlineTokens(src, tokens)
        return blocks
    }

    private withLeadingParagraph(item: Tokens.ListItem, body: string, blocks: Token[]): Token[] {
        const first = blocks.find(block => block.type !== 'space')
        if (first?.type === 'paragraph') return blocks

        // Tiptap reads the opening lines as inline content, including literal heading markers.
        const original = item.tokens[0]
        if (original?.type === 'paragraph' && first?.type !== 'code') {
            const lines = body.split('\n')
            const text = lines.splice(0, original.raw.split('\n').length).join('\n').trim()
            const rest = this.lexItemBlocks(lines.join('\n'))
            const paragraph: Tokens.Paragraph = { type: 'paragraph', raw: text, text, tokens: this.inlineTokens(text) }
            const preserved = [paragraph, ...rest]
            if (hasMediaOrFence(preserved)) return preserved
        }

        // A list item must start with a paragraph, even when the first block is code.
        return [{ type: 'paragraph', raw: '', text: '', tokens: [] }, ...blocks]
    }
}

export function renderListItemMarkdown(node: JSONContent, markdown: string, render: (paragraph: JSONContent) => string): string {
    const first = node.content?.[0]
    // Keep the opening fence on the marker line so the list item isn't parsed as empty.
    if (!first?.content?.length && node.content?.[1]?.type === 'codeBlock') {
        return markdown.replace(/^(-|\d+\.) \n +(?=`{3,}|~{3,})/, '$1 ')
    }
    if (!first?.content?.some(child => isMedia(child.type) || child.type === 'attachment')) return markdown

    const paragraph = render(first)
    if (!paragraph.includes('\n')) return markdown

    const marker = /^[^\S\n]*(?:[-+*]|[a-z\d]+[.)])[\t ]+/i.exec(markdown)?.[0]
    if (!marker || !markdown.startsWith(marker + paragraph)) return markdown

    // The upstream list renderer does not indent line breaks in its opening paragraph.
    return marker + paragraph.replace(/\n(?=[^\n])/g, '\n' + ' '.repeat(marker.length)) + markdown.slice(marker.length + paragraph.length)
}
