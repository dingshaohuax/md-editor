import { BlockMath } from '@tiptap/extension-mathematics'
import { TextSelection } from '@tiptap/pm/state'
import { paragraphRule } from '../block-input.ts'
import { applyMathEdit } from '../math-edit.ts'
import { mathBlockTokenizer } from './markdown.ts'

export const mathRenderOptions = { displayMode: true, trust: false }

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
        name: mathBlockTokenizer.name, level: mathBlockTokenizer.level,
        start: mathBlockTokenizer.start, tokenize: mathBlockTokenizer.tokenizer,
    },
}).configure({ katexOptions: mathRenderOptions })

export default MarkdownMathBlock
