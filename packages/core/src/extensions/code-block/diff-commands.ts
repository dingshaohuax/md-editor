import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import type { Node, ResolvedPos } from '@tiptap/pm/model'
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import { AttrStep, Mapping } from '@tiptap/pm/transform'
import { diffSuffix, lineStarts, markableLines, parseCodeDiffs, type CodeLineMark } from './diff.ts'

type DiffAction = CodeLineMark['kind'] | 'clear'

// A pointer can move over every row without changing the immutable block.
const allowedByBlock = new WeakMap<Node, boolean[]>()

export function canMarkLine(node: Node, line: number): boolean {
    let allowed = allowedByBlock.get(node)
    if (!allowed) {
        allowed = markableLines(node.textContent, node.attrs.language)
        allowedByBlock.set(node, allowed)
    }
    return allowed[line] === true
}

export function selectedLines(state: EditorState, pos: number) {
    const { $from, $to, empty } = state.selection
    if ($from.parent.type.name !== 'codeBlock' || $from.before() !== pos || !$from.sameParent($to)) return null

    const code = $from.parent.textContent
    const lineAt = (offset: number) => code.slice(0, offset).split('\n').length - 1
    const first = lineAt($from.parentOffset)
    // A selection ending just after a newline doesn't include the next line.
    return { first, last: empty ? first : lineAt($to.parentOffset - 1) }
}

export function setLineDiff(state: EditorState, pos: number, first: number, last: number, action: DiffAction): Transaction | null {
    if (pos < 0 || pos >= state.doc.content.size) return null
    const node = state.doc.nodeAt(pos)
    if (node?.type.name !== 'codeBlock' || first < 0 || last < first || last >= node.textContent.split('\n').length) return null
    const marks: CodeLineMark[] = node.attrs.diffs ?? []
    const next = new Map(marks.map(mark => [mark.line, mark]))
    const rows: number[] = []
    for (let line = first; line <= last; line++) {
        if (next.has(line) || canMarkLine(node, line)) rows.push(line)
    }
    if (action === 'clear' || rows.every(line => next.get(line)?.kind === action)) {
        for (const line of rows) next.delete(line)
        if (next.size === marks.length) return null
    } else {
        const suffix = diffSuffix(node.attrs.language, action)
        if (!suffix) return null
        for (const line of rows) {
            if (next.get(line)?.kind !== action) next.set(line, { line, kind: action, suffix })
        }
    }
    const diffs = [...next.values()].sort((a, b) => a.line - b.line)
    return closeHistory(state.tr).setNodeAttribute(pos, 'diffs', diffs.length ? diffs : null)
}

// Associate a line with its first character so Enter at column zero moves the mark down.
function moveMarks(marks: CodeLineMark[], mapping: Mapping, before: ResolvedPos, after: ResolvedPos, starts: number[]) {
    const oldCode = before.parent.textContent
    const oldStarts = lineStarts(oldCode)
    const oldStart = before.start()
    const result: CodeLineMark[] = []
    let line = 0
    for (const mark of marks) {
        const from = oldStarts[mark.line]
        const to = (oldStarts[mark.line + 1] ?? oldCode.length + 1) - 1
        const left = mapping.mapResult(oldStart + from)
        const right = mapping.mapResult(oldStart + to, -1)
        const offset = left.pos - after.start()
        if (offset < 0 || offset > after.parent.content.size) continue // A block split sent this line to a sibling.
        while (starts[line + 1] <= offset) line++
        // Editing the text alone keeps the mark. Removing the whole row with a newline drops it.
        if (from === to) {
            if (left.deletedAfter || (left.deletedBefore && starts[line] !== offset)) continue
        } else if ((left.deletedBefore || right.deletedAfter) && left.deleted && right.deleted) continue
        if (result.at(-1)?.line !== line) result.push(line === mark.line ? mark : { ...mark, line })
    }
    return result
}

export function diffTracking(nodeName: string) {
    return new Plugin({
        appendTransaction(transactions, previous, state) {
            // The history entry already includes the attribute updates and suffix edits.
            if (!transactions.some(tr => tr.docChanged) || transactions.some(isHistoryTransaction)) return null
            const mapping = new Mapping()
            let from = Infinity, to = -1
            for (const transaction of transactions) {
                mapping.appendMapping(transaction.mapping)
                transaction.steps.forEach((step, i) => {
                    const map = transaction.mapping.maps[i]
                    from = map.map(from, -1)
                    to = map.map(to)
                    map.forEach((_a, _b, start, end) => {
                        from = Math.min(from, start)
                        to = Math.max(to, end)
                    })
                    if (step instanceof AttrStep && step.attr === 'language') {
                        from = Math.min(from, step.pos)
                        to = Math.max(to, step.pos + 1)
                    }
                })
            }
            if (from > to) return null

            const inverse = mapping.invert()
            const tr = state.tr
            state.doc.nodesBetween(from, to, (node, pos) => {
                if (node.type.name !== nodeName) return !node.isTextblock
                const { language, diffs } = node.attrs
                const code = node.textContent
                const pasted = code.includes('[!code') ? parseCodeDiffs(code, language).diffs : null
                if (!diffs?.length && !pasted?.length) return false

                const starts = lineStarts(code)
                const before = previous.doc.resolve(inverse.map(pos + 1, -1))
                const old = before.parent
                let marks: CodeLineMark[] = diffs ?? []
                if (marks.length && old.type === node.type && old.attrs.diffs === diffs) {
                    if (old.content !== node.content) marks = moveMarks(marks, mapping, before, state.doc.resolve(pos + 1), starts)
                    if (diffSuffix(old.attrs.language, 'add') !== diffSuffix(language, 'add')) {
                        marks = marks.map(mark => ({ ...mark, suffix: diffSuffix(language, mark.kind) ?? mark.suffix }))
                    }
                }

                // Work backwards within this block so edits do not invalidate subsequent offsets.
                const block = tr.mapping.map(pos)
                const end = (line: number) => {
                    const offset = (starts[line + 1] ?? code.length + 1) - 1
                    return block + 1 + offset - (code[offset - 1] === '\r' ? 1 : 0)
                }
                if (pasted?.length) {
                    const merged = new Map(marks.map(mark => [mark.line, mark]))
                    for (const mark of pasted.toReversed()) {
                        const to = end(mark.line)
                        tr.delete(to - mark.suffix.length, to)
                        merged.set(mark.line, mark)
                    }
                    marks = [...merged.values()].sort((a, b) => a.line - b.line)
                } else if (!diffSuffix(language, 'add')) {
                    // Plain text has no comment syntax. Restore the original source on language changes.
                    for (const mark of marks.toReversed()) tr.insert(end(mark.line), state.schema.text(mark.suffix))
                    marks = []
                }
                if (marks.length !== (diffs?.length ?? 0) || marks.some((mark, i) => mark !== diffs[i])) {
                    tr.setNodeAttribute(block, 'diffs', marks.length ? marks : null)
                }
                return false
            })
            return tr.docChanged ? tr : null
        },
    })
}
