import { CodeBlock } from '@tiptap/extension-code-block'
import { Lexer } from 'marked'

export function renderFencedCode(code: string, language: string): string {
    // A backtick fence cannot have backticks in its info string.
    const marker = language.includes('`') ? '~' : '`'
    let length = 3
    for (const [, run] of code.matchAll(/^ {0,3}(`{3,}|~{3,})/gm)) {
        if (run[0] === marker) length = Math.max(length, run.length + 1)
    }
    const fence = marker.repeat(length)
    const info = language.startsWith(marker) ? ' ' + language : language
    return `${fence}${info}\n${code}\n${fence}`
}

const MarkdownCodeBlock = CodeBlock.extend({
    parseMarkdown(token, helpers) {
        // Tiptap checks for the fence at offset zero, even when Marked accepted an indented opener.
        const raw = token.raw ?? ''
        const indent = /^ {1,3}(?=```|~~~)/.exec(raw)?.[0]
        if (!indent) return this.parent!(token, helpers)

        // Marked 17 only strips full indents on backtick fences. Start with its raw body for both kinds.
        const body = Lexer.rules.block.gfm.fences.exec(raw)?.[3] ?? token.text ?? ''
        const text = body.replace(new RegExp(`^ {1,${indent.length}}`, 'gm'), '')
        return this.parent!({ ...token, raw: raw.slice(indent.length), text }, helpers)
    },
    renderMarkdown(node, helpers) {
        return renderFencedCode(helpers.renderChildren(node.content ?? []), node.attrs?.language ?? '')
    },
})

export default MarkdownCodeBlock
