export type CustomBlockAttributes = Readonly<Record<string, string>>

export function validContainerAttributes(value: unknown): value is CustomBlockAttributes {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false
    return Object.entries(value).every(([key, item]) =>
        /^[A-Za-z][\w-]*$/.test(key) && typeof item === 'string' && !/[\0\r\n]/.test(item))
}

// Consume the entire list. Skipping an invalid pair would silently drop data on save.
export function parseContainerAttributes(source: string): CustomBlockAttributes | null {
    if (/[\0\r\n]/.test(source)) return null
    const text = source.trim()
    const token = /(?:#([\w-]+)|([A-Za-z][\w-]*)[ \t]*=[ \t]*"((?:[^"\\]|\\["\\])*)")(?:[ \t]+|$)/y
    const attributes: Record<string, string> = {}
    while (token.lastIndex < text.length) {
        const match = token.exec(text)
        if (!match) return null
        const [, id, name, value] = match
        const key = name ?? 'id'
        if (Object.hasOwn(attributes, key)) return null
        attributes[key] = id ?? value.replace(/\\(["\\])/g, '$1')
    }
    return attributes
}

export function serializeContainerAttributes(attributes: CustomBlockAttributes): string {
    return Object.entries(attributes).map(([key, value]) =>
        key + '="' + value.replace(/["\\]/g, '\\$&') + '"').join(' ')
}
