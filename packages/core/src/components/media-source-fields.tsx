import { useId, useRef, type ChangeEvent, type RefObject } from 'react'
import { LuUpload } from 'react-icons/lu'

type Props = {
    urlRef: RefObject<HTMLTextAreaElement | null>
    label: string
    initialUrl?: string
    placeholder: string
    linkError: string | null
    onLinkChange: () => void
    accept: string
    onFileSelect?: (file: File, baseUrl: string) => void | Promise<void>
    uploadError: string | null
    uploadingLabel?: string
}

export default function MediaSourceFields({
    urlRef, label, initialUrl, placeholder, linkError, onLinkChange, accept, onFileSelect, uploadError, uploadingLabel,
}: Props) {
    const fileRef = useRef<HTMLInputElement>(null)
    const linkErrorId = useId()
    const uploading = Boolean(uploadingLabel)

    function selectFile(event: ChangeEvent<HTMLInputElement>) {
        const input = event.currentTarget
        const file = input.files?.[0]
        input.value = ''
        if (file) void onFileSelect?.(file, input.ownerDocument.baseURI)
    }

    return (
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
                readOnly={uploading}
                aria-label={label}
                aria-invalid={linkError ? true : undefined}
                aria-describedby={linkError ? linkErrorId : undefined}
                onChange={onLinkChange}
                onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    event.currentTarget.form?.requestSubmit()
                }}
            />
            {linkError && <p id={linkErrorId} className="md-editor-image-dialog-error" role="alert">{linkError}</p>}
            {onFileSelect && (
                <>
                    <input ref={fileRef} type="file" accept={accept} hidden onChange={selectFile} />
                    <button
                        type="button"
                        className="md-editor-dialog-button md-editor-image-dialog-choose"
                        disabled={uploading}
                        onClick={() => fileRef.current?.click()}
                    >
                        <LuUpload aria-hidden="true" />
                        上传
                    </button>
                </>
            )}
            {uploadingLabel && <span className="md-editor-dialog-status" role="status">{uploadingLabel}</span>}
            {uploadError && <p className="md-editor-image-dialog-error" role="alert">{uploadError}</p>}
        </div>
    )
}
