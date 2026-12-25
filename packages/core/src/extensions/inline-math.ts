import { InlineMath } from '@tiptap/extension-mathematics'
import { InputRule, type JSONContent } from '@tiptap/react'
import { inlineContext, isPlainTextRange } from './inline-input.ts'

const latexSource = /^(?:\\[^\r\n]|[^\\$\r\n])+$/
const inlineFormula = /^\$((?:\\[^\r\n]|[^\\$\r\n])+)\$(?![$\d])/
const currencyInProse = /^\d+(?:[.,]\d+)*[,.;:!?，。！？；：、\p{Script=Han}]+$/u
const priceRange = /^\d+(?:[.,]\d+)*(?:\s*(?:[（，、]|\([^()]*$|(?:\/\s*)?\p{Script=Han})|(?:[A-Z]{2,3})?\s*[-+–—~～/]$)/u
const formulaBoundary = '<!--md-editor:join-math-->'
const blockDelimiter = /^ {0,3}\$\$(?:[ \t]*$|[^\r\n]+?\$\$[ \t]*$)/m

export function canUseInlineMath(latex: string): boolean {
    return latex === latex.trim() && latexSource.test(latex)
}

function readInlineFormula(source: string) {
    const match = inlineFormula.exec(source)
    if (!match || !canUseInlineMath(match[1])) return

    // A price followed immediately by a formula must leave that formula's opener available.
    if (currencyInProse.test(match[1]) && !source.startsWith(formulaBoundary, match[0].length) &&
        inlineFormula.test(source.slice(match[0].length - 1))) return

    return { type: 'inlineMath', raw: match[0], latex: match[1] }
}

function hasFormulaSyntax(text: string): boolean {
    for (let pos = text.indexOf('$'); pos !== -1; pos = text.indexOf('$', pos + 1)) {
        if (text[pos - 1] !== '$' && readInlineFormula(text.slice(pos))) return true
    }
    return false
}

function isPlainText(node: JSONContent): boolean {
    return node.type === 'text' && !node.marks?.some(({ type }) => type === 'code')
}

export function serializeEditorInlineMarkdown(doc: JSONContent, serialize: (doc: JSONContent) => string, hasInlineMath: boolean): string {
    let prefix = '\uE000'
    const replacements: string[] = []

    function protect(markdown: string): string {
        if (!replacements.length) {
            const original = JSON.stringify(doc)
            while (original.includes(prefix)) prefix += '\uE000'
        }
        let index = replacements.indexOf(markdown)
        if (index === -1) index = replacements.push(markdown) - 1
        return prefix + index + '\uE001'
    }

    function prepare(node: JSONContent): JSONContent {
        if (!node.content?.length || node.type === 'codeBlock') return node

        const containsFormula = node.content.some(({ type }) => type === 'inlineMath')
        const plainText = hasInlineMath ? node.content.filter(isPlainText).map(({ text }) => text).join('') : ''
        const protectDollars = hasInlineMath && (containsFormula || hasFormulaSyntax(plainText) || blockDelimiter.test(plainText))
        const content = node.content.flatMap((child, index, siblings) => {
            const previous = siblings[index - 1]
            const afterFormula = previous?.type === 'inlineMath'

            if (afterFormula && child.type === 'inlineMath') {
                return [{ type: 'text', text: protect(formulaBoundary) }, child]
            }
            if (!isPlainText(child) || !child.text) return [prepare(child)]

            let text = child.text
            if (protectDollars && text.includes('$')) text = text.replaceAll('$', () => protect('\\$'))
            if (afterFormula) text = text.replace(/^\d/, (digit) => protect('&#' + digit.charCodeAt(0) + ';'))
            if (child.marks?.some(({ type }) => type === 'textStyle' || type === 'highlight')) {
                // Tiptap moves edge whitespace outside marks to keep Markdown delimiters valid.
                text = text.replace(/^[ \t]+|[ \t]+$/g, (spaces) =>
                    protect(Array.from(spaces, (space) => space === '\t' ? '&#9;' : '&#32;').join('')))
            }
            return [text === child.text ? child : { ...child, text }]
        })
        return { ...node, content }
    }

    // Mark literal text before Tiptap escapes it and substitute the final Markdown afterward.
    const markdown = serialize(prepare(doc))
    return replacements.length
        ? markdown.replace(new RegExp(prefix + '(\\d+)\uE001', 'g'), (_match, index) => replacements[Number(index)])
        : markdown
}

const MarkdownInlineMath = InlineMath.extend({
    addCommands() {
        const commands = this.parent!()
        return {
            ...commands,
            insertInlineMath: (options) => canUseInlineMath(options.latex) ? commands.insertInlineMath!(options) : () => false,
            updateInlineMath: (options) => options?.latex !== undefined && canUseInlineMath(options.latex)
                ? commands.updateInlineMath!(options)
                : () => false,
        }
    },

    addInputRules() {
        return [new InputRule({
            find: /(?<![\\$])\$((?:\\[^\r\n]|[^\\$\r\n])+)\$ ?$/,
            handler: ({ state, range: { from, to }, match }) => {
                const latex = match[1]
                // The second dollar in a price range may be the start of a price or a formula.
                if (!canUseInlineMath(latex) || currencyInProse.test(latex) || priceRange.test(latex)) return null
                if (/^(?:[a-z_]\w*|\{[a-z_]\w*\})[\w./-]*[:/]$/i.test(latex)) return null
                const start = state.doc.resolve(from)
                // Repeated currency prefixes such as US$5 / US$8 are not division by a variable.
                const currency = /[A-Z]{2,3}$/.exec(start.nodeBefore?.text ?? '')?.[0]
                if (currency && /^\d/.test(latex) && latex.endsWith(currency)) return null
                const context = inlineContext(start)
                if (context === 'code' || context === 'address') return null
                if (!isPlainTextRange(state.doc, from, to)) return null
                state.tr.replaceWith(from, to, this.type.create({ latex }))
            },
        })]
    },

    markdownTokenizer: {
        name: 'inlineMath',
        level: 'inline',
        start: (source) => source.search(/\$|<!--md-editor:join-math-->/),
        tokenize(source, tokens) {
            const previous = tokens.at(-1)
            if (previous?.type === 'inlineMath' && source.startsWith(formulaBoundary) &&
                readInlineFormula(source.slice(formulaBoundary.length))) {
                return { type: 'inlineMathBoundary', raw: formulaBoundary }
            }
            if (previous?.type !== 'escape' && previous?.raw?.endsWith('$')) return

            return readInlineFormula(source)
        },
    },
}).configure({ katexOptions: { displayMode: false, trust: false } })

export default MarkdownInlineMath
