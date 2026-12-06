import { useRef, useState } from 'react'
import EditorDialog from '../editor-dialog'
import MediaSourceFields from '../media-source-fields'

type Props = {
    initialUrl?: string
    onUpload?: (file: File) => string | null
    onSubmit: (url: string) => string | null
    onClose: () => void
}

export default function ImageDialog({ initialUrl, onUpload, onSubmit, onClose }: Props) {
    const urlRef = useRef<HTMLTextAreaElement>(null)
    const [uploadError, setUploadError] = useState<string | null>(null)
    const [linkError, setLinkError] = useState<string | null>(null)
    const replacing = initialUrl !== undefined
    const insertTitle = onUpload ? '填写图片链接，或上传本地图片' : '填写图片链接'

    function submit() {
        const urlInput = urlRef.current
        if (!urlInput) return

        const error = onSubmit(urlInput.value)
        if (error) {
            setLinkError(error)
            urlInput.focus()
        }
    }

    return (
        <EditorDialog
            initialFocusRef={urlRef}
            className="md-editor-image-dialog"
            title={replacing ? '替换图片' : insertTitle}
            form={{ noValidate: true }}
            confirmLabel={replacing ? '保存' : '插入'}
            onConfirm={submit}
            onDismiss={onClose}
        >
            <MediaSourceFields
                urlRef={urlRef}
                label="图片地址"
                initialUrl={initialUrl}
                placeholder="https://example.com/a.jpg"
                linkError={linkError}
                onLinkChange={() => setLinkError(null)}
                accept="image/*"
                onFileSelect={onUpload ? file => setUploadError(onUpload(file)) : undefined}
                uploadError={uploadError}
            />
        </EditorDialog>
    )
}
