import type { Editor } from '@tiptap/react'
import type { ReactElement, ReactNode } from 'react'
import type { EditorTheme } from '../../components/editor'
import type { CustomBlockAttributes } from './attributes.ts'
import { createBlockSyntax, type BlockSyntax, type BlockValue, type ContainerSyntax, type SingleLineSyntax } from './syntax.ts'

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

type BlockOptions = {
    label: string
    icon?: ReactNode
    /** Initialize attributes on explicit insertion only. Return null to cancel. */
    create?: () => BlockValue | null
    /** Replace all attributes of a new copy. Return undefined to keep the original attributes. */
    onDuplicate?: (attrs: CustomBlockAttributes) => CustomBlockAttributes | undefined
}

type SingleLineBlock = BlockOptions & SingleLineSyntax & {
    render: (props: CustomBlockRenderProps) => ReactNode
    focusOnInsert?: (root: HTMLElement) => void
}

/** The editor owns the body and saves it between :::name{...} and ::: lines. */
type MarkdownContainer = BlockOptions & ContainerSyntax & {
    /** Optional React shell. Keep controls outside children and set contentEditable={false} on them. */
    render?: (props: CustomContainerRenderProps) => ReactNode
    /** Optional plain-text heading. The menu always uses label. */
    getTitle?: (block: { name: string; attrs: CustomBlockAttributes }) => string
}

export type CustomBlockDefinition = SingleLineBlock | MarkdownContainer

export function isCustomBlockType(type?: string): boolean {
    return type === 'customBlock' || type === 'customContainer'
}

export type CustomBlockRegistry = BlockSyntax<SingleLineBlock, MarkdownContainer> & {
    updateCallbacks: (definitions: readonly CustomBlockDefinition[]) => void
}

export function createCustomBlockRegistry(definitions: readonly CustomBlockDefinition[]): CustomBlockRegistry {
    const syntax = createBlockSyntax<SingleLineBlock, MarkdownContainer>(definitions)
    return {
        ...syntax,
        // Keep syntax and registration order fixed for an editor's lifetime.
        updateCallbacks(current) {
            for (const definition of current) {
                const { name, create, onDuplicate } = definition
                if (definition.content === 'markdown') {
                    const container = syntax.containers.get(name)
                    if (container) Object.assign(container, { create, onDuplicate })
                } else {
                    const line = syntax.get(name)
                    if (line) Object.assign(line, { create, onDuplicate, focusOnInsert: definition.focusOnInsert })
                }
            }
        },
    }
}

export function getCustomBlockRegistry(editor: Editor): CustomBlockRegistry | undefined {
    const storage = editor.storage as { customBlock?: { registry: CustomBlockRegistry } }
    return storage.customBlock?.registry
}
