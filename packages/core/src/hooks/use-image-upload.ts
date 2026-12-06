import type { Editor } from '@tiptap/react'
import type { Node } from '@tiptap/pm/model'
import { useLayoutEffect, useRef, useState } from 'react'
import { insertImages, readImageUrl } from '../extensions/image'
import { trackEditorPosition } from '../extensions/track-editor-position'

export type FileUploadHandler = (file: File, signal: AbortSignal) => Promise<string>

type ImageUploadTarget = { position: number; replace?: Node; fromBlockMenu?: boolean }
type ImageUploadControls = {
    onImageFiles: (files: File[], position: number) => void
    uploadImages: (files: File[], target: ImageUploadTarget) => boolean
    status: string | null
}

const staleImageMessage = '原图片已变更，请重新选择要替换的图片。'

export function getImageFileError(file: File): string | null {
    return file.type.startsWith('image/') && file.size > 0 ? null : '请选择有效的图片文件。'
}

export function useImageUpload(editor: Editor | null, editable: boolean, onUpload?: FileUploadHandler): ImageUploadControls {
    const pendingUpload = useRef<AbortController | null>(null)
    const [status, setStatus] = useState<string | null>(null)
    const enabled = editable && Boolean(onUpload)

    useLayoutEffect(() => {
        setStatus(null)
        return () => pendingUpload.current?.abort()
    }, [editor, enabled])

    function uploadImages(files: File[], target: ImageUploadTarget): boolean {
        if (!enabled || !onUpload || !editor?.isEditable || editor.isDestroyed || !files.length || pendingUpload.current) return false

        if (target.replace && editor.state.doc.nodeAt(target.position) !== target.replace) {
            setStatus(staleImageMessage)
            return false
        }

        void performUpload(editor, onUpload, files, target)
        return true
    }

    async function performUpload(editor: Editor, onUpload: FileUploadHandler, files: File[], target: ImageUploadTarget) {
        const controller = new AbortController()
        const { signal } = controller
        const baseUrl = editor.view.dom.ownerDocument.baseURI
        pendingUpload.current = controller
        const tracking = trackEditorPosition(editor, target.position, target.replace ? 1 : -1)
        const stopTracking = () => {
            tracking.stop()
            if (pendingUpload.current === controller) pendingUpload.current = null
        }
        signal.addEventListener('abort', stopTracking, { once: true })
        setStatus('正在上传图片…')

        try {
            const uploads = await Promise.allSettled(files.map(async (file) => {
                const error = getImageFileError(file)
                if (error) throw new Error(error)
                const src = readImageUrl(await onUpload(file, signal), baseUrl)
                if (!src) throw new Error('上传服务未返回有效的图片地址。')
                return { src, alt: file.name }
            }))
            if (signal.aborted || editor.isDestroyed || !editor.isEditable) return

            const { position, deleted: originalRemoved, doc } = tracking.location
            if (doc !== editor.state.doc) throw new Error('文档内容已变化，请重新选择图片。')
            const images = uploads.flatMap((upload) => upload.status === 'fulfilled' ? [upload.value] : [])
            if (target.replace && images.length) {
                const original = editor.state.doc.nodeAt(position)
                if (originalRemoved || original?.type.name !== 'image' || original.attrs.src !== target.replace.attrs.src) {
                    throw new Error(staleImageMessage)
                }
                editor.view.dispatch(editor.state.tr.setNodeAttribute(position, 'src', images[0].src))
            } else if (images.length && !insertImages(editor, position, images, { fromBlockMenu: target.fromBlockMenu, originalRemoved })) {
                throw new Error('无法在当前位置插入图片。')
            }

            const failedUpload = uploads.find((upload) => upload.status === 'rejected')
            if (failedUpload) throw failedUpload.reason
            setStatus(null)
        } catch (error) {
            if (!signal.aborted) setStatus(error instanceof Error && error.message ? error.message : '图片上传失败，请重试。')
        } finally {
            signal.removeEventListener('abort', stopTracking)
            stopTracking()
        }
    }

    function onImageFiles(files: File[], position: number) {
        uploadImages(files, { position })
    }

    return { onImageFiles, uploadImages, status: enabled ? status : null }
}
