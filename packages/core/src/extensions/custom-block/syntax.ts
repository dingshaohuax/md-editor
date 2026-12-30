import { isCalloutKind } from '../markdown-container.ts'
import { readBlockOpening, serializeBlockOpening, validBlockAttributes, type CustomBlockAttributes, type CustomBlockRef } from './attributes.ts'

/** A string is shorthand for { id: value }. */
export type BlockValue = string | CustomBlockAttributes

/** Omit both callbacks to use the built-in :::name{#id key="value"} syntax. */
export type SingleLineSyntax = { name: string; content?: never } & ({ parse?: never; serialize?: never } | {
    /** Match one complete line. Return {} for a block without attributes or null for no match. */
    parse: (line: string) => BlockValue | null
    /** Return a single line that parses back to the same type and attributes. */
    serialize: (id: string | undefined, attrs: CustomBlockAttributes) => string
})
export type ContainerSyntax = { name: string; content: 'markdown' }

/** Only the syntax is required to recognize a registered top-level block. */
export type MarkdownBlockDefinition = SingleLineSyntax | ContainerSyntax

export type BlockSyntax<Line extends SingleLineSyntax = SingleLineSyntax, Container extends ContainerSyntax = ContainerSyntax> = {
    containers: ReadonlyMap<string, Container>
    parse: (line: string) => CustomBlockRef | null
    serialize: (ref: CustomBlockRef) => string | null
    get: (kind: string) => Line | undefined
}

function singleLine(value: unknown): value is string {
    return typeof value === 'string' && !!value.trim() && !/[\0\r\n]/.test(value)
}

export function blockAttributes(value: BlockValue | null): CustomBlockAttributes | null {
    const attrs = typeof value === 'string' ? { id: value } : value
    return validBlockAttributes(attrs) ? { ...attrs } : null
}

export function validateBlockName(name: string): void {
    if (!singleLine(name) || !/^[a-zA-Z][\w-]*$/.test(name) || name === 'tabs' || isCalloutKind(name)) {
        throw new Error(`Invalid or reserved custom block name: "${name}"`)
    }
}

export function createBlockSyntax<Line extends SingleLineSyntax, Container extends ContainerSyntax>(
    definitions: readonly (Line | Container)[],
): BlockSyntax<Line, Container> {
    const types = new Map<string, Line>()
    const containers = new Map<string, Container>()
    let hasCustomSyntax = false
    for (const definition of definitions) {
        const { name } = definition
        validateBlockName(name)
        if (types.has(name) || containers.has(name)) {
            throw new Error(`Invalid or duplicate custom block name: "${name}"`)
        }
        if (definition.content === 'markdown') containers.set(name, { ...definition })
        else {
            if (!!definition.parse !== !!definition.serialize) {
                throw new Error(`Custom block "${name}" must provide parse and serialize together`)
            }
            if (definition.parse) hasCustomSyntax = true
            types.set(name, { ...definition })
        }
    }

    function match(line: string): CustomBlockRef | null {
        if (!types.size || !singleLine(line) || /^(?: {4}| {0,3}[\t\\])/.test(line)) return null
        const standard = readBlockOpening(line, types)?.attrs ?? null
        if (!hasCustomSyntax) return standard
        // Custom parsers may claim the same line. Keep registration order authoritative.
        for (const [kind, type] of types) {
            if (!type.parse) {
                if (standard?.kind === kind) return standard
                continue
            }
            const attributes = blockAttributes(type.parse(line))
            if (attributes) return { kind, attributes }
        }
        return null
    }

    function serialize({ kind, attributes }: CustomBlockRef): string | null {
        const type = types.get(kind)
        if (!type || !validBlockAttributes(attributes)) return null
        const line = type.serialize ? type.serialize(attributes.id, attributes) : serializeBlockOpening(kind, attributes)
        if (!hasCustomSyntax) return line
        if (!singleLine(line)) return null
        const ref = match(line)
        if (ref?.kind !== kind || Object.keys(ref.attributes).length !== Object.keys(attributes).length) return null
        return Object.entries(attributes).every(([key, value]) => ref.attributes[key] === value) ? line : null
    }

    function parse(line: string): CustomBlockRef | null {
        const ref = match(line)
        if (ref && hasCustomSyntax && serialize(ref) === null) return null
        return ref
    }

    return { containers, parse, serialize, get: kind => types.get(kind) }
}
