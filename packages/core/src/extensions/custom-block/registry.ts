import type { Editor } from '@tiptap/react'
import type { ReactElement, ReactNode } from 'react'
import type { EditorTheme } from '../../components/editor'
import { isCalloutKind } from '../callout.ts'
import type { CustomBlockAttributes } from './attributes.ts'

type BlockControls = {
    editable: boolean
    theme: EditorTheme
    /** Removes this occurrence only, even when called after a confirmation dialog. */
    remove: () => boolean
}

export type CustomBlockRenderProps = BlockControls & { id: string }

export type CustomContainerRenderProps = BlockControls & {
    attrs: CustomBlockAttributes
    /** Render exactly once. The editor owns this element's editable Markdown body. */
    children: ReactElement
    /** Merge string attributes into this occurrence in one undoable edit. */
    updateAttributes: (patch: CustomBlockAttributes) => boolean
}

type BlockMenuItem = {
    name: string
    label: string
    icon?: ReactNode
}

type ReferenceBlock = BlockMenuItem & {
    content?: never
    /** Disallow repeated references to the same ID for this type. */
    unique?: boolean
    /** Match a complete line, without its line ending. */
    parse: (line: string) => string | null
    /** Return a single canonical line that parses back to the same type and ID. */
    serialize: (id: string) => string
    /** Called only on explicit insertion. Return null to cancel. */
    create: () => string | null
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

export type CustomBlockDefinition = ReferenceBlock | MarkdownContainer

export function isCustomBlockType(type?: string): boolean {
    return type === 'customBlock' || type === 'customContainer'
}

export type CustomBlockRef = { kind: string; id: string }
export type CustomBlockRegistry = {
    containers: ReadonlyMap<string, MarkdownContainer>
    parse: (line: string) => CustomBlockRef | null
    serialize: (ref: CustomBlockRef) => string | null
    get: (kind: string) => ReferenceBlock | undefined
    updateCallbacks: (definitions: readonly CustomBlockDefinition[]) => void
}

function singleLine(value: unknown): value is string {
    return typeof value === 'string' && !!value.trim() && !/[\0\r\n]/.test(value)
}

export function createCustomBlockRegistry(definitions: readonly CustomBlockDefinition[]): CustomBlockRegistry {
    const types = new Map<string, ReferenceBlock>()
    const containers = new Map<string, MarkdownContainer>()
    for (const definition of definitions) {
        const { name } = definition
        if (!singleLine(name) || types.has(name) || containers.has(name)) {
            throw new Error(`Invalid or duplicate custom block name: "${name}"`)
        }
        if (definition.content === 'markdown') {
            if (!/^[a-zA-Z][\w-]*$/.test(name) || name === 'tabs' || isCalloutKind(name)) {
                throw new Error(`Invalid or reserved Markdown container name: "${name}"`)
            }
            containers.set(name, { ...definition })
        } else types.set(name, { ...definition })
    }

    function match(line: string): CustomBlockRef | null {
        if (!singleLine(line) || /^(?: {4}| {0,3}[\t\\])/.test(line)) return null
        for (const [kind, type] of types) {
            const id = type.parse(line)
            if (singleLine(id)) return { kind, id }
        }
        return null
    }

    function serialize({ kind, id }: CustomBlockRef): string | null {
        if (!singleLine(id)) return null
        const line = types.get(kind)?.serialize(id)
        if (!singleLine(line)) return null
        const ref = match(line)
        return ref?.kind === kind && ref.id === id ? line : null
    }

    function parse(line: string): CustomBlockRef | null {
        const ref = match(line)
        return ref && serialize(ref) !== null ? ref : null
    }

    return {
        containers, parse, serialize,
        get: (kind: string) => types.get(kind),
        // Keep syntax, order and uniqueness fixed for an editor's lifetime.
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
