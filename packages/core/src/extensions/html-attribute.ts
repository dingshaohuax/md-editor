const htmlAttributes = /([^\s"'<>/=`]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

export type DecodeEntities = (value: string) => string

// The standalone scanner only needs ASCII URL syntax (e.g. an encoded colon).
// The editor passes its full decoder for attributes that will be rendered.
function decodeUrlSyntax(value: string) {
    return value.replace(/&#(\d{1,7}|x[\da-f]{1,6});/gi, (entity, digits) => {
        const code = Number('0' + digits)
        return code > 0 && code < 128 ? String.fromCharCode(code) : entity
    })
}

export function readHtmlAttribute(attributes: string, attribute: string, decode: DecodeEntities = decodeUrlSyntax): string | null {
    for (const [, name, doubleQuoted, singleQuoted, unquoted] of attributes.matchAll(htmlAttributes)) {
        if (name.toLowerCase() !== attribute) continue

        const value = doubleQuoted ?? singleQuoted ?? unquoted ?? ''
        return decode(value.replace(/&(apos|colon|Tab|NewLine);/g, (entity) => {
            if (entity === '&apos;') return '&#39;'
            if (entity === '&colon;') return '&#58;'
            return entity === '&Tab;' ? '&#9;' : '&#10;'
        }))
    }
    return null
}
