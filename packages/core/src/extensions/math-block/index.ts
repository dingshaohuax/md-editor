import { BlockMath } from '@tiptap/extension-mathematics'
import { TextSelection } from '@tiptap/pm/state'
import { paragraphRule } from '../block-input.ts'
import { applyMathEdit } from '../math-edit.ts'

export const mathRenderOptions = { displayMode: true, trust: false }

// A block delimiter must stand on its own line, or surround a complete line of LaTeX.
const formula = /^ {0,3}\$\$[ \t]*\n([\s\S]*?)^ {0,3}\$\$[ \t]*(?:\n|$)|^ {0,3}\$\$(?!\$)((?:\\[^\n]|[^\\$\n]|\$(?!\$))+?)\$\$[ \t]*(?:\n|$)/m

const MarkdownMathBlock = BlockMath.extend({
    addInputRules() {
        return [
            paragraphRule({
                find: /^ {0,3}\$\$((?:\\[^\r\n]|[^\\$\r\n])+)\$\$ ?$/,
                handler: ({ state, range, match }) => {
                    const latex = match[1].trim()
                    const { tr } = state
                    if (!latex || !applyMathEdit(tr, range, 'block', latex)) return null

                    // Typing should continue after the formula instead of replacing the selected atom.
                    const after = tr.selection.to
                    const { paragraph } = state.schema.nodes
                    const next = tr.doc.nodeAt(after)
                    if (next?.type !== paragraph || next.content.size > 0) tr.insert(after, paragraph.create())
                    tr.setSelection(TextSelection.create(tr.doc, after + 1))
                },
            }),
            ...(this.parent?.() ?? []),
        ]
    },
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
