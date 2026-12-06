import type { Node } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import type { Editor } from '@tiptap/react'

type TrackedLocation = { doc: Node; position: number; deleted: boolean; deletedAcross: boolean }

export function trackEditorPosition(editor: Editor, position: number, assoc: -1 | 1) {
    const location: TrackedLocation = { doc: editor.state.doc, position, deleted: false, deletedAcross: false }
    const pending = new Map<Node, Transaction>()

    const mapPosition: Editor['options']['onTransaction'] = ({ transaction, appendedTransactions }) => {
        for (const applied of [transaction, ...appendedTransactions]) {
            if (applied.docChanged) pending.set(applied.before, applied)
        }

        // A listener can dispatch another edit before this listener receives the original event.
        while (true) {
            const applied = pending.get(location.doc)
            if (!applied) break
            pending.delete(location.doc)
            const mapped = applied.mapping.mapResult(location.position, assoc)
            location.doc = applied.doc
            location.position = mapped.pos
            location.deleted ||= mapped.deleted
            location.deletedAcross ||= mapped.deletedAcross
        }
    }

    editor.on('transaction', mapPosition)
    return {
        location: location as Readonly<TrackedLocation>,
        stop() {
            editor.off('transaction', mapPosition)
            pending.clear()
        },
    }
}
