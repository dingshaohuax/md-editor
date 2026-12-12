import { getUploadFileKind, mediaFileExtensions } from '../../../../shared/upload-file.ts'
import type { UploadKind } from './upload-placeholder.ts'

export { getUploadFileKind, mediaFileExtensions }

export function getMediaFileError(kind: UploadKind, file: File): string | null {
    if (file.size && getUploadFileKind(file) === kind) return null
    const labels = { image: '图片', audio: '音频', video: '视频' }
    return `请选择有效的${labels[kind]}文件。`
}
