import { BlockMath } from '@tiptap/extension-mathematics'

export const mathRenderOptions = { displayMode: true, trust: false }

// A block delimiter must stand on its own line, or surround a complete line of LaTeX.
const formula = /^ {0,3}\$\$[ \t]*\n([\s\S]*?)^ {0,3}\$\$[ \t]*(?:\n|$)|^ {0,3}\$\$(?!\$)((?:\\[^\n]|[^\\$\n]|\$(?!\$))+?)\$\$[ \t]*(?:\n|$)/m

const MarkdownMathBlock = BlockMath.extend({
    markdownTokenizer: {
        name: 'blockMath',
        level: 'block',
        start(source) {
            // Marked starts searching inside an existing paragraph, after its first character.
            const nextLine = source.indexOf('\n') + 1
            if (!nextLine) return -1
            const match = formula.exec(source.slice(nextLine))
            return match ? nextLine + match.index : -1
        },
        tokenize(source) {
            if (!/^ {0,3}\$\$/.test(source)) return undefined
            const match = formula.exec(source)
            if (!match || match.index !== 0) return undefined

            const latex = (match[1] ?? match[2]).trim()
            return latex ? { type: 'blockMath', raw: match[0], latex } : undefined
        },
    },
}).configure({ katexOptions: mathRenderOptions })

export default MarkdownMathBlock
