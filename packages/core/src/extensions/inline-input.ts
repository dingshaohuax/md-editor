import type { Node, ResolvedPos } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'

// A number by itself can still be the first operand of $2*3*4$.
const pricePrefix = /^\d+(?:[.,]\d+)*(?:\s+(?![\s+*/=^_-])|[.,](?!\d)|[;:!?，。！？；：、（\p{Script=Han}]|[-–—~～]\d+\s|\/[a-z]+[,\s]|\s*[(/]\s*\p{Script=Han})/iu
const variablePrefix = /^(?:[a-z_]\w*|\{[a-z_]\w*\})\s+(?:$|[\p{Script=Han}*`_~<\[!]|==|[a-z]{2,}\b)/iu

// Replacing a range with an atom or an exclusive code mark would discard existing formatting.
export function isPlainTextRange(doc: Node, from: number, to: number): boolean {
    let plain = true
    doc.nodesBetween(from, to, node => {
        if (node.isInline && (!node.isText || node.marks.length)) plain = false
        return plain
    })
    return plain
}

function insideAddress(text: string): boolean {
    if (/(?:https?:\/\/|www\.|mailto:)[^\s<>]*$/i.test(text)) return true
    const start = text.lastIndexOf('](')
    if (start < 0) return false

    // Relative destinations can include balanced parentheses and a quoted title.
    let depth = 1
    for (const [part] of text.slice(start + 2).matchAll(/\\.|[()]/g)) {
        if (part === '(') depth++
        if (part === ')' && --depth === 0) return false
    }
    return true
}

// While a code span or formula is still being typed its contents are ordinary text.
// Match runs of the same width and skip escaped delimiters.
export function inlineContext(pos: ResolvedPos) {
    // Look only at adjacent text. A dollar sign in an earlier code mark is already literal.
    const before = pos.nodeBefore
    if (!before?.text || before.marks.some(mark => mark.type.spec.code)) return null
    const text = before.text
    if (insideAddress(text)) return 'address'

    let open = ''
    for (const match of text.matchAll(/\\[^\r\n]|`+|\$+/g)) {
        const token = match[0]
        if (token.startsWith('\\')) continue
        if (token === open) {
            open = ''
        } else if (!open) {
            const after = text.slice(match.index + token.length)
            if (token.length === 1 && /^\s/.test(after)) continue
            // Prices and shell variables should not disable shortcuts in subsequent prose.
            if (token === '$' && (pricePrefix.test(after) || variablePrefix.test(after))) continue
            open = token
        }
    }
    if (!open) return null
    return open.startsWith('`') ? 'code' : 'math'
}

// StarterKit has its own formatting rules after EditorMarkdown. Keep them from
// consuming punctuation inside unfinished formulas or code spans.
export const protectInlineLiterals = new Plugin({
    props: {
        handleTextInput(view, from, to, text, insert) {
            if (view.composing || from !== to || !/^[*_~`]$/.test(text)) return false
            const pos = view.state.doc.resolve(from)
            if (pos.parent.type.spec.code) return false
            const context = inlineContext(pos)
            if (!context || (context === 'code' && text === '`')) return false
            view.dispatch(insert())
            return true
        },
    },
})
