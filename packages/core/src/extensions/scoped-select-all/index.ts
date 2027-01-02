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
            /** Expand the selection to the next enclosing scope, ending at the whole document. */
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
            selectAllInScope: () => ({ tr, dispatch, commands }) => {
                const next = enclosingSelection(tr.selection, this.options)
                if (!next) return commands.selectAll()
                if (dispatch) tr.setSelection(next)
                return true
            },
        }
    },

    addProseMirrorPlugins() {
        const separator = this.editor.options.coreExtensionOptions?.clipboardTextSerializer?.blockSeparator
        return [createScopedSelectAllPlugin(this.options, separator)]
    },
})

export default ScopedSelectAll
