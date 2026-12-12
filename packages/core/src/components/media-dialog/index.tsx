import { useId, useRef, useState, type ChangeEvent } from 'react'
import { LuUpload } from 'react-icons/lu'
import type { UploadKind } from '../../extensions/upload-placeholder'
import { fileLabels, getMediaFileError, mediaFileExtensions } from '../../extensions/media-file'
import EditorDialog from '../editor-dialog'

type Props = {
    kind: UploadKind
    initialUrl?: string
    onUpload?: (file: File) => string | null
    onSubmit: (url: string) => string | null
    onClose: () => void
}

const sources = {
    image: { placeholder: 'https://example.com/a.jpg', accept: 'image/*' },
    audio: { placeholder: 'https://example.com/a.mp3', accept: ['audio/*', ...mediaFileExtensions.audio].join(',') },
    video: { placeholder: 'https://example.com/a.mp4', accept: ['video/*', ...mediaFileExtensions.video].join(',') },
    attachment: { placeholder: 'https://example.com/file.pdf', accept: undefined },
}

export default function MediaDialog({ kind, initialUrl, onUpload, onSubmit, onClose }: Props) {
    const urlRef = useRef<HTMLTextAreaElement>(null)
    const [uploadError, setUploadError] = useState<string | null>(null)
    const [linkError, setLinkError] = useState<string | null>(null)
    const label = fileLabels[kind]
    const { placeholder, accept } = sources[kind]
    const replacing = initialUrl !== undefined
    const insertTitle = onUpload ? `填写${label}链接，或上传本地${label}` : `填写${label}链接`

    const fileRef = useRef<HTMLInputElement>(null)
    const linkErrorId = useId()

    function selectFile(event: ChangeEvent<HTMLInputElement>) {
        const input = event.currentTarget
        const file = input.files?.[0]
        input.value = ''
        if (file && onUpload) setUploadError(getMediaFileError(kind, file) ?? onUpload(file))
    }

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
            <div className="md-editor-image-dialog-source">
                <textarea
                    ref={urlRef}
                    rows={2}
                    wrap="soft"
                    inputMode="url"
                    enterKeyHint="done"
                    autoComplete="off"
                    spellCheck={false}
                    defaultValue={initialUrl}
                    placeholder={placeholder}
                    required
                    aria-label={`${label}地址`}
                    aria-invalid={linkError ? true : undefined}
                    aria-describedby={linkError ? linkErrorId : undefined}
                    onChange={() => setLinkError(null)}
                    onKeyDown={(event) => {
                        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                        event.preventDefault()
                        event.currentTarget.form?.requestSubmit()
                    }}
                />
                {linkError && <p id={linkErrorId} className="md-editor-image-dialog-error" role="alert">{linkError}</p>}
                {onUpload && (
                    <>
                        <input ref={fileRef} type="file" accept={accept} hidden onChange={selectFile} />
                        <button
                            type="button"
                            className="md-editor-dialog-button md-editor-image-dialog-choose"
                            onClick={() => fileRef.current?.click()}
                        >
                            <LuUpload aria-hidden="true" />
                            上传
                        </button>
                    </>
                )}
                {uploadError && <p className="md-editor-image-dialog-error" role="alert">{uploadError}</p>}
            </div>
        </EditorDialog>
    )
}
