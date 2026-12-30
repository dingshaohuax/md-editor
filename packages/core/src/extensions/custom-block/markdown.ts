import type { Editor } from '@tiptap/react'
import type { Lexer, Token, TokenizerExtension, Tokens } from 'marked'
import { containerLines, containerStart, containerWidth } from '../markdown-container.ts'
import { blockOpening, readBlockOpening, serializeBlockOpening, type CustomBlockAttributes, type CustomBlockRef } from './attributes.ts'
import { getCustomBlockRegistry } from './registry.ts'
import type { BlockSyntax } from './syntax.ts'

export function containerTokenizer(containers: BlockSyntax['containers']): TokenizerExtension {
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

export function serializeContainer(name: string, attrs: CustomBlockAttributes, body: string) {
    const fence = ':'.repeat(containerWidth(body))
    return serializeBlockOpening(name, attrs, fence) + '\n' + body + '\n' + fence
}

// Look only at root paragraphs after Marked has resolved lists, quotes, code and
// other containers. A block tokenizer would run again inside every container.
function* singleLineBlocks(paragraph: Tokens.Paragraph, registry: BlockSyntax) {
    const lines = paragraph.text.split('\n')
    const source = paragraph.raw.startsWith(paragraph.text) ? lines : paragraph.raw.split('\n')
    const inline = paragraph.tokens
    let index = 0
    let start = 0
    let offset = 0
    let line = 0
    for (const text of lines) {
        // Marked can add a blank line after a link definition when merging
        // paragraphs, or remove the indentation from a line of literal code.
        if (!text && source[line] !== '') {
            offset++
            continue
        }
        // Leave multiline code spans (and other spanning inline syntax) intact.
        while (index < inline.length && start + inline[index].raw.length <= offset) {
            start += inline[index++].raw.length
        }
        const type = inline[index]?.type
        const literal = type === 'codespan' || (start < offset && type !== 'text')
        if (!literal && text === source[line]) {
            const ref = registry.parse(text)
            if (ref) yield { line, text, offset, ref }
        }
        line++
        offset += text.length + 1
    }
}

export function customBlockLexer(Base: typeof Lexer, registry: BlockSyntax): typeof Lexer {
    return class<ParserOutput = string, RendererOutput = string> extends Base<ParserOutput, RendererOutput> {
        override lex(source: string) {
            const tokens = super.lex(source)
            const result: Token[] = []
            const appendParagraph = (text: string) => {
                if (text) result.push({ type: 'paragraph', raw: text, text, tokens: this.inlineTokens(text) })
            }
            for (const token of tokens) {
                if (token.type !== 'paragraph') {
                    result.push(token)
                    continue
                }
                let from = 0
                for (const { text, offset, ref } of singleLineBlocks(token as Tokens.Paragraph, registry)) {
                    if (from < offset) appendParagraph(token.text.slice(from, offset - 1))
                    result.push({ type: 'customBlock', raw: text, attrs: ref })
                    from = offset + text.length + 1
                }
                if (from) appendParagraph(token.text.slice(from))
                else result.push(token)
            }
            return Object.assign(result, { links: tokens.links })
        }
    }
}

// Marked normalizes newlines and can discard repeated link definitions. Match
// tokens in order, then use original line boundaries for lossless source ranges.
export function scanBlockSources(text: string, registry: BlockSyntax, lex: (source: string) => Token[]) {
    const starts = [0]
    const source = text.replace(/\r\n?|\n/g, (ending, offset) => {
        starts.push(offset + ending.length)
        return '\n'
    })
    const lines = source.split('\n')
    const end = (line: number) => starts[line] + lines[line].length
    const matches: { line: number; ref: CustomBlockRef; from: number; to: number; content?: string }[] = []
    let cursor = 0
    let start = 0
    for (const token of lex(source)) {
        let at = source.indexOf(token.raw, cursor)
        // A dropped link definition may itself contain the next block's text.
        while (at > cursor && source[at - 1] !== '\n') at = source.indexOf(token.raw, at + 1)
        // Marked can reconstruct a blockquote containing a list with different
        // characters. It still consumes raw.length characters from the source.
        if (at < 0 && token.type === 'blockquote') at = cursor
        if (at < 0) break
        if (at > cursor) start += source.slice(cursor, at).split('\n').length - 1
        cursor = at + token.raw.length
        const next = start + source.slice(at, cursor).split('\n').length - 1
        if (token.type === 'customContainer') {
            const last = token.raw.endsWith('\n') ? next - 1 : next
            matches.push({
                line: start, ref: token.attrs, from: starts[start], to: end(last),
                content: text.slice(starts[start + 1], end(last - 1)),
            })
        } else if (token.type === 'paragraph') {
            for (const { line, text, ref } of singleLineBlocks(token as Tokens.Paragraph, registry)) {
                const index = start + line
                if (lines[index] === text) matches.push({ line: index, ref, from: starts[index], to: end(index) })
            }
        }
        start = next
    }
    return matches
}

// Scan the original tokens so plain-text paste can keep non-block lines literal.
export function scanCustomBlockLines(
    editor: Editor, text: string, registry = getCustomBlockRegistry(editor),
): ({ line: number; ref: CustomBlockRef } | { line: number; container: string })[] {
    const markdown = editor.markdown
    if (!registry || !markdown) return []
    const matches = scanBlockSources(text, registry, source => markdown.instance.lexer(source))
    return matches.map(({ line, ref, from, to, content }) => content === undefined
        ? { line, ref }
        : { line, container: text.slice(from, to).replace(/\r\n?/g, '\n') })
}

export function escapeCustomBlockLiterals(markdown: string, registry: BlockSyntax) {
    return markdown.replace(/^( {0,3})(\S).*$/gmu, (line, indent, first) => {
        if (!readBlockOpening(line, registry.containers) && !registry.parse(line)) return line
        // Markdown only unescapes ASCII punctuation after a backslash.
        const escaped = /[!-/:-@[-`{-~]/.test(first) ? '\\' + first : `&#${first.codePointAt(0)};`
        return indent + escaped + line.slice(indent.length + first.length)
    })
}
