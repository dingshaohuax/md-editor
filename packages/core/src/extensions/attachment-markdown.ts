import { decodeHtmlEntities, encodeHtmlEntities, type MarkdownToken } from '@tiptap/react'
import { readMediaUrl } from './media-markdown.ts'

export const attachmentTitle = 'attachment'

export function readAttachmentSize(value: unknown): number | null {
    if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value)
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

export function readAttachmentLink(link: MarkdownToken) {
    if (link.title !== attachmentTitle || !link.text) return
    const url = readMediaUrl(decodeHtmlEntities(link.href))
    if (!url) return
    return { url, name: decodeHtmlEntities(link.text) }
}

function needsAngleBrackets(href: string): boolean {
    if (/\s/.test(href)) return true
    let depth = 0
    for (const character of href) {
        if (character === '(') depth++
        if (character === ')' && --depth < 0) return true
    }
    return depth !== 0
}

function characterReference(character: string): string {
    return `&#${character.charCodeAt(0)};`
}

export function renderAttachmentLink(attrs: Record<string, unknown>): string {
    const { url, name } = attrs
    // Table serialization collapses whitespace. Keep single spaces readable in names and URLs.
    const label = encodeHtmlEntities(typeof name === 'string' && name ? name : '附件')
        .replace(/[\\[\]*_`~$|]|[^\S ]| (?= )/g, characterReference)
    const href = readMediaUrl(url)
    if (!href) return label
    // Keep query separators readable while protecting literal entities and table cell delimiters.
    const address = href.replace(/&(?=[a-z][a-z0-9]*;|#(?:\d+|x[0-9a-f]+);)|[\\<>|]|[^\S ]| (?= )/gi, characterReference)
    const destination = needsAngleBrackets(href) ? `<${address}>` : address
    return `[${label}](${destination} "${attachmentTitle}")`
}
