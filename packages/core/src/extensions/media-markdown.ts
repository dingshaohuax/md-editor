import { readHtmlAttribute, type DecodeEntities } from './html-attribute.ts'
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

export function tokenizeMedia(source: string, kind?: MediaKind, decode?: DecodeEntities) {
    const match = mediaElement.exec(source)
    if (!match) return

    const [, tag, attributes, children] = match
    const type = tag.toLowerCase() as MediaKind
    if (kind && type !== kind) return

    let src = readMediaUrl(readHtmlAttribute(attributes, 'src', decode))
    if (!src) {
        for (const [, name, childAttributes] of children.matchAll(childTag)) {
            if (name?.toLowerCase() !== 'source') continue
            src = readMediaUrl(readHtmlAttribute(childAttributes, 'src', decode))
            if (src) break
        }
    }
    if (src) return { type, raw: match[0], src, width: readMediaWidth(readHtmlAttribute(attributes, 'width', decode)) }
}

export function matchSizedImage(source: string, decode?: DecodeEntities) {
    const opening = /^<img(?=\s)((?:[^"'<>]|"[^"]*"|'[^']*')+)>/i.exec(source)
    if (!opening) return
    const [raw, attributes] = opening
    const src = readHtmlAttribute(attributes, 'src', decode)
    const rawWidth = readHtmlAttribute(attributes, 'width', decode)
    if (src === null || src.startsWith('data:') || rawWidth === null) return
    return { raw, attributes, src, rawWidth }
}

// Keep inline media in its paragraph so Marked's HTML block cannot swallow subsequent lines.
export function mediaHtml(source: string, decode?: DecodeEntities): false | undefined {
    const content = source.replace(/^ {0,3}/, '')
    const image = matchSizedImage(content, decode)
    if (image && /^(?: {2,}|\\)\n/.test(content.slice(image.raw.length))) return
    if (tokenizeMedia(content, undefined, decode)) return
    return false
}
