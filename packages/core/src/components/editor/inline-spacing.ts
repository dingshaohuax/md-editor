import type { Node } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

const inlineAtoms = new Set(['inlineMath', 'image', 'audio', 'video'])
const spacingByDoc = new WeakMap<Node, DecorationSet>()

function isInlineCode(node: Node | null) {
    return node?.isText && node.marks.some(mark => mark.type.name === 'code')
}

function isLineBoundary(node: Node | null) {
    return !node || node.type.name === 'hardBreak'
}

export function inlineSpacing({ doc }: EditorState): DecorationSet {
    const cached = spacingByDoc.get(doc)
    if (cached) return cached

    // CSS sibling selectors skip text nodes, including the words between two formulas.
    const decorations: Decoration[] = []
    doc.descendants((node, pos, parent, index) => {
        if (!node.isInline) return !node.type.spec.code
        const code = isInlineCode(node)
        if (!parent || (!code && !inlineAtoms.has(node.type.name))) return false

        const previous = parent.maybeChild(index - 1)
        const next = parent.maybeChild(index + 1)
        const classes = []
        // Between two containers, remove one margin on the atom, never on the code mark.
        if (isLineBoundary(previous)) {
            classes.push('md-editor-line-start')
        } else if (!code && previous && (inlineAtoms.has(previous.type.name) || isInlineCode(previous))) {
            classes.push('md-editor-join-start')
        }
        if (isLineBoundary(next)) {
            classes.push('md-editor-line-end')
        } else if (!code && isInlineCode(next)) {
            classes.push('md-editor-join-end')
        }
        if (classes.length) {
            const decorate = code ? Decoration.inline : Decoration.node
            decorations.push(decorate(pos, pos + node.nodeSize, { class: classes.join(' ') }))
        }
        return false
    })
    const spacing = DecorationSet.create(doc, decorations)
    spacingByDoc.set(doc, spacing)
    return spacing
}
