import { NodeViewWrapper, ReactNodeViewRenderer, useEditorState, type NodeViewProps } from '@tiptap/react'
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react'
import { EditorControlsContext } from '../../components/editor-controls'
import { removeCustomBlock } from './commands'
import { createCustomBlock } from './node'
import { createCustomBlockRegistry, type CustomBlockDefinition } from './registry'

export const CustomBlocksContext = createContext<readonly CustomBlockDefinition[] | undefined>(undefined)

function CustomBlockView({ editor, node, getPos }: NodeViewProps) {
    const { kind, id } = node.attrs
    const definition = useContext(CustomBlocksContext)?.find(block => block.name === kind)
    const controls = useContext(EditorControlsContext)
    // ProseMirror may reuse a view for a new node with equal attrs. Earlier callbacks
    // must keep their original identity, even for repeated references to the same ID.
    const current = useEditorState({
        editor,
        selector: () => {
            if (editor.isDestroyed) return null
            const pos = getPos()
            const { doc } = editor.state
            const actual = pos === undefined || pos < 0 || pos >= doc.content.size ? null : doc.nodeAt(pos)
            return actual?.eq(node) ? actual : null
        },
        equalityFn: Object.is,
    })
    const remove = useCallback(() => !!current && removeCustomBlock(editor, current, getPos), [editor, current, getPos])
    return (
        <NodeViewWrapper key={JSON.stringify([kind, id])} data-md-editor-custom-block={kind} contentEditable={false}>
            {definition?.content !== 'markdown' && definition?.render({
                id, editable: controls?.editable ?? editor.isEditable, theme: controls?.theme ?? 'light', remove,
            })}
        </NodeViewWrapper>
    )
}

function stopEvent({ event }: { event: Event }) {
    const target = event.target as Element | null
    if (target?.nodeType !== 1) return true
    // Leave the frame to the outer handle. The application owns its entire subtree,
    // including editable descendants, IME, copy/paste and file drops.
    if (target.matches('.node-customBlock, [data-md-editor-custom-block]')) return false
    return event.type !== 'mousemove' || !!target.closest('[data-md-editor-custom-block] .md-editor-theme')
}

export function useCustomBlocks(definitions?: readonly CustomBlockDefinition[]) {
    const [initial] = useState(() => {
        if (!definitions?.length) return
        const registry = createCustomBlockRegistry(definitions)
        const extension = createCustomBlock(registry).extend({
            addNodeView: () => ReactNodeViewRenderer(CustomBlockView, { stopEvent }),
        })
        return { registry, definitions, extension }
    })

    const blocks = useMemo(() => initial?.definitions.map(original =>
        definitions?.find(block => block.name === original.name) ?? original
    ), [definitions, initial])
    useLayoutEffect(() => {
        if (initial && blocks) initial.registry.updateCallbacks(blocks)
    }, [blocks, initial])
    return { blocks, extensions: initial ? [initial.extension] : [] }
}
