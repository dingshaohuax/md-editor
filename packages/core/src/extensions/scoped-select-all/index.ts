import { Extension } from '@tiptap/core'
import { createScopedSelectAllPlugin } from './plugin.ts'
import { enclosingSelection } from './selection.ts'

export interface ScopedSelectAllOptions {
    /** Node names that form selection scopes, from the editor's schema. Replaces the defaults. */
    containers: readonly string[]
    /** Select cell contents, then all cells. Keep the grid on Delete and Backspace. */
    tables: boolean
    /** CSS class for empty or structural selections. Set to null to disable the outline hook. */
    selectionClass: string | null
}

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        scopedSelectAll: {
            /** Expand to the next scope, or select the entire body in read-only mode. */
            selectAllInScope: () => ReturnType
        }
    }
}

export const ScopedSelectAll: Extension<ScopedSelectAllOptions> = Extension.create<ScopedSelectAllOptions>({
    name: 'scopedSelectAll',
    // Handle local selections before the default Mod-a and table deletion keymaps.
    priority: 1000,

    addOptions() {
        return {
            containers: ['blockquote', 'codeBlock'],
            tables: true,
            selectionClass: 'scoped-select-all',
        }
    },

    addCommands() {
        return {
            selectAllInScope: () => ({ tr, dispatch, commands, view }) => {
                if (!view.editable) {
                    if (!dispatch) return true
                    // 从正文节点外侧选中，避免 ProseMirror 把范围缩回开头的 Tab 面板。
                    const { dom } = view
                    const selection = dom.ownerDocument.getSelection()
                    if (!selection) return false
                    const range = dom.ownerDocument.createRange()
                    range.selectNode(dom)
                    selection.removeAllRanges()
                    selection.addRange(range)
                    return true
                }
                const next = enclosingSelection(tr.selection, this.options)
                if (!next) return commands.selectAll()
                if (dispatch) tr.setSelection(next)
                return true
            },
        }
    },

    addProseMirrorPlugins() {
        return [createScopedSelectAllPlugin(this.options, this.editor)]
    },
})

export default ScopedSelectAll
