import { CodeBlock } from '@tiptap/extension-code-block'
import { textblockTypeInputRule } from '@tiptap/react'
import { Lexer } from 'marked'
import { paragraphRule } from '../block-input.ts'
import { parseCodeDiffs, type CodeLineMark } from './diff.ts'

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
    addInputRules() {
        return [
            ...(this.parent?.() ?? []),
            paragraphRule(textblockTypeInputRule({
                find: /^(?:```|~~~)([a-zA-Z][\w+#.-]*)[ \n]$/,
                type: this.type,
                getAttributes: match => ({ language: match[1] }),
            })),
        ]
    },
    // Allow a gap cursor between consecutive code blocks or a code block and tabs.
    extendNodeSchema(extension) {
        return extension.name === 'codeBlock' ? { createGapCursor: true } : {}
    },
    addAttributes() {
        return {
            ...this.parent?.(),
            diffs: { default: null, rendered: false, parseHTML: () => null, keepOnSplit: false },
        }
    },
    parseMarkdown(token, helpers) {
        // Tiptap checks for the fence at offset zero, even when Marked accepted an indented opener.
        const raw = token.raw ?? ''
        const indent = /^ {1,3}(?=```|~~~)/.exec(raw)?.[0]
        if (indent) {
            // Marked 17 only strips full indents on backtick fences. Start with its raw body for both kinds.
            const body = Lexer.rules.block.gfm.fences.exec(raw)?.[3] ?? token.text ?? ''
            const text = body.replace(new RegExp(`^ {1,${indent.length}}`, 'gm'), '')
            token = { ...token, raw: raw.slice(indent.length), text }
        }
        const { code, diffs } = parseCodeDiffs(token.text ?? '', token.lang ?? null)
        if (!diffs) return this.parent!(token, helpers)
        const node = this.parent!({ ...token, text: code }, helpers)
        return Array.isArray(node) ? node : { ...node, attrs: { ...node.attrs, diffs } }
    },
    renderMarkdown(node, helpers) {
        let code = helpers.renderChildren(node.content ?? [])
        const diffs: CodeLineMark[] | null = node.attrs?.diffs
        if (diffs?.length) {
            const lines = code.split('\n')
            for (const { line, suffix } of diffs) {
                if (line >= 0 && line < lines.length) lines[line] = lines[line].replace(/(?=\r?$)/, () => suffix)
            }
            code = lines.join('\n')
        }
        return renderFencedCode(code, node.attrs?.language ?? '')
    },
})

export default MarkdownCodeBlock
