import type { Editor } from '@tiptap/react'
import type { Lexer, Token, Tokens } from 'marked'
import { readBlockOpening, type CustomBlockRef } from './attributes.ts'
import { getCustomBlockRegistry, type CustomBlockRegistry } from './registry.ts'

// Look only at root paragraphs after Marked has resolved lists, quotes, code and
// other containers. A block tokenizer would run again inside every container.
function* singleLineBlocks(paragraph: Tokens.Paragraph, registry: CustomBlockRegistry) {
    const lines = paragraph.text.split('\n')
    const inline = paragraph.tokens
    let index = 0
    let start = 0
    let offset = 0
    for (const [line, text] of lines.entries()) {
        // Leave multiline code spans (and other spanning inline syntax) intact.
        while (index < inline.length && start + inline[index].raw.length <= offset) {
            start += inline[index++].raw.length
        }
        const type = inline[index]?.type
        const literal = type === 'codespan' || (start < offset && type !== 'text')
        if (!literal) {
            const ref = registry.parse(text)
            if (ref) yield { line, text, offset, ref }
        }
        offset += text.length + 1
    }
}

export function customBlockLexer(Base: typeof Lexer, registry: CustomBlockRegistry): typeof Lexer {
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

// Scan the original tokens so plain-text paste can keep non-block lines literal.
export function scanCustomBlockLines(editor: Editor, text: string, registry = getCustomBlockRegistry(editor)) {
    const result: ({ line: number, ref: CustomBlockRef } | { line: number, container: string })[] = []
    if (!registry || !editor.markdown) return result

    // Marked can discard source lines, e.g. repeated link definitions. Advance
    // through the original text so a match can never replace a different line.
    const source = text.replace(/\r\n?/g, '\n')
    const lines = source.split('\n')
    let cursor = 0
    let start = 0
    for (const token of editor.markdown.instance.lexer(source)) {
        const at = source.indexOf(token.raw, cursor)
        if (at < 0) return []
        if (at > cursor) start += source.slice(cursor, at).split('\n').length - 1
        if (token.type === 'customContainer') {
            result.push({ line: start, container: token.raw.trimEnd() })
        } else if (token.type === 'paragraph') {
            for (const { line, text, ref } of singleLineBlocks(token as Tokens.Paragraph, registry)) {
                if (lines[start + line] === text) result.push({ line: start + line, ref })
            }
        }
        start += token.raw.split('\n').length - 1
        cursor = at + token.raw.length
    }
    return result
}

export function escapeCustomBlockLiterals(markdown: string, registry: CustomBlockRegistry) {
    return markdown.replace(/^( {0,3})(\S).*$/gmu, (line, indent, first) => {
        if (!readBlockOpening(line, registry.containers) && !registry.parse(line)) return line
        // Markdown only unescapes ASCII punctuation after a backslash.
        const escaped = /[!-/:-@[-`{-~]/.test(first) ? '\\' + first : `&#${first.codePointAt(0)};`
        return indent + escaped + line.slice(indent.length + first.length)
    })
}
