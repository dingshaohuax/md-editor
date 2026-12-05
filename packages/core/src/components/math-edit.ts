import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node } from '@tiptap/pm/model'
import { NodeSelection, TextSelection, type Selection, type Transaction } from '@tiptap/pm/state'

export type MathKind = 'inline' | 'block'
export type MathRange = { from: number; to: number }
export type MathRanges = Record<MathKind, MathRange>

export function isMathSelection(selection: Selection): selection is NodeSelection {
    return selection instanceof NodeSelection &&
        (selection.node.type.name === 'inlineMath' || selection.node.type.name === 'blockMath')
}

export function inlineInsertionRange(selection: Selection): MathRange | null {
    return selection instanceof TextSelection && selection.$from.sameParent(selection.$to)
        ? { from: selection.to, to: selection.to }
        : null
}

function formulaReplacement(doc: Node, { from, to }: MathRange, kind: MathKind, latex: string) {
    if (from < 0 || to < from || to > doc.content.size) return null

    const start = doc.resolve(from)
    const end = doc.resolve(to)
    if (!start.sameParent(end)) return null

    const { inlineMath, blockMath, paragraph } = doc.type.schema.nodes
    const inline = kind === 'inline'
    const parent = start.parent
    const previous = doc.nodeAt(from)
    const marks = inline && previous?.type === inlineMath && from + previous.nodeSize === to ? previous.marks : undefined
    const formula = (inline ? inlineMath : blockMath).create({ latex }, null, marks)

    if (!parent.inlineContent) {
        const content = Fragment.from(inline ? paragraph.create(null, formula) : formula)
        return parent.canReplace(start.index(), end.index(), content)
            ? { from, to, content, pos: inline ? from + 1 : from }
            : null
    }

    if (parent.type.spec.code) return null
    const before = parent.content.cut(0, start.parentOffset)
    const after = parent.content.cut(end.parentOffset)

    if (inline) {
        const content = Fragment.from(formula)
        return parent.type.validContent(before.append(content).append(after)) ? { from, to, content, pos: from } : null
    }

    for (let depth = 1; depth < start.depth; depth += 1) {
        // Markdown table cells have one text block, so a split there cannot round-trip.
        if (start.node(depth).type.spec.tableRole === 'table') return null
    }

    const fromBlock = start.before()
    const parentStart = doc.resolve(fromBlock)
    const index = parentStart.index()
    const prefix = before.size ? parent.copy(before) : null
    const suffix = after.size ? parent.copy(after) : null
    const content = Fragment.fromArray([...(prefix ? [prefix] : []), formula, ...(suffix ? [suffix] : [])])
    return parentStart.parent.canReplace(index, index + 1, content)
        ? { from: fromBlock, to: start.after(), content, pos: fromBlock + (prefix?.nodeSize ?? 0) }
        : null
}

export function canPlaceMath(doc: Node, range: MathRange, kind: MathKind): boolean {
    return formulaReplacement(doc, range, kind, '') !== null
}

export function applyMathEdit(transaction: Transaction, range: MathRange, kind: MathKind, latex: string): boolean {
    const replacement = formulaReplacement(transaction.doc, range, kind, latex)
    if (!replacement) return false

    const { from, to, content, pos } = replacement
    closeHistory(transaction).replaceWith(from, to, content)
    transaction.setSelection(NodeSelection.create(transaction.doc, pos))
    return true
}
