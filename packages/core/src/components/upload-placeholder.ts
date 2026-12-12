import type { PendingUpload } from '../extensions/upload-placeholder.ts'

const fileLabels = { image: '图片', audio: '音频', video: '视频', files: '文件' }

export function createUploadPlaceholder(ownerDocument: Document, upload: PendingUpload): HTMLElement {
    const { id, kind, files, cancel } = upload
    const placeholder = ownerDocument.createElement('span')
    placeholder.className = 'md-editor-upload-placeholder'
    placeholder.dataset.uploadId = String(id)
    placeholder.contentEditable = 'false'

    const caption = ownerDocument.createElement('span')
    caption.className = 'md-editor-upload-caption'
    caption.setAttribute('role', 'status')
    const quantity = files.length > 1 ? ` ${files.length} ${kind === 'image' ? '张' : '个'}` : ''
    caption.textContent = `正在上传${quantity}${fileLabels[kind]}…`
    if (files.length === 1 && files[0].name) {
        const filename = ownerDocument.createElement('span')
        filename.className = 'md-editor-upload-filename'
        filename.textContent = files[0].name
        filename.title = files[0].name
        caption.append(filename)
    }

    const button = ownerDocument.createElement('button')
    button.type = 'button'
    button.className = 'md-editor-upload-cancel'
    button.textContent = '取消上传'
    button.addEventListener('mousedown', event => {
        event.preventDefault()
        event.stopPropagation()
    })
    button.addEventListener('click', event => {
        event.stopPropagation()
        cancel()
    })
    placeholder.append(caption, button)
    return placeholder
}
