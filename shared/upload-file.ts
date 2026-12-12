export const mediaFileExtensions = {
    image: ['.avif', '.bmp', '.gif', '.heic', '.heif', '.ico', '.jpeg', '.jpg', '.png', '.svg', '.tif', '.tiff', '.webp'],
    audio: ['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.oga', '.opus', '.flac', '.weba'],
    video: ['.mp4', '.webm', '.ogv', '.mov', '.m4v', '.mkv'],
}

export function getUploadFileKind(file: { name: string; type: string }): keyof typeof mediaFileExtensions | 'attachment' {
    const mime = file.type.toLowerCase()
    if (mime.startsWith('image/')) return 'image'
    if (mime.startsWith('audio/')) return 'audio'
    if (mime.startsWith('video/')) return 'video'
    if (mime && mime !== 'application/octet-stream' && mime !== 'application/ogg') return 'attachment'

    const name = file.name.toLowerCase()
    if (mediaFileExtensions.image.some(extension => name.endsWith(extension))) return 'image'
    if (mediaFileExtensions.audio.some(extension => name.endsWith(extension))) return 'audio'
    if (mediaFileExtensions.video.some(extension => name.endsWith(extension))) return 'video'
    return 'attachment'
}
