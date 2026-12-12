import { NodeSelection } from '@tiptap/pm/state'
import type { NodeView } from '@tiptap/pm/view'
import { ReactRenderer } from '@tiptap/react'
import DiagramToolbar from '../components/diagram-toolbar'
import MarkdownDiagram from './diagram'
import { createDiagramTarget, createMermaidNodeView } from './mermaid-node-view'

// Only the stock Vizel view needs DOM lookups and a preview click to open its editor.
function getVizelSource(dom: HTMLElement, target: ReturnType<typeof createDiagramTarget>, focus: () => void) {
    const textarea = dom.querySelector('textarea')
    const preview = dom.querySelector<HTMLElement>('.vizel-diagram-render')
    if (!textarea || !preview) return
    textarea.placeholder = '输入图表源码…'
    textarea.setAttribute('aria-label', '图表源码')

    // Vizel 2.0.2 saves through the current selection. Target the diagram owning the textarea instead.
    const commit = (event: Event) => {
        const previous = target.readCode()
        if (textarea.value === previous || !dom.classList.contains('vizel-diagram-editing')) return
        if (target.applyCode(previous, textarea.value)) event.stopImmediatePropagation()
        else textarea.value = previous
    }

    textarea.addEventListener('blur', commit, true)
    textarea.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || (!event.metaKey && !event.ctrlKey) || event.isComposing) return
        event.preventDefault()
        commit(event)
        focus()
    }, true)
    return { textarea, preview, label: dom.querySelector('.vizel-diagram-type'), openSource: () => preview.click() }
}

const EditableDiagram = MarkdownDiagram.extend({
    addNodeView() {
        const createNodeView = this.parent?.()
        if (!createNodeView) return null

        return (props) => {
            const diagram = createDiagramTarget(props)
            const mermaidView = props.node.attrs.type === 'mermaid' ? createMermaidNodeView(props, diagram) : undefined
            const nodeView: NodeView = mermaidView ?? createNodeView(props)
            const { dom } = nodeView
            if (!(dom instanceof HTMLElement)) return nodeView

            const source = mermaidView ?? getVizelSource(dom, diagram, () => props.view.focus())
            if (!source) return nodeView
            const { textarea, preview, label, openSource } = source

            const toolbar = dom.ownerDocument.createElement('div')
            toolbar.className = 'md-editor-diagram-toolbar'
            if (label) toolbar.append(label)

            const { editor, view } = props

            const handleDiagramClick = (event: MouseEvent) => {
                const { target } = event
                if (!editor.isEditable || (!mermaidView && target === preview && !event.isTrusted)) return
                if (target !== dom && (!(target instanceof Node) || !preview.contains(target))) return

                // The toolbar opens the source editor explicitly.
                event.stopImmediatePropagation()
                if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
                if (target instanceof Element && target.closest('a[*|href]')) return
                const position = diagram.editablePosition()
                if (position === undefined) return

                // ProseMirror skips mouse-based node selection after a touch.
                event.preventDefault()
                const selection = NodeSelection.create(view.state.doc, position)
                if (!view.state.selection.eq(selection)) {
                    view.dispatch(view.state.tr.setSelection(selection).setMeta('pointer', true))
                }
                if (!view.hasFocus()) view.focus()
            }
            dom.addEventListener('click', handleDiagramClick, true)

            const toolbarRenderer = new ReactRenderer(DiagramToolbar, {
                editor: props.editor,
                className: 'md-editor-diagram-controls',
                props: {
                    readCode: diagram.readCode,
                    applyCode: diagram.applyCode,
                    onThemeChange: mermaidView?.setMermaidTheme,
                    onEditSource: openSource,
                },
            })
            toolbar.append(toolbarRenderer.element)
            dom.append(toolbar)

            const update = nodeView.update?.bind(nodeView)
            return {
                ...nodeView,
                update(nextNode, decorations, innerDecorations) {
                    if (!diagram.update(nextNode, mermaidView?.readDraft())) return false
                    return update?.(nextNode, decorations, innerDecorations) ?? true
                },
                selectNode() {
                    if (props.editor.isEditable) nodeView.selectNode?.()
                },
                stopEvent: (event) => event.target === textarea ||
                    (event.target instanceof Node && toolbar.contains(event.target)) ||
                    (!props.editor.isEditable && event.type === 'mousedown'),
                destroy() {
                    dom.removeEventListener('click', handleDiagramClick, true)
                    toolbarRenderer.destroy()
                    nodeView.destroy?.()
                },
            }
        }
    },
})

export default EditableDiagram
