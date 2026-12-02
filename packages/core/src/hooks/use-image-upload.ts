import type { Editor, JSONContent } from '@tiptap/react'
import type { Node } from '@tiptap/pm/model'
import { useLayoutEffect, useRef, useState, type ChangeEvent, type RefObject } from 'react'

export type FileUploadHandler = (file: File, signal: AbortSignal) => Promise<string>

type ImageUploadTarget = { position: number; replace?: Node; fromBlockMenu?: boolean }
type ImageUploadControls = {
    inputRef: RefObject<HTMLInputElement | null>
    onFileChange: (event: ChangeEvent<HTMLInputElement>) => void
    onImageFiles: (files: File[], position: number) => void
    onInsertImage: (position: number) => void
    onReplaceImage: (position: number) => void
    status: string | null
}

const staleImageMessage = '原图片已变更，请重新选择要替换的图片。'

function readUploadedImageUrl(value: unknown, baseUrl: string): string {
    const src = typeof value === 'string' ? value.trim() : ''
    if (src && !/[\u0000-\u001f\u007f]/.test(src)) {
        try {
            const { protocol } = new URL(src, baseUrl)
            if (protocol === 'http:' || protocol === 'https:') return src
        } catch {
            // Fall through to the same message for unsupported and malformed URLs.
        }
    }
    throw new Error('上传服务未返回有效的图片地址。')
}

export function useImageUpload(editor: Editor | null, editable: boolean, onUpload?: FileUploadHandler): ImageUploadControls {
    const inputRef = useRef<HTMLInputElement>(null)
    const pickerTarget = useRef<{ editor: Editor; target: ImageUploadTarget } | null>(null)
    const pendingUpload = useRef<AbortController | null>(null)
    const [status, setStatus] = useState<string | null>(null)
    const enabled = editable && Boolean(onUpload)

    useLayoutEffect(() => {
        setStatus(null)
        return () => {
            pickerTarget.current = null
            pendingUpload.current?.abort()
        }
    }, [editor, enabled])

    function openImagePicker(target: ImageUploadTarget) {
        if (!enabled || !inputRef.current || !editor?.isEditable || editor.isDestroyed || pendingUpload.current) return

        pickerTarget.current = { editor, target }
        inputRef.current.click()
    }

    async function uploadImages(files: File[], target: ImageUploadTarget) {
        if (!enabled || !onUpload || !editor?.isEditable || editor.isDestroyed || !files.length || pendingUpload.current) return

        if (target.replace && editor.state.doc.nodeAt(target.position) !== target.replace) {
            setStatus(staleImageMessage)
            return
        }

        const controller = new AbortController()
        const { signal } = controller
        const baseUrl = editor.view.dom.ownerDocument.baseURI
        pendingUpload.current = controller
        let position = target.position
        let originalRemoved = false
        const mapPosition: Editor['options']['onTransaction'] = ({ transaction, appendedTransactions }) => {
            for (const applied of [transaction, ...appendedTransactions]) {
                const mapped = applied.mapping.mapResult(position, target.replace ? 1 : -1)
                position = mapped.pos
                originalRemoved ||= mapped.deleted
            }
        }
        const stopTracking = () => {
            editor.off('transaction', mapPosition)
            if (pendingUpload.current === controller) pendingUpload.current = null
        }
        editor.on('transaction', mapPosition)
        signal.addEventListener('abort', stopTracking, { once: true })
        setStatus('正在上传图片…')

        try {
            const uploads = await Promise.allSettled(files.map(async (file) => {
                if (!file.type.startsWith('image/') || file.size === 0) {
                    throw new Error('请选择有效的图片文件。')
                }
                const src = readUploadedImageUrl(await onUpload(file, signal), baseUrl)
                return { type: 'image', attrs: { src, alt: file.name } }
            }))
            if (signal.aborted || editor.isDestroyed || !editor.isEditable) return

            const images = uploads.flatMap((upload) => upload.status === 'fulfilled' ? [upload.value] : [])
            if (target.replace && images.length) {
                const original = editor.state.doc.nodeAt(position)
                if (originalRemoved || original?.type.name !== 'image' || original.attrs.src !== target.replace.attrs.src) {
                    throw new Error(staleImageMessage)
                }
                editor.view.dispatch(editor.state.tr.setNodeAttribute(position, 'src', images[0].attrs.src))
            } else if (images.length) {
                const $position = editor.state.doc.resolve(position)
                const { parent } = $position
                const inCodeBlock = parent.type.spec.code
                const paragraph: JSONContent = { type: 'paragraph', content: images }
                let insertAt: Parameters<Editor['commands']['insertContentAt']>[0] = position
                let content: JSONContent | JSONContent[] = images

                if (inCodeBlock) {
                    // Code blocks accept only text. A blank one can become an image paragraph in place.
                    insertAt = target.fromBlockMenu && !originalRemoved && parent.childCount === 0
                        ? { from: $position.before(), to: $position.after() }
                        : $position.after()
                    content = paragraph
                } else if (!parent.inlineContent) {
                    // At a list boundary, wrap the paragraph in a sibling list item.
                    const wrapping = target.fromBlockMenu
                        ? parent.contentMatchAt($position.index()).findWrapping(editor.schema.nodes.paragraph)
                        : null
                    content = wrapping?.reduceRight<JSONContent>((child, type) => ({ type: type.name, content: [child] }), paragraph) ?? paragraph
                }

                const inserted = editor.commands.insertContentAt(insertAt, content, { updateSelection: false })
                if (!inserted) throw new Error('无法在当前位置插入图片。')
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

    function onFileChange(event: ChangeEvent<HTMLInputElement>) {
        const file = event.currentTarget.files?.[0]
        const picked = pickerTarget.current
        pickerTarget.current = null
        event.currentTarget.value = ''
        if (file && picked && picked.editor === editor) void uploadImages([file], picked.target)
    }

    function onImageFiles(files: File[], position: number) {
        void uploadImages(files, { position })
    }

    function onInsertImage(position: number) {
        openImagePicker({ position, fromBlockMenu: true })
    }

    function onReplaceImage(position: number) {
        if (!editor || editor.isDestroyed) return
        const image = editor.state.doc.nodeAt(position)
        if (image?.type.name === 'image') openImagePicker({ position, replace: image })
    }

    return { inputRef, onFileChange, onImageFiles, onInsertImage, onReplaceImage, status: enabled ? status : null }
}
