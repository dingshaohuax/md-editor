import { decodeHtmlEntities, fromString } from '@tiptap/react'
import { readHtmlAttribute } from './html-attribute.ts'
import { matchSizedImage } from './media-markdown.ts'
import { readMediaWidth } from './media-width.ts'

export function tokenizeSizedImage(source: string) {
    const opening = matchSizedImage(source, decodeHtmlEntities)
    if (!opening) return

    const { raw, attributes, src, rawWidth } = opening
    const width = readMediaWidth(rawWidth)
    return {
        type: 'image',
        raw,
        href: src,
        text: readHtmlAttribute(attributes, 'alt', decodeHtmlEntities) ?? undefined,
        title: readHtmlAttribute(attributes, 'title', decodeHtmlEntities),
        width,
        height: typeof width === 'string' ? null : fromString(readHtmlAttribute(attributes, 'height', decodeHtmlEntities)),
    }
}
