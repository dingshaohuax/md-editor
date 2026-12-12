import type { Editor } from '@tiptap/react'
import { useLayoutEffect, useRef, useState } from 'react'
import { insertImages, readImageUrl } from '../extensions/image'
import { applyMediaInsertion } from '../extensions/media-insert'
import { readMediaUrl } from '../extensions/media-markdown'
import { uploadKey, type PendingUpload, type UploadTarget } from '../extensions/upload-placeholder'

export type FileUploadHandler = (file: File, signal: AbortSignal) => Promise<string>

const labels = { image: '图片', audio: '音频', video: '视频' }

export function getImageFileError(file: File): string | null {
    return file.type.startsWith('image/') && file.size > 0 ? null : '请选择有效的图片文件。'
}

type FileUploadControls = {
    uploadFiles: (files: File[], target: UploadTarget) => string | null
    onImageFiles: (files: File[], position: number) => void
    error: string | null
}

function insertUploadedFiles(editor: Editor, target: PendingUpload, files: { src: string; alt: string }[]): boolean {
    const { position, kind, replace } = target
    if (replace) {
        editor.view.dispatch(editor.state.tr.setNodeAttribute(position, 'src', files[0].src))
        return true
    }
    if (kind === 'image') {
        return insertImages(editor, position, files, target)
    }

    const tr = editor.state.tr
    const inserted = applyMediaInsertion(tr, position, kind, files[0].src, false)
    if (inserted) editor.view.dispatch(tr)
    return inserted
}

export function useFileUpload(editor: Editor | null, editable: boolean, onUpload?: FileUploadHandler): FileUploadControls {
    const controllers = useRef(new Map<number, AbortController>())
    const sequence = useRef(0)
    const [error, setError] = useState<string | null>(null)
    const enabled = editable && Boolean(onUpload)

    useLayoutEffect(() => {
        setError(null)
        const active = controllers.current
        return () => { for (const controller of active.values()) controller.abort() }
    }, [editor, enabled])

    function uploadFiles(files: File[], target: UploadTarget): string | null {
        const label = labels[target.kind]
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
        const label = labels[kind]
        const clearUpload = () => {
            if (!controllers.current.delete(id)) return
            if (!editor.isDestroyed && uploadKey.getState(editor.state)?.has(id)) {
                editor.view.dispatch(editor.state.tr.setMeta(uploadKey, { remove: id }))
            }
        }
        controllers.current.set(id, controller)
        signal.addEventListener('abort', clearUpload, { once: true })
        setError(null)

        try {
            const pending: PendingUpload = { ...target, id, files, originalRemoved: false, cancel: () => controller.abort() }
            editor.view.dispatch(editor.state.tr.setMeta(uploadKey, { add: pending }))
            editor.view.dom.querySelector(`.md-editor-upload-placeholder[data-upload-id="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
            const results = await Promise.allSettled(files.map(async (file) => {
                if (kind === 'image') {
                    const error = getImageFileError(file)
                    if (error) throw new Error(error)
                }
                const readUrl = kind === 'image' ? readImageUrl : readMediaUrl
                const src = readUrl(await onUpload(file, signal), baseUrl)
                if (!src) throw new Error(`上传服务未返回有效的${label}地址。`)
                return { src, alt: file.name }
            }))
            if (signal.aborted || editor.isDestroyed || !editor.isEditable) return

            const uploaded = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
            if (uploaded.length) {
                const current = uploadKey.getState(editor.state)?.get(id)
                if (!current) throw new Error(target.replace
                    ? `原${label}已变更，请重新选择要替换的${label}。` : `插入位置已变更，请重新选择${label}。`)
                if (!insertUploadedFiles(editor, current, uploaded)) throw new Error(`无法在当前位置插入${label}。`)
            }
            const failure = results.find(result => result.status === 'rejected')
            if (failure) throw failure.reason
        } catch (error) {
            if (!signal.aborted) setError(error instanceof Error && error.message ? error.message : `${label}上传失败，请重试。`)
        } finally {
            signal.removeEventListener('abort', clearUpload)
            clearUpload()
        }
    }

    function onImageFiles(files: File[], position: number) {
        const error = uploadFiles(files, { kind: 'image', position })
        if (error) setError(error)
    }

    return { uploadFiles, onImageFiles, error: enabled ? error : null }
}
