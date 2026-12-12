import { useRef, useState } from 'react'
import type { MediaKind } from '../../extensions/media'
import { getMediaFileError, mediaFileExtensions } from '../../extensions/media-file'
import EditorDialog from '../editor-dialog'
import MediaSourceFields from '../media-source-fields'

type Props = {
    kind: MediaKind
    initialUrl?: string
    onUpload?: (file: File) => string | null
    onSubmit: (url: string) => string | null
    onClose: () => void
}

export default function MediaDialog({ kind, initialUrl, onUpload, onSubmit, onClose }: Props) {
    const urlRef = useRef<HTMLTextAreaElement>(null)
    const [uploadError, setUploadError] = useState<string | null>(null)
    const [linkError, setLinkError] = useState<string | null>(null)
    const label = kind === 'audio' ? '音频' : '视频'
    const replacing = initialUrl !== undefined
    const insertTitle = onUpload ? `填写${label}链接，或上传本地${label}` : `填写${label}链接`

    function submit() {
        const input = urlRef.current
        if (!input) return

        const error = onSubmit(input.value)
        if (error) {
            setLinkError(error)
            input.focus()
        }
    }

    return (
        <EditorDialog
            initialFocusRef={urlRef}
            className="md-editor-image-dialog"
            title={replacing ? `替换${label}` : insertTitle}
            form={{ noValidate: true }}
            confirmLabel={replacing ? '保存' : '插入'}
            onConfirm={submit}
            onDismiss={onClose}
        >
            <MediaSourceFields
                urlRef={urlRef}
                label={`${label}地址`}
                initialUrl={initialUrl}
                placeholder={kind === 'audio' ? 'https://example.com/a.mp3' : 'https://example.com/a.mp4'}
                linkError={linkError}
                onLinkChange={() => setLinkError(null)}
                accept={[`${kind}/*`, ...mediaFileExtensions[kind]].join(',')}
                onFileSelect={onUpload ? file => setUploadError(getMediaFileError(kind, file) ?? onUpload(file)) : undefined}
                uploadError={uploadError}
            />
        </EditorDialog>
    )
}
