export type CustomBlockAttributes = Readonly<Record<string, string>>
export type CustomBlockRef = { kind: string; attributes: CustomBlockAttributes }
type BlockOpening = { length: number; width: number; attrs: CustomBlockRef }

export function validBlockAttributes(value: unknown): value is CustomBlockAttributes {
    if (!value || typeof value !== 'object') return false
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) return false
    return Object.entries(value).every(([key, item]) =>
        /^[A-Za-z][\w-]*$/.test(key) && typeof item === 'string' && !/[\0\r\n]/.test(item))
}

// Consume the entire list. Skipping an invalid pair would silently drop data on save.
export function parseBlockAttributes(source: string): CustomBlockAttributes | null {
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

export function serializeBlockAttributes(attributes: CustomBlockAttributes): string {
    return Object.entries(attributes).map(([key, value]) =>
        key + '="' + value.replace(/["\\]/g, '\\$&') + '"').join(' ')
}

export const blockOpening: RegExp = /^ {0,3}(:{3,})[ \t]*([\w-]+)[ \t]*(?:\{([^\r\n]*)\}[ \t]*)?(?:\n|$)/

export function readBlockOpening(source: string, types: ReadonlyMap<string, unknown>): BlockOpening | undefined {
    const match = blockOpening.exec(source)
    if (!match || !types.has(match[2])) return
    const attributes = parseBlockAttributes(match[3] ?? '')
    if (!attributes) return
    return { length: match[0].length, width: match[1].length, attrs: { kind: match[2], attributes } }
}

export function serializeBlockOpening(kind: string, attributes: CustomBlockAttributes, fence = ':::'): string {
    const text = serializeBlockAttributes(attributes)
    return fence + kind + (text ? `{${text}}` : '')
}
