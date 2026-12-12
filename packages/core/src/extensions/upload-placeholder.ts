import { closeHistory } from '@tiptap/pm/history'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Extension, type Editor } from '@tiptap/react'
import { createUploadPlaceholder } from '../components/upload-placeholder.ts'
import { fileInsertionRange } from './file-insert.ts'

export type UploadKind = 'image' | 'audio' | 'video' | 'attachment'
export type UploadTarget = { kind: UploadKind | 'files'; position: number; replace?: Node; fromBlockMenu?: boolean }
export type PendingUpload = UploadTarget & { id: number; files: File[]; originalRemoved: boolean; cancel: () => void }

type Uploads = ReadonlyMap<number, PendingUpload>
type UploadAction = { add: PendingUpload } | { remove: number }

export const uploadKey: PluginKey<Uploads> = new PluginKey('uploadPlaceholder')

export function removeUploadPlaceholder(editor: Editor, id: number, inserted: boolean): void {
    if (!inserted && !uploadKey.getState(editor.state)?.has(id)) return
    const tr = editor.state.tr.setMeta(uploadKey, { remove: id })
    // A successful insert starts its own undo group. End it before the next keystroke.
    editor.view.dispatch(inserted ? closeHistory(tr) : tr)
}

export const uploadPlaceholderPlugin: Plugin<Uploads> = new Plugin<Uploads>({
    key: uploadKey,
    state: {
        init: () => new Map(),
        apply(transaction, current) {
            const action: UploadAction | undefined = transaction.getMeta(uploadKey)
            if (!action && (!transaction.docChanged || !current.size)) return current

            const next = new Map(current)
            if (transaction.docChanged) {
                for (const [id, upload] of current) {
                    const { pos, deleted, deletedAcross, deletedAfter } = transaction.mapping.mapResult(upload.position, upload.replace ? 1 : -1)
                    if (upload.replace) {
                        const node = transaction.doc.nodeAt(pos)
                        if (deleted || node?.type !== upload.replace.type || node.attrs.src !== upload.replace.attrs.src) {
                            next.delete(id)
                            continue
                        }
                    } else {
                        // A caret survives edits on either side. A block edge follows the preceding
                        // block, except at the start of the document where only the next block exists.
                        const insideText = transaction.before.resolve(upload.position).parent.inlineContent
                        const blockRemoved = upload.position === 0 ? deletedAfter : deleted
                        if (insideText ? deletedAcross : blockRemoved) {
                            next.delete(id)
                            continue
                        }
                    }
                    next.set(id, { ...upload, position: pos, originalRemoved: upload.originalRemoved || deleted })
                }
            }

            if (action && 'add' in action) next.set(action.add.id, action.add)
            if (action && 'remove' in action) next.delete(action.remove)
            return next
        },
    },
    props: {
        decorations(state) {
            const uploads = uploadKey.getState(state)
            if (!uploads?.size) return null

            const widgets = Array.from(uploads.values(), upload => {
                const position = !upload.replace && (upload.kind === 'image' || upload.kind === 'files' || upload.kind === 'attachment')
                    ? fileInsertionRange(state.doc.resolve(upload.position), upload).from
                    : upload.position
                return Decoration.widget(position, view => createUploadPlaceholder(view.dom.ownerDocument, upload), {
                    key: `upload-${upload.id}`,
                    side: upload.replace ? 1 : -1,
                    marks: [],
                    stopEvent: () => true,
                })
            })
            return DecorationSet.create(state.doc, widgets)
        },
    },
})

const UploadPlaceholder: Extension = Extension.create({
    name: 'uploadPlaceholder',
    addProseMirrorPlugins: () => [uploadPlaceholderPlugin],
})

export default UploadPlaceholder
