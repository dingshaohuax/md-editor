import { fromString } from '@tiptap/react'
import { readHtmlAttribute } from './html-attribute.ts'
import { readMediaWidth } from './media-width.ts'

export function tokenizeSizedImage(source: string) {
    const opening = /^<img(?=\s)((?:[^"'<>]|"[^"]*"|'[^']*')+)>/i.exec(source)
    if (!opening) return

    const [raw, attributes] = opening
    const src = readHtmlAttribute(attributes, 'src')
    const rawWidth = readHtmlAttribute(attributes, 'width')
    if (src === null || src.startsWith('data:') || rawWidth === null) return

    const width = readMediaWidth(rawWidth)
    return {
        type: 'image',
        raw,
        href: src,
        text: readHtmlAttribute(attributes, 'alt') ?? undefined,
        title: readHtmlAttribute(attributes, 'title'),
        width,
        height: typeof width === 'string' ? null : fromString(readHtmlAttribute(attributes, 'height')),
    }
}
