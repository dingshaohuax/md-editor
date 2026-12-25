import { InputRule } from '@tiptap/react'
import { isPlainTextRange } from './inline-input.ts'

// Tables and lists cannot reliably round-trip arbitrary nested blocks in Markdown.
// Only list prefixes can safely wrap existing text after the marker.
export function paragraphRule(rule: ConstructorParameters<typeof InputRule>[0], { allowFollowingText = false } = {}) {
    return new InputRule({
        ...rule,
        handler(props) {
            const { state, range } = props
            const start = state.doc.resolve(range.from)
            if (start.parent.type !== state.schema.nodes.paragraph || start.parentOffset !== 0) return null
            if (!allowFollowingText && range.to !== start.end()) return null
            if (!isPlainTextRange(state.doc, range.from, range.to)) return null
            for (let depth = 1; depth < start.depth; depth++) {
                const { type } = start.node(depth)
                if (type.spec.tableRole || type.name === 'listItem' || type.name === 'taskItem') return null
            }
            return rule.handler(props)
        },
    })
}
