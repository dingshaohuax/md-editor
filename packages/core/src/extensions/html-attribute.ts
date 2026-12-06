import { decodeHtmlEntities } from '@tiptap/react'

const htmlAttributes = /([^\s"'<>/=`]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

export function readHtmlAttribute(attributes: string, attribute: string): string | null {
    for (const [, name, doubleQuoted, singleQuoted, unquoted] of attributes.matchAll(htmlAttributes)) {
        if (name.toLowerCase() !== attribute) continue

        const value = doubleQuoted ?? singleQuoted ?? unquoted ?? ''
        return decodeHtmlEntities(value.replace(/&(apos|colon|Tab|NewLine);/g, (entity) => {
            if (entity === '&apos;') return '&#39;'
            if (entity === '&colon;') return '&#58;'
            return entity === '&Tab;' ? '&#9;' : '&#10;'
        }))
    }
    return null
}
