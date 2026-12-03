import { ReactRenderer } from '@tiptap/react'
import CodeCopyButton from './code-copy-button'
import MarkdownDiagram from './diagram'

const EditableDiagram = MarkdownDiagram.extend({
    addNodeView() {
        const createNodeView = this.parent?.()
        if (!createNodeView) return null

        return (props) => {
            const nodeView = createNodeView(props)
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

            const editButton = dom.ownerDocument.createElement('button')
            editButton.type = 'button'
            editButton.className = 'md-editor-diagram-edit'
            editButton.textContent = '编辑源码'
            editButton.addEventListener('click', () => preview.click())

            let currentNode = props.node
            const copyRenderer = new ReactRenderer(CodeCopyButton, {
                editor: props.editor,
                props: { label: '复制 Mermaid 源码', readCode: () => String(currentNode.attrs.code ?? '') },
            })
            toolbar.append(editButton, copyRenderer.element)
            dom.append(toolbar)

            const commitSource = (event: Event) => {
                if (textarea.value === currentNode.attrs.code || !dom.classList.contains('vizel-diagram-editing')) return

                const { editor, getPos, view } = props
                const position = getPos()
                if (!editor.isEditable || position === undefined || view.state.doc.nodeAt(position) !== currentNode) {
                    textarea.value = currentNode.attrs.code
                    return
                }

                // Vizel 2.0.2 saves through the current selection. This textarea belongs to a specific node.
                event.stopImmediatePropagation()
                view.dispatch(view.state.tr.setNodeMarkup(position, undefined, { ...currentNode.attrs, code: textarea.value }))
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
                    if (nextNode.type !== currentNode.type || nextNode.attrs.code !== currentNode.attrs.code) return false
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
                    copyRenderer.destroy()
                    nodeView.destroy?.()
                },
            }
        }
    },
})

export default EditableDiagram
