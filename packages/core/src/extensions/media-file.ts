import { getUploadFileKind, mediaFileExtensions } from '../../../../shared/upload-file.ts'
import type { UploadKind } from './upload-placeholder.ts'

export { getUploadFileKind, mediaFileExtensions }
export const fileLabels = { image: '图片', audio: '音频', video: '视频', attachment: '附件', files: '文件' }

export function getMediaFileError(kind: UploadKind, file: File): string | null {
    if (kind === 'attachment') return file.size ? null : '请选择非空文件。'
    if (file.size && getUploadFileKind(file) === kind) return null
    return `请选择有效的${fileLabels[kind]}文件。`
}
