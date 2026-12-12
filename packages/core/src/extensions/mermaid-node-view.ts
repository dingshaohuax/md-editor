import { closeHistory } from '@tiptap/pm/history'
import type { NodeViewRendererProps } from '@tiptap/react'
import { createMermaidRenderer, type MermaidTheme } from '../mermaid-renderer.ts'

let diagramId = 0

export function createDiagramTarget({ node, editor, getPos, view }: NodeViewRendererProps) {
    const readCode = () => String(node.attrs.code ?? '')
    const editablePosition = () => {
        if (editor.isDestroyed || !editor.isEditable) return
        const position = getPos()
        const { doc } = view.state
        if (position !== undefined && position >= 0 && position < doc.content.size && doc.nodeAt(position) === node) return position
    }
    return {
        editablePosition,
        readCode,
        applyCode(previous: string, next: string) {
            const position = editablePosition()
            if (position === undefined || previous !== readCode()) return false
            if (next !== previous) view.dispatch(closeHistory(view.state.tr).setNodeAttribute(position, 'code', next))
            return true
        },
        update(next: typeof node, draft?: string) {
            // A save keeps the focused textarea. External changes and undo rebuild the preview.
            if (next.type !== node.type || next.attrs.type !== node.attrs.type ||
                (next.attrs.code !== node.attrs.code && next.attrs.code !== draft)) return false
            node = next
            return true
        },
    }
}

export function createMermaidNodeView({ editor, view }: NodeViewRendererProps, { readCode, applyCode }: ReturnType<typeof createDiagramTarget>) {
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
    textarea.placeholder = '输入 Mermaid 源码…'
    textarea.setAttribute('aria-label', 'Mermaid 源码')

    const draftPreview = ownerDocument.createElement('div')
    draftPreview.className = 'vizel-diagram-preview'
    sourceEditor.append(textarea, draftPreview)
    dom.append(label, preview, sourceEditor)

    const id = ++diagramId
    const renderer = createMermaidRenderer()
    let theme: MermaidTheme | undefined
    let editing = false
    let composing = false
    let blurredDuringComposition = false
    let revision = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    async function render() {
        clearTimeout(timer)
        const currentRevision = ++revision
        if (!theme) return

        const target = editing ? draftPreview : preview
        const source = editing ? textarea.value : readCode()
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

    function openSource() {
        if (editing || editor.isDestroyed || !editor.isEditable) return
        editing = true
        dom.classList.add('vizel-diagram-editing')
        preview.style.display = 'none'
        label.style.display = 'none'
        sourceEditor.style.display = ''
        textarea.value = readCode()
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

    function commitSource() {
        if (editing && !composing) applyCode(readCode(), textarea.value)
    }

    function finishSource() {
        commitSource()
        closeSource()
    }

    textarea.addEventListener('compositionstart', () => { composing = true })
    textarea.addEventListener('compositionend', () => {
        composing = false
        if (blurredDuringComposition) finishSource()
        blurredDuringComposition = false
    })
    textarea.addEventListener('blur', ({ relatedTarget }) => {
        if (relatedTarget && relatedTarget instanceof Node && sourceEditor.contains(relatedTarget)) return
        if (composing) blurredDuringComposition = true
        else finishSource()
    })
    textarea.addEventListener('keydown', (event) => {
        if (!editing) return
        const mod = event.metaKey || event.ctrlKey
        if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
            if (composing || event.isComposing) {
                event.preventDefault()
                event.stopPropagation()
                return
            }
            // Commit before the host's save handler reads Markdown as this event bubbles.
            if (!event.repeat) commitSource()
            return
        }
        if (composing || event.isComposing || (event.key !== 'Escape' && !(mod && event.key === 'Enter'))) return
        event.preventDefault()
        if (event.key === 'Enter') finishSource()
        else closeSource()
        view.focus()
    })
    textarea.addEventListener('input', () => {
        ++revision
        clearTimeout(timer)
        timer = setTimeout(() => void render(), 300)
    })

    return {
        dom,
        label,
        textarea,
        preview,
        openSource,
        commitSource,
        readDraft: () => editing ? textarea.value : undefined,
        setMermaidTheme(nextTheme: MermaidTheme) {
            if (theme === nextTheme) return
            theme = nextTheme
            void render()
        },
        selectNode() { dom.classList.add('vizel-diagram-selected') },
        deselectNode() { dom.classList.remove('vizel-diagram-selected') },
        destroy() {
            editing = false
            ++revision
            clearTimeout(timer)
        },
    }
}
