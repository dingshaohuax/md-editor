import { keydownHandler } from '@tiptap/pm/keymap'
import { CellSelection, deleteCellSelection } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'

export function isWholeTableSelection(selection: CellSelection): boolean {
    return selection.isRowSelection() && selection.isColSelection()
}

// Tiptap 默认在选中全部单元格后删除整张表。沿用多格清空命令，保留网格和单元格属性。
const clearCells = keydownHandler({
    Backspace: deleteCellSelection,
    'Mod-Backspace': deleteCellSelection,
    Delete: deleteCellSelection,
    'Mod-Delete': deleteCellSelection,
})

export function handleTableContentDelete(view: EditorView, event: KeyboardEvent): boolean {
    const { selection } = view.state
    return view.editable && !view.composing && !event.isComposing && !event.defaultPrevented &&
        selection instanceof CellSelection && isWholeTableSelection(selection) && clearCells(view, event)
}
