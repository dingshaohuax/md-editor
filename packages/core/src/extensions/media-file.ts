import type { UploadKind } from './upload-placeholder.ts'

export const mediaFileExtensions = {
    audio: ['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.oga', '.opus', '.flac', '.weba'],
    video: ['.mp4', '.webm', '.ogv', '.mov', '.m4v', '.mkv'],
}

export function getMediaFileError(kind: UploadKind, file: File): string | null {
    if (kind === 'image') return file.type.startsWith('image/') && file.size > 0 ? null : '请选择有效的图片文件。'

    const hasGenericType = !file.type || file.type === 'application/octet-stream' || file.type === 'application/ogg'
    const filename = file.name.toLowerCase()
    const matchesExtension = mediaFileExtensions[kind].some(extension => filename.endsWith(extension))
    if (file.size && (file.type.startsWith(`${kind}/`) || (hasGenericType && matchesExtension))) return null

    return `请选择有效的${kind === 'audio' ? '音频' : '视频'}文件。`
}
