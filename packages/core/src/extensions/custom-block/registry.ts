import type { Editor } from '@tiptap/react'
import type { ReactElement, ReactNode } from 'react'
import type { EditorTheme } from '../../components/editor'
import { isCalloutKind } from '../callout.ts'
import { readBlockOpening, serializeBlockOpening, validBlockAttributes, type CustomBlockAttributes, type CustomBlockRef } from './attributes.ts'

type BlockControls = {
    editable: boolean
    theme: EditorTheme
    attrs: CustomBlockAttributes
    /** Merge string attributes into this occurrence in one undoable edit. */
    updateAttributes: (patch: CustomBlockAttributes) => boolean
    /** Removes this occurrence only, even when called after a confirmation dialog. */
    remove: () => boolean
}

/** Convenience alias for attrs.id. A single-line block does not need an ID. */
export type CustomBlockRenderProps = BlockControls & { id?: string }

export type CustomContainerRenderProps = BlockControls & {
    /** Render exactly once. The editor owns this element's editable Markdown body. */
    children: ReactElement
}

type BlockMenuItem = {
    name: string
    label: string
    icon?: ReactNode
}

/** A string is shorthand for { id: value }. */
type BlockValue = string | CustomBlockAttributes

/** Omit both callbacks to use the built-in :::name{#id key="value"} syntax. */
type SingleLineSyntax = { parse?: never; serialize?: never } | {
    /** Match one complete line. Return {} for a block without attributes or null for no match. */
    parse: (line: string) => BlockValue | null
    /** Return a single line that parses back to the same type and attributes. */
    serialize: (id: string | undefined, attrs: CustomBlockAttributes) => string
}

type SingleLineBlock = BlockMenuItem & SingleLineSyntax & {
    content?: never
    /** Initialize attributes when none were supplied on insertion. Return null to cancel. */
    create?: () => BlockValue | null
    render: (props: CustomBlockRenderProps) => ReactNode
    focusOnInsert?: (root: HTMLElement) => void
}

/** The editor owns the body and saves it between :::name{...} and ::: lines. */
type MarkdownContainer = BlockMenuItem & {
    content: 'markdown'
    /** Optional React shell. Keep controls outside children and set contentEditable={false} on them. */
    render?: (props: CustomContainerRenderProps) => ReactNode
    /** Optional plain-text heading. The menu always uses label. */
    getTitle?: (block: { name: string; attrs: CustomBlockAttributes }) => string
}

export type CustomBlockDefinition = SingleLineBlock | MarkdownContainer

export function isCustomBlockType(type?: string): boolean {
    return type === 'customBlock' || type === 'customContainer'
}

export type CustomBlockRegistry = {
    containers: ReadonlyMap<string, MarkdownContainer>
    parse: (line: string) => CustomBlockRef | null
    serialize: (ref: CustomBlockRef) => string | null
    get: (kind: string) => SingleLineBlock | undefined
    updateCallbacks: (definitions: readonly CustomBlockDefinition[]) => void
}

function singleLine(value: unknown): value is string {
    return typeof value === 'string' && !!value.trim() && !/[\0\r\n]/.test(value)
}

export function blockAttributes(value: BlockValue | null): CustomBlockAttributes | null {
    const attrs = typeof value === 'string' ? { id: value } : value
    return validBlockAttributes(attrs) ? { ...attrs } : null
}

export function createCustomBlockRegistry(definitions: readonly CustomBlockDefinition[]): CustomBlockRegistry {
    const types = new Map<string, SingleLineBlock>()
    const containers = new Map<string, MarkdownContainer>()
    let hasCustomSyntax = false
    for (const definition of definitions) {
        const { name } = definition
        if (!singleLine(name) || types.has(name) || containers.has(name)) {
            throw new Error(`Invalid or duplicate custom block name: "${name}"`)
        }
        if (!/^[a-zA-Z][\w-]*$/.test(name) || name === 'tabs' || isCalloutKind(name)) {
            throw new Error(`Invalid or reserved custom block name: "${name}"`)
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

    return {
        containers, parse, serialize,
        get: (kind: string) => types.get(kind),
        // Keep syntax and registration order fixed for an editor's lifetime.
        updateCallbacks(current: readonly CustomBlockDefinition[]) {
            for (const definition of current) {
                if (definition.content === 'markdown') continue
                const { name, create, focusOnInsert } = definition
                const type = types.get(name)
                if (type) Object.assign(type, { create, focusOnInsert })
            }
        },
    }
}

export function getCustomBlockRegistry(editor: Editor): CustomBlockRegistry | undefined {
    const storage = editor.storage as { customBlock?: { registry: CustomBlockRegistry } }
    return storage.customBlock?.registry
}
