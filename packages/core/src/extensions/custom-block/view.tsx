import { DOMSerializer } from '@tiptap/pm/model'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, useEditorState, type NodeViewProps, type NodeViewRenderer } from '@tiptap/react'
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react'
import { EditorControlsContext } from '../../components/editor-controls'
import { serializeBlockAttributes, type CustomBlockAttributes } from './attributes'
import { removeCustomBlock, updateCustomBlockAttributes } from './commands'
import { createCustomBlock } from './node'
import { createCustomBlockRegistry, type CustomBlockDefinition, type CustomBlockRegistry } from './registry'

export const CustomBlocksContext = createContext<readonly CustomBlockDefinition[] | undefined>(undefined)

function useBlockView({ editor, node, getPos }: NodeViewProps) {
    const definition = useContext(CustomBlocksContext)?.find(block => block.name === node.attrs.kind)
    const controls = useContext(EditorControlsContext)
    // ProseMirror may reuse a view for a new node with equal attrs. Earlier callbacks
    // must remain bound to the original occurrence, even for identical blocks.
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
    const updateAttributes = useCallback((patch: CustomBlockAttributes) => {
        if (!current || !updateCustomBlockAttributes(editor, current, getPos, patch)) return false
        // Allow keyboard undo after a toolbar click without stealing input focus or opening a touch keyboard.
        const doc = editor.view.dom.ownerDocument
        if (doc.activeElement === doc.body && doc.defaultView?.matchMedia('(pointer: fine)').matches) editor.view.focus()
        return true
    }, [editor, current, getPos])
    const editable = controls?.editable ?? editor.isEditable
    const theme = controls?.theme ?? 'light'
    return { definition, props: { editable, theme, remove, attrs: node.attrs.attributes, updateAttributes } }
}

function CustomBlockView(view: NodeViewProps) {
    const { kind } = view.node.attrs
    const { definition, props } = useBlockView(view)
    return (
        <NodeViewWrapper key={kind} data-md-editor-custom-block={kind} contentEditable={false}>
            {definition?.content !== 'markdown' && definition?.render({ ...props, id: props.attrs.id })}
        </NodeViewWrapper>
    )
}

function ContainerView(view: NodeViewProps) {
    const { definition, props } = useBlockView(view)
    const children = <NodeViewContent />
    const shell = definition?.content === 'markdown'
        ? definition.render?.({ ...props, children })
        : null
    return <NodeViewWrapper>{shell ?? children}</NodeViewWrapper>
}

const renderContainer = ReactNodeViewRenderer(ContainerView, {
    className: 'md-editor-custom-container',
    attrs: ({ node }) => ({
        'data-md-editor-container': node.attrs.kind,
        'data-md-editor-container-attrs': serializeBlockAttributes(node.attrs.attributes),
    }),
    update({ oldNode, newNode, updateProps }) {
        if (oldNode.attrs.kind !== newNode.attrs.kind) return false
        if (oldNode !== newNode) updateProps()
        return true
    },
    stopEvent({ event }) {
        const target = event.target as Element | null
        if (target?.nodeType !== 1) return true
        if (target.closest('.md-editor-custom-container-body')) return false
        return !!target.closest('button, a, input, textarea, select, label, [role="button"], [contenteditable="true"]:not(.md-editor-content)')
    },
})

function containerView(containers: CustomBlockRegistry['containers']): NodeViewRenderer | undefined {
    if (![...containers.values()].some(block => block.render)) return
    return props => {
        const { node, view } = props
        // Mixed registrations keep the original DOM for containers without a React shell.
        if (!containers.get(node.attrs.kind)?.render) return DOMSerializer.renderSpec(view.dom.ownerDocument, node.type.spec.toDOM!(node))
        const result = renderContainer(props)
        result.contentDOM?.classList.add('md-editor-custom-container-body')
        return result
    }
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
        const extension = createCustomBlock(registry, containerView(registry.containers)).extend({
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
