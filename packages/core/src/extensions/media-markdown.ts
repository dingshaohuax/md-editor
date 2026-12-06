import { readHtmlAttribute } from './html-attribute.ts'
import { readMediaWidth } from './media-width.ts'

export type MediaKind = 'audio' | 'video'

export function readMediaUrl(value: unknown, baseUrl = 'https://example.invalid/'): string | null {
    const src = typeof value === 'string' ? value.trim() : ''
    if (!src || src.startsWith('#') || /[\u0000-\u001f\u007f]/.test(src)) return null

    try {
        const url = new URL(src, baseUrl)
        return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? src : null
    } catch {
        return null
    }
}

const mediaElement = /^<(audio|video)(?=[\s>])((?:[^"'<>]|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/\1\s*>/i
const childTag = /<!--[\s\S]*?(?:-->|$)|<([a-z][\w:-]*)(?=[\s/>])((?:[^"'<>]|"[^"]*"|'[^']*')*)>/gi

export function tokenizeMedia(source: string, kind?: MediaKind) {
    const match = mediaElement.exec(source)
    if (!match) return

    const [, tag, attributes, children] = match
    const type = tag.toLowerCase() as MediaKind
    if (kind && type !== kind) return

    let src = readMediaUrl(readHtmlAttribute(attributes, 'src'))
    if (!src) {
        for (const [, name, childAttributes] of children.matchAll(childTag)) {
            if (name?.toLowerCase() !== 'source') continue
            src = readMediaUrl(readHtmlAttribute(childAttributes, 'src'))
            if (src) break
        }
    }
    if (src) return { type, raw: match[0], src, width: readMediaWidth(readHtmlAttribute(attributes, 'width')) }
}
