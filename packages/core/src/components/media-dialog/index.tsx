import { useLayoutEffect, useRef, useState } from 'react'
import { readMediaUrl, type MediaKind } from '../../extensions/media'
import type { FileUploadHandler } from '../../hooks/use-image-upload'
import EditorDialog from '../editor-dialog'
import MediaSourceFields from '../media-source-fields'

type Props = {
    kind: MediaKind
    initialUrl?: string
    onUpload?: FileUploadHandler
    onSubmit: (url: string) => string | null
    onClose: () => void
}

const mediaFileExtensions = {
    audio: ['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.oga', '.opus', '.flac', '.weba'],
    video: ['.mp4', '.webm', '.ogv', '.mov', '.m4v', '.mkv'],
}

export default function MediaDialog({ kind, initialUrl, onUpload, onSubmit, onClose }: Props) {
    const urlRef = useRef<HTMLTextAreaElement>(null)
    const pendingUpload = useRef<AbortController | null>(null)
    const [uploading, setUploading] = useState(false)
    const [uploadError, setUploadError] = useState<string | null>(null)
    const [linkError, setLinkError] = useState<string | null>(null)
    const label = kind === 'audio' ? '音频' : '视频'
    const replacing = initialUrl !== undefined
    const insertTitle = onUpload ? `填写${label}链接，或上传本地${label}` : `填写${label}链接`
    const extensions = mediaFileExtensions[kind]

    useLayoutEffect(() => () => pendingUpload.current?.abort(), [])

    function dismiss() {
        pendingUpload.current?.abort()
        onClose()
    }

    function submit() {
        const input = urlRef.current
        if (!input || pendingUpload.current) return

        const error = onSubmit(input.value)
        if (error) {
            setLinkError(error)
            input.focus()
        }
    }

    async function upload(file: File, baseUrl: string) {
        if (!onUpload || pendingUpload.current) return

        const hasGenericType = !file.type || file.type === 'application/octet-stream' || file.type === 'application/ogg'
        const filename = file.name.toLowerCase()
        const matchesExtension = extensions.some((extension) => filename.endsWith(extension))
        if (!file.size || !(file.type.startsWith(`${kind}/`) || (hasGenericType && matchesExtension))) {
            setUploadError(`请选择有效的${label}文件。`)
            return
        }

        const controller = new AbortController()
        const { signal } = controller
        pendingUpload.current = controller
        setUploadError(null)
        setUploading(true)

        try {
            const src = readMediaUrl(await onUpload(file, signal), baseUrl)
            if (signal.aborted) return
            if (!src) throw new Error(`上传服务未返回有效的${label}地址。`)

            const error = onSubmit(src)
            if (error) {
                if (urlRef.current) urlRef.current.value = src
                setLinkError(error)
                urlRef.current?.focus()
            }
        } catch (error) {
            if (!signal.aborted) setUploadError(error instanceof Error && error.message ? error.message : `${label}上传失败，请重试。`)
        } finally {
            pendingUpload.current = null
            if (!signal.aborted) setUploading(false)
        }
    }

    return (
        <EditorDialog
            initialFocusRef={urlRef}
            className="md-editor-image-dialog"
            title={replacing ? `替换${label}` : insertTitle}
            form={{ noValidate: true }}
            confirmLabel={replacing ? '保存' : '插入'}
            confirmDisabled={uploading}
            onConfirm={submit}
            onDismiss={dismiss}
        >
            <MediaSourceFields
                urlRef={urlRef}
                label={`${label}地址`}
                initialUrl={initialUrl}
                placeholder={kind === 'audio' ? 'https://example.com/a.mp3' : 'https://example.com/a.mp4'}
                linkError={linkError}
                onLinkChange={() => setLinkError(null)}
                accept={[`${kind}/*`, ...extensions].join(',')}
                onFileSelect={onUpload ? upload : undefined}
                uploadError={uploadError}
                uploadingLabel={uploading ? `正在上传${label}…` : undefined}
            />
        </EditorDialog>
    )
}
