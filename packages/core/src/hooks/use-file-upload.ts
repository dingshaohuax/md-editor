import { closeHistory } from '@tiptap/pm/history'
import type { Editor } from '@tiptap/react'
import { useLayoutEffect, useRef, useState } from 'react'
import { fileInsertionPosition, insertUploadedBatch, type UploadedFile, type UploadedFileInfo } from '../extensions/file-insert.ts'
import { readImageUrl } from '../extensions/image.ts'
import { fileLabels, getMediaFileError, getUploadFileKind } from '../extensions/media-file.ts'
import { applyMediaInsertion } from '../extensions/media-insert.ts'
import { readMediaUrl } from '../extensions/media-markdown.ts'
import { removeUploadPlaceholder, uploadKey, type PendingUpload, type UploadTarget } from '../extensions/upload-placeholder.ts'

export type FileUploadResult = string | { url: string; file?: UploadedFileInfo }
export type FileUploadHandler = (file: File, signal: AbortSignal) => Promise<FileUploadResult>

type FileUploadControls = {
    uploadFiles: (files: File[], target: UploadTarget) => string | null
    onFiles: (files: File[], position: number) => void
    error: Error | null
    dismissError: () => void
}

export async function uploadFile(
    file: File, kind: UploadTarget['kind'], onUpload: FileUploadHandler, signal: AbortSignal, baseUrl: string,
): Promise<UploadedFile> {
    const fileKind = kind === 'files' ? getUploadFileKind(file) : kind
    if (fileKind !== 'attachment') {
        const error = getMediaFileError(fileKind, file)
        if (error) throw new Error(error)
    }
    const result = await onUpload(file, signal)
    const upload = typeof result === 'string' ? { url: result, file } : result
    const readUrl = fileKind === 'image' ? readImageUrl : readMediaUrl
    const src = readUrl(upload?.url, baseUrl)
    if (!src) throw new Error(`上传服务未返回有效的${fileLabels[kind]}地址。`)
    const metadata = upload.file ?? file
    if (typeof metadata.name !== 'string' || typeof metadata.type !== 'string' ||
        !Number.isSafeInteger(metadata.size) || metadata.size < 0) {
        throw new Error('上传服务未返回有效的文件信息。')
    }
    return { src, kind: fileKind, file: metadata }
}

function insertUploadedFiles(editor: Editor, target: PendingUpload, files: UploadedFile[]): boolean {
    const { position, kind, replace } = target
    if (replace) {
        editor.view.dispatch(closeHistory(editor.state.tr).setNodeAttribute(position, 'src', files[0].src))
        return true
    }
    const tr = editor.state.tr
    const inserted = kind === 'files' || kind === 'image' || kind === 'attachment'
        ? insertUploadedBatch(tr, position, files, target)
        : applyMediaInsertion(tr, position, kind, files[0].src, false)
    if (inserted) editor.view.dispatch(tr)
    return inserted
}

export function useFileUpload(editor: Editor | null, editable: boolean, onUpload?: FileUploadHandler): FileUploadControls {
    const controllers = useRef(new Map<number, AbortController>())
    const sequence = useRef(0)
    const [failure, setFailure] = useState<{ error: Error } | null>(null)
    const enabled = editable && Boolean(onUpload)

    useLayoutEffect(() => {
        setFailure(null)
        const active = controllers.current
        return () => { for (const controller of active.values()) controller.abort() }
    }, [editor, enabled])

    function uploadFiles(files: File[], target: UploadTarget): string | null {
        const label = fileLabels[target.kind]
        if (!enabled || !onUpload || !editor?.isEditable || editor.isDestroyed || !files.length) {
            return `暂时无法上传${label}，请稍后重试。`
        }
        if (target.replace && editor.state.doc.nodeAt(target.position) !== target.replace) {
            return `原${label}已变更，请重新选择要替换的${label}。`
        }

        void performUpload(editor, onUpload, files, target)
        return null
    }

    async function performUpload(editor: Editor, onUpload: FileUploadHandler, files: File[], target: UploadTarget) {
        const id = ++sequence.current
        const controller = new AbortController()
        const { signal } = controller
        const baseUrl = editor.view.dom.ownerDocument.baseURI
        const { kind } = target
        const label = fileLabels[kind]
        let inserted = false
        const clearUpload = () => {
            if (!controllers.current.delete(id)) return
            if (!editor.isDestroyed) removeUploadPlaceholder(editor, id, inserted)
        }
        controllers.current.set(id, controller)
        signal.addEventListener('abort', clearUpload, { once: true })
        setFailure(null)

        try {
            const pending: PendingUpload = { ...target, id, files, originalRemoved: false, cancel: () => controller.abort() }
            editor.view.dispatch(editor.state.tr.setMeta(uploadKey, { add: pending }))
            editor.view.dom.querySelector(`.md-editor-upload-placeholder[data-upload-id="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
            const results = await Promise.allSettled(files.map(file => uploadFile(file, kind, onUpload, signal, baseUrl)))
            if (signal.aborted || editor.isDestroyed || !editor.isEditable) return

            const uploaded = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
            if (uploaded.length) {
                const current = uploadKey.getState(editor.state)?.get(id)
                if (!current) throw new Error(target.replace
                    ? `原${label}已变更，请重新选择要替换的${label}。` : `插入位置已变更，请重新选择${label}。`)
                inserted = insertUploadedFiles(editor, current, uploaded)
                if (!inserted) throw new Error(`无法在当前位置插入${label}。`)
            }
            const rejected = results.find(result => result.status === 'rejected')
            if (rejected) throw rejected.reason
        } catch (cause) {
            if (!signal.aborted) {
                const error = cause instanceof Error ? cause : new Error(`${label}上传失败，请重试。`, { cause })
                setFailure({ error })
            }
        } finally {
            signal.removeEventListener('abort', clearUpload)
            clearUpload()
        }
    }

    function onFiles(files: File[], position: number) {
        if (!editor || !files.length) return
        const imagesOnly = files.every(file => getUploadFileKind(file) === 'image')
        const target = fileInsertionPosition(editor.state.doc.resolve(position))
        const error = uploadFiles(files, { kind: imagesOnly ? 'image' : 'files', position: target })
        if (error) setFailure({ error: new Error(error) })
    }

    function dismissError() {
        // A delayed dismissal must not hide a newer upload failure.
        setFailure(current => current === failure ? null : current)
    }

    return { uploadFiles, onFiles, error: enabled && failure ? failure.error : null, dismissError }
}
