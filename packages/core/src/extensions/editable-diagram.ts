import { NodeSelection } from '@tiptap/pm/state'
import type { NodeView } from '@tiptap/pm/view'
import { ReactRenderer } from '@tiptap/react'
import DiagramToolbar from '../components/diagram-toolbar'
import MarkdownDiagram from './diagram'
import { createMermaidNodeView } from './mermaid-node-view'

const EditableDiagram = MarkdownDiagram.extend({
    addNodeView() {
        const createNodeView = this.parent?.()
        if (!createNodeView) return null

        return (props) => {
            const mermaidView = props.node.attrs.type === 'mermaid' ? createMermaidNodeView(props) : undefined
            const nodeView: NodeView = mermaidView ?? createNodeView(props)
            const { dom } = nodeView
            if (!(dom instanceof HTMLElement)) return nodeView

            const textarea = dom.querySelector('textarea')
            const preview = dom.querySelector<HTMLElement>('.vizel-diagram-render')
            if (!textarea || !preview) return nodeView

            textarea.placeholder = '输入 Mermaid 源码…'
            textarea.setAttribute('aria-label', 'Mermaid 源码')

            const toolbar = dom.ownerDocument.createElement('div')
            toolbar.className = 'md-editor-diagram-toolbar'
            const typeLabel = dom.querySelector('.vizel-diagram-type')
            if (typeLabel) toolbar.append(typeLabel)

            let currentNode = props.node
            const { editor, getPos, view } = props
            let openingSource = false
            const readCode = () => String(currentNode.attrs.code ?? '')
            const editablePosition = () => {
                const position = getPos()
                return editor.isEditable && position !== undefined && view.state.doc.nodeAt(position) === currentNode ? position : undefined
            }

            const handleDiagramClick = (event: MouseEvent) => {
                if (!editor.isEditable || openingSource) return
                const { target } = event
                if (target !== dom && (!(target instanceof Node) || !preview.contains(target))) return

                // The toolbar opens the source editor explicitly.
                event.stopImmediatePropagation()
                if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
                if (target instanceof Element && target.closest('a[*|href]')) return
                const position = editablePosition()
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

            const writeCode = (position: number, code: string) => {
                view.dispatch(view.state.tr.setNodeMarkup(position, undefined, { ...currentNode.attrs, code }))
            }
            const toolbarRenderer = new ReactRenderer(DiagramToolbar, {
                editor: props.editor,
                className: 'md-editor-diagram-controls',
                props: {
                    readCode,
                    onThemeChange: mermaidView?.setMermaidTheme,
                    onEditSource() {
                        openingSource = true
                        try {
                            preview.click()
                        } finally {
                            openingSource = false
                        }
                    },
                    applyCode(previous: string, next: string) {
                        const position = editablePosition()
                        if (position === undefined || previous !== readCode()) return false
                        if (next !== previous) writeCode(position, next)
                        return true
                    },
                },
            })
            toolbar.append(toolbarRenderer.element)
            dom.append(toolbar)

            const commitSource = (event: Event) => {
                if (textarea.value === currentNode.attrs.code || !dom.classList.contains('vizel-diagram-editing')) return

                const position = editablePosition()
                if (position === undefined) {
                    textarea.value = currentNode.attrs.code
                    return
                }

                // Vizel 2.0.2 saves through the current selection. This textarea belongs to a specific node.
                event.stopImmediatePropagation()
                writeCode(position, textarea.value)
            }

            textarea.addEventListener('blur', commitSource, true)
            textarea.addEventListener('keydown', (event) => {
                if (event.key !== 'Enter' || (!event.metaKey && !event.ctrlKey) || event.isComposing) return
                event.preventDefault()
                commitSource(event)
                props.view.focus()
            }, true)

            const update = nodeView.update?.bind(nodeView)
            return {
                ...nodeView,
                update(nextNode, decorations, innerDecorations) {
                    // Rebuild the rendered view whenever the source changes, including on undo.
                    if (nextNode.type !== currentNode.type || nextNode.attrs.type !== currentNode.attrs.type ||
                        nextNode.attrs.code !== currentNode.attrs.code) return false
                    currentNode = nextNode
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
