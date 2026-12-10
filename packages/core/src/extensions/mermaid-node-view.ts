import type { NodeViewRendererProps } from '@tiptap/react'
import { createMermaidRenderer, type MermaidTheme } from '../mermaid-renderer'

let diagramId = 0

export function createMermaidNodeView({ node, editor, view }: NodeViewRendererProps) {
    const { ownerDocument } = view.dom
    const dom = ownerDocument.createElement('div')
    dom.className = 'vizel-diagram'
    dom.dataset.type = 'diagram'
    dom.dataset.vizelDiagram = ''
    dom.contentEditable = 'false'
    dom.setAttribute('aria-busy', 'true')

    const label = ownerDocument.createElement('div')
    label.className = 'vizel-diagram-type'
    label.textContent = 'Mermaid'

    const preview = ownerDocument.createElement('div')
    preview.className = 'vizel-diagram-render'

    const sourceEditor = ownerDocument.createElement('div')
    sourceEditor.className = 'vizel-diagram-edit-container'
    sourceEditor.style.display = 'none'

    const textarea = ownerDocument.createElement('textarea')
    textarea.className = 'vizel-diagram-textarea'
    textarea.spellcheck = false

    const draftPreview = ownerDocument.createElement('div')
    draftPreview.className = 'vizel-diagram-preview'
    sourceEditor.append(textarea, draftPreview)
    dom.append(label, preview, sourceEditor)

    const code = String(node.attrs.code ?? '')
    const id = ++diagramId
    const renderer = createMermaidRenderer()
    let theme: MermaidTheme | undefined
    let editing = false
    let revision = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    async function render() {
        clearTimeout(timer)
        const currentRevision = ++revision
        if (!theme) return

        const target = editing ? draftPreview : preview
        const source = editing ? textarea.value : code
        dom.setAttribute('aria-busy', 'true')
        try {
            if (!source.trim()) {
                const placeholder = ownerDocument.createElement('div')
                placeholder.className = 'vizel-diagram-placeholder'
                placeholder.textContent = '请输入 Mermaid 源码'
                target.replaceChildren(placeholder)
                return
            }
            renderer.initialize({ theme, fontFamily: 'var(--vizel-font-sans)' })
            const [{ svg }, { default: purify }] = await Promise.all([
                renderer.render(`md-editor-diagram-${id}-${currentRevision}`, source),
                import('dompurify'),
            ])
            if (currentRevision !== revision) return

            target.innerHTML = purify.sanitize(svg, {
                USE_PROFILES: { svg: true, svgFilters: true, html: true },
                ADD_TAGS: ['foreignobject'],
                HTML_INTEGRATION_POINTS: { foreignobject: true },
                FORBID_CONTENTS: ['annotation-xml', 'audio', 'colgroup', 'desc', 'head', 'iframe', 'math', 'mi', 'mn', 'mo',
                    'ms', 'mtext', 'noembed', 'noframes', 'noscript', 'plaintext', 'script', 'style', 'svg', 'template', 'thead',
                    'title', 'video', 'xmp'],
            })
        } catch (error) {
            if (currentRevision !== revision) return
            const message = ownerDocument.createElement('div')
            message.className = 'vizel-diagram-error-display'
            message.textContent = error instanceof Error ? error.message : '预览失败，请检查 Mermaid 源码。'
            target.replaceChildren(message)
        } finally {
            if (currentRevision === revision) dom.removeAttribute('aria-busy')
        }
    }

    function openSource(event: MouseEvent) {
        if (editing || !editor.isEditable) return
        event.preventDefault()
        event.stopPropagation()
        editing = true
        dom.classList.add('vizel-diagram-editing')
        preview.style.display = 'none'
        label.style.display = 'none'
        sourceEditor.style.display = ''
        textarea.value = code
        textarea.focus()
        void render()
    }

    function closeSource() {
        if (!editing) return
        editing = false
        dom.classList.remove('vizel-diagram-editing')
        preview.style.display = ''
        label.style.display = ''
        sourceEditor.style.display = 'none'
        draftPreview.replaceChildren()
        void render()
    }

    preview.addEventListener('click', openSource)
    textarea.addEventListener('blur', ({ relatedTarget }) => {
        if (!(relatedTarget instanceof Node) || !sourceEditor.contains(relatedTarget)) closeSource()
    })
    textarea.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || event.isComposing) return
        event.preventDefault()
        closeSource()
        view.focus()
    })
    textarea.addEventListener('input', () => {
        ++revision
        clearTimeout(timer)
        timer = setTimeout(() => void render(), 300)
    })

    return {
        dom,
        setMermaidTheme(nextTheme: MermaidTheme) {
            if (theme === nextTheme) return
            theme = nextTheme
            void render()
        },
        selectNode() { dom.classList.add('vizel-diagram-selected') },
        deselectNode() { dom.classList.remove('vizel-diagram-selected') },
        destroy() {
            ++revision
            clearTimeout(timer)
        },
    }
}
