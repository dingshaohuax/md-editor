import { Selection } from '@tiptap/pm/state'
import { TableMap, cellAround, rowIsHeader, type TableRect } from '@tiptap/pm/tables'
import type { Editor } from '@tiptap/react'
import { getEditableNodeAt, type BlockTarget } from '../../extensions/block-insert.ts'
import { insertBlock } from './target.ts'

export type TableAction = 'addRowBefore' | 'addRowAfter' | 'addColumnBefore' | 'addColumnAfter' | 'deleteRow' | 'deleteColumn'
export type TableTarget = TableRect & { cellPos: number }

export function getTableTarget({ editor, pos, node }: BlockTarget): TableTarget | null {
    if (node.type.spec.tableRole === 'table') return null
    const { doc } = editor.state
    const cell = cellAround(doc.resolve(pos + 1))
    if (!cell) return null

    const table = cell.node(-1)
    const tableStart = cell.start(-1)
    const map = TableMap.get(table)
    return { ...map.findCell(cell.pos - tableStart), cellPos: cell.pos, table, tableStart, map }
}

export function insertTable(target: BlockTarget) {
    // Each cell needs its own node identity for the hover handle to follow it.
    insertBlock(target, {
        type: 'table',
        content: Array.from({ length: 3 }, (_, row) => ({
            type: 'tableRow',
            content: Array.from({ length: 3 }, () => ({
                type: row === 0 ? 'tableHeader' : 'tableCell',
                content: [{ type: 'paragraph' }],
            })),
        })),
    }, 4) // table → row → cell → paragraph content
}

export function applyTableAction(editor: Editor, tableTarget: TableTarget | null, action: TableAction) {
    if (!tableTarget || getEditableNodeAt(editor, tableTarget.tableStart - 1) !== tableTarget.table) return

    const { doc } = editor.state
    const { cellPos, table, tableStart, map, top, bottom } = tableTarget
    const selection = Selection.findFrom(doc.resolve(cellPos + 1), 1, true)
    if (!selection || cellAround(selection.$from)?.pos !== cellPos) return

    const chain = editor.chain().command(({ tr }) => {
        tr.setSelection(selection)
        return true
    })[action]()
    const insertedAboveHeader = action === 'addRowBefore' && top === 0
    const insertedColumn = action === 'addColumnBefore' || action === 'addColumnAfter'
    if (insertedAboveHeader || (insertedColumn && rowIsHeader(map, table, 0))) {
        chain.command(({ tr }) => {
            const updated = tr.doc.nodeAt(tableStart - 1)
            const firstRow = updated?.firstChild
            if (!updated || !firstRow) return false

            const { tableHeader, tableCell } = editor.schema.nodes
            // Markdown uses the first row as its header, including new cells at its edges.
            firstRow.forEach((cell, offset, column) => {
                if (cell.type === tableHeader && !insertedAboveHeader) return
                const attrs = { ...cell.attrs }
                if (insertedAboveHeader) {
                    const previousOffset = map.map[column]
                    const previous = table.nodeAt(previousOffset)
                    if (previous) {
                        const width = previous.attrs.colwidth?.[column - map.colCount(previousOffset)]
                        attrs.align = previous.attrs.align
                        attrs.textAlign = previous.attrs.textAlign
                        attrs.colwidth = width ? [width] : null
                    }
                }
                tr.setNodeMarkup(tableStart + offset + 1, tableHeader, attrs, cell.marks)
            })
            if (insertedAboveHeader) {
                updated.maybeChild(1)?.forEach((cell, offset) => {
                    if (cell.type !== tableCell) tr.setNodeMarkup(tableStart + firstRow.nodeSize + offset + 1, tableCell, cell.attrs, cell.marks)
                })
            }
            return true
        })
    }
    // GFM requires a header row. Promote the next row when deleting the header.
    if (action === 'deleteRow' && top === 0 && table.maybeChild(bottom)?.firstChild?.type.name === 'tableCell') {
        chain.toggleHeaderRow()
    }
    chain.focus().run()
}
